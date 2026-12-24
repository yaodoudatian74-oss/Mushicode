//go:build tinygo.wasm

package engine

//go:wasmimport sakanacode:engine/host@0.1.0 log
func hostLog(level string, message string)

//go:wasmimport sakanacode:engine/host@0.1.0 parameters
func hostParameters(result *string)

//go:wasmimport sakanacode:engine/host@0.1.0 is-session-active
func hostIsSessionActive() bool

//go:wasmimport sakanacode:engine/host@0.1.0 finish-active-task
func hostFinishActiveTask(result *string)

//go:wasmimport sakanacode:engine/host@0.1.0 cancel-active-session
func hostCancelActiveSession()

//go:wasmimport sakanacode:engine/host@0.1.0 notify-submitted
func hostNotifySubmitted(submissionID string, clientMessageID string)

//go:wasmimport sakanacode:engine/host@0.1.0 notify-turn-started
func hostNotifyTurnStarted(submissionID string, input string)

//go:wasmimport sakanacode:engine/host@0.1.0 notify-turn-completed
func hostNotifyTurnCompleted(submissionID string)

//go:wasmimport sakanacode:engine/host@0.1.0 notify-turn-aborted
func hostNotifyTurnAborted(submissionID string)

//go:wasmimport sakanacode:engine/host@0.1.0 call-llm
func hostCallLLM(submissionID string, messageJSON string, result *string)

//go:wasmimport sakanacode:engine/host@0.1.0 call-tool
func hostCallTool(submissionID string, toolJSON string, result *string)

//go:wasmimport sakanacode:engine/host@0.1.0 queue-input
func hostQueueInput(submissionJSON string) bool

//go:wasmimport sakanacode:engine/host@0.1.0 start-steering
func hostStartSteering(submissionID string, clientMessageID string)

//go:wasmimport sakanacode:engine/host@0.1.0 drain-mailbox
func hostDrainMailbox(submissionID string) bool

//go:wasmimport sakanacode:engine/host@0.1.0 try-close-mailbox
func hostTryCloseMailbox() bool

//go:wasmimport sakanacode:engine/host@0.1.0 spawn
func hostSpawn(submissionID string, functionName string, parametersJSON string)

//go:wasmimport sakanacode:engine/host@0.1.0 spawn-builtin-compaction
func hostSpawnBuiltinCompaction(submissionID string, parametersJSON string)

func Log(level, message string) { hostLog(level, message) }

func Parameters() string {
	var result string
	hostParameters(&result)
	return result
}

func IsSessionActive() bool { return hostIsSessionActive() }

func FinishActiveTask() string {
	var result string
	hostFinishActiveTask(&result)
	return result
}

func CancelActiveSession() { hostCancelActiveSession() }
func NotifySubmitted(submissionID, clientMessageID string) {
	hostNotifySubmitted(submissionID, clientMessageID)
}
func NotifyTurnStarted(submissionID, input string) { hostNotifyTurnStarted(submissionID, input) }
func NotifyTurnCompleted(submissionID string)      { hostNotifyTurnCompleted(submissionID) }
func NotifyTurnAborted(submissionID string)        { hostNotifyTurnAborted(submissionID) }

// CallLLM appends `message` (nil adds nothing) to the conversation, then calls
// the LLM and returns its reply as JSON.
func CallLLM(submissionID string, message *Message) string {
	var result string
	hostCallLLM(submissionID, encodeMessage(message), &result)
	return result
}

func CallTool(submissionID, toolJSON string) string {
	var result string
	hostCallTool(submissionID, toolJSON, &result)
	return result
}

func QueueInput(submissionJSON string) bool { return hostQueueInput(submissionJSON) }
func StartSteering(submissionID, clientMessageID string) {
	hostStartSteering(submissionID, clientMessageID)
}

func DrainMailbox(submissionID string) bool { return hostDrainMailbox(submissionID) }
func TryCloseMailbox() bool                 { return hostTryCloseMailbox() }

func Spawn(submissionID, functionName, parametersJSON string) {
	hostSpawn(submissionID, functionName, parametersJSON)
}

func SpawnBuiltinCompaction(submissionID, parametersJSON string) {
	hostSpawnBuiltinCompaction(submissionID, parametersJSON)
}
