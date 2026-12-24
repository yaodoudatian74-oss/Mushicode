package main

import (
	"encoding/json"

	"github.com/SakanaAI/sakanacode/sdk/go/engine"
)

var handlers = engine.Handlers{
	Submission: handleSubmission,
	SingleTurn: invokeSingleTurn,
	SubTask:    invokeSubTask,
}

func runTurn(submission engine.UserInput) {
	engine.NotifyTurnStarted(submission.ID, submission.Text)

	pending := userMessage(submission)
	for {
		engine.DrainMailbox(submission.ID)
		result, err := engine.DecodeLLMResult(engine.CallLLM(submission.ID, pending))
		pending = nil
		if err != nil {
			engine.Log("error", "LLM result JSON parse error: "+err.Error())
			return
		}

		switch result := result.(type) {
		case engine.LLMCancelled:
			if !engine.TryCloseMailbox() {
				engine.Log("warn", "The current turn is aborted; remaining mailbox messages will be dropped.")
			}
			engine.NotifyTurnAborted(submission.ID)
			return
		case engine.LLMError:
			engine.Log("error", "LLM call failed")
			return
		case engine.Message:
			if result.Content != nil {
				engine.Log("info", "LLM message = "+*result.Content)
			}
			if result.ToolCalls == nil || len(*result.ToolCalls) == 0 {
				if engine.TryCloseMailbox() {
					engine.NotifyTurnCompleted(submission.ID)
					return
				}
				continue
			}
			for _, toolCall := range *result.ToolCalls {
				toolCallJSON, err := json.Marshal(toolCall)
				if err != nil {
					engine.Log("error", "tool call JSON error: "+err.Error())
					continue
				}
				engine.CallTool(submission.ID, string(toolCallJSON))
			}
		}
	}
}

// userMessage turns the opening submission into the message to add before the
// first LLM call, carrying the user's text and attached files. It returns nil
// when there is nothing to add (empty text and no attachments).
func userMessage(submission engine.UserInput) *engine.Message {
	if submission.Text == "" && len(submission.Attachments) == 0 {
		return nil
	}
	content := submission.Text
	return &engine.Message{
		Role:        "user",
		Content:     &content,
		Attachments: submission.Attachments,
	}
}

func invokeSubTask(functionName, parametersJSON string) {
	if functionName != "run-turn" {
		engine.Log("error", "unknown sub-task: "+functionName)
		return
	}
	submission, err := engine.DecodeSubmission(parametersJSON)
	if err != nil {
		engine.Log("error", "submission JSON parse error: "+err.Error())
		return
	}
	userInput, ok := submission.(engine.UserInput)
	if !ok {
		engine.Log("error", "run-turn requires a user_input submission")
		return
	}
	runTurn(userInput)
}

func invokeSingleTurn(submission engine.Submission) {
	userInput, ok := submission.(engine.UserInput)
	if !ok {
		engine.Log("error", "single-turn requires a user_input submission")
		return
	}
	runTurn(userInput)
}

func handleSubmission(submission engine.Submission) bool {
	switch submission := submission.(type) {
	case engine.End:
		return false
	case engine.UserInput:
		submissionJSON, err := json.Marshal(submission)
		if err != nil {
			engine.Log("error", "failed to marshal a submission: "+err.Error())
			return true
		}
		pending := engine.IsSessionActive() && engine.QueueInput(string(submissionJSON))
		if !pending {
			if submission.ClientMessageID != "" {
				engine.NotifySubmitted(submission.ID, submission.ClientMessageID)
			}
			engine.Spawn(submission.ID, "run-turn", string(submissionJSON))
		}
	case engine.StartSteeringSubmission:
		engine.StartSteering(submission.ID, submission.ClientMessageID)
	case engine.Compact:
		parametersJSON, err := json.Marshal(engine.CompactionParams{
			Reason: engine.CompactionReasonManual,
		})
		if err != nil {
			engine.Log("error", "failed to marshal compaction parameters: "+err.Error())
			return true
		}
		engine.SpawnBuiltinCompaction(submission.ID, string(parametersJSON))
	case engine.Interrupt:
		engine.CancelActiveSession()
	case engine.SubmissionError:
		// The error has already been reported while propagating the submission.
	case engine.TurnEnd:
		if queued := engine.FinishActiveTask(); queued != "" {
			next, err := engine.DecodeSubmission(queued)
			if err != nil {
				engine.Log("error", "queued submission JSON parse error: "+err.Error())
				return true
			}
			return handleSubmission(next)
		}
	}
	return true
}

func main() {}
