const { record, complete } = require("./lib/validation-files.cjs");
module.exports = class ValidationFileReporter {
  constructor(config) {
    // API tests run several normal project phases in separate Jest processes.
    if (process.env.VALIDATION_FILE_GROUP && config.selectProjects?.length) {
      process.env.VALIDATION_FILE_GROUP += ":" + config.selectProjects.slice().sort().join(",");
    }
  }
  onTestResult(_test, result) {
    const passed = !result.testExecError && result.numFailingTests === 0;
    record(result.testFilePath, passed ? (result.numPassingTests > 0 ? "passed" : "excluded") : "incomplete");
  }
  onRunComplete(_contexts, results) {
    // The existing suite wrappers independently check normal discovery.
    complete(results.testResults.map((result) => result.testFilePath),
      !results.wasInterrupted && results.numTotalTestSuites === results.testResults.length &&
      results.numFailedTestSuites === 0 && results.numFailedTests === 0);
  }
};
