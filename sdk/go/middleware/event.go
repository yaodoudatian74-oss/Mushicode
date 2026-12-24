package middleware

import (
	"encoding/json"
	"fmt"

	"github.com/SakanaAI/sakanacode/sdk/go/protocol"
)

// Event is one validated middleware invocation from Sakana Code.
type Event protocol.MiddlewareEventEnvelope

func (event *Event) UnmarshalJSON(data []byte) error {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(data, &fields); err != nil {
		return err
	}
	for _, required := range []string{
		"plugin_api", "invocation_id", "session_id", "point", "module_id",
		"timestamp_ms", "payload", "runtime", "limits", "state",
	} {
		if _, ok := fields[required]; !ok {
			return fmt.Errorf("missing required field %q", required)
		}
	}

	var decoded protocol.MiddlewareEventEnvelope
	if err := json.Unmarshal(data, &decoded); err != nil {
		return err
	}
	if decoded.PluginAPI != protocol.MiddlewareEventEnvelopePluginAPISakanacodeMiddlewareV0 {
		return fmt.Errorf("unsupported plugin_api %q", decoded.PluginAPI)
	}
	payload, err := decodePayload(decoded.Point, fields["payload"])
	if err != nil {
		return err
	}
	decoded.Payload = payload
	*event = Event(decoded)
	return nil
}

func decodePayload(point protocol.MiddlewareEventEnvelopePoint, raw json.RawMessage) (any, error) {
	switch point {
	case HookTurnStart:
		return decodePayloadAs[TurnStartPayload](raw, protocol.TurnStartPayloadPointTurnStart)
	case HookTurnEnd:
		return decodePayloadAs[TurnEndPayload](raw, protocol.TurnEndPayloadPointTurnEnd)
	case HookTurnCancel:
		return decodePayloadAs[TurnCancelPayload](raw, protocol.TurnCancelPayloadPointTurnCancel)
	case HookModelBeforeCall:
		return decodePayloadAs[ModelBeforeCallPayload](raw, protocol.ModelBeforeCallPayloadPointModelBeforeCall)
	case HookModelAfterResponse:
		return decodePayloadAs[ModelAfterResponsePayload](raw, protocol.ModelAfterResponsePayloadPointModelAfterResponse)
	case HookToolBeforeExecute:
		return decodePayloadAs[ToolBeforeExecutePayload](raw, protocol.ToolBeforeExecutePayloadPointToolBeforeExecute)
	case HookToolAfterExecute:
		return decodePayloadAs[ToolAfterExecutePayload](raw, protocol.ToolAfterExecutePayloadPointToolAfterExecute)
	default:
		return nil, fmt.Errorf("unsupported middleware point %q", point)
	}
}

func decodePayloadAs[T any, P ~string](raw json.RawMessage, expected P) (T, error) {
	var payload T
	if err := json.Unmarshal(raw, &payload); err != nil {
		return payload, err
	}
	var tagged struct {
		Point string `json:"point"`
	}
	if err := json.Unmarshal(raw, &tagged); err != nil {
		return payload, err
	}
	if tagged.Point != string(expected) {
		return payload, fmt.Errorf("payload point %q does not match %q", tagged.Point, expected)
	}
	return payload, nil
}

func (event Event) MarshalJSON() ([]byte, error) {
	return json.Marshal(protocol.MiddlewareEventEnvelope(event))
}

func (event *Event) TurnStart() (*TurnStartPayload, bool) {
	return payload[TurnStartPayload](event)
}

func (event *Event) TurnEnd() (*TurnEndPayload, bool) {
	return payload[TurnEndPayload](event)
}

func (event *Event) TurnCancel() (*TurnCancelPayload, bool) {
	return payload[TurnCancelPayload](event)
}

func (event *Event) ModelBeforeCall() (*ModelBeforeCallPayload, bool) {
	return payload[ModelBeforeCallPayload](event)
}

func (event *Event) ModelAfterResponse() (*ModelAfterResponsePayload, bool) {
	return payload[ModelAfterResponsePayload](event)
}

func (event *Event) ToolBeforeExecute() (*ToolBeforeExecutePayload, bool) {
	return payload[ToolBeforeExecutePayload](event)
}

func (event *Event) ToolAfterExecute() (*ToolAfterExecutePayload, bool) {
	return payload[ToolAfterExecutePayload](event)
}

func payload[T any](event *Event) (*T, bool) {
	if event == nil {
		return nil, false
	}
	value, ok := event.Payload.(T)
	if !ok {
		return nil, false
	}
	return &value, true
}

// SystemPrompt returns the first system message at model.before_call.
func (event *Event) SystemPrompt() string {
	payload, ok := event.ModelBeforeCall()
	if !ok {
		return ""
	}
	for _, message := range payload.Messages {
		if message.Role == "system" && message.Content != nil {
			return *message.Content
		}
	}
	return ""
}
