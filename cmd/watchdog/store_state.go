package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

var watchdogVersion = "1.4.0"

const (
	defaultProbeTTLSec    = int64(3600)      // L1: 1h tier-alias probe cache
	retryOnUnknownTTLSec  = int64(300)       // 5m retry if no DB existed yet
	defaultBaselineTTLSec = int64(24 * 3600) // L2: 24h rolling baseline & schema check cache
	defaultRetireAfterSec = int64(7 * 86400) // 7d clean upstream -> one-time retirement notice
)

var stateMu sync.Mutex

type ModuleMode string

const (
	ModeOff     ModuleMode = "off"
	ModeMonitor ModuleMode = "monitor"
	ModeProtect ModuleMode = "protect"
)

type WatchdogConfig struct {
	UpdatedAt        int64                 `json:"updatedAt"`
	Locale           string                `json:"locale,omitempty"`     // "auto" (default) | "zh" | "en"
	HostLocale       string                `json:"hostLocale,omitempty"` // BCP-47 locale reported by Antigravity hostContext.locale
	Modes            map[string]ModuleMode `json:"modes"`
	Params           map[string]int64      `json:"params"`
	CustomRules      []CustomRule          `json:"customRules"`
	DisabledFileIDs  map[string]bool       `json:"disabledFileIds,omitempty"`

	// Legacy v1.0/v1.1 fields migrated once on load
	LegacyProMode     ModuleMode `json:"proRoutingMode,omitempty"`
	LegacyCompactMode ModuleMode `json:"compactAdvisorMode,omitempty"`
	LegacyZeroMode    ModuleMode `json:"zeroThinkingMode,omitempty"`
	LegacyVariantMode ModuleMode `json:"backendVariantMode,omitempty"`
	LegacyBlindMode   ModuleMode `json:"blindEditMode,omitempty"`
	LegacyColdTokens  int64      `json:"coldContextThresholdTokens,omitempty"`
	LegacyColdIdleMin int64      `json:"coldIdleMinutes,omitempty"`
}

func (c WatchdogConfig) ModeOf(caseID string) ModuleMode {
	if m, ok := c.Modes[caseID]; ok && m != "" {
		return m
	}
	return ModeMonitor
}

func (c *WatchdogConfig) SetMode(caseID string, mode ModuleMode) {
	if c.Modes == nil {
		c.Modes = make(map[string]ModuleMode)
	}
	c.Modes[caseID] = mode
}

func (c WatchdogConfig) ParamInt(key string, fallback int64) int64 {
	if v, ok := c.Params[key]; ok {
		return v
	}
	return fallback
}

func (c *WatchdogConfig) SetParamInt(key string, val int64) {
	if c.Params == nil {
		c.Params = make(map[string]int64)
	}
	c.Params[key] = val
}

// EffectiveLang resolves the active language ("zh" or "en") using:
// 1. User's explicit UI override ("zh" | "en"),
// 2. Antigravity software's live hostContext.locale synced to HostLocale,
// 3. Process environment locale fallback (ANTIGRAVITY_LOCALE / LC_ALL / LC_MESSAGES / LANG).
func (c WatchdogConfig) EffectiveLang() string {
	switch strings.ToLower(strings.TrimSpace(c.Locale)) {
	case "zh", "zh-cn", "zh-tw", "zh-hk":
		return "zh"
	case "en", "en-us", "en-gb":
		return "en"
	}
	if hl := strings.ToLower(strings.TrimSpace(c.HostLocale)); hl != "" {
		if strings.HasPrefix(hl, "zh") {
			return "zh"
		}
		return "en"
	}
	for _, envKey := range []string{"ANTIGRAVITY_LOCALE", "LC_ALL", "LC_MESSAGES", "LANG"} {
		if v := strings.ToLower(strings.TrimSpace(os.Getenv(envKey))); v != "" {
			if strings.Contains(v, "zh") {
				return "zh"
			}
			if strings.HasPrefix(v, "en") {
				return "en"
			}
		}
	}
	return "en"
}

func tr(c WatchdogConfig, zh, en string) string {
	if c.EffectiveLang() == "zh" {
		return zh
	}
	return en
}

type CustomRule struct {
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	Enabled     bool    `json:"enabled"`
	Source      string  `json:"source,omitempty"` // "user" (default) | "file" (from rules.d/*.json)
	Metric      string  `json:"metric"`
	Operator    string  `json:"operator"`
	Threshold   float64 `json:"threshold"`
	TextPattern string  `json:"textPattern"`
	MinOutTok   int64   `json:"minOutTok"`
	ModelFilter string  `json:"modelFilter"`
	Message     string  `json:"message"`
}

func DefaultConfig() WatchdogConfig {
	cfg := WatchdogConfig{
		Modes:       make(map[string]ModuleMode),
		Params:      make(map[string]int64),
		CustomRules: []CustomRule{},
	}
	for _, c := range BuiltinCases {
		cfg.Modes[c.ID] = ModeMonitor
		for _, opt := range c.Options {
			cfg.Params[c.ID+"."+opt.Key] = opt.Default
		}
	}
	return cfg
}

func normalizeMode(m ModuleMode, allowProtect bool) ModuleMode {
	switch m {
	case ModeOff:
		return ModeOff
	case ModeProtect:
		if allowProtect {
			return ModeProtect
		}
		return ModeMonitor
	default:
		return ModeMonitor
	}
}

func sanitizeConfig(c WatchdogConfig) WatchdogConfig {
	if c.Modes == nil {
		c.Modes = make(map[string]ModuleMode)
	}
	if c.Params == nil {
		c.Params = make(map[string]int64)
	}
	if c.DisabledFileIDs == nil {
		c.DisabledFileIDs = make(map[string]bool)
	}
	migrate := func(id string, leg ModuleMode) {
		if leg != "" {
			if _, exists := c.Modes[id]; !exists {
				c.Modes[id] = leg
			}
		}
	}
	migrate("pro_routing", c.LegacyProMode)
	migrate("cold_compact", c.LegacyCompactMode)
	migrate("zero_thinking", c.LegacyZeroMode)
	migrate("backend_variant", c.LegacyVariantMode)
	migrate("blind_edit", c.LegacyBlindMode)
	if c.LegacyColdTokens > 0 {
		if _, ok := c.Params["cold_compact.threshold_tokens"]; !ok {
			c.Params["cold_compact.threshold_tokens"] = c.LegacyColdTokens
		}
	}
	if c.LegacyColdIdleMin > 0 {
		if _, ok := c.Params["cold_compact.idle_minutes"]; !ok {
			c.Params["cold_compact.idle_minutes"] = c.LegacyColdIdleMin
		}
	}
	c.LegacyProMode, c.LegacyCompactMode, c.LegacyZeroMode, c.LegacyVariantMode, c.LegacyBlindMode = "", "", "", "", ""
	c.LegacyColdTokens, c.LegacyColdIdleMin = 0, 0

	for _, def := range BuiltinCases {
		raw, exists := c.Modes[def.ID]
		if !exists {
			c.Modes[def.ID] = ModeMonitor
		} else {
			c.Modes[def.ID] = normalizeMode(raw, def.AllowProtect)
		}
		for _, opt := range def.Options {
			pk := def.ID + "." + opt.Key
			if _, ok := c.Params[pk]; !ok {
				c.Params[pk] = opt.Default
			}
		}
	}
	if c.CustomRules == nil {
		c.CustomRules = []CustomRule{}
	}
	switch strings.ToLower(strings.TrimSpace(c.Locale)) {
	case "zh", "en":
		c.Locale = strings.ToLower(strings.TrimSpace(c.Locale))
	default:
		c.Locale = "auto"
	}
	return c
}

var overrideDataDir string

func pluginStateDir() string {
	if overrideDataDir != "" {
		return overrideDataDir
	}
	if pd := strings.TrimSpace(os.Getenv("PLUGIN_DATA")); pd != "" {
		return pd
	}
	if home, err := os.UserHomeDir(); err == nil {
		for _, sub := range []string{"antigravity", "antigravity-cli", "antigravity-ide"} {
			cand := filepath.Join(home, ".gemini", sub, "plugin_data", "model-watchdog")
			if st, err := os.Stat(cand); err == nil && st.IsDir() {
				return cand
			}
		}
		for _, sub := range []string{"antigravity", "antigravity-cli", "antigravity-ide"} {
			parent := filepath.Join(home, ".gemini", sub, "plugin_data")
			if st, err := os.Stat(parent); err == nil && st.IsDir() {
				return filepath.Join(parent, "model-watchdog")
			}
		}
	}
	if exe, err := os.Executable(); err == nil {
		root := filepath.Dir(filepath.Dir(exe))
		if _, err := os.Stat(filepath.Join(root, "plugin.json")); err == nil {
			return filepath.Join(root, "state")
		}
	}
	return filepath.Join(os.TempDir(), "antigravity-model-watchdog")
}

func pluginRootDir() string {
	if pr := strings.TrimSpace(os.Getenv("PLUGIN_ROOT")); pr != "" {
		return pr
	}
	if exe, err := os.Executable(); err == nil {
		root := filepath.Dir(filepath.Dir(exe))
		if _, err := os.Stat(filepath.Join(root, "plugin.json")); err == nil {
			return root
		}
	}
	if wd, err := os.Getwd(); err == nil {
		return wd
	}
	return "."
}

func stripBOM(b []byte) []byte {
	return bytes.TrimPrefix(b, []byte{0xEF, 0xBB, 0xBF})
}

func atomicWriteFile(targetPath string, content []byte) {
	dir := filepath.Dir(targetPath)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return
	}
	tmp, err := os.CreateTemp(dir, ".wd_*.tmp")
	if err != nil {
		return
	}
	tmpName := tmp.Name()
	if _, err := tmp.Write(content); err != nil {
		_ = tmp.Close()
		_ = os.Remove(tmpName)
		return
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpName)
		return
	}
	for attempt := 0; attempt < 3; attempt++ {
		if err := os.Rename(tmpName, targetPath); err == nil {
			return
		}
		time.Sleep(time.Duration(5*(attempt+1)) * time.Millisecond)
	}
	_ = os.Remove(tmpName)
}

func configPath() string { return filepath.Join(pluginStateDir(), "watchdog_config.json") }

// LoadConfig reads user-saved config and overlays live rules.d/*.json files (tagged Source="file"
// so disk edits/deletions to rules.d/*.json always take effect immediately and never bake into watchdog_config.json!).
func LoadConfig() WatchdogConfig {
	var cfg WatchdogConfig
	if b, err := os.ReadFile(configPath()); err == nil {
		_ = json.Unmarshal(stripBOM(b), &cfg)
	}
	cfg = sanitizeConfig(cfg)

	userOnly := make([]CustomRule, 0)
	existing := make(map[string]bool)
	for _, r := range cfg.CustomRules {
		if r.Source == "file" {
			continue
		}
		r.Source = "user"
		userOnly = append(userOnly, r)
		existing[r.ID] = true
	}
	cfg.CustomRules = userOnly

	seenDirs := make(map[string]bool)
	for _, rulesDir := range []string{
		filepath.Join(pluginStateDir(), "rules.d"),
		filepath.Join(pluginRootDir(), "rules.d"),
	} {
		cleanDir := filepath.Clean(rulesDir)
		if seenDirs[cleanDir] {
			continue
		}
		seenDirs[cleanDir] = true
		entries, err := os.ReadDir(cleanDir)
		if err != nil {
			continue
		}
		for _, e := range entries {
			if e.IsDir() || !strings.HasSuffix(e.Name(), ".json") {
				continue
			}
			b, err := os.ReadFile(filepath.Join(cleanDir, e.Name()))
			if err != nil {
				continue
			}
			var r CustomRule
			if json.Unmarshal(stripBOM(b), &r) == nil && r.ID != "" && !existing[r.ID] {
				r.Source = "file"
				if cfg.DisabledFileIDs[r.ID] {
					r.Enabled = false
				}
				cfg.CustomRules = append(cfg.CustomRules, r)
				existing[r.ID] = true
			}
		}
	}
	return cfg
}

// SaveConfig persists ONLY user-created rules and disabled overrides for file-based rules,
// preventing rules.d/*.json entries from permanently baking into watchdog_config.json.
func SaveConfig(cfg WatchdogConfig) WatchdogConfig {
	cfg = sanitizeConfig(cfg)
	var persistedRules []CustomRule
	for _, r := range cfg.CustomRules {
		if r.Source == "file" {
			if !r.Enabled {
				cfg.DisabledFileIDs[r.ID] = true
			} else {
				delete(cfg.DisabledFileIDs, r.ID)
			}
			continue
		}
		r.Source = "user"
		persistedRules = append(persistedRules, r)
	}
	diskCfg := cfg
	diskCfg.CustomRules = persistedRules
	diskCfg.UpdatedAt = time.Now().Unix()
	if b, err := json.MarshalIndent(diskCfg, "", "  "); err == nil {
		atomicWriteFile(configPath(), append(b, '\n'))
	}
	return LoadConfig()
}

// --- L0 Race-Free Per-Session State & Isolated Marker Files ---

type SessionHotState struct {
	ConversationID   string  `json:"conversationId"`
	LastGenIdx       int64   `json:"lastGenIdx"`
	DBMtimeNano      int64   `json:"dbMtimeNano"`
	DBSize           int64   `json:"dbSize"`
	LastTotalTokens  int64   `json:"lastTotalTokens"`
	LastUncachedIn   int64   `json:"lastUncachedIn"`
	LastCachedIn     int64   `json:"lastCachedIn"`
	LastThinkRatio   float64 `json:"lastThinkRatio"`
	LastModelLabel     string  `json:"lastModelLabel"`
	LastModelStr       string  `json:"lastModelStr"`
	LastActiveUnix     int64   `json:"lastActiveUnix"`
	ColdGateBypassAt   int64   `json:"coldGateBypassAt"`
	ShallowThinkStreak int     `json:"shallowThinkStreak,omitempty"`
}

func sanitizeIdentifier(id string) string {
	safe := strings.Map(func(r rune) rune {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
			return r
		}
		return '_'
	}, id)
	if safe == "" {
		return "default"
	}
	if len(safe) > 64 {
		return safe[:64]
	}
	return safe
}

func sessionDirPath(convID string) string {
	return filepath.Join(pluginStateDir(), "sessions", sanitizeIdentifier(convID))
}

func sessionStatePath(convID string) string {
	return filepath.Join(sessionDirPath(convID), "cursor.json")
}

func LoadSessionHotState(convID string) SessionHotState {
	st := SessionHotState{ConversationID: convID, LastGenIdx: -1}
	if convID == "" {
		return st
	}
	if b, err := os.ReadFile(sessionStatePath(convID)); err == nil {
		_ = json.Unmarshal(stripBOM(b), &st)
	}
	return st
}

func SaveSessionHotState(st SessionHotState) {
	if st.ConversationID == "" {
		return
	}
	if b, err := json.Marshal(st); err == nil {
		atomicWriteFile(sessionStatePath(st.ConversationID), append(b, '\n'))
	}
}

func seenFileMarkerPath(convID, cleanFilePath string) string {
	sum := sha256.Sum256([]byte(cleanFilePath))
	return filepath.Join(sessionDirPath(convID), "seen_"+hex.EncodeToString(sum[:8]))
}

func HasSeenFile(convID, cleanFilePath string) bool {
	if convID == "" || cleanFilePath == "" {
		return false
	}
	_, err := os.Stat(seenFileMarkerPath(convID, cleanFilePath))
	return err == nil
}

func MarkFileSeen(convID, cleanFilePath string) {
	if convID == "" || cleanFilePath == "" {
		return
	}
	p := seenFileMarkerPath(convID, cleanFilePath)
	if _, err := os.Stat(p); err == nil {
		return
	}
	atomicWriteFile(p, []byte("1\n"))
}

func cooldownMarkerPath(convID, key string) string {
	sum := sha256.Sum256([]byte(key))
	return filepath.Join(sessionDirPath(convID), "cd_"+sanitizeIdentifier(key)+"_"+hex.EncodeToString(sum[:4]))
}

func GetCooldownUnix(convID, key string) int64 {
	if convID == "" || key == "" {
		return 0
	}
	b, err := os.ReadFile(cooldownMarkerPath(convID, key))
	if err != nil {
		return 0
	}
	v, _ := strconv.ParseInt(strings.TrimSpace(string(b)), 10, 64)
	return v
}

func SetCooldownUnix(convID, key string, ts int64) {
	if convID == "" || key == "" {
		return
	}
	atomicWriteFile(cooldownMarkerPath(convID, key), []byte(strconv.FormatInt(ts, 10)+"\n"))
}

func ClearCooldown(convID, key string) {
	if convID == "" || key == "" {
		return
	}
	_ = os.Remove(cooldownMarkerPath(convID, key))
}

// --- L1 Probe Cache (1-Hour Lazy Tier-Alias Probe, Strictly Bounded <=1.2s) ---

type ProbeCache struct {
	ProbeVersion       int               `json:"probeVersion,omitempty"`
	CheckedAt          int64             `json:"checkedAt"`
	ProTarget          string            `json:"proTarget"`
	FlashTarget        string            `json:"flashTarget,omitempty"`
	FlashLiteTarget    string            `json:"flashLiteTarget,omitempty"`
	BugActive          bool              `json:"bugActive"`
	ProbeKnown         bool              `json:"probeKnown"`
	MaxParallelTools   int64             `json:"maxParallelTools"`
	ParallelProbeKnown bool              `json:"parallelProbeKnown"`
	SerialToolsBug     bool              `json:"serialToolsBug"`
	SourceDB           string            `json:"sourceDb,omitempty"`
	CleanSince         int64             `json:"cleanSince"`
	RetireNotified     bool              `json:"retireNotified"`
	DisplayByModelID   map[string]string `json:"displayByModelId,omitempty"`
}

func envInt64(key string, fallback int64) int64 {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return fallback
	}
	v, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || v < 0 {
		return fallback
	}
	return v
}

func probeCachePath() string { return filepath.Join(pluginStateDir(), "probe_cache.json") }

func loadProbeCache() (ProbeCache, bool) {
	b, err := os.ReadFile(probeCachePath())
	if err != nil {
		return ProbeCache{}, false
	}
	var c ProbeCache
	if err := json.Unmarshal(stripBOM(b), &c); err != nil {
		return ProbeCache{}, false
	}
	return c, true
}

func saveProbeCache(c ProbeCache) {
	if b, err := json.MarshalIndent(c, "", "  "); err == nil {
		atomicWriteFile(probeCachePath(), append(b, '\n'))
	}
}

func deriveConversationsDirFromTranscript(transcriptPath string) string {
	if transcriptPath == "" {
		return ""
	}
	cur := filepath.Clean(transcriptPath)
	for depth := 0; depth < 8; depth++ {
		parent := filepath.Dir(cur)
		if parent == cur {
			break
		}
		if strings.EqualFold(filepath.Base(cur), "brain") {
			return filepath.Join(parent, "conversations")
		}
		cur = parent
	}
	return ""
}

func discoverConversationDirs(transcriptPath string) []string {
	var dirs []string
	seen := make(map[string]bool)
	addDir := func(d string) {
		if d == "" || seen[d] {
			return
		}
		if st, err := os.Stat(d); err == nil && st.IsDir() {
			seen[d] = true
			dirs = append(dirs, d)
		}
	}
	if envDir := strings.TrimSpace(os.Getenv("WATCHDOG_CONV_DIR")); envDir != "" {
		addDir(envDir)
		return dirs
	}
	if convDir := deriveConversationsDirFromTranscript(transcriptPath); convDir != "" {
		addDir(convDir)
	}
	// Prioritize the active host's own conversations dir (e.g. Desktop ~/.gemini/antigravity/conversations
	// vs CLI ~/.gemini/antigravity-cli/conversations) derived from PLUGIN_DATA / pluginStateDir().
	if stateDir := pluginStateDir(); stateDir != "" {
		hostRoot := filepath.Dir(filepath.Dir(filepath.Clean(stateDir)))
		if strings.EqualFold(filepath.Base(filepath.Dir(filepath.Clean(stateDir))), "plugin_data") {
			addDir(filepath.Join(hostRoot, "conversations"))
		}
	}
	if home, err := os.UserHomeDir(); err == nil {
		for _, sub := range []string{"antigravity", "antigravity-cli", "antigravity-ide"} {
			addDir(filepath.Join(home, ".gemini", sub, "conversations"))
		}
	}
	return dirs
}

func findConversationDBPath(transcriptPath, convID string) string {
	if convID == "" {
		return ""
	}
	for _, d := range discoverConversationDirs(transcriptPath) {
		p := filepath.Join(d, convID+".db")
		if st, err := os.Stat(p); err == nil && !st.IsDir() && st.Size() > 0 {
			return p
		}
	}
	return ""
}

func effectiveDBSignature(dbPath string, info os.FileInfo) (mtimeNano int64, totalSize int64) {
	mtimeNano = info.ModTime().UnixNano()
	totalSize = info.Size()
	if walSt, err := os.Stat(dbPath + "-wal"); err == nil {
		if walSt.ModTime().UnixNano() > mtimeNano {
			mtimeNano = walSt.ModTime().UnixNano()
		}
		totalSize += walSt.Size()
	}
	return mtimeNano, totalSize
}

func probeExecutorFromDB(dbPath string) (map[string]string, int64, bool, error) {
	blobs, err := QueryLatestExecutorMetadata(dbPath, 2, 220*time.Millisecond)
	if err != nil || len(blobs) == 0 {
		return nil, 0, false, err
	}
	var mappings map[string]string
	var maxParallel int64
	var parallelKnown bool
	for _, blob := range blobs {
		if len(mappings) == 0 {
			if m := extractModelMappings(blob); len(m) > 0 {
				mappings = m
			}
		}
		if !parallelKnown {
			if lim, ok := extractMaxParallelTools(blob); ok {
				maxParallel = lim
				parallelKnown = true
			}
		}
		if len(mappings) > 0 && parallelKnown {
			break
		}
	}
	return mappings, maxParallel, parallelKnown, nil
}

func getProbeState(transcriptPath, convID string, force bool, nowUnix int64) ProbeCache {
	if nowUnix <= 0 {
		nowUnix = time.Now().Unix()
	}
	ttl := envInt64("WATCHDOG_PROBE_TTL_SEC", defaultProbeTTLSec)
	prev, hasPrev := loadProbeCache()
	// Refresh once immediately when upgrading a real v1.3.x disk cache (SourceDB != "" && ProbeVersion < 2).
	needsUpgradeProbe := hasPrev && prev.SourceDB != "" && prev.ProbeVersion < 2
	if !force && hasPrev && !needsUpgradeProbe {
		effTTL := ttl
		if !prev.ProbeKnown && effTTL > retryOnUnknownTTLSec {
			effTTL = retryOnUnknownTTLSec
		}
		if nowUnix >= prev.CheckedAt && nowUnix-prev.CheckedAt < effTTL {
			return prev
		}
	}

	type cand struct {
		path  string
		tier  int // 2 = active conversation DB, 1 = active host conversations dir, 0 = fallback sibling dirs
		mtime int64
	}
	var cands []cand
	if direct := findConversationDBPath(transcriptPath, convID); direct != "" {
		if st, err := os.Stat(direct); err == nil {
			mt, _ := effectiveDBSignature(direct, st)
			cands = append(cands, cand{path: direct, tier: 2, mtime: mt})
		}
	}
	dirs := discoverConversationDirs(transcriptPath)
	for dirIdx, dir := range dirs {
		entries, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		tier := 0
		if dirIdx == 0 && len(dirs) > 1 {
			tier = 1
		}
		for _, e := range entries {
			if e.IsDir() || !strings.HasSuffix(e.Name(), ".db") {
				continue
			}
			full := filepath.Join(dir, e.Name())
			if info, err := e.Info(); err == nil && info.Size() > 0 {
				mt, _ := effectiveDBSignature(full, info)
				cands = append(cands, cand{path: full, tier: tier, mtime: mt})
			}
		}
	}
	sort.Slice(cands, func(i, j int) bool {
		if cands[i].tier != cands[j].tier {
			return cands[i].tier > cands[j].tier
		}
		return cands[i].mtime > cands[j].mtime
	})

	var mappings map[string]string
	var maxParallel int64
	var parallelKnown bool
	var sourceDB string
	seen := make(map[string]bool)
	checked := 0
	deadline := time.Now().Add(1200 * time.Millisecond)
	for _, c := range cands {
		if seen[c.path] {
			continue
		}
		seen[c.path] = true
		checked++
		if checked > 16 || time.Now().After(deadline) {
			break
		}
		m, pLim, pOK, err := probeExecutorFromDB(c.path)
		if err != nil {
			continue
		}
		if !parallelKnown && pOK {
			maxParallel = pLim
			parallelKnown = true
		}
		if m != nil && m["pro"] != "" {
			mappings = m
			if pOK {
				maxParallel = pLim
				parallelKnown = true
			}
			sourceDB = filepath.Base(c.path)
			break
		}
	}

	next := ProbeCache{
		ProbeVersion:       2,
		CheckedAt:          nowUnix,
		CleanSince:         prev.CleanSince,
		RetireNotified:     prev.RetireNotified,
		MaxParallelTools:   maxParallel,
		ParallelProbeKnown: parallelKnown,
		SerialToolsBug:     parallelKnown && maxParallel <= 1,
	}
	if mappings == nil || mappings["pro"] == "" {
		if hasPrev && prev.ProbeKnown {
			next = prev
			next.ProbeVersion = 2
			next.CheckedAt = nowUnix
			if parallelKnown {
				next.MaxParallelTools = maxParallel
				next.ParallelProbeKnown = true
				next.SerialToolsBug = maxParallel <= 1
			}
		} else {
			next.BugActive = false
			next.ProbeKnown = false
		}
		saveProbeCache(next)
		return next
	}

	proTarget := mappings["pro"]
	bugActive := strings.Contains(strings.ToLower(proTarget), "helium")
	displayByID := make(map[string]string)
	for label, id := range mappings {
		low := strings.ToLower(label)
		if low == "pro" || low == "flash" || low == "flash_lite" || low == "inherit" {
			continue
		}
		displayByID[id] = label
	}

	next.ProTarget = proTarget
	next.FlashTarget = mappings["flash"]
	next.FlashLiteTarget = mappings["flash_lite"]
	next.BugActive = bugActive
	next.ProbeKnown = true
	next.SourceDB = sourceDB
	next.DisplayByModelID = displayByID
	if bugActive {
		next.CleanSince = 0
		next.RetireNotified = false
	} else if next.CleanSince == 0 {
		next.CleanSince = nowUnix
	}
	saveProbeCache(next)
	return next
}

// --- L1 Incremental Rollup Cache & L2 24-Hour Baselines ---

type DBFileBookmark struct {
	MtimeNano int64           `json:"mtimeNano"`
	TotalSize int64           `json:"totalSize"`
	Turns     []GenTurnMetric `json:"turns"`
}

type RollupStore struct {
	Version   int                       `json:"version"`
	UpdatedAt int64                     `json:"updatedAt"`
	Files     map[string]DBFileBookmark `json:"files"`
}

type ModelBaseline struct {
	ModelKey       string  `json:"modelKey"`
	SampleCount    int     `json:"sampleCount"`
	AggThinkRatio  float64 `json:"aggThinkRatio"`
	MedThinkRatio  float64 `json:"medThinkRatio"`
	ZeroThinkCount int     `json:"zeroThinkCount"`
	P50TTFTSec     float64 `json:"p50TtftSec"`
	P90TTFTSec     float64 `json:"p90TtftSec"`
	MedDecodeTps   float64 `json:"medDecodeTps"`
}

type BaselineStore struct {
	ComputedAt      int64                    `json:"computedAt"`
	WindowDays      int                      `json:"windowDays"`
	SchemaHealthy   bool                     `json:"schemaHealthy"`
	SchemaMatchRate float64                  `json:"schemaMatchRate"`
	Models          map[string]ModelBaseline `json:"models"`
}

func rollupCachePath() string   { return filepath.Join(pluginStateDir(), "rollup_cache.json") }
func baselineCachePath() string { return filepath.Join(pluginStateDir(), "baselines_cache.json") }

const currentRollupSchemaVersion = 2

func RefreshIncrementalRollup(transcriptPath string) ([]GenTurnMetric, int, int, time.Duration) {
	start := time.Now()
	store := RollupStore{
		Version: currentRollupSchemaVersion,
		Files:   make(map[string]DBFileBookmark),
	}
	if b, err := os.ReadFile(rollupCachePath()); err == nil {
		var disk RollupStore
		if json.Unmarshal(stripBOM(b), &disk) == nil && disk.Version == currentRollupSchemaVersion && disk.Files != nil {
			store = disk
		}
	}

	present := make(map[string]bool)
	reindexed := 0
	cachedHits := 0
	dirty := false

	for _, dir := range discoverConversationDirs(transcriptPath) {
		entries, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		for _, e := range entries {
			if e.IsDir() || !strings.HasSuffix(e.Name(), ".db") {
				continue
			}
			full := filepath.Join(dir, e.Name())
			info, err := e.Info()
			if err != nil || info.Size() == 0 {
				continue
			}
			present[full] = true
			mtNano, totSize := effectiveDBSignature(full, info)
			if prev, ok := store.Files[full]; ok && prev.MtimeNano == mtNano && prev.TotalSize == totSize {
				cachedHits++
				continue
			}
			turns, err := QueryAllTurnsAndTimestamps(full, mtNano/1e9)
			if err != nil {
				continue
			}
			store.Files[full] = DBFileBookmark{
				MtimeNano: mtNano,
				TotalSize: totSize,
				Turns:     turns,
			}
			reindexed++
			dirty = true
		}
	}

	for k := range store.Files {
		if !present[k] {
			delete(store.Files, k)
			dirty = true
		}
	}

	if dirty {
		store.UpdatedAt = time.Now().Unix()
		if b, err := json.Marshal(store); err == nil {
			atomicWriteFile(rollupCachePath(), b)
		}
	}

	seenReq := make(map[string]bool, 16384)
	var all []GenTurnMetric
	paths := make([]string, 0, len(store.Files))
	for p := range store.Files {
		paths = append(paths, p)
	}
	sort.Strings(paths)

	for _, p := range paths {
		for _, t := range store.Files[p].Turns {
			if t.RequestID != "" {
				if seenReq[t.RequestID] {
					continue
				}
				seenReq[t.RequestID] = true
			}
			all = append(all, t)
		}
	}
	sort.Slice(all, func(i, j int) bool {
		if all[i].TimestampUnix != all[j].TimestampUnix {
			return all[i].TimestampUnix < all[j].TimestampUnix
		}
		return all[i].GenIdx < all[j].GenIdx
	})
	return all, cachedHits, reindexed, time.Since(start)
}

func percentileFloat(sorted []float64, q float64) float64 {
	if len(sorted) == 0 {
		return 0
	}
	idx := int(math.Round(q * float64(len(sorted)-1)))
	if idx < 0 {
		idx = 0
	}
	if idx >= len(sorted) {
		idx = len(sorted) - 1
	}
	return sorted[idx]
}

// LoadBaselinesFastForHook is O(1) (~0.1ms): it reads baselines_cache.json if present
// (even if >24h old) and NEVER triggers a multi-DB RefreshIncrementalRollup inside a
// synchronous lifecycle hook, guaranteeing zero 3.5s hook timeout livelocks!
func LoadBaselinesFastForHook() BaselineStore {
	if b, err := os.ReadFile(baselineCachePath()); err == nil {
		var cached BaselineStore
		if json.Unmarshal(stripBOM(b), &cached) == nil && cached.ComputedAt > 0 {
			return cached
		}
	}
	return BaselineStore{
		SchemaHealthy:   true,
		SchemaMatchRate: 1.0,
		Models:          make(map[string]ModelBaseline),
	}
}

func GetOrComputeBaselines(force bool, turns []GenTurnMetric) BaselineStore {
	now := time.Now().Unix()
	if !force {
		if b, err := os.ReadFile(baselineCachePath()); err == nil {
			var cached BaselineStore
			if json.Unmarshal(stripBOM(b), &cached) == nil &&
				cached.ComputedAt > 0 && now >= cached.ComputedAt && now-cached.ComputedAt < defaultBaselineTTLSec {
				return cached
			}
		}
	}
	if turns == nil {
		turns, _, _, _ = RefreshIncrementalRollup("")
	}

	cutoff := now - 14*86400
	byModel := make(map[string][]GenTurnMetric)
	schemaTotal := 0
	schemaOK := 0

	for _, t := range turns {
		if t.OutTok <= 0 {
			continue
		}
		if t.TimestampUnix >= cutoff {
			schemaTotal++
			if t.SchemaConsistent {
				schemaOK++
			}
			key := t.ModelStr
			if key == "" {
				key = t.ModelLabel
			}
			if key != "" {
				byModel[key] = append(byModel[key], t)
			}
		}
	}

	matchRate := 1.0
	if schemaTotal > 0 {
		matchRate = float64(schemaOK) / float64(schemaTotal)
	}
	bs := BaselineStore{
		ComputedAt:      now,
		WindowDays:      14,
		SchemaHealthy:   matchRate >= 0.90,
		SchemaMatchRate: matchRate,
		Models:          make(map[string]ModelBaseline),
	}

	for key, grp := range byModel {
		var ratios, ttfts, speeds []float64
		var totOut, totThink int64
		zeroCnt := 0
		for _, x := range grp {
			totOut += x.OutTok
			totThink += x.ThinkTok
			ratios = append(ratios, x.ThinkRatio)
			if x.ThinkTok == 0 {
				zeroCnt++
			}
			if x.TTFTSec > 0 {
				ttfts = append(ttfts, x.TTFTSec)
			}
			if x.DecodeTokPerSec > 0 {
				speeds = append(speeds, x.DecodeTokPerSec)
			}
		}
		sort.Float64s(ratios)
		sort.Float64s(ttfts)
		sort.Float64s(speeds)
		aggRatio := 0.0
		if totOut > 0 {
			aggRatio = float64(totThink) / float64(totOut)
		}
		bs.Models[key] = ModelBaseline{
			ModelKey:       key,
			SampleCount:    len(grp),
			AggThinkRatio:  aggRatio,
			MedThinkRatio:  percentileFloat(ratios, 0.50),
			ZeroThinkCount: zeroCnt,
			P50TTFTSec:     percentileFloat(ttfts, 0.50),
			P90TTFTSec:     percentileFloat(ttfts, 0.90),
			MedDecodeTps:   percentileFloat(speeds, 0.50),
		}
	}

	if b, err := json.MarshalIndent(bs, "", "  "); err == nil {
		atomicWriteFile(baselineCachePath(), append(b, '\n'))
	}
	return bs
}

// --- Event Log (Bounded with Automatic Compaction at 256 KB) ---

type WatchdogEvent struct {
	Timestamp      string  `json:"ts"`
	UnixTS         int64   `json:"unixTs"`
	Module         string  `json:"module"`
	Mode           string  `json:"mode"`
	Action         string  `json:"action"`
	Severity       string  `json:"severity"`
	ConversationID string  `json:"conversationId,omitempty"`
	ModelLabel     string  `json:"modelLabel,omitempty"`
	ModelStr       string  `json:"modelStr,omitempty"`
	Summary        string  `json:"summary"`
	SummaryEn      string  `json:"summaryEn,omitempty"`
	Detail         string  `json:"detail,omitempty"`
	MetricValue    float64 `json:"metricValue,omitempty"`
}

func eventsLogPath() string { return filepath.Join(pluginStateDir(), "watchdog_events.jsonl") }

func RecordEvent(ev WatchdogEvent) {
	dir := pluginStateDir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return
	}
	now := time.Now().UTC()
	if ev.Timestamp == "" {
		ev.Timestamp = now.Format(time.RFC3339)
	}
	if ev.UnixTS == 0 {
		ev.UnixTS = now.Unix()
	}
	b, err := json.Marshal(ev)
	if err != nil {
		return
	}
	p := eventsLogPath()
	f, err := os.OpenFile(p, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		return
	}
	_, _ = f.Write(append(b, '\n'))
	st, statErr := f.Stat()
	_ = f.Close()

	// Rotate/compact if log grows past 256 KB (keep latest 400 lines atomically)
	if statErr == nil && st.Size() > 256*1024 {
		if raw, rerr := os.ReadFile(p); rerr == nil {
			lines := strings.Split(strings.TrimSpace(string(raw)), "\n")
			if len(lines) > 400 {
				kept := strings.Join(lines[len(lines)-400:], "\n") + "\n"
				atomicWriteFile(p, []byte(kept))
			}
		}
	}
}

func LoadRecentEvents(limit int) []WatchdogEvent {
	b, err := os.ReadFile(eventsLogPath())
	if err != nil {
		return []WatchdogEvent{}
	}
	lines := strings.Split(strings.TrimSpace(string(b)), "\n")
	out := make([]WatchdogEvent, 0)
	for i := len(lines) - 1; i >= 0 && len(out) < limit; i-- {
		ln := strings.TrimSpace(lines[i])
		if ln == "" {
			continue
		}
		var ev WatchdogEvent
		if json.Unmarshal([]byte(ln), &ev) == nil {
			out = append(out, ev)
		}
	}
	return out
}

func ClearEventsLog() { _ = os.Remove(eventsLogPath()) }
