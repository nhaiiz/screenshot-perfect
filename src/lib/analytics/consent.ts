/**
 * ============================================================================
 * CỨU BỮA TỐI — ANALYTICS CONSENT MANAGEMENT
 * Privacy-first consent gating: Zero tracking before explicit consent.
 * Supports consent granting, refusal, and immediate withdrawal.
 * ============================================================================
 */

import type { ConsentStatus } from "./types";

export const CONSENT_STORAGE_KEY = "cbt_analytics_consent";

type ConsentChangeListener = (status: ConsentStatus) => void;
const consentListeners = new Set<ConsentChangeListener>();

/**
 * Retrieves the current persisted consent status from localStorage.
 * Returns null if the user has not yet interacted with the consent banner.
 */
export function getConsentStatus(): ConsentStatus {
  if (typeof window === "undefined") return null;

  try {
    const val = localStorage.getItem(CONSENT_STORAGE_KEY);
    if (val === "granted" || val === "denied") {
      return val;
    }
  } catch {
    // Storage access blocked or restricted
  }

  return null;
}

/**
 * Checks if explicit analytics consent is currently granted.
 */
export function hasConsent(): boolean {
  return getConsentStatus() === "granted";
}

/**
 * Updates consent status and notifies active subscribers.
 */
export function setConsentStatus(status: ConsentStatus): void {
  if (typeof window === "undefined") return;

  try {
    if (status === null) {
      localStorage.removeItem(CONSENT_STORAGE_KEY);
    } else {
      localStorage.setItem(CONSENT_STORAGE_KEY, status);
    }
  } catch {
    // Storage write failure
  }

  // Notify listeners
  consentListeners.forEach((listener) => {
    try {
      listener(status);
    } catch {
      // Prevent listener errors from blocking flow
    }
  });
}

/**
 * Subscribes to consent status changes.
 */
export function onConsentChange(listener: ConsentChangeListener): () => void {
  consentListeners.add(listener);
  return () => {
    consentListeners.delete(listener);
  };
}

/**
 * Grants analytics consent explicitly.
 */
export function grantConsent(): void {
  setConsentStatus("granted");
}

/**
 * Refuses analytics consent.
 */
export function denyConsent(): void {
  setConsentStatus("denied");
}

/**
 * Withdraws/revokes existing consent.
 */
export function withdrawConsent(): void {
  setConsentStatus("denied");
}
