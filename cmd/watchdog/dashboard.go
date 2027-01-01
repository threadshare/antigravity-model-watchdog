package main

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"time"
)

type CaseOptionView struct {
	ParamKey string         `json:"paramKey"` // "<case_id>.<key>"
	Label    string         `json:"label"`
	Value    int64          `json:"value"`
	Choices  []OptionChoice `json:"choices"`
}

type CaseCardView struct {
	Index        int              `json:"index"`
	ID           string           `json:"id"`
	Title        string           `json:"title"`
	Subtitle     string           `json:"subtitle"`
	Mode         ModuleMode       `json:"mode"`
	AllowProtect bool             `json:"allowProtect"`
	MonitorDesc  string           `json:"monitorDesc"`
	ProtectDesc  string           `json:"protectDesc,omitempty"`
	Hits7d       int              `json:"hits7d"`
	StatusPill   *CaseStatusPill  `json:"statusPill,omitempty"`
	Options      []CaseOptionView `json:"options,omitempty"`
}

type SessionSummary struct {
	ConversationID   string    `json:"conversationId"`
	ShortID          string    `json:"shortId"`
	IsSubagent       bool      `json:"isSubagent"`
	SubagentType     string    `json:"subagentType,omitempty"`
	LastActiveTs     int64     `json:"lastActiveTs"`
	IdleMinutes      int64     `json:"idleMinutes"`
	TurnCount        int       `json:"turnCount"`
	ModelLabel       string    `json:"modelLabel"`
	ModelStr         string    `json:"modelStr"`
	LastTotalIn      int64     `json:"lastTotalIn"`
	LastCachedIn     int64     `json:"lastCachedIn"`
	LastUncachedIn   int64     `json:"lastUncachedIn"`
	AvgThinkRatioPct float64   `json:"avgThinkRatioPct"`
	ZeroThinkTurns   int       `json:"zeroThinkTurns"`
	RecentRatiosPct  []float64 `json:"recentRatiosPct"`
	NeedsCompact     bool      `json:"needsCompact"`
	StatusTag        string    `json:"statusTag"` // "healthy" | "cold_risk" | "anomaly"
	StatusText       string    `json:"statusText"`
}

type DailyTrendPoint struct {
	Date           string  `json:"date"`
	Requests       int     `json:"requests"`
	ThinkRatioPct  float64 `json:"thinkRatioPct"`
	MedTTFTSec     float64 `json:"medTtftSec"`
	P90TTFTSec     float64 `json:"p90TtftSec"`
	ZeroThinkCount int     `json:"zeroThinkCount"`
	ColdOver64k    int     `json:"coldOver64k"`
}

type RoutePairStat struct {
	ModelLabel     string  `json:"modelLabel"`
	ModelStr       string  `json:"modelStr"`
	Count          int     `json:"count"`
	ThinkRatioPct  float64 `json:"thinkRatioPct"`
	ZeroThinkCount int     `json:"zeroThinkCount"`
	MedDecodeTps   float64 `json:"medDecodeTps"`
	Mismatch       bool    `json:"mismatch"`
	MismatchNote   string  `json:"mismatchNote"`
}

type ProbeSummary struct {
	ProTarget       string `json:"proTarget"`
	FlashTarget     string `json:"flashTarget"`
	FlashLiteTarget string `json:"flashLiteTarget"`
	BugActive       bool   `json:"bugActive"`
	ProbeKnown      bool   `json:"probeKnown"`
	CheckedAt       int64  `json:"checkedAt"`
}

type KPI7Day struct {
	Requests              int     `json:"requests"`
	ThinkRatioPct         float64 `json:"thinkRatioPct"`
	BaselineThinkRatioPct float64 `json:"baselineThinkRatioPct"`
	StrictZeroSessions    int     `json:"strictZeroSessions"`
	StrictZeroTurns       int     `json:"strictZeroTurns"`
	AdaptiveZeroSessions  int     `json:"adaptiveZeroSessions"`
	AdaptiveZeroTurns     int     `json:"adaptiveZeroTurns"`
	ColdLargeCount        int     `json:"coldLargeCount"`
	MedTTFTSec            float64 `json:"medTtftSec"`
	MedDecodeTps          float64 `json:"medDecodeTps"`
	VariantMismatchCount  int     `json:"variantMismatchCount"`
}

type DashboardSnapshot struct {
	GeneratedAt              int64                        `json:"generatedAt"`
	SyncMs                   float64                      `json:"syncMs"`
	CachedDBCount            int                          `json:"cachedDbCount"`
	ReindexedDBCount         int                          `json:"reindexedDbCount"`
	TotalTurns               int                          `json:"totalTurns"`
	OverallStatus            string                       `json:"overallStatus"`
	Headline                 string                       `json:"headline"`
	Subheadline              string                       `json:"subheadline"`
	StandaloneGuardInstalled bool                         `json:"standaloneGuardInstalled"`
	SchemaHealthy            bool                         `json:"schemaHealthy"`
	Probe                    ProbeSummary                 `json:"probe"`
	KPI7d                    KPI7Day                      `json:"kpi7d"`
	Config                   WatchdogConfig               `json:"config"`
	Cases                    []CaseCardView               `json:"cases"`
	Sessions                 []SessionSummary             `json:"sessions"`
	DailyTrends              []DailyTrendPoint            `json:"dailyTrends"`
	TrendsByModel            map[string][]DailyTrendPoint `json:"trendsByModel"`
	RoutePairs               []RoutePairStat              `json:"routePairs"`
	Events                   []WatchdogEvent              `json:"events"`
}

func isStandaloneGuardInstalled() bool {
	home, err := os.UserHomeDir()
	if err != nil {
		return false
	}
	p := filepath.Join(home, ".gemini", "config", "plugins", "model-routing-guard", "plugin.json")
	st, err := os.Stat(p)
	return err == nil && !st.IsDir()
}

func computeDailySeries(turns []GenTurnMetric, cutoff int64, coldThresh int64, baselines BaselineStore) []DailyTrendPoint {
	byDate := make(map[string][]GenTurnMetric)
	for _, t := range turns {
		if t.TimestampUnix < cutoff || t.OutTok <= 0 {
			continue
		}
		d := time.Unix(t.TimestampUnix, 0).UTC().Format("2006-01-02")
		byDate[d] = append(byDate[d], t)
	}
	dates := make([]string, 0, len(byDate))
	for d := range byDate {
		dates = append(dates, d)
	}
	sort.Strings(dates)

	out := make([]DailyTrendPoint, 0, len(dates))
	for _, d := range dates {
		grp := byDate[d]
		var totOut, totThink int64
		var ttfts []float64
		zeroCnt := 0
		coldCnt := 0
		for _, x := range grp {
			totOut += x.OutTok
			totThink += x.ThinkTok
			if x.TTFTSec > 0 {
				ttfts = append(ttfts, x.TTFTSec)
			}
			if x.OutTok >= 32 && x.ThinkTok == 0 && ClassifyThinkingExpectation(x, baselines) == "strict" {
				zeroCnt++
			}
			if x.UncachedIn >= coldThresh {
				coldCnt++
			}
		}
		sort.Float64s(ttfts)
		ratio := 0.0
		if totOut > 0 {
			ratio = float64(totThink) / float64(totOut) * 100.0
		}
		out = append(out, DailyTrendPoint{
			Date:           d,
			Requests:       len(grp),
			ThinkRatioPct:  ratio,
			MedTTFTSec:     percentileFloat(ttfts, 0.50),
			P90TTFTSec:     percentileFloat(ttfts, 0.90),
			ZeroThinkCount: zeroCnt,
			ColdOver64k:    coldCnt,
		})
	}
	return out
}

func BuildDashboardSnapshot(forceRefresh bool) DashboardSnapshot {
	now := time.Now().Unix()
	cfg := LoadConfig()
	turns, cachedCnt, reindexedCnt, dur := RefreshIncrementalRollup("")
	baselines := GetOrComputeBaselines(forceRefresh, turns)
	probe := getProbeState("", "", forceRefresh, now)
	events := LoadRecentEvents(80)

	coldThresh := cfg.ParamInt("cold_compact.threshold_tokens", 64000)
	coldIdleMin := cfg.ParamInt("cold_compact.idle_minutes", 30)

	cutoff7d := now - 7*86400
	cutoff14d := now - 14*86400

	var out7d, think7d, out14d, think14d int64
	var ttfts7d, speeds7d []float64
	req7d := 0
	strictZeroTurns := 0
	strictZeroSessSet := make(map[string]bool)
	adaptiveZeroTurns := 0
	adaptiveZeroSessSet := make(map[string]bool)
	cold7d := 0
	mismatch7d := 0

	for _, t := range turns {
		if t.OutTok <= 0 {
			continue
		}
		if t.TimestampUnix >= cutoff14d {
			out14d += t.OutTok
			think14d += t.ThinkTok
		}
		if t.TimestampUnix >= cutoff7d {
			req7d++
			out7d += t.OutTok
			think7d += t.ThinkTok
			if t.TTFTSec > 0 {
				ttfts7d = append(ttfts7d, t.TTFTSec)
			}
			if t.DecodeTokPerSec > 0 {
				speeds7d = append(speeds7d, t.DecodeTokPerSec)
			}
			if t.OutTok >= 32 && t.ThinkTok == 0 {
				switch ClassifyThinkingExpectation(t, baselines) {
				case "strict":
					strictZeroTurns++
					strictZeroSessSet[t.ConversationID] = true
				case "adaptive":
					adaptiveZeroTurns++
					adaptiveZeroSessSet[t.ConversationID] = true
				}
			}
			if t.UncachedIn >= coldThresh {
				cold7d++
			}
			if mm, _ := DetectBackendVariantMismatch(t.ModelLabel, t.ModelStr); mm {
				mismatch7d++
			}
		}
	}
	sort.Float64s(ttfts7d)
	sort.Float64s(speeds7d)

	ratio7d := 0.0
	if out7d > 0 {
		ratio7d = float64(think7d) / float64(out7d) * 100.0
	}
	ratio14d := 0.0
	if out14d > 0 {
		ratio14d = float64(think14d) / float64(out14d) * 100.0
	}

	// Build metadata-driven CaseCardView list dynamically from BuiltinCases!
	modHits := make(map[string]int)
	for _, ev := range events {
		if ev.UnixTS >= cutoff7d && ev.Severity != "info" {
			// Map legacy "compact_advisor" events onto "cold_compact"
			modID := ev.Module
			if modID == "compact_advisor" {
				modID = "cold_compact"
			}
			modHits[modID]++
		}
	}

	caseCards := make([]CaseCardView, 0, len(BuiltinCases))
	for i, def := range BuiltinCases {
		var pill *CaseStatusPill
		if def.StatusPill != nil {
			pill = def.StatusPill(probe, cfg)
		}
		var opts []CaseOptionView
		for _, opt := range def.Options {
			pk := def.ID + "." + opt.Key
			opts = append(opts, CaseOptionView{
				ParamKey: pk,
				Label:    opt.Label,
				Value:    cfg.ParamInt(pk, opt.Default),
				Choices:  opt.Choices,
			})
		}
		caseCards = append(caseCards, CaseCardView{
			Index:        i + 1,
			ID:           def.ID,
			Title:        def.Title,
			Subtitle:     def.Subtitle,
			Mode:         cfg.ModeOf(def.ID),
			AllowProtect: def.AllowProtect,
			MonitorDesc:  def.MonitorDesc,
			ProtectDesc:  def.ProtectDesc,
			Hits7d:       modHits[def.ID],
			StatusPill:   pill,
			Options:      opts,
		})
	}

	// Recent Sessions (top 16 by last activity)
	byConv := make(map[string][]GenTurnMetric)
	for _, t := range turns {
		if t.ConversationID != "" {
			byConv[t.ConversationID] = append(byConv[t.ConversationID], t)
		}
	}
	var sessions []SessionSummary
	for cid, grp := range byConv {
		if len(grp) == 0 {
			continue
		}
		last := grp[len(grp)-1]
		var totOut, totThink int64
		strictZ := 0
		adaptiveZ := 0
		isSub := false
		subType := ""
		var recentRatios []float64
		startSpark := max(0, len(grp)-12)
		for i, x := range grp {
			totOut += x.OutTok
			totThink += x.ThinkTok
			if x.IsSubagent {
				isSub = true
			}
			if x.SubagentType != "" {
				subType = x.SubagentType
			}
			if x.OutTok >= 32 && x.ThinkTok == 0 {
				switch ClassifyThinkingExpectation(x, baselines) {
				case "strict":
					strictZ++
				case "adaptive":
					adaptiveZ++
				}
			}
			if i >= startSpark && x.OutTok > 0 {
				recentRatios = append(recentRatios, x.ThinkRatio*100.0)
			}
		}
		avgRatio := 0.0
		if totOut > 0 {
			avgRatio = float64(totThink) / float64(totOut) * 100.0
		}
		idleMin := max(int64(0), (now-last.TimestampUnix)/60)
		needsCompact := !isSub && last.TotalIn >= coldThresh && idleMin >= coldIdleMin
		statusTag := "healthy"
		statusText := "状态清爽"

		if strictZ > 0 {
			statusTag = "anomaly"
			statusText = fmt.Sprintf("出现跳过思考 · %d 次", strictZ)
			needsCompact = true
		} else if adaptiveZ >= 3 && totThink == 0 {
			statusTag = "cold_risk"
			statusText = fmt.Sprintf("轻量直出 · %d 次", adaptiveZ)
		} else if needsCompact {
			statusTag = "cold_risk"
			statusText = fmt.Sprintf("易变笨 · 建议压缩 (%dK)", last.TotalIn/1000)
		} else if last.TotalIn >= coldThresh {
			statusText = fmt.Sprintf("记忆温热 · %dK", last.TotalIn/1000)
		}
		shortID := cid
		if len(shortID) > 8 {
			shortID = shortID[:8]
		}
		sessions = append(sessions, SessionSummary{
			ConversationID:   cid,
			ShortID:          shortID,
			IsSubagent:       isSub,
			SubagentType:     subType,
			LastActiveTs:     last.TimestampUnix,
			IdleMinutes:      idleMin,
			TurnCount:        len(grp),
			ModelLabel:       last.ModelLabel,
			ModelStr:         last.ModelStr,
			LastTotalIn:      last.TotalIn,
			LastCachedIn:     last.CachedIn,
			LastUncachedIn:   last.UncachedIn,
			AvgThinkRatioPct: avgRatio,
			ZeroThinkTurns:   strictZ + adaptiveZ,
			RecentRatiosPct:  recentRatios,
			NeedsCompact:     needsCompact,
			StatusTag:        statusTag,
			StatusText:       statusText,
		})
	}
	sort.Slice(sessions, func(i, j int) bool {
		return sessions[i].LastActiveTs > sessions[j].LastActiveTs
	})
	if len(sessions) > 16 {
		sessions = sessions[:16]
	}

	// Daily Trends (14d)
	dailyAll := computeDailySeries(turns, cutoff14d, coldThresh, baselines)
	byModelTurns := make(map[string][]GenTurnMetric)
	for _, t := range turns {
		if t.TimestampUnix >= cutoff14d && t.OutTok > 0 {
			key := t.ModelLabel
			if key == "" {
				key = t.ModelStr
			}
			if key != "" {
				byModelTurns[key] = append(byModelTurns[key], t)
			}
		}
	}
	trendsByModel := make(map[string][]DailyTrendPoint)
	for mk, mturns := range byModelTurns {
		if len(mturns) >= 5 {
			trendsByModel[mk] = computeDailySeries(mturns, cutoff14d, coldThresh, baselines)
		}
	}

	// Route Pairs Audit Table (30d)
	cutoff30d := now - 30*86400
	type pairKey struct{ lbl, str string }
	pairMap := make(map[pairKey][]GenTurnMetric)
	for _, t := range turns {
		if t.TimestampUnix >= cutoff30d && t.OutTok > 0 {
			pairMap[pairKey{t.ModelLabel, t.ModelStr}] = append(pairMap[pairKey{t.ModelLabel, t.ModelStr}], t)
		}
	}
	var routePairs []RoutePairStat
	for pk, grp := range pairMap {
		var totOut, totThink int64
		var speeds []float64
		zCnt := 0
		for _, x := range grp {
			totOut += x.OutTok
			totThink += x.ThinkTok
			if x.OutTok >= 32 && x.ThinkTok == 0 && ClassifyThinkingExpectation(x, baselines) == "strict" {
				zCnt++
			}
			if x.DecodeTokPerSec > 0 {
				speeds = append(speeds, x.DecodeTokPerSec)
			}
		}
		sort.Float64s(speeds)
		rat := 0.0
		if totOut > 0 {
			rat = float64(totThink) / float64(totOut) * 100.0
		}
		mm, note := DetectBackendVariantMismatch(pk.lbl, pk.str)
		routePairs = append(routePairs, RoutePairStat{
			ModelLabel:     pk.lbl,
			ModelStr:       pk.str,
			Count:          len(grp),
			ThinkRatioPct:  rat,
			ZeroThinkCount: zCnt,
			MedDecodeTps:   percentileFloat(speeds, 0.50),
			Mismatch:       mm,
			MismatchNote:   note,
		})
	}
	sort.Slice(routePairs, func(i, j int) bool {
		if routePairs[i].Mismatch != routePairs[j].Mismatch {
			return routePairs[i].Mismatch
		}
		return routePairs[i].Count > routePairs[j].Count
	})

	// Overall Product Headline (only strict High/XHigh 0-thinking or backend variant shift triggers CRITICAL!)
	strictSessCnt := len(strictZeroSessSet)
	adaptSessCnt := len(adaptiveZeroSessSet)

	overall := "healthy"
	headline := "当前模型智商在线，未发现降智或偷换模型"
	subheadline := fmt.Sprintf("已体检 %d 次回复 · 近 7 日平均思考投入 %.1f%% · 响应速度 %.0f tok/s", len(turns), ratio7d, percentileFloat(speeds7d, 0.50))

	if strictSessCnt > 0 || mismatch7d > 0 {
		overall = "critical"
		headline = fmt.Sprintf("检测到明显降智信号：%d 个对话跳过思考，%d 次后台模型货不对板", strictSessCnt, mismatch7d)
		subheadline = "建议开启下方「自动防降质」开关，并对超长老对话执行 /compact 恢复状态。"
	} else if probe.BugActive && cfg.ModeOf("pro_routing") != ModeProtect {
		overall = "warning"
		headline = "主对话智商正常，但派出「子代理」时存在被换成小模型的降质风险"
		subheadline = fmt.Sprintf("技术原因：内部 \"pro\" 档位当前指向轻量模型 %s，可一键锁定继承主力模型。", probe.ProTarget)
	}

	return DashboardSnapshot{
		GeneratedAt:              now,
		SyncMs:                   float64(dur.Microseconds()) / 1000.0,
		CachedDBCount:            cachedCnt,
		ReindexedDBCount:         reindexedCnt,
		TotalTurns:               len(turns),
		OverallStatus:            overall,
		Headline:                 headline,
		Subheadline:              subheadline,
		StandaloneGuardInstalled: isStandaloneGuardInstalled(),
		SchemaHealthy:            baselines.SchemaHealthy,
		Probe: ProbeSummary{
			ProTarget:       probe.ProTarget,
			FlashTarget:     probe.FlashTarget,
			FlashLiteTarget: probe.FlashLiteTarget,
			BugActive:       probe.BugActive,
			ProbeKnown:      probe.ProbeKnown,
			CheckedAt:       probe.CheckedAt,
		},
		KPI7d: KPI7Day{
			Requests:              req7d,
			ThinkRatioPct:         ratio7d,
			BaselineThinkRatioPct: ratio14d,
			StrictZeroSessions:    strictSessCnt,
			StrictZeroTurns:       strictZeroTurns,
			AdaptiveZeroSessions:  adaptSessCnt,
			AdaptiveZeroTurns:     adaptiveZeroTurns,
			ColdLargeCount:        cold7d,
			MedTTFTSec:            percentileFloat(ttfts7d, 0.50),
			MedDecodeTps:          percentileFloat(speeds7d, 0.50),
			VariantMismatchCount:  mismatch7d,
		},
		Config:        cfg,
		Cases:         caseCards,
		Sessions:      sessions,
		DailyTrends:   dailyAll,
		TrendsByModel: trendsByModel,
		RoutePairs:    routePairs,
		Events:        events,
	}
}
