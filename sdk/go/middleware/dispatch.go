package middleware

import (
	"encoding/json"
	"strconv"

	"github.com/SakanaAI/sakanacode/sdk/go/protocol"
)

// Handler processes one event. Returning nil requests no actions.
type Handler func(event *Event) []Action

// Dispatch validates an event, invokes handler, and returns a correlated
// protocol response. Every failure path returns well-formed JSON.
func Dispatch(eventJSON string, handler Handler) string {
	var event Event
	if err := json.Unmarshal([]byte(eventJSON), &event); err != nil {
		Log("warn", "sakanacode: invalid middleware event: "+err.Error())
		return emptyResponse("")
	}
	if handler == nil {
		Log("error", "sakanacode: middleware handler is nil")
		return emptyResponse(event.InvocationID)
	}
	actions := handler(&event)
	if actions == nil {
		actions = []Action{}
	}
	wireActions := make([]protocol.MiddlewareAction, 0, len(actions))
	for _, action := range actions {
		if action != nil {
			wireActions = append(wireActions, action.protocolAction())
		}
	}
	response := protocol.MiddlewareModuleResponse{
		PluginAPI:    protocol.MiddlewareModuleResponsePluginAPISakanacodeMiddlewareV0,
		InvocationID: event.InvocationID,
		Actions:      wireActions,
		Diagnostics:  []protocol.MiddlewareDiagnostic{},
	}
	out, err := json.Marshal(response)
	if err != nil {
		Log("error", "sakanacode: middleware response marshal failed: "+err.Error())
		return emptyResponse(event.InvocationID)
	}
	return string(out)
}

// NoSlashCommands returns a serialized SlashCommandsResponse offering no slash
// commands, for middleware that adds none.
func NoSlashCommands() string {
	return `{"commands":[]}`
}

func emptyResponse(invocationID string) string {
	return `{"plugin_api":"` + string(PluginAPI) + `","invocation_id":` +
		strconv.Quote(invocationID) + `,"actions":[]}`
}
