package main

import (
	"bytes"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

const (
	SpecName = "kryptera-notary-v3"
	ZeroHash = "0000000000000000000000000000000000000000000000000000000000000000"
)

var (
	rxHex = regexp.MustCompile(`^[0-9a-f]{64}$`)
	rxSeq = regexp.MustCompile(`^[1-9][0-9]{0,15}$`)
	rxTs  = regexp.MustCompile(`^[1-9][0-9]{12,14}$`)
	rxM   = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)
	rxKid = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)
)

type Envelope struct {
	V    int    `json:"v"`
	SidH string `json:"sid_h"`
	Seq  int64  `json:"seq"`
	Prev string `json:"prev"`
	Link string `json:"link"`
	Ts   int64  `json:"ts"`
	M    string `json:"m"`
	Kid  string `json:"kid"`
}

type Jwk struct {
	Kty            string `json:"kty"`
	Crv            string `json:"crv"`
	X              string `json:"x"`
	Kid            string `json:"kid"`
	KrypteraStatus string `json:"kryptera_status,omitempty"`
}

type Jwks struct {
	Keys []Jwk `json:"keys"`
}

type ChainResult struct {
	Status   string   `json:"status"`
	Error    string   `json:"error,omitempty"`
	Seq      *int64   `json:"seq,omitempty"`
	Gaps     [][]int64 `json:"gaps"`
	Warnings []string `json:"warnings"`
}

type CustomsOptions struct {
	ExpectedSidHash    string
	ExpectedActionHash string
	MaxAgeMs           int64
	AllowRetired       bool
	NowMs              int64
}

type CustomsResult struct {
	Ok        bool           `json:"ok"`
	Error     string         `json:"error,omitempty"`
	Envelope  *Envelope      `json:"envelope,omitempty"`
	Metadata  map[string]any `json:"metadata,omitempty"`
	KeyStatus string         `json:"keyStatus,omitempty"`
}

func sha256Hex(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

func jcs(v any) string {
	switch x := v.(type) {
	case nil:
		return "null"
	case bool:
		if x {
			return "true"
		}
		return "false"
	case json.Number:
		return x.String()
	case float64:
		return strconv.FormatFloat(x, 'f', -1, 64)
	case string:
		b, _ := json.Marshal(x)
		return string(b)
	case []any:
		parts := make([]string, len(x))
		for i, item := range x {
			parts[i] = jcs(item)
		}
		return "[" + strings.Join(parts, ",") + "]"
	case map[string]any:
		keys := make([]string, 0, len(x))
		for k := range x {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		parts := make([]string, len(keys))
		for i, k := range keys {
			kb, _ := json.Marshal(k)
			parts[i] = string(kb) + ":" + jcs(x[k])
		}
		return "{" + strings.Join(parts, ",") + "}"
	default:
		b, _ := json.Marshal(x)
		var generic any
		dec := json.NewDecoder(bytes.NewReader(b))
		dec.UseNumber()
		_ = dec.Decode(&generic)
		return jcs(generic)
	}
}

func linkOf(e Envelope) string {
	return sha256Hex(strings.Join([]string{"v3", e.SidH, strconv.FormatInt(e.Seq, 10), e.Prev, strconv.FormatInt(e.Ts, 10), e.M}, "|"))
}

func signingString(e Envelope) string {
	return strings.Join([]string{SpecName, e.SidH, strconv.FormatInt(e.Seq, 10), e.Prev, e.Link, strconv.FormatInt(e.Ts, 10), e.M, e.Kid}, "|")
}

func verifyToken(tok string, jwks Jwks) (*Envelope, string, string) {
	parts := strings.Split(tok, ".")
	if len(parts) != 2 {
		return nil, "", "ERR_MALFORMED"
	}
	rawBytes, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return nil, "", "ERR_MALFORMED"
	}
	var generic any
	dec := json.NewDecoder(bytes.NewReader(rawBytes))
	dec.UseNumber()
	if err := dec.Decode(&generic); err != nil {
		return nil, "", "ERR_MALFORMED"
	}
	m, ok := generic.(map[string]any)
	if !ok || len(m) != 8 || jcs(m) != string(rawBytes) {
		return nil, "", "ERR_MALFORMED"
	}
	var e Envelope
	if err := json.Unmarshal(rawBytes, &e); err != nil {
		return nil, "", "ERR_MALFORMED"
	}
	if e.V != 3 || !rxHex.MatchString(e.SidH) || !rxHex.MatchString(e.Prev) || !rxHex.MatchString(e.Link) ||
		!rxSeq.MatchString(strconv.FormatInt(e.Seq, 10)) || !rxTs.MatchString(strconv.FormatInt(e.Ts, 10)) ||
		!rxM.MatchString(e.M) || !rxKid.MatchString(e.Kid) {
		return nil, "", "ERR_MALFORMED"
	}
	if linkOf(e) != e.Link {
		return &e, "", "ERR_CHAIN_BROKEN"
	}
	var matched *Jwk
	for i := range jwks.Keys {
		if jwks.Keys[i].Kid == e.Kid {
			matched = &jwks.Keys[i]
			break
		}
	}
	if matched == nil || matched.Kty != "OKP" || matched.Crv != "Ed25519" {
		return &e, "", "ERR_INVALID_SIG"
	}
	pubBytes, err := base64.RawURLEncoding.DecodeString(matched.X)
	if err != nil || len(pubBytes) != ed25519.PublicKeySize {
		return &e, "", "ERR_INVALID_SIG"
	}
	sigBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil || len(sigBytes) != ed25519.SignatureSize {
		return &e, "", "ERR_INVALID_SIG"
	}
	if !ed25519.Verify(ed25519.PublicKey(pubBytes), []byte(signingString(e)), sigBytes) {
		return &e, "", "ERR_INVALID_SIG"
	}
	status := matched.KrypteraStatus
	if status == "" {
		status = "active"
	}
	return &e, status, ""
}

func verifyCustoms(tok string, jwks Jwks, opts CustomsOptions) CustomsResult {
	e, status, errCode := verifyToken(tok, jwks)
	if errCode != "" {
		return CustomsResult{Ok: false, Error: errCode, Envelope: e}
	}
	if status == "retired" && !opts.AllowRetired {
		return CustomsResult{Ok: false, Error: "ERR_KEY_RETIRED", Envelope: e}
	}
	if opts.ExpectedSidHash != "" && e.SidH != opts.ExpectedSidHash {
		return CustomsResult{Ok: false, Error: "ERR_SID_MISMATCH", Envelope: e}
	}
	if opts.MaxAgeMs > 0 {
		now := opts.NowMs
		if now == 0 {
			now = time.Now().UnixMilli()
		}
		if now-e.Ts > opts.MaxAgeMs {
			return CustomsResult{Ok: false, Error: "ERR_EXPIRED", Envelope: e}
		}
	}
	mBytes, err := base64.RawURLEncoding.DecodeString(e.M)
	if err != nil {
		return CustomsResult{Ok: false, Error: "ERR_MALFORMED", Envelope: e}
	}
	meta := map[string]any{}
	if err := json.Unmarshal(mBytes, &meta); err != nil {
		return CustomsResult{Ok: false, Error: "ERR_MALFORMED", Envelope: e}
	}
	if opts.ExpectedActionHash != "" {
		if ah, _ := meta["action_hash"].(string); ah != opts.ExpectedActionHash {
			return CustomsResult{Ok: false, Error: "ERR_ACTION_MISMATCH", Envelope: e}
		}
	}
	return CustomsResult{Ok: true, Envelope: e, Metadata: meta, KeyStatus: status}
}

func verifyChain(tokens []string, jwks Jwks) ChainResult {
	bad := func(errCode string, seq *int64) ChainResult {
		return ChainResult{Status: "INVALIDA", Error: errCode, Seq: seq, Gaps: [][]int64{}, Warnings: []string{}}
	}
	if len(tokens) == 0 {
		return bad("ERR_MALFORMED", nil)
	}
	items := make([]Envelope, 0, len(tokens))
	for _, t := range tokens {
		e, _, errCode := verifyToken(t, jwks)
		if errCode != "" {
			var seq *int64
			if e != nil {
				s := e.Seq
				seq = &s
			}
			return bad(errCode, seq)
		}
		items = append(items, *e)
	}
	sort.Slice(items, func(i, j int) bool { return items[i].Seq < items[j].Seq })
	gaps := [][]int64{}
	warnings := []string{}
	var last *Envelope
	for i := range items {
		e := items[i]
		if last != nil && e.SidH != last.SidH {
			s := e.Seq
			return bad("ERR_CHAIN_BROKEN", &s)
		}
		if last != nil && e.Seq == last.Seq {
			if e.Link == last.Link {
				continue
			}
			s := e.Seq
			return bad("ERR_CHAIN_BROKEN", &s)
		}
		expected := int64(1)
		expectedPrev := ZeroHash
		if last != nil {
			expected = last.Seq + 1
			expectedPrev = last.Link
		}
		if e.Seq == expected {
			if e.Prev != expectedPrev {
				s := e.Seq
				return bad("ERR_CHAIN_BROKEN", &s)
			}
		} else {
			gaps = append(gaps, []int64{expected, e.Seq - 1})
		}
		if last != nil && e.Ts < last.Ts && !contains(warnings, "CLOCK_SKEW_WARN") {
			warnings = append(warnings, "CLOCK_SKEW_WARN")
		}
		cp := e
		last = &cp
	}
	status := "INTEGRA"
	if len(gaps) > 0 {
		status = "INTEGRA_CON_HUECOS"
	}
	return ChainResult{Status: status, Gaps: gaps, Warnings: warnings}
}

func contains(list []string, item string) bool {
	for _, x := range list {
		if x == item {
			return true
		}
	}
	return false
}

func selfCheck(vectorsPath string) (int, error) {
	raw, err := os.ReadFile(vectorsPath)
	if err != nil {
		return 0, err
	}
	var doc struct {
		Spec       string `json:"spec"`
		Jwks       Jwks   `json:"jwks"`
		Primitives struct {
			Sid           string `json:"sid"`
			SidH          string `json:"sid_h"`
			GenesisPrev   string `json:"genesis_prev"`
			Token         string `json:"token"`
			MJcs          string `json:"m_jcs"`
			LinkInput     string `json:"link_input"`
			SigningString string `json:"signing_string"`
			SigB64u       string `json:"sig_b64u"`
		} `json:"primitives"`
		Vectors []struct {
			ID     string   `json:"id"`
			Tokens []string `json:"tokens"`
			Expect any      `json:"expect"`
		} `json:"vectors"`
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	if err := dec.Decode(&doc); err != nil {
		return 0, err
	}
	if doc.Spec != SpecName || sha256Hex(doc.Primitives.Sid) != doc.Primitives.SidH || doc.Primitives.GenesisPrev != ZeroHash {
		return 0, fmt.Errorf("SELFCHECK_FAIL primitives")
	}
	e, _, errCode := verifyToken(doc.Primitives.Token, doc.Jwks)
	if errCode != "" || e.Seq != 1 || e.Prev != ZeroHash || signingString(*e) != doc.Primitives.SigningString {
		return 0, fmt.Errorf("SELFCHECK_FAIL token:%s", errCode)
	}
	for _, v := range doc.Vectors {
		gotB, _ := json.Marshal(verifyChain(v.Tokens, doc.Jwks))
		var gotAny any
		d := json.NewDecoder(bytes.NewReader(gotB))
		d.UseNumber()
		_ = d.Decode(&gotAny)
		if jcs(gotAny) != jcs(v.Expect) {
			return 0, fmt.Errorf("SELFCHECK_FAIL vector:%s", v.ID)
		}
	}
	return len(doc.Vectors), nil
}
