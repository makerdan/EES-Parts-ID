export const NEW_USER_ALERT_TEXT = "Parts ID: a new signup is awaiting approval.";
export const NEW_USER_IFTTT_EVENT = "parts_id_new_signup";
export const IFTTT_REQUEST_TIMEOUT_MS = 5_000;
export const MAX_RETRY_AFTER_MS = 24 * 60 * 60 * 1_000;

export type IftttAttemptResult =
  | { accepted: true }
  | {
      accepted: false;
      category: "timeout" | "transport" | "provider_rejected";
      retryAfterMs?: number;
    };

export function parseRetryAfter(
  value: string | null,
  nowMs = Date.now(),
): number | undefined {
  if (!value) return undefined;

  const seconds = Number(value.trim());
  const delayMs = Number.isFinite(seconds)
    ? seconds * 1_000
    : Date.parse(value) - nowMs;

  if (!Number.isFinite(delayMs) || delayMs < 0) return undefined;
  return Math.min(Math.floor(delayMs), MAX_RETRY_AFTER_MS);
}

export async function sendIftttNewUserAlert(
  key: string,
  options: {
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  } = {},
): Promise<IftttAttemptResult> {
  const controller = new AbortController();
  const timeout = options.timeoutMs ?? IFTTT_REQUEST_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeout);
  timer.unref?.();

  try {
    const fetchImpl = options.fetchImpl ?? fetch;
    const response = await fetchImpl(
      `https://maker.ifttt.com/trigger/${NEW_USER_IFTTT_EVENT}/with/key/${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ value1: NEW_USER_ALERT_TEXT }),
        redirect: "error",
        signal: controller.signal,
      },
    );

    if (response.ok) return { accepted: true };

    const retryAfterMs = parseRetryAfter(response.headers.get("retry-after"));
    return {
      accepted: false,
      category: "provider_rejected",
      ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
    };
  } catch {
    return {
      accepted: false,
      category: controller.signal.aborted ? "timeout" : "transport",
    };
  } finally {
    clearTimeout(timer);
  }
}
