package main

import (
	"testing"

	"github.com/SakanaAI/sakanacode/sdk/go/engine"
)

func TestEndSubmissionStopsTheLoop(t *testing.T) {
	if handleSubmission(engine.End{Type: engine.SubmissionEnd}) {
		t.Fatal("end submission must stop the event loop")
	}
}

func TestUserInputSpawnsTurnNatively(t *testing.T) {
	oldActive, oldSpawn := engine.TestIsSessionActive, engine.TestSpawn
	t.Cleanup(func() {
		engine.TestIsSessionActive, engine.TestSpawn = oldActive, oldSpawn
	})
	engine.TestIsSessionActive = func() bool { return false }
	spawned := false
	engine.TestSpawn = func(id, name, raw string) {
		spawned = id == "user-1" && name == "run-turn" && raw != ""
	}

	if !handleSubmission(engine.UserInput{
		ID: "user-1", Text: "hello", Type: engine.SubmissionUserInput,
	}) || !spawned {
		t.Fatal("user input was not spawned")
	}
}
