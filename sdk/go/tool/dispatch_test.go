package tool

import (
	"encoding/json"
	"testing"

	"github.com/SakanaAI/sakanacode/sdk/go/protocol"
)

func TestDispatchStampsAndSerializesResponse(t *testing.T) {
	out := Dispatch("hello", `{}`, func(name, args string) Response {
		if name != "hello" || args != `{}` {
			t.Fatalf("unexpected invocation: %q %q", name, args)
		}
		return Response{Output: "world"}
	})
	var got Response
	if err := json.Unmarshal([]byte(out), &got); err != nil {
		t.Fatal(err)
	}
	if got.PluginAPI != protocol.ToolWASMModuleResponsePluginAPISakanacodeToolV0 || got.Output != "world" || got.ExitCode != nil {
		t.Fatalf("unexpected response: %+v", got)
	}
}

func TestErrorfSetsExitCode(t *testing.T) {
	got := Errorf("bad %s", "input")
	if got.PluginAPI != protocol.ToolWASMModuleResponsePluginAPISakanacodeToolV0 || got.Output != "bad input" ||
		got.ExitCode == nil || *got.ExitCode != 1 {
		t.Fatalf("unexpected error response: %+v", got)
	}
}

func TestParametersUsesHostValue(t *testing.T) {
	oldParameters := TestParameters
	t.Cleanup(func() { TestParameters = oldParameters })
	TestParameters = func() string { return `{"answer":42}` }

	if got := Parameters(); got != `{"answer":42}` {
		t.Fatalf("Parameters() = %q", got)
	}
}
