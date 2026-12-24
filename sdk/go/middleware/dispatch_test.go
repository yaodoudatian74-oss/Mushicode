package middleware

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/SakanaAI/sakanacode/sdk/go/protocol"
)

func eventJSON(t *testing.T, invocationID string, payload any) string {
	t.Helper()
	point := protocol.MiddlewareEventEnvelopePointModelBeforeCall
	switch payload.(type) {
	case protocol.TurnStartPayload:
		point = protocol.MiddlewareEventEnvelopePointTurnStart
	case protocol.TurnEndPayload:
		point = protocol.MiddlewareEventEnvelopePointTurnEnd
	case protocol.TurnCancelPayload:
		point = protocol.MiddlewareEventEnvelopePointTurnCancel
	case protocol.ModelAfterResponsePayload:
		point = protocol.MiddlewareEventEnvelopePointModelAfterResponse
	case protocol.ToolBeforeExecutePayload:
		point = protocol.MiddlewareEventEnvelopePointToolBeforeExecute
	case protocol.ToolAfterExecutePayload:
		point = protocol.MiddlewareEventEnvelopePointToolAfterExecute
	}
	data, err := json.Marshal(protocol.MiddlewareEventEnvelope{
		PluginAPI:    protocol.MiddlewareEventEnvelopePluginAPISakanacodeMiddlewareV0,
		InvocationID: invocationID,
		SessionID:    "session-1",
		Point:        point,
		ModuleID:     "test",
		TimestampMS:  1,
		Payload:      payload,
		Runtime:      protocol.MiddlewareContext{CWD: "/tmp"},
		Limits:       protocol.MiddlewareLimits{TimeoutMS: 1, MaxOutputBytes: 1024},
		State:        nil,
	})
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func TestDispatchStampsProtocolAndNormalizesNilActions(t *testing.T) {
	raw := eventJSON(t, "inv-1", protocol.ModelBeforeCallPayload{
		Messages: []protocol.Message{},
		Point:    protocol.ModelBeforeCallPayloadPointModelBeforeCall,
		Tools:    []protocol.ToolDefinitionSummary{},
	})
	out := Dispatch(raw, func(event *Event) []Action {
		if event.InvocationID != "inv-1" {
			t.Fatalf("unexpected invocation ID %q", event.InvocationID)
		}
		return nil
	})
	var got protocol.MiddlewareModuleResponse
	if err := json.Unmarshal([]byte(out), &got); err != nil {
		t.Fatal(err)
	}
	if got.PluginAPI != protocol.MiddlewareModuleResponsePluginAPISakanacodeMiddlewareV0 || got.InvocationID != "inv-1" {
		t.Fatalf("unexpected response: %+v", got)
	}
	if got.Actions == nil || len(got.Actions) != 0 {
		t.Fatalf("actions must be a non-nil empty array: %s", out)
	}
}

func TestDispatchStampsModelShortCircuit(t *testing.T) {
	raw := eventJSON(t, "inv-short", protocol.ModelBeforeCallPayload{
		Messages: []protocol.Message{},
		Point:    protocol.ModelBeforeCallPayloadPointModelBeforeCall,
		Tools:    []protocol.ToolDefinitionSummary{},
	})
	out := Dispatch(raw, func(*Event) []Action {
		return []Action{ModelShortCircuit{Message: Message{Role: "assistant"}}}
	})
	if !strings.Contains(out, `"type":"model.short_circuit"`) {
		t.Fatalf("the action must carry its wire type: %s", out)
	}
}

func TestStateHostFunctionsUseNativeDoubles(t *testing.T) {
	oldGetState, oldSetState := TestGetState, TestSetState
	t.Cleanup(func() { TestGetState, TestSetState = oldGetState, oldSetState })

	TestGetState = func() string { return `{"count":2}` }
	var written string
	TestSetState = func(valueJSON string) { written = valueJSON }

	if got := GetState(); got != `{"count":2}` {
		t.Fatalf("GetState() = %q", got)
	}
	SetState(`{"count":3}`)
	if written != `{"count":3}` {
		t.Fatalf("SetState wrote %q", written)
	}
}

func TestDispatchMarshalFailureReturnsCorrelatedEmptyResponse(t *testing.T) {
	oldLog := TestLog
	t.Cleanup(func() { TestLog = oldLog })
	var logged string
	TestLog = func(_, message string) { logged = message }

	raw := eventJSON(t, "inv-3", protocol.ModelBeforeCallPayload{
		Messages: []protocol.Message{},
		Point:    protocol.ModelBeforeCallPayloadPointModelBeforeCall,
		Tools:    []protocol.ToolDefinitionSummary{},
	})
	out := Dispatch(raw, func(*Event) []Action {
		return []Action{ModelResponseRewrite{Message: Message{
			Role:          "assistant",
			ResponseItems: []any{make(chan int)},
		}}}
	})
	if out != `{"plugin_api":"sakanacode.middleware.v0","invocation_id":"inv-3","actions":[]}` {
		t.Fatalf("unexpected fallback: %s", out)
	}
	if !strings.Contains(logged, "marshal failed") {
		t.Fatalf("expected an error log, got %q", logged)
	}
}

func TestSystemPromptUsesGeneratedPayload(t *testing.T) {
	content := "base"
	event := Event(protocol.MiddlewareEventEnvelope{
		Payload: protocol.ModelBeforeCallPayload{
			Messages: []protocol.Message{{Role: "system", Content: &content}},
			Point:    protocol.ModelBeforeCallPayloadPointModelBeforeCall,
			Tools:    []protocol.ToolDefinitionSummary{},
		},
	})
	if got := event.SystemPrompt(); got != "base" {
		t.Fatalf("SystemPrompt() = %q", got)
	}
}

func TestDispatchRejectsIncompleteEventsBeforeCallingHandler(t *testing.T) {
	oldLog := TestLog
	t.Cleanup(func() { TestLog = oldLog })
	var logged string
	TestLog = func(_, message string) { logged = message }
	called := false

	Dispatch(`{"invocation_id":"inv-1"}`, func(*Event) []Action {
		called = true
		return nil
	})
	if called || !strings.Contains(logged, "invalid middleware event") {
		t.Fatalf("called=%v log=%q", called, logged)
	}
}
