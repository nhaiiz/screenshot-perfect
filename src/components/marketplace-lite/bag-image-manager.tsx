/**
 * ============================================================================
 * VỪA NGON VỪA HỜI — BAG IMAGE MANAGER & UPLOADER (Track B01-FE)
 *
 * Implements Admin Image Management for rescue bags:
 * 1. File selection from device / mobile camera
 * 2. Desktop drag-and-drop
 * 3. Client-side preparation (resize <= 1600px, respect orientation, <= 5 MiB)
 * 4. Image preview with size & dimension indicators
 * 5. Upload progress / clear uploading state
 * 6. Replace current image with If-Match concurrency control
 * 7. Preservation of existing image on upload failure
 * 8. Cancellation of unsaved selection & object URL cleanup
 * 9. Clear validation and 409 conflict messages in Vietnamese
 * 10. No image deletion (backend does not support deletion)
 * ============================================================================
 */

import React, { useEffect, useRef, useState, type DragEvent, type ChangeEvent } from "react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Upload,
  X,
} from "lucide-react";
import {
  getAdminBagImage,
  uploadAdminBagImage,
  type AdminBagImageMetadata,
} from "@/lib/marketplace/bag-image-api";
import {
  prepareSmartphoneImage,
  revokeImagePreviewUrl,
  type PreparedImageResult,
} from "@/lib/marketplace/bag-image-prep";
import { clearPublicCatalogCache } from "@/lib/marketplace/public-catalog-cache";

function useLatestImagePreparation() {
  const generation = useRef(0);
  const [isProcessing, setIsProcessing] = useState(false);
  useEffect(() => () => { generation.current += 1; }, []);

  function cancelPreparation() {
    generation.current += 1;
    setIsProcessing(false);
  }

  async function prepare(
    file: File,
    apply: (result: Awaited<ReturnType<typeof prepareSmartphoneImage>>) => void,
  ) {
    const selected = ++generation.current;
    setIsProcessing(true);
    try {
      const result = await prepareSmartphoneImage(file);
      if (selected === generation.current) apply(result);
      else if (result.ok) revokeImagePreviewUrl(result.previewUrl);
    } finally {
      if (selected === generation.current) setIsProcessing(false);
    }
  }
  return { prepare, cancelPreparation, isProcessing };
}

export interface BagImagePickerProps {
  preparedImage: PreparedImageResult | null;
  onImagePrepared: (result: PreparedImageResult | null) => void;
  onProcessingChange?: (processing: boolean) => void;
  disabled?: boolean;
}

/**
 * Image picker component embedded directly in the "Thêm túi nháp mới" form.
 * Handles drag-and-drop, mobile photo selection, preparation and preview before form submit.
 */
export function BagImagePicker({
  preparedImage,
  onImagePrepared,
  onProcessingChange,
  disabled = false,
}: BagImagePickerProps) {
  const [isDragging, setIsDragging] = useState(false);
  const { prepare, cancelPreparation, isProcessing } = useLatestImagePreparation();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    onProcessingChange?.(isProcessing);
  }, [isProcessing, onProcessingChange]);
  useEffect(() => () => onProcessingChange?.(false), [onProcessingChange]);

  const handleFile = (file: File) => {
    if (disabled) return;
    setErrorMessage(null);
    void prepare(file, (result) => {
      if (result.ok) onImagePrepared(result);
      else setErrorMessage(result.message);
    });
  };

  const onInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void handleFile(file);
    }
    // Reset file input so the same file can be selected again if cancelled
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!disabled) setIsDragging(true);
  };

  const onDragLeave = () => {
    setIsDragging(false);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFile(file);
    }
  };

  const handleCancelSelection = () => {
    cancelPreparation();
    onImagePrepared(null);
    setErrorMessage(null);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs font-semibold text-stone-700">
        <span className="flex items-center gap-1.5">
          <Camera size={14} className="text-[#E55A2B]" aria-hidden="true" />
          <span>Ảnh chụp món ăn (tùy chọn)</span>
        </span>
        {(preparedImage || isProcessing) && (
          <button
            type="button"
            onClick={handleCancelSelection}
            className="cursor-pointer text-stone-500 hover:text-red-600 transition-colors inline-flex items-center gap-1"
            disabled={disabled}
          >
            <X size={13} />
            <span>Hủy chọn ảnh</span>
          </button>
        )}
      </div>

      {preparedImage ? (
        <div className="relative flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5 text-xs">
          <img
            src={preparedImage.previewUrl}
            alt="Xem trước ảnh túi"
            className="h-16 w-16 rounded-lg object-cover border border-emerald-300 shrink-0"
          />
          <div className="flex-1 min-w-0 space-y-0.5">
            <div className="font-semibold text-stone-900 truncate">
              {preparedImage.originalFileName}
            </div>
            <div className="text-[11px] text-stone-600">
              {preparedImage.width} × {preparedImage.height} px ·{" "}
              {(preparedImage.sizeBytes / 1024).toFixed(0)} KB
              {preparedImage.wasResized && " (đã tối ưu kích thước)"}
            </div>
            <div className="text-[11px] text-emerald-700 font-medium flex items-center gap-1">
              <CheckCircle2 size={12} />
              <span>Sẵn sàng tải lên cùng túi nháp</span>
            </div>
          </div>
        </div>
      ) : (
        <div
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
          onClick={() => !disabled && fileInputRef.current?.click()}
          className={`relative flex min-h-[96px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-3 text-center transition-all ${
            disabled
              ? "opacity-50 cursor-not-allowed border-stone-200 bg-stone-50"
              : isDragging
                ? "border-[#E55A2B] bg-[#FFF0E6]/50"
                : "border-stone-200 bg-stone-50/60 hover:border-[#FF884D] hover:bg-[#FFF0E6]/20"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            disabled={disabled || isProcessing}
            onChange={onInputChange}
          />

          {isProcessing ? (
            <div className="flex items-center gap-2 text-xs font-medium text-stone-600">
              <Loader2 size={16} className="animate-spin text-[#E55A2B]" />
              <span>Đang xử lý và tối ưu hóa ảnh...</span>
            </div>
          ) : (
            <div className="space-y-1">
              <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-full bg-white text-stone-600 shadow-2xs">
                <Upload size={14} className="text-[#E55A2B]" />
              </div>
              <div className="text-xs text-stone-700 font-medium">
                <span className="text-[#C3441B] font-semibold underline">Chọn ảnh từ thiết bị</span>{" "}
                hoặc kéo thả vào đây
              </div>
              <div className="text-[10px] text-stone-500">
                JPEG, PNG, WebP · Tối đa 5 MiB · Tự động chỉnh tỷ lệ chuẩn
              </div>
            </div>
          )}
        </div>
      )}

      {errorMessage && (
        <div className="flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 p-2 text-[11px] text-red-800">
          <AlertCircle size={14} className="shrink-0 text-red-600 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}
    </div>
  );
}

export interface BagImageRowManagerProps {
  bagId: string;
  bagTitle: string;
  isDraft?: boolean | undefined;
  onImageChanged?: (() => void) | undefined;
}

/**
 * Image management panel for an existing bag in the Admin Inventory list.
 * Supports viewing current photo, selecting a replacement, handling 409 conflict,
 * preserving previous photo on failure, and retrying.
 */
export function BagImageRowManager({
  bagId,
  bagTitle,
  isDraft = false,
  onImageChanged,
}: BagImageRowManagerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [currentMetadata, setCurrentMetadata] = useState<AdminBagImageMetadata | null>(null);
  const [currentDisplayUrl, setCurrentDisplayUrl] = useState<string | null>(null);
  const [imageLoadError, setImageLoadError] = useState(false);
  const [isLoadingMeta, setIsLoadingMeta] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [preparedReplacement, setPreparedReplacement] = useState<PreparedImageResult | null>(null);
  const [conflictOccurred, setConflictOccurred] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { prepare, cancelPreparation, isProcessing } = useLatestImagePreparation();
  const metadataRequest = useRef<AbortController | null>(null);
  const uploadRequest = useRef<AbortController | null>(null);
  useEffect(() => () => {
    metadataRequest.current?.abort();
    uploadRequest.current?.abort();
  }, []);

  // Clean up object URL when component unmounts
  useEffect(() => {
    return () => {
      if (preparedReplacement?.previewUrl) {
        revokeImagePreviewUrl(preparedReplacement.previewUrl);
      }
    };
  }, [preparedReplacement]);

  const loadMetadata = async () => {
    metadataRequest.current?.abort();
    const controller = new AbortController();
    metadataRequest.current = controller;
    setIsLoadingMeta(true);
    setStatusMessage(null);
    try {
      const res = await getAdminBagImage(bagId, controller.signal);
      if (controller.signal.aborted) return null;
      if (res.ok) {
        setCurrentMetadata(res.data);
        setCurrentDisplayUrl(res.data.preview_url ?? null);
        setImageLoadError(false);
        return res.data;
      }
      setCurrentMetadata(null);
      setStatusMessage({ text: res.message, isError: true });
      return null;
    } finally {
      if (!controller.signal.aborted) setIsLoadingMeta(false);
    }
  };

  const handleToggleOpen = () => {
    const nextState = !isOpen;
    setIsOpen(nextState);
    if (nextState) {
      setConflictOccurred(false);
      void loadMetadata();
    } else {
      handleCancelReplacement();
    }
  };

  const handleFileChosen = (file: File) => {
    if (uploadRequest.current) return;
    setStatusMessage(null);
    setConflictOccurred(false);
    setPreparedReplacement(null);
    void prepare(file, (result) => {
      if (result.ok) setPreparedReplacement(result);
      else setStatusMessage({ text: result.message, isError: true });
    });
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleCancelReplacement = () => {
    cancelPreparation();
    setPreparedReplacement(null);
    setStatusMessage(null);
    setConflictOccurred(false);
  };

  const handleExecuteUpload = async () => {
    if (!preparedReplacement || isProcessing || uploadRequest.current) return;
    const controller = new AbortController();
    uploadRequest.current = controller;
    setIsUploading(true);
    setStatusMessage(null);
    setConflictOccurred(false);

    try {
      const metadata = currentMetadata ?? await loadMetadata();
      if (!metadata || controller.signal.aborted) return;
      const uploadRes = await uploadAdminBagImage(
        bagId,
        preparedReplacement.blob,
        metadata.imageVersion,
        controller.signal,
      );
      if (controller.signal.aborted) return;

      if (uploadRes.ok) {
        clearPublicCatalogCache();
        setCurrentMetadata(uploadRes.data);
        setCurrentDisplayUrl(uploadRes.data.preview_url ?? null);
        setImageLoadError(false);
        onImageChanged?.();
        setPreparedReplacement(null);
        setStatusMessage({
          text: "Đã lưu ảnh món ăn cho túi.",
          isError: false,
        });
      } else {
        if (uploadRes.conflict) {
          const latest = await loadMetadata();
          if (controller.signal.aborted || !latest) return;
          setConflictOccurred(true);
        }
        setStatusMessage({ text: uploadRes.message, isError: true });
      }
    } finally {
      uploadRequest.current = null;
      if (!controller.signal.aborted) setIsUploading(false);
    }
  };

  return (
    <div className="border-t border-stone-100 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleToggleOpen}
          disabled={isUploading}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-700 hover:text-[#C3441B] transition-colors cursor-pointer"
        >
          <ImageIcon size={14} className="text-[#E55A2B]" />
          <span>{isOpen ? "Thu gọn ảnh món" : "Quản lý ảnh món"}</span>
          {currentDisplayUrl && !isOpen && (
            <span className="text-[10px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-md ml-1">
              Đã có ảnh
            </span>
          )}
        </button>

        {currentDisplayUrl && !isOpen && (
          imageLoadError ? (
            <div
              className="h-7 w-7 rounded-md bg-stone-100 border border-stone-200 flex items-center justify-center text-stone-400 text-[10px]"
              title="Không thể tải ảnh xem trước"
            >
              <ImageIcon size={12} />
            </div>
          ) : (
            <img
              src={currentDisplayUrl}
              alt={bagTitle}
              className="h-7 w-7 rounded-md object-cover border border-stone-200"
              onError={() => setImageLoadError(true)}
            />
          )
        )}
      </div>

      {isOpen && (
        <div className="mt-3 rounded-xl border border-stone-200 bg-stone-50/80 p-3.5 space-y-3 text-xs">
          {isLoadingMeta ? (
            <div className="flex items-center gap-2 text-stone-500 py-2">
              <Loader2 size={14} className="animate-spin text-[#E55A2B]" />
              <span>Đang kiểm tra thông tin ảnh hiện tại...</span>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Existing Image Display */}
              <div className="flex items-start gap-3 bg-white p-3 rounded-lg border border-stone-200">
                {currentDisplayUrl && !imageLoadError ? (
                  <img
                    src={currentDisplayUrl}
                    alt={bagTitle}
                    className="h-16 w-16 rounded-lg object-cover border border-stone-200 shrink-0"
                    onError={() => setImageLoadError(true)}
                  />
                ) : (
                  <div className="h-16 w-16 rounded-lg bg-stone-100 border border-dashed border-stone-300 flex flex-col items-center justify-center text-stone-400 shrink-0 p-1 text-center">
                    <ImageIcon size={18} />
                    {imageLoadError && <span className="text-[9px] text-stone-500 mt-1">Lỗi tải ảnh</span>}
                  </div>
                )}
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="font-semibold text-stone-900">
                    {currentDisplayUrl
                      ? isDraft
                        ? "Đã lưu ảnh gắn với túi nháp"
                        : "Ảnh đang phục vụ trên hệ thống"
                      : "Chưa có ảnh riêng"}
                  </div>
                  <div className="text-[11px] text-stone-500 truncate">
                    {currentMetadata?.imageVersion
                      ? isDraft
                        ? `Ảnh đã lưu (phiên bản: ${currentMetadata.imageVersion.slice(0, 12)}...). Ảnh sẽ hiển thị công khai khi túi được công bố lịch nhận.`
                        : `Phiên bản: ${currentMetadata.imageVersion.slice(0, 16)}...`
                      : isDraft
                        ? "Túi nháp chưa được gắn ảnh riêng."
                        : "Túi hiện đang hiển thị ảnh đại diện theo nhóm sản phẩm."}
                  </div>
                  <div className="pt-1">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      disabled={isUploading}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleFileChosen(file);
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isUploading}
                      className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:border-[#FF884D] hover:text-[#C3441B] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Upload size={12} />
                      <span>{isProcessing ? "Đang xử lý ảnh..." : currentDisplayUrl ? "Thay ảnh khác" : "Tải ảnh lên"}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Prepared Replacement Preview */}
              {preparedReplacement && (
                <div className="rounded-lg border border-[#FFD9C2] bg-[#FFF0E6]/50 p-3 space-y-2.5">
                  <div className="flex items-center justify-between text-stone-900 font-semibold text-[11px]">
                    <span className="flex items-center gap-1 text-[#C3441B]">
                      <Camera size={13} />
                      <span>Xem trước ảnh chuẩn bị tải lên</span>
                    </span>
                    <button
                      type="button"
                      onClick={handleCancelReplacement}
                      className="text-stone-500 hover:text-stone-800 cursor-pointer"
                      disabled={isUploading}
                    >
                      <X size={14} />
                    </button>
                  </div>

                  <div className="flex items-center gap-3">
                    <img
                      src={preparedReplacement.previewUrl}
                      alt="Ảnh thay thế"
                      className="h-14 w-14 rounded-lg object-cover border border-[#FF884D] shrink-0"
                    />
                    <div className="text-[11px] text-stone-600 space-y-0.5">
                      <div className="font-medium text-stone-800 truncate">
                        {preparedReplacement.originalFileName}
                      </div>
                      <div>
                        {preparedReplacement.width} × {preparedReplacement.height} px ·{" "}
                        {(preparedReplacement.sizeBytes / 1024).toFixed(0)} KB
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleExecuteUpload()}
                      disabled={isUploading}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#E55A2B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#C3441B] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {isUploading ? (
                        <>
                          <Loader2 size={13} className="animate-spin" />
                          <span>Đang tải ảnh...</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 size={13} />
                          <span>Xác nhận cập nhật ảnh</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleCancelReplacement}
                      disabled={isUploading}
                      className="rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-50 transition-colors cursor-pointer"
                    >
                      Hủy
                    </button>
                  </div>
                </div>
              )}

              {/* Status or Conflict Notification */}
              {conflictOccurred && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-950 space-y-1.5">
                  <div className="font-semibold flex items-center gap-1 text-amber-900">
                    <AlertCircle size={13} className="text-amber-700" />
                    <span>Phát hiện xung đột phiên bản ảnh</span>
                  </div>
                  <div>
                    Ảnh của túi này vừa được quản trị viên khác cập nhật. Chúng tôi đã tải lại ảnh
                    mới nhất ở trên. Bạn có thể kiểm tra lại trước khi quyết định ghi đè.
                  </div>
                  <div className="pt-0.5">
                    <button
                      type="button"
                      onClick={() => void handleExecuteUpload()}
                      disabled={isUploading}
                      className="inline-flex items-center gap-1 rounded border border-amber-400 bg-white px-2 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
                    >
                      <RefreshCw size={11} />
                      <span>Tiếp tục ghi đè với ảnh đã chọn</span>
                    </button>
                  </div>
                </div>
              )}

              {statusMessage && !conflictOccurred && (
                <div
                  className={`flex items-start gap-1.5 rounded-lg p-2 text-[11px] ${
                    statusMessage.isError
                      ? "border border-red-200 bg-red-50 text-red-800"
                      : "border border-emerald-200 bg-emerald-50 text-emerald-800"
                  }`}
                >
                  {statusMessage.isError ? (
                    <AlertCircle size={14} className="shrink-0 text-red-600 mt-0.5" />
                  ) : (
                    <CheckCircle2 size={14} className="shrink-0 text-emerald-600 mt-0.5" />
                  )}
                  <span>{statusMessage.text}</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
