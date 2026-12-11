import files from "./lib/validation-files.cjs";
export default class ValidationVitestReporter {
  onTestModuleEnd(module) {
    files.record(module.moduleId, module.state() === "passed" ? "passed" :
      module.state() === "skipped" ? "excluded" : "incomplete");
  }
  onTestRunEnd(modules, errors, reason) {
    files.complete(modules.map((module) => module.moduleId),
      reason === "passed" && errors.length === 0 &&
      modules.every((module) => ["passed", "skipped"].includes(module.state())));
  }
}
