// Additive reporter wiring for every Jest/Vitest producer, including package
// wrappers, coverage phases and concurrent focused smoke children. No selectors.
const path = require("node:path");
const { createHash } = require("node:crypto");
if (process.env.VALIDATION_FILE_DIRECTORY) {
  const entry = (process.argv[1] || "").replaceAll("\\", "/");
  const jest = /\/(?:jest|jest-cli)\/bin\/jest\.js$/.test(entry);
  const vitest = /\/vitest\/vitest\.mjs$/.test(entry);
  const installed = Symbol.for("parts-id.validation-file-reporter");
  if ((jest || vitest) && !process[installed]) {
    process[installed] = true;
    const suffix = createHash("sha256").update(JSON.stringify(process.argv.slice(2))).digest("hex");
    process.env.VALIDATION_FILE_GROUP += ":" + suffix;
    const reporter = path.join(__dirname, jest ? "validation-file-reporter.cjs" : "validation-vitest-reporter.mjs");
    process.argv.push(jest ? "--reporters=default" : "--reporter=default",
      (jest ? "--reporters=" : "--reporter=") + reporter);
  }
}
