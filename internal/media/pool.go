package media

import (
	"context"
	"runtime"

	"golang.org/x/sync/errgroup"
)

// ThumbJob describes a single grid thumbnail generation task.
type ThumbJob struct {
	AssetID    int64
	SourcePath string
	UUID       string
	Rev        int64
}

// ThumbJobResult pairs a ThumbJob with its generated thumbnail or per-item error.
type ThumbJobResult struct {
	Job   ThumbJob
	Thumb ThumbResult
	Err   error
}

// ThumbPool runs grid thumbnail generation in a bounded worker pool.
type ThumbPool struct {
	backend Backend
	cache   *ThumbCache
	workers int
}

// NewThumbPool creates a bounded thumbnail worker pool.
func NewThumbPool(backend Backend, cache *ThumbCache, workers int) *ThumbPool {
	if workers <= 0 {
		workers = max(2, min(runtime.GOMAXPROCS(0), 6))
	}
	return &ThumbPool{
		backend: backend,
		cache:   cache,
		workers: workers,
	}
}

// Generate runs all jobs concurrently up to the configured worker limit and
// returns results in input order. Context cancellation stops scheduling and returns ctx.Err().
func (p *ThumbPool) Generate(ctx context.Context, jobs []ThumbJob) ([]ThumbJobResult, error) {
	results := make([]ThumbJobResult, len(jobs))
	if len(jobs) == 0 {
		return results, nil
	}

	eg, egCtx := errgroup.WithContext(ctx)
	eg.SetLimit(p.workers)

	for i, job := range jobs {
		idx := i
		j := job
		eg.Go(func() error {
			if err := egCtx.Err(); err != nil {
				return err
			}
			thumb, err := p.cache.GenerateGridThumb(egCtx, p.backend, j.SourcePath, j.UUID, j.Rev)
			if egCtx.Err() != nil {
				return egCtx.Err()
			}
			results[idx] = ThumbJobResult{
				Job:   j,
				Thumb: thumb,
				Err:   err,
			}
			return nil
		})
	}

	if err := eg.Wait(); err != nil {
		return results, err
	}
	return results, nil
}
