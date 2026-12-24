// Package tool provides typed dispatch and host helpers for Sakana Code tool
// plugins.
package tool

import (
	"encoding/json"
	"fmt"
	"strconv"

	"github.com/SakanaAI/sakanacode/sdk/go/protocol"
)

const PluginAPI = protocol.ToolWASMModuleResponsePluginAPISakanacodeToolV0

type Response = protocol.ToolWASMModuleResponse

// Handler invokes one tool declared by the plugin manifest.
type Handler func(toolName, argsJSON string) Response

// Text returns a successful text response.
func Text(output string) Response {
	return Response{PluginAPI: PluginAPI, Output: output}
}

// Errorf returns a failed response with exit code 1.
func Errorf(format string, args ...any) Response {
	exitCode := int32(1)
	return Response{
		PluginAPI: PluginAPI,
		Output:    fmt.Sprintf(format, args...),
		ExitCode:  &exitCode,
	}
}

// Dispatch invokes handler and serializes its response. The SDK owns the
// protocol marker so handlers cannot accidentally return a stale API value.
func Dispatch(toolName, argsJSON string, handler Handler) string {
	if handler == nil {
		Log("error", "sakanacode: tool handler is nil")
		return fallbackResponse("tool handler is nil")
	}
	response := handler(toolName, argsJSON)
	response.PluginAPI = PluginAPI
	out, err := json.Marshal(response)
	if err != nil {
		Log("error", "sakanacode: tool response marshal failed: "+err.Error())
		return fallbackResponse("failed to serialize tool response")
	}
	return string(out)
}

func fallbackResponse(message string) string {
	out, err := json.Marshal(Errorf("%s", message))
	if err != nil {
		return `{"plugin_api":` + strconv.Quote(string(PluginAPI)) +
			`,"output":"failed to serialize tool response","exit_code":1}`
	}
	return string(out)
}
