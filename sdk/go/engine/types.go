// Package engine provides typed dispatch, protocol aliases, and host calls for
// Sakana Code engine plugins.
package engine

import (
	"encoding/json"
	"fmt"

	"github.com/SakanaAI/sakanacode/sdk/go/protocol"
)

type Submission interface{}
type UserInput = protocol.UserInput
type StartSteeringSubmission = protocol.StartSteering
type Interrupt = protocol.Interrupt
type Compact = protocol.Compact
type SubmissionError = protocol.EngineSubmissionError
type End = protocol.End
type TurnEnd = protocol.TurnEnd

const (
	SubmissionUserInput     = protocol.UserInputTypeUserInput
	SubmissionStartSteering = protocol.StartSteeringTypeStartSteering
	SubmissionInterrupt     = protocol.InterruptTypeInterrupt
	SubmissionCompact       = protocol.CompactTypeCompact
	SubmissionErrorType     = protocol.EngineSubmissionErrorTypeError
	SubmissionEnd           = protocol.EndTypeEnd
	SubmissionTurnEnd       = protocol.TurnEndTypeTurnEnd
)

type FunctionCall = protocol.FunctionCall
type ToolCall = protocol.ToolCall
type Message = protocol.Message
type LLMResult interface{}
type LLMError = protocol.EngineLLMError
type LLMCancelled = protocol.EngineLLMCancelled
type CompactionParams = protocol.CompactionParams
type CompactionReason = protocol.CompactionParamsReason

const (
	CompactionReasonManual = protocol.CompactionParamsReasonManual
	CompactionReasonTokens = protocol.CompactionParamsReasonTokens
)

// encodeMessage renders a message as the JSON the host's call-llm expects, or an
// empty string (add nothing) for a nil message.
func encodeMessage(message *Message) string {
	if message == nil {
		return ""
	}
	encoded, err := json.Marshal(message)
	if err != nil {
		Log("error", "failed to marshal message: "+err.Error())
		return ""
	}
	return string(encoded)
}

func DecodeSubmission(valueJSON string) (Submission, error) {
	var tagged struct {
		Type string `json:"type"`
	}
	if err := json.Unmarshal([]byte(valueJSON), &tagged); err != nil {
		return nil, err
	}
	if tagged.Type == "" {
		return nil, fmt.Errorf("engine submission is missing type")
	}
	switch tagged.Type {
	case "user_input":
		return decode[UserInput](valueJSON)
	case "start_steering":
		return decode[StartSteeringSubmission](valueJSON)
	case "interrupt":
		return decode[Interrupt](valueJSON)
	case "compact":
		return decode[Compact](valueJSON)
	case "error":
		return decode[SubmissionError](valueJSON)
	case "end":
		return decode[End](valueJSON)
	case "turn_end":
		return decode[TurnEnd](valueJSON)
	default:
		return nil, fmt.Errorf("unknown engine submission type %q", tagged.Type)
	}
}

func DecodeLLMResult(valueJSON string) (LLMResult, error) {
	var tagged struct {
		Type string `json:"type"`
	}
	if err := json.Unmarshal([]byte(valueJSON), &tagged); err != nil {
		return nil, err
	}
	switch tagged.Type {
	case "error":
		return decode[LLMError](valueJSON)
	case "cancelled":
		return decode[LLMCancelled](valueJSON)
	default:
		return decode[Message](valueJSON)
	}
}

func decode[T any](valueJSON string) (T, error) {
	var value T
	err := json.Unmarshal([]byte(valueJSON), &value)
	return value, err
}
