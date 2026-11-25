// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLiveClock } from "./use-live-clock";

describe("useLiveClock", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("recalculates timestamp on interval ticks and when the tab resumes visibility or focus", () => {
    vi.useFakeTimers();
    const t1744 = new Date("2026-11-25T17:44:00+07:00");
    vi.setSystemTime(t1744);

    const { result } = renderHook(() => useLiveClock(60_000));
    expect(result.current).toBe(t1744.getTime());

    // Simulate OS/tab sleep jump to 18:15 without waiting for interval
    const t1815 = new Date("2026-11-25T18:15:00+07:00");
    vi.setSystemTime(t1815);
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current).toBe(t1815.getTime());

    // Subsequent focus jump to 20:01
    const t2001 = new Date("2026-11-25T20:01:00+07:00");
    vi.setSystemTime(t2001);
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(result.current).toBe(t2001.getTime());
  });
});
