import { useRef, useState } from "react";
import { cleanupOldRoutes, signal, type Signal } from "../utils/signals";

export type SignalHandle<T> = {
  value: T | undefined;
  error: Signal<T>["error"];
  set: (newValue: T | Promise<T> | (() => T | Promise<T>)) => void;
};

export type UseSignalResult<T> = SignalHandle<T> | null;

/**
 * Bridges the route-scoped signal store to React: subscribes to updates on the client only.
 * On SSR (`typeof window === "undefined"`) returns `null` — callers must gate on truthiness before use.
 *
 * Imports `cleanupOldRoutes` because this hook is intended for SPA routing setups where partitioning
 * by route matters; invoking it frequently outside routing contexts can add unnecessary work.
 *
 * Uses only values from the signal store — no DOM or element bindings.
 */
export const useSignal = <T>(
  initialValue: null | undefined | Partial<T> | T | Promise<T> | (() => T | Promise<T>),
): UseSignalResult<T> => {
  const idRef = useRef<string | undefined>(undefined);
  const signalRef = useRef<Signal<T> | undefined>(undefined);
  const [, setTick] = useState(0);
  const setTickRef = useRef(setTick);
  setTickRef.current = setTick;

  if (typeof window === "undefined") {
    return null;
  }

  if (!idRef.current) {
    idRef.current = crypto.randomUUID();
  }
  if (!signalRef.current) {
    signalRef.current = signal<T>(idRef.current, initialValue as T | Promise<T> | (() => T | Promise<T>) | undefined);
    cleanupOldRoutes(`${window.location.pathname}${window.location.search}`);
    signalRef.current.subscribe(() => {
      setTickRef.current((n) => n + 1);
    });
  }

  return {
    value: signalRef.current.get(),
    set: signalRef.current.set,
    error: signalRef.current.error,
  };
};
