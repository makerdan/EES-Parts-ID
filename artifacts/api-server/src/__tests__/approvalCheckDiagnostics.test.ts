import type { NextFunction, Request, Response } from "express";

import {
  approvalCheckDiagnostic,
  beginApprovalCheckDiagnostics,
  setApprovalCheckStage,
} from "../lib/approvalCheckDiagnostics";

function start(method = "GET", originalUrl = "/api/auth/status"): Response {
  const res = {} as Response;
  const next = jest.fn();
  beginApprovalCheckDiagnostics({ method, originalUrl } as Request, res, next as NextFunction);
  expect(next).toHaveBeenCalledTimes(1);
  return res;
}

describe("bounded approval-check stages", () => {
  it("tracks code-owned stages per response, including query-string requests", () => {
    const first = start();
    const second = start("GET", "/api/auth/status?ignored=private-value");
    setApprovalCheckStage(first, "user_lookup");
    expect(approvalCheckDiagnostic(first)).toEqual({ approvalCheckStage: "user_lookup" });
    expect(approvalCheckDiagnostic(second)).toEqual({ approvalCheckStage: "clerk_session" });
    expect(JSON.stringify(approvalCheckDiagnostic(second))).not.toContain("private-value");
  });

  it.each([
    ["POST", "/api/auth/status"],
    ["GET", "/api/auth/status/extra"],
    ["GET", "/api/inventory"],
    ["GET", "/api/auth/status/"],
  ])("does not add approval metadata to %s %s", (method, path) => {
    const res = start(method, path);
    setApprovalCheckStage(res, "user_lookup");
    expect(approvalCheckDiagnostic(res)).toEqual({});
  });

  it("ignores arbitrary stage values and spoofed locals", () => {
    const res = start();
    res.locals = { approvalCheckStage: "private-user-token" };
    setApprovalCheckStage(res, "private-user-token" as Parameters<typeof setApprovalCheckStage>[1]);
    expect(approvalCheckDiagnostic(res)).toEqual({ approvalCheckStage: "clerk_session" });
  });
});
