package main

import (
	"fmt"
	"strings"
)

var CaseZeroThinking = CaseDef{
	ID:           "zero_thinking",
	Title:        "深度推理零思考保护",
	Subtitle:     "识别 High / XHigh 推理模型的思考 Token 异常归零，区分 Medium 与只读子代理的正常直出",
	AllowProtect: true,
	MonitorDesc:  "High / XHigh 会话出现零思考回复时在对话内提示；Medium 与只读子代理仅作静默记录。",
	ProtectDesc:  "High / XHigh 会话在连续工具调用中出现零思考时自动暂停后续操作，防止盲目修改代码。",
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
			Summary:        fmt.Sprintf("深度推理零思考：输出 %d Tokens 但 think_tok == 0（未缓存 %dK）", m.OutTok, m.UncachedIn/1000),
			SummaryEn:      fmt.Sprintf("High-tier zero thinking: %d output tokens with think_tok == 0 (%dK uncached)", m.OutTok, m.UncachedIn/1000),
		})
		if mode == ModeProtect {
			return &HookEffect{
				Terminate: true,
				AgentNote: "[model-watchdog] Execution paused because the previous model step emitted 0 thinking tokens on a High/XHigh tier. Wait for the user to run /compact or confirm how to proceed.",
				UserMarkdown: tr(
					ctx.Config,
					fmt.Sprintf("> [!CAUTION]\n> **Model Watchdog 零思考保护：** 检测到 `%s` (`%s`) 本步输出 **%d Tokens** 但思考 Token 为 **0**（未缓存输入 %dK）。已暂停后续连续工具调用，建议执行 `/compact` 后继续。", m.ModelLabel, m.ModelStr, m.OutTok, m.UncachedIn/1000),
					fmt.Sprintf("> [!CAUTION]\n> **Model Watchdog Zero-Thinking Guard:** `%s` (`%s`) emitted **%d output tokens** with **0 thinking tokens** (%dK uncached input). Multi-step tool execution was paused; run `/compact` before continuing.", m.ModelLabel, m.ModelStr, m.OutTok, m.UncachedIn/1000),
				),
			}
		}
		if GetCooldownUnix(p.ConversationID, "zero_think") == 0 {
			SetCooldownUnix(p.ConversationID, "zero_think", ctx.NowUnix)
			return &HookEffect{
				UserMarkdown: tr(
					ctx.Config,
					fmt.Sprintf("> [!WARNING]\n> **Model Watchdog：** 检测到 `%s` 本步思考 Token 为 **0**（输出 %d Tokens，未缓存输入 %dK），建议执行 `/compact` 恢复推理状态。", m.ModelLabel, m.OutTok, m.UncachedIn/1000),
					fmt.Sprintf("> [!WARNING]\n> **Model Watchdog:** `%s` emitted **0 thinking tokens** on this turn (%d output tokens, %dK uncached input). Consider running `/compact` to restore reasoning.", m.ModelLabel, m.OutTok, m.UncachedIn/1000),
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
