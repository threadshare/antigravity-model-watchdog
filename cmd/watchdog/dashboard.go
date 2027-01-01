package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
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
	Title            string    `json:"title,omitempty"`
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
	ProTarget          string `json:"proTarget"`
	FlashTarget        string `json:"flashTarget"`
	FlashLiteTarget    string `json:"flashLiteTarget"`
	BugActive          bool   `json:"bugActive"`
	ProbeKnown         bool   `json:"probeKnown"`
	MaxParallelTools   int64  `json:"maxParallelTools"`
	ParallelProbeKnown bool   `json:"parallelProbeKnown"`
	SerialToolsBug     bool   `json:"serialToolsBug"`
	CheckedAt          int64  `json:"checkedAt"`
}

type KPI7Day struct {
	Requests              int     `json:"requests"`
	ThinkRatioPct         float64 `json:"thinkRatioPct"`
	BaselineThinkRatioPct float64 `json:"baselineThinkRatioPct"`
	StrictZeroSessions    int     `json:"strictZeroSessions"`
	StrictZeroTurns       int     `json:"strictZeroTurns"`
	ShallowLoopSessions   int     `json:"shallowLoopSessions"`
	ShallowLoopHits       int     `json:"shallowLoopHits"`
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
	shallowTok := cfg.ParamInt("zero_thinking.shallow_tokens", 75)
	shallowStreak := cfg.ParamInt("zero_thinking.shallow_streak", 4)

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

	// Recent Sessions (top 16 by last activity) + 7d shallow-loop rollup
	byConv := make(map[string][]GenTurnMetric)
	for _, t := range turns {
		if t.ConversationID != "" {
			byConv[t.ConversationID] = append(byConv[t.ConversationID], t)
		}
	}
	shallowLoopHits7d := 0
	shallowLoopSess7d := 0
	sessions := make([]SessionSummary, 0)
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
		var grp7d []GenTurnMetric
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
			if x.TimestampUnix >= cutoff7d {
				grp7d = append(grp7d, x)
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
		if len(grp7d) > 0 {
			if sh7 := CountShallowStreakHits(grp7d, baselines, shallowTok, shallowStreak); sh7 > 0 {
				shallowLoopHits7d += sh7
				shallowLoopSess7d++
			}
		}
		sessShallowHits := CountShallowStreakHits(grp, baselines, shallowTok, shallowStreak)

		avgRatio := 0.0
		if totOut > 0 {
			avgRatio = float64(totThink) / float64(totOut) * 100.0
		}
		idleMin := max(int64(0), (now-last.TimestampUnix)/60)
		needsCompact := !isSub && last.TotalIn >= coldThresh && idleMin >= coldIdleMin
		statusTag := "healthy"
		statusText := tr(cfg, "记忆清爽", "Memory Fresh")

		if strictZ > 0 {
			statusTag = "anomaly"
			statusText = tr(cfg, fmt.Sprintf("跳过思考 · %d 次", strictZ), fmt.Sprintf("Skipped Thinking · %dx", strictZ))
			needsCompact = true
		} else if sessShallowHits > 0 {
			statusTag = "anomaly"
			statusText = tr(cfg, fmt.Sprintf("连续浅思考 · %d 次", sessShallowHits), fmt.Sprintf("Shallow Loop · %dx", sessShallowHits))
			needsCompact = true
		} else if adaptiveZ >= 3 && totThink == 0 {
			statusTag = "cold_risk"
			statusText = tr(cfg, fmt.Sprintf("轻量直出 · %d 次", adaptiveZ), fmt.Sprintf("Direct Reply · %dx", adaptiveZ))
		} else if needsCompact {
			statusTag = "cold_risk"
			statusText = tr(cfg, fmt.Sprintf("建议瘦身 · %dK", last.TotalIn/1000), fmt.Sprintf("Bloated · %dK", last.TotalIn/1000))
		} else if last.TotalIn >= coldThresh {
			statusText = tr(cfg, fmt.Sprintf("记忆温热 · %dK", last.TotalIn/1000), fmt.Sprintf("Warm · %dK", last.TotalIn/1000))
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
	for i := range sessions {
		sessions[i].Title = extractConversationTitleSnippet(sessions[i].ConversationID)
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
	routePairs := make([]RoutePairStat, 0)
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
	headline := tr(cfg, "当前 AI 状态满血，未发现降智或偷换模型", "AI is at Full Intelligence — No Degradation Found")
	subheadline := tr(cfg,
		fmt.Sprintf("已扫描 %d 次回复 · 近 7 日平均思考积极度 %.1f%% · 响应速度 %.0f tok/s", len(turns), ratio7d, percentileFloat(speeds7d, 0.50)),
		fmt.Sprintf("Scanned %d replies · 7d thinking effort %.1f%% · %.0f tok/s", len(turns), ratio7d, percentileFloat(speeds7d, 0.50)),
	)

	if strictSessCnt > 0 || mismatch7d > 0 {
		overall = "critical"
		headline = tr(cfg,
			fmt.Sprintf("雷达扫出明显降智信号：%d 个对话跳过思考，%d 次后台模型货不对板", strictSessCnt, mismatch7d),
			fmt.Sprintf("Degradation detected: %d chats skipped thinking, %d downsized backend swaps", strictSessCnt, mismatch7d),
		)
		subheadline = tr(cfg,
			"建议点击「一键开启防降智守护」，并对过载老对话执行 /compact 瘦身。",
			"Click '1-Click Enable Smart Guard' and run /compact on bloated old chats.",
		)
	} else if shallowLoopSess7d > 0 {
		overall = "warning"
		headline = tr(cfg,
			fmt.Sprintf("雷达发现 %d 个对话出现连续多步「浅思考敷衍」（共 %d 次）", shallowLoopSess7d, shallowLoopHits7d),
			fmt.Sprintf("Shallow-thinking tool loops detected in %d chats (%d×)", shallowLoopSess7d, shallowLoopHits7d),
		)
		subheadline = tr(cfg,
			"建议开启防降智守护并对长对话执行 /compact（若使用 XHigh 档位可临时切回 High）。",
			"Enable Smart Guard and run /compact (or switch XHigh to High if hitting a degraded cohort).",
		)
	} else if probe.BugActive && cfg.ModeOf("pro_routing") != ModeProtect {
		overall = "warning"
		headline = tr(cfg,
			"主对话智商正常，但派出的「分身助手」存在掉到小模型的风险",
			"Main chat is sharp, but helper subagents risk dropping to a smaller model",
		)
		subheadline = tr(cfg,
			"可点击「一键开启防降智守护」自动让所有分身助手继承主对话大模型。",
			"Click '1-Click Enable Smart Guard' to lock helper agents onto your main model.",
		)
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
			ProTarget:          probe.ProTarget,
			FlashTarget:        probe.FlashTarget,
			FlashLiteTarget:    probe.FlashLiteTarget,
			BugActive:          probe.BugActive,
			ProbeKnown:         probe.ProbeKnown,
			MaxParallelTools:   probe.MaxParallelTools,
			ParallelProbeKnown: probe.ParallelProbeKnown,
			SerialToolsBug:     probe.SerialToolsBug,
			CheckedAt:          probe.CheckedAt,
		},
		KPI7d: KPI7Day{
			Requests:              req7d,
			ThinkRatioPct:         ratio7d,
			BaselineThinkRatioPct: ratio14d,
			StrictZeroSessions:    strictSessCnt,
			StrictZeroTurns:       strictZeroTurns,
			ShallowLoopSessions:   shallowLoopSess7d,
			ShallowLoopHits:       shallowLoopHits7d,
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

func extractConversationTitleSnippet(cid string) string {
	if cid == "" || strings.Contains(cid, "/") || strings.Contains(cid, `\`) || strings.Contains(cid, "..") {
		return ""
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	for _, sub := range []string{"antigravity", "antigravity-cli", "antigravity-ide"} {
		tp := filepath.Join(home, ".gemini", sub, "brain", cid, ".system_generated", "logs", "transcript.jsonl")
		f, err := os.Open(tp)
		if err != nil {
			continue
		}
		buf := make([]byte, 8192)
		n, _ := f.Read(buf)
		_ = f.Close()
		if n <= 0 {
			continue
		}
		for _, ln := range strings.Split(string(buf[:n]), "\n") {
			ln = strings.TrimSpace(ln)
			if ln == "" || !strings.Contains(ln, `"USER_INPUT"`) {
				continue
			}
			var row struct {
				Type    string `json:"type"`
				Content string `json:"content"`
			}
			if json.Unmarshal([]byte(ln), &row) != nil || row.Type != "USER_INPUT" || row.Content == "" {
				continue
			}
			txt := row.Content
			if idx := strings.Index(txt, "<USER_REQUEST>"); idx >= 0 {
				txt = txt[idx+len("<USER_REQUEST>"):]
			}
			if idx := strings.Index(txt, "</USER_REQUEST>"); idx >= 0 {
				txt = txt[:idx]
			}
			if idx := strings.Index(txt, "<ADDITIONAL_METADATA>"); idx >= 0 {
				txt = txt[:idx]
			}
			txt = strings.Join(strings.Fields(txt), " ")
			if txt == "" {
				continue
			}
			runes := []rune(txt)
			if len(runes) > 30 {
				return string(runes[:30]) + "…"
			}
			return txt
		}
	}
	return ""
}
