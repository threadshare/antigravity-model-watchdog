//go:build windows

package main

import (
	"os"
	"os/signal"
	"syscall"
)

const (
	winSynchronize              = 0x00100000
	winProcessQueryLimitedInfo  = 0x00001000
)

func filetimeToUint64(ft syscall.Filetime) uint64 {
	return (uint64(ft.HighDateTime) << 32) | uint64(ft.LowDateTime)
}

// watchSignalsAndParent monitors parent process termination natively on Windows using
// kernel object synchronization (WaitForSingleObject on the parent process handle),
// because Windows never reparents orphaned processes to PID 1 and os.Getppid() returns
// a static creation-time field (or -1 on transient snapshot contention).
func watchSignalsAndParent(stopCh <-chan struct{}, onExit func()) {
	sigCh := make(chan os.Signal, 2)
	signal.Notify(sigCh, syscall.SIGTERM, syscall.SIGINT)
	go func() {
		select {
		case <-sigCh:
			onExit()
			os.Exit(0)
		case <-stopCh:
			return
		}
	}()

	ppid := os.Getppid()
	if ppid <= 0 {
		return
	}
	hParent, err := syscall.OpenProcess(winSynchronize|winProcessQueryLimitedInfo, false, uint32(ppid))
	if err != nil {
		return
	}

	// Guard against PID reuse if parent already exited before OpenProcess ran
	var pCreate, pExit, pKernel, pUser syscall.Filetime
	var sCreate, sExit, sKernel, sUser syscall.Filetime
	hSelf, selfErr := syscall.GetCurrentProcess()
	if selfErr == nil {
		err1 := syscall.GetProcessTimes(hParent, &pCreate, &pExit, &pKernel, &pUser)
		err2 := syscall.GetProcessTimes(hSelf, &sCreate, &sExit, &sKernel, &sUser)
		if err1 == nil && err2 == nil && filetimeToUint64(pCreate) > filetimeToUint64(sCreate) {
			_ = syscall.CloseHandle(hParent)
			onExit()
			os.Exit(0)
		}
	}

	go func() {
		defer syscall.CloseHandle(hParent)
		ev, werr := syscall.WaitForSingleObject(hParent, syscall.INFINITE)
		if werr == nil && ev == syscall.WAIT_OBJECT_0 {
			onExit()
			os.Exit(0)
		}
	}()
}
