/**
 * ============================================================================
 * VỪA NGON VỪA HỜI — BAG IMAGE RESOLUTION & FALLBACK (Track B01-FE)
 *
 * Requirements:
 * - Accept only the documented same-origin catalog image path:
 *   /api/v2/catalog/bags/{bagId}/image?v={versionHex64}
 * - Never accept arbitrary external image URLs from catalog responses.
 * - Resolve product images consistently across:
 *   Landing Page, Explore cards, Product Detail, Dinner Edition, Dinner Roulette,
 *   Timetable cards, and shared-element transitions.
 * - Preserve category fallbacks for:
 *   legacy products, media disabled, missing image_url, invalid/stale URLs,
 *   or image loading failures.
 * - Avoid layout shifts, flashing, or broken image icons.
 * ============================================================================
 */

import bakery from "@/assets/bakery.jpg";
import cafe from "@/assets/cafe.jpg";
import dinner from "@/assets/dinner.jpg";
import vegetarian from "@/assets/vegetarian.jpg";
import type { Category } from "./catalog";

const CATALOG_IMAGE_PATH_PATTERN =
  /^\/api\/v2\/catalog\/bags\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/image\?v=([0-9a-f]{64})$/i;

const failedImageUrls = new Set<string>();

/**
 * Validates that an image URL strictly conforms to the documented same-origin
 * catalog image endpoint. Rejects any external URLs, javascript/data schemes,
 * or malformed paths.
 */
export function isValidCatalogImageUrl(url: unknown, bagId?: string): boolean {
  if (typeof url !== "string" || !url) return false;

  // Never accept external URLs (http, https, //, etc.) or dangerous protocols
  if (
    url.startsWith("http://") ||
    url.startsWith("https://") ||
    url.startsWith("//") ||
    url.startsWith("data:") ||
    url.startsWith("javascript:")
  ) {
    return false;
  }

  const match = CATALOG_IMAGE_PATH_PATTERN.exec(url);
  if (!match || !match[1] || !match[2]) return false;

  if (bagId) {
    const urlBagId = match[1].toLowerCase();
    const expectedBagId = bagId.trim().toLowerCase();
    if (urlBagId !== expectedBagId) return false;
  }

  return true;
}

/**
 * Returns the standard fallback photography asset for a given category.
 */
export function getCategoryFallbackImage(category: Category): string {
  switch (category) {
    case "bakery":
      return bakery;
    case "vegetarian":
      return vegetarian;
    case "cafe":
      return cafe;
    case "dinner":
    default:
      return dinner;
  }
}

/**
 * Marks an image URL as failed (e.g. returned HTTP 404/500 in browser).
 */
export function markImageUrlFailed(url: string | null | undefined): void {
  if (typeof url === "string" && url) {
    failedImageUrls.add(url);
  }
}

/**
 * Checks if an image URL previously failed to load.
 */
export function isImageUrlFailed(url: string | null | undefined): boolean {
  return typeof url === "string" && failedImageUrls.has(url);
}

/**
 * Clears the failed images registry (used for tests and cache invalidation).
 */
export function clearFailedImagesCache(): void {
  failedImageUrls.clear();
}

/**
 * Authoritatively resolves an image for a bag, returning either the valid
 * same-origin custom image URL or the appropriate category fallback asset.
 */
export function resolveBagImageUrl(
  imageUrl: string | null | undefined,
  category: Category,
  bagId?: string,
): string {
  if (!imageUrl) {
    return getCategoryFallbackImage(category);
  }

  if (isImageUrlFailed(imageUrl)) {
    return getCategoryFallbackImage(category);
  }

  if (isValidCatalogImageUrl(imageUrl, bagId)) {
    return imageUrl;
  }

  return getCategoryFallbackImage(category);
}
