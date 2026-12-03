import type { Category, Listing } from "./catalog";
import { formatVietnamTime } from "./checkout";
import {
  formatVietnamRelativeDayLabel,
  getEffectiveReservationClosesTimestamp,
  getVietnamCurrentMinutes,
  resolveEffectiveAvailability,
  type EffectiveAvailabilityState,
} from "./pickup-window";

export interface PublicScheduleWindowItem {
  id: string;
  storeId: string;
  storeName: string;
  district: string;
  category: Category;
  title: string;
  image?: string | undefined;
  price: number;
  originalPrice: number;
  stock: number;
  startMs: number;
  endMs: number;
  startFormatted: string;
  endFormatted: string;
  relativeDayLabel: string;
  reservationOpensMs?: number | undefined;
  reservationOpensFormatted?: string | undefined;
  reservationClosesMs?: number | undefined;
  effectiveAvailability: EffectiveAvailabilityState;
  isActivePickup: boolean;
  isUpcomingPickup: boolean;
  canReserve: boolean;
  statusLabel: string;
  statusTone: "active" | "upcoming" | "paused" | "sold_out" | "closed";
}

export interface PublicScheduleStoreGroup {
  storeId: string;
  storeName: string;
  district: string;
  category: Category;
  windows: PublicScheduleWindowItem[];
  representative: PublicScheduleWindowItem;
  minRelevantPriceVnd: number;
  windowCount: number;
}

export interface PublicScheduleSummary {
  windows: PublicScheduleWindowItem[];
  storeGroups: PublicScheduleStoreGroup[];
  distinctStoreCount: number;
  visibleScheduleCount: number;
  reservableQuantity: number;
  futureScheduledQuantity: number;
  hasActivePickup: boolean;
  hasUpcomingPickup: boolean;
  nextConfirmedPickupStart?:
    | {
        timestamp: number;
        storeName: string;
        formattedTime: string;
        relativeDay: string;
      }
    | undefined;
  nextConfirmedReservationOpening?:
    | {
        timestamp: number;
        storeName: string;
        formattedTime: string;
        relativeDay: string;
      }
    | undefined;
}

function formatEpochHHMM(ms: number): string {
  const vn = getVietnamCurrentMinutes(new Date(ms));
  return `${String(vn.hour).padStart(2, "0")}:${String(vn.minute).padStart(2, "0")}`;
}

function computePriorityRank(item: PublicScheduleWindowItem): number {
  if (item.isActivePickup && item.canReserve) return 0;
  if (item.isActivePickup && item.effectiveAvailability === "closed") return 1;
  if (item.isActivePickup) return 2;
  if (item.isUpcomingPickup && item.canReserve) return 3;
  if (item.isUpcomingPickup && item.effectiveAvailability === "opens_later") return 4;
  if (item.isUpcomingPickup && item.effectiveAvailability === "closed") return 5;
  if (item.isUpcomingPickup && item.effectiveAvailability === "sold_out") return 6;
  return 7;
}

/**
 * Separates public schedule presentation from underlying operational catalog.
 * - Uses authoritative epoch timestamps & Asia/Ho_Chi_Minh timezone.
 * - Start-inclusive, end-exclusive: automatically excludes expired windows (nowMs >= endMs).
 * - Preserves overnight pickup windows until their actual endMs.
 * - Groups by stable authoritative storeId (never store display name alone).
 */
export function buildPublicScheduleDirectory(
  listings: readonly Listing[],
  nowMs: number = Date.now()
): PublicScheduleSummary {
  const windows: PublicScheduleWindowItem[] = [];

  for (const listing of listings) {
    const schedule = listing.schedule;
    if (!schedule) continue;

    // Exclude unpublished/unscheduled or archived records if flagged
    const rawAvail = schedule.availability as string | undefined;
    if (rawAvail === "not_scheduled" || rawAvail === "archived") continue;

    const startMs = Date.parse(schedule.pickupStartsAt);
    const endMs = Date.parse(schedule.pickupEndsAt);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      continue;
    }

    // Start-inclusive, end-exclusive: hide expired pickup windows automatically
    if (nowMs >= endMs) {
      continue;
    }

    const resOpensMs = schedule.reservationOpensAt
      ? Date.parse(schedule.reservationOpensAt)
      : undefined;
    const validResOpensMs =
      typeof resOpensMs === "number" && Number.isFinite(resOpensMs) ? resOpensMs : undefined;

    const rawResClosesMs = schedule.reservationClosesAt
      ? Date.parse(schedule.reservationClosesAt)
      : undefined;
    const validRawResClosesMs =
      typeof rawResClosesMs === "number" && Number.isFinite(rawResClosesMs)
        ? rawResClosesMs
        : undefined;

    const effectiveResClosesMs = getEffectiveReservationClosesTimestamp(
      startMs,
      validRawResClosesMs
    );

    const effectiveAvailability = resolveEffectiveAvailability({
      availability: schedule.availability,
      stock: listing.stock,
      nowMs,
      reservationOpensTimestamp: validResOpensMs,
      reservationClosesTimestamp: effectiveResClosesMs,
      openingTimestamp: startMs,
      closingTimestamp: endMs,
    });

    const isActivePickup = nowMs >= startMs && nowMs < endMs;
    const isUpcomingPickup = nowMs < startMs;
    const canReserve = effectiveAvailability === "open" && listing.stock > 0;
    const startFormatted = formatEpochHHMM(startMs);
    const endFormatted = formatEpochHHMM(endMs);
    const relativeDayLabel = formatVietnamRelativeDayLabel(startMs, nowMs);
    const resOpensFormatted =
      validResOpensMs !== undefined
        ? formatVietnamTime(new Date(validResOpensMs).toISOString())
        : undefined;

    let statusLabel = "";
    let statusTone: PublicScheduleWindowItem["statusTone"] = "upcoming";

    if (effectiveAvailability === "paused") {
      statusLabel = "Tạm ngưng nhận đặt";
      statusTone = "paused";
    } else if (effectiveAvailability === "sold_out") {
      statusLabel = isActivePickup ? "Đang nhận · Đã hết suất mới" : "Đã hết suất";
      statusTone = "sold_out";
    } else if (effectiveAvailability === "closed") {
      statusLabel = isActivePickup ? "Đang nhận túi (đã chốt đặt)" : "Đã chốt lượt đặt";
      statusTone = isActivePickup ? "active" : "closed";
    } else if (effectiveAvailability === "opens_later") {
      statusLabel = resOpensFormatted ? `Mở giữ lúc ${resOpensFormatted}` : "Sắp mở giữ";
      statusTone = "upcoming";
    } else if (canReserve) {
      statusLabel = isActivePickup
        ? `Đang mở nhận · Còn ${listing.stock} túi`
        : `Còn ${listing.stock} túi`;
      statusTone = "active";
    } else {
      statusLabel = "Đang cập nhật";
      statusTone = "upcoming";
    }

    windows.push({
      id: listing.id,
      storeId: listing.storeId,
      storeName: listing.store,
      district: listing.district,
      category: listing.category,
      title: listing.title,
      image: listing.image,
      price: listing.price,
      originalPrice: listing.originalPrice,
      stock: listing.stock,
      startMs,
      endMs,
      startFormatted,
      endFormatted,
      relativeDayLabel,
      reservationOpensMs: validResOpensMs,
      reservationOpensFormatted: resOpensFormatted || undefined,
      reservationClosesMs: effectiveResClosesMs,
      effectiveAvailability,
      isActivePickup,
      isUpcomingPickup,
      canReserve,
      statusLabel,
      statusTone,
    });
  }

  windows.sort((a, b) => {
    const rankDiff = computePriorityRank(a) - computePriorityRank(b);
    if (rankDiff !== 0) return rankDiff;
    if (a.startMs !== b.startMs) return a.startMs - b.startMs;
    if (a.endMs !== b.endMs) return a.endMs - b.endMs;
    return a.id.localeCompare(b.id);
  });

  // Group strictly by authoritative storeId
  const groupMap = new Map<string, PublicScheduleWindowItem[]>();
  for (const win of windows) {
    const key = win.storeId || `__fallback_${win.id}`;
    const bucket = groupMap.get(key);
    if (bucket) {
      bucket.push(win);
    } else {
      groupMap.set(key, [win]);
    }
  }

  const storeGroups: PublicScheduleStoreGroup[] = [];
  for (const [storeId, groupWindows] of groupMap.entries()) {
    const representative = groupWindows[0]!;
    const reservableOrFuture = groupWindows.filter(
      (w) => w.canReserve || (w.effectiveAvailability === "opens_later" && w.stock > 0)
    );
    const pricePool = reservableOrFuture.length > 0 ? reservableOrFuture : groupWindows;
    const minRelevantPriceVnd = pricePool.reduce(
      (min, w) => (w.price > 0 && w.price < min ? w.price : min),
      pricePool[0]?.price ?? 0
    );

    storeGroups.push({
      storeId,
      storeName: representative.storeName,
      district: representative.district,
      category: representative.category,
      windows: groupWindows,
      representative,
      minRelevantPriceVnd,
      windowCount: groupWindows.length,
    });
  }

  storeGroups.sort((a, b) => {
    const rankDiff = computePriorityRank(a.representative) - computePriorityRank(b.representative);
    if (rankDiff !== 0) return rankDiff;
    if (a.representative.startMs !== b.representative.startMs) {
      return a.representative.startMs - b.representative.startMs;
    }
    return a.storeId.localeCompare(b.storeId);
  });

  const reservableQuantity = windows
    .filter((w) => w.canReserve)
    .reduce((sum, w) => sum + Math.max(0, w.stock), 0);

  const futureScheduledQuantity = windows
    .filter((w) => !w.canReserve && w.effectiveAvailability === "opens_later" && w.stock > 0)
    .reduce((sum, w) => sum + Math.max(0, w.stock), 0);

  const hasActivePickup = windows.some(
    (w) => w.isActivePickup && w.effectiveAvailability !== "paused"
  );
  const hasUpcomingPickup = windows.some(
    (w) => w.isUpcomingPickup && w.effectiveAvailability !== "paused"
  );

  const upcomingPickupCandidates = windows
    .filter((w) => w.startMs > nowMs && w.effectiveAvailability !== "paused")
    .sort((a, b) => a.startMs - b.startMs);
  const nextPickup = upcomingPickupCandidates[0];

  const upcomingOpeningCandidates = windows
    .filter(
      (w) =>
        w.effectiveAvailability === "opens_later" &&
        typeof w.reservationOpensMs === "number" &&
        w.reservationOpensMs > nowMs
    )
    .sort((a, b) => a.reservationOpensMs! - b.reservationOpensMs!);
  const nextOpen = upcomingOpeningCandidates[0];

  return {
    windows,
    storeGroups,
    distinctStoreCount: storeGroups.length,
    visibleScheduleCount: windows.length,
    reservableQuantity,
    futureScheduledQuantity,
    hasActivePickup,
    hasUpcomingPickup,
    nextConfirmedPickupStart: nextPickup
      ? {
          timestamp: nextPickup.startMs,
          storeName: nextPickup.storeName,
          formattedTime: nextPickup.startFormatted,
          relativeDay: nextPickup.relativeDayLabel,
        }
      : undefined,
    nextConfirmedReservationOpening: nextOpen
      ? {
          timestamp: nextOpen.reservationOpensMs!,
          storeName: nextOpen.storeName,
          formattedTime: nextOpen.reservationOpensFormatted ?? formatEpochHHMM(nextOpen.reservationOpensMs!),
          relativeDay: formatVietnamRelativeDayLabel(nextOpen.reservationOpensMs!, nowMs),
        }
      : undefined,
  };
}
