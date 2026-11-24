/**
 * ============================================================================
 * CỨU BỮA TỐI — TYPED MOCK REPOSITORY & DOMAIN SERVICE (A02)
 * Strictly local state for prototype validation without database mutations
 * ============================================================================
 */

import bakeryImage from "@/assets/bakery.jpg";
import dinnerImage from "@/assets/dinner.jpg";
import vegetarianImage from "@/assets/vegetarian.jpg";
import cafeImage from "@/assets/cafe.jpg";

import type {
  CampaignAttribution,
  CustomerProfile,
  CustomerReservation,
  DailyRescueBagItem,
  ManagementRole,
  NotifyMeSubscription,
  OnboardingSurvey,
  PosterCampaign,
  StoreOperationalStats,
  SystemUser,
  VerifiedRating,
} from "./contracts";
import { trackEvent } from "./events";
import { catalog } from "./catalog";

// ----------------------------------------------------------------------------
// INITIAL MOCK DATA
// ----------------------------------------------------------------------------

export const MOCK_ADMIN_USER: SystemUser = {
  id: "usr_admin_01",
  role: "admin",
  name: "Nguyễn Quản Trị",
  email: "admin@cuubuatoc.vn",
  capabilities: ["admin.operations", "stores.manage", "bags.publish", "campaigns.manage"],
};

export const MOCK_SELLER_USERS: readonly SystemUser[] = [
  {
    id: "usr_seller_01",
    role: "seller",
    name: "Tiệm Bánh Mới — Chủ quán",
    email: "banhmoi@cuubuatoc.vn",
    phone: "0901234567",
    storeId: "str_banh_moi",
    capabilities: ["store.dashboard", "bags.manage", "orders.verify_pickup"],
  },
  {
    id: "usr_seller_02",
    role: "seller",
    name: "Bếp Cơm Cô Ba — Chủ quán",
    email: "comcoba@cuubuatoc.vn",
    phone: "0909876543",
    storeId: "str_com_coba",
    capabilities: ["store.dashboard", "bags.manage", "orders.verify_pickup"],
  },
];

export const MOCK_CAMPAIGNS: PosterCampaign[] = [
  {
    id: "cmp_poster_q1",
    code: "POSTER_Q1_01",
    title: "Poster Cột Điện & Trạm Xe Buýt Quận 1",
    location: "Trạm Hàm Nghi, Quận 1",
    channel: "poster",
    qrUrl:
      "https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=https://cuubuatoi.vn/?utm_source=poster&utm_campaign=POSTER_Q1_01",
    targetUrl: "https://cuubuatoi.vn/?utm_source=poster&utm_campaign=POSTER_Q1_01",
    scansCount: 142,
    reservationsCount: 28,
    isActive: true,
    createdAt: "2026-11-15T08:00:00+07:00",
  },
  {
    id: "cmp_poster_fpt",
    code: "POSTER_FPT_Q9",
    title: "Poster Bảng Tin ĐH FPT Sài Gòn",
    location: "Khu Công Nghệ Cao, TP. Thủ Đức",
    channel: "poster",
    qrUrl:
      "https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=https://cuubuatoi.vn/?utm_source=poster&utm_campaign=POSTER_FPT_Q9",
    targetUrl: "https://cuubuatoi.vn/?utm_source=poster&utm_campaign=POSTER_FPT_Q9",
    scansCount: 215,
    reservationsCount: 46,
    isActive: true,
    createdAt: "2026-11-16T09:30:00+07:00",
  },
  {
    id: "cmp_club_rmit",
    code: "CLUB_RMIT_GREEN",
    title: "CLB Môi Trường RMIT Green Club",
    location: "RMIT Nam Sài Gòn, Quận 7",
    channel: "club",
    qrUrl:
      "https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=https://cuubuatoi.vn/?utm_source=club&utm_campaign=CLUB_RMIT_GREEN",
    targetUrl: "https://cuubuatoi.vn/?utm_source=club&utm_campaign=CLUB_RMIT_GREEN",
    scansCount: 184,
    reservationsCount: 39,
    isActive: true,
    createdAt: "2026-11-17T14:00:00+07:00",
  },
  {
    id: "cmp_social_tiktok",
    code: "TIKTOK_SAIGON_FOOD",
    title: "Kênh Sài Gòn Ăn Gì Foodies",
    location: "Online / Mạng xã hội",
    channel: "social",
    qrUrl:
      "https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=https://cuubuatoi.vn/?utm_source=tiktok&utm_campaign=TIKTOK_SAIGON_FOOD",
    targetUrl: "https://cuubuatoi.vn/?utm_source=tiktok&utm_campaign=TIKTOK_SAIGON_FOOD",
    scansCount: 420,
    reservationsCount: 88,
    isActive: true,
    createdAt: "2026-11-18T19:00:00+07:00",
  },
];

export const INITIAL_DAILY_BAGS: DailyRescueBagItem[] = [
  {
    id: "bag_01",
    storeId: "str_banh_moi",
    storeName: "Tiệm Bánh Mới",
    storeAddress: "124 Nguyễn Trãi, Phường 3, Quận 5",
    storeDistrict: "Quận 5",
    title: "Túi bánh mới nướng",
    description: "Gồm bánh mì men tự nhiên, bánh sừng bò giòn rụm và bánh ngọt nướng trong ngày.",
    category: "bakery",
    originalPrice: 85000,
    rescuePrice: 40000,
    stock: 5,
    initialStock: 8,
    pickupWindow: "19:30 – 21:00",
    activeDate: new Date().toISOString().slice(0, 10),
    status: "published",
    allergens: ["Gluten", "Bơ sữa", "Trứng"],
    imageUrl: bakeryImage,
    publishedAt: "2026-11-21T17:00:00+07:00",
  },
  {
    id: "bag_02",
    storeId: "str_com_coba",
    storeName: "Bếp Cơm Cô Ba",
    storeAddress: "48 Lê Thị Riêng, Bến Thành, Quận 1",
    storeDistrict: "Quận 1",
    title: "Túi cơm nhà nóng sốt",
    description: "Phần cơm sườn nướng mật ong kèm 2 món rau xào và canh thanh mát cuối ngày.",
    category: "dinner",
    originalPrice: 75000,
    rescuePrice: 35000,
    stock: 3,
    initialStock: 6,
    pickupWindow: "20:00 – 21:30",
    activeDate: new Date().toISOString().slice(0, 10),
    status: "published",
    allergens: ["Đậu nành"],
    imageUrl: dinnerImage,
    publishedAt: "2026-11-21T17:30:00+07:00",
  },
  {
    id: "bag_03",
    storeId: "str_chay_an",
    storeName: "Cơm Chay An Lành",
    storeAddress: "215 Nam Kỳ Khởi Nghĩa, Quận 3",
    storeDistrict: "Quận 3",
    title: "Túi chay thanh nhẹ",
    description: "Cơm lứt hạt sen, đậu hũ nấm kho tiêu và gỏi củ hũ dừa chuẩn vị thanh đạm.",
    category: "vegetarian",
    originalPrice: 65000,
    rescuePrice: 30000,
    stock: 0, // SOLD OUT DEMO
    initialStock: 4,
    pickupWindow: "19:00 – 20:30",
    activeDate: new Date().toISOString().slice(0, 10),
    status: "sold_out",
    allergens: ["Mè", "Đậu phộng"],
    imageUrl: vegetarianImage,
    publishedAt: "2026-11-21T16:45:00+07:00",
  },
  {
    id: "bag_04",
    storeId: "str_cafe_sai_gon",
    storeName: "Sài Gòn Rang Xay",
    storeAddress: "12 Ngô Thời Nhiệm, Võ Thị Sáu, Quận 3",
    storeDistrict: "Quận 3",
    title: "Túi bánh & cà phê ủ lạnh",
    description: "1 chai Cold Brew cam vàng 250ml cùng bánh chuối nướng cốt dừa thơm lừng.",
    category: "cafe",
    originalPrice: 90000,
    rescuePrice: 45000,
    stock: 4,
    initialStock: 5,
    pickupWindow: "18:30 – 20:00",
    activeDate: new Date().toISOString().slice(0, 10),
    status: "published",
    allergens: ["Bơ sữa"],
    imageUrl: cafeImage,
    publishedAt: "2026-11-21T17:15:00+07:00",
  },
];

export const INITIAL_RESERVATIONS: CustomerReservation[] = [
  {
    id: "res_001",
    bagId: "bag_01",
    bagTitle: "Túi bánh mới nướng",
    storeId: "str_banh_moi",
    storeName: "Tiệm Bánh Mới",
    storeAddress: "124 Nguyễn Trãi, Phường 3, Quận 5",
    customerPhone: "0912345678",
    pickupCode: "CBT-4921",
    status: "reserved",
    grossAmount: 40000,
    merchantPayable: 30000,
    netRevenue: 10000,
    pickupWindow: "19:30 – 21:00",
    activeDate: new Date().toISOString().slice(0, 10),
    reservedAt: "2026-11-21T18:10:00+07:00",
    pickupDeadline: "2026-11-21T21:00:00+07:00",
    campaignAttribution: {
      utmSource: "poster",
      utmCampaign: "POSTER_Q1_01",
      trackedSource: "poster:POSTER_Q1_01",
      selfReportedSource: "poster_qr",
      firstTouchTimestamp: "2026-11-21T18:05:00+07:00",
      conversionTimestamp: "2026-11-21T18:10:00+07:00",
    },
  },
  {
    id: "res_002",
    bagId: "bag_02",
    bagTitle: "Túi cơm nhà nóng sốt",
    storeId: "str_com_coba",
    storeName: "Bếp Cơm Cô Ba",
    storeAddress: "48 Lê Thị Riêng, Bến Thành, Quận 1",
    customerPhone: "0987654321",
    pickupCode: "CBT-8812",
    status: "delivered",
    grossAmount: 35000,
    merchantPayable: 26250,
    netRevenue: 8750,
    pickupWindow: "20:00 – 21:30",
    activeDate: new Date().toISOString().slice(0, 10),
    reservedAt: "2026-11-21T17:40:00+07:00",
    pickupDeadline: "2026-11-21T21:30:00+07:00",
    deliveredAt: "2026-11-21T20:15:00+07:00",
    rating: {
      id: "rat_001",
      reservationId: "res_002",
      storeId: "str_com_coba",
      bagId: "bag_02",
      customerPhone: "0987654321",
      rating: 5,
      comment: "Cơm rất nóng sốt, sườn ướp đậm đà, quán đón tiếp siêu thân thiện!",
      createdAt: "2026-11-21T20:30:00+07:00",
    },
  },
];

// ----------------------------------------------------------------------------
// IN-MEMORY MOCK REPOSITORY SERVICE
// ----------------------------------------------------------------------------

class MockMarketplaceService {
  private bags: DailyRescueBagItem[] = [...INITIAL_DAILY_BAGS];
  private reservations: CustomerReservation[] = [...INITIAL_RESERVATIONS];
  private customers: CustomerProfile[] = [];
  private subscriptions: NotifyMeSubscription[] = [];
  private campaigns: PosterCampaign[] = [...MOCK_CAMPAIGNS];

  // -------------------------
  // Bags & Catalog
  // -------------------------
  public getBags(storeId?: string): readonly DailyRescueBagItem[] {
    if (storeId) {
      return this.bags.filter((b) => b.storeId === storeId);
    }
    return [...this.bags];
  }

  public getBagById(id: string): DailyRescueBagItem | undefined {
    const existing = this.bags.find((b) => b.id === id);
    if (existing) return existing;

    // Support catalog UUIDs seamlessly
    const cat = catalog.find((c) => c.id === id);
    if (cat) {
      const item: DailyRescueBagItem = {
        id: cat.id,
        storeId: cat.storeId,
        storeName: cat.store,
        storeAddress: `${cat.district}, TP. Hồ Chí Minh`,
        storeDistrict: cat.district,
        title: cat.title,
        description: cat.description,
        category: cat.category,
        originalPrice: cat.originalPrice,
        rescuePrice: cat.price,
        stock: cat.stock,
        initialStock: cat.stock + 2,
        pickupWindow: cat.pickup,
        activeDate: new Date().toISOString().slice(0, 10),
        status: cat.stock > 0 ? "published" : "sold_out",
        allergens: ["Thông tin chi tiết tại quán"],
        imageUrl: cat.image,
      };
      this.bags.push(item);
      return item;
    }

    return undefined;
  }

  public updateBagStock(
    bagId: string,
    delta: number,
    role: ManagementRole,
    storeId?: string,
  ): DailyRescueBagItem {
    const bag = this.bags.find((b) => b.id === bagId);
    if (!bag) throw new Error("Không tìm thấy túi đồ ăn.");
    if (role === "seller" && bag.storeId !== storeId) {
      throw new Error("Ủy quyền thất bại: Bạn chỉ có thể cập nhật số túi của quán mình.");
    }

    const newStock = Math.max(0, bag.stock + delta);
    bag.stock = newStock;
    if (newStock === 0) {
      bag.status = "sold_out";
      trackEvent("reserve_sold_out_blocked", { bagId, storeId: bag.storeId, title: bag.title });
    } else if (bag.status === "sold_out" && newStock > 0) {
      bag.status = "published";
    }

    return { ...bag };
  }

  public submitBagListing(
    input: Omit<DailyRescueBagItem, "id" | "status" | "submittedAt" | "publishedAt">,
    role: ManagementRole,
  ): DailyRescueBagItem {
    const id = "bag_" + Math.random().toString(36).substring(2, 8);
    const newBag: DailyRescueBagItem = {
      ...input,
      id,
      status: role === "admin" ? "published" : "pending_approval",
      submittedAt: new Date().toISOString(),
      publishedAt: role === "admin" ? new Date().toISOString() : undefined,
    };
    this.bags.unshift(newBag);
    return newBag;
  }

  public approveBagListing(bagId: string): DailyRescueBagItem {
    const bag = this.bags.find((b) => b.id === bagId);
    if (!bag) throw new Error("Không tìm thấy túi cần duyệt.");
    bag.status = "published";
    bag.publishedAt = new Date().toISOString();
    return { ...bag };
  }

  public rejectBagListing(bagId: string, reason: string): DailyRescueBagItem {
    const bag = this.bags.find((b) => b.id === bagId);
    if (!bag) throw new Error("Không tìm thấy túi cần xử lý.");
    bag.status = "draft";
    bag.rejectionReason = reason;
    return { ...bag };
  }

  // -------------------------
  // Customer & Registration
  // -------------------------
  public registerCustomer(
    phone: string,
    survey: OnboardingSurvey,
    attribution: Partial<CampaignAttribution> = {},
  ): CustomerProfile {
    const existing = this.customers.find((c) => c.phone === phone);
    if (existing) {
      return existing;
    }

    const personalReferralCode =
      "CBT" + phone.slice(-4) + Math.random().toString(36).substring(2, 4).toUpperCase();
    const profile: CustomerProfile = {
      id: "cust_" + Math.random().toString(36).substring(2, 9),
      phone,
      personalReferralCode,
      registeredAt: new Date().toISOString(),
      survey,
      attribution: {
        firstTouchTimestamp: new Date().toISOString(),
        trackedSource: attribution.trackedSource || "direct",
        selfReportedSource: survey.acquisitionSource,
        ...attribution,
      },
    };

    this.customers.push(profile);
    trackEvent("register_survey_complete", {
      customerId: profile.id,
      acquisitionSource: survey.acquisitionSource,
      knowsTeamMember: survey.knowsTeamMember,
      trackedSource: profile.attribution.trackedSource,
    });

    return profile;
  }

  public getCustomers(): readonly CustomerProfile[] {
    return this.customers;
  }

  public getCustomerProfile(phone: string): CustomerProfile | undefined {
    return this.customers.find((c) => c.phone === phone);
  }

  // -------------------------
  // Reservations & Pickup Codes
  // -------------------------
  public reserveBag(
    bagId: string,
    customerPhone: string,
    attribution?: CampaignAttribution,
  ): CustomerReservation {
    const bag = this.bags.find((b) => b.id === bagId);
    if (!bag) throw new Error("Không tìm thấy thông tin túi đồ ăn.");
    if (bag.stock <= 0) {
      trackEvent("reserve_sold_out_blocked", { bagId, customerPhone });
      throw new Error(
        "Túi đồ ăn này đã hết số lượng hôm nay. Vui lòng chọn túi khác hoặc đăng ký nhận thông báo.",
      );
    }

    // Atomic in-memory decrement
    bag.stock -= 1;
    if (bag.stock === 0) {
      bag.status = "sold_out";
    }

    // Generate secure 4-character pickup code: e.g. CBT-7294
    const randomHex = Math.floor(1000 + Math.random() * 9000).toString();
    const pickupCode = `CBT-${randomHex}`;

    const reservation: CustomerReservation = {
      id: "res_" + Math.random().toString(36).substring(2, 9),
      bagId: bag.id,
      bagTitle: bag.title,
      storeId: bag.storeId,
      storeName: bag.storeName,
      storeAddress: bag.storeAddress,
      customerPhone,
      pickupCode,
      status: "reserved",
      grossAmount: bag.rescuePrice,
      merchantPayable: Math.round(bag.rescuePrice * 0.75),
      netRevenue: Math.round(bag.rescuePrice * 0.25),
      pickupWindow: bag.pickupWindow,
      activeDate: bag.activeDate,
      reservedAt: new Date().toISOString(),
      pickupDeadline: `${bag.activeDate}T21:30:00+07:00`,
      campaignAttribution: attribution,
    };

    this.reservations.unshift(reservation);

    // If campaign attributed, increment campaign reservation count
    if (attribution?.utmCampaign) {
      const camp = this.campaigns.find((c) => c.code === attribution.utmCampaign);
      if (camp) camp.reservationsCount += 1;
    }

    trackEvent("reserve_success", {
      reservationId: reservation.id,
      bagId: bag.id,
      storeId: bag.storeId,
      grossAmount: reservation.grossAmount,
      trackedSource: attribution?.trackedSource || "direct",
    });

    return reservation;
  }

  public getReservations(role: ManagementRole, storeId?: string): readonly CustomerReservation[] {
    if (role === "seller") {
      if (!storeId) return [];
      // Role Isolation: Seller can ONLY see their store's reservations
      return this.reservations.filter((r) => r.storeId === storeId);
    }
    // Admin sees all
    return [...this.reservations];
  }

  public verifyPickupCode(
    pickupCodeInput: string,
    sellerStoreId?: string,
    sellerUserId?: string,
  ): CustomerReservation {
    const cleanCode = pickupCodeInput.trim().toUpperCase();
    const reservation = this.reservations.find(
      (r) =>
        r.pickupCode.toUpperCase() === cleanCode || r.pickupCode.replace("CBT-", "") === cleanCode,
    );

    if (!reservation) {
      throw new Error("Mã nhận túi không tồn tại. Vui lòng kiểm tra lại với khách hàng.");
    }

    // Role Isolation: Prevent seller from verifying another store's bag
    if (sellerStoreId && reservation.storeId !== sellerStoreId) {
      throw new Error("Mã này thuộc về một quán khác trong hệ thống Cứu Bữa Tối!");
    }

    if (reservation.status === "delivered") {
      throw new Error(
        `Đơn #${reservation.pickupCode} đã được giao trước đó vào lúc ${new Date(reservation.deliveredAt || "").toLocaleTimeString("vi-VN")}.`,
      );
    }

    if (reservation.status === "cancelled" || reservation.status === "expired") {
      throw new Error(
        `Đơn #${reservation.pickupCode} hiện có trạng thái "${reservation.status}", không thể xác nhận giao đồ.`,
      );
    }

    reservation.status = "delivered";
    reservation.deliveredAt = new Date().toISOString();
    reservation.verifiedBySellerId = sellerUserId || "admin";

    trackEvent("pickup_verified", {
      reservationId: reservation.id,
      storeId: reservation.storeId,
      grossAmount: reservation.grossAmount,
    });

    return { ...reservation };
  }

  public submitRating(
    reservationId: string,
    rating: 1 | 2 | 3 | 4 | 5,
    comment: string,
  ): VerifiedRating {
    const reservation = this.reservations.find((r) => r.id === reservationId);
    if (!reservation) throw new Error("Không tìm thấy đơn đặt.");
    if (reservation.status !== "delivered") {
      throw new Error("Chỉ có thể đánh giá sau khi đã nhận túi tại quầy.");
    }

    const verifiedRating: VerifiedRating = {
      id: "rat_" + Math.random().toString(36).substring(2, 9),
      reservationId,
      storeId: reservation.storeId,
      bagId: reservation.bagId,
      customerPhone: reservation.customerPhone,
      rating,
      comment,
      createdAt: new Date().toISOString(),
    };

    reservation.rating = verifiedRating;
    trackEvent("rating_submitted", {
      reservationId,
      storeId: reservation.storeId,
      rating,
    });

    return verifiedRating;
  }

  // -------------------------
  // Notify-Me Subscriptions
  // -------------------------
  public subscribeNotifyMe(
    customerPhone: string,
    storeId?: string,
    bagCategory?: string,
  ): NotifyMeSubscription {
    const sub: NotifyMeSubscription = {
      id: "sub_" + Math.random().toString(36).substring(2, 9),
      customerPhone,
      storeId,
      bagCategory,
      createdAt: new Date().toISOString(),
      status: "active",
    };
    this.subscriptions.push(sub);
    trackEvent("notify_me_subscribed", { storeId, bagCategory });
    return sub;
  }

  public getNotifyMeSubscriptions(): readonly NotifyMeSubscription[] {
    return [...this.subscriptions];
  }

  // -------------------------
  // Campaigns & Attribution
  // -------------------------
  public getCampaigns(): readonly PosterCampaign[] {
    return [...this.campaigns];
  }

  public createCampaign(
    title: string,
    code: string,
    location: string,
    channel: PosterCampaign["channel"],
  ): PosterCampaign {
    const cleanCode = code.trim().toUpperCase().replace(/\s+/g, "_");
    const targetUrl = `https://cuubuatoi.vn/?utm_source=${channel}&utm_campaign=${cleanCode}`;
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(targetUrl)}`;

    const campaign: PosterCampaign = {
      id: "cmp_" + Math.random().toString(36).substring(2, 8),
      code: cleanCode,
      title,
      location,
      channel,
      qrUrl,
      targetUrl,
      scansCount: 0,
      reservationsCount: 0,
      isActive: true,
      createdAt: new Date().toISOString(),
    };

    this.campaigns.unshift(campaign);
    return campaign;
  }

  public recordCampaignScan(code: string): void {
    const campaign = this.campaigns.find((c) => c.code === code);
    if (campaign) {
      campaign.scansCount += 1;
      trackEvent("campaign_touch", { code, channel: campaign.channel });
    }
  }

  // -------------------------
  // Store Operational Stats
  // -------------------------
  public getStoreStats(storeId: string): StoreOperationalStats {
    const storeBags = this.bags.filter((b) => b.storeId === storeId);
    const storeReservations = this.reservations.filter((r) => r.storeId === storeId);
    const deliveredReservations = storeReservations.filter((r) => r.status === "delivered");
    const ratings = storeReservations.map((r) => r.rating).filter(Boolean) as VerifiedRating[];

    const avgRating = ratings.length
      ? Number((ratings.reduce((acc, curr) => acc + curr.rating, 0) / ratings.length).toFixed(1))
      : 5.0;

    return {
      storeId,
      storeName: storeBags[0]?.storeName || "Cửa hàng đối tác",
      todayBagsPublished: storeBags.length,
      todayBagsSold: storeBags.reduce((acc, curr) => acc + (curr.initialStock - curr.stock), 0),
      todayReservations: storeReservations.length,
      todayCompletedPickups: deliveredReservations.length,
      todayRevenueEstimate: deliveredReservations.reduce(
        (acc, curr) => acc + curr.merchantPayable,
        0,
      ),
      averageRating: avgRating,
      totalRatingsCount: ratings.length,
    };
  }
}

export const mockMarketplace = new MockMarketplaceService();
