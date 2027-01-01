package main

import (
	"fmt"
	"strings"
)

var CaseZeroThinking = CaseDef{
	ID:           "zero_thinking",
	Title:        "零思考失智保护 (think_tok == 0)",
	Subtitle:     "分级识别 High/XHigh 强制深度推理档位的思考预算锁死归零，同时对 Medium 动态档与只读 research 子代理做温和观察不误报红灯",
	AllowProtect: true,
	MonitorDesc:  "High/XHigh 主会话出现 think_tok == 0 时立即亮黄牌告警；Medium 动态档或只读 research 子代理仅做静默观察记录。",
	ProtectDesc:  "High/XHigh 主会话在连续工具调用首步一旦测到 think_tok == 0，当场自动踩刹车中止后续连续改文件（不影响 Medium / 只读子代理）。",
	OnTurnMetric: zeroThinkingOnTurnMetric,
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
	isExplicitHigh := strings.Contains(lbl, "(high)") || strings.Contains(lbl, "(xhigh)") ||
		strings.Contains(mstr, "-high") || strings.Contains(mstr, "-xhigh")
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

func zeroThinkingOnTurnMetric(ctx *CaseContext, p HookPayload, m GenTurnMetric, mode ModuleMode) *HookEffect {
	if !ctx.Baselines.SchemaHealthy || !m.SchemaConsistent || m.OutTok < 32 || m.ThinkTok != 0 {
		return nil
	}

	switch ClassifyThinkingExpectation(m, ctx.Baselines) {
	case "strict":
		RecordEvent(WatchdogEvent{
			Module:         "zero_thinking",
			Mode:           string(mode),
			Action:         map[bool]string{true: "auto_brake", false: "warn"}[mode == ModeProtect],
			Severity:       "critical",
			ConversationID: p.ConversationID,
			ModelLabel:     m.ModelLabel,
			ModelStr:       m.ModelStr,
			Summary:        fmt.Sprintf("捕获 High/XHigh 0 思考故障：输出 %d Tokens 但 think_tok == 0（冷输入 %dK）", m.OutTok, m.UncachedIn/1000),
		})
		if mode == ModeProtect {
			return &HookEffect{
				Terminate: true,
				AgentNote: "[model-watchdog] Execution paused because the previous model step emitted 0 thinking tokens on a High/XHigh tier. Wait for the user to run /compact or confirm how to proceed.",
				UserMarkdown: fmt.Sprintf(
					"> [!CAUTION]\n> **🛑 Model Watchdog 零思考自动刹车：** 检测到 `%s` (`%s`) 本步输出 **%d Tokens** 但 **`think_tok == 0`**（未缓存输入 %dK）。已自动暂停后续连续工具调用以防盲改代码，请立即执行 `/compact` 恢复思考后再继续。",
					m.ModelLabel, m.ModelStr, m.OutTok, m.UncachedIn/1000,
				),
			}
		}
		if GetCooldownUnix(p.ConversationID, "zero_think") == 0 {
			SetCooldownUnix(p.ConversationID, "zero_think", ctx.NowUnix)
			return &HookEffect{
				UserMarkdown: fmt.Sprintf(
					"> [!WARNING]\n> **Model Watchdog（仅监控）：** 检测到 `%s` 本步 **`think_tok == 0`**（输出 %d Tokens，冷输入 %dK）。模型可能处于思考预算锁死状态，建议立即执行 `/compact`（可在 Watchdog 面板开启「零思考自动刹车」）。",
					m.ModelLabel, m.OutTok, m.UncachedIn/1000,
				),
			}
		}

	case "adaptive":
		// Mild observation once per session (no chat spam, no auto-brake, no red CRITICAL status)
		if m.OutTok >= 120 && GetCooldownUnix(p.ConversationID, "zero_think_adaptive") == 0 {
			SetCooldownUnix(p.ConversationID, "zero_think_adaptive", ctx.NowUnix)
			roleTag := "Medium 动态档"
			if m.SubagentType == "research" {
				roleTag = "只读 research 子代理"
			}
			RecordEvent(WatchdogEvent{
				Module: "zero_thinking", Mode: "monitor", Action: "observe", Severity: "info",
				ConversationID: p.ConversationID, ModelLabel: m.ModelLabel, ModelStr: m.ModelStr,
				Summary: fmt.Sprintf("观察记录（非故障）：%s (%s) 本会话走 0 思考路径（输出 %d Tokens）", m.ModelLabel, roleTag, m.OutTok),
			})
		}
	}
	return nil
}
