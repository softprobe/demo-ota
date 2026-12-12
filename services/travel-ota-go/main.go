package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

const maxJSONBytes = 10 << 20

type object = map[string]any

type backend struct {
	airlineURL      string
	paymentURL      string
	notificationURL string
	downstream      bool
	skipEmail       bool
	taxPercent      int
	client          *http.Client
	contacts        sync.Map
}

type contact struct {
	confirmation string
	email        string
}

func (ota *backend) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/flights/search", serveJSON("Flight search failed", ota.search))
	mux.HandleFunc("POST /api/flights/book", serveJSON("Flight booking failed", ota.book))
	mux.HandleFunc("POST /api/flights/orders/query", serveJSON("Order query failed", ota.query))
	mux.HandleFunc("POST /api/flights/payandissue", serveJSON("", ota.pay))
	return mux
}

func serveJSON[Input any, Output any](message string, operation func(context.Context, Input) (Output, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxJSONBytes))
		var req Input
		if err := decoder.Decode(&req); err != nil || decoder.Decode(new(json.RawMessage)) != io.EOF {
			http.Error(w, "Invalid JSON request", http.StatusBadRequest)
			return
		}
		result, err := operation(r.Context(), req)
		if err != nil {
			if message == "" {
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			writeJSON(w, http.StatusBadRequest, object{"error": message, "message": err.Error(), "timestamp": time.Now().Format(time.RFC3339)})
			return
		}
		writeJSON(w, http.StatusOK, result)
	}
}

func writeJSON(w http.ResponseWriter, status int, result any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(result); err != nil {
		log.Print("write travel response: ", err)
	}
}

func (ota *backend) post(ctx context.Context, baseURL, path string, payload any, result any) error {
	var body strings.Builder
	if err := json.NewEncoder(&body).Encode(payload); err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(baseURL, "/")+path, strings.NewReader(body.String()))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := ota.client.Do(req)
	if err != nil {
		return fmt.Errorf("%s unavailable: %w", path, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("%s returned HTTP %d", path, resp.StatusCode)
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, maxJSONBytes)).Decode(result); err != nil {
		return fmt.Errorf("%s returned invalid JSON: %w", path, err)
	}
	return nil
}

func ndcRequest(name string, request object) object {
	return object{name: object{"Request": request}}
}

func required(values ...string) bool {
	for _, value := range values {
		if strings.TrimSpace(value) == "" {
			return false
		}
	}
	return true
}

func env(name, defaultValue string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return defaultValue
}

func main() {
	taxPercent := 8
	if strings.EqualFold(strings.TrimSpace(os.Getenv("TENANT_SALES_REGION")), "EU") {
		taxPercent = 20
	}
	ota := &backend{
		airlineURL:      env("AIRLINE_NDC_BASE_URL", "https://spair.softprobe.ai/ndc/v21.3"),
		paymentURL:      env("PAYMENT_SANDBOX_BASE_URL", "http://127.0.0.1:8082"),
		notificationURL: env("NOTIFICATION_SANDBOX_BASE_URL", "http://127.0.0.1:8083"),
		downstream:      !strings.EqualFold(os.Getenv("OTA_DOWNSTREAM_ENABLED"), "false"),
		skipEmail:       strings.EqualFold(os.Getenv("OTA_FAULT_SKIP_EMAIL"), "true"),
		taxPercent:      taxPercent,
		client:          &http.Client{Timeout: 10 * time.Second},
	}
	server := &http.Server{
		Addr:              net.JoinHostPort("127.0.0.1", env("SERVER_PORT", "8081")),
		Handler:           ota.routes(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      45 * time.Second,
	}
	if err := server.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
