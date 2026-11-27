import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { transitionBridge } from "./transition-bridge";
import { catalog } from "./catalog";

describe("transitionBridge State Machine and Lifecycle", () => {
  let sourceEl: HTMLDivElement;
  let destEl: HTMLDivElement;

  beforeEach(() => {
    document.body.innerHTML = "";
    sourceEl = document.createElement("div");
    sourceEl.getBoundingClientRect = () => ({
      top: 100,
      left: 100,
      width: 400,
      height: 500,
      bottom: 600,
      right: 500,
      x: 100,
      y: 100,
      toJSON: () => {},
    });
    document.body.appendChild(sourceEl);

    destEl = document.createElement("div");
    destEl.getBoundingClientRect = () => ({
      top: 150,
      left: 500,
      width: 420,
      height: 520,
      bottom: 670,
      right: 920,
      x: 500,
      y: 150,
      toJSON: () => {},
    });
    document.body.appendChild(destEl);

    transitionBridge.cleanup();
  });

  afterEach(() => {
    transitionBridge.cleanup();
  });

  it("starts in IDLE state with 0 overlays", () => {
    expect(transitionBridge.getState()).toBe("IDLE");
    expect(transitionBridge.getOverlayCount()).toBe(0);
    expect(transitionBridge.isActive()).toBe(false);
  });

  it("creates exactly 1 overlay and hides source element upon start", () => {
    const navigateSpy = vi.fn();
    const started = transitionBridge.start(
      "bag-123",
      "/test.jpg",
      sourceEl,
      navigateSpy
    );

    expect(started).toBe(true);
    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(transitionBridge.getOverlayCount()).toBe(1);
    expect(sourceEl.style.visibility).toBe("hidden");
    expect(transitionBridge.isActive("bag-123")).toBe(true);
    expect(transitionBridge.isActive("wrong-id")).toBe(false);
    expect(transitionBridge.getActiveBagId()).toBe("bag-123");
  });

  it("ignores rapid repeated clicks while a transition is active", () => {
    const nav1 = vi.fn();
    const nav2 = vi.fn();

    transitionBridge.start("bag-1", "/img1.jpg", sourceEl, nav1);
    const secondStart = transitionBridge.start("bag-2", "/img2.jpg", sourceEl, nav2);

    expect(secondStart).toBe(false);
    expect(nav2).not.toHaveBeenCalled();
    expect(transitionBridge.getOverlayCount()).toBe(1);
  });

  it("cleanup is idempotent and restores visibility with 0 overlays", () => {
    transitionBridge.start("bag-1", "/img1.jpg", sourceEl, () => {});
    expect(transitionBridge.getOverlayCount()).toBe(1);

    transitionBridge.cleanup();
    expect(transitionBridge.getState()).toBe("IDLE");
    expect(transitionBridge.getOverlayCount()).toBe(0);
    expect(sourceEl.style.visibility).toBe("");

    // Calling cleanup again should not throw
    transitionBridge.cleanup();
    expect(transitionBridge.getState()).toBe("IDLE");
    expect(transitionBridge.getOverlayCount()).toBe(0);
  });

  it("handles destination registration and maintains visual ownership invariant", () => {
    const onComplete = vi.fn();
    transitionBridge.start("bag-test", "/img.jpg", sourceEl, () => {});

    expect(transitionBridge.getOverlayCount()).toBe(1);
    const registered = transitionBridge.registerDestination("bag-test", destEl, onComplete);

    expect(registered).toBe(true);
    expect(destEl.style.visibility).toBe("hidden");
    expect(transitionBridge.getState()).toBe("ANIMATING");
  });

  it("supports reverse transition from destination to source for every catalog product", () => {
    for (const product of catalog) {
      transitionBridge.cleanup();
      const navSpy = vi.fn();

      const started = transitionBridge.startReverse(product.id, product.image, destEl, navSpy);
      expect(started).toBe(true);
      expect(navSpy).toHaveBeenCalledTimes(1);
      expect(destEl.style.visibility).toBe("hidden");
      expect(transitionBridge.getOverlayCount()).toBe(1);
      expect(transitionBridge.isReverseActive(product.id)).toBe(true);
      expect(transitionBridge.getActiveBagId()).toBe(product.id);

      // Registering matching reverse destination
      const registered = transitionBridge.registerReverseDestination(product.id, sourceEl);
      expect(registered).toBe(true);
      expect(sourceEl.style.visibility).toBe("hidden");
      expect(transitionBridge.getState()).toBe("ANIMATING");

      transitionBridge.cleanup();
      expect(transitionBridge.getOverlayCount()).toBe(0);
      expect(destEl.style.visibility).toBe("");
      expect(sourceEl.style.visibility).toBe("");
    }
  });

  it("rejects mismatched product reverse destination and cleans up overlay immediately", () => {
    const started = transitionBridge.startReverse("bag-02", "/img2.jpg", destEl, () => {});
    expect(started).toBe(true);
    expect(transitionBridge.getOverlayCount()).toBe(1);

    // Mismatched registration (e.g. V10 erroneously registered bag-01)
    const registered = transitionBridge.registerReverseDestination("bag-01", sourceEl);
    expect(registered).toBe(false);
    // Overlay must be cleaned up to prevent zombie ghost overlay
    expect(transitionBridge.getOverlayCount()).toBe(0);
    expect(transitionBridge.getState()).toBe("IDLE");
  });

  it("safely tracks multiple discovery origins ('/' and '/v10') and scroll positions", () => {
    // 1. Forward transition from homepage "/"
    transitionBridge.start("bag-hp", "/hp.jpg", sourceEl, () => {}, {
      originRoute: "/",
      originScrollY: 1250,
    });
    expect(transitionBridge.getOriginRoute()).toBe("/");
    expect(transitionBridge.getOriginScrollY()).toBe(1250);

    // 2. Reverse transition inherits or respects origin
    transitionBridge.cleanup();
    transitionBridge.startReverse("bag-hp", "/hp.jpg", destEl, () => {}, {
      originRoute: "/",
      originScrollY: 1250,
    });
    expect(transitionBridge.getOriginRoute()).toBe("/");
    expect(transitionBridge.getOriginScrollY()).toBe(1250);

    // 3. Forward transition from standalone "/v10"
    transitionBridge.cleanup();
    transitionBridge.start("bag-v10", "/v10.jpg", sourceEl, () => {}, {
      originRoute: "/v10",
      originScrollY: 0,
    });
    expect(transitionBridge.getOriginRoute()).toBe("/v10");
    expect(transitionBridge.getOriginScrollY()).toBe(0);
  });
});
