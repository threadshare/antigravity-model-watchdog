package main

import (
	"fmt"
	"strings"
)

var CaseBackendVariant = CaseDef{
	ID:           "backend_variant",
	Title:        "后台暗换缩水模型（货不对板）",
	Subtitle:     "界面选的是满血高阶模型，但服务端可能切到减配版模型接单，导致回复质量无征兆跳水",
	AllowProtect: false,
	MonitorDesc:  "实时核对界面所选模型与后台实际接单模型，发现货不对板时立即在对话与核对表中标出。",
	OnTurnMetric: backendVariantOnTurnMetric,
}

func DetectBackendVariantMismatchBilingual(modelLabel, modelStr string) (bool, string, string) {
	lbl := strings.ToLower(strings.TrimSpace(modelLabel))
	mstr := strings.ToLower(strings.TrimSpace(modelStr))
	if lbl == "" || mstr == "" {
		return false, "", ""
	}
	// Antigravity's built-in Orchestrator pairs a planner engine (`gemini-pro-orchestrator`) with an executor.
	if strings.Contains(lbl, "orchestrator") && strings.Contains(mstr, "orchestrator") {
		return false, "", ""
	}
	families := []string{"neon", "carbon", "hydrogen", "helium", "argon", "opus", "sonnet"}
	for _, fam := range families {
		if strings.Contains(lbl, fam) && !strings.Contains(mstr, fam) {
			return true,
				fmt.Sprintf("后台模型货不对板：你在界面选的是 %s，实际运行的是跨系模型 %s", modelLabel, modelStr),
				fmt.Sprintf("Model mismatch: you picked %s in the UI, but the backend ran %s", modelLabel, modelStr)
		}
	}
	if (strings.HasSuffix(mstr, "-s") || strings.Contains(mstr, "-neon-s")) && !strings.Contains(lbl, "-s") {
		return true,
			fmt.Sprintf("疑似暗换缩水版模型：你在界面选的是 %s，后台实际运行的是 %s", modelLabel, modelStr),
			fmt.Sprintf("Downsized model swap: you picked %s, but the backend ran %s", modelLabel, modelStr)
	}
	if strings.Contains(mstr, "-lite") && !strings.Contains(lbl, "lite") {
		return true,
			fmt.Sprintf("疑似切换轻量版模型：你在界面选的是 %s，后台实际运行的是 %s", modelLabel, modelStr),
			fmt.Sprintf("Lightweight variant swap: you picked %s, but the backend ran %s", modelLabel, modelStr)
	}
	uiPickedNonLowTier := !strings.Contains(lbl, "(low)") && !strings.HasSuffix(lbl, " low") &&
		(strings.Contains(lbl, "(high)") || strings.Contains(lbl, "(xhigh)") ||
			strings.Contains(lbl, "(extra)") || strings.Contains(lbl, "(max)") ||
			strings.Contains(lbl, "(medium)") || strings.Contains(lbl, "orchestrator"))
	backendIsLowTier := strings.HasSuffix(mstr, "-low") || strings.Contains(mstr, "-low-") || strings.Contains(mstr, "-tiered-low")
	if uiPickedNonLowTier && backendIsLowTier {
		return true,
			fmt.Sprintf("疑似暗降推理档位：你在界面选的是 %s，后台实际运行的是低档位模型 %s", modelLabel, modelStr),
			fmt.Sprintf("Tier downgrade detected: you picked %s, but the backend ran low-tier %s", modelLabel, modelStr)
	}
	return false, "", ""
}

func DetectBackendVariantMismatch(modelLabel, modelStr string) (bool, string) {
	mm, zh, en := DetectBackendVariantMismatchBilingual(modelLabel, modelStr)
	if !mm {
		return false, ""
	}
	return true, tr(LoadConfig(), zh, en)
}

func backendVariantOnTurnMetric(ctx *CaseContext, p HookPayload, m GenTurnMetric, mode ModuleMode) *HookEffect {
	mismatch, reasonZh, reasonEn := DetectBackendVariantMismatchBilingual(m.ModelLabel, m.ModelStr)
	if !mismatch {
		return nil
	}
	coolKey := "variant_" + m.ModelStr
	if GetCooldownUnix(p.ConversationID, coolKey) != 0 {
		return nil
	}
	SetCooldownUnix(p.ConversationID, coolKey, ctx.NowUnix)
	RecordEvent(WatchdogEvent{
		Module: "backend_variant", Mode: string(mode), Action: "warn", Severity: "warning",
		ConversationID: p.ConversationID, ModelLabel: m.ModelLabel, ModelStr: m.ModelStr,
		Summary:   reasonZh,
		SummaryEn: reasonEn,
	})
	return &HookEffect{
		UserMarkdown: tr(
			ctx.Config,
			fmt.Sprintf("> [!WARNING]\n> **Model Watchdog 模型验真提醒：** %s", reasonZh),
			fmt.Sprintf("> [!WARNING]\n> **Model Watchdog Model Check:** %s", reasonEn),
		),
	}
}
