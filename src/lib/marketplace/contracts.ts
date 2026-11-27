/**
 * ============================================================================
 * CỨU BỮA TỐI — REAL MARKET VALIDATION MVP (A02) CONTRACTS
 * Roles: Exactly Admin and Seller
 * Scope: Reservations, Pickup verification, Campaign attribution, Survey, Ratings
 * ============================================================================
 */

export type ManagementRole = "admin" | "seller";

export interface SystemUser {
  id: string;
  role: ManagementRole;
  name: string;
  email: string;
  phone?: string | undefined;
  storeId?: string | undefined; // Present only when role === "seller"
  capabilities: readonly string[];
}

export interface CustomerProfile {
  id: string;
  phone: string;
  zaloId?: string | undefined;
  name?: string | undefined;
  personalReferralCode: string;
  registeredAt: string;
  survey: OnboardingSurvey;
  attribution: CampaignAttribution;
}

export interface OnboardingSurvey {
  /** "Bạn biết đến Cứu Bữa Tối từ đâu?" */
  acquisitionSource:
    | "poster_qr"
    | "university_club"
    | "facebook_community"
    | "tiktok"
    | "friend_recommendation"
    | "other";
  acquisitionSourceOther?: string | undefined;
  /** "Bạn có quen ai trong nhóm Cứu Bữa Tối không?" */
  knowsTeamMember: boolean;
  teamMemberName?: string | undefined;
}

export interface CampaignAttribution {
  utmSource?: string | undefined;
  utmCampaign?: string | undefined;
  utmMedium?: string | undefined;
  utmContent?: string | undefined;
  posterId?: string | undefined;
  clubId?: string | undefined;
  referralCode?: string | undefined;
  firstTouchTimestamp: string;
  conversionTimestamp?: string | undefined;
  /** Tracked source vs self-reported source for reconciliation */
  trackedSource: string;
  selfReportedSource?: string | undefined;
}

export interface PosterCampaign {
  id: string;
  code: string;
  title: string;
  location: string;
  channel: "poster" | "club" | "social" | "direct";
  qrUrl: string;
  targetUrl: string;
  scansCount: number;
  reservationsCount: number;
  isActive: boolean;
  createdAt: string;
}

export interface DailyRescueBagItem {
  id: string;
  storeId: string;
  storeName: string;
  storeAddress: string;
  storeDistrict: string;
  title: string;
  description: string;
  category: "dinner" | "bakery" | "vegetarian" | "cafe";
  originalPrice: number;
  rescuePrice: number;
  stock: number;
  initialStock: number;
  pickupWindow: string; // e.g. "19:30 – 21:00"
  activeDate: string; // YYYY-MM-DD (Vietnam time)
  status: "draft" | "pending_approval" | "published" | "sold_out";
  allergens: readonly string[];
  imageUrl: string;
  rejectionReason?: string | undefined;
  submittedAt?: string | undefined;
  publishedAt?: string | undefined;
}

export type ReservationStatus =
  | "reserved" // Hold placed, awaiting physical pickup
  | "delivered" // Pickup code verified by seller at counter
  | "cancelled" // Customer or admin cancelled
  | "expired"; // Not collected before pickup deadline

export interface CustomerReservation {
  id: string;
  bagId: string;
  bagTitle: string;
  storeId: string;
  storeName: string;
  storeAddress: string;
  customerPhone: string;
  pickupCode: string; // Secure 4 to 6 character pickup code, e.g. "CBT-8F21"
  status: ReservationStatus;
  grossAmount: number;
  merchantPayable: number; // 75%
  netRevenue: number; // 25%
  pickupWindow: string;
  activeDate: string;
  reservedAt: string;
  pickupDeadline: string;
  deliveredAt?: string | undefined;
  verifiedBySellerId?: string | undefined;
  campaignAttribution?: CampaignAttribution | undefined;
  rating?: VerifiedRating | undefined;
}

export interface VerifiedRating {
  id: string;
  reservationId: string;
  storeId: string;
  bagId: string;
  customerPhone: string;
  rating: 1 | 2 | 3 | 4 | 5;
  comment: string;
  createdAt: string;
}

export interface NotifyMeSubscription {
  id: string;
  customerPhone: string;
  storeId?: string | undefined;
  bagCategory?: string | undefined;
  createdAt: string;
  status: "active" | "notified";
}

export interface StoreOperationalStats {
  storeId: string;
  storeName: string;
  todayBagsPublished: number;
  todayBagsSold: number;
  todayReservations: number;
  todayCompletedPickups: number;
  todayRevenueEstimate: number;
  averageRating: number;
  totalRatingsCount: number;
}
