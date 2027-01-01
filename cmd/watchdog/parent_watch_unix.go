//go:build !windows

package main

import (
	"os"
	"os/signal"
	"syscall"
	"time"
)

func watchSignalsAndParent(stopCh <-chan struct{}, onExit func()) {
	initialPPID := os.Getppid()

	sigCh := make(chan os.Signal, 2)
	signal.Notify(sigCh, syscall.SIGTERM, syscall.SIGINT, syscall.SIGHUP)
	go func() {
		select {
		case <-sigCh:
			onExit()
			os.Exit(0)
		case <-stopCh:
			return
		}
	}()

	if initialPPID > 1 {
		go func() {
			ticker := time.NewTicker(3 * time.Second)
			defer ticker.Stop()
			for {
				select {
				case <-ticker.C:
					cur := os.Getppid()
					// Guard cur > 0 so transient error (-1) never false-kills an active server
					if cur == 1 || (cur > 1 && cur != initialPPID) {
						onExit()
						os.Exit(0)
					}
				case <-stopCh:
					return
				}
			}
		}()
	}
}
