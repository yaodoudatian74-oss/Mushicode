package engine

import "testing"

func TestDispatchesTypedEngineExports(t *testing.T) {
	var submission, singleTurn, subTask bool
	handlers := Handlers{
		Submission: func(value Submission) bool {
			_, submission = value.(End)
			return true
		},
		SingleTurn: func(value Submission) { _, singleTurn = value.(UserInput) },
		SubTask: func(name, raw string) {
			subTask = name == "task" && raw == "params"
		},
	}
	if !DispatchSubmission(`{"id":"end-1","type":"end"}`, handlers) {
		t.Fatal("submission handler unexpectedly stopped")
	}
	DispatchSingleTurn(`{"id":"user-1","type":"user_input","text":"hello"}`, handlers)
	DispatchSubTask("task", "params", handlers)
	if !submission || !singleTurn || !subTask {
		t.Fatalf("handlers were not all invoked: %v %v %v", submission, singleTurn, subTask)
	}
}

func TestInvalidSubmissionIsLoggedWithoutCallingHandler(t *testing.T) {
	oldLog := TestLog
	t.Cleanup(func() { TestLog = oldLog })
	var logged string
	TestLog = func(_, message string) { logged = message }
	called := false

	if !DispatchSubmission(`{"id":"missing-type"}`, Handlers{Submission: func(Submission) bool {
		called = true
		return false
	}}) {
		t.Fatal("invalid input should not stop the host loop")
	}
	if called || logged == "" {
		t.Fatalf("called=%v log=%q", called, logged)
	}
}

func TestHostStubsMakeNativeTestsPossible(t *testing.T) {
	oldParameters := TestParameters
	t.Cleanup(func() { TestParameters = oldParameters })
	TestParameters = func() string { return `{"answer":42}` }
	if got := Parameters(); got != `{"answer":42}` {
		t.Fatalf("Parameters() = %q", got)
	}
}
