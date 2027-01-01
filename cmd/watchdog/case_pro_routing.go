package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"unicode/utf8"
)

var CaseProRouting = CaseDef{
	ID:           "pro_routing",
	Title:        "子代理掉档降智（小模型顶替）",
	Subtitle:     "主对话用了主力大模型，但派出子代理干活时，系统默认可能把它分给轻量小模型，导致分析粗糙、改码降质",
	AllowProtect: true,
	MonitorDesc:  "发现子代理掉到轻量小模型时在对话内提醒，不改动原始请求。",
	ProtectDesc:  "自动让子代理继承当前主对话的大模型，杜绝掉档（官方修复后自动停用）。",
	StatusPill: func(probe ProbeCache, cfg WatchdogConfig) *CaseStatusPill {
		if !probe.ProbeKnown {
			return &CaseStatusPill{Text: tr(cfg, "待检测", "Pending"), Tone: "neutral"}
		}
		if probe.BugActive {
			return &CaseStatusPill{Text: tr(cfg, "当前存在掉档风险", "Downgrade Risk"), Tone: "warn"}
		}
		return &CaseStatusPill{Text: tr(cfg, "未发现掉档", "Routing Healthy"), Tone: "ok"}
	},
	OnSessionStart: proRoutingOnSessionStart,
	OnPreInvoke:    proRoutingOnPreInvoke,
	OnPreTool:      proRoutingOnPreTool,
}

var (
	specializedSubagents = map[string]bool{"browser": true, "image-generator": true}

	enAllowHeliumRe = regexp.MustCompile(`(?i)\b(use|allow|keep|switch\s+to|run\s+(?:on|with)|force|enable|test\s+(?:on|with))\s+(?:gemini[\s-]*)?helium\b`)
	enClauseBlockRe = regexp.MustCompile(`(?i)\b(don['’]?t|do\s+not|didn['’]?t|did\s+not|never|not|avoid|stop|escape|block|without|why|how\s+come|prevent|accidentally|silently|unexpectedly)\b`)

	zhAllowHeliumRe = regexp.MustCompile(`(?i)(使用|允许|切换到?|切到|保留|强制(?:使用|用|跑)?|指定(?:使用|用)?|改用|换成|用|跑在?)\s*(?:gemini[\s-]*)?helium(?:\b|[^a-zA-Z0-9_-]|$)`)
	zhClauseBlockRe = regexp.MustCompile(`(不要|不用|别|禁止|避免|防止|不想|没让|没有|未|为什么|为何|怎么|咋|难道|是不是|被)`)

	modelSelectionRe = regexp.MustCompile("(?i)<USER_SETTINGS_CHANGE>[\\s\\S]*?changed setting `Model Selection` from [^\\r\\n]+? to ([^.\\r\\n]+)\\.")

	createConvRPCRe      = regexp.MustCompile(`(?i)(?:product\.v1\.)?ConversationService/CreateConversation\b`)
	createConvActionRe   = regexp.MustCompile(`(?i)(?:curl(?:\.exe)?|Invoke-RestMethod|Invoke-WebRequest|\birm\b|\biwr\b|requests\.|urllib|httpx|fetch\s*\(|https?://|ANTIGRAVITY_LS_ADDRESS)`)
	createConvModelProRe = regexp.MustCompile(`(?i)(?:\\*["']model\\*["']|\bmodel\b)\s*[:=]\s*\\*["']\s*pro\s*\\*["']`)

	workflowProRe = regexp.MustCompile(`(?i)(?:\bmodel\s*=\s*[rfbu]{0,2}["']\s*pro\s*["']|[rfbu]{0,2}["']model["']\s*:\s*[rfbu]{0,2}["']\s*pro\s*["'])`)
	lineContRe    = regexp.MustCompile("(?:\\\\|`)\r?\n")
)

func isProAlias(v any) bool       { return strings.EqualFold(normalizeArgString(v), "pro") }
func isHeliumModel(m string) bool { return strings.Contains(strings.ToLower(trimUnicodeSpace(m)), "helium") }

func clausePrefixBefore(s string, pos int) string {
	const delims = "\n\r.!?;,。！？；，"
	sub := s[:pos]
	for idx := len(sub); idx > 0; {
		r, size := utf8.DecodeLastRuneInString(sub[:idx])
		if strings.ContainsRune(delims, r) {
			return sub[idx:]
		}
		idx -= size
	}
	return sub
}

func clauseEndsWithQuestion(s string, endPos int) bool {
	const stopChars = "\n\r.!?;。！？；"
	for _, r := range s[endPos:] {
		if r == '?' || r == '？' {
			return true
		}
		if strings.ContainsRune(stopChars, r) {
			return false
		}
	}
	return false
}

func userExplicitlyRequestedHelium(input string) bool {
	s := trimUnicodeSpace(input)
	if s == "" || !strings.Contains(strings.ToLower(s), "helium") {
		return false
	}
	for _, loc := range enAllowHeliumRe.FindAllStringIndex(s, -1) {
		prefix := clausePrefixBefore(s, loc[0])
		if !enClauseBlockRe.MatchString(prefix) && !zhClauseBlockRe.MatchString(prefix) && !clauseEndsWithQuestion(s, loc[1]) {
			return true
		}
	}
	for _, loc := range zhAllowHeliumRe.FindAllStringIndex(s, -1) {
		prefix := clausePrefixBefore(s, loc[0])
		if !zhClauseBlockRe.MatchString(prefix) && !enClauseBlockRe.MatchString(prefix) && !clauseEndsWithQuestion(s, loc[1]) {
			return true
		}
	}
	return false
}

type TranscriptTailInfo struct {
	LastPlannerModel     string
	UserPickedHeliumInUI bool
}

func readTranscriptTailInfo(transcriptPath string) TranscriptTailInfo {
	p := trimUnicodeSpace(transcriptPath)
	if p == "" {
		return TranscriptTailInfo{}
	}
	f, err := os.Open(p)
	if err != nil {
		return TranscriptTailInfo{}
	}
	defer f.Close()

	st, err := f.Stat()
	if err != nil || st.Size() <= 0 {
		return TranscriptTailInfo{}
	}
	size := st.Size()

	var finalInfo TranscriptTailInfo
	var finalDecidedUI bool
	var finalSeekPos int64

	for _, window := range []int64{64 * 1024, 256 * 1024, 1024 * 1024} {
		seekPos := max(int64(0), size-window)
		buf := make([]byte, size-seekPos)
		n, err := f.ReadAt(buf, seekPos)
		if n <= 0 && err != nil {
			return TranscriptTailInfo{}
		}
		chunk := buf[:n]
		if seekPos > 0 {
			if nl := bytes.IndexByte(chunk, '\n'); nl >= 0 {
				chunk = chunk[nl+1:]
			} else if window < 1024*1024 && window < size {
				continue
			}
		}
		info, decidedUI := parseTranscriptLines(chunk)
		finalInfo, finalDecidedUI, finalSeekPos = info, decidedUI, seekPos
		if info.LastPlannerModel != "" || seekPos == 0 {
			break
		}
	}

	if isHeliumModel(finalInfo.LastPlannerModel) && !finalDecidedUI && finalSeekPos > 0 {
		headLen := min(int64(32*1024), finalSeekPos)
		headBuf := make([]byte, headLen)
		if n, _ := f.ReadAt(headBuf, 0); n > 0 {
			headChunk := headBuf[:n]
			if lastNL := bytes.LastIndexByte(headChunk, '\n'); lastNL >= 0 {
				headChunk = headChunk[:lastNL]
			}
			if headInfo, headDecided := parseTranscriptLines(headChunk); headDecided {
				finalInfo.UserPickedHeliumInUI = headInfo.UserPickedHeliumInUI
			}
		}
	}
	return finalInfo
}

func parseTranscriptLines(chunk []byte) (TranscriptTailInfo, bool) {
	var info TranscriptTailInfo
	decidedUISetting := false
	lines := bytes.Split(chunk, []byte{'\n'})
	for i := len(lines) - 1; i >= 0; i-- {
		line := bytes.TrimSpace(stripBOM(lines[i]))
		if len(line) == 0 {
			continue
		}
		hasPlanner := info.LastPlannerModel == "" && bytes.Contains(line, []byte("PLANNER_RESPONSE"))
		hasSetting := !decidedUISetting && bytes.Contains(line, []byte("USER_SETTINGS_CHANGE")) && bytes.Contains(line, []byte("Model Selection"))
		if !hasPlanner && !hasSetting {
			continue
		}
		var rec struct {
			Type    string `json:"type"`
			Model   string `json:"model"`
			Content string `json:"content"`
		}
		if json.Unmarshal(line, &rec) != nil {
			continue
		}
		if info.LastPlannerModel == "" && rec.Type == "PLANNER_RESPONSE" {
			if m := trimUnicodeSpace(rec.Model); m != "" {
				info.LastPlannerModel = m
			}
		}
		if !decidedUISetting && rec.Type == "USER_INPUT" {
			if matches := modelSelectionRe.FindAllStringSubmatch(rec.Content, -1); len(matches) > 0 {
				decidedUISetting = true
				info.UserPickedHeliumInUI = isHeliumModel(matches[len(matches)-1][1])
			}
		}
		if info.LastPlannerModel != "" && decidedUISetting {
			break
		}
	}
	return info, decidedUISetting
}

func detectCreateConversationPro(commandLine string) bool {
	if commandLine == "" || !strings.Contains(strings.ToLower(commandLine), "createconversation") {
		return false
	}
	flat := lineContRe.ReplaceAllString(commandLine, " ")
	if !createConvRPCRe.MatchString(flat) {
		if !strings.Contains(strings.ToLower(flat), "/createconversation") || !createConvActionRe.MatchString(flat) {
			return false
		}
	} else if !createConvActionRe.MatchString(flat) {
		return false
	}
	return createConvModelProRe.MatchString(flat)
}

func stripPythonCommentsAndTripleStrings(src string) string {
	isPyPrefix := func(b byte) bool {
		switch b {
		case 'r', 'R', 'f', 'F', 'b', 'B', 'u', 'U':
			return true
		default:
			return false
		}
	}
	var b strings.Builder
	b.Grow(len(src))
	var inQuote byte
	var isRaw, triple bool

	for i := 0; i < len(src); i++ {
		c := src[i]
		if inQuote != 0 {
			if !isRaw && c == '\\' && i+1 < len(src) {
				if !triple {
					b.WriteByte(c)
					b.WriteByte(src[i+1])
				}
				i++
				continue
			}
			if triple {
				if i+2 < len(src) && src[i] == inQuote && src[i+1] == inQuote && src[i+2] == inQuote {
					b.WriteString(`""`)
					i += 2
					inQuote, isRaw, triple = 0, false, false
				} else if c == '\n' {
					b.WriteByte('\n')
				}
				continue
			}
			if c == inQuote {
				inQuote, isRaw = 0, false
			}
			b.WriteByte(c)
			continue
		}
		if c == '"' || c == '\'' {
			rawFlag := false
			for k := 1; k <= 2 && i-k >= 0 && isPyPrefix(src[i-k]); k++ {
				if src[i-k] == 'r' || src[i-k] == 'R' {
					rawFlag = true
				}
			}
			if i+2 < len(src) && src[i+1] == c && src[i+2] == c {
				inQuote, isRaw, triple = c, rawFlag, true
				i += 2
				continue
			}
			inQuote, isRaw = c, rawFlag
			b.WriteByte(c)
			continue
		}
		if c == '#' {
			for i < len(src) && src[i] != '\n' {
				i++
			}
			if i < len(src) {
				b.WriteByte('\n')
			}
			continue
		}
		b.WriteByte(c)
	}
	return b.String()
}

func detectWorkflowPro(script string) bool {
	if script == "" || !strings.Contains(strings.ToLower(script), "pro") {
		return false
	}
	return workflowProRe.MatchString(stripPythonCommentsAndTripleStrings(script))
}

func resolveWorkflowScriptPath(sp string, args map[string]any, payloadCwd string) string {
	if sp == "" || filepath.IsAbs(sp) {
		return sp
	}
	if argCwd := normalizeArgString(getArg(args, "Cwd", "cwd")); argCwd != "" && filepath.IsAbs(argCwd) {
		return filepath.Join(argCwd, sp)
	}
	if base := trimUnicodeSpace(payloadCwd); base != "" && filepath.IsAbs(base) {
		return filepath.Join(base, sp)
	}
	return sp
}

func proRoutingOnSessionStart(ctx *CaseContext, p HookPayload, mode ModuleMode) *HookEffect {
	probe := getProbeState(p.TranscriptPath, p.ConversationID, false, ctx.NowUnix)
	if mode == ModeProtect && !probe.BugActive && probe.ProbeKnown && probe.CleanSince > 0 && !probe.RetireNotified {
		if ctx.NowUnix-probe.CleanSince >= defaultRetireAfterSec {
			probe.RetireNotified = true
			saveProbeCache(probe)
			return &HookEffect{
				UserMarkdown: tr(
					ctx.Config,
					fmt.Sprintf("> [!TIP]\n> **Model Watchdog：** 官方已修复「分身助手掉小模型」问题（已连续 %d 天正常指向 **`%s`**），分身锁定保护已自动转入后台静默待机（本提示仅显示一次）。", max(int64(1), (ctx.NowUnix-probe.CleanSince)/86400), probe.ProTarget),
					fmt.Sprintf("> [!TIP]\n> **Model Watchdog:** Subagent model routing has resolved cleanly to **`%s`** for %d days. Helper model locking has automatically entered standby (shown once).", probe.ProTarget, max(int64(1), (ctx.NowUnix-probe.CleanSince)/86400)),
				),
			}
		}
	}
	return nil
}

func proRoutingOnPreInvoke(ctx *CaseContext, p HookPayload, mode ModuleMode) *HookEffect {
	probe := getProbeState(p.TranscriptPath, p.ConversationID, false, ctx.NowUnix)
	if !probe.BugActive {
		return nil
	}
	tail := readTranscriptTailInfo(p.TranscriptPath)
	if tail.LastPlannerModel == "" {
		return nil
	}
	if !isHeliumModel(tail.LastPlannerModel) {
		ClearCooldown(p.ConversationID, "helium_tripwire")
		return nil
	}
	if tail.UserPickedHeliumInUI || userExplicitlyRequestedHelium(p.LastUserInput) ||
		GetCooldownUnix(p.ConversationID, "helium_tripwire") != 0 {
		return nil
	}

	SetCooldownUnix(p.ConversationID, "helium_tripwire", ctx.NowUnix)
	proTarget := probe.ProTarget
	if proTarget == "" {
		proTarget = "gemini-helium-tiered-xhigh"
	}
	RecordEvent(WatchdogEvent{
		Module:         "pro_routing",
		Mode:           string(mode),
		Action:         "warn",
		Severity:       "warning",
		ConversationID: p.ConversationID,
		ModelStr:       tail.LastPlannerModel,
		Summary:        fmt.Sprintf("上一轮对话意外掉到了轻量小模型 (%s)", tail.LastPlannerModel),
		SummaryEn:      fmt.Sprintf("Previous turn unexpectedly dropped to smaller model (%s)", tail.LastPlannerModel),
		Detail:         fmt.Sprintf("pro -> %s", proTarget),
	})

	agentNote := ""
	if mode == ModeProtect {
		agentNote = fmt.Sprintf("[model-watchdog] Previous step ran on '%s'. Do not pass 'pro' to subagents, workflows, or CreateConversation.", tail.LastPlannerModel)
	}
	return &HookEffect{
		AgentNote: agentNote,
		UserMarkdown: tr(
			ctx.Config,
			fmt.Sprintf("> [!WARNING]\n> **Model Watchdog：** 上一轮对话意外落到了轻量小模型 **`%s`**。%s",
				tail.LastPlannerModel,
				map[bool]string{
					true:  "防降智守护已开启，将自动防止分身助手继续掉档；建议在模型选择器切回你的主力大模型。",
					false: "如需自动锁定分身助手使用主力大模型，可在 Model Watchdog 面板点击「一键开启防降智守护」（或在「高级细项」中开启「分身助手被换成小模型」保护）。",
				}[mode == ModeProtect]),
			fmt.Sprintf("> [!WARNING]\n> **Model Watchdog:** Previous turn unexpectedly ran on smaller model **`%s`**. %s",
				tail.LastPlannerModel,
				map[bool]string{
					true:  "Smart Guard is active and preventing helper downgrades; switch your UI model picker back to your flagship model.",
					false: "Click '1-Click Enable Smart Guard' in Model Watchdog (or enable 'Helper Agents Swapped to Smaller Model' under Advanced) to lock helpers automatically.",
				}[mode == ModeProtect]),
		),
	}
}

func proRoutingOnPreTool(ctx *CaseContext, p HookPayload, mode ModuleMode) *ToolEffect {
	tool := strings.ToLower(trimUnicodeSpace(p.ToolCall.Name))
	if tool != "invoke_subagent" && tool != "swarm" && tool != "run_workflow" && tool != "run_command" {
		return nil
	}
	args := p.ToolCall.Args
	if args == nil {
		args = map[string]any{}
	}

	switch tool {
	case "run_command":
		cmd := normalizeArgString(getArg(args, "CommandLine", "commandLine"))
		if !detectCreateConversationPro(cmd) {
			return nil
		}
		probe := getProbeState(p.TranscriptPath, p.ConversationID, false, ctx.NowUnix)
		if !probe.BugActive {
			return nil
		}
		proTarget := probe.ProTarget
		if proTarget == "" {
			proTarget = "gemini-helium-tiered-xhigh"
		}
		if mode == ModeMonitor {
			RecordEvent(WatchdogEvent{
				Module: "pro_routing", Mode: string(ModeMonitor), Action: "warn", Severity: "warning",
				ConversationID: p.ConversationID, ModelStr: proTarget,
				Summary:   "发现新建子会话有掉到轻量小模型的风险（仅提醒未拦截）",
				SummaryEn: "Detected new sub-conversation risking downgrade to smaller model (alert only)",
			})
			return nil
		}
		tail := readTranscriptTailInfo(p.TranscriptPath)
		suggestion := "an explicit model ID matching your active conversation"
		if tail.LastPlannerModel != "" && !isHeliumModel(tail.LastPlannerModel) {
			suggestion = fmt.Sprintf("'%s'", tail.LastPlannerModel)
		}
		RecordEvent(WatchdogEvent{
			Module: "pro_routing", Mode: string(ModeProtect), Action: "deny", Severity: "warning",
			ConversationID: p.ConversationID, ModelStr: tail.LastPlannerModel,
			Summary:   "已自动拦截新建子会话掉到轻量小模型",
			SummaryEn: "Prevented new sub-conversation from dropping to smaller model",
		})
		return &ToolEffect{
			Decision: "deny",
			Reason:   fmt.Sprintf("Blocked by Model Watchdog (Pro Routing Protection): model='pro' in CreateConversation routes to '%s'. Re-run with %s (or 'flash' if intended).", proTarget, suggestion),
		}

	case "run_workflow":
		script := normalizeArgString(getArg(args, "Script", "script"))
		if script == "" {
			if sp := normalizeArgString(getArg(args, "ScriptPath", "scriptPath")); sp != "" {
				resolved := resolveWorkflowScriptPath(sp, args, p.Cwd)
				if st, err := os.Stat(resolved); err == nil && !st.IsDir() && st.Size() <= 512*1024 {
					if b, err := os.ReadFile(resolved); err == nil {
						script = string(stripBOM(b))
					}
				}
			}
		}
		if !detectWorkflowPro(script) {
			return nil
		}
		probe := getProbeState(p.TranscriptPath, p.ConversationID, false, ctx.NowUnix)
		if !probe.BugActive {
			return nil
		}
		proTarget := probe.ProTarget
		if proTarget == "" {
			proTarget = "gemini-helium-tiered-xhigh"
		}
		if mode == ModeMonitor {
			RecordEvent(WatchdogEvent{
				Module: "pro_routing", Mode: string(ModeMonitor), Action: "warn", Severity: "warning",
				ConversationID: p.ConversationID, ModelStr: proTarget,
				Summary:   "发现自动化工作流里的分身助手有掉到小模型的风险（仅提醒）",
				SummaryEn: "Detected workflow helper risking downgrade to smaller model (alert only)",
			})
			return nil
		}
		tail := readTranscriptTailInfo(p.TranscriptPath)
		hint := "omit model to inherit the active conversation's model"
		if tail.LastPlannerModel != "" && !isHeliumModel(tail.LastPlannerModel) {
			hint = fmt.Sprintf("omit model (inherit) or pass '%s'", tail.LastPlannerModel)
		}
		RecordEvent(WatchdogEvent{
			Module: "pro_routing", Mode: string(ModeProtect), Action: "deny", Severity: "warning",
			ConversationID: p.ConversationID, ModelStr: tail.LastPlannerModel,
			Summary:   "已拦截自动化工作流分身助手掉到小模型",
			SummaryEn: "Prevented workflow helper from dropping to smaller model",
		})
		return &ToolEffect{
			Decision: "deny",
			Reason:   fmt.Sprintf("Blocked by Model Watchdog (Pro Routing Protection): model='pro' in run_workflow routes to '%s'. Please %s.", proTarget, hint),
		}

	case "invoke_subagent":
		rawModel := normalizeArgString(getArg(args, "Model", "model"))
		typeName := strings.ToLower(normalizeArgString(getArg(args, "TypeName", "typeName")))
		if specializedSubagents[typeName] && !isProAlias(rawModel) {
			return nil
		}
		if rawModel != "" && !strings.EqualFold(rawModel, "pro") && !strings.EqualFold(rawModel, "inherit") {
			return nil
		}
		probe := getProbeState(p.TranscriptPath, p.ConversationID, false, ctx.NowUnix)
		if !probe.BugActive {
			return nil
		}
		tail := readTranscriptTailInfo(p.TranscriptPath)
		parentOnUnexpectedHelium := isHeliumModel(tail.LastPlannerModel) &&
			!tail.UserPickedHeliumInUI && !userExplicitlyRequestedHelium(p.LastUserInput)

		if mode == ModeMonitor {
			if strings.EqualFold(rawModel, "pro") || parentOnUnexpectedHelium {
				RecordEvent(WatchdogEvent{
					Module: "pro_routing", Mode: string(ModeMonitor), Action: "warn", Severity: "warning",
					ConversationID: p.ConversationID, ModelStr: tail.LastPlannerModel,
					Summary:   "发现派出的分身助手被换成轻量小模型（仅提醒未改写）",
					SummaryEn: "Helper subagent dropped to smaller lightweight model (alert only)",
				})
			}
			return nil
		}

		if strings.EqualFold(rawModel, "pro") {
			if parentOnUnexpectedHelium {
				RecordEvent(WatchdogEvent{
					Module: "pro_routing", Mode: string(ModeProtect), Action: "deny", Severity: "warning",
					ConversationID: p.ConversationID, ModelStr: tail.LastPlannerModel,
					Summary:   "已阻止已掉档的主对话继续派出小模型分身助手",
					SummaryEn: "Blocked downgraded parent chat from spawning smaller-model helper",
				})
				return &ToolEffect{
					Decision: "deny",
					Reason:   fmt.Sprintf("Blocked by Model Watchdog: both Model='pro' and parent session ('%s') resolve to Helium. Ask the user to switch their UI model picker first.", tail.LastPlannerModel),
				}
			}
			modelKey := "Model"
			if _, hasLower := args["model"]; hasLower {
				if _, hasPascal := args["Model"]; !hasPascal {
					modelKey = "model"
				}
			}
			RecordEvent(WatchdogEvent{
				Module: "pro_routing", Mode: string(ModeProtect), Action: "rewrite", Severity: "info",
				ConversationID: p.ConversationID, ModelStr: tail.LastPlannerModel,
				Summary:   "已自动锁定分身助手继承主对话的大模型",
				SummaryEn: "Automatically locked helper subagent onto main chat flagship model",
			})
			return &ToolEffect{Decision: "allow", Overwrite: map[string]any{modelKey: "inherit"}}
		}
		if parentOnUnexpectedHelium {
			RecordEvent(WatchdogEvent{
				Module: "pro_routing", Mode: string(ModeProtect), Action: "deny", Severity: "warning",
				ConversationID: p.ConversationID, ModelStr: tail.LastPlannerModel,
				Summary:   "已阻止意外掉档的主对话把小模型传染给分身助手",
				SummaryEn: "Prevented downgraded parent chat from cascading smaller model to helpers",
			})
			return &ToolEffect{
				Decision: "deny",
				Reason:   fmt.Sprintf("Blocked by Model Watchdog to prevent Helium cascade: parent chat is running on '%s'. Alert the user to switch their UI model picker first.", tail.LastPlannerModel),
			}
		}

	case "swarm":
		action := strings.ToLower(normalizeArgString(getArg(args, "action", "Action")))
		rawModel := normalizeArgString(getArg(args, "model", "Model"))
		if !strings.EqualFold(rawModel, "pro") && !((action == "add" || action == "model") && rawModel == "") {
			return nil
		}
		probe := getProbeState(p.TranscriptPath, p.ConversationID, false, ctx.NowUnix)
		if !probe.BugActive {
			return nil
		}
		tail := readTranscriptTailInfo(p.TranscriptPath)
		parentOnUnexpectedHelium := isHeliumModel(tail.LastPlannerModel) &&
			!tail.UserPickedHeliumInUI && !userExplicitlyRequestedHelium(p.LastUserInput)

		if mode == ModeMonitor {
			if strings.EqualFold(rawModel, "pro") || ((action == "add" || action == "model") && rawModel == "" && parentOnUnexpectedHelium) {
				RecordEvent(WatchdogEvent{
					Module: "pro_routing", Mode: string(ModeMonitor), Action: "warn", Severity: "warning",
					ConversationID: p.ConversationID, ModelStr: tail.LastPlannerModel,
					Summary:   "发现协作团队分身有掉到轻量小模型的风险（仅提醒）",
					SummaryEn: "Swarm worker risked dropping to smaller lightweight model (alert only)",
				})
			}
			return nil
		}

		if strings.EqualFold(rawModel, "pro") {
			if !parentOnUnexpectedHelium && tail.LastPlannerModel != "" {
				if display := probe.DisplayByModelID[tail.LastPlannerModel]; display != "" {
					RecordEvent(WatchdogEvent{
						Module: "pro_routing", Mode: string(ModeProtect), Action: "rewrite", Severity: "info",
						ConversationID: p.ConversationID, ModelStr: tail.LastPlannerModel,
						Summary:   fmt.Sprintf("已自动锁定协作团队分身使用主对话大模型 '%s'", display),
						SummaryEn: fmt.Sprintf("Automatically locked swarm worker onto flagship model '%s'", display),
					})
					return &ToolEffect{Decision: "allow", Overwrite: map[string]any{"model": display}}
				}
			}
			RecordEvent(WatchdogEvent{
				Module: "pro_routing", Mode: string(ModeProtect), Action: "deny", Severity: "warning",
				ConversationID: p.ConversationID, ModelStr: tail.LastPlannerModel,
				Summary:   "已拦截协作团队分身掉到轻量小模型",
				SummaryEn: "Blocked swarm worker from dropping to smaller lightweight model",
			})
			return &ToolEffect{
				Decision: "deny",
				Reason:   "Blocked by Model Watchdog: model='pro' in swarm routes to Helium. Omit 'model' to inherit the active model.",
			}
		}
		if (action == "add" || action == "model") && rawModel == "" && parentOnUnexpectedHelium {
			RecordEvent(WatchdogEvent{
				Module: "pro_routing", Mode: string(ModeProtect), Action: "deny", Severity: "warning",
				ConversationID: p.ConversationID, ModelStr: tail.LastPlannerModel,
				Summary:   "已阻止意外掉档的主对话派生小模型协作分身",
				SummaryEn: "Blocked downgraded parent chat from spawning smaller-model swarm worker",
			})
			return &ToolEffect{
				Decision: "deny",
				Reason:   fmt.Sprintf("Blocked by Model Watchdog: coordinator chat is unexpectedly running on '%s'. Alert the user to switch their UI model picker first.", tail.LastPlannerModel),
			}
		}
	}
	return nil
}
