import { describe, expect, it } from "vitest";
import type { Listing } from "@/lib/marketplace/catalog";
import {
  findNextConfirmedOpening,
  isListingVisibleInShoppingDiscovery,
} from "@/lib/marketplace/checkout";
import {
  bagCatalogVisibilityStatus,
  classifyAdminBagLifecycle,
  matchesAdminBagLifecycleFilter,
} from "@/components/marketplace-lite/admin-inventory";

function makeListing(overrides: Partial<Listing> = {}): Listing {
  return {
    id: "bag-1",
    storeId: "store-1",
    category: "dinner",
    title: "Cơm gà nướng mật ong",
    store: "Bếp Mâm Nhỏ",
    district: "Quận 1",
    price: 39000,
    originalPrice: 78000,
    stock: 3,
    pickup: "18:00 – 19:30",
    image: "/img.jpg",
    description: "Mô tả",
    schedule: {
      availability: "open",
      serviceDate: "2026-12-02",
      reservationOpensAt: "2026-12-02T09:00:00+07:00",
      reservationClosesAt: "2026-12-02T17:45:00+07:00",
      pickupStartsAt: "2026-12-02T18:00:00+07:00",
      pickupEndsAt: "2026-12-02T19:30:00+07:00",
    },
    ...overrides,
  };
}

describe("M02 — Automatic catalog shopping visibility", () => {
  it("transitions upcoming -> open -> closed at cutoff and pickup window expiration in Vietnam timezone", () => {
    const bag = makeListing({
      schedule: {
        availability: "opens_later",
        serviceDate: "2026-12-02",
        reservationOpensAt: "2026-12-02T14:00:00+07:00",
        reservationClosesAt: "2026-12-02T17:45:00+07:00",
        pickupStartsAt: "2026-12-02T18:00:00+07:00",
        pickupEndsAt: "2026-12-02T19:30:00+07:00",
      },
    });

    const beforeOpenMs = Date.parse("2026-12-02T13:30:00+07:00");
    const openMs = Date.parse("2026-12-02T15:00:00+07:00");
    const atCutoffMs = Date.parse("2026-12-02T17:45:00+07:00");
    const afterPickupMs = Date.parse("2026-12-02T19:35:00+07:00");

    expect(isListingVisibleInShoppingDiscovery(bag, beforeOpenMs)).toBe(true);
    expect(isListingVisibleInShoppingDiscovery(bag, openMs)).toBe(true);
    expect(isListingVisibleInShoppingDiscovery(bag, atCutoffMs)).toBe(false);
    expect(isListingVisibleInShoppingDiscovery(bag, afterPickupMs)).toBe(false);
  });

  it("hides paused, closed, sold-out and unscheduled bags and restores them when legitimately reservable again", () => {
    const nowMs = Date.parse("2026-12-02T15:00:00+07:00");
    const paused = makeListing({
      id: "paused",
      schedule: { ...makeListing().schedule!, availability: "paused" },
    });
    const closed = makeListing({
      id: "closed",
      schedule: { ...makeListing().schedule!, availability: "closed" },
    });
    const soldOut = makeListing({ id: "sold-out", stock: 0 });
    const unscheduled = makeListing({
      id: "unscheduled",
      schedule: { ...makeListing().schedule!, availability: "not_scheduled" as unknown as "open" },
    });

    expect(isListingVisibleInShoppingDiscovery(paused, nowMs)).toBe(false);
    expect(isListingVisibleInShoppingDiscovery(closed, nowMs)).toBe(false);
    expect(isListingVisibleInShoppingDiscovery(soldOut, nowMs)).toBe(false);
    expect(isListingVisibleInShoppingDiscovery(unscheduled, nowMs)).toBe(false);

    const resumed = { ...paused, schedule: { ...paused.schedule!, availability: "open" as const } };
    const restocked = { ...soldOut, stock: 2 };
    expect(isListingVisibleInShoppingDiscovery(resumed, nowMs)).toBe(true);
    expect(isListingVisibleInShoppingDiscovery(restocked, nowMs)).toBe(true);
  });

  it("rejects missing or invalid schedules in public shopping discovery", () => {
    const nowMs = Date.parse("2026-12-02T15:00:00+07:00");
    const { schedule: _omitted, ...noSchedule } = makeListing();
    const badDates = makeListing({
      schedule: {
        availability: "open",
        serviceDate: "2026-12-02",
        reservationOpensAt: "invalid-date",
        reservationClosesAt: "2026-12-02T17:45:00+07:00",
        pickupStartsAt: "2026-12-02T18:00:00+07:00",
        pickupEndsAt: "2026-12-02T19:30:00+07:00",
      },
    });
    const invertedWindow = makeListing({
      schedule: {
        availability: "open",
        serviceDate: "2026-12-02",
        reservationOpensAt: "2026-12-02T18:00:00+07:00",
        reservationClosesAt: "2026-12-02T17:00:00+07:00",
        pickupStartsAt: "2026-12-02T18:00:00+07:00",
        pickupEndsAt: "2026-12-02T19:30:00+07:00",
      },
    });

    expect(isListingVisibleInShoppingDiscovery(noSchedule, nowMs)).toBe(false);
    expect(isListingVisibleInShoppingDiscovery(badDates, nowMs)).toBe(false);
    expect(isListingVisibleInShoppingDiscovery(invertedWindow, nowMs)).toBe(false);
  });

  it("handles mixed catalogs and returns next confirmed opening only when an upcoming bag exists", () => {
    const nowMs = Date.parse("2026-12-02T13:00:00+07:00");
    const openBag = makeListing({ id: "open-1" });
    const upcomingBag = makeListing({
      id: "upcoming-1",
      schedule: {
        availability: "opens_later",
        serviceDate: "2026-12-02",
        reservationOpensAt: "2026-12-02T15:30:00+07:00",
        reservationClosesAt: "2026-12-02T17:45:00+07:00",
        pickupStartsAt: "2026-12-02T18:00:00+07:00",
        pickupEndsAt: "2026-12-02T19:30:00+07:00",
      },
    });
    const completedBag = makeListing({
      id: "completed-1",
      schedule: { ...makeListing().schedule!, availability: "closed" },
    });

    const visible = [openBag, upcomingBag, completedBag].filter((item) =>
      isListingVisibleInShoppingDiscovery(item, nowMs),
    );
    expect(visible.map((item) => item.id)).toEqual(["open-1", "upcoming-1"]);
    expect(findNextConfirmedOpening(visible, nowMs)?.listing.id).toBe("upcoming-1");
    expect(findNextConfirmedOpening([completedBag], nowMs)).toBeNull();
  });
});

describe("M02 — Admin bag lifecycle filters & visibility labels", () => {
  const nowMs = Date.parse("2026-12-02T15:00:00+07:00");
  const activeBag = {
    publicationState: "ACTIVE" as const,
    availability: "open" as const,
    stock: 2,
    reservationOpensAt: "2026-12-02T09:00:00+07:00",
    reservationClosesAt: "2026-12-02T17:45:00+07:00",
    pickupStartsAt: "2026-12-02T18:00:00+07:00",
    pickupEndsAt: "2026-12-02T19:30:00+07:00",
  };
  const upcomingBag = {
    ...activeBag,
    availability: "opens_later" as const,
    reservationOpensAt: "2026-12-02T16:00:00+07:00",
  };
  const draftBag = {
    ...activeBag,
    publicationState: "DRAFT" as const,
    availability: "not_scheduled" as const,
  };
  const completedBag = {
    ...activeBag,
    reservationClosesAt: "2026-12-02T14:45:00+07:00",
  };

  it("keeps paused and sold-out bags before cutoff in actionable and moves past-cutoff bags to completed", () => {
    const pausedBeforeCutoff = { ...activeBag, availability: "paused" as const };
    const soldOutBeforeCutoff = { ...activeBag, availability: "sold_out" as const, stock: 0 };
    const pausedAfterCutoff = { ...completedBag, availability: "paused" as const };

    expect(classifyAdminBagLifecycle(pausedBeforeCutoff, nowMs)).toBe("recoverable");
    expect(classifyAdminBagLifecycle(soldOutBeforeCutoff, nowMs)).toBe("recoverable");
    expect(classifyAdminBagLifecycle(pausedAfterCutoff, nowMs)).toBe("completed");

    expect(matchesAdminBagLifecycleFilter(pausedBeforeCutoff, "actionable", nowMs)).toBe(true);
    expect(matchesAdminBagLifecycleFilter(soldOutBeforeCutoff, "actionable", nowMs)).toBe(true);
    expect(matchesAdminBagLifecycleFilter(pausedBeforeCutoff, "completed", nowMs)).toBe(false);
    expect(matchesAdminBagLifecycleFilter(pausedAfterCutoff, "completed", nowMs)).toBe(true);

    expect(classifyAdminBagLifecycle(activeBag, nowMs)).toBe("active");
    expect(classifyAdminBagLifecycle(upcomingBag, nowMs)).toBe("upcoming");
    expect(classifyAdminBagLifecycle(draftBag, nowMs)).toBe("draft");
    expect(classifyAdminBagLifecycle(completedBag, nowMs)).toBe("completed");

    expect(matchesAdminBagLifecycleFilter(activeBag, "actionable", nowMs)).toBe(true);
    expect(matchesAdminBagLifecycleFilter(upcomingBag, "actionable", nowMs)).toBe(true);
    expect(matchesAdminBagLifecycleFilter(draftBag, "actionable", nowMs)).toBe(true);
    expect(matchesAdminBagLifecycleFilter(completedBag, "actionable", nowMs)).toBe(false);
    expect(matchesAdminBagLifecycleFilter(completedBag, "completed", nowMs)).toBe(true);
    expect(matchesAdminBagLifecycleFilter(completedBag, "all", nowMs)).toBe(true);
  });

  it("aligns Admin visibility badges with customer shopping discovery rules", () => {
    expect(bagCatalogVisibilityStatus(activeBag, nowMs).visibleToCustomers).toBe(true);
    expect(bagCatalogVisibilityStatus(upcomingBag, nowMs).visibleToCustomers).toBe(true);
    expect(bagCatalogVisibilityStatus(draftBag, nowMs).visibleToCustomers).toBe(false);
    expect(bagCatalogVisibilityStatus(completedBag, nowMs).visibleToCustomers).toBe(false);
    expect(bagCatalogVisibilityStatus({ ...activeBag, stock: 0 }, nowMs).visibleToCustomers).toBe(false);
  });
});
