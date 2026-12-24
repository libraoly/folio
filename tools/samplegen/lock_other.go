//go:build !unix

package main

import "time"

func checkLockAlive(info dirLockPayload) bool {
	if info.CreatedAt == "" {
		return false
	}
	t, err := time.Parse(time.RFC3339, info.CreatedAt)
	if err != nil {
		return false
	}
	return time.Since(t) < 30*time.Minute
}
