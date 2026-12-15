package main

import (
	"flag"
	"log"

	"folio/internal/desktop"
)

func main() {
	dataDir := flag.String("data-dir", "", "override Folio application data directory")
	flag.Parse()

	if err := desktop.Run(desktop.Config{DataDir: *dataDir}); err != nil {
		log.Fatal(err)
	}
}
