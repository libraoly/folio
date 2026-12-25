//go:build darwin

package library

import (
	"runtime"
	"sync"

	"github.com/ebitengine/purego"
)

const (
	qosClassUtility    uintptr = 0x11
	qosClassBackground uintptr = 0x09
	qosClassDefault    uintptr = 0x15
)

var (
	qosOnce     sync.Once
	fnSetSelfQo uintptr
)

func initDarwinQoS() {
	lib, err := purego.Dlopen("/usr/lib/libSystem.B.dylib", purego.RTLD_LAZY|purego.RTLD_GLOBAL)
	if err != nil {
		return
	}
	addr, err := purego.Dlsym(lib, "pthread_set_qos_class_self_np")
	if err != nil {
		return
	}
	fnSetSelfQo = addr
}

func withBackgroundQoS(prio thumbPriority, fn func()) {
	var qosClass uintptr
	switch prio {
	case prioLow:
		qosClass = qosClassUtility
	case prioIdle:
		qosClass = qosClassBackground
	default:
		fn()
		return
	}

	qosOnce.Do(initDarwinQoS)
	if fnSetSelfQo == 0 {
		fn()
		return
	}

	runtime.LockOSThread()
	purego.SyscallN(fnSetSelfQo, qosClass, 0)
	defer func() {
		purego.SyscallN(fnSetSelfQo, qosClassDefault, 0)
		runtime.UnlockOSThread()
	}()
	fn()
}
