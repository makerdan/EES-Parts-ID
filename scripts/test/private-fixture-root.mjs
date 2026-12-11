// This module must be imported before executing private black-box fixtures.
// Expected killed/corrupt publishers belong to their fixture's resource, not
// to the enclosing validation step's successful dependency/result record.
// This does not detach processes: the outer subreaper still contains/reaps the
// entire kernel descendant tree. Real nested callers enrol inside each fixture.
for (const key of [
  "OWNED_WORKER_PARENT_STATE", "OWNED_COMMAND_STATE_POINTER", "VALIDATION_STEP_TOKEN",
  "VALIDATION_FILE_DIRECTORY", "VALIDATION_FILE_FINGERPRINT", "VALIDATION_FILE_GROUP",
]) delete process.env[key];
