package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestIncrementCreatesThenIncrements(t *testing.T) {
	file := filepath.Join(t.TempDir(), "counter.txt")
	args := fmt.Sprintf(`{"path":%q}`, file)

	first := invoke("increment", args)
	if first.ExitCode != nil {
		t.Fatalf("unexpected error response: %+v", first)
	}
	if first.Output != "0" {
		t.Fatalf("first call = %q, want 0", first.Output)
	}
	if data, _ := os.ReadFile(file); string(data) != "0" {
		t.Fatalf("file after create = %q, want 0", data)
	}

	if got := invoke("increment", args).Output; got != "1" {
		t.Fatalf("second call = %q, want 1", got)
	}
	if got := invoke("increment", args).Output; got != "2" {
		t.Fatalf("third call = %q, want 2", got)
	}
	if data, _ := os.ReadFile(file); string(data) != "2" {
		t.Fatalf("file after increments = %q, want 2", data)
	}
}

func TestIncrementErrorsOnNonInteger(t *testing.T) {
	file := filepath.Join(t.TempDir(), "counter.txt")
	if err := os.WriteFile(file, []byte("not a number"), 0o644); err != nil {
		t.Fatal(err)
	}

	response := invoke("increment", fmt.Sprintf(`{"path":%q}`, file))
	if response.ExitCode == nil || *response.ExitCode != 1 {
		t.Fatalf("expected an error response: %+v", response)
	}
	if !strings.Contains(response.Output, "is not an integer") {
		t.Fatalf("unexpected output: %q", response.Output)
	}
	if data, _ := os.ReadFile(file); string(data) != "not a number" {
		t.Fatalf("non-integer file must be left untouched, got %q", data)
	}
}

func TestIncrementRequiresPath(t *testing.T) {
	response := invoke("increment", `{}`)
	if response.ExitCode == nil || *response.ExitCode != 1 {
		t.Fatalf("expected an error response: %+v", response)
	}
	if !strings.Contains(response.Output, "missing required argument: path") {
		t.Fatalf("unexpected output: %q", response.Output)
	}
}

func TestIncrementRejectsUnknownTool(t *testing.T) {
	response := invoke("nope", `{}`)
	if response.ExitCode == nil || *response.ExitCode != 1 {
		t.Fatalf("expected an error response: %+v", response)
	}
}
