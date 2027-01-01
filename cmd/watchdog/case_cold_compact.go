package main

import "fmt"

var CaseColdCompact = CaseDef{
	ID:           "cold_compact",
	Title:        "长对话隔夜变笨（记忆过载）",
	Subtitle:     "对话聊太长且搁置过久后，临时记忆失效，重读整段长历史会让响应变慢并挤压思考空间，体感明显变水",
	AllowProtect: true,
	MonitorDesc:  "发现长对话变慢且思考量明显缩水时，在回复下方提示输入 /compact 瘦身恢复状态。",
	ProtectDesc:  "向搁置已久的超长对话发消息前，先暂停提醒一次 /compact（不想压缩时 5 分钟内再发一次直接放行）。",
	Options: []CaseOptionSpec{
		{
			Key:     "threshold_tokens",
			Label:   "对话长度超过",
			Default: 64000,
			Choices: []OptionChoice{
				{Value: 48000, Label: "48K Tokens"},
				{Value: 64000, Label: "64K Tokens"},
				{Value: 100000, Label: "100K Tokens"},
				{Value: 150000, Label: "150K Tokens"},
			},
		},
		{
			Key:     "idle_minutes",
			Label:   "搁置超过",
			Default: 30,
			Choices: []OptionChoice{
				{Value: 15, Label: "15 分钟"},
				{Value: 30, Label: "30 分钟"},
				{Value: 60, Label: "60 分钟"},
				{Value: 120, Label: "120 分钟"},
			},
		},
	},
	OnPreInvoke:  coldCompactOnPreInvoke,
	OnTurnMetric: coldCompactOnTurnMetric,
}

func coldCompactOnPreInvoke(ctx *CaseContext, p HookPayload, mode ModuleMode) *HookEffect {
	st := ctx.Session
	thresh := ctx.Param("cold_compact", "threshold_tokens", 64000)
	idleLimitMin := ctx.Param("cold_compact", "idle_minutes", 30)

	if st.LastTotalTokens < thresh || st.LastActiveUnix <= 0 {
		return nil
	}
	idleSec := ctx.NowUnix - st.LastActiveUnix
	if idleSec < idleLimitMin*60 {
		return nil
	}

	idleMin := idleSec / 60
	tokK := st.LastTotalTokens / 1000

	if mode == ModeProtect {
		// Soft circuit breaker with 5-minute retry pass-through!
		if ctx.NowUnix-st.ColdGateBypassAt > 300 {
			st.ColdGateBypassAt = ctx.NowUnix
			SaveSessionHotState(*st)
			RecordEvent(WatchdogEvent{
				Module: "cold_compact", Mode: string(ModeProtect), Action: "soft_pause", Severity: "warning",
				ConversationID: p.ConversationID, ModelLabel: st.LastModelLabel, ModelStr: st.LastModelStr,
				Summary:     fmt.Sprintf("老对话搁置过久暂停提醒（已搁置 %d 分钟，对话约 %dK）", idleMin, tokK),
				SummaryEn:   fmt.Sprintf("Paused idle long chat (idle %dm, ~%dK) to suggest /compact", idleMin, tokK),
				Detail:      tr(ctx.Config, "5 分钟内重发自动放行", "Resending within 5m passes through"),
				MetricValue: float64(st.LastTotalTokens),
			})
			return &HookEffect{
				Terminate: true,
				ErrorBlock: tr(
					ctx.Config,
					fmt.Sprintf("[Model Watchdog 老对话瘦身提醒] 当前对话较长（约 %dK）且已搁置 %d 分钟，临时记忆已过期，直接继续聊容易变慢且回答变水。建议先输入 /compact 给对话瘦身；若不想瘦身，5 分钟内再发一次即可直接放行。", tokK, idleMin),
					fmt.Sprintf("[Model Watchdog Long-Chat Guard] This long chat (~%dK) has been idle for %d min, so temporary memory has expired and replies may turn slow or shallow. Run /compact first to clean up, or re-send within 5 minutes to proceed directly.", tokK, idleMin),
				),
			}
		}
		return nil
	}

	// Monitor mode: non-blocking one-time tip per 30 minutes
	if ctx.NowUnix-GetCooldownUnix(p.ConversationID, "cold_preflight") > 1800 {
		SetCooldownUnix(p.ConversationID, "cold_preflight", ctx.NowUnix)
		RecordEvent(WatchdogEvent{
			Module: "cold_compact", Mode: string(ModeMonitor), Action: "warn", Severity: "info",
			ConversationID: p.ConversationID, ModelLabel: st.LastModelLabel,
			Summary:     fmt.Sprintf("冷会话恢复（闲置 %d 分钟，约 %dK Tokens），建议 /compact", idleMin, tokK),
			SummaryEn:   fmt.Sprintf("Resumed cold session (idle %dm, ~%dK tokens); /compact advised", idleMin, tokK),
			MetricValue: float64(st.LastTotalTokens),
		})
		return &HookEffect{
			UserMarkdown: tr(
				ctx.Config,
				fmt.Sprintf("> [!TIP]\n> **Model Watchdog：** 当前老对话已搁置 **%d 分钟**（总长约 **%dK**），临时记忆已过期。本轮回复后建议输入 `/compact` 给对话瘦身，保持响应速度与回答质量。", idleMin, tokK),
				fmt.Sprintf("> [!TIP]\n> **Model Watchdog:** This long chat (~**%dK**) sat idle for **%d min**, so temporary memory has expired. Consider running `/compact` after this turn to keep replies fast and sharp.", tokK, idleMin),
			),
		}
	}
	return nil
}

func coldCompactOnTurnMetric(ctx *CaseContext, p HookPayload, m GenTurnMetric, mode ModuleMode) *HookEffect {
	thresh := ctx.Param("cold_compact", "threshold_tokens", 64000)
	if m.UncachedIn < thresh {
		return nil
	}
	baseRatio := 0.42
	if b, ok := ctx.Baselines.Models[m.ModelStr]; ok && b.MedThinkRatio > 0 {
		baseRatio = b.MedThinkRatio
	}
	compressed := m.OutTok >= 80 && m.ThinkTok > 0 && m.ThinkRatio < baseRatio*0.50
	slowTTFT := m.TTFTSec >= 60.0
	if (!compressed && !slowTTFT) || ctx.NowUnix-GetCooldownUnix(p.ConversationID, "cold_measured") <= 1800 {
		return nil
	}

	SetCooldownUnix(p.ConversationID, "cold_measured", ctx.NowUnix)
	RecordEvent(WatchdogEvent{
		Module: "cold_compact", Mode: string(mode), Action: "warn", Severity: "warning",
		ConversationID: p.ConversationID, ModelLabel: m.ModelLabel, ModelStr: m.ModelStr,
		Summary:     fmt.Sprintf("老对话重读 %dK 历史（等待 %.1fs，思考量缩水至 %.1f%%），建议 /compact 瘦身", m.UncachedIn/1000, m.TTFTSec, m.ThinkRatio*100),
		SummaryEn:   fmt.Sprintf("Long chat re-read %dK history (waited %.1fs, thinking dropped to %.1f%%); /compact advised", m.UncachedIn/1000, m.TTFTSec, m.ThinkRatio*100),
		MetricValue: float64(m.UncachedIn),
	})
	return &HookEffect{
		UserMarkdown: tr(
			ctx.Config,
			fmt.Sprintf("> [!TIP]\n> **Model Watchdog：** 当前老对话较长且搁置过久，本轮重读了 **%dK** 历史内容（等待 **%.1f 秒**，思考量缩水至 **%.1f%%**，平时约 %.0f%%）。发送 `/compact` 给对话瘦身即可恢复速度与回答质量。", m.UncachedIn/1000, m.TTFTSec, m.ThinkRatio*100, baseRatio*100),
			fmt.Sprintf("> [!TIP]\n> **Model Watchdog:** This long chat had to re-read **%dK** of history (waited **%.1fs**, and thinking dropped to **%.1f%%** vs. ~%.0f%% normal). Send `/compact` to restore speed and sharpness.", m.UncachedIn/1000, m.TTFTSec, m.ThinkRatio*100, baseRatio*100),
		),
	}
}
