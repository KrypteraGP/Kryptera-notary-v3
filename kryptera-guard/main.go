package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

type jwksCache struct {
	mu      sync.RWMutex
	src     string
	ttl     time.Duration
	fetched time.Time
	data    Jwks
}

func (c *jwksCache) get() (Jwks, error) {
	if !strings.HasPrefix(c.src, "http://") && !strings.HasPrefix(c.src, "https://") {
		b, err := os.ReadFile(c.src)
		if err != nil {
			return Jwks{}, err
		}
		var j Jwks
		return j, json.Unmarshal(b, &j)
	}
	c.mu.RLock()
	if time.Since(c.fetched) < c.ttl && len(c.data.Keys) > 0 {
		d := c.data
		c.mu.RUnlock()
		return d, nil
	}
	c.mu.RUnlock()

	c.mu.Lock()
	defer c.mu.Unlock()
	if time.Since(c.fetched) < c.ttl && len(c.data.Keys) > 0 {
		return c.data, nil
	}
	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Get(c.src)
	if err != nil {
		if len(c.data.Keys) > 0 {
			return c.data, nil
		}
		return Jwks{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return Jwks{}, fmt.Errorf("JWKS_HTTP_%d", resp.StatusCode)
	}
	b, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return Jwks{}, err
	}
	var j Jwks
	if err := json.Unmarshal(b, &j); err != nil {
		return Jwks{}, err
	}
	c.data = j
	c.fetched = time.Now()
	return j, nil
}

func envOr(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, `{"ok":false,"error":"Uso: kryptera-guard <selfcheck|verify|chain|serve>"}`)
		os.Exit(2)
	}
	switch os.Args[1] {
	case "selfcheck":
		vec := "/vectors-v3.json"
		if len(os.Args) > 2 {
			vec = os.Args[2]
		}
		n, err := selfCheck(vec)
		if err != nil {
			fmt.Fprintf(os.Stderr, `{"ok":false,"error":%q}`+"\n", err.Error())
			os.Exit(1)
		}
		fmt.Printf(`{"ok":true,"vectors_passed":%d}`+"\n", n)

	case "verify":
		fs := flag.NewFlagSet("verify", flag.ExitOnError)
		jwksSrc := fs.String("jwks", envOr("KRYPTERA_JWKS", ""), "URL o archivo JWKS")
		sidH := fs.String("sid-hash", "", "Hash SHA-256 de sesion esperado")
		actH := fs.String("action-hash", "", "Action hash esperado")
		maxAge := fs.Int64("max-age-ms", 0, "Antiguedad maxima en ms")
		allowRet := fs.Bool("allow-retired", false, "Permitir llaves retired")
		_ = fs.Parse(os.Args[2:])
		if *jwksSrc == "" || fs.NArg() < 1 {
			os.Exit(2)
		}
		cache := &jwksCache{src: *jwksSrc, ttl: 60 * time.Second}
		j, err := cache.get()
		if err != nil {
			fmt.Fprintf(os.Stderr, `{"ok":false,"error":%q}`+"\n", err.Error())
			os.Exit(2)
		}
		res := verifyCustoms(fs.Arg(0), j, CustomsOptions{
			ExpectedSidHash: *sidH, ExpectedActionHash: *actH, MaxAgeMs: *maxAge, AllowRetired: *allowRet,
		})
		out, _ := json.Marshal(res)
		fmt.Println(string(out))
		if !res.Ok {
			os.Exit(1)
		}

	case "chain":
		fs := flag.NewFlagSet("chain", flag.ExitOnError)
		jwksSrc := fs.String("jwks", envOr("KRYPTERA_JWKS", ""), "URL o archivo JWKS")
		_ = fs.Parse(os.Args[2:])
		if *jwksSrc == "" || fs.NArg() < 1 {
			os.Exit(2)
		}
		b, err := os.ReadFile(fs.Arg(0))
		if err != nil {
			os.Exit(2)
		}
		var tokens []string
		if err := json.Unmarshal(b, &tokens); err != nil {
			var obj struct {
				Tokens []string `json:"tokens"`
			}
			if err2 := json.Unmarshal(b, &obj); err2 != nil {
				os.Exit(2)
			}
			tokens = obj.Tokens
		}
		cache := &jwksCache{src: *jwksSrc, ttl: 60 * time.Second}
		j, err := cache.get()
		if err != nil {
			os.Exit(2)
		}
		res := verifyChain(tokens, j)
		out, _ := json.Marshal(res)
		fmt.Println(string(out))
		if res.Status == "INVALIDA" {
			os.Exit(1)
		}

	case "serve":
		addr := envOr("LISTEN_ADDR", ":8080")
		jwksSrc := envOr("KRYPTERA_JWKS", "https://krypteragp.com")
		hdr := envOr("NOTARY_HEADER", "X-Kryptera-Notary")
		mode := envOr("GUARD_MODE", "enforce")
		maxAge, _ := strconv.ParseInt(envOr("MAX_AGE_MS", "0"), 10, 64)
		allowRet := envOr("ALLOW_RETIRED", "false") == "true"
		cache := &jwksCache{src: jwksSrc, ttl: 60 * time.Second}

		mux := http.NewServeMux()
		mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"ok":true,"service":"kryptera-guard"}`))
		})
		mux.HandleFunc("/verify", func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			j, err := cache.get()
			if err != nil {
				w.WriteHeader(http.StatusBadGateway)
				_, _ = w.Write([]byte(`{"ok":false,"error":"ERR_JWKS_UNAVAILABLE"}`))
				return
			}
			tok := r.Header.Get(hdr)
			res := verifyCustoms(tok, j, CustomsOptions{MaxAgeMs: maxAge, AllowRetired: allowRet})
			if res.Ok && res.Envelope != nil {
				w.Header().Set("X-Kryptera-Verified", "true")
				w.Header().Set("X-Kryptera-Sid-Hash", res.Envelope.SidH)
				w.Header().Set("X-Kryptera-Seq", strconv.FormatInt(res.Envelope.Seq, 10))
				w.Header().Set("X-Kryptera-Kid", res.Envelope.Kid)
				w.WriteHeader(http.StatusOK)
				out, _ := json.Marshal(res)
				_, _ = w.Write(out)
				return
			}
			if mode == "shadow" {
				w.Header().Set("X-Kryptera-Verified", "false")
				w.Header().Set("X-Kryptera-Error", res.Error)
				w.WriteHeader(http.StatusOK)
				out, _ := json.Marshal(res)
				_, _ = w.Write(out)
				return
			}
			code := http.StatusForbidden
			if res.Error == "ERR_EXPIRED" || res.Error == "ERR_INVALID_SIG" || res.Error == "ERR_MALFORMED" {
				code = http.StatusUnauthorized
			}
			w.WriteHeader(code)
			out, _ := json.Marshal(res)
			_, _ = w.Write(out)
		})
		srv := &http.Server{Addr: addr, Handler: mux, ReadHeaderTimeout: 5 * time.Second, WriteTimeout: 5 * time.Second}
		if err := srv.ListenAndServe(); err != nil {
			os.Exit(1)
		}
	default:
		os.Exit(2)
	}
}
