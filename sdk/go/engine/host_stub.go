//go:build !tinygo.wasm

package engine

var (
	TestLog                    = func(level, message string) {}
	TestParameters             = func() string { return "{}" }
	TestIsSessionActive        = func() bool { return false }
	TestFinishActiveTask       = func() string { return "" }
	TestCancelActiveSession    = func() {}
	TestNotifySubmitted        = func(submissionID, clientMessageID string) {}
	TestNotifyTurnStarted      = func(submissionID, input string) {}
	TestNotifyTurnCompleted    = func(submissionID string) {}
	TestNotifyTurnAborted      = func(submissionID string) {}
	TestCallLLM                = func(submissionID, messageJSON string) string { return "" }
	TestCallTool               = func(submissionID, toolJSON string) string { return "" }
	TestQueueInput             = func(submissionJSON string) bool { return false }
	TestStartSteering          = func(submissionID, clientMessageID string) {}
	TestDrainMailbox           = func(submissionID string) bool { return false }
	TestTryCloseMailbox        = func() bool { return false }
	TestSpawn                  = func(submissionID, functionName, parametersJSON string) {}
	TestSpawnBuiltinCompaction = func(submissionID, parametersJSON string) {}
)

func Log(level, message string) { TestLog(level, message) }
func Parameters() string        { return TestParameters() }
func IsSessionActive() bool     { return TestIsSessionActive() }
func FinishActiveTask() string  { return TestFinishActiveTask() }
func CancelActiveSession()      { TestCancelActiveSession() }
func NotifySubmitted(submissionID, clientMessageID string) {
	TestNotifySubmitted(submissionID, clientMessageID)
}
func NotifyTurnStarted(submissionID, input string) {
	TestNotifyTurnStarted(submissionID, input)
}
func NotifyTurnCompleted(submissionID string) { TestNotifyTurnCompleted(submissionID) }
func NotifyTurnAborted(submissionID string)   { TestNotifyTurnAborted(submissionID) }
func CallLLM(submissionID string, message *Message) string {
	return TestCallLLM(submissionID, encodeMessage(message))
}
func CallTool(submissionID, toolJSON string) string {
	return TestCallTool(submissionID, toolJSON)
}
func QueueInput(submissionJSON string) bool { return TestQueueInput(submissionJSON) }
func StartSteering(submissionID, clientMessageID string) {
	TestStartSteering(submissionID, clientMessageID)
}
func DrainMailbox(submissionID string) bool { return TestDrainMailbox(submissionID) }
func TryCloseMailbox() bool                 { return TestTryCloseMailbox() }
func Spawn(submissionID, functionName, parametersJSON string) {
	TestSpawn(submissionID, functionName, parametersJSON)
}
func SpawnBuiltinCompaction(submissionID, parametersJSON string) {
	TestSpawnBuiltinCompaction(submissionID, parametersJSON)
}
