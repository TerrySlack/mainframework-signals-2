// @vitest-environment node

import React from "react";
import { describe, it, expect, beforeEach } from "vitest";
// @ts-expect-error -- react-dom/server resolves to .node.js; types not wired for this test entry
import { renderToString } from "react-dom/server";

import { useSignal, type UseSignalResult } from "../shared/hooks/useSignal";
import { clearSignalStore } from "../shared/utils/signals";

describe("useSignal SSR", () => {
  beforeEach(() => {
    clearSignalStore();
  });

  it("returns null under server renderToString (no window)", () => {
    expect(typeof (globalThis as { window?: unknown }).window).toBe("undefined");

    let result: UseSignalResult<number> | undefined;

    const Comp = () => {
      result = useSignal(42);
      return React.createElement("span", null, "x");
    };

    renderToString(React.createElement(Comp));
    expect(result).toBeNull();
  });
});
