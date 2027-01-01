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

func DetectBackendVariantMismatch(modelLabel, modelStr string) (bool, string) {
	lbl := strings.ToLower(strings.TrimSpace(modelLabel))
	mstr := strings.ToLower(strings.TrimSpace(modelStr))
	if lbl == "" || mstr == "" {
		return false, ""
	}
	// Antigravity's built-in Orchestrator pairs a planner engine (`gemini-pro-orchestrator`) with an executor.
	if strings.Contains(lbl, "orchestrator") && strings.Contains(mstr, "orchestrator") {
		return false, ""
	}
	families := []string{"neon", "carbon", "hydrogen", "helium", "argon", "opus", "sonnet"}
	for _, fam := range families {
		if strings.Contains(lbl, fam) && !strings.Contains(mstr, fam) {
			return true, fmt.Sprintf("模型家族不一致：界面选择 %s，实际路由至 %s", modelLabel, modelStr)
		}
	}
	if (strings.HasSuffix(mstr, "-s") || strings.Contains(mstr, "-neon-s")) && !strings.Contains(lbl, "-s") {
		return true, fmt.Sprintf("未公告后端变体：界面选择 %s，实际路由至 %s", modelLabel, modelStr)
	}
	if strings.Contains(mstr, "-lite") && !strings.Contains(lbl, "lite") {
		return true, fmt.Sprintf("轻量变体偏移：界面选择 %s，实际路由至 %s", modelLabel, modelStr)
	}
	return false, ""
}

func backendVariantOnTurnMetric(ctx *CaseContext, p HookPayload, m GenTurnMetric, mode ModuleMode) *HookEffect {
	mismatch, reason := DetectBackendVariantMismatch(m.ModelLabel, m.ModelStr)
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
		Summary: reason,
	})
	return &HookEffect{
		UserMarkdown: fmt.Sprintf("> [!WARNING]\n> **Model Watchdog 路由审计：** %s", reason),
	}
}
