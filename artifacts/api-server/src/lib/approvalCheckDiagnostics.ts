import type { NextFunction, Request, Response } from "express";

// Only code-owned labels can be published. No request/account/config values.
const STAGES = [
  "clerk_session",
  "resolve_identity",
  "owner_override",
  "bootstrap_profile",
  "bootstrap_persist",
  "user_lookup",
  "user_profile",
  "email_lookup",
  "email_migration",
  "user_insert",
  "user_refetch",
  "approval_evaluation",
  "auth_complete",
] as const;

type ApprovalCheckStage = typeof STAGES[number];
const stages = new WeakMap<Response, ApprovalCheckStage>();

/** Mount immediately before Clerk so failures before requireAppAuth are visible. */
export function beginApprovalCheckDiagnostics(req: Request, res: Response, next: NextFunction): void {
  if (req.method === "GET" && req.originalUrl.split("?")[0] === "/api/auth/status") {
    stages.set(res, "clerk_session");
  }
  next();
}

export function setApprovalCheckStage(res: Response, stage: ApprovalCheckStage): void {
  if (stages.has(res) && STAGES.includes(stage)) stages.set(res, stage);
}

/** An empty object keeps all unrelated request logs unchanged. */
export function approvalCheckDiagnostic(res: Response): { approvalCheckStage?: ApprovalCheckStage } {
  const stage = stages.get(res);
  return stage && STAGES.includes(stage) ? { approvalCheckStage: stage } : {};
}
