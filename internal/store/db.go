package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"time"

	"folio/internal/store/sqlcgen"

	_ "modernc.org/sqlite" // Register pure-Go SQLite driver ("sqlite").
)

// Store wraps a per-library SQLite pool and its generated sqlc queries.
type Store struct {
	db       *sql.DB
	queries  *sqlcgen.Queries
	readOnly bool
}

// OpenWriter opens a read-write SQLite library database, ensures its parent
// directory exists, enforces single-writer pooling, and runs forward migrations.
func OpenWriter(ctx context.Context, dbPath string) (*Store, error) {
	if err := os.MkdirAll(filepath.Dir(dbPath), 0o750); err != nil {
		return nil, fmt.Errorf("create db dir: %w", err)
	}

	dsn, err := buildDSN(dbPath, false)
	if err != nil {
		return nil, err
	}

	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open writer sqlite: %w", err)
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)

	if err := db.PingContext(ctx); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("ping writer sqlite: %w", err)
	}

	migrated, err := MigrateWithStatus(ctx, db)
	if err != nil {
		_ = db.Close()
		return nil, err
	}
	if migrated {
		if _, err := db.ExecContext(ctx, "PRAGMA optimize=0x10002"); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("optimize sqlite after migrate: %w", err)
		}
	}

	return &Store{
		db:       db,
		queries:  sqlcgen.New(db),
		readOnly: false,
	}, nil
}

// OpenReader opens a strictly read-only SQLite pool for concurrent readers.
func OpenReader(ctx context.Context, dbPath string) (*Store, error) {
	dsn, err := buildDSN(dbPath, true)
	if err != nil {
		return nil, err
	}

	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open reader sqlite: %w", err)
	}
	db.SetMaxOpenConns(4)
	db.SetMaxIdleConns(2)
	db.SetConnMaxIdleTime(2 * time.Minute)

	if err := db.PingContext(ctx); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("ping reader sqlite: %w", err)
	}

	return &Store{
		db:       db,
		queries:  sqlcgen.New(db),
		readOnly: true,
	}, nil
}

func buildDSN(dbPath string, readOnly bool) (string, error) {
	absPath, err := filepath.Abs(dbPath)
	if err != nil {
		return "", fmt.Errorf("resolve db path: %w", err)
	}

	slashPath := filepath.ToSlash(absPath)
	if slashPath != "" && slashPath[0] != '/' {
		slashPath = "/" + slashPath
	}

	q := url.Values{}
	if readOnly {
		q.Set("mode", "ro")
		q.Add("_pragma", "busy_timeout(5000)")
		q.Add("_pragma", "query_only(1)")
		q.Add("_pragma", "foreign_keys(1)")
		q.Add("_pragma", "cache_size(-8000)")
		q.Add("_pragma", "temp_store(MEMORY)")
	} else {
		q.Add("_pragma", "journal_mode(WAL)")
		q.Add("_pragma", "synchronous(NORMAL)")
		q.Add("_pragma", "journal_size_limit(67108864)")
		q.Add("_pragma", "busy_timeout(5000)")
		q.Add("_pragma", "foreign_keys(1)")
		q.Add("_pragma", "cache_size(-16000)")
		q.Add("_pragma", "temp_store(MEMORY)")
	}

	u := url.URL{
		Scheme:   "file",
		Path:     slashPath,
		RawQuery: q.Encode(),
	}
	return u.String(), nil
}

// Close closes the underlying SQLite connection pool.
func (s *Store) Close() error {
	if s == nil || s.db == nil {
		return nil
	}
	if !s.readOnly {
		ctx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
		_, _ = s.db.ExecContext(ctx, "PRAGMA optimize")
		_, _ = s.db.ExecContext(ctx, "PRAGMA wal_checkpoint(PASSIVE)")
		cancel()
	}
	return s.db.Close()
}

// DB exposes the underlying *sql.DB for advanced query builders.
func (s *Store) DB() *sql.DB {
	return s.db
}

// Queries returns the sqlc query handle bound to the pool.
func (s *Store) Queries() *sqlcgen.Queries {
	return s.queries
}

// SchemaVersion returns the current SQLite PRAGMA user_version.
func (s *Store) SchemaVersion(ctx context.Context) (int, error) {
	if s == nil || s.db == nil {
		return 0, errors.New("store is not open")
	}
	var version int
	if err := s.db.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil {
		return 0, fmt.Errorf("read user_version: %w", err)
	}
	return version, nil
}

// WithWriteTx executes fn inside an explicit BEGIN IMMEDIATE transaction on a
// dedicated connection so SQLite acquires the write lock up front.
func (s *Store) WithWriteTx(ctx context.Context, fn func(ctx context.Context, q *sqlcgen.Queries) error) error {
	return s.WithWriteTxConn(ctx, func(txCtx context.Context, _ *sql.Conn, q *sqlcgen.Queries) error {
		return fn(txCtx, q)
	})
}

// WithWriteTxConn executes fn inside an explicit BEGIN IMMEDIATE transaction,
// exposing the pinned *sql.Conn for transaction-local prepared statements.
func (s *Store) WithWriteTxConn(ctx context.Context, fn func(ctx context.Context, conn *sql.Conn, q *sqlcgen.Queries) error) (retErr error) {
	conn, err := s.db.Conn(ctx)
	if err != nil {
		return fmt.Errorf("acquire sqlite conn: %w", err)
	}
	defer func() {
		if closeErr := conn.Close(); closeErr != nil && retErr == nil {
			retErr = fmt.Errorf("close sqlite conn: %w", closeErr)
		}
	}()

	if _, err := conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		return fmt.Errorf("begin immediate: %w", err)
	}

	committed := false
	defer func() {
		if committed {
			return
		}
		if _, rbErr := conn.ExecContext(context.WithoutCancel(ctx), "ROLLBACK"); rbErr != nil && retErr == nil {
			retErr = fmt.Errorf("rollback: %w", rbErr)
		}
	}()

	if err := fn(ctx, conn, sqlcgen.New(conn)); err != nil {
		return err
	}

	if _, err := conn.ExecContext(ctx, "COMMIT"); err != nil {
		return fmt.Errorf("commit: %w", err)
	}
	committed = true
	return nil
}

// IsNotFound reports whether err is sql.ErrNoRows.
func IsNotFound(err error) bool {
	return errors.Is(err, sql.ErrNoRows)
}
