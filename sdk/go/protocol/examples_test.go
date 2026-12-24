package protocol

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func example(t *testing.T, path string) []byte {
	t.Helper()
	_, file, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("locate Go protocol package")
	}
	root := filepath.Clean(filepath.Join(filepath.Dir(file), "..", "..", ".."))
	data, err := os.ReadFile(filepath.Join(root, "protocol", filepath.FromSlash(path)))
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func decode[T any](t *testing.T, path string) {
	t.Helper()
	var value T
	if err := json.Unmarshal(example(t, path), &value); err != nil {
		t.Fatalf("decode %s: %v", path, err)
	}
	if _, err := json.Marshal(value); err != nil {
		t.Fatalf("encode %s after decoding: %v", path, err)
	}
}

func TestValidExamplesDecodeAsGeneratedModels(t *testing.T) {
	decode[Message](t, "testdata/valid/middleware/v0/message.json")
	for _, path := range []string{
		"testdata/valid/middleware/v0/events/turn-start.json",
		"testdata/valid/middleware/v0/events/turn-end.json",
		"testdata/valid/middleware/v0/events/turn-cancel.json",
		"testdata/valid/middleware/v0/events/model-before-call.json",
		"testdata/valid/middleware/v0/events/model-after-response.json",
		"testdata/valid/middleware/v0/events/tool-before-execute.json",
		"testdata/valid/middleware/v0/events/tool-after-execute.json",
	} {
		decode[MiddlewareEventEnvelope](t, path)
	}
	decode[MiddlewareModuleResponse](t, "testdata/valid/middleware/v0/responses/all-actions.json")
	decode[ToolWASMModuleResponse](t, "testdata/valid/tool/v0/success.json")
	decode[ToolWASMModuleResponse](t, "testdata/valid/tool/v0/error.json")

	decode[UserInput](t, "testdata/valid/engine/v0/submissions/user-input.json")
	decode[StartSteering](t, "testdata/valid/engine/v0/submissions/start-steering.json")
	decode[Interrupt](t, "testdata/valid/engine/v0/submissions/interrupt.json")
	decode[Compact](t, "testdata/valid/engine/v0/submissions/compact.json")
	decode[EngineSubmissionError](t, "testdata/valid/engine/v0/submissions/error.json")
	decode[End](t, "testdata/valid/engine/v0/submissions/end.json")
	decode[TurnEnd](t, "testdata/valid/engine/v0/submissions/turn-end.json")
	decode[Message](t, "testdata/valid/engine/v0/llm-result/message.json")
	decode[EngineLLMError](t, "testdata/valid/engine/v0/llm-result/error.json")
	decode[EngineLLMCancelled](t, "testdata/valid/engine/v0/llm-result/cancelled.json")
	decode[ToolCall](t, "testdata/valid/engine/v0/tool-call.json")
	decode[CompactionParams](t, "testdata/valid/engine/v0/compaction-params.json")
}

func TestGeneratedDiscriminatorConstantsConstructWireValues(t *testing.T) {
	action := ModelSystemAppend{
		Content: "context",
		Type:    ModelSystemAppendTypeModelSystemAppend,
	}
	data, err := json.Marshal(action)
	if err != nil {
		t.Fatal(err)
	}
	if string(data) != `{"content":"context","type":"model.system.append"}` {
		t.Fatalf("unexpected action JSON: %s", data)
	}
}
