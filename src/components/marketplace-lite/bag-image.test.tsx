import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  calculateScaledDimensions,
  isHeicFormat,
  prepareSmartphoneImage,
  revokeImagePreviewUrl,
} from "@/lib/marketplace/bag-image-prep";
import {
  clearFailedImagesCache,
  getCategoryFallbackImage,
  isImageUrlFailed,
  isValidCatalogImageUrl,
  markImageUrlFailed,
  resolveBagImageUrl,
} from "@/lib/marketplace/bag-image-resolver";
import {
  getAdminBagImage,
  mapBagImageError,
  uploadAdminBagImage,
} from "@/lib/marketplace/bag-image-api";
import {
  BagImagePicker,
  BagImageRowManager,
} from "./bag-image-manager";
import {
  clearPublicCatalogCache,
  getCachedPublicListings,
  listingToPreviewBag,
  seedPublicBagPreview,
} from "@/lib/marketplace/public-catalog-cache";
import {
  buildCheckoutBagRecord,
  loadPublicCatalogSnapshot,
  type BrowseBagRecord,
  type StoreRecord,
} from "@/lib/marketplace/checkout";
import * as imageApi from "@/lib/marketplace/bag-image-api";
import * as imagePrep from "@/lib/marketplace/bag-image-prep";
import * as adminApi from "@/lib/marketplace/admin-api";
import { AdminInventory } from "./admin-inventory";
import type { Listing } from "@/lib/marketplace/catalog";
import { transitionBridge } from "@/lib/marketplace/transition-bridge";

describe("Track B01-FE: Product Image Management & Integration Suite", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearPublicCatalogCache();
    clearFailedImagesCache();
  });

  // ==========================================================================
  // 1. SMARTPHONE IMAGE PREPARATION
  // ==========================================================================
  describe("1. Smartphone Image Preparation (Native Browser Preparation)", () => {
    it("detects and rejects unsupported Apple HEIC/HEIF files with clear Vietnamese message", async () => {
      const heicFile1 = new File(["dummy"], "IMG_1234.HEIC", { type: "image/heic" });
      const heicFile2 = new File(["dummy"], "photo.heif", { type: "" });

      expect(isHeicFormat(heicFile1)).toBe(true);
      expect(isHeicFormat(heicFile2)).toBe(true);

      const res1 = await prepareSmartphoneImage(heicFile1);
      expect(res1.ok).toBe(false);
      if (!res1.ok) {
        expect(res1.code).toBe("HEIC_UNSUPPORTED");
        expect(res1.message).toContain("HEIC/HEIF");
        expect(res1.message).toContain("JPEG, PNG hoặc WebP");
      }
    });

    it("rejects unsupported arbitrary file types (e.g. PDF, GIF, text)", async () => {
      const pdfFile = new File(["dummy"], "menu.pdf", { type: "application/pdf" });
      const res = await prepareSmartphoneImage(pdfFile);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("UNSUPPORTED_FORMAT");
        expect(res.message).toContain("Định dạng tệp không được hỗ trợ");
      }
    });

    it("calculates aspect-ratio-preserving downscale targeting max dimension 1600 px and 4M pixels", () => {
      // 12 Megapixel smartphone photo (4032 x 3024 = 12.19M pixels)
      const res12MP = calculateScaledDimensions(4032, 3024, 1600, 4_000_000);
      expect(res12MP.scaled).toBe(true);
      expect(res12MP.width).toBe(1600);
      expect(res12MP.height).toBe(1200);
      expect(res12MP.width * res12MP.height).toBeLessThanOrEqual(4_000_000);

      // Portrait smartphone photo (3000 x 4000)
      const resPortrait = calculateScaledDimensions(3000, 4000, 1600, 4_000_000);
      expect(resPortrait.scaled).toBe(true);
      expect(resPortrait.height).toBe(1600);
      expect(resPortrait.width).toBe(1200);

      // Already small photo (800 x 600)
      const resSmall = calculateScaledDimensions(800, 600, 1600, 4_000_000);
      expect(resSmall.scaled).toBe(false);
      expect(resSmall.width).toBe(800);
      expect(resSmall.height).toBe(600);
    });

    it("cleans up temporary object URLs via revokeImagePreviewUrl", () => {
      const revokeSpy = vi.spyOn(URL, "revokeObjectURL");
      revokeImagePreviewUrl("blob:http://localhost:4173/test-uuid");
      expect(revokeSpy).toHaveBeenCalledWith("blob:http://localhost:4173/test-uuid");

      // Non-blob URLs are ignored
      revokeSpy.mockClear();
      revokeImagePreviewUrl("https://example.com/photo.jpg");
      expect(revokeSpy).not.toHaveBeenCalled();
    });
  });

  // ==========================================================================
  // 2. PUBLIC CATALOG IMAGE RESOLVER & FALLBACK
  // ==========================================================================
  describe("2. Public Catalog Image Resolver & Fallback", () => {
    const bagId = "731dea10-0412-4481-a000-000000000001";
    const validDigest = "a".repeat(64);
    const validUrl = `/api/v2/catalog/bags/${bagId}/image?v=${validDigest}`;

    it("accepts only documented same-origin relative catalog paths", () => {
      expect(isValidCatalogImageUrl(validUrl, bagId)).toBe(true);
      expect(isValidCatalogImageUrl(validUrl)).toBe(true);

      // Mismatched bagId
      expect(isValidCatalogImageUrl(validUrl, "99999999-0000-4000-8000-000000000000")).toBe(false);

      // Invalid digest length
      expect(isValidCatalogImageUrl(`/api/v2/catalog/bags/${bagId}/image?v=abc`, bagId)).toBe(false);
    });

    it("strictly rejects external URLs, protocol-relative, data, or script URLs", () => {
      expect(isValidCatalogImageUrl("https://evil.com/image.webp", bagId)).toBe(false);
      expect(isValidCatalogImageUrl("http://evil.com/image.webp", bagId)).toBe(false);
      expect(isValidCatalogImageUrl("//evil.com/image.webp", bagId)).toBe(false);
      expect(isValidCatalogImageUrl("data:image/png;base64,xxxx", bagId)).toBe(false);
      expect(isValidCatalogImageUrl("javascript:alert(1)", bagId)).toBe(false);
      expect(isValidCatalogImageUrl("", bagId)).toBe(false);
      expect(isValidCatalogImageUrl(null, bagId)).toBe(false);
    });

    it("resolves to valid custom image when present and valid", () => {
      const resolved = resolveBagImageUrl(validUrl, "dinner", bagId);
      expect(resolved).toBe(validUrl);
    });

    it("falls back to category asset when image_url is missing, null, or invalid", () => {
      const dinnerFallback = getCategoryFallbackImage("dinner");
      const bakeryFallback = getCategoryFallbackImage("bakery");

      expect(resolveBagImageUrl(null, "dinner", bagId)).toBe(dinnerFallback);
      expect(resolveBagImageUrl(undefined, "bakery", bagId)).toBe(bakeryFallback);
      expect(resolveBagImageUrl("https://arbitrary.com/photo.jpg", "dinner", bagId)).toBe(dinnerFallback);
    });

    it("falls back to category asset when an image URL previously failed to load", () => {
      const dinnerFallback = getCategoryFallbackImage("dinner");
      expect(isImageUrlFailed(validUrl)).toBe(false);

      markImageUrlFailed(validUrl);
      expect(isImageUrlFailed(validUrl)).toBe(true);

      // Now resolution automatically uses fallback to avoid layout shifts or broken icons
      expect(resolveBagImageUrl(validUrl, "dinner", bagId)).toBe(dinnerFallback);

      // Cache invalidation resets failed images
      clearPublicCatalogCache();
      expect(isImageUrlFailed(validUrl)).toBe(false);
    });
  });

  // ==========================================================================
  // 3. ADMIN BAG IMAGE API CLIENT CONTRACT
  // ==========================================================================
  describe("3. Admin Bag Image API Client Contract", () => {
    const bagId = "731dea10-0412-4481-a000-000000000001";

    it("reads current image metadata via GET /api/v2/admin/bags/{bagId}/image", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: bagId,
            imageVersion: "b".repeat(64),
            image_url: `/api/v2/catalog/bags/${bagId}/image?v=${"b".repeat(64)}`,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

      const res = await getAdminBagImage(bagId);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.id).toBe(bagId);
        expect(res.data.imageVersion).toBe("b".repeat(64));
      }
    });

    it("uploads image using binary body, correct Content-Type, and If-Match header", async () => {
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
        const urlStr = String(input);
        if (urlStr.includes("/api/v2/auth/session")) {
          return new Response(JSON.stringify({ csrfToken: "test-csrf-token" }), { status: 200 });
        }
        if (urlStr.includes(`/api/v2/admin/bags/${bagId}/image`)) {
          return new Response(
            JSON.stringify({
              id: bagId,
              imageVersion: "c".repeat(64),
              image_url: `/api/v2/catalog/bags/${bagId}/image?v=${"c".repeat(64)}`,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response("{}", { status: 404 });
      });

      const imageBlob = new Blob(["fake-image-bytes"], { type: "image/jpeg" });
      const res = await uploadAdminBagImage(bagId, imageBlob, "b".repeat(64));

      expect(res.ok).toBe(true);
      expect(fetchSpy).toHaveBeenCalledWith(
        `/api/v2/admin/bags/${bagId}/image`,
        expect.objectContaining({
          method: "PUT",
          credentials: "same-origin",
          headers: expect.objectContaining({
            "Content-Type": "image/jpeg",
            "If-Match": `"${"b".repeat(64)}"`,
          }),
          body: imageBlob,
        }),
      );
    });

    it("uses If-Match: 'none' when uploading initial image for bag without existing photo", async () => {
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
        const urlStr = String(input);
        if (urlStr.includes("/api/v2/auth/session")) {
          return new Response(JSON.stringify({ csrfToken: "test-csrf-token" }), { status: 200 });
        }
        if (urlStr.includes(`/api/v2/admin/bags/${bagId}/image`)) {
          return new Response(
            JSON.stringify({
              id: bagId,
              imageVersion: "c".repeat(64),
              image_url: `/api/v2/catalog/bags/${bagId}/image?v=${"c".repeat(64)}`,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response("{}", { status: 404 });
      });

      const imageBlob = new Blob(["fake-image-bytes"], { type: "image/webp" });
      await uploadAdminBagImage(bagId, imageBlob, null);

      expect(fetchSpy).toHaveBeenCalledWith(
        `/api/v2/admin/bags/${bagId}/image`,
        expect.objectContaining({
          headers: expect.objectContaining({
            "If-Match": '"none"',
          }),
        }),
      );
    });


    it("uses one read-only capabilities endpoint and distinguishes OFF from HTTP errors", async () => {
      const fetchSpy = vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(Response.json({ enabled: false }))
        .mockResolvedValueOnce(Response.json({ enabled: true }))
        .mockResolvedValueOnce(Response.json({ error: { code: "NOT_FOUND" } }, { status: 404 }))
        .mockResolvedValueOnce(Response.json({ enabled: "true" }));
      await expect(imageApi.checkMediaEnabled()).resolves.toEqual({ ok: true, data: { enabled: false } });
      await expect(imageApi.checkMediaEnabled()).resolves.toEqual({ ok: true, data: { enabled: true } });
      await expect(imageApi.checkMediaEnabled()).resolves.toMatchObject({ ok: false, status: 404 });
      await expect(imageApi.checkMediaEnabled()).resolves.toMatchObject({ ok: false, status: 502 });
      expect(fetchSpy.mock.calls).toHaveLength(4);
      for (const [url, options] of fetchSpy.mock.calls) {
        expect(url).toBe("/api/v2/admin/bags/image-capabilities");
        expect(options).toMatchObject({ method: "GET", credentials: "same-origin", cache: "no-store" });
      }
    });

    it("handles 409 BAG_IMAGE_CONFLICT with clear conflict flag and Vietnamese error message", async () => {
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
        const urlStr = String(input);
        if (urlStr.includes("/api/v2/auth/session")) {
          return new Response(JSON.stringify({ csrfToken: "test-csrf-token" }), { status: 200 });
        }
        if (urlStr.includes(`/api/v2/admin/bags/${bagId}/image`)) {
          return new Response(
            JSON.stringify({ error: { code: "BAG_IMAGE_CONFLICT" } }),
            { status: 409, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response("{}", { status: 404 });
      });

      const imageBlob = new Blob(["fake-image-bytes"], { type: "image/jpeg" });
      const res = await uploadAdminBagImage(bagId, imageBlob, "old-version");

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.status).toBe(409);
        expect(res.conflict).toBe(true);
        expect(res.message).toContain("quản trị viên khác");
      }
    });

    it("maps 413, 415, 422, and 502/503 errors to Vietnamese explanations", () => {
      expect(mapBagImageError("PAYLOAD_TOO_LARGE", 413)).toContain("5 MiB");
      expect(mapBagImageError("UNSUPPORTED_IMAGE_TYPE", 415)).toContain("JPEG, PNG hoặc WebP");
      expect(mapBagImageError("INVALID_IMAGE", 422)).toContain("4 triệu pixel");
      expect(mapBagImageError("BAG_IMAGE_UNAVAILABLE", 502)).toContain("tạm thời không khả dụng");
    });
  });

  // ==========================================================================
  // 4. ADMIN IMAGE UI (PICKER & ROW MANAGER)
  // ==========================================================================
  describe("4. Admin Bag Image Components", () => {
    const bagId = "731dea10-0412-4481-a000-000000000001";

    it("BagImagePicker renders file selection input, drag-drop zone, and cancels selection", () => {
      const onImagePrepared = vi.fn();
      const { rerender } = render(
        <BagImagePicker preparedImage={null} onImagePrepared={onImagePrepared} />,
      );

      expect(screen.getByText(/Ảnh chụp món ăn \(tùy chọn\)/i)).toBeDefined();
      expect(screen.getByText(/Chọn ảnh từ thiết bị/i)).toBeDefined();

      // Simulate prepared state
      const mockPrepared = {
        ok: true as const,
        blob: new Blob(["test"], { type: "image/jpeg" }),
        mimeType: "image/jpeg" as const,
        width: 1600,
        height: 1200,
        sizeBytes: 350_000,
        previewUrl: "blob:http://localhost:4173/preview-1",
        originalFileName: "bun-bo.jpg",
        wasResized: true,
      };

      rerender(
        <BagImagePicker preparedImage={mockPrepared} onImagePrepared={onImagePrepared} />,
      );

      expect(screen.getByText("bun-bo.jpg")).toBeDefined();
      expect(screen.getByText(/1600 × 1200 px/i)).toBeDefined();
      expect(screen.getByText(/Hủy chọn ảnh/i)).toBeDefined();

      fireEvent.click(screen.getByText(/Hủy chọn ảnh/i));
      expect(onImagePrepared).toHaveBeenCalledWith(null);
    });

    const metadata = (digest = "e".repeat(64)) => ({
      id: bagId, imageVersion: digest,
      image_url: `/api/v2/catalog/bags/${bagId}/image?v=${digest}`,
      preview_url: `/api/v2/admin/bags/${bagId}/image/preview?v=${digest}`,
    });

    const prepared = (name = "new.jpg") => ({
      ok: true as const, blob: new Blob(["image"], { type: "image/jpeg" }),
      mimeType: "image/jpeg" as const, width: 200, height: 100, sizeBytes: 5,
      previewUrl: `blob:${name}`, originalFileName: name, wasResized: false,
    });

    const uploadError = { ok: false as const, status: 502, message: "Upload unavailable" };

    it("keeps the persisted private preview on failure and resolves 409 only after explicit retry", async () => {
      const original = metadata();
      const conflict = metadata("a".repeat(64));
      const replacement = metadata("b".repeat(64));
      vi.spyOn(imageApi, "getAdminBagImage")
        .mockResolvedValueOnce({ ok: true, data: original })
        .mockResolvedValueOnce({ ok: true, data: conflict });
      const upload = vi.spyOn(imageApi, "uploadAdminBagImage")
        .mockResolvedValueOnce(uploadError)
        .mockResolvedValueOnce({ ok: false, status: 409, message: "Conflict", conflict: true })
        .mockResolvedValueOnce({ ok: true, data: replacement });
      vi.spyOn(imagePrep, "prepareSmartphoneImage").mockResolvedValue(prepared());
      const { container } = render(<BagImageRowManager bagId={bagId} bagTitle="Túi cơm" isDraft />);
      fireEvent.click(screen.getByText("Quản lý ảnh món"));
      expect(await screen.findByAltText("Túi cơm")).toHaveAttribute("src", original.preview_url);
      fireEvent.change(container.querySelector('input[type="file"]')!, {
        target: { files: [new File(["image"], "new.jpg", { type: "image/jpeg" })] },
      });
      await screen.findByAltText("Ảnh thay thế");
      fireEvent.click(screen.getByText("Xác nhận cập nhật ảnh"));
      await screen.findByText("Upload unavailable");
      expect(screen.getByAltText("Túi cơm")).toHaveAttribute("src", original.preview_url);

      fireEvent.click(screen.getByText("Xác nhận cập nhật ảnh"));
      await screen.findByText("Phát hiện xung đột phiên bản ảnh");
      expect(screen.getByAltText("Túi cơm")).toHaveAttribute("src", conflict.preview_url);
      expect(upload).toHaveBeenCalledTimes(2);
      fireEvent.click(screen.getByText("Tiếp tục ghi đè với ảnh đã chọn"));
      await waitFor(() => expect(screen.getByAltText("Túi cơm")).toHaveAttribute("src", replacement.preview_url));
      expect(upload.mock.calls.map((call) => call[2])).toEqual([
        original.imageVersion, original.imageVersion, conflict.imageVersion,
      ]);
    });

    it("discards stale preparation results after a newer selection or cancellation", async () => {
      function deferred() {
        let resolve!: (result: ReturnType<typeof prepared>) => void;
        const promise = new Promise<ReturnType<typeof prepared>>((done) => { resolve = done; });
        return { promise, resolve };
      }
      const first = deferred();
      const second = deferred();
      const third = deferred();
      vi.spyOn(imagePrep, "prepareSmartphoneImage")
        .mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockReturnValueOnce(third.promise);
      const revoke = vi.spyOn(imagePrep, "revokeImagePreviewUrl");
      const applied = vi.fn();
      render(<BagImagePicker preparedImage={null} onImagePrepared={applied} />);
      const zone = screen.getByText("Chọn ảnh từ thiết bị").closest("div.border-dashed")!;
      const drop = () => fireEvent.drop(zone, { dataTransfer: { files: [new File(["image"], "test.jpg")] } });
      drop();
      drop();
      await act(async () => second.resolve(prepared("second.jpg")));
      await act(async () => first.resolve(prepared("first.jpg")));
      expect(applied).toHaveBeenCalledTimes(1);
      expect(applied).toHaveBeenCalledWith(prepared("second.jpg"));
      expect(revoke).toHaveBeenCalledWith("blob:first.jpg");

      drop();
      fireEvent.click(screen.getByText("Hủy chọn ảnh"));
      await act(async () => third.resolve(prepared("third.jpg")));
      expect(applied.mock.calls.map(([value]) => value?.originalFileName ?? null)).toEqual(["second.jpg", null]);
      expect(revoke).toHaveBeenCalledWith("blob:third.jpg");
    });

    it.each(["retry", "cancel"] as const)("recovers a saved draft after upload failure via %s", async (choice) => {
      vi.spyOn(imageApi, "checkMediaEnabled").mockResolvedValue({ ok: true, data: { enabled: true } });
      vi.spyOn(adminApi, "listAllAdminStores").mockResolvedValue({ ok: true, status: 200,
        data: [{ id: bagId, slug: "fixture", name: "Quán A", address: "Fixture", category: "rice", publicationState: "ACTIVE" }],
      });
      vi.spyOn(adminApi, "listAllAdminBags").mockResolvedValue({ ok: true, status: 200, data: [] });
      const create = vi.spyOn(adminApi, "createAdminBag").mockImplementation(async ({ id }) => ({ ok: true, status: 200, data: { id } }));
      vi.spyOn(imagePrep, "prepareSmartphoneImage").mockResolvedValue(prepared());
      const upload = vi.spyOn(imageApi, "uploadAdminBagImage").mockResolvedValueOnce(uploadError)
        .mockResolvedValueOnce({ ok: true, data: metadata() });
      const { container } = render(<AdminInventory section="bags" onRotate={vi.fn()} onRevoke={vi.fn()} />);
      await screen.findByText("Ảnh chụp món ăn (tùy chọn)");
      const form = container.querySelector("form")!;
      form.closest("details")!.open = true;
      for (const [name, value] of Object.entries({ store: bagId, title: "Túi nháp A", value: "50000", price: "30000", stock: "4", date: "2026-11-29" })) {
        fireEvent.change(form.querySelector(`[name="${name}"]`)!, { target: { value } });
      }
      fireEvent.change(form.querySelector('input[type="file"]')!, {
        target: { files: [new File(["image"], "new.jpg", { type: "image/jpeg" })] },
      });
      await screen.findByAltText("Xem trước ảnh túi");
      await waitFor(() => expect(screen.getByRole("button", { name: "Lưu túi nháp" })).toBeEnabled());
      fireEvent.submit(form);
      const retry = await screen.findByRole("button", { name: "Thử lại tải ảnh" });
      expect(screen.getByRole("button", { name: "Lưu túi nháp" })).toBeDisabled();
      fireEvent.submit(form);
      expect(create).toHaveBeenCalledTimes(1);
      if (choice === "retry") {
        fireEvent.click(retry);
        await screen.findByText("Đã tải ảnh cho túi nháp thành công.");
        expect(upload.mock.calls.map(([id, , version]) => [id, version]))
          .toEqual([[create.mock.calls[0]?.[0].id, null], [create.mock.calls[0]?.[0].id, null]]);
      } else {
        fireEvent.click(screen.getByRole("button", { name: "Hủy bỏ tải ảnh" }));
        await screen.findByText("Đã dừng thử lại tải ảnh. Túi nháp và ảnh đã lưu vẫn được giữ.");
        expect(upload).toHaveBeenCalledTimes(1);
      }
      expect(create).toHaveBeenCalledTimes(1);
    });

  });

  // ==========================================================================
  // 5. PUBLIC CATALOG & TRANSITION PIPELINE INTEGRATION
  // ==========================================================================
  describe("5. Public Catalog & Transition Pipeline Integration", () => {
    const bagId = "731dea10-0412-4481-a000-000000000001";
    const storeId = "3a732110-0412-4481-a000-000000000001";
    const digest = "f".repeat(64);
    const customImageUrl = `/api/v2/catalog/bags/${bagId}/image?v=${digest}`;

    const sampleStore: StoreRecord = {
      id: storeId,
      name: "Bếp Mâm Nhỏ",
      category: "rice",
      address: "Quận 1",
      publicEligible: true,
    };

    const sampleBag: BrowseBagRecord = {
      id: bagId,
      store_id: storeId,
      title: "Túi cơm nhà",
      original_price: 90000,
      rescue_price: 49000,
      stock: 4,
      active_date: "2026-11-29",
      availability: "open",
      reservationOpensAt: "2026-11-29T10:00:00+07:00",
      reservationClosesAt: "2026-11-29T20:00:00+07:00",
      pickupStartsAt: "2026-11-29T18:00:00+07:00",
      pickupEndsAt: "2026-11-29T20:00:00+07:00",
      image_url: customImageUrl,
    };

    it("buildCheckoutBagRecord binds custom image URL when valid and resolves category fallback when null", () => {
      const bagWithCustom = buildCheckoutBagRecord(sampleBag, sampleStore);
      expect(bagWithCustom.imageUrl).toBe(customImageUrl);

      const bagWithoutImage = buildCheckoutBagRecord(
        { ...sampleBag, image_url: null },
        sampleStore,
      );
      expect(bagWithoutImage.imageUrl).toBe(getCategoryFallbackImage("dinner"));
    });

    it("loadPublicCatalogSnapshot binds custom image to Listing and supports seedPreview", async () => {
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
        const urlStr = String(input);
        if (urlStr.includes("/catalog/stores")) {
          return new Response(JSON.stringify({ items: [sampleStore] }));
        }
        if (urlStr.includes("/catalog/bags")) {
          return new Response(JSON.stringify({ items: [sampleBag] }));
        }
        return new Response("{}", { status: 404 });
      });

      const snapshot = await loadPublicCatalogSnapshot(new AbortController().signal);
      expect(snapshot.listings.length).toBe(1);
      const listing = snapshot.listings[0]!;
      expect(listing.image).toBe(customImageUrl);

      // Verify listingToPreviewBag propagates the custom image
      const preview = listingToPreviewBag(listing);
      expect(preview.imageUrl).toBe(customImageUrl);

      // Verify seedPublicBagPreview caches it
      seedPublicBagPreview(listing);
      const cached = getCachedPublicListings();
      expect(cached).toBeDefined();
    });

    it("transitionBridge correctly starts and holds the resolved product image", () => {
      const dummyEl = document.createElement("img");
      dummyEl.src = customImageUrl;
      dummyEl.getBoundingClientRect = () => ({
        top: 100,
        left: 100,
        width: 200,
        height: 150,
        bottom: 250,
        right: 300,
        x: 100,
        y: 100,
        toJSON: () => {},
      });

      const onNavigate = vi.fn();
      transitionBridge.start(bagId, customImageUrl, dummyEl, onNavigate);

      expect(transitionBridge.getActiveImageUrl(bagId)).toBe(customImageUrl);
      expect(onNavigate).toHaveBeenCalled();

      transitionBridge.cleanup();
      expect(transitionBridge.getActiveImageUrl(bagId) ?? null).toBeNull();
    });
  });

  // ==========================================================================
  // 6. INTEGRATION CORRECTIONS & DRAFT RECOVERY SCENARIOS
  // ==========================================================================
  describe("6. Integration Corrections & Draft Recovery Suite", () => {
    it("handles image load errors in BagImageRowManager gracefully without crashing", async () => {
      const bagId = "11111111-2222-3333-4444-555555555555";
      const brokenImageUrl = `/api/v2/admin/bags/${bagId}/image/preview?v=${"a".repeat(64)}`;
      vi.spyOn(imageApi, "getAdminBagImage").mockResolvedValue({
        ok: true, data: { id: bagId, imageVersion: "a".repeat(64), image_url: null, preview_url: brokenImageUrl },
      });

      render(
        <BagImageRowManager
          bagId={bagId}
          bagTitle="Túi thử nghiệm lỗi ảnh"
          isDraft={true}
        />,
      );

      // Open manager
      const toggleBtn = screen.getByText("Quản lý ảnh món");
      fireEvent.click(toggleBtn);

      await waitFor(() => {
        expect(screen.getByText("Đã lưu ảnh gắn với túi nháp")).toBeDefined();
      });

      // Simulate image error event
      const img = screen.getByAltText("Túi thử nghiệm lỗi ảnh");
      fireEvent.error(img);

      await waitFor(() => {
        expect(screen.getByText("Lỗi tải ảnh")).toBeDefined();
      });
    });

    it("verifies BagImageRowManager distinguishes draft vs published bags", async () => {
      const bagId = "22222222-3333-4444-5555-666666666666";
      const dummyUrl = `/api/v2/admin/bags/${bagId}/image/preview?v=${"b".repeat(64)}`;
      vi.spyOn(imageApi, "getAdminBagImage").mockResolvedValue({
        ok: true, data: { id: bagId, imageVersion: "a".repeat(64), image_url: null, preview_url: dummyUrl },
      });

      // Render as draft
      const { unmount } = render(
        <BagImageRowManager
          bagId={bagId}
          bagTitle="Túi nháp"
          isDraft={true}
        />,
      );

      fireEvent.click(screen.getByText("Quản lý ảnh món"));
      await waitFor(() => {
        expect(screen.getByText("Đã lưu ảnh gắn với túi nháp")).toBeDefined();
      });
      unmount();

      // Render as published
      render(
        <BagImageRowManager
          bagId={bagId}
          bagTitle="Túi đã công bố"
          isDraft={false}
        />,
      );

      fireEvent.click(screen.getByText("Quản lý ảnh món"));
      await waitFor(() => {
        expect(screen.getByText("Ảnh đang phục vụ trên hệ thống")).toBeDefined();
      });
    });
  });
});
