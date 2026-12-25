//go:build !darwin

package library

func withBackgroundQoS(_ thumbPriority, fn func()) {
	fn()
}
