package main

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

var CaseBlindEdit = CaseDef{
	ID:           "blind_edit",
	Title:        "没看文件就盲目乱改（失忆盲改）",
	Subtitle:     "模型降智时的典型症状：在当前对话里根本没读过某个大文件，凭猜测直接上手修改，极易改坏原有逻辑",
	AllowProtect: true,
	MonitorDesc:  "后台统计各模型“未读直接改”的次数，不打断操作。",
	ProtectDesc:  "修改没读过的大文件前弹窗让你确认，可拒绝并要求模型先读完文件再改。",
	OnPreTool:    blindEditOnPreTool,
}

func cleanFilePathArg(args map[string]any, cwd string) string {
	raw := normalizeArgString(getArg(args, "Path", "path", "TargetFile", "targetFile", "AbsolutePath", "File", "file"))
	if raw == "" {
		return ""
	}
	if strings.HasPrefix(raw, "~/") || strings.HasPrefix(raw, `~\`) {
		if home, err := os.UserHomeDir(); err == nil {
			raw = filepath.Join(home, raw[2:])
		}
	} else if !filepath.IsAbs(raw) && cwd != "" && filepath.IsAbs(cwd) {
		raw = filepath.Join(cwd, raw)
	}
	cleaned := filepath.Clean(raw)
	if resolved, err := filepath.EvalSymlinks(cleaned); err == nil {
		cleaned = resolved
	}
	if runtime.GOOS == "windows" {
		cleaned = strings.ToLower(cleaned)
	}
	return cleaned
}

func blindEditOnPreTool(ctx *CaseContext, p HookPayload, mode ModuleMode) *ToolEffect {
	if p.ConversationID == "" {
		return nil
	}
	tool := strings.ToLower(trimUnicodeSpace(p.ToolCall.Name))
	args := p.ToolCall.Args
	if args == nil {
		args = map[string]any{}
	}

	switch tool {
	case "read_file", "view_file", "view_code_item", "view_file_outline", "write_file", "write_to_file":
		if fp := cleanFilePathArg(args, p.Cwd); fp != "" {
			MarkFileSeen(p.ConversationID, fp)
		}
		return nil

	case "edit_file", "replace_file_content", "multi_replace_file_content":
		fp := cleanFilePathArg(args, p.Cwd)
		if fp == "" || HasSeenFile(p.ConversationID, fp) {
			return nil
		}

		info, err := os.Stat(fp)
		if err != nil || info.IsDir() || info.Size() < 2500 {
			return nil
		}

		RecordEvent(WatchdogEvent{
			Module:         "blind_edit",
			Mode:           string(mode),
			Action:         map[bool]string{true: "ask", false: "warn"}[mode == ModeProtect],
			Severity:       "warning",
			ConversationID: p.ConversationID,
			ModelLabel:     ctx.Session.LastModelLabel,
			ModelStr:       ctx.Session.LastModelStr,
			Summary:        fmt.Sprintf("未读直接修改文件：%s (%d KB)", filepath.Base(fp), info.Size()/1024),
			SummaryEn:      fmt.Sprintf("Edited unread file: %s (%d KB)", filepath.Base(fp), info.Size()/1024),
			Detail:         fp,
		})
		if mode == ModeProtect {
			return &ToolEffect{
				Decision: "ask",
				Reason: tr(
					ctx.Config,
					fmt.Sprintf("Model Watchdog：模型在当前会话尚未读取 %s (%d KB) 就直接执行修改。确认放行，或拒绝以要求模型先读取该文件。", filepath.Base(fp), info.Size()/1024),
					fmt.Sprintf("Model Watchdog: The model is attempting to edit %s (%d KB) without reading it in this session. Approve to allow, or deny so the model reads the file first.", filepath.Base(fp), info.Size()/1024),
				),
			}
		}
		// In Monitor mode, deduplicate event logging to once per file per session
		MarkFileSeen(p.ConversationID, fp)
	}
	return nil
}
