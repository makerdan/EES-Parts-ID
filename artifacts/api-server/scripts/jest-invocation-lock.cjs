"use strict";

/* global module */
const INVOCATION_ID = /^[a-z0-9]+-[0-9]+-[a-z0-9]+$/;

function getJestInvocationLockKey(invocationId) {
  if (!INVOCATION_ID.test(invocationId)) {
    throw new Error("Jest invocation id does not satisfy its safety contract.");
  }
  return `api-jest-invocation:${invocationId}`;
}

module.exports = { getJestInvocationLockKey };
