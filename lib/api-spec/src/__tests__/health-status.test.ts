import { readFileSync } from "fs";
import { resolve } from "path";
import { parse } from "yaml";

const spec = parse(readFileSync(resolve(__dirname, "../../openapi.yaml"), "utf8"));

describe("health readiness provider status contract", () => {
  it("documents every passive provider status without weakening readiness", () => {
    expect(
      spec.paths["/healthz"].get.responses["200"].content["application/json"].schema,
    ).toEqual({ $ref: "#/components/schemas/HealthStatus" });
    const health = spec.components.schemas.HealthStatus;
    expect(health.properties.bots.additionalProperties).toEqual({
      type: "string",
      enum: ["ok", "timeout", "404", "error", "budget_limited"],
    });
    expect(health.properties.status.enum).toEqual(["ok", "degraded", "error"]);
    expect(health.required).toEqual(["status"]);
  });
});
