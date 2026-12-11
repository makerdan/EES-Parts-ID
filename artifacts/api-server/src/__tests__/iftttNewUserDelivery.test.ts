import {
  IFTTT_REQUEST_TIMEOUT_MS,
  MAX_RETRY_AFTER_MS,
  NEW_USER_ALERT_TEXT,
  NEW_USER_IFTTT_EVENT,
  parseRetryAfter,
  sendIftttNewUserAlert,
} from "../services/iftttNewUserDelivery";

describe("IFTTT new-user delivery", () => {
  it("sends only the generic notification text and treats 2xx as trigger acceptance", async () => {
    let capturedUrl = "";
    let capturedInit: RequestInit | undefined;
    const fetchImpl: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedInit = init;
      return new Response("accepted", { status: 202 });
    };

    await expect(
      sendIftttNewUserAlert("unit-test-key", { fetchImpl }),
    ).resolves.toEqual({ accepted: true });

    expect(capturedUrl).toContain(`/trigger/${NEW_USER_IFTTT_EVENT}/with/key/`);
    expect(JSON.parse(String(capturedInit?.body))).toEqual({
      value1: NEW_USER_ALERT_TEXT,
    });
    expect(capturedInit?.method).toBe("POST");
    expect(capturedInit?.signal).toBeInstanceOf(AbortSignal);
  });

  it("parses and caps provider Retry-After values", () => {
    const now = Date.UTC(2026, 0, 1);
    expect(parseRetryAfter("30", now)).toBe(30_000);
    expect(parseRetryAfter(new Date(now + 90_000).toUTCString(), now)).toBe(90_000);
    expect(parseRetryAfter("999999", now)).toBe(MAX_RETRY_AFTER_MS);
    expect(parseRetryAfter("invalid", now)).toBeUndefined();
    expect(parseRetryAfter("-2", now)).toBeUndefined();
  });

  it("classifies provider rejection without exposing response content", async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response("sensitive provider response", {
        status: 429,
        headers: { "retry-after": "45" },
      });

    await expect(
      sendIftttNewUserAlert("unit-test-key", { fetchImpl }),
    ).resolves.toEqual({
      accepted: false,
      category: "provider_rejected",
      retryAfterMs: 45_000,
    });
  });

  it("aborts a request at the configured deadline", async () => {
    // Modern Node fake timers retain the timer object's unref() API, while
    // async advancement also flushes the fetch rejection and service finally.
    jest.useFakeTimers();
    let signal: AbortSignal | null | undefined;
    let rejectFetch: ((reason: Error) => void) | undefined;
    let onAbort: (() => void) | undefined;
    let delivery: ReturnType<typeof sendIftttNewUserAlert> | undefined;
    let settled = false;
    const fetchImpl: typeof fetch = (_input, init) => {
      signal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        rejectFetch = reject;
        onAbort = () => reject(new Error("aborted"));
        signal?.addEventListener("abort", onAbort, { once: true });
      });
    };

    try {
      delivery = sendIftttNewUserAlert("unit-test-key", {
        fetchImpl,
        timeoutMs: IFTTT_REQUEST_TIMEOUT_MS,
      }).then((result) => {
        settled = true;
        return result;
      });
      expect(signal).toBeInstanceOf(AbortSignal);
      expect(signal?.aborted).toBe(false);
      expect(jest.getTimerCount()).toBe(1);

      await jest.advanceTimersByTimeAsync(IFTTT_REQUEST_TIMEOUT_MS - 1);
      expect(signal?.aborted).toBe(false);
      expect(settled).toBe(false);

      await jest.advanceTimersByTimeAsync(1);
      expect(signal?.aborted).toBe(true);
      await expect(delivery).resolves.toEqual({ accepted: false, category: "timeout" });
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      // An assertion can fail before the deadline. Settle the started request
      // explicitly rather than leaving a promise waiting on a discarded clock.
      if (onAbort) signal?.removeEventListener("abort", onAbort);
      rejectFetch?.(new Error("test cleanup"));
      try {
        await delivery;
      } finally {
        jest.clearAllTimers();
        jest.useRealTimers();
      }
    }
  });
});
