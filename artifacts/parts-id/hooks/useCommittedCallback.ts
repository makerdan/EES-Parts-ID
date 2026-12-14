import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * Stable callback for native APIs that retain handlers and invoke them later.
 * Publish only committed closures; constructing a gesture must not read a ref.
 * Do not invoke the returned function during render.
 */
export function useCommittedCallback<Args extends Array<unknown>, Result>(
  callback: (...args: Args) => Result,
): (...args: Args) => Result {
  const callbackRef = useRef(callback);
  useLayoutEffect(() => { callbackRef.current = callback; }, [callback]);
  return useCallback((...args: Args) => callbackRef.current(...args), []);
}
