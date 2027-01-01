package main

import "fmt"

var CaseColdCompact = CaseDef{
	ID:           "cold_compact",
	Title:        "冷长上下文 & /compact 治理",
	Subtitle:     "隔夜、重启或切模型会使服务端 KV 缓存失效，重新冷加载大上下文易触发高延迟与思考预算压缩",
	AllowProtect: true,
	MonitorDesc:  "对话不中断；当冷加载超过水位且思考占比明显下滑时，在回复下方显示一次 /compact 建议卡。",
	ProtectDesc:  "在向已变冷的超长会话发消息烧掉大量冷 Token 之前先软暂停提醒一次 /compact（不想压缩只需 5 分钟内直接重发即自动放行，绝不卡死）。",
	Options: []CaseOptionSpec{
		{
			Key:     "threshold_tokens",
			Label:   "触发水位",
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
			Label:   "判定缓存冷闲置时长",
			Default: 30,
			Choices: []OptionChoice{
				{Value: 15, Label: "闲置 ≥ 15 分钟"},
				{Value: 30, Label: "闲置 ≥ 30 分钟"},
				{Value: 60, Label: "闲置 ≥ 60 分钟"},
				{Value: 120, Label: "闲置 ≥ 120 分钟"},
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
				Summary:     fmt.Sprintf("冷长上下文软熔断暂停（闲置 %d 分钟，上下文 %dK Tokens）", idleMin, tokK),
				Detail:      "5 分钟内再次发送将自动直通放行",
				MetricValue: float64(st.LastTotalTokens),
			})
			return &HookEffect{
				Terminate: true,
				ErrorBlock: fmt.Sprintf(
					"🛡 [Model Watchdog 冷启动保护] 当前会话已闲置 %d 分钟，历史上下文达 %dK Tokens（KV 缓存大概率已失效，直接发送易触发高延迟或思考预算压缩）。建议先输入 /compact 压缩上下文；若无需压缩，直接再次发送本条消息即可自动放行。",
					idleMin, tokK,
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
			Summary:     fmt.Sprintf("检测到冷会话恢复（闲置 %d 分钟，约 %dK Tokens），建议适时 /compact", idleMin, tokK),
			MetricValue: float64(st.LastTotalTokens),
		})
		return &HookEffect{
			UserMarkdown: fmt.Sprintf(
				"> [!TIP]\n> **Model Watchdog（仅监控）：** 当前会话已闲置 **%d 分钟**，上下文约 **%dK Tokens**（缓存可能已冷）。本轮完成后建议执行 `/compact`（也可在 Watchdog 面板开启「冷启动发球前保护」）。",
				idleMin, tokK,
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
		Summary:     fmt.Sprintf("大额冷加载 %dK Tokens（思考占比 %.1f%%，TTFT %.1fs），建议 /compact", m.UncachedIn/1000, m.ThinkRatio*100, m.TTFTSec),
		MetricValue: float64(m.UncachedIn),
	})
	return &HookEffect{
		UserMarkdown: fmt.Sprintf(
			"> [!TIP]\n> **Model Watchdog 上下文体检：** 本步触发 **%dK 未缓存冷输入**（思考占比 **%.1f%%** / 基线 %.1f%%，首字耗时 **%.1fs**）。执行 `/compact` 压降上下文可显著恢复推理深度与速度。",
			m.UncachedIn/1000, m.ThinkRatio*100, baseRatio*100, m.TTFTSec,
		),
	}
}
