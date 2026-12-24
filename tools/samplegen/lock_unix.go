//go:build unix

package main

import (
	"errors"
	"syscall"
)

func checkLockAlive(info dirLockPayload) bool {
	if info.PID <= 0 {
		return false
	}
	err := syscall.Kill(info.PID, 0)
	return err == nil || errors.Is(err, syscall.EPERM)
}
