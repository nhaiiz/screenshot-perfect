import gsap from "gsap";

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
  originRoute?: string;
  originScrollY?: number;
}

export interface TransitionPayload {
  id: string;
  bagId: string;
  imageUrl: string;
  direction: TransitionDirection;
  originRoute: string;
  originScrollY?: number;
  sourceEl: HTMLElement | null;
  destEl: HTMLElement | null;
  sourceRect: DOMRect;
  overlayElement: HTMLDivElement;
  timestamp: number;
}

class TransitionBridgeManager {
  private state: TransitionState = "IDLE";
  private payload: TransitionPayload | null = null;
  private timeoutId: number | null = null;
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

  public getOverlayCount(): number {
    if (typeof document === "undefined") return 0;
    return document.querySelectorAll("#cbt-shared-element-overlay").length;
  }

  /**
   * Checks if a forward transition is currently active for the given bagId
   */
  public isActive(bagId?: string): boolean {
    if (this.state === "IDLE" || !this.payload) return false;
    if (bagId && this.payload.bagId !== bagId) return false;
    // Check if expired (older than 1500ms)
    if (Date.now() - this.payload.timestamp > 1500) {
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

  /**
   * Starts a forward shared-element transition from discovery origin (V10 standalone or homepage) to Product Detail V6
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

    // Ignore rapid repeated clicks while a transition is already animating or navigating
    if (this.state !== "IDLE") {
      return false;
    }

    // Respect user's motion preference
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) {
      onNavigate();
      return true;
    }

    // Clear any previous dangling DOM overlay
    this.cleanup();

    const rect = sourceEl.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      onNavigate();
      return false;
    }

    this.state = "CAPTURING_SOURCE";
    const transitionId = `cbt-trans-${++this.transitionCounter}-${Date.now()}`;

    // Create transient overlay clone in document.body
    const overlay = document.createElement("div");
    overlay.id = "cbt-shared-element-overlay";
    overlay.setAttribute("data-transition-id", transitionId);
    overlay.style.position = "fixed";
    overlay.style.top = `${rect.top}px`;
    overlay.style.left = `${rect.left}px`;
    overlay.style.width = `${rect.width}px`;
    overlay.style.height = `${rect.height}px`;
    overlay.style.borderRadius = window.innerWidth < 640 ? "56px 56px 20px 20px" : "84px 84px 28px 28px";
    overlay.style.overflow = "hidden";
    overlay.style.zIndex = "99999";
    overlay.style.pointerEvents = "none";
    overlay.style.boxShadow = "0 28px 56px -16px rgba(23,63,53,0.22)";
    overlay.style.willChange = "top, left, width, height, border-radius, transform";

    const img = document.createElement("img");
    img.src = imageUrl;
    img.alt = "";
    img.style.width = "100%";
    img.style.height = "100%";
    img.style.objectFit = "cover";
    img.style.display = "block";

    overlay.appendChild(img);
    document.body.appendChild(overlay);

    // Visual ownership invariant: hide source element immediately without affecting layout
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
      sourceEl,
      destEl: null,
      sourceRect: rect,
      overlayElement: overlay,
      timestamp: Date.now(),
    };

    this.state = "NAVIGATING";

    // Fallback safety timeout: clean up after 1500ms if destination never claims
    this.timeoutId = window.setTimeout(() => {
      this.cleanup();
    }, 1500);

    // Perform route navigation
    onNavigate();

    this.state = "WAITING_FOR_DESTINATION";
    return true;
  }

  /**
   * Called by destination (Product Detail V6) when mounting
   */
  public registerDestination(
    bagId: string,
    destEl: HTMLElement,
    onCompleteCallback?: () => void
  ): boolean {
    if (!this.payload || this.payload.bagId !== bagId || this.state === "IDLE") {
      // Ensure destination is visible if no transition active
      destEl.style.visibility = "visible";
      destEl.style.opacity = "1";
      return false;
    }

    if (this.payload.direction !== "forward") {
      return false;
    }

    // Scroll destination page to top immediately before calculating target geometry
    // This fixes the upward jumping defect when navigating from homepage (scrollY ~ 2600px)
    if (typeof window !== "undefined" && window.scrollY !== 0) {
      window.scrollTo({
        top: 0,
        behavior: "instant" as ScrollBehavior,
      });
    }

    this.payload.destEl = destEl;

    // Visual ownership invariant: hide destination element while overlay animates
    destEl.style.visibility = "hidden";
    destEl.style.opacity = "0";

    this.state = "ANIMATING";

    // Use double requestAnimationFrame to ensure browser layout and scroll have stabilized
    requestAnimationFrame(() => {
      if (typeof window !== "undefined" && window.scrollY !== 0) {
        window.scrollTo({
          top: 0,
          behavior: "instant" as ScrollBehavior,
        });
      }
      requestAnimationFrame(() => {
        if (!this.payload || this.payload.bagId !== bagId) {
          this.cleanup();
          return;
        }

        if (typeof window !== "undefined" && window.scrollY !== 0) {
          window.scrollTo({
            top: 0,
            behavior: "instant" as ScrollBehavior,
          });
        }

        const targetEl =
          (destEl.tagName === "IMG" ? destEl : destEl.querySelector("img")) ||
          destEl;
        const destRect = targetEl.getBoundingClientRect();
        if (!destRect.width || !destRect.height) {
          // If layout is not measurable, clean up and reveal destination
          this.cleanup();
          return;
        }

        const overlay = this.payload.overlayElement;
        const targetRadius = window.innerWidth < 640 ? "56px 56px 20px 20px" : "84px 84px 32px 32px";

        // Kill any previous tween on this overlay
        if (this.activeTween) {
          this.activeTween.kill();
          this.activeTween = null;
        }

        // Animate independent GSAP tween (survives any component re-render)
        this.activeTween = gsap.to(overlay, {
          top: destRect.top,
          left: destRect.left,
          width: destRect.width,
          height: destRect.height,
          borderRadius: targetRadius,
          duration: 0.72,
          ease: "power3.inOut",
          onComplete: () => {
            this.handoff(destEl, onCompleteCallback);
          },
        });
      });
    });

    return true;
  }

  /**
   * Starts a reverse shared-element transition from Product Detail V6 back to originating route (standalone /v10 or homepage /)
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

    const overlay = document.createElement("div");
    overlay.id = "cbt-shared-element-overlay";
    overlay.setAttribute("data-transition-id", transitionId);
    overlay.style.position = "fixed";
    overlay.style.top = `${rect.top}px`;
    overlay.style.left = `${rect.left}px`;
    overlay.style.width = `${rect.width}px`;
    overlay.style.height = `${rect.height}px`;
    overlay.style.borderRadius = window.innerWidth < 640 ? "56px 56px 20px 20px" : "84px 84px 32px 32px";
    overlay.style.overflow = "hidden";
    overlay.style.zIndex = "99999";
    overlay.style.pointerEvents = "none";
    overlay.style.boxShadow = "0 28px 56px -16px rgba(23,63,53,0.22)";
    overlay.style.willChange = "top, left, width, height, border-radius, transform";

    const img = document.createElement("img");
    img.src = imageUrl;
    img.alt = "";
    img.style.width = "100%";
    img.style.height = "100%";
    img.style.objectFit = "cover";
    img.style.display = "block";

    overlay.appendChild(img);
    document.body.appendChild(overlay);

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
      sourceEl: currentHeroEl,
      destEl: null,
      sourceRect: rect,
      overlayElement: overlay,
      timestamp: Date.now(),
    };

    this.state = "NAVIGATING";

    this.timeoutId = window.setTimeout(() => {
      this.cleanup();
    }, 1500);

    onNavigate();

    this.state = "WAITING_FOR_DESTINATION";
    return true;
  }

  /**
   * Called by Dinner Gallery (standalone or embedded) when mounting after reverse navigation
   */
  public registerReverseDestination(
    bagId: string,
    sourceGalleryEl: HTMLElement,
    onCompleteCallback?: () => void
  ): boolean {
    if (!this.payload || this.payload.bagId !== bagId || this.payload.direction !== "reverse") {
      sourceGalleryEl.style.visibility = "visible";
      sourceGalleryEl.style.opacity = "1";
      if (this.payload) {
        this.cleanup();
      }
      return false;
    }

    // Scroll restoration for originating page before rAF layout calculation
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

    this.state = "ANIMATING";

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!this.payload || this.payload.bagId !== bagId) {
          this.cleanup();
          return;
        }

        const targetEl =
          (sourceGalleryEl.tagName === "IMG"
            ? sourceGalleryEl
            : sourceGalleryEl.querySelector("img")) || sourceGalleryEl;
        const destRect = targetEl.getBoundingClientRect();
        if (!destRect.width || !destRect.height) {
          this.cleanup();
          return;
        }

        const overlay = this.payload.overlayElement;
        const targetRadius = window.innerWidth < 640 ? "56px 56px 20px 20px" : "84px 84px 28px 28px";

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
          duration: 0.65,
          ease: "power3.inOut",
          onComplete: () => {
            this.handoff(sourceGalleryEl, onCompleteCallback);
          },
        });
      });
    });

    return true;
  }

  /**
   * Executes handoff from overlay to real destination element
   */
  private handoff(destEl: HTMLElement, onCompleteCallback?: () => void) {
    this.state = "HANDOFF";

    if (this.activeTween) {
      this.activeTween.kill();
      this.activeTween = null;
    }

    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }

    // Reveal destination element
    destEl.style.visibility = "visible";
    destEl.style.opacity = "1";

    // Remove overlay element from DOM
    if (this.payload && this.payload.overlayElement) {
      this.payload.overlayElement.remove();
    }

    // Call optional completion callback
    if (onCompleteCallback) {
      try {
        onCompleteCallback();
      } catch {
        // ignore
      }
    }

    // Reset state to IDLE
    this.state = "CLEANUP";
    this.payload = null;
    this.state = "IDLE";
  }

  /**
   * Reliable, idempotent cleanup of all transient states and overlays
   */
  public cleanup() {
    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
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

    // Sweep any orphaned overlays that might exist in document.body
    if (typeof document !== "undefined") {
      const overlays = document.querySelectorAll("#cbt-shared-element-overlay");
      overlays.forEach((el) => el.remove());
    }

    this.state = "IDLE";
  }
}

export const transitionBridge = new TransitionBridgeManager();
