package desktop_test

import (
	"bytes"
	"image"
	"image/png"
	"net/http"
	"sync"
)

type blockingResponseWriter struct {
	header       http.Header
	code         int
	writeStarted chan struct{}
	allowWrite   chan struct{}
	once         sync.Once
}

func newBlockingResponseWriter() *blockingResponseWriter {
	return &blockingResponseWriter{
		header:       make(http.Header),
		writeStarted: make(chan struct{}),
		allowWrite:   make(chan struct{}),
	}
}

func (w *blockingResponseWriter) Header() http.Header {
	return w.header
}

func (w *blockingResponseWriter) WriteHeader(statusCode int) {
	w.code = statusCode
	w.once.Do(func() { close(w.writeStarted) })
	<-w.allowWrite
}

func (w *blockingResponseWriter) Write(p []byte) (int, error) {
	if w.code == 0 {
		w.WriteHeader(http.StatusOK)
	}
	return len(p), nil
}

func encodePNGBytes(img image.Image) ([]byte, error) {
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
