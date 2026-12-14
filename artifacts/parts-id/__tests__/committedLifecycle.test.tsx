/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import React, { Suspense } from "react";

import { useCommittedCallback } from "../hooks/useCommittedCallback";
import { useNow } from "../hooks/useNow";
import {
  clearPdfPickLogs,
  getPdfPickLogs,
  getPdfPickLogVersion,
  logPdfPick,
  subscribePdfPickLogs,
} from "../utils/pdfPickLogger";

describe("committed native callbacks", () => {
  it("does not run during rendering and retains identity while using the latest committed values", () => {
    const calls = jest.fn();
    const { result, rerender, unmount } = renderHook(({ value }) =>
      useCommittedCallback((argument: number) => {
        calls(value, argument);
        return value + argument;
      }), { initialProps: { value: 10 } });
    const retained = result.current;
    expect(calls).not.toHaveBeenCalled();
    expect(retained(2)).toBe(12);
    rerender({ value: 20 });
    expect(result.current).toBe(retained);
    expect(calls).toHaveBeenCalledTimes(1);
    expect(retained(3)).toBe(23);
    expect(calls).toHaveBeenLastCalledWith(20, 3);
    unmount();
  });

  it("does not publish callback values from a suspended, uncommitted render", () => {
    const suspended = new Promise<void>(() => {});
    const { result, rerender, unmount } = renderHook(({ value, suspend }) => {
      const callback = useCommittedCallback(() => value);
      if (suspend) throw suspended;
      return callback;
    }, {
      initialProps: { value: "committed", suspend: false },
      wrapper: ({ children }) => <Suspense fallback={null}>{children}</Suspense>,
    });
    const retained = result.current;
    rerender({ value: "not committed", suspend: true });
    expect(retained()).toBe("committed");
    unmount();
  });
});

describe("visible cache-age clock", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(1_000);
  });
  afterEach(() => jest.useRealTimers());

  it("updates from its owned interval and releases both replaced and unmounted timers", () => {
    const { result, rerender, unmount } = renderHook(({ interval }) => useNow(interval), {
      initialProps: { interval: 1_000 },
      wrapper: ({ children }) => <React.StrictMode>{children}</React.StrictMode>,
    });
    expect(result.current).toBe(1_000);
    expect(jest.getTimerCount()).toBe(1);
    act(() => jest.advanceTimersByTime(1_000));
    expect(result.current).toBe(2_000);
    rerender({ interval: 2_000 });
    expect(jest.getTimerCount()).toBe(1);
    act(() => jest.advanceTimersByTime(2_000));
    expect(result.current).toBe(4_000);
    unmount();
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe("PDF log external-store snapshots", () => {
  it("has a stable snapshot between events, advances on clear and append, and unsubscribes", () => {
    const consoleSpy = jest.spyOn(console, "log").mockImplementation(() => {});
    clearPdfPickLogs();
    const listener = jest.fn();
    const unsubscribe = subscribePdfPickLogs(listener);
    try {
      const initial = getPdfPickLogVersion();
      expect(getPdfPickLogVersion()).toBe(initial);
      logPdfPick("fixture entry");
      expect(getPdfPickLogVersion()).toBeGreaterThan(initial);
      expect(getPdfPickLogs()).toHaveLength(1);
      const appended = getPdfPickLogVersion();
      clearPdfPickLogs();
      expect(getPdfPickLogVersion()).toBeGreaterThan(appended);
      expect(getPdfPickLogs()).toHaveLength(0);
      expect(listener).toHaveBeenCalledTimes(2);
      unsubscribe();
      logPdfPick("after unsubscribe");
      expect(listener).toHaveBeenCalledTimes(2);
    } finally {
      unsubscribe();
      clearPdfPickLogs();
      consoleSpy.mockRestore();
    }
  });
});
