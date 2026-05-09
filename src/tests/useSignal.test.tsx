import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, act } from "@testing-library/react";

import { useSignal, type UseSignalResult } from "../shared/hooks/useSignal";
import { clearSignalStore, findRoute, destroySignal, signal } from "../shared/utils/signals";
import { useEffect } from "react";

type TestUuid = ReturnType<Crypto["randomUUID"]>;

describe("useSignal hook", () => {
  beforeEach(() => {
    clearSignalStore();
  });

  it("should initialize with initial value", () => {
    let snapshot: number | null | undefined;
    const Test = () => {
      const hook = useSignal(42);
      snapshot = hook?.value;
      return null;
    };

    render(<Test />);
    expect(snapshot).toBe(42);
  });

  it("should initialize with undefined if no initial value", () => {
    let snapshot: number | null | undefined;
    const Test = () => {
      const hook = useSignal<number>(undefined);
      snapshot = hook?.value;
      return null;
    };

    render(<Test />);
    expect(snapshot).toBeUndefined();
  });

  it("should update value with set (sync)", () => {
    const idSpy = vi.spyOn(crypto, "randomUUID").mockReturnValue("sync-uuid" as TestUuid);

    let snapshot: number | null | undefined;
    const Test = () => {
      const hook = useSignal(0);
      snapshot = hook?.value;
      return null;
    };

    render(<Test />);
    act(() => {
      signal("sync-uuid", 0).set(100);
    });
    expect(snapshot).toBe(100);

    idSpy.mockRestore();
  });

  it("should update value with set (promise)", async () => {
    const idSpy = vi.spyOn(crypto, "randomUUID").mockReturnValue("promise-uuid" as TestUuid);

    let snapshot: number | null | undefined;
    const Test = () => {
      const hook = useSignal(0);
      snapshot = hook?.value;
      return null;
    };

    render(<Test />);
    await act(async () => {
      signal("promise-uuid", 0).set(Promise.resolve(200));
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(snapshot).toBe(200);

    idSpy.mockRestore();
  });

  it("should handle async function in set", async () => {
    const idSpy = vi.spyOn(crypto, "randomUUID").mockReturnValue("async-fn-uuid" as TestUuid);

    let snapshot: number | null | undefined;
    const Test = () => {
      const hook = useSignal(0);
      snapshot = hook?.value;
      return null;
    };

    render(<Test />);
    await act(async () => {
      signal("async-fn-uuid", 0).set(async () => 300);
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(snapshot).toBe(300);

    idSpy.mockRestore();
  });

  it("should propagate errors on rejected promises", async () => {
    const idSpy = vi.spyOn(crypto, "randomUUID").mockReturnValue("err-uuid" as TestUuid);

    let snapshot: number | null | undefined;
    let errMsg: string | null | undefined;
    const Test = () => {
      const hook = useSignal<number>(undefined);
      snapshot = hook?.value;
      errMsg = hook?.error?.message ?? null;
      return null;
    };

    render(<Test />);
    await act(async () => {
      signal("err-uuid", undefined).set(Promise.reject(new Error("Test error")));
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(snapshot).toBeUndefined();
    expect(errMsg).toBe("Test error");

    idSpy.mockRestore();
  });

  it("should create unique signals per hook instance", () => {
    let n = 0;
    const uuidSpy = vi.spyOn(crypto, "randomUUID").mockImplementation(() => `uniq-${++n}` as TestUuid);

    let snapshot1: number | null | undefined;
    let snapshot2: number | null | undefined;

    const Test = () => {
      const hook1 = useSignal(1);
      const hook2 = useSignal(2);
      snapshot1 = hook1?.value;
      snapshot2 = hook2?.value;
      return null;
    };

    render(<Test />);
    expect(snapshot1).toBe(1);
    expect(snapshot2).toBe(2);

    uuidSpy.mockRestore();
  });

  it("should update value and notify subscribers", () => {
    const idSpy = vi.spyOn(crypto, "randomUUID").mockReturnValue("notify-uuid" as TestUuid);

    let snapshot: number | undefined | null;

    const Test = () => {
      const hook = useSignal(0);
      snapshot = hook?.value;

      useEffect(() => {
        const s = signal("notify-uuid", 0);
        s.set(10);
        s.set(20);
      }, []);

      return null;
    };

    render(<Test />);
    expect(snapshot).toBe(20);

    idSpy.mockRestore();
  });

  it("should destroy signal properly", () => {
    const uuidSpy = vi.spyOn(crypto, "randomUUID").mockReturnValue("fixed-hook-uuid" as TestUuid);

    let hookHandle: UseSignalResult<number>;

    const Test = () => {
      hookHandle = useSignal(123)!;
      return null;
    };

    render(<Test />);
    expect(findRoute("fixed-hook-uuid")).toBeDefined();
    destroySignal("fixed-hook-uuid");
    expect(findRoute("fixed-hook-uuid")).toBeUndefined();
    expect(hookHandle!.value).toBe(123);

    uuidSpy.mockRestore();
  });
});
