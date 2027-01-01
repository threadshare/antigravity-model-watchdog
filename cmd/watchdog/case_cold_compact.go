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
				Summary:     fmt.Sprintf("冷缓存长对话暂停提醒（闲置 %d 分钟，上下文 %dK）", idleMin, tokK),
				SummaryEn:   fmt.Sprintf("Paused cold long thread (idle %dm, %dK tokens) to suggest /compact", idleMin, tokK),
				Detail:      tr(ctx.Config, "5 分钟内重发自动放行", "Resending within 5m passes through"),
				MetricValue: float64(st.LastTotalTokens),
			})
			return &HookEffect{
				Terminate: true,
				ErrorBlock: tr(
					ctx.Config,
					fmt.Sprintf("[Model Watchdog 长对话冷缓存保护] 当前会话已闲置 %d 分钟，上下文达 %dK Tokens（服务端缓存可能已失效，直接发送易触发高延迟或思考压缩）。建议先执行 /compact 压缩上下文；若无需压缩，5 分钟内再次发送本条消息即可直接放行。", idleMin, tokK),
					fmt.Sprintf("[Model Watchdog Cold Context Guard] This thread has been idle for %d min with %dK tokens (server KV cache is likely cold). Run /compact first to avoid high latency and compressed thinking, or re-send your message within 5 minutes to proceed directly.", idleMin, tokK),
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
				fmt.Sprintf("> [!TIP]\n> **Model Watchdog：** 当前会话已闲置 **%d 分钟**，上下文约 **%dK Tokens**。本轮完成后建议执行 `/compact` 压缩上下文以保持响应速度与推理深度。", idleMin, tokK),
				fmt.Sprintf("> [!TIP]\n> **Model Watchdog:** This session was idle for **%d min** with **~%dK tokens** (KV cache likely cold). Consider running `/compact` after this turn to keep latency low and reasoning sharp.", idleMin, tokK),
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
		Summary:     fmt.Sprintf("冷加载 %dK Tokens（思考占比 %.1f%%，首字 %.1fs），建议 /compact", m.UncachedIn/1000, m.ThinkRatio*100, m.TTFTSec),
		SummaryEn:   fmt.Sprintf("Cold prefill %dK tokens (think %.1f%%, TTFT %.1fs); /compact advised", m.UncachedIn/1000, m.ThinkRatio*100, m.TTFTSec),
		MetricValue: float64(m.UncachedIn),
	})
	return &HookEffect{
		UserMarkdown: tr(
			ctx.Config,
			fmt.Sprintf("> [!TIP]\n> **Model Watchdog：** 本步触发 **%dK 未缓存输入**（思考占比 **%.1f%%** / 基线 %.1f%%，首字延迟 **%.1fs**）。执行 `/compact` 可有效恢复推理深度与速度。", m.UncachedIn/1000, m.ThinkRatio*100, baseRatio*100, m.TTFTSec),
			fmt.Sprintf("> [!TIP]\n> **Model Watchdog:** This turn processed **%dK uncached input tokens** (thinking ratio **%.1f%%** vs %.1f%% baseline, TTFT **%.1fs**). Run `/compact` to restore reasoning depth and speed.", m.UncachedIn/1000, m.ThinkRatio*100, baseRatio*100, m.TTFTSec),
		),
	}
}
