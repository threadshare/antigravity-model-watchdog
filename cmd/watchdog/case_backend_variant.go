package main

import (
	"fmt"
	"strings"
)

var CaseBackendVariant = CaseDef{
	ID:           "backend_variant",
	Title:        "静默后端切流揭秘",
	Subtitle:     "实时比对界面显示模型与底层 gen_metadata.model_str，第一时间抓出如 neon-s 等无公告缩水变体",
	AllowProtect: false,
	MonitorDesc:  "服务端内部路由无法由客户端强行覆盖；一旦发现跨家族偏移或 -s / -lite 静默后缀，立即在对话与路由审计表中高亮揭秘。",
	OnTurnMetric: backendVariantOnTurnMetric,
}

func DetectBackendVariantMismatch(modelLabel, modelStr string) (bool, string) {
	lbl := strings.ToLower(strings.TrimSpace(modelLabel))
	mstr := strings.ToLower(strings.TrimSpace(modelStr))
	if lbl == "" || mstr == "" {
		return false, ""
	}
	families := []string{"neon", "carbon", "hydrogen", "helium", "argon", "opus", "sonnet"}
	for _, fam := range families {
		if strings.Contains(lbl, fam) && !strings.Contains(mstr, fam) {
			return true, fmt.Sprintf("跨模型家族偏移：界面显示 `%s`，实际执行后端为 `%s`", modelLabel, modelStr)
		}
	}
	if (strings.HasSuffix(mstr, "-s") || strings.Contains(mstr, "-neon-s")) && !strings.Contains(lbl, "-s") {
		return true, fmt.Sprintf("静默缩水变体：界面显示 `%s`，实际路由至未公告后端 `%s`", modelLabel, modelStr)
	}
	if strings.Contains(mstr, "-lite") && !strings.Contains(lbl, "lite") {
		return true, fmt.Sprintf("轻量变体偏移：界面显示 `%s`，实际路由至 `%s`", modelLabel, modelStr)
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
		UserMarkdown: fmt.Sprintf("> [!WARNING]\n> **Model Watchdog 路由揭秘：** %s", reason),
	}
}
