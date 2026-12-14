import { fetchWithAuth, setAppToken, setAppTokenGetter, setOnUnauthorized } from "../utils/appAuth";

afterEach(() => {
  setAppToken(null);
  setAppTokenGetter(null);
  setOnUnauthorized(null);
  jest.useRealTimers();
});

it("only 401 expires the session; 403 and 503 remain caller errors", async () => {
  const expired = jest.fn();
  setOnUnauthorized(expired);
  setAppToken("token");
  for (const status of [403, 503, 401]) {
    global.fetch = jest.fn().mockResolvedValue({ status, ok: false }) as typeof fetch;
    expect((await fetchWithAuth("/admin/protected", {}, 100)).status).toBe(status);
    expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
  }
});

it("bounds both an unresponsive fetch and a stalled token getter", async () => {
  jest.useFakeTimers();
  const expired = jest.fn();
  setOnUnauthorized(expired);
  const fetchMock = jest.fn((_url: string, _init?: RequestInit) => new Promise<Response>(() => {}));
  global.fetch = fetchMock as typeof fetch;
  const fetchRequest = fetchWithAuth("/admin/protected", {}, 25);
  const fetchAssertion = expect(fetchRequest).rejects.toMatchObject({ name: "TimeoutError" });
  await jest.advanceTimersByTimeAsync(25);
  await fetchAssertion;
  expect((fetchMock.mock.calls[0]?.[1] as RequestInit).signal?.aborted).toBe(true);

  setAppTokenGetter(() => new Promise<string>(() => {}));
  const tokenRequest = fetchWithAuth("/admin/protected", {}, 25);
  const tokenAssertion = expect(tokenRequest).rejects.toMatchObject({ name: "TimeoutError" });
  await jest.advanceTimersByTimeAsync(25);
  await tokenAssertion;
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(expired).not.toHaveBeenCalled();
});