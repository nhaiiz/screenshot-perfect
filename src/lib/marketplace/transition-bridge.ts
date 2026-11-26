import gsap from "gsap";
import type { CheckoutBag } from "./checkout";

export type TransitionState =
  | "IDLE"
  | "CAPTURING_SOURCE"
  | "NAVIGATING"
  | "WAITING_FOR_DESTINATION"
  | "ANIMATING"
  | "HANDOFF"
  | "CLEANUP";

export type TransitionDirection = "forward" | "reverse";

export interface TransitionOptions {
  originRoute?: string | undefined;
  originScrollY?: number | undefined;
  seedBag?: CheckoutBag | undefined;
  sourceBorderRadius?: string | undefined;
}

export interface TransitionPayload {
  id: string;
  bagId: string;
  imageUrl: string;
  direction: TransitionDirection;
  originRoute: string;
  originScrollY?: number | undefined;
  seedBag?: CheckoutBag | undefined;
  sourceBorderRadius: string;
  sourceEl: HTMLElement | null;
  destEl: HTMLElement | null;
  sourceRect: DOMRect;
  overlayElement: HTMLDivElement;
  timestamp: number;
}

const WAIT_SAFETY_TIMEOUT_MS = 1500;
const FORWARD_DURATION_S = 0.54;
const REVERSE_DURATION_S = 0.46;
const ANIMATING_SAFETY_TIMEOUT_MS = 1600;
// Fast-launch deceleration curve moves immediately on frame 1 while decelerating smoothly into the slot
const TWEEN_EASE = "power3.out";

function resolveVisualBorderRadius(el: HTMLElement, explicit?: string): string {
  if (explicit && explicit !== "0px") return explicit;
  if (typeof window !== "undefined") {
    const own = window.getComputedStyle(el).borderRadius;
    if (own && own !== "0px") return own;
    const parent = el.parentElement;
    if (parent) {
      const parentStyle = window.getComputedStyle(parent);
      if (parentStyle.borderRadius && parentStyle.borderRadius !== "0px") {
        return parentStyle.borderRadius;
      }
    }
    return window.innerWidth < 640 ? "56px 56px 20px 20px" : "84px 84px 28px 28px";
  }
  return "84px 84px 28px 28px";
}

class TransitionBridgeManager {
  private state: TransitionState = "IDLE";
  private payload: TransitionPayload | null = null;
  private timeoutId: number | null = null;
  private rafId: number | null = null;
  private activeTween: gsap.core.Tween | null = null;
  private transitionCounter = 0;
  private lastOriginRoute: string = "/";
  private lastOriginScrollY: number = 0;

  public getState(): TransitionState {
    return this.state;
  }

  public getActiveBagId(): string | null {
    return this.payload?.bagId ?? null;
  }

  public getOriginRoute(): string {
    return this.payload?.originRoute ?? this.lastOriginRoute ?? "/";
  }

  public getOriginScrollY(): number {
    return this.payload?.originScrollY ?? this.lastOriginScrollY ?? 0;
  }

  public getSeedBag(bagId?: string): CheckoutBag | undefined {
    if (!this.payload) return undefined;
    if (bagId && this.payload.bagId.toLowerCase() !== bagId.toLowerCase()) return undefined;
    return this.payload.seedBag;
  }

  public getActiveImageUrl(bagId?: string): string | undefined {
    if (!this.payload) return undefined;
    if (bagId && this.payload.bagId.toLowerCase() !== bagId.toLowerCase()) return undefined;
    return this.payload.imageUrl;
  }

  public getOverlayCount(): number {
    if (typeof document === "undefined") return 0;
    return document.querySelectorAll("#cbt-shared-element-overlay").length;
  }

  /**
   * Checks if a forward transition is currently active for the given bagId
   */
  public isActive(bagId?: string): boolean {
    if (this.state === "IDLE" || !this.payload) return false;
    if (bagId && this.payload.bagId.toLowerCase() !== bagId.toLowerCase()) return false;
    if (this.state !== "ANIMATING" && Date.now() - this.payload.timestamp > WAIT_SAFETY_TIMEOUT_MS) {
      this.cleanup();
      return false;
    }
    return true;
  }

  /**
   * Checks if a reverse transition is currently active for the given bagId
   */
  public isReverseActive(bagId?: string): boolean {
    if (!this.isActive(bagId)) return false;
    return this.payload?.direction === "reverse";
  }

  private setState(next: TransitionState) {
    this.state = next;
    if (this.payload?.overlayElement) {
      this.payload.overlayElement.setAttribute("data-transition-state", next);
    }
  }

  private scheduleSafetyTimeout(delayMs: number) {
    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
    if (typeof window !== "undefined") {
      this.timeoutId = window.setTimeout(() => {
        this.cleanup();
      }, delayMs);
    }
  }

  private createOverlay(
    transitionId: string,
    imageUrl: string,
    rect: DOMRect,
    borderRadius: string
  ): HTMLDivElement {
    const overlay = document.createElement("div");
    overlay.id = "cbt-shared-element-overlay";
    overlay.setAttribute("data-transition-id", transitionId);
    overlay.setAttribute("data-transition-state", "CAPTURING_SOURCE");
    overlay.style.position = "fixed";
    overlay.style.top = `${rect.top}px`;
    overlay.style.left = `${rect.left}px`;
    overlay.style.width = `${rect.width}px`;
    overlay.style.height = `${rect.height}px`;
    overlay.style.borderRadius = borderRadius;
    overlay.style.overflow = "hidden";
    overlay.style.zIndex = "99999";
    overlay.style.pointerEvents = "none";
    overlay.style.boxShadow = "0 28px 56px -16px rgba(23,63,53,0.22)";
    overlay.style.willChange = "top, left, width, height, border-radius";

    const img = document.createElement("img");
    img.src = imageUrl;
    img.alt = "";
    img.decoding = "sync";
    img.loading = "eager";
    img.style.width = "100%";
    img.style.height = "100%";
    img.style.objectFit = "cover";
    img.style.display = "block";

    overlay.appendChild(img);
    document.body.appendChild(overlay);
    return overlay;
  }

  /**
   * Starts a forward shared-element transition immediately from source element to Product Detail.
   */
  public start(
    bagId: string,
    imageUrl: string,
    sourceEl: HTMLElement,
    onNavigate: () => void,
    options?: TransitionOptions
  ): boolean {
    if (typeof window === "undefined" || typeof document === "undefined") {
      onNavigate();
      return false;
    }

    if (this.state !== "IDLE") {
      return false;
    }

    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) {
      onNavigate();
      return true;
    }

    this.cleanup();

    const rect = sourceEl.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      onNavigate();
      return false;
    }

    this.state = "CAPTURING_SOURCE";
    const transitionId = `cbt-trans-${++this.transitionCounter}-${Date.now()}`;
    const sourceBorderRadius = resolveVisualBorderRadius(sourceEl, options?.sourceBorderRadius);
    const overlay = this.createOverlay(transitionId, imageUrl, rect, sourceBorderRadius);

    // Visual ownership invariant: hide source element immediately without shifting layout
    sourceEl.style.visibility = "hidden";

    const originRoute =
      options?.originRoute ||
      (typeof window !== "undefined" ? window.location.pathname : "/");
    const originScrollY =
      options?.originScrollY ??
      (typeof window !== "undefined" ? window.scrollY : 0);

    this.lastOriginRoute = originRoute;
    this.lastOriginScrollY = originScrollY;

    this.payload = {
      id: transitionId,
      bagId,
      imageUrl,
      direction: "forward",
      originRoute,
      originScrollY,
      seedBag: options?.seedBag,
      sourceBorderRadius,
      sourceEl,
      destEl: null,
      sourceRect: rect,
      overlayElement: overlay,
      timestamp: Date.now(),
    };

    this.setState("NAVIGATING");
    this.scheduleSafetyTimeout(WAIT_SAFETY_TIMEOUT_MS);

    onNavigate();

    if (this.payload) {
      this.setState("WAITING_FOR_DESTINATION");
    }
    return true;
  }

  /**
   * Called by ProductDetail on mount / layout effect (using preview geometry immediately without waiting for network API).
   */
  /**
   * Synchronously measures destination geometry inside pre-paint layout effects and starts
   * the tween without wasting an extra idle rAF frame (falling back to rAF only if 0x0).
   */
  private launchTweenToTarget(
    bagId: string,
    destEl: HTMLElement,
    durationS: number,
    onBeforeMeasure?: () => void,
    onCompleteCallback?: () => void
  ) {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    const startTween = () => {
      if (!this.payload || this.payload.bagId.toLowerCase() !== bagId.toLowerCase()) {
        this.cleanup();
        return false;
      }

      if (onBeforeMeasure) {
        onBeforeMeasure();
      }

      const targetEl =
        (destEl.tagName === "IMG" ? destEl : destEl.querySelector("img")) || destEl;
      const destRect = targetEl.getBoundingClientRect();
      if (!destRect.width || !destRect.height) {
        return false;
      }

      const overlay = this.payload.overlayElement;
      const targetRadius = resolveVisualBorderRadius(targetEl as HTMLElement);

      if (this.activeTween) {
        this.activeTween.kill();
        this.activeTween = null;
      }

      this.activeTween = gsap.to(overlay, {
        top: destRect.top,
        left: destRect.left,
        width: destRect.width,
        height: destRect.height,
        borderRadius: targetRadius,
        duration: durationS,
        ease: TWEEN_EASE,
        onComplete: () => {
          this.handoff(destEl, onCompleteCallback);
        },
      });
      return true;
    };

    if (startTween()) {
      return;
    }

    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      if (!startTween()) {
        this.cleanup();
      }
    });
  }

  public registerDestination(
    bagId: string,
    destEl: HTMLElement,
    onCompleteCallback?: () => void
  ): boolean {
    if (!this.payload || this.payload.bagId.toLowerCase() !== bagId.toLowerCase() || this.state === "IDLE") {
      destEl.style.visibility = "visible";
      destEl.style.opacity = "1";
      return false;
    }

    if (this.payload.direction !== "forward") {
      return false;
    }

    // Avoid duplicate registration if already animating to this destination element
    if (this.state === "ANIMATING" && this.payload.destEl === destEl) {
      return true;
    }

    const ensureTopScroll = () => {
      if (typeof window !== "undefined" && window.scrollY !== 0) {
        window.scrollTo({
          top: 0,
          behavior: "instant" as ScrollBehavior,
        });
      }
    };

    ensureTopScroll();

    this.payload.destEl = destEl;
    destEl.style.visibility = "hidden";
    destEl.style.opacity = "0";

    this.setState("ANIMATING");
    this.scheduleSafetyTimeout(ANIMATING_SAFETY_TIMEOUT_MS);

    this.launchTweenToTarget(
      bagId,
      destEl,
      FORWARD_DURATION_S,
      ensureTopScroll,
      onCompleteCallback
    );

    return true;
  }

  /**
   * Starts a reverse shared-element transition from ProductDetail back to originating route.
   */
  public startReverse(
    bagId: string,
    imageUrl: string,
    currentHeroEl: HTMLElement,
    onNavigate: () => void,
    options?: TransitionOptions
  ): boolean {
    if (typeof window === "undefined" || typeof document === "undefined") {
      onNavigate();
      return false;
    }

    if (this.state !== "IDLE") {
      return false;
    }

    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) {
      onNavigate();
      return true;
    }

    this.cleanup();

    const rect = currentHeroEl.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      onNavigate();
      return false;
    }

    this.state = "CAPTURING_SOURCE";
    const transitionId = `cbt-trans-rev-${++this.transitionCounter}-${Date.now()}`;
    const targetHeroImg =
      (currentHeroEl.tagName === "IMG" ? currentHeroEl : currentHeroEl.querySelector("img")) ||
      currentHeroEl;
    const sourceBorderRadius = resolveVisualBorderRadius(
      targetHeroImg as HTMLElement,
      options?.sourceBorderRadius
    );
    const overlay = this.createOverlay(transitionId, imageUrl, rect, sourceBorderRadius);

    currentHeroEl.style.visibility = "hidden";

    const originRoute = options?.originRoute || this.lastOriginRoute || "/";
    const originScrollY = options?.originScrollY ?? this.lastOriginScrollY ?? 0;

    this.payload = {
      id: transitionId,
      bagId,
      imageUrl,
      direction: "reverse",
      originRoute,
      originScrollY,
      seedBag: options?.seedBag,
      sourceBorderRadius,
      sourceEl: currentHeroEl,
      destEl: null,
      sourceRect: rect,
      overlayElement: overlay,
      timestamp: Date.now(),
    };

    this.setState("NAVIGATING");
    this.scheduleSafetyTimeout(WAIT_SAFETY_TIMEOUT_MS);

    onNavigate();

    if (this.payload) {
      this.setState("WAITING_FOR_DESTINATION");
    }
    return true;
  }

  /**
   * Called by Explore / DinnerGallery when mounting after reverse navigation.
   */
  public registerReverseDestination(
    bagId: string,
    sourceGalleryEl: HTMLElement,
    onCompleteCallback?: () => void
  ): boolean {
    if (
      !this.payload ||
      this.payload.bagId.toLowerCase() !== bagId.toLowerCase() ||
      this.payload.direction !== "reverse"
    ) {
      sourceGalleryEl.style.visibility = "visible";
      sourceGalleryEl.style.opacity = "1";
      if (this.payload) {
        this.cleanup();
      }
      return false;
    }

    if (this.state === "ANIMATING" && this.payload.destEl === sourceGalleryEl) {
      return true;
    }

    if (typeof window !== "undefined") {
      if (typeof this.payload.originScrollY === "number" && this.payload.originScrollY > 0) {
        window.scrollTo({
          top: this.payload.originScrollY,
          behavior: "instant" as ScrollBehavior,
        });
      } else {
        const rect = sourceGalleryEl.getBoundingClientRect();
        if (rect.top < 80 || rect.bottom > window.innerHeight) {
          sourceGalleryEl.scrollIntoView({
            behavior: "instant" as ScrollBehavior,
            block: "center",
          });
        }
      }
    }

    this.payload.destEl = sourceGalleryEl;
    sourceGalleryEl.style.visibility = "hidden";
    sourceGalleryEl.style.opacity = "0";

    this.setState("ANIMATING");
    this.scheduleSafetyTimeout(ANIMATING_SAFETY_TIMEOUT_MS);

    this.launchTweenToTarget(
      bagId,
      sourceGalleryEl,
      REVERSE_DURATION_S,
      undefined,
      onCompleteCallback
    );

    return true;
  }

  private handoff(destEl: HTMLElement, onCompleteCallback?: () => void) {
    this.setState("HANDOFF");

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    if (this.activeTween) {
      this.activeTween.kill();
      this.activeTween = null;
    }

    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }

    destEl.style.visibility = "visible";
    destEl.style.opacity = "1";

    if (this.payload && this.payload.overlayElement) {
      this.payload.overlayElement.remove();
    }

    if (onCompleteCallback) {
      try {
        onCompleteCallback();
      } catch {
        // ignore callback errors during handoff cleanup
      }
    }

    this.state = "CLEANUP";
    this.payload = null;
    this.state = "IDLE";
  }

  /**
   * Reliable, idempotent cleanup of all transient states, pending rAFs, and overlays.
   */
  public cleanup() {
    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    if (this.activeTween) {
      this.activeTween.kill();
      this.activeTween = null;
    }

    if (this.payload) {
      if (this.payload.sourceEl) {
        this.payload.sourceEl.style.visibility = "";
      }
      if (this.payload.destEl) {
        this.payload.destEl.style.visibility = "";
        this.payload.destEl.style.opacity = "";
      }
      if (this.payload.overlayElement && this.payload.overlayElement.parentNode) {
        this.payload.overlayElement.remove();
      }
      this.payload = null;
    }

    if (typeof document !== "undefined") {
      const overlays = document.querySelectorAll("#cbt-shared-element-overlay");
      overlays.forEach((el) => el.remove());
    }

    this.state = "IDLE";
  }
}

export const transitionBridge = new TransitionBridgeManager();
