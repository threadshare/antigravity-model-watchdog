package main

import (
	"fmt"
	"strings"
)

var CaseZeroThinking = CaseDef{
	ID:           "zero_thinking",
	Title:        "跳过思考或连续浅思考敷衍（零思考 / 塌缩）",
	Subtitle:     "深度推理模型偶发跳过思考（0 Token），或在连续调工具改代码时思考量塌缩（如 XHigh thinkingLevel:100 队列退化），表面不报错但逻辑漏洞百出",
	AllowProtect: true,
	MonitorDesc:  "主力推理模型出现“零思考”或连续多步“浅思考敷衍”时立即在对话内提示（自动排除轻量模型与只读搜索子代理）。",
	ProtectDesc:  "连续自动改代码过程中一旦发现“零思考”或“连续浅思考塌缩”，立刻暂停后续连环操作，防止把代码越改越乱。",
	Options: []CaseOptionSpec{
		{
			Key:     "shallow_tokens",
			Label:   "浅思考阈值",
			Default: 75,
			Choices: []OptionChoice{
				{Value: 60, Label: "< 60 Tokens"},
				{Value: 75, Label: "< 75 Tokens"},
				{Value: 100, Label: "< 100 Tokens"},
			},
		},
		{
			Key:     "shallow_streak",
			Label:   "连续浅思考步数",
			Default: 4,
			Choices: []OptionChoice{
				{Value: 3, Label: "连续 3 步"},
				{Value: 4, Label: "连续 4 步"},
				{Value: 5, Label: "连续 5 步"},
				{Value: 0, Label: "仅测 0 思考"},
			},
		},
	},
	OnTurnMetric: zeroThinkingOnTurnMetric,
}

const (
	shallowMinSubstantiveOutTok = int64(150)
	shallowMaxThinkRatio        = 0.12
)

func isXHighVariant(modelLabel, modelStr string) bool {
	hay := strings.ToLower(modelLabel + " " + modelStr)
	return strings.Contains(hay, "xhigh") || strings.Contains(hay, "extra") || strings.Contains(hay, "orchestrator")
}

func isShallowSubstantiveTurn(t GenTurnMetric, shallowThreshTok int64) bool {
	return shallowThreshTok > 0 &&
		t.OutTok >= shallowMinSubstantiveOutTok &&
		t.ThinkTok > 0 &&
		t.ThinkTok < shallowThreshTok &&
		t.ThinkRatio < shallowMaxThinkRatio
}

// CountShallowStreakHits scans a conversation's chronological turns and counts how many times
// a strict High/XHigh model hit consecutive shallow-thinking turns (>= streakNeed).
func CountShallowStreakHits(turns []GenTurnMetric, baselines BaselineStore, shallowTok, streakNeed int64) int {
	if shallowTok <= 0 || streakNeed <= 0 {
		return 0
	}
	streak := int64(0)
	hits := 0
	for _, t := range turns {
		if t.OutTok < 32 || !t.SchemaConsistent {
			continue
		}
		if ClassifyThinkingExpectation(t, baselines) != "strict" {
			continue
		}
		if t.ThinkTok == 0 {
			streak = 0
			continue
		}
		if t.OutTok < shallowMinSubstantiveOutTok {
			if t.ThinkTok >= shallowTok*2 {
				streak = 0
			}
			continue
		}
		if isShallowSubstantiveTurn(t, shallowTok) {
			streak++
			if streak >= streakNeed {
				hits++
				streak = 0
			}
		} else {
			streak = 0
		}
	}
	return hits
}

// ClassifyThinkingExpectation separates strict High/XHigh reasoning commitments from
// adaptive Medium tiers and read-only research subagents:
//   - "strict":   High/XHigh coding sessions (or flagship Neon non-Medium/Low) outside read-only research subagents.
//   - "adaptive": Medium-tier models with historically non-zero thinking baselines, or read-only "research" subagents.
//   - "none":     Low / Flash-Lite / non-reasoning models.
func ClassifyThinkingExpectation(t GenTurnMetric, baselines BaselineStore) string {
	lbl := strings.ToLower(strings.TrimSpace(t.ModelLabel))
	mstr := strings.ToLower(strings.TrimSpace(t.ModelStr))
	sub := strings.ToLower(strings.TrimSpace(t.SubagentType))

	if strings.Contains(lbl, "(low)") || strings.Contains(mstr, "flash-lite") || strings.Contains(mstr, "flash_lite") {
		return "none"
	}

	isReadOnlyResearchSub := sub == "research"
	isExplicitMedium := strings.Contains(lbl, "(medium)") || strings.HasSuffix(mstr, "-medium")
	isKnownReasoningFamily := strings.HasPrefix(mstr, "gemini-") || strings.HasPrefix(mstr, "claude-")
	isExtraOrMaxTierID := isKnownReasoningFamily && (strings.HasSuffix(mstr, "-extra") ||
		strings.HasSuffix(mstr, "-max") ||
		strings.Contains(mstr, "-tiered-extra") ||
		strings.Contains(mstr, "-tiered-max"))
	isExplicitHigh := strings.Contains(lbl, "(high)") || strings.Contains(lbl, "(xhigh)") ||
		strings.Contains(lbl, "(extra)") || strings.Contains(lbl, "(max)") ||
		strings.Contains(mstr, "-high") || strings.Contains(mstr, "-xhigh") ||
		isExtraOrMaxTierID
	isNeon := strings.Contains(lbl, "neon") || strings.Contains(mstr, "neon")

	if (isExplicitHigh || (isNeon && !isExplicitMedium)) && !isReadOnlyResearchSub {
		return "strict"
	}
	if isReadOnlyResearchSub && (isExplicitHigh || isNeon || isExplicitMedium) {
		return "adaptive"
	}
	key := t.ModelStr
	if key == "" {
		key = t.ModelLabel
	}
	if b, ok := baselines.Models[key]; ok && b.SampleCount >= 10 && b.MedThinkRatio >= 0.15 {
		return "adaptive"
	}
	if isExplicitMedium && (isNeon || strings.Contains(lbl, "carbon") || strings.Contains(mstr, "carbon")) {
		return "adaptive"
	}
	return "none"
}

// AdvanceShallowThinkingStreak updates st.ShallowThinkStreak for a single turn without side effects,
// returning true only when this turn reaches the configured streak threshold (>= streakNeed).
// Safe to call during historical catch-up or quiet Stop syncs so streak state never drifts across processes.
func AdvanceShallowThinkingStreak(st *SessionHotState, cfg WatchdogConfig, baselines BaselineStore, m GenTurnMetric) (reached bool, streakHit int, shallowTok int64) {
	if st == nil || !baselines.SchemaHealthy || !m.SchemaConsistent || m.OutTok < 32 {
		return false, 0, 0
	}
	if m.ThinkTok == 0 {
		st.ShallowThinkStreak = 0
		return false, 0, 0
	}
	if ClassifyThinkingExpectation(m, baselines) != "strict" {
		return false, 0, 0
	}
	shallowTok = cfg.ParamInt("zero_thinking.shallow_tokens", 75)
	streakNeed := cfg.ParamInt("zero_thinking.shallow_streak", 4)
	if shallowTok <= 0 || streakNeed <= 0 {
		return false, 0, shallowTok
	}
	if m.OutTok < shallowMinSubstantiveOutTok {
		if m.ThinkTok >= shallowTok*2 {
			st.ShallowThinkStreak = 0
		}
		return false, 0, shallowTok
	}
	if !isShallowSubstantiveTurn(m, shallowTok) {
		st.ShallowThinkStreak = 0
		return false, 0, shallowTok
	}
	st.ShallowThinkStreak++
	if int64(st.ShallowThinkStreak) < streakNeed {
		return false, 0, shallowTok
	}
	hit := st.ShallowThinkStreak
	st.ShallowThinkStreak = 0
	return true, hit, shallowTok
}

func zeroThinkingOnTurnMetric(ctx *CaseContext, p HookPayload, m GenTurnMetric, mode ModuleMode) *HookEffect {
	if !ctx.Baselines.SchemaHealthy || !m.SchemaConsistent || m.OutTok < 32 {
		return nil
	}

	tier := ClassifyThinkingExpectation(m, ctx.Baselines)

	// 1. Complete 0-thinking stall
	if m.ThinkTok == 0 {
		if ctx.Session != nil {
			ctx.Session.ShallowThinkStreak = 0
		}
		switch tier {
		case "strict":
			dispModel := m.ModelLabel
			if dispModel == "" {
				dispModel = m.ModelStr
			}
			RecordEvent(WatchdogEvent{
				Module:         "zero_thinking",
				Mode:           string(mode),
				Action:         map[bool]string{true: "auto_brake", false: "warn"}[mode == ModeProtect],
				Severity:       "critical",
				ConversationID: p.ConversationID,
				ModelLabel:     m.ModelLabel,
				ModelStr:       m.ModelStr,
				Summary:        fmt.Sprintf("主力模型跳过内部思考直接输出代码/操作（本步输出 %d 字量而思考为 0）", m.OutTok),
				SummaryEn:      fmt.Sprintf("Main model skipped internal thinking completely (%d output tokens with 0 thinking)", m.OutTok),
			})
			if mode == ModeProtect {
				return &HookEffect{
					Terminate: true,
					AgentNote: "[model-watchdog] Execution paused because the previous model step emitted 0 thinking tokens on a High/XHigh tier. Wait for the user to run /compact or confirm how to proceed.",
					UserMarkdown: tr(
						ctx.Config,
						fmt.Sprintf("> [!CAUTION]\n> **Model Watchdog 防乱改保护：** 检测到 `%s` 本步**完全跳过了内部思考**就直接输出或调工具，已自动暂停后续连环修改，防止把代码越改越乱。你可以让 AI 重新认真思考这一步（若当前对话已经很长，建议先发送 `/compact` 瘦身）。", dispModel),
						fmt.Sprintf("> [!CAUTION]\n> **Model Watchdog Smart Guard:** `%s` **skipped internal thinking completely** on this step. Consecutive tool edits were paused to protect your code. Ask AI to re-think this step (or run `/compact` first if this chat is already long).", dispModel),
					),
				}
			}
			if GetCooldownUnix(p.ConversationID, "zero_think") == 0 {
				SetCooldownUnix(p.ConversationID, "zero_think", ctx.NowUnix)
				return &HookEffect{
					UserMarkdown: tr(
						ctx.Config,
						fmt.Sprintf("> [!WARNING]\n> **Model Watchdog：** 检测到 `%s` 本步**跳过了内部思考**直接输出，请留意检查本步修改是否准确（若当前对话较长，建议输入 `/compact` 瘦身恢复状态）。", dispModel),
						fmt.Sprintf("> [!WARNING]\n> **Model Watchdog:** `%s` **skipped internal thinking** on this reply. Double-check its edits (or run `/compact` if this chat has grown long).", dispModel),
					),
				}
			}

		case "adaptive":
			if m.OutTok >= 120 && GetCooldownUnix(p.ConversationID, "zero_think_adaptive") == 0 {
				SetCooldownUnix(p.ConversationID, "zero_think_adaptive", ctx.NowUnix)
				roleZh, roleEn := "Medium 档位", "Medium tier"
				if m.SubagentType == "research" {
					roleZh, roleEn = "只读 research 子代理", "read-only research subagent"
				}
				RecordEvent(WatchdogEvent{
					Module: "zero_thinking", Mode: "monitor", Action: "observe", Severity: "info",
					ConversationID: p.ConversationID, ModelLabel: m.ModelLabel, ModelStr: m.ModelStr,
					Summary:   fmt.Sprintf("常规直出观察：%s（%s，输出 %d Tokens）", m.ModelLabel, roleZh, m.OutTok),
					SummaryEn: fmt.Sprintf("Direct output observed: %s (%s, %d output tokens)", m.ModelLabel, roleEn, m.OutTok),
				})
			}
		}
		return nil
	}

	// 2. Consecutive shallow-thinking tool-loop collapse on strict High/XHigh models
	reached, streakHit, shallowTok := AdvanceShallowThinkingStreak(ctx.Session, ctx.Config, ctx.Baselines, m)
	if !reached {
		return nil
	}

	dispModel := m.ModelLabel
	if dispModel == "" {
		dispModel = m.ModelStr
	}
	xhigh := isXHighVariant(m.ModelLabel, m.ModelStr)
	hintZh := "建议发送 `/compact` 给对话瘦身，或要求 AI 先复核刚才的改动。"
	hintEn := "Run `/compact` to refresh context, or ask AI to carefully review its recent edits."
	if xhigh {
		hintZh = "当前为 `XHigh` 档位（可能命中服务端 `thinkingLevel: 100` 工具循环浅思考退化队列），建议临时切换到 **`High`** 档位（如 `Neon (High)` / `Carbon (High)`）或执行 `/compact`。"
		hintEn = "You are on an `XHigh` tier (which can hit the `thinkingLevel: 100` tool-loop shallow-thinking regression); consider switching to **`High`** (e.g. `Neon (High)` / `Carbon (High)`) or running `/compact`."
	}

	RecordEvent(WatchdogEvent{
		Module:         "zero_thinking",
		Mode:           string(mode),
		Action:         map[bool]string{true: "auto_brake", false: "warn"}[mode == ModeProtect],
		Severity:       "warning",
		ConversationID: p.ConversationID,
		ModelLabel:     m.ModelLabel,
		ModelStr:       m.ModelStr,
		Summary:        fmt.Sprintf("连续 %d 步浅思考敷衍（本步输出 %d Tokens 仅思考 %d Tokens）", streakHit, m.OutTok, m.ThinkTok),
		SummaryEn:      fmt.Sprintf("Shallow-thinking loop for %d consecutive steps (%d out / %d think tokens)", streakHit, m.OutTok, m.ThinkTok),
		MetricValue:    float64(m.ThinkTok),
	})

	if mode == ModeProtect {
		return &HookEffect{
			Terminate: true,
			AgentNote: fmt.Sprintf("[model-watchdog] Execution paused because the model ran %d consecutive substantive steps with shallow thinking (<%d tokens, last=%d). Wait for the user to confirm, switch model tier, or run /compact.", streakHit, shallowTok, m.ThinkTok),
			UserMarkdown: tr(
				ctx.Config,
				fmt.Sprintf("> [!CAUTION]\n> **Model Watchdog 浅思考退化保护：** 检测到 `%s` 连续 **%d 步**深度改码/调工具时思考量塌缩（本步输出 %d Tokens 仅思考 **%d Tokens**），已暂停连环操作以防敷衍改坏代码。%s", dispModel, streakHit, m.OutTok, m.ThinkTok, hintZh),
				fmt.Sprintf("> [!CAUTION]\n> **Model Watchdog Shallow-Loop Guard:** `%s` ran **%d consecutive** substantive steps with collapsed thinking (%d output vs. only **%d thinking tokens**). Execution was paused to prevent careless edits. %s", dispModel, streakHit, m.OutTok, m.ThinkTok, hintEn),
			),
		}
	}

	if ctx.NowUnix-GetCooldownUnix(p.ConversationID, "shallow_think") > 900 {
		SetCooldownUnix(p.ConversationID, "shallow_think", ctx.NowUnix)
		return &HookEffect{
			UserMarkdown: tr(
				ctx.Config,
				fmt.Sprintf("> [!WARNING]\n> **Model Watchdog 浅思考预警：** 检测到 `%s` 连续 **%d 步**输出代码/调工具时思考量极低（本步输出 %d Tokens 仅思考 **%d Tokens**）。%s", dispModel, streakHit, m.OutTok, m.ThinkTok, hintZh),
				fmt.Sprintf("> [!WARNING]\n> **Model Watchdog Shallow-Thinking Alert:** `%s` ran **%d consecutive** steps with very low thinking (%d output vs. **%d thinking tokens**). %s", dispModel, streakHit, m.OutTok, m.ThinkTok, hintEn),
			),
		}
	}
	return nil
}
