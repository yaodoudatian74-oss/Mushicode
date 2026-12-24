// Package middleware provides typed dispatch and host APIs for Sakana Code
// middleware plugins.
package middleware

import "github.com/SakanaAI/sakanacode/sdk/go/protocol"

const PluginAPI = protocol.MiddlewareModuleResponsePluginAPISakanacodeMiddlewareV0

// Action is a middleware action whose wire discriminator is stamped by Dispatch.
type Action interface {
	protocolAction() protocol.MiddlewareAction
}

type ModelSystemAppend protocol.ModelSystemAppend
type ModelUserInject protocol.ModelUserInject
type ModelSystemReplace protocol.ModelSystemReplace
type ModelRequestRewrite protocol.ModelRequestRewrite
type ModelToolInject protocol.ModelToolInject
type ModelResponseRewrite protocol.ModelResponseRewrite
type ModelShortCircuit protocol.ModelShortCircuit
type ToolInputRewrite protocol.ToolInputRewrite
type ToolShortCircuit protocol.ToolShortCircuit
type ToolResultRewrite protocol.ToolResultRewrite
type ToolDecision protocol.ToolDecisionAction
type ToolDecisionValue = protocol.ToolDecisionActionDecision
type ToolMediaRedact protocol.ToolMediaRedact
type SessionContinue protocol.SessionContinue

const (
	ToolAllow = protocol.ToolDecisionActionDecisionAllow
	ToolAsk   = protocol.ToolDecisionActionDecisionAsk
	ToolDeny  = protocol.ToolDecisionActionDecisionDeny
)

func (action ModelSystemAppend) protocolAction() protocol.MiddlewareAction {
	wire := protocol.ModelSystemAppend(action)
	wire.Type = protocol.ModelSystemAppendTypeModelSystemAppend
	return wire
}

func (action ModelUserInject) protocolAction() protocol.MiddlewareAction {
	wire := protocol.ModelUserInject(action)
	wire.Type = protocol.ModelUserInjectTypeModelUserInject
	return wire
}

func (action ModelSystemReplace) protocolAction() protocol.MiddlewareAction {
	wire := protocol.ModelSystemReplace(action)
	wire.Type = protocol.ModelSystemReplaceTypeModelSystemReplace
	return wire
}

func (action ModelRequestRewrite) protocolAction() protocol.MiddlewareAction {
	wire := protocol.ModelRequestRewrite(action)
	wire.Type = protocol.ModelRequestRewriteTypeModelRequestRewrite
	return wire
}

func (action ModelToolInject) protocolAction() protocol.MiddlewareAction {
	wire := protocol.ModelToolInject(action)
	wire.Type = protocol.ModelToolInjectTypeModelToolInject
	return wire
}

func (action ModelResponseRewrite) protocolAction() protocol.MiddlewareAction {
	wire := protocol.ModelResponseRewrite(action)
	wire.Type = protocol.ModelResponseRewriteTypeModelResponseRewrite
	return wire
}

func (action ModelShortCircuit) protocolAction() protocol.MiddlewareAction {
	wire := protocol.ModelShortCircuit(action)
	wire.Type = protocol.ModelShortCircuitTypeModelShortCircuit
	return wire
}

func (action ToolInputRewrite) protocolAction() protocol.MiddlewareAction {
	wire := protocol.ToolInputRewrite(action)
	wire.Type = protocol.ToolInputRewriteTypeToolInputRewrite
	return wire
}

func (action ToolShortCircuit) protocolAction() protocol.MiddlewareAction {
	wire := protocol.ToolShortCircuit(action)
	wire.Type = protocol.ToolShortCircuitTypeToolShortCircuit
	return wire
}

func (action ToolResultRewrite) protocolAction() protocol.MiddlewareAction {
	wire := protocol.ToolResultRewrite(action)
	wire.Type = protocol.ToolResultRewriteTypeToolResultRewrite
	return wire
}

func (action ToolDecision) protocolAction() protocol.MiddlewareAction {
	wire := protocol.ToolDecisionAction(action)
	wire.Type = protocol.ToolDecisionActionTypeToolDecision
	return wire
}

func (action ToolMediaRedact) protocolAction() protocol.MiddlewareAction {
	wire := protocol.ToolMediaRedact(action)
	wire.Type = protocol.ToolMediaRedactTypeToolMediaRedact
	return wire
}

func (action SessionContinue) protocolAction() protocol.MiddlewareAction {
	wire := protocol.SessionContinue(action)
	wire.Type = protocol.SessionContinueTypeSessionContinue
	return wire
}

type Message = protocol.Message
type FunctionCall = protocol.FunctionCall
type ToolCall = protocol.ToolCall
type ToolCalls = protocol.MessageToolCalls
type Context = protocol.MiddlewareContext
type Limits = protocol.MiddlewareLimits
type ToolDefinitionSummary = protocol.ToolDefinitionSummary
type ToolCapability = protocol.ToolCapability
type ToolParameters = protocol.ToolParameters
type ToolParameterProperty = protocol.ToolParameterProperty

const (
	ToolCapabilityFsRead        = protocol.ToolCapabilityFsRead
	ToolCapabilityFsWrite       = protocol.ToolCapabilityFsWrite
	ToolCapabilityProcessExec   = protocol.ToolCapabilityProcessExec
	ToolCapabilityNetwork       = protocol.ToolCapabilityNetwork
	ToolCapabilityScreenCapture = protocol.ToolCapabilityScreenCapture
	ToolCapabilityHostInput     = protocol.ToolCapabilityHostInput
)

const (
	HookTurnStart          = protocol.MiddlewareEventEnvelopePointTurnStart
	HookTurnEnd            = protocol.MiddlewareEventEnvelopePointTurnEnd
	HookTurnCancel         = protocol.MiddlewareEventEnvelopePointTurnCancel
	HookModelBeforeCall    = protocol.MiddlewareEventEnvelopePointModelBeforeCall
	HookModelAfterResponse = protocol.MiddlewareEventEnvelopePointModelAfterResponse
	HookToolBeforeExecute  = protocol.MiddlewareEventEnvelopePointToolBeforeExecute
	HookToolAfterExecute   = protocol.MiddlewareEventEnvelopePointToolAfterExecute
)

type TurnStartPayload = protocol.TurnStartPayload
type TurnEndPayload = protocol.TurnEndPayload
type TurnCancelPayload = protocol.TurnCancelPayload
type ModelBeforeCallPayload = protocol.ModelBeforeCallPayload
type ModelAfterResponsePayload = protocol.ModelAfterResponsePayload
type ToolBeforeExecutePayload = protocol.ToolBeforeExecutePayload
type ToolAfterExecutePayload = protocol.ToolAfterExecutePayload
