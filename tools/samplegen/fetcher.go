package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// MagicKind identifies the expected binary header format for downloaded assets.
type MagicKind string

const (
	MagicAny  MagicKind = "any"
	MagicJPEG MagicKind = "jpeg"
	MagicPNG  MagicKind = "png"
	MagicWebP MagicKind = "webp"
	MagicHEIC MagicKind = "heic"
	MagicRAW  MagicKind = "raw"
)

// DownloadSpec describes one remote asset fetch and verification rule.
type DownloadSpec struct {
	URL            string
	DestPath       string
	RelPath        string
	SpecHash       string
	Magic          MagicKind
	ExpectedSHA256 string
}

// DownloadResult reports the outcome of a Fetcher.Download call.
type DownloadResult struct {
	Status string // "downloaded" | "updated" | "skipped"
	Size   int64
	SHA256 string
	Prev   *SampleItem
}

// Fetcher handles polite, concurrent, checksum-verified HTTP downloads.
type Fetcher struct {
	Client         *http.Client
	UserAgent      string
	Policy         ExistsPolicy
	State          *RunState
	MaxRetries     int
	BaseRetryDelay time.Duration
	sem            chan struct{}
}

// NewFetcher constructs a Fetcher with bounded concurrency and request timeouts.
func NewFetcher(concurrency int, policy ExistsPolicy, state *RunState) *Fetcher {
	if concurrency <= 0 {
		concurrency = 4
	}
	if policy == "" {
		policy = PolicySync
	}
	transport := &http.Transport{
		DialContext: (&net.Dialer{
			Timeout:   15 * time.Second,
			KeepAlive: 30 * time.Second,
		}).DialContext,
		TLSHandshakeTimeout:   15 * time.Second,
		ResponseHeaderTimeout: 30 * time.Second,
		IdleConnTimeout:       60 * time.Second,
		MaxIdleConns:          concurrency * 2,
		MaxIdleConnsPerHost:   concurrency,
	}
	return &Fetcher{
		Client: &http.Client{
			Transport: transport,
			Timeout:   5 * time.Minute,
		},
		UserAgent:      "folio-samplegen/1.0",
		Policy:         policy,
		State:          state,
		MaxRetries:     3,
		BaseRetryDelay: 750 * time.Millisecond,
		sem:            make(chan struct{}, concurrency),
	}
}

// FetchJSON fetches and decodes a JSON payload from url with retries.
func (f *Fetcher) FetchJSON(ctx context.Context, url string, dst any) error {
	var lastErr error
	attempts := f.MaxRetries + 1
	if attempts < 1 {
		attempts = 1
	}

	for attempt := 0; attempt < attempts; attempt++ {
		if attempt > 0 {
			if err := sleepWithContext(ctx, f.retryDelay(attempt)); err != nil {
				return err
			}
		}

		err := f.fetchJSONOnce(ctx, url, dst)
		if err == nil {
			return nil
		}
		lastErr = err
		if !isRetryableError(err) || ctx.Err() != nil {
			return err
		}
	}
	return lastErr
}

func (f *Fetcher) fetchJSONOnce(ctx context.Context, url string, dst any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return fmt.Errorf("build request %s: %w", url, err)
	}
	req.Header.Set("User-Agent", f.UserAgent)
	req.Header.Set("Accept", "application/json")
	return f.FetchJSONRequest(ctx, req, dst)
}

// FetchJSONRequest executes an arbitrary pre-configured JSON request with bounded concurrency.
func (f *Fetcher) FetchJSONRequest(ctx context.Context, req *http.Request, dst any) error {
	if err := f.acquire(ctx); err != nil {
		return err
	}
	defer f.release()

	resp, err := f.Client.Do(req) // #nosec G107 -- curated sample catalog endpoints.
	if err != nil {
		return err
	}
	defer func() {
		_ = resp.Body.Close()
	}()

	if resp.StatusCode != http.StatusOK {
		return httpStatusError{code: resp.StatusCode, status: resp.Status}
	}

	if err := json.NewDecoder(io.LimitReader(resp.Body, 64*1024*1024)).Decode(dst); err != nil {
		return fmt.Errorf("decode JSON from %s: %w", req.URL.String(), err)
	}
	return nil
}

// Download fetches spec.URL atomically into spec.DestPath, reconciling existing files via Policy/State.
func (f *Fetcher) Download(ctx context.Context, spec DownloadSpec) (DownloadResult, error) {
	if f.State != nil && spec.RelPath != "" {
		if skipped, ok := f.State.ShouldSkipDownload(
			spec.RelPath,
			spec.DestPath,
			spec.URL,
			spec.Magic,
			spec.ExpectedSHA256,
			spec.SpecHash,
		); ok {
			return DownloadResult{
				Status: "skipped",
				Size:   skipped.Size,
				SHA256: skipped.SHA256,
				Prev:   &skipped,
			}, nil
		}
	} else if f.Policy != PolicyOverwrite {
		if existing, ok := verifyExistingFile(spec.DestPath, spec.Magic, spec.ExpectedSHA256); ok {
			return existing, nil
		}
	}

	if err := os.MkdirAll(filepath.Dir(spec.DestPath), 0o750); err != nil {
		return DownloadResult{}, fmt.Errorf("create directory for %s: %w", spec.DestPath, err)
	}

	existedBefore := FileExistsOnDisk(spec.DestPath)

	var lastErr error
	attempts := f.MaxRetries + 1
	if attempts < 1 {
		attempts = 1
	}

	for attempt := 0; attempt < attempts; attempt++ {
		if attempt > 0 {
			if err := sleepWithContext(ctx, f.retryDelay(attempt)); err != nil {
				return DownloadResult{}, err
			}
		}

		res, err := f.downloadOnce(ctx, spec)
		if err == nil {
			res.Status = ActionStatus(existedBefore, "downloaded")
			return res, nil
		}
		lastErr = err
		if !isRetryableError(err) || ctx.Err() != nil {
			return DownloadResult{}, err
		}
	}
	return DownloadResult{}, lastErr
}

func (f *Fetcher) downloadOnce(ctx context.Context, spec DownloadSpec) (DownloadResult, error) {
	if err := f.acquire(ctx); err != nil {
		return DownloadResult{}, err
	}
	defer f.release()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, spec.URL, nil)
	if err != nil {
		return DownloadResult{}, fmt.Errorf("build request %s: %w", spec.URL, err)
	}
	req.Header.Set("User-Agent", f.UserAgent)

	resp, err := f.Client.Do(req) // #nosec G107 -- curated sample asset URLs.
	if err != nil {
		return DownloadResult{}, err
	}
	defer func() {
		_ = resp.Body.Close()
	}()

	if resp.StatusCode != http.StatusOK {
		return DownloadResult{}, httpStatusError{code: resp.StatusCode, status: resp.Status}
	}

	dir := filepath.Dir(spec.DestPath)
	tmp, err := os.CreateTemp(dir, ".tmp-download-*")
	if err != nil {
		return DownloadResult{}, fmt.Errorf("create temp file in %s: %w", dir, err)
	}
	tmpPath := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	// Capture initial 512 bytes for magic validation while hashing and streaming to disk.
	var headBuf bytes.Buffer
	h := sha256.New()
	mw := io.MultiWriter(tmp, h)

	const sniffLimit = 512
	sniffed, err := io.CopyN(io.MultiWriter(&headBuf, mw), resp.Body, sniffLimit)
	if err != nil && !errors.Is(err, io.EOF) {
		_ = tmp.Close()
		return DownloadResult{}, fmt.Errorf("read header from %s: %w", spec.URL, err)
	}
	if sniffed == 0 {
		_ = tmp.Close()
		return DownloadResult{}, fmt.Errorf("empty response body from %s", spec.URL)
	}
	if err := validateMagic(headBuf.Bytes(), spec.Magic); err != nil {
		_ = tmp.Close()
		return DownloadResult{}, fmt.Errorf("%s: %w", spec.URL, err)
	}

	rest, err := io.Copy(mw, resp.Body)
	if err != nil {
		_ = tmp.Close()
		return DownloadResult{}, fmt.Errorf("stream body from %s: %w", spec.URL, err)
	}
	totalSize := sniffed + rest
	sumHex := hex.EncodeToString(h.Sum(nil))
	if spec.ExpectedSHA256 != "" && !strings.EqualFold(sumHex, spec.ExpectedSHA256) {
		_ = tmp.Close()
		return DownloadResult{}, fmt.Errorf("%s: sha256 mismatch: got %s want %s", spec.URL, sumHex, spec.ExpectedSHA256)
	}

	if err := tmp.Chmod(0o600); err != nil {
		_ = tmp.Close()
		return DownloadResult{}, fmt.Errorf("chmod temp file: %w", err)
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return DownloadResult{}, fmt.Errorf("sync temp file: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return DownloadResult{}, fmt.Errorf("close temp file: %w", err)
	}
	if err := os.Rename(tmpPath, spec.DestPath); err != nil {
		return DownloadResult{}, fmt.Errorf("rename temp file to %s: %w", spec.DestPath, err)
	}
	cleanup = false

	return DownloadResult{
		Status: "downloaded",
		Size:   totalSize,
		SHA256: sumHex,
	}, nil
}

func verifyExistingFile(path string, magic MagicKind, expectedSHA256 string) (DownloadResult, bool) {
	info, err := os.Stat(path)
	if err != nil || info.IsDir() || info.Size() == 0 {
		return DownloadResult{}, false
	}
	f, err := os.Open(path) // #nosec G304 -- local sample verification path.
	if err != nil {
		return DownloadResult{}, false
	}
	defer func() {
		_ = f.Close()
	}()

	var head [512]byte
	n, err := io.ReadFull(f, head[:])
	if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
		return DownloadResult{}, false
	}
	if err := validateMagic(head[:n], magic); err != nil {
		return DownloadResult{}, false
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return DownloadResult{}, false
	}
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return DownloadResult{}, false
	}
	sumHex := hex.EncodeToString(h.Sum(nil))
	if expectedSHA256 != "" && !strings.EqualFold(sumHex, expectedSHA256) {
		return DownloadResult{}, false
	}
	return DownloadResult{
		Status: "skipped",
		Size:   info.Size(),
		SHA256: sumHex,
	}, true
}

func validateMagic(head []byte, kind MagicKind) error {
	trimmed := bytes.TrimSpace(head)
	lower := strings.ToLower(string(trimmed))
	if strings.HasPrefix(lower, "<!doctype") || strings.HasPrefix(lower, "<html") || strings.HasPrefix(lower, "<?xml") {
		return errors.New("received HTML/XML document instead of binary image")
	}
	if strings.HasPrefix(string(trimmed), "version https://git-lfs.github.com/spec/v1") {
		return errors.New("received Git LFS pointer instead of media binary")
	}

	switch kind {
	case MagicAny:
		return nil
	case MagicJPEG:
		if len(head) >= 3 && head[0] == 0xFF && head[1] == 0xD8 && head[2] == 0xFF {
			return nil
		}
		return errors.New("not a valid JPEG header")
	case MagicPNG:
		if len(head) >= 8 && bytes.Equal(head[:8], pngSignature) {
			return nil
		}
		return errors.New("not a valid PNG header")
	case MagicWebP:
		if len(head) >= 12 && string(head[0:4]) == "RIFF" && string(head[8:12]) == "WEBP" {
			return nil
		}
		return errors.New("not a valid WebP header")
	case MagicHEIC:
		if len(head) >= 12 && string(head[4:8]) == "ftyp" {
			brand := strings.ToLower(string(head[8:12]))
			switch brand {
			case "heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1", "miaf":
				return nil
			}
		}
		return errors.New("not a valid HEIC/HEIF container")
	case MagicRAW:
		if len(head) >= 4 {
			// Standard TIFF-based RAWs (ARW, NEF, DNG, CR2, ORF, RW2)
			if (head[0] == 'I' && head[1] == 'I' && head[2] == 0x2A && head[3] == 0x00) ||
				(head[0] == 'M' && head[1] == 'M' && head[2] == 0x00 && head[3] == 0x2A) ||
				(head[0] == 'I' && head[1] == 'I' && head[2] == 'R' && head[3] == 'O') ||
				(head[0] == 'I' && head[1] == 'I' && head[2] == 'U' && head[3] == 0x00) {
				return nil
			}
		}
		if len(head) >= 12 && string(head[4:8]) == "ftyp" {
			// Canon CR3 uses ISO BMFF ftyp 'crx '
			return nil
		}
		if len(head) >= 15 && bytes.HasPrefix(head, []byte("FUJIFILMCCD-RAW")) {
			return nil
		}
		return errors.New("unrecognized camera RAW file header")
	default:
		return fmt.Errorf("unknown magic kind %q", kind)
	}
}

func (f *Fetcher) acquire(ctx context.Context) error {
	select {
	case f.sem <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (f *Fetcher) release() {
	<-f.sem
}

func (f *Fetcher) retryDelay(attempt int) time.Duration {
	base := f.BaseRetryDelay
	if base <= 0 {
		base = 500 * time.Millisecond
	}
	return base * time.Duration(1<<(attempt-1))
}

func sleepWithContext(ctx context.Context, d time.Duration) error {
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-timer.C:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

type httpStatusError struct {
	code   int
	status string
}

func (e httpStatusError) Error() string {
	return fmt.Sprintf("HTTP %s", e.status)
}

func isRetryableError(err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
		return false
	}
	var statusErr httpStatusError
	if errors.As(err, &statusErr) {
		return statusErr.code == http.StatusTooManyRequests || statusErr.code >= http.StatusInternalServerError
	}
	var netErr net.Error
	return errors.As(err, &netErr)
}
