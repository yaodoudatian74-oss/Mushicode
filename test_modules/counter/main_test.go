package main

import (
	"testing"

	"github.com/SakanaAI/sakanacode/sdk/go/middleware"
)

func TestHandleIncrementsStateAndRewritesSystemPrompt(t *testing.T) {
	oldParameters := middleware.TestParameters
	oldLog := middleware.TestLog
	oldGetState := middleware.TestGetState
	oldSetState := middleware.TestSetState
	t.Cleanup(func() {
		middleware.TestParameters = oldParameters
		middleware.TestLog = oldLog
		middleware.TestGetState = oldGetState
		middleware.TestSetState = oldSetState
	})
	middleware.TestParameters = func() string { return `{"prefix_prompt":"Count: "}` }
	middleware.TestLog = func(_, _ string) {}
	middleware.TestGetState = func() string { return `{"count":2}` }
	var writtenState string
	middleware.TestSetState = func(valueJSON string) { writtenState = valueJSON }

	systemPrompt := "Base"
	event := &middleware.Event{
		Point: middleware.HookModelBeforeCall,
		Payload: middleware.ModelBeforeCallPayload{
			Messages: []middleware.Message{{Role: "system", Content: &systemPrompt}},
			Tools:    []middleware.ToolDefinitionSummary{},
		},
	}
	actions := handle(event)
	if writtenState != `{"count":3}` {
		t.Fatalf("unexpected state write: %s", writtenState)
	}
	if len(actions) != 1 {
		t.Fatalf("expected one action, got %d", len(actions))
	}
	rewrite, ok := actions[0].(middleware.ModelSystemReplace)
	if !ok || rewrite.Content != "Base\n\nCount: 3" {
		t.Fatalf("unexpected rewrite action: %#v", actions[0])
	}
}
