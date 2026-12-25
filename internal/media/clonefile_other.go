//go:build !darwin

package media

import "errors"

const supportsClonefile = false

func cloneFileNative(_, _ string) error {
	return errors.ErrUnsupported
}
