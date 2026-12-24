package engine

// Handlers connects the three engine world exports to plugin logic.
type Handlers struct {
	Submission func(Submission) bool
	SingleTurn func(Submission)
	SubTask    func(functionName, parametersJSON string)
}

func DispatchSubmission(submissionJSON string, handlers Handlers) bool {
	if handlers.Submission == nil {
		Log("error", "sakanacode: engine submission handler is nil")
		return false
	}
	submission, err := DecodeSubmission(submissionJSON)
	if err != nil {
		Log("error", "sakanacode: invalid engine submission: "+err.Error())
		return true
	}
	return handlers.Submission(submission)
}

func DispatchSingleTurn(submissionJSON string, handlers Handlers) {
	if handlers.SingleTurn == nil {
		Log("error", "sakanacode: engine single-turn handler is nil")
		return
	}
	submission, err := DecodeSubmission(submissionJSON)
	if err != nil {
		Log("error", "sakanacode: invalid engine submission: "+err.Error())
		return
	}
	handlers.SingleTurn(submission)
}

func DispatchSubTask(functionName, parametersJSON string, handlers Handlers) {
	if handlers.SubTask == nil {
		Log("error", "sakanacode: engine sub-task handler is nil")
		return
	}
	handlers.SubTask(functionName, parametersJSON)
}
