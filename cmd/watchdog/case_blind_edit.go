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
	Title:        "未读先改（盲改文件）防护",
	Subtitle:     "模型退化期典型症状：在同一会话中尚未读取已有文件就直接调用 edit_file 修改",
	AllowProtect: true,
	MonitorDesc:  "静默记录盲改行为以便在面板观察退化率，完全不弹窗。",
	ProtectDesc:  "当模型对本会话未读过的较大文件（>2.5KB）直接执行修改时，自动转为请求你确认 (ask)。",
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
			Summary:        fmt.Sprintf("未读先改文件：%s (%d KB)", filepath.Base(fp), info.Size()/1024),
			Detail:         fp,
		})
		if mode == ModeProtect {
			// Do NOT call MarkFileSeen here so that if the user clicks Reject/Deny and a degraded
			// model immediately retries edit_file without reading first, it gets caught again!
			return &ToolEffect{
				Decision: "ask",
				Reason:   fmt.Sprintf("Model Watchdog 盲改保护：模型在本会话中尚未读取 %s (%d KB) 就直接尝试修改。确认放行，或拒绝让模型先 read_file。", filepath.Base(fp), info.Size()/1024),
			}
		}
		// In Monitor mode, deduplicate event logging to once per file per session
		MarkFileSeen(p.ConversationID, fp)
	}
	return nil
}
