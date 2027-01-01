package main

import (
	"context"
	"database/sql"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"google.golang.org/protobuf/encoding/protowire"
	_ "modernc.org/sqlite"
)

type GenRawRow struct {
	Idx  int64
	Data []byte
}

type GenTurnMetric struct {
	GenIdx           int64   `json:"genIdx"`
	ConversationID   string  `json:"conversationId"`
	RequestID        string  `json:"requestId"`
	TrajectorySource string  `json:"source,omitempty"`
	SubagentType     string  `json:"subagentType,omitempty"`
	IsSubagent       bool    `json:"isSubagent,omitempty"`
	LastStepIndex    int64   `json:"lastStepIndex"`
	TimestampUnix    int64   `json:"ts"`
	ModelLabel       string  `json:"modelLabel"`
	ModelStr         string  `json:"modelStr"`
	UncachedIn       int64   `json:"uncachedIn"`
	CachedIn         int64   `json:"cachedIn"`
	TotalIn          int64   `json:"totalIn"`
	OutTok           int64   `json:"outTok"`
	ThinkTok         int64   `json:"thinkTok"`
	VisTok           int64   `json:"visTok"`
	HasThinkField    bool    `json:"hasThinkField"`
	HasVisField      bool    `json:"hasVisField"`
	TTFTSec          float64 `json:"ttftSec"`
	StreamSec        float64 `json:"streamSec"`
	DecodeTokPerSec  float64 `json:"decodeTps"`
	ThinkRatio       float64 `json:"thinkRatio"`
	SchemaConsistent bool    `json:"schemaOk"`
}

func isWindowsDrivePath(p string) bool {
	return len(p) >= 3 &&
		((p[0] >= 'A' && p[0] <= 'Z') || (p[0] >= 'a' && p[0] <= 'z')) &&
		p[1] == ':' && (p[2] == '\\' || p[2] == '/')
}

// formatSQLiteFileURI converts an absolute POSIX or Windows path into an RFC 8089 file: URI
// with percent-encoding for spaces, '#', '%', and CJK characters.
func formatSQLiteFileURI(rawPath string, busyTimeoutMS int, immutable bool) string {
	var uncHost, slashed string
	if isWindowsDrivePath(rawPath) {
		slashed = "/" + strings.ReplaceAll(rawPath, "\\", "/")
	} else if strings.HasPrefix(rawPath, `\\`) {
		trimmed := strings.TrimLeft(strings.ReplaceAll(rawPath, "\\", "/"), "/")
		if idx := strings.IndexByte(trimmed, '/'); idx > 0 {
			uncHost = trimmed[:idx]
			slashed = trimmed[idx:]
		} else {
			uncHost = trimmed
			slashed = "/"
		}
	} else {
		abs, err := filepath.Abs(rawPath)
		if err != nil {
			abs = rawPath
		}
		slashed = filepath.ToSlash(abs)
		if !strings.HasPrefix(slashed, "/") {
			slashed = "/" + slashed
		}
	}
	if busyTimeoutMS <= 0 {
		busyTimeoutMS = 400
	}
	u := url.URL{Scheme: "file", Host: uncHost, Path: slashed}
	q := "mode=ro&_pragma=query_only(1)&_pragma=busy_timeout(" + strconv.Itoa(busyTimeoutMS) + ")"
	if immutable {
		q += "&immutable=1"
	}
	return u.String() + "?" + q
}

func sqliteReadOnlyURI(dbPath string, immutable bool) string {
	return formatSQLiteFileURI(dbPath, 400, immutable)
}

func openReadOnlyConnWithTimeout(ctx context.Context, dbPath string, busyMS int) (*sql.DB, error) {
	tryOpen := func(immutable bool) (*sql.DB, error) {
		db, err := sql.Open("sqlite", formatSQLiteFileURI(dbPath, busyMS, immutable))
		if err != nil {
			return nil, err
		}
		db.SetMaxOpenConns(1)
		db.SetMaxIdleConns(0)
		if err := db.PingContext(ctx); err != nil {
			_ = db.Close()
			return nil, err
		}
		return db, nil
	}
	if db, err := tryOpen(false); err == nil {
		return db, nil
	}
	// Never use immutable=1 when a live -wal file exists (would bypass WAL snapshot isolation!)
	if _, walErr := os.Stat(dbPath + "-wal"); walErr == nil {
		return nil, walErr
	}
	return tryOpen(true)
}

func QueryLatestExecutorMetadata(dbPath string, limit int, timeout time.Duration) ([][]byte, error) {
	if limit <= 0 {
		limit = 1
	}
	if timeout <= 0 {
		timeout = 300 * time.Millisecond
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()

	db, err := openReadOnlyConnWithTimeout(ctx, dbPath, 150)
	if err != nil {
		return nil, err
	}
	defer db.Close()

	rows, err := db.QueryContext(ctx, "SELECT data FROM executor_metadata ORDER BY idx DESC LIMIT ?", limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out [][]byte
	for rows.Next() {
		var blob []byte
		if rows.Scan(&blob) == nil && len(blob) > 0 {
			cp := make([]byte, len(blob))
			copy(cp, blob)
			out = append(out, cp)
		}
	}
	return out, rows.Err()
}

func QueryGenMetadataAfter(dbPath string, afterIdx int64) ([]GenRawRow, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 900*time.Millisecond)
	defer cancel()

	db, err := openReadOnlyConnWithTimeout(ctx, dbPath, 300)
	if err != nil {
		return nil, err
	}
	defer db.Close()

	rows, err := db.QueryContext(ctx, "SELECT idx, data FROM gen_metadata WHERE idx > ? ORDER BY idx ASC", afterIdx)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []GenRawRow
	for rows.Next() {
		var idx int64
		var blob []byte
		if rows.Scan(&idx, &blob) == nil && len(blob) > 0 {
			cp := make([]byte, len(blob))
			copy(cp, blob)
			out = append(out, GenRawRow{Idx: idx, Data: cp})
		}
	}
	return out, rows.Err()
}

func QueryAllTurnsAndTimestamps(dbPath string, fallbackMtimeUnix int64) ([]GenTurnMetric, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 2000*time.Millisecond)
	defer cancel()

	db, err := openReadOnlyConnWithTimeout(ctx, dbPath, 400)
	if err != nil {
		return nil, err
	}
	defer db.Close()

	stepTS := make(map[int64]int64)
	var minStepTS int64
	if srows, err := db.QueryContext(ctx, "SELECT idx, metadata FROM steps"); err == nil {
		for srows.Next() {
			var idx int64
			var meta []byte
			if srows.Scan(&idx, &meta) == nil && len(meta) > 0 {
				if ts := ExtractStepTimestampUnix(meta); ts > 0 {
					stepTS[idx] = ts
					if minStepTS == 0 || ts < minStepTS {
						minStepTS = ts
					}
				}
			}
		}
		_ = srows.Close()
	}

	grows, err := db.QueryContext(ctx, "SELECT idx, data FROM gen_metadata ORDER BY idx ASC")
	if err != nil {
		return nil, err
	}
	defer grows.Close()

	convID := strings.TrimSuffix(filepath.Base(dbPath), ".db")
	var turns []GenTurnMetric
	lastKnownTS := minStepTS
	for grows.Next() {
		var idx int64
		var blob []byte
		if grows.Scan(&idx, &blob) != nil || len(blob) == 0 {
			continue
		}
		m, ok := DecodeGenMetadataRow(idx, convID, blob)
		if !ok {
			continue
		}
		ts := int64(0)
		if m.LastStepIndex >= 0 {
			ts = stepTS[m.LastStepIndex]
			if ts == 0 {
				ts = stepTS[m.LastStepIndex+1]
			}
		}
		// Interpolate from previous turn in same DB before falling back to DB mtime
		if ts == 0 && lastKnownTS > 0 {
			ts = lastKnownTS
		}
		if ts == 0 {
			ts = fallbackMtimeUnix
		}
		lastKnownTS = ts
		m.TimestampUnix = ts
		turns = append(turns, m)
	}
	return turns, grows.Err()
}

// --- Official protowire decoders ---

type protoField struct {
	num      protowire.Number
	wireType protowire.Type
	varint   uint64
	bytesVal []byte
}

func parseProtoFields(data []byte) ([]protoField, bool) {
	if len(data) == 0 {
		return nil, false
	}
	var fields []protoField
	b := data
	for len(b) > 0 {
		num, wt, tagLen := protowire.ConsumeTag(b)
		if tagLen < 0 || num <= 0 {
			return nil, false
		}
		b = b[tagLen:]

		switch wt {
		case protowire.VarintType:
			v, n := protowire.ConsumeVarint(b)
			if n < 0 {
				return nil, false
			}
			fields = append(fields, protoField{num: num, wireType: wt, varint: v})
			b = b[n:]
		case protowire.BytesType:
			v, n := protowire.ConsumeBytes(b)
			if n < 0 {
				return nil, false
			}
			fields = append(fields, protoField{num: num, wireType: wt, bytesVal: v})
			b = b[n:]
		case protowire.Fixed32Type, protowire.Fixed64Type, protowire.StartGroupType:
			n := protowire.ConsumeFieldValue(num, wt, b)
			if n < 0 {
				return nil, false
			}
			fields = append(fields, protoField{num: num, wireType: wt, bytesVal: b[:n]})
			b = b[n:]
		default:
			return nil, false
		}
	}
	return fields, true
}

func parseProtoDurationSec(data []byte) float64 {
	fields, ok := parseProtoFields(data)
	if !ok {
		return 0
	}
	var sec, nano int64
	for _, f := range fields {
		if f.wireType == protowire.VarintType {
			if f.num == 1 {
				sec = int64(f.varint)
			} else if f.num == 2 {
				nano = int64(f.varint)
			}
		}
	}
	return float64(sec) + float64(nano)/1e9
}

func DecodeGenMetadataRow(genIdx int64, convID string, blob []byte) (GenTurnMetric, bool) {
	outer, ok := parseProtoFields(blob)
	if !ok {
		return GenTurnMetric{}, false
	}
	var m GenTurnMetric
	m.GenIdx = genIdx
	m.ConversationID = convID
	m.LastStepIndex = -1
	found := false

	for _, of := range outer {
		if of.num != 1 || of.wireType != protowire.BytesType {
			continue
		}
		inner, ok := parseProtoFields(of.bytesVal)
		if !ok {
			continue
		}
		found = true
		for _, inf := range inner {
			switch {
			case inf.num == 4 && inf.wireType == protowire.BytesType:
				if ufields, uok := parseProtoFields(inf.bytesVal); uok {
					for _, uf := range ufields {
						if uf.wireType != protowire.VarintType {
							continue
						}
						switch uf.num {
						case 2:
							m.UncachedIn = int64(uf.varint)
						case 3:
							m.OutTok = int64(uf.varint)
						case 5:
							m.CachedIn = int64(uf.varint)
						case 9:
							m.ThinkTok = int64(uf.varint)
							m.HasThinkField = true
						case 10:
							m.VisTok = int64(uf.varint)
							m.HasVisField = true
						}
					}
				}
			case inf.num == 11 && inf.wireType == protowire.BytesType:
				m.TTFTSec = parseProtoDurationSec(inf.bytesVal)
			case inf.num == 12 && inf.wireType == protowire.BytesType:
				m.StreamSec = parseProtoDurationSec(inf.bytesVal)
			case inf.num == 19 && inf.wireType == protowire.BytesType:
				m.ModelStr = string(inf.bytesVal)
			case inf.num == 21 && inf.wireType == protowire.BytesType:
				m.ModelLabel = string(inf.bytesVal)
			case inf.num == 20 && inf.wireType == protowire.BytesType:
				if kvFields, kvOK := parseProtoFields(inf.bytesVal); kvOK {
					var k, v string
					for _, kf := range kvFields {
						if kf.wireType == protowire.BytesType {
							if kf.num == 1 {
								k = string(kf.bytesVal)
							} else if kf.num == 2 {
								v = string(kf.bytesVal)
							}
						}
					}
					switch k {
					case "request_id":
						m.RequestID = v
					case "trajectory_source":
						m.TrajectorySource = v
					case "subagent_type":
						m.SubagentType = v
						if v != "" {
							m.IsSubagent = true
						}
					case "parent_cascade_id":
						if v != "" {
							m.IsSubagent = true
						}
					case "last_step_index":
						if idx, err := strconv.ParseInt(v, 10, 64); err == nil {
							m.LastStepIndex = idx
						}
					case "cascade_id":
						if m.ConversationID == "" && v != "" {
							m.ConversationID = v
						}
					}
				}
			}
		}
		break
	}
	if !found {
		return GenTurnMetric{}, false
	}

	m.TotalIn = m.UncachedIn + m.CachedIn
	if m.OutTok > 0 {
		m.ThinkRatio = float64(m.ThinkTok) / float64(m.OutTok)
		diff := (m.ThinkTok + m.VisTok) - m.OutTok
		if diff >= -2 && diff <= 2 {
			m.SchemaConsistent = true
		}
	} else {
		m.SchemaConsistent = true
	}
	if m.StreamSec > 0.05 && m.OutTok > 0 {
		m.DecodeTokPerSec = float64(m.OutTok) / m.StreamSec
	}
	return m, true
}

func ExtractStepTimestampUnix(blob []byte) int64 {
	fields, ok := parseProtoFields(blob)
	if !ok {
		return 0
	}
	for _, f := range fields {
		if f.wireType == protowire.BytesType && len(f.bytesVal) >= 4 && len(f.bytesVal) <= 28 {
			sub, sok := parseProtoFields(f.bytesVal)
			if !sok {
				continue
			}
			for _, sf := range sub {
				if sf.num == 1 && sf.wireType == protowire.VarintType && sf.varint >= 1700000000 && sf.varint <= 2100000000 {
					return int64(sf.varint)
				}
			}
		}
	}
	return 0
}

func isPrintableLabel(s string) bool {
	if len(s) < 2 || len(s) > 80 || !utf8.ValidString(s) {
		return false
	}
	for _, r := range s {
		if r == utf8.RuneError || unicode.IsControl(r) {
			return false
		}
	}
	return true
}

func isValidModelID(s string) bool {
	if len(s) < 4 || len(s) > 96 || s[0] < 'a' || s[0] > 'z' {
		return false
	}
	hasHyphen := false
	for i := 0; i < len(s); i++ {
		c := s[i]
		switch {
		case c >= 'a' && c <= 'z', c >= '0' && c <= '9':
		case c == '-':
			hasHyphen = true
		case c == '.', c == '_', c == ':':
		default:
			return false
		}
	}
	return hasHyphen
}

func parseOptionPair(data []byte) (string, string, bool) {
	fields, ok := parseProtoFields(data)
	if !ok {
		return "", "", false
	}
	var label, targetID string
	for _, f := range fields {
		if f.wireType != protowire.BytesType {
			continue
		}
		if f.num == 1 && label == "" {
			if cand := string(f.bytesVal); isPrintableLabel(cand) {
				label = cand
			}
		} else if f.num == 2 && targetID == "" {
			if subFields, subOK := parseProtoFields(f.bytesVal); subOK {
				for _, sf := range subFields {
					if sf.num == 1 && sf.wireType == protowire.BytesType {
						if candID := string(sf.bytesVal); isValidModelID(candID) {
							targetID = candID
							break
						}
					}
				}
			}
		}
	}
	if label != "" && targetID != "" {
		return label, targetID, true
	}
	return "", "", false
}

func extractModelMappings(data []byte) map[string]string {
	out := make(map[string]string)
	walkModelMappings(data, 0, out)
	return out
}

func walkModelMappings(data []byte, depth int, out map[string]string) {
	if depth > 16 || len(data) < 6 {
		return
	}
	fields, ok := parseProtoFields(data)
	if !ok {
		return
	}
	var localPairs [][2]string
	hasCanonicalTier := false
	for _, f := range fields {
		if f.wireType != protowire.BytesType {
			continue
		}
		if label, targetID, pairOK := parseOptionPair(f.bytesVal); pairOK {
			localPairs = append(localPairs, [2]string{label, targetID})
			if label == "pro" || label == "flash" || label == "flash_lite" {
				hasCanonicalTier = true
			}
		}
		walkModelMappings(f.bytesVal, depth+1, out)
	}
	if hasCanonicalTier {
		for _, kv := range localPairs {
			out[kv[0]] = kv[1]
		}
	}
}

// extractMaxParallelTools decodes executor_metadata field 10 -> field 3 -> field 30 (max_parallel_tools).
// In Antigravity Desktop v2.43.1, embedded default "max-parallel-tools": -1 is rejected by unsigned range
// validation, omitting field 30 (proto3 default 0 => strictly serial 1-at-a-time tool dispatch).
// Fixed clients (e.g. agy CLI v1.6.5+) populate field 30 = 16.
func extractMaxParallelTools(data []byte) (int64, bool) {
	outer, ok := parseProtoFields(data)
	if !ok {
		return 0, false
	}
	for _, f10 := range outer {
		if f10.num != 10 || f10.wireType != protowire.BytesType {
			continue
		}
		sub10, ok := parseProtoFields(f10.bytesVal)
		if !ok {
			continue
		}
		for _, f3 := range sub10 {
			if f3.num != 3 || f3.wireType != protowire.BytesType {
				continue
			}
			cfgFields, ok := parseProtoFields(f3.bytesVal)
			if !ok || len(cfgFields) < 2 {
				continue
			}
			for _, cf := range cfgFields {
				if cf.num == 30 && cf.wireType == protowire.VarintType {
					val := int64(cf.varint)
					if val > 0 {
						return val, true
					}
					return 0, true
				}
			}
			// f10.f3 is present and valid, but field 30 was omitted (proto3 0 => serial fallback)
			return 0, true
		}
	}
	return 0, false
}
