import { AdminInventory } from "./admin-inventory";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  Bell,
  Calendar,
  CheckCircle2,
  Clock,
  Clock3,
  Copy,
  DollarSign,
  Download,
  Eye,
  FileSpreadsheet,
  HelpCircle,
  Info,
  Key,
  Layers,
  Leaf,
  Lock,
  LogOut,
  MapPin,
  Menu,
  Minus,
  Phone,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  Tag,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { MOCK_ADMIN_USER, MOCK_CAMPAIGNS, mockMarketplace } from "@/lib/marketplace/mock-service";
import type {
  CustomerProfile,
  CustomerReservation,
  DailyRescueBagItem,
  PosterCampaign,
  VerifiedRating,
} from "@/lib/marketplace/contracts";
import {
  CBT_GOOGLE_SHEETS_SPEC,
  generateSheetCsvPreview,
} from "@/lib/marketplace/sheets-export-spec";
import { formatPrice } from "@/lib/marketplace/catalog";
import { logoutAdmin } from "@/lib/marketplace/admin-auth";
import { rotateStorePin, revokeStorePin } from "@/lib/marketplace/pickup-api";
import {
  getAdminReservationsBoard,
  searchAdminReservationByCode,
  adjustAdminBagStock,
  setAdminBagIntake,
  type AdminBoardResponse,
  type AdminReservationItem,
  type AdminReconcileReceipt,
} from "@/lib/marketplace/admin-api";
import {
  AdminReservationDetailModal,
  AdminReconciliationActionModal,
  AdminStoreCreateModal,
} from "./admin-reconciliation";

type AdminTab =
  | "overview"
  | "stores"
  | "bags"
  | "reservations"
  | "verify_pickup"
  | "customers"
  | "campaigns"
  | "notifications"
  | "reviews"
  | "referrals"
  | "analytics"
  | "sheets_export";

export function AdminWorkspace() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Vietnam Time Clock
  const [vietnamTime, setVietnamTime] = useState("");
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setVietnamTime(
        now.toLocaleTimeString("vi-VN", {
          timeZone: "Asia/Ho_Chi_Minh",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }) + " (GMT+7)",
      );
    };
    updateTime();
    const timer = setInterval(updateTime, 1000);
    return () => clearInterval(timer);
  }, []);

  // Data State
  const [bags, setBags] = useState<readonly DailyRescueBagItem[]>(mockMarketplace.getBags());
  const [reservations, setReservations] = useState<readonly CustomerReservation[]>(
    mockMarketplace.getReservations("admin"),
  );
  const [campaigns, setCampaigns] = useState<readonly PosterCampaign[]>(
    mockMarketplace.getCampaigns(),
  );
  const [customers, setCustomers] = useState<readonly CustomerProfile[]>(
    mockMarketplace.getCustomers(),
  );

  // Pickup Verification State
  const [pickupCodeInput, setPickupCodeInput] = useState("");
  const [verifyResult, setVerifyResult] = useState<CustomerReservation | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  // New Bag Form State
  const [showAddBag, setShowAddBag] = useState(false);
  const [newBagTitle, setNewBagTitle] = useState("");
  const [newBagCategory, setNewBagCategory] = useState<DailyRescueBagItem["category"]>("dinner");
  const [newBagOrigPrice, setNewBagOrigPrice] = useState(85000);
  const [newBagRescuePrice, setNewBagRescuePrice] = useState(40000);
  const [newBagStock, setNewBagStock] = useState(5);
  const [newBagStore, setNewBagStore] = useState("str_banh_moi");

  // New Campaign Form State
  const [showAddCampaign, setShowAddCampaign] = useState(false);
  const [newCampTitle, setNewCampTitle] = useState("");
  const [newCampCode, setNewCampCode] = useState("");
  const [newCampLocation, setNewCampLocation] = useState("");
  const [newCampChannel, setNewCampChannel] = useState<PosterCampaign["channel"]>("poster");

  // Sheets Export State
  const [selectedSheet, setSelectedSheet] = useState<string>("Daily_Summary");

  // Search & Filter States for Mock Mode
  const [resSearch, setResSearch] = useState("");
  const [bagFilter, setBagFilter] = useState<"all" | "published" | "sold_out">("all");

  // Admin Store PIN Management State (PR05.3)
  const [pinModalStore, setPinModalStore] = useState<{ id: string; name: string } | null>(null);
  const [pinExpirationDays, setPinExpirationDays] = useState<number>(30);
  const [isRotatingPin, setIsRotatingPin] = useState<boolean>(false);
  const [issuedPinData, setIssuedPinData] = useState<{
    pin: string;
    version: string;
    expiresAt: string;
    storeName: string;
  } | null>(null);
  const [hasCopiedPin, setHasCopiedPin] = useState<boolean>(false);
  const [revokeModalStore, setRevokeModalStore] = useState<{ id: string; name: string } | null>(null);
  const [isRevokingPin, setIsRevokingPin] = useState<boolean>(false);

  // ============================================================================
  // PR05.4 REAL OPERATIONAL BACKEND STATE
  // ============================================================================
  const isRealMode = true;
  const [realBoard, setRealBoard] = useState<AdminBoardResponse | null>(null);
  const [isLoadingBoard, setIsLoadingBoard] = useState<boolean>(false);
  const [boardError, setBoardError] = useState<string | null>(null);

  // Filters for Real Board
  const [pickupDateFilter, setPickupDateFilter] = useState<string>(
    new Date().toISOString().slice(0, 10),
  );
  const [statusFilter, setStatusFilter] = useState<"all" | "confirmed" | "cancelled" | "expired">("all");
  const [reconciliationStateFilter, setReconciliationStateFilter] = useState<
    "all" | "pending" | "partial" | "completed"
  >("all");
  const [pendingReportsOnly, setPendingReportsOnly] = useState<boolean>(false);

  // Detail & Reconciliation Modals
  const [selectedDetailId, setSelectedDetailId] = useState<string | null>(null);
  const [reconcileTarget, setReconcileTarget] = useState<AdminReservationItem | null>(null);
  const [reconcileKind, setReconcileKind] = useState<"pickup" | "payment" | null>(null);
  const [showCreateStoreModal, setShowCreateStoreModal] = useState<boolean>(false);

  // Search by exact CBT Code in Real Mode
  const [searchCbtCode, setSearchCbtCode] = useState<string>("");
  const [isSearchingCbt, setIsSearchingCbt] = useState<boolean>(false);
  const [searchCbtResult, setSearchCbtResult] = useState<AdminReservationItem | null>(null);
  const [searchCbtError, setSearchCbtError] = useState<string | null>(null);

  // Anti-double-click lock for stock adjustment
  const [stockAdjustingMap, setStockAdjustingMap] = useState<Record<string, boolean>>({});

  // Fetch Authoritative Board from Backend
  const fetchRealBoard = async () => {
    setIsLoadingBoard(true);
    setBoardError(null);
    try {
      const filters: Parameters<typeof getAdminReservationsBoard>[0] = {};
      if (pickupDateFilter) filters.pickupDate = pickupDateFilter;
      if (statusFilter !== "all") filters.status = statusFilter;
      if (reconciliationStateFilter !== "all") filters.reconciliationState = reconciliationStateFilter;
      if (pendingReportsOnly) filters.pendingReports = true;

      const res = await getAdminReservationsBoard(filters);

      if (res.ok) {
        setRealBoard(res.data);
      } else {
        setBoardError(res.status === 404 ? "Tính năng vận hành đơn và đối soát hiện chưa bật." : res.message);
      }
    } catch (err: unknown) {
      setBoardError(err instanceof Error ? err.message : "Lỗi kết nối khi tải bảng quản trị.");
    } finally {
      setIsLoadingBoard(false);
    }
  };

  useEffect(() => {
    if (isRealMode) {
      void fetchRealBoard();
    }
  }, [isRealMode, pickupDateFilter, statusFilter, reconciliationStateFilter, pendingReportsOnly]);

  const refreshData = () => {
    setBags(mockMarketplace.getBags());
    setReservations(mockMarketplace.getReservations("admin"));
    setCampaigns(mockMarketplace.getCampaigns());
    setCustomers(mockMarketplace.getCustomers());
  };

  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logoutAdmin();
      toast.info("Đã đăng xuất khỏi cổng Quản trị.");
      void navigate({ to: "/admin/login", replace: true });
    } catch {
      toast.error("Chưa thể xác nhận đăng xuất. Vui lòng thử lại.");
    } finally {
      setLoggingOut(false);
    }
  };

  // Stock update stepper
  const handleStockDelta = (bagId: string, delta: number) => {
    if (isRealMode) {
      void handleRealStockDelta(bagId, delta);
      return;
    }
    try {
      mockMarketplace.updateBagStock(bagId, delta, "admin");
      refreshData();
      toast.success(delta > 0 ? "Đã tăng số lượng túi" : "Đã giảm số lượng túi");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Không thể cập nhật số lượng.");
    }
  };

  // PR05.5 Real Stock Delta with Anti-Double-Click Lock, Idempotency-Key Preservation & Authoritative Reload
  const [stockIntents, setStockIntents] = useState<
    Record<string, { key: string; delta: number; reason: string }>
  >({});
  const [uncertainStockError, setUncertainStockError] = useState<{
    bagId: string;
    delta: number;
    reason: string;
    key: string;
  } | null>(null);

  const handleRealStockDelta = async (bagId: string, delta: number, retryKey?: string) => {
    // 1. Prevent duplicate submissions / double-clicks
    if (stockAdjustingMap[bagId]) return;
    setStockAdjustingMap((prev) => ({ ...prev, [bagId]: true }));
    setUncertainStockError(null);

    // 2. Generate one UUID per stock adjustment intent (or reuse retryKey)
    const reason = delta > 0 ? "Bổ sung số lượng thực tế tại quầy" : "Kiểm đếm giảm số lượng khả dụng";
    const idempotencyKey = retryKey || stockIntents[bagId]?.key || crypto.randomUUID();

    // Preserve intent for retry
    setStockIntents((prev) => ({
      ...prev,
      [bagId]: { key: idempotencyKey, delta, reason },
    }));

    try {
      const res = await adjustAdminBagStock(bagId, {
        delta,
        reason,
        idempotencyKey,
      });

      if (res.ok) {
        // Clear intent upon confirmed response
        setStockIntents((prev) => {
          const next = { ...prev };
          delete next[bagId];
          return next;
        });

        if (res.data.replayed) {
          // PR05.5: Replayed receipt may contain historical stock value! Reload authoritative inventory from backend.
          toast.info(
            `Lệnh điều chỉnh đã xử lý trước đó (Biên nhận phát lại: ${res.data.stock} phần). Đang làm mới tồn kho thực tế...`,
          );
          await fetchRealBoard();
        } else {
          toast.success(`Đã cập nhật tồn kho mới: ${res.data.stock} phần`);
          setBags((prev) =>
            prev.map((b) => (b.id === bagId ? { ...b, stock: res.data.stock } : b)),
          );
          void fetchRealBoard();
        }
      } else {
        if (res.code === "IDEMPOTENCY_CONFLICT") {
          toast.error(
            "Xung đột khóa lặp (IDEMPOTENCY_CONFLICT): Khóa yêu cầu đã được sử dụng cho nội dung khác. Đang làm mới dữ liệu...",
          );
          setStockIntents((prev) => {
            const next = { ...prev };
            delete next[bagId];
            return next;
          });
          void fetchRealBoard();
        } else if (
          res.status === 408 ||
          res.status === 0 ||
          res.status === 502 ||
          res.status === 504 ||
          res.code === "REQUEST_TIMEOUT" ||
          res.code === "NETWORK_ERROR" ||
          res.code === "ADMIN_UNAVAILABLE" ||
          res.code === "GATEWAY_TIMEOUT"
        ) {
          // Uncertain network / gateway failure: preserve key and payload for retry
          setUncertainStockError({ bagId, delta, reason, key: idempotencyKey });
          toast.error(
            "Mất kết nối hoặc phản hồi không chắc chắn (HTTP " +
              (res.status || "Timeout") +
              "). Đã bảo lưu khóa Idempotency, vui lòng bấm thử lại để gửi lại đúng khóa hoặc tải lại tồn kho.",
          );
          void fetchRealBoard();
        } else {
          toast.error(res.message);
          void fetchRealBoard();
        }
      }
    } catch {
      setUncertainStockError({ bagId, delta, reason, key: idempotencyKey });
      toast.error("Lỗi mạng khi điều chỉnh tồn kho. Đang tải lại tồn kho thực tế...");
      void fetchRealBoard();
    } finally {
      setStockAdjustingMap((prev) => ({ ...prev, [bagId]: false }));
    }
  };

  // PR05.4 Real Intake State Transition
  const handleRealIntakeState = async (bagId: string, targetState: "open" | "paused" | "closed") => {
    try {
      const res = await setAdminBagIntake(bagId, targetState);
      if (res.ok) {
        toast.success(`Đã chuyển trạng thái túi sang: ${targetState}`);
        void fetchRealBoard();
      } else {
        toast.error(res.message);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Lỗi khi chuyển trạng thái nhận.");
    }
  };

  // PR05.4 Search exact CBT code via POST /search (body-only)
  const handleSearchCbtCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setSearchCbtError(null);
    setSearchCbtResult(null);

    const clean = searchCbtCode.trim().toUpperCase();
    if (!clean) {
      setSearchCbtError("Vui lòng nhập mã nhận túi CBT (ví dụ: CBT-0123456789AB).");
      return;
    }

    if (!/^CBT-[A-F0-9]{12}$/.test(clean)) {
      setSearchCbtError("Mã không đúng định dạng chuẩn CBT-XXXXXXXXXXXX (12 ký tự hex hoa).");
      return;
    }

    setIsSearchingCbt(true);
    try {
      const res = await searchAdminReservationByCode(clean);
      if (res.ok) {
        if (res.data.reservation) {
          setSearchCbtResult(res.data.reservation);
          toast.success(`Đã tìm thấy đơn đặt chỗ của mã ${clean}!`);
        } else {
          setSearchCbtError(`Không tìm thấy đơn đặt chỗ nào khớp với mã ${clean}.`);
          toast.info("Không tìm thấy đơn hàng.");
        }
      } else {
        setSearchCbtError(res.message);
      }
    } catch (err: unknown) {
      setSearchCbtError(err instanceof Error ? err.message : "Lỗi tìm kiếm đơn.");
    } finally {
      setIsSearchingCbt(false);
    }
  };

  // Verify Pickup Code
  const handleVerifyPickup = (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyError(null);
    setVerifyResult(null);

    const code = pickupCodeInput.trim().toUpperCase();
    if (!code) {
      setVerifyError("Vui lòng nhập mã nhận túi (ví dụ: CBT-1234).");
      return;
    }

    try {
      const delivered = mockMarketplace.verifyPickupCode(code);
      setVerifyResult(delivered);
      refreshData();
      toast.success(`Xác nhận thành công mã ${code}! Đơn đã hoàn tất nhận.`);
      setPickupCodeInput("");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Mã không hợp lệ.";
      setVerifyError(msg);
      toast.error(msg);
    }
  };

  // Create Bag
  const handleCreateBag = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBagTitle.trim()) {
      toast.error("Vui lòng nhập tên túi đồ ăn.");
      return;
    }

    try {
      mockMarketplace.submitBagListing(
        {
          storeId: newBagStore,
          storeName: newBagStore === "str_banh_moi" ? "Tiệm Bánh Mới" : "Bếp Cơm Cô Ba",
          storeAddress: "Quận 1, TP. Hồ Chí Minh",
          storeDistrict: "Quận 1",
          title: newBagTitle.trim(),
          description: `Phần ăn ngẫu nhiên chất lượng từ quán, tiết kiệm ${Math.round(((newBagOrigPrice - newBagRescuePrice) / newBagOrigPrice) * 100)}%.`,
          category: newBagCategory,
          originalPrice: newBagOrigPrice,
          rescuePrice: newBagRescuePrice,
          stock: newBagStock,
          initialStock: newBagStock,
          pickupWindow: "19:00 – 21:00",
          activeDate: new Date().toISOString().slice(0, 10),
          allergens: ["Thông tin tại quán"],
          imageUrl: "/assets/dinner.jpg",
        },
        "admin",
      );

      refreshData();
      setShowAddBag(false);
      setNewBagTitle("");
      toast.success("Đã tạo và đăng túi cứu bữa mới thành công!");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Lỗi khi tạo túi.");
    }
  };

  // Create Campaign
  const handleCreateCampaign = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCampTitle.trim() || !newCampCode.trim()) {
      toast.error("Vui lòng nhập đủ tên và mã chiến dịch.");
      return;
    }

    try {
      mockMarketplace.createCampaign(
        newCampTitle.trim(),
        newCampCode.trim().toUpperCase(),
        newCampLocation.trim() || "Điểm dán công cộng",
        newCampChannel,
      );

      refreshData();
      setShowAddCampaign(false);
      setNewCampTitle("");
      setNewCampCode("");
      toast.success("Đã tạo chiến dịch poster & mã QR mới!");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Lỗi khi tạo chiến dịch.");
    }
  };

  const getSheetSampleRows = (_name: string): Record<string, unknown>[] => {
    if (isRealMode) {
      const summary = realBoard?.summary;
      const boardItems = realBoard?.items ?? [];
      const completedPickups = boardItems.filter((i) => i.pickup.state === "confirmed").length;
      return [
        {
          date_vn: pickupDateFilter || new Date().toISOString().slice(0, 10),
          total_reservations_confirmed: summary?.confirmedReservations ?? 0,
          total_bags_reserved: summary?.reservedQuantity ?? 0,
          total_official_pickups: summary?.officialPickupQuantity ?? 0,
          pending_pickup_reports: summary?.pendingPickupReports ?? 0,
          total_cancelled_reservations: summary?.cancelledReservations ?? 0,
          reconciled_collected_vnd: summary?.reconciledCollectedVnd ?? 0,
          pickup_completion_rate: summary?.confirmedReservations
            ? Math.round((completedPickups / summary.confirmedReservations) * 100) + "%"
            : "0%",
        },
      ];
    }
    return [
      {
        date_vn: new Date().toISOString().slice(0, 10),
        total_bags_published: bags.length,
        total_bags_reserved: reservations.length,
        total_pickups_completed: deliveredCount,
        pickup_completion_rate: reservations.length
          ? Math.round((deliveredCount / reservations.length) * 100) + "%"
          : "0%",
        gross_merchandise_value_gmv: totalGmv,
        code: "POSTER_Q1",
        title: "Poster Quận 1",
        channel: "poster",
        scans_count: 142,
        reservations_count: 28,
        conversion_rate: "19.7%",
      },
    ];
  };

  // Download CSV for Google Sheets
  const handleDownloadSheetCsv = (sheetName: string) => {
    const csvContent = generateSheetCsvPreview(sheetName, getSheetSampleRows(sheetName));
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `CBT_${sheetName}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Đã xuất file CSV cho bảng ${sheetName}`);
  };

  // PR05.3: Store PIN Operations
  const handleOpenRotatePinModal = (store: { id: string; name: string }) => {
    setPinModalStore(store);
    setPinExpirationDays(30);
    setHasCopiedPin(false);
  };

  const handleExecuteRotatePin = async () => {
    if (!pinModalStore) return;
    setIsRotatingPin(true);
    const expDate = new Date(Date.now() + pinExpirationDays * 24 * 60 * 60 * 1000);

    try {
      const res = await rotateStorePin(pinModalStore.id, expDate.toISOString());
      if (res.ok) {
        setIssuedPinData({
          pin: res.data.pin,
          version: res.data.version,
          expiresAt: res.data.expiresAt,
          storeName: pinModalStore.name,
        });
        setPinModalStore(null);
        toast.success(`Đã phát hành mã PIN mới cho ${pinModalStore.name}!`);
      } else {
        toast.error(res.message);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Lỗi khi phát hành PIN.");
    } finally {
      setIsRotatingPin(false);
    }
  };

  const handleCopyIssuedPin = async () => {
    if (!issuedPinData?.pin) return;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(issuedPinData.pin);
      }
      setHasCopiedPin(true);
      toast.success("Đã sao chép mã PIN vào bộ nhớ tạm!");
    } catch {
      toast.error("Không thể tự động sao chép. Vui lòng ghi lại mã bằng tay.");
    }
  };

  const handleCloseIssuedPinModal = () => {
    // Crucial: Clear plaintext PIN from state immediately upon closing
    setIssuedPinData(null);
    setHasCopiedPin(false);
  };

  const handleExecuteRevokePin = async () => {
    if (!revokeModalStore) return;
    setIsRevokingPin(true);

    try {
      const res = await revokeStorePin(revokeModalStore.id);
      if (res.ok) {
        toast.success(`Đã thu hồi Store PIN của ${revokeModalStore.name} thành công.`);
        setRevokeModalStore(null);
      } else {
        toast.error(res.message);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Lỗi khi thu hồi PIN.");
    } finally {
      setIsRevokingPin(false);
    }
  };

  // Metrics
  const totalBagsPublished = bags.length;
  const totalStockAvailable = bags.reduce((acc, b) => acc + b.stock, 0);
  const totalReservations = reservations.length;
  const deliveredCount = reservations.filter((r) => r.status === "delivered").length;
  const pendingCount = reservations.filter((r) => r.status === "reserved").length;
  const totalGmv = reservations.reduce((acc, r) => acc + r.grossAmount, 0);

  const navItems: {
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ size?: number; className?: string }>;
  }[] = [
    { id: "overview", label: "Tổng quan", icon: BarChart3 },
    { id: "stores", label: "Cửa hàng đối tác", icon: Store },
    { id: "bags", label: "Túi hôm nay", icon: ShoppingBag },
    { id: "reservations", label: "Đơn giữ túi", icon: Clock },
    { id: "verify_pickup", label: "Xác nhận nhận món", icon: QrCode },
    { id: "customers", label: "Khách hàng & Khảo sát", icon: Users },
    { id: "campaigns", label: "Chiến dịch & Poster QR", icon: Share2 },
    { id: "notifications", label: "Thông báo (Waitlist)", icon: Bell },
    { id: "reviews", label: "Đánh giá chất lượng", icon: Star },
    { id: "referrals", label: "Chương trình giới thiệu", icon: Sparkles },
    { id: "analytics", label: "Phân tích sự kiện", icon: Layers },
    { id: "sheets_export", label: "Xuất dữ liệu 10 Sheets", icon: FileSpreadsheet },
  ];

  return (
    <div className="min-h-screen bg-stone-100 text-stone-900 flex flex-col">
      {/* Top Header */}
      <header className="sticky top-0 z-40 bg-[#173F35] text-white h-16 px-4 md:px-6 flex items-center justify-between shadow-md">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="md:hidden w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center text-white hover:bg-white/20"
            aria-label="Toggle menu"
          >
            {sidebarOpen ? <X size={20} /> : <Menu size={20} />}
          </button>

          <Link to="/admin" className="flex items-center gap-2 font-serif font-bold text-lg">
            <span className="w-8 h-8 rounded-lg bg-[#F26A3D] text-white flex items-center justify-center shadow-xs">
              <Leaf size={16} />
            </span>
            <span>Vừa Ngon Vừa Hời · Admin</span>
          </Link>

          <span className="hidden lg:inline-flex text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/10 text-emerald-200">
            Trung tâm điều hành
          </span>
        </div>

        <div className="flex items-center gap-4 text-xs">
          <div className="hidden sm:flex items-center gap-2 text-emerald-200 font-mono">
            <Clock3 size={14} />
            <span>{vietnamTime || "Asia/Ho_Chi_Minh"}</span>
          </div>

          <div className="h-4 w-px bg-white/20 hidden sm:block" />

          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-full bg-emerald-700 border border-emerald-500 text-white flex items-center justify-center font-bold text-xs">
              AD
            </div>
            <span className="hidden md:inline font-semibold">Quản trị viên</span>
          </div>

          <Link
            to="/"
            target="_blank"
            className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition-colors text-xs font-medium text-white"
          >
            <span>Trang khách hàng</span>
            <ArrowRight size={13} />
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600/80 hover:bg-red-600 text-white font-medium text-xs transition-colors cursor-pointer"
            title="Đăng xuất"
          >
            <LogOut size={13} />
            <span className="hidden sm:inline">Đăng xuất</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        {/* Responsive Sidebar */}
        <aside
          className={`fixed md:static inset-y-16 left-0 z-30 w-64 bg-white border-r border-stone-200 flex flex-col transition-transform duration-200 md:translate-x-0 ${
            sidebarOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full"
          }`}
        >
          <div className="p-4 border-b border-stone-100">
            <div className="text-xs font-bold text-stone-500 uppercase tracking-wider">
              Phân hệ điều hành
            </div>
            <div className="text-xs text-stone-700 mt-0.5">Quyền: Quản trị viên (Admin)</div>
          </div>

          <nav className="flex-1 p-2 space-y-1 overflow-y-auto">
            {navItems.filter(item => ["overview", "stores", "bags", "reservations", "verify_pickup"].includes(item.id)).map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setSidebarOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors text-left cursor-pointer ${
                    isActive
                      ? "bg-[#173F35] text-white shadow-xs"
                      : "text-stone-700 hover:bg-stone-100 hover:text-stone-900"
                  }`}
                >
                  <Icon size={16} className={isActive ? "text-[#FBBF24]" : "text-stone-500"} />
                  <span className="flex-1 truncate">{item.label}</span>
                  {item.id === "reservations" && pendingCount > 0 && (
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                        isActive ? "bg-[#F26A3D] text-white" : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {pendingCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="p-3 bg-stone-50 border-t border-stone-200 text-[11px] text-stone-500">
            <div>Vừa Ngon Vừa Hời</div>
            <div className="text-stone-400">Dữ liệu vận hành</div>
          </div>
        </aside>

        {/* Backdrop for mobile sidebar */}
        {sidebarOpen && (
          <div
            className="fixed inset-0 z-20 bg-black/40 md:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* Main Content Area */}
        <main className="flex-1 overflow-y-auto p-4 md:p-8 bg-stone-50">
          <div className="max-w-6xl mx-auto space-y-6">
            {/* Top Operational Banner */}
            {isRealMode ? (
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 text-xs text-emerald-900 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-2xs">
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0 mt-0.5">
                    <CheckCircle2 size={18} />
                  </div>
                  <div>
                    <div className="font-bold text-sm text-[#173F35] flex items-center gap-2">
                      <span>Cổng Quản trị Vận hành Thực tế</span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-200 text-emerald-900 text-[10px] uppercase font-bold tracking-wider">
                        Trực tiếp
                      </span>
                    </div>
                    <p className="text-emerald-800 text-xs mt-0.5 leading-relaxed">
                      Dữ liệu đơn giữ chỗ, số túi, đối soát nhận món và tiền thu tại quầy được đồng bộ trực tiếp từ hệ thống vận hành. Mọi thao tác đối soát đều lưu vết kiểm toán đầy đủ.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                  <button
                    type="button"
                    onClick={() => void fetchRealBoard()}
                    disabled={isLoadingBoard}
                    className="px-3 py-1.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-semibold text-xs flex items-center gap-1.5 transition-all shadow-xs cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw size={13} className={isLoadingBoard ? "animate-spin" : ""} />
                    <span>{isLoadingBoard ? "Đang tải..." : "Làm mới bảng"}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-900 flex items-start justify-between gap-4">
                <div className="flex items-start gap-2.5">
                  <Info size={18} className="text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Môi trường Kiểm thử Thị trường (Track A - Mô phỏng): </span>
                    Tất cả giao dịch, túi đồ ăn và mã nhận là dữ liệu thử nghiệm nội bộ phục vụ xác
                    thực hành vi khách hàng. Không có giao dịch thanh toán trực tuyến hoặc giải ngân
                    thật.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={refreshData}
                  className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-200/80 hover:bg-amber-200 font-semibold text-amber-900 text-xs transition-colors cursor-pointer"
                >
                  Làm mới dữ liệu
                </button>
              </div>
            )}

            {boardError && isRealMode && (
              <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-xs text-rose-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <AlertCircle size={16} className="text-rose-600 shrink-0" />
                  <span>{boardError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void fetchRealBoard()}
                  className="px-3 py-1 rounded-lg bg-rose-200 hover:bg-rose-300 font-bold text-rose-900 cursor-pointer"
                >
                  Thử lại
                </button>
              </div>
            )}

            {/* ===================================================================
                MODULE 1: OVERVIEW
                =================================================================== */}
            {activeTab === "overview" && (
              <div className="space-y-6">
                <div>
                  <h1 className="font-serif text-2xl md:text-3xl font-bold text-[#173F35]">
                    {isRealMode ? "Tổng quan vận hành hôm nay" : "Tổng quan Vận hành hôm nay"}
                  </h1>
                  <p className="text-stone-600 text-xs mt-1">
                    {isRealMode
                      ? "Tổng hợp số lượng đơn giữ chỗ, giao nhận tại quầy và tình trạng đối soát trong ngày."
                      : "Chỉ số thực tế về lượt giữ chỗ, số túi cứu bữa và hiệu quả chiến dịch."}
                  </p>
                </div>

                {/* KPI Cards */}
                {isRealMode ? (
                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
                    <div className="bg-white p-5 rounded-2xl border border-stone-200 shadow-2xs">
                      <div className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                        Tổng đơn xác nhận
                      </div>
                      <div className="font-serif text-3xl font-bold text-[#173F35] mt-2">
                        {realBoard?.summary.confirmedReservations ?? 0} đơn
                      </div>
                      <div className="text-xs text-stone-500 mt-1">
                        Dữ liệu hệ thống xác nhận
                      </div>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-stone-200 shadow-2xs">
                      <div className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                        Số lượng túi đã giữ
                      </div>
                      <div className="font-serif text-3xl font-bold text-[#F26A3D] mt-2">
                        {realBoard?.summary.reservedQuantity ?? 0} phần
                      </div>
                      <div className="text-xs text-stone-500 mt-1">
                        Tổng số lượng khách cam kết nhận
                      </div>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-stone-200 shadow-2xs">
                      <div className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                        Chờ quầy đối soát báo cáo
                      </div>
                      <div className={`font-serif text-3xl font-bold mt-2 ${
                        (realBoard?.summary.pendingPickupReports ?? 0) > 0 ? "text-amber-600" : "text-stone-700"
                      }`}>
                        {realBoard?.summary.pendingPickupReports ?? 0} đơn
                      </div>
                      <div className="text-xs text-stone-500 mt-1">
                        Chưa ghi nhận đối soát quầy
                      </div>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-stone-200 shadow-2xs">
                      <div className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                        Đã nhận món thực tế
                      </div>
                      <div className="font-serif text-3xl font-bold text-emerald-700 mt-2">
                        {realBoard?.summary.officialPickupQuantity ?? 0} phần
                      </div>
                      <div className="text-xs text-stone-500 mt-1">
                        Đối soát hoàn tất giao cho khách
                      </div>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-stone-200 shadow-2xs">
                      <div className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                        Đơn đã hủy / hết hạn
                      </div>
                      <div className="font-serif text-3xl font-bold text-stone-600 mt-2">
                        {realBoard?.summary.cancelledReservations ?? 0} đơn
                      </div>
                      <div className="text-xs text-stone-500 mt-1">
                        Khách hủy hoặc quá khung giờ
                      </div>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-stone-200 shadow-2xs">
                      <div className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                        Doanh số thu tại quầy của quán
                      </div>
                      <div className="font-serif text-2xl font-bold text-[#173F35] mt-2">
                        {formatPrice(realBoard?.summary.reconciledCollectedVnd ?? 0)}
                      </div>
                      <div className="text-[11px] text-amber-800 mt-1 font-medium">
                        *Tiền cửa hàng thực thu · Không tính vào doanh thu nền tảng
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white p-5 rounded-2xl border border-stone-200 shadow-2xs">
                      <div className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                        Tổng túi đăng hôm nay
                      </div>
                      <div className="font-serif text-3xl font-bold text-[#173F35] mt-2">
                        {totalBagsPublished} túi
                      </div>
                      <div className="text-xs text-emerald-700 mt-1 flex items-center gap-1">
                        <CheckCircle2 size={13} />
                        <span>{totalStockAvailable} phần còn nhận được</span>
                      </div>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-stone-200 shadow-2xs">
                      <div className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                        Lượt giữ túi hôm nay
                      </div>
                      <div className="font-serif text-3xl font-bold text-[#F26A3D] mt-2">
                        {totalReservations} lượt
                      </div>
                      <div className="text-xs text-stone-500 mt-1">
                        {pendingCount} đang chờ · {deliveredCount} đã nhận
                      </div>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-stone-200 shadow-2xs">
                      <div className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                        Đã hoàn tất tại quầy
                      </div>
                      <div className="font-serif text-3xl font-bold text-emerald-700 mt-2">
                        {deliveredCount} đơn
                      </div>
                      <div className="text-xs text-stone-500 mt-1">
                        Tỷ lệ hoàn thành:{" "}
                        {totalReservations > 0
                          ? Math.round((deliveredCount / totalReservations) * 100)
                          : 0}
                        %
                      </div>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-stone-200 shadow-2xs">
                      <div className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                        Doanh số thử nghiệm (GMV)
                      </div>
                      <div className="font-serif text-2xl font-bold text-[#173F35] mt-2">
                        {formatPrice(totalGmv)}
                      </div>
                      <div className="text-[11px] text-amber-700 mt-1 font-medium">
                        *Số liệu mô phỏng quy mô
                      </div>
                    </div>
                  </div>
                )}

                {/* Quick Actions */}
                <div className="bg-white p-6 rounded-2xl border border-stone-200 space-y-4">
                  <div className="font-serif text-lg font-bold text-[#173F35]">
                    Thao tác nhanh cho Admin
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => setActiveTab("reservations")}
                      className="px-4 py-2.5 rounded-xl bg-[#F26A3D] text-white font-bold text-xs flex items-center gap-2 hover:bg-[#d8582d] transition-colors shadow-xs cursor-pointer"
                    >
                      <Clock size={15} />
                      <span>{isRealMode ? "Quản lý Đơn & Đối soát (Board)" : "Danh sách đơn giữ túi"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (isRealMode) {
                          setShowCreateStoreModal(true);
                        } else {
                          setActiveTab("bags");
                          setShowAddBag(true);
                        }
                      }}
                      className="px-4 py-2.5 rounded-xl bg-[#173F35] text-white font-bold text-xs flex items-center gap-2 hover:bg-[#123129] transition-colors shadow-xs cursor-pointer"
                    >
                      <Plus size={15} />
                      <span>{isRealMode ? "Thêm Cửa hàng Đối tác mới" : "Đăng túi cứu bữa mới"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("verify_pickup")}
                      className="px-4 py-2.5 rounded-xl border border-[#173F35] text-[#173F35] font-bold text-xs flex items-center gap-2 hover:bg-stone-50 transition-colors cursor-pointer"
                    >
                      <QrCode size={15} />
                      <span>Đối soát / Tra cứu mã CBT</span>
                    </button>

                  </div>
                </div>
              </div>
            )}

            {/* ===================================================================
                MODULE 2: STORES & STORE PIN (PR05.3 CANONICAL)
                =================================================================== */}
            {(activeTab === "stores" || activeTab === "bags") && (
              <AdminInventory section={activeTab} onRotate={handleOpenRotatePinModal}
                onRevoke={store => setRevokeModalStore(store)} />
            )}

            {activeTab === "reservations" && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div>
                    <h1 className="font-serif text-2xl md:text-3xl font-bold text-[#173F35]">
                      {isRealMode ? "Bảng Đơn Giữ Túi & Đối Soát (Board)" : "Danh sách Đơn Giữ Túi"}
                    </h1>
                    <p className="text-stone-600 text-xs mt-1">
                      {isRealMode
                        ? "Theo dõi toàn bộ đơn giữ chỗ theo ngày nhận, đối soát quầy và trạng thái thanh toán từ backend."
                        : "Toàn bộ lượt đặt chỗ của khách hàng và trạng thái nhận tại quầy (mô phỏng)."}
                    </p>
                  </div>

                  {isRealMode ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void fetchRealBoard()}
                        disabled={isLoadingBoard}
                        className="px-3 py-2 rounded-xl bg-emerald-800 text-white font-bold text-xs flex items-center gap-1.5 hover:bg-emerald-900 transition-colors cursor-pointer"
                      >
                        <RefreshCw size={13} className={isLoadingBoard ? "animate-spin" : ""} />
                        <span>Làm mới bảng</span>
                      </button>
                    </div>
                  ) : (
                    <div className="relative w-full sm:w-64">
                      <Search
                        size={15}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"
                      />
                      <input
                        type="search"
                        value={resSearch}
                        onChange={(e) => setResSearch(e.target.value)}
                        placeholder="Tìm theo mã hoặc SĐT..."
                        className="w-full pl-9 pr-3 py-2 rounded-xl border border-stone-300 text-xs bg-white"
                      />
                    </div>
                  )}
                </div>

                {isRealMode ? (
                  <div className="space-y-4">
                    {/* Filters Toolbar */}
                    <div className="bg-white p-4 rounded-2xl border border-stone-200 shadow-2xs space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                        <div>
                          <label className="block font-semibold text-stone-700 mb-1">Ngày nhận túi (pickupDate):</label>
                          <input
                            type="date"
                            value={pickupDateFilter}
                            onChange={(e) => setPickupDateFilter(e.target.value)}
                            className="w-full p-2 rounded-xl border border-stone-300 bg-stone-50 font-mono text-xs"
                          />
                        </div>

                        <div>
                          <label className="block font-semibold text-stone-700 mb-1">Trạng thái đơn:</label>
                          <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value as any)}
                            className="w-full p-2 rounded-xl border border-stone-300 bg-stone-50 text-xs"
                          >
                            <option value="all">Tất cả trạng thái</option>
                            <option value="confirmed">Đã xác nhận (confirmed)</option>
                            <option value="cancelled">Đã hủy (cancelled)</option>
                            <option value="expired">Hết hạn (expired)</option>
                          </select>
                        </div>

                        <div>
                          <label className="block font-semibold text-stone-700 mb-1">Trạng thái đối soát:</label>
                          <select
                            value={reconciliationStateFilter}
                            onChange={(e) => setReconciliationStateFilter(e.target.value as any)}
                            className="w-full p-2 rounded-xl border border-stone-300 bg-stone-50 text-xs"
                          >
                            <option value="all">Tất cả đối soát</option>
                            <option value="pending">Chờ đối soát (pending)</option>
                            <option value="partial">Đối soát 1 phần (partial)</option>
                            <option value="completed">Đối soát hoàn tất (completed)</option>
                          </select>
                        </div>

                        <div className="flex items-end pb-1.5">
                          <label className="flex items-center gap-2 cursor-pointer font-semibold text-stone-700 select-none text-xs">
                            <input
                              type="checkbox"
                              checked={pendingReportsOnly}
                              onChange={(e) => setPendingReportsOnly(e.target.checked)}
                              className="rounded-sm border-stone-300 text-[#173F35] focus:ring-[#173F35] w-4 h-4"
                            />
                            <span>Chỉ đơn chờ đối soát quầy</span>
                          </label>
                        </div>
                      </div>

                      {/* Search exact CBT Code */}
                      <form onSubmit={handleSearchCbtCode} className="pt-2 border-t border-stone-100 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <div className="relative flex-1">
                          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
                          <input
                            type="text"
                            value={searchCbtCode}
                            onChange={(e) => {
                              setSearchCbtCode(e.target.value);
                              if (searchCbtError) setSearchCbtError(null);
                            }}
                            placeholder="Tra cứu chính xác mã CBT (Ví dụ: CBT-0123456789AB)..."
                            className="w-full pl-9 pr-3 py-2 rounded-xl border border-stone-300 text-xs font-mono uppercase bg-stone-50 focus:bg-white"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={isSearchingCbt}
                          className="px-4 py-2 rounded-xl bg-[#173F35] hover:bg-[#123129] text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                        >
                          {isSearchingCbt ? <RefreshCw size={12} className="animate-spin" /> : <Search size={12} />}
                          <span>Tìm mã CBT</span>
                        </button>
                        {searchCbtResult && (
                          <button
                            type="button"
                            onClick={() => {
                              setSearchCbtResult(null);
                              setSearchCbtCode("");
                            }}
                            className="px-3 py-2 rounded-xl border border-stone-200 text-stone-600 hover:bg-stone-50 font-semibold text-xs transition-colors cursor-pointer shrink-0"
                          >
                            Xóa kết quả
                          </button>
                        )}
                      </form>

                      {searchCbtError && (
                        <div className="p-2.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2">
                          <AlertCircle size={14} className="shrink-0" />
                          <span>{searchCbtError}</span>
                        </div>
                      )}

                      {/* Search result card if found */}
                      {searchCbtResult && (
                        <div className="p-4 bg-emerald-50/80 border border-emerald-200 rounded-2xl text-xs space-y-3 animate-in fade-in duration-150">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-emerald-200/60 pb-2">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-sm text-[#173F35] bg-emerald-100 px-2 py-0.5 rounded-md">
                                {searchCbtResult.pickupCode}
                              </span>
                              <span className="font-semibold text-stone-800">{searchCbtResult.bagTitle}</span>
                              <span className="text-stone-500">· {searchCbtResult.storeName}</span>
                            </div>
                            <span className="font-bold text-[#F26A3D] text-sm">
                              {formatPrice(searchCbtResult.committedAmountVnd)} ({searchCbtResult.quantity} phần)
                            </span>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                            <div>
                              <span className="text-stone-500 block">Khung giờ:</span>
                              <span className="font-medium text-stone-800">
                                {new Date(searchCbtResult.pickupStartsAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} – {new Date(searchCbtResult.pickupEndsAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
                              </span>
                            </div>
                            <div>
                              <span className="text-stone-500 block">Báo cáo quầy:</span>
                              <span className="font-semibold">
                                {searchCbtResult.reportedAt ? (
                                  <span className="text-emerald-700">Đã báo giao túi</span>
                                ) : (
                                  <span className="text-stone-500">Chưa báo</span>
                                )}
                              </span>
                            </div>
                            <div>
                              <span className="text-stone-500 block">Đối soát nhận món:</span>
                              <span className={`font-semibold ${
                                searchCbtResult.pickup.state === "confirmed"
                                  ? "text-emerald-700"
                                  : "text-amber-700"
                              }`}>
                                {searchCbtResult.pickup.state === "confirmed" ? "Đã xác nhận" : "Chờ nhận"} (r{searchCbtResult.pickup.revision})
                              </span>
                            </div>
                            <div>
                              <span className="text-stone-500 block">Đối soát tiền mặt:</span>
                              <span className={`font-semibold ${
                                searchCbtResult.payment.state === "reconciled"
                                  ? "text-emerald-700"
                                  : "text-amber-700"
                              }`}>
                                {searchCbtResult.payment.state === "reconciled" ? "Đã thu" : "Chờ thu"}
                                {searchCbtResult.payment.collectedAmountVnd !== null &&
                                  ` (${formatPrice(searchCbtResult.payment.collectedAmountVnd)})`}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setReconcileKind("pickup");
                                setReconcileTarget(searchCbtResult);
                              }}
                              className="px-3 py-1.5 rounded-lg bg-[#173F35] text-white font-bold text-xs hover:bg-[#123129] cursor-pointer"
                            >
                              Đối soát nhận món
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReconcileKind("payment");
                                setReconcileTarget(searchCbtResult);
                              }}
                              className="px-3 py-1.5 rounded-lg bg-[#F26A3D] text-white font-bold text-xs hover:bg-[#d8582d] cursor-pointer"
                            >
                              Đối soát tiền thu
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedDetailId(searchCbtResult.id)}
                              className="px-3 py-1.5 rounded-lg border border-stone-300 text-stone-700 font-semibold text-xs hover:bg-white cursor-pointer"
                            >
                              Xem chi tiết & Lịch sử
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Authoritative Table */}
                    <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-2xs">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-stone-50 border-b border-stone-200 font-bold text-stone-600 uppercase tracking-wider">
                            <tr>
                              <th className="p-3.5 pl-5">Mã CBT (Code)</th>
                              <th className="p-3.5">Túi & Quán</th>
                              <th className="p-3.5">SL & Tiền</th>
                              <th className="p-3.5">Báo cáo quầy</th>
                              <th className="p-3.5">Đối soát Nhận</th>
                              <th className="p-3.5">Đối soát Tiền</th>
                              <th className="p-3.5">Tổng trạng thái</th>
                              <th className="p-3.5 pr-5 text-right">Thao tác</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100">
                            {isLoadingBoard ? (
                              <tr>
                                <td colSpan={8} className="p-8 text-center text-stone-500">
                                  <div className="flex items-center justify-center gap-2">
                                    <RefreshCw size={16} className="animate-spin text-stone-400" />
                                    <span>Đang đồng bộ dữ liệu thực tế từ cơ sở dữ liệu...</span>
                                  </div>
                                </td>
                              </tr>
                            ) : !realBoard || realBoard.items.length === 0 ? (
                              <tr>
                                <td colSpan={8} className="p-8 text-center text-stone-400">
                                  Không có đơn giữ túi nào phù hợp với bộ lọc hiện tại.
                                </td>
                              </tr>
                            ) : (
                              realBoard.items.map((r) => (
                                <tr key={r.id} className="hover:bg-stone-50/80 transition-colors">
                                  <td className="p-3.5 pl-5 font-mono font-bold text-[#173F35] text-xs">
                                    <button
                                      type="button"
                                      onClick={() => setSelectedDetailId(r.id)}
                                      className="underline hover:text-emerald-700 cursor-pointer font-bold"
                                      title="Nhấp để xem chi tiết đầy đủ và lịch sử kiểm toán"
                                    >
                                      {r.pickupCode}
                                    </button>
                                  </td>
                                  <td className="p-3.5">
                                    <div className="font-semibold text-stone-800">{r.bagTitle}</div>
                                    <div className="text-[11px] text-stone-500">{r.storeName}</div>
                                  </td>
                                  <td className="p-3.5">
                                    <div className="font-bold text-stone-900">{r.quantity} phần</div>
                                    <div className="text-[11px] text-[#F26A3D] font-semibold">{formatPrice(r.committedAmountVnd)}</div>
                                  </td>
                                  <td className="p-3.5">
                                    {r.reportedAt ? (
                                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                        Đã báo nhận
                                      </span>
                                    ) : (
                                      <span className="px-2 py-0.5 rounded-full bg-stone-100 text-stone-500 text-[10px]">
                                        Chưa báo
                                      </span>
                                    )}
                                  </td>
                                  <td className="p-3.5">
                                    {r.pickup.state === "confirmed" ? (
                                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                        Đã nhận (r{r.pickup.revision})
                                      </span>
                                    ) : (
                                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                                        Chờ nhận
                                      </span>
                                    )}
                                  </td>
                                  <td className="p-3.5">
                                    {r.payment.state === "reconciled" ? (
                                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                        Đã thu {r.payment.collectedAmountVnd !== null ? formatPrice(r.payment.collectedAmountVnd) : ""} (r{r.payment.revision})
                                      </span>
                                    ) : (
                                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                                        Chờ thu
                                      </span>
                                    )}
                                  </td>
                                  <td className="p-3.5">
                                    {r.reconciliationState === "completed" ? (
                                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-300 text-[10px] font-bold">
                                        Hoàn tất
                                      </span>
                                    ) : r.reconciliationState === "partial" ? (
                                      <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-300 text-[10px] font-bold">
                                        1 phần
                                      </span>
                                    ) : (
                                      <span className="px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 border border-stone-200 text-[10px]">
                                        Chờ xử lý
                                      </span>
                                    )}
                                  </td>
                                  <td className="p-3.5 pr-5 text-right">
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setReconcileKind("pickup");
                                          setReconcileTarget(r);
                                        }}
                                        className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-[11px] border border-emerald-200 transition-colors cursor-pointer"
                                        title="Đối soát nhận món"
                                      >
                                        Nhận
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setReconcileKind("payment");
                                          setReconcileTarget(r);
                                        }}
                                        className="px-2 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 text-orange-800 font-bold text-[11px] border border-orange-200 transition-colors cursor-pointer"
                                        title="Đối soát tiền mặt"
                                      >
                                        Tiền
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setSelectedDetailId(r.id)}
                                        className="px-2 py-1 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100 font-semibold text-[11px] transition-colors cursor-pointer"
                                        title="Xem chi tiết & Lịch sử"
                                      >
                                        Chi tiết
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-2xs">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-stone-50 border-b border-stone-200 font-bold text-stone-600 uppercase tracking-wider">
                          <tr>
                            <th className="p-3.5 pl-5">Mã nhận (Code)</th>
                            <th className="p-3.5">Túi & Quán</th>
                            <th className="p-3.5">Khách hàng</th>
                            <th className="p-3.5">Giờ nhận</th>
                            <th className="p-3.5">Số tiền thu</th>
                            <th className="p-3.5">Trạng thái</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100">
                          {reservations
                            .filter(
                              (r) =>
                                r.pickupCode.toLowerCase().includes(resSearch.toLowerCase()) ||
                                r.customerPhone.includes(resSearch),
                            )
                            .map((r) => (
                              <tr key={r.id} className="hover:bg-stone-50/80 transition-colors">
                                <td className="p-3.5 pl-5 font-mono font-bold text-[#173F35] text-sm">
                                  {r.pickupCode}
                                </td>
                                <td className="p-3.5">
                                  <div className="font-semibold text-stone-800">{r.bagTitle}</div>
                                  <div className="text-[11px] text-stone-500">{r.storeName}</div>
                                </td>
                                <td className="p-3.5 font-mono text-stone-700">
                                  {r.customerPhone.replace(/(\d{3})\d{4}(\d{3})/, "$1****$2")}
                                </td>
                                <td className="p-3.5 text-stone-600">{r.pickupWindow}</td>
                                <td className="p-3.5 font-bold text-[#F26A3D]">
                                  {formatPrice(r.grossAmount)}
                                </td>
                                <td className="p-3.5">
                                  {r.status === "delivered" ? (
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                      Đã nhận món
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                                      Đang giữ chỗ
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ===================================================================
                MODULE 5: VERIFY PICKUP & RECONCILIATION
                =================================================================== */}
            {activeTab === "verify_pickup" && (
              <div className="space-y-6 max-w-xl mx-auto">
                <div className="text-center">
                  <h1 className="font-serif text-2xl md:text-3xl font-bold text-[#173F35]">
                    {isRealMode ? "Tra cứu & Đối soát Mã Nhận Túi" : "Xác nhận Nhận món tại Quầy"}
                  </h1>
                  <p className="text-stone-600 text-xs mt-1">
                    {isRealMode
                      ? "Nhập mã nhận dạng CBT (12 ký tự hex hoa) để kiểm tra trạng thái và mở đối soát chính thức (Nhận món / Tiền mặt)."
                      : "Nhập mã nhận dạng CBT-XXXX khách cung cấp để hoàn tất đơn và giải phóng giữ chỗ."}
                  </p>
                </div>

                <div className="bg-white p-6 md:p-8 rounded-3xl border border-stone-200 shadow-sm space-y-6">
                  {isRealMode ? (
                    <form onSubmit={handleSearchCbtCode} className="space-y-4">
                      <div>
                        <label
                          htmlFor="pickup-code-input"
                          className="block text-xs font-semibold text-stone-700 mb-1.5"
                        >
                          Mã nhận dạng Dinner Ticket (CBT-XXXXXXXXXXXX) *
                        </label>
                        <input
                          id="pickup-code-input"
                          type="text"
                          value={searchCbtCode}
                          onChange={(e) => {
                            setSearchCbtCode(e.target.value);
                            if (searchCbtError) setSearchCbtError(null);
                          }}
                          placeholder="CBT-0123456789AB"
                          className="w-full px-4 py-3.5 rounded-2xl border-2 border-stone-300 font-mono text-xl font-bold text-center uppercase tracking-widest focus:border-[#173F35] outline-hidden"
                        />
                      </div>

                      {searchCbtError && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2">
                          <AlertCircle size={16} />
                          <span>{searchCbtError}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={isSearchingCbt}
                        className="w-full py-3.5 rounded-2xl bg-[#173F35] hover:bg-[#123129] text-white font-bold text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        {isSearchingCbt ? <RefreshCw size={18} className="animate-spin" /> : <Search size={18} />}
                        <span>Tra cứu thông tin đơn từ Backend</span>
                      </button>

                      {/* Search Result in Module 5 */}
                      {searchCbtResult && (
                        <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs space-y-3 animate-in fade-in duration-200">
                          <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
                            <CheckCircle2 size={18} />
                            <span>Đã tìm thấy đơn đặt chỗ của mã {searchCbtResult.pickupCode}</span>
                          </div>
                          <div className="text-stone-700 pt-2 border-t border-emerald-200 space-y-1.5">
                            <div><b>Túi:</b> {searchCbtResult.bagTitle} ({searchCbtResult.quantity} phần)</div>
                            <div><b>Quán:</b> {searchCbtResult.storeName}</div>
                            <div><b>Khung giờ nhận:</b> {new Date(searchCbtResult.pickupStartsAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} – {new Date(searchCbtResult.pickupEndsAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} ({searchCbtResult.pickupDate})</div>
                            <div><b>Số tiền phải thu:</b> <span className="font-bold text-[#F26A3D]">{formatPrice(searchCbtResult.committedAmountVnd)}</span></div>
                            <div><b>Báo cáo quầy:</b> {searchCbtResult.reportedAt ? "Đã có báo cáo giao túi từ quán" : "Chưa có báo cáo từ quán"}</div>
                            <div><b>Đối soát nhận:</b> {searchCbtResult.pickup.state === "confirmed" ? "Đã xác nhận" : "Chờ nhận"} (r{searchCbtResult.pickup.revision})</div>
                            <div><b>Đối soát tiền:</b> {searchCbtResult.payment.state === "reconciled" ? "Đã thu tiền" : "Chờ thu"} (r{searchCbtResult.payment.revision})</div>
                          </div>

                          <div className="flex flex-col gap-2 pt-2">
                            <button
                              type="button"
                              onClick={() => {
                                setReconcileKind("pickup");
                                setReconcileTarget(searchCbtResult);
                              }}
                              className="w-full py-2.5 rounded-xl bg-[#173F35] text-white font-bold text-xs hover:bg-[#123129] cursor-pointer"
                            >
                              Thực hiện Đối soát Nhận món
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReconcileKind("payment");
                                setReconcileTarget(searchCbtResult);
                              }}
                              className="w-full py-2.5 rounded-xl bg-[#F26A3D] text-white font-bold text-xs hover:bg-[#d8582d] cursor-pointer"
                            >
                              Thực hiện Đối soát Tiền mặt
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedDetailId(searchCbtResult.id)}
                              className="w-full py-2 rounded-xl border border-stone-300 text-stone-700 font-semibold text-xs hover:bg-stone-50 cursor-pointer"
                            >
                              Xem toàn bộ Lịch sử Kiểm toán
                            </button>
                          </div>
                        </div>
                      )}
                    </form>
                  ) : (
                    <form onSubmit={handleVerifyPickup} className="space-y-4">
                      <div>
                        <label
                          htmlFor="pickup-code-input"
                          className="block text-xs font-semibold text-stone-700 mb-1.5"
                        >
                          Mã nhận dạng (Pickup Code) *
                        </label>
                        <input
                          id="pickup-code-input"
                          type="text"
                          value={pickupCodeInput}
                          onChange={(e) => {
                            setPickupCodeInput(e.target.value);
                            if (verifyError) setVerifyError(null);
                          }}
                          placeholder="Ví dụ: CBT-1234"
                          className="w-full px-4 py-3.5 rounded-2xl border-2 border-stone-300 font-mono text-xl font-bold text-center uppercase tracking-widest focus:border-[#173F35] outline-hidden"
                        />
                      </div>

                      {verifyError && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2">
                          <AlertCircle size={16} />
                          <span>{verifyError}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        className="w-full py-3.5 rounded-2xl bg-[#F26A3D] hover:bg-[#d8582d] text-white font-bold text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <CheckCircle2 size={18} />
                        <span>Xác nhận hoàn tất nhận túi</span>
                      </button>

                      {/* Verification Success Result */}
                      {verifyResult && (
                        <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs space-y-2 animate-in fade-in duration-200">
                          <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
                            <CheckCircle2 size={18} />
                            <span>Mã hợp lệ! Đã xác nhận trao túi cho khách</span>
                          </div>
                          <div className="text-stone-700 pt-2 border-t border-emerald-200 space-y-1">
                            <div>
                              <b>Túi:</b> {verifyResult.bagTitle}
                            </div>
                            <div>
                              <b>Quán:</b> {verifyResult.storeName}
                            </div>
                            <div>
                              <b>Khách:</b>{" "}
                              {verifyResult.customerPhone.replace(/(\d{3})\d{4}(\d{3})/, "$1****$2")}
                            </div>
                            <div>
                              <b>Thu tại quầy:</b> {formatPrice(verifyResult.grossAmount)}
                            </div>
                          </div>
                        </div>
                      )}
                    </form>
                  )}
                </div>
              </div>
            )}

            {/* ===================================================================
                MODULE 6: CUSTOMERS & ONBOARDING SURVEY
                =================================================================== */}
            {activeTab === "customers" && (
              <div className="space-y-6">
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="font-serif text-2xl md:text-3xl font-bold text-[#173F35]">
                      Khách hàng & Khảo sát Tiếp cận
                    </h1>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold border border-amber-200">
                      MÔ PHỎNG (MOCK)
                    </span>
                  </div>
                  <p className="text-stone-600 text-xs mt-1">
                    Dữ liệu 2 câu hỏi khảo sát giúp xác minh nguồn tiếp cận thực tế của từng khách.
                  </p>
                </div>

                <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-2xs">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-stone-50 border-b border-stone-200 font-bold text-stone-600 uppercase tracking-wider">
                        <tr>
                          <th className="p-3.5 pl-5">Số điện thoại (Masked)</th>
                          <th className="p-3.5">Nguồn biết đến</th>
                          <th className="p-3.5">Quen thành viên CBT</th>
                          <th className="p-3.5">Mã giới thiệu cá nhân</th>
                          <th className="p-3.5">Thời gian đăng ký</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {customers.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="p-6 text-center text-stone-400">
                              Chưa có khách hàng nào hoàn tất khảo sát trong phiên này.
                            </td>
                          </tr>
                        ) : (
                          customers.map((c) => (
                            <tr key={c.id} className="hover:bg-stone-50/80 transition-colors">
                              <td className="p-3.5 pl-5 font-mono font-semibold">
                                {c.phone.replace(/(\d{3})\d{4}(\d{3})/, "$1****$2")}
                              </td>
                              <td className="p-3.5 capitalize">
                                {c.survey.acquisitionSource.replace("_", " ")}
                              </td>
                              <td className="p-3.5">
                                {c.survey.knowsTeamMember ? (
                                  <span className="text-emerald-700 font-bold">
                                    Có{" "}
                                    {c.survey.teamMemberName ? `(${c.survey.teamMemberName})` : ""}
                                  </span>
                                ) : (
                                  <span className="text-stone-400">Không</span>
                                )}
                              </td>
                              <td className="p-3.5 font-mono text-[#F26A3D] font-bold">
                                {c.personalReferralCode}
                              </td>
                              <td className="p-3.5 text-stone-500">
                                {new Date(c.registeredAt).toLocaleDateString("vi-VN")}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* ===================================================================
                MODULE 7: CAMPAIGNS & POSTER QR
                =================================================================== */}
            {activeTab === "campaigns" && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <h1 className="font-serif text-2xl md:text-3xl font-bold text-[#173F35]">
                        Chiến dịch & Điểm dán Poster QR
                      </h1>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold border border-amber-200">
                        MÔ PHỎNG (MOCK)
                      </span>
                    </div>
                    <p className="text-stone-600 text-xs mt-1">
                      Mỗi poster hoặc kênh CLB có đường link và mã QR riêng để đo lường chuyển đổi.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAddCampaign(!showAddCampaign)}
                    className="px-4 py-2.5 rounded-xl bg-[#173F35] text-white font-bold text-xs flex items-center gap-2 hover:bg-[#123129] transition-colors"
                  >
                    <Plus size={15} />
                    <span>Tạo poster / QR mới</span>
                  </button>
                </div>

                {/* Add Campaign Form */}
                {showAddCampaign && (
                  <form
                    onSubmit={handleCreateCampaign}
                    className="bg-white p-6 rounded-2xl border-2 border-[#173F35]/20 shadow-sm space-y-4 animate-in fade-in duration-200"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="font-serif font-bold text-lg text-[#173F35]">
                        Tạo chiến dịch điểm dán mới
                      </h3>
                      <button
                        type="button"
                        onClick={() => setShowAddCampaign(false)}
                        className="text-stone-400 hover:text-stone-700"
                      >
                        <X size={18} />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                      <div>
                        <label className="block font-semibold text-stone-700 mb-1">
                          Tên điểm dán / Kênh
                        </label>
                        <input
                          type="text"
                          required
                          value={newCampTitle}
                          onChange={(e) => setNewCampTitle(e.target.value)}
                          placeholder="Ví dụ: Poster Trạm Xe Buýt ĐH Bách Khoa"
                          className="w-full p-2.5 rounded-xl border border-stone-300"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-stone-700 mb-1">
                          Mã chiến dịch (UTM Code)
                        </label>
                        <input
                          type="text"
                          required
                          value={newCampCode}
                          onChange={(e) => setNewCampCode(e.target.value)}
                          placeholder="POSTER_BK_Q10"
                          className="w-full p-2.5 rounded-xl border border-stone-300 uppercase"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-stone-700 mb-1">
                          Vị trí dán
                        </label>
                        <input
                          type="text"
                          value={newCampLocation}
                          onChange={(e) => setNewCampLocation(e.target.value)}
                          placeholder="Cổng 1, Lý Thường Kiệt, Q.10"
                          className="w-full p-2.5 rounded-xl border border-stone-300"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-stone-700 mb-1">Kênh</label>
                        <select
                          value={newCampChannel}
                          onChange={(e) =>
                            setNewCampChannel(e.target.value as PosterCampaign["channel"])
                          }
                          className="w-full p-2.5 rounded-xl border border-stone-300"
                        >
                          <option value="poster">Poster dán cột / trạm</option>
                          <option value="club">Câu lạc bộ sinh viên</option>
                          <option value="social">Mạng xã hội / Online</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setShowAddCampaign(false)}
                        className="px-4 py-2 rounded-xl border border-stone-200 text-stone-600 text-xs font-semibold"
                      >
                        Hủy
                      </button>
                      <button
                        type="submit"
                        className="px-5 py-2 rounded-xl bg-[#F26A3D] text-white text-xs font-bold hover:bg-[#d8582d]"
                      >
                        Tạo và xuất QR
                      </button>
                    </div>
                  </form>
                )}

                {/* Campaigns List */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {campaigns.map((c) => (
                    <div
                      key={c.id}
                      className="bg-white p-5 rounded-2xl border border-stone-200 shadow-2xs flex gap-4 items-center"
                    >
                      <img
                        src={c.qrUrl}
                        alt={`QR code for ${c.title}`}
                        className="w-24 h-24 rounded-xl border border-stone-200 p-1 shrink-0 bg-white"
                      />
                      <div className="flex-1 min-w-0 text-xs space-y-1">
                        <div className="font-mono font-bold text-[#F26A3D] text-[11px]">
                          {c.code}
                        </div>
                        <h4 className="font-bold text-stone-900 text-sm truncate">{c.title}</h4>
                        <div className="text-stone-500 truncate">{c.location}</div>
                        <div className="pt-2 flex items-center gap-4 text-stone-700">
                          <div>
                            <b>{c.scansCount}</b> quét
                          </div>
                          <div>
                            <b>{c.reservationsCount}</b> đơn
                          </div>
                          <div className="font-semibold text-emerald-700">
                            {c.scansCount > 0
                              ? Math.round((c.reservationsCount / c.scansCount) * 100)
                              : 0}
                            % CVR
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ===================================================================
                MODULE 8: NOTIFICATIONS / WAITLIST
                =================================================================== */}
            {activeTab === "notifications" && (
              <div className="space-y-6">
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="font-serif text-2xl md:text-3xl font-bold text-[#173F35]">
                      Đăng ký Thông báo Hết hàng (Waitlist)
                    </h1>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold border border-amber-200">
                      MÔ PHỎNG (MOCK)
                    </span>
                  </div>
                  <p className="text-stone-600 text-xs mt-1">
                    Khách hàng bấm "Nhận thông báo khi có túi mới" khi món yêu thích đã hết số
                    lượng.
                  </p>
                </div>

                <div className="bg-white p-6 rounded-2xl border border-stone-200 text-xs space-y-3">
                  <div className="font-bold text-[#173F35] text-sm">
                    Túi Chay Thanh Nhẹ (Cơm Chay An Lành) · Đã hết hàng hôm nay
                  </div>
                  <p className="text-stone-600">
                    Hiện có <b>14 khách hàng</b> đã đăng ký nhận thông báo SMS/Zalo khi quán mở bán
                    lại vào 16:30 chiều mai.
                  </p>
                </div>
              </div>
            )}

            {/* ===================================================================
                MODULE 9: REVIEWS
                =================================================================== */}
            {activeTab === "reviews" && (
              <div className="space-y-6">
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="font-serif text-2xl md:text-3xl font-bold text-[#173F35]">
                      Đánh giá Khách hàng sau khi Nhận món
                    </h1>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold border border-amber-200">
                      DỮ LIỆU DEMO
                    </span>
                  </div>
                  <p className="text-stone-600 text-xs mt-1">
                    Minh họa luồng đánh giá xác thực từ khách hàng đã quét mã nhận món tại quầy (dữ
                    liệu mẫu thử nghiệm).
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {[
                    {
                      store: "Tiệm Bánh Mới",
                      stars: 5,
                      comment: "Bánh mì còn giòn, bánh ngọt rất ngon và đóng gói cực sạch sẽ!",
                      phone: "090***4567",
                      time: "Hôm nay 20:15",
                    },
                    {
                      store: "Bếp Cơm Cô Ba",
                      stars: 5,
                      comment: "Phần cơm sườn rất nhiều thịt và canh nóng hổi, rất đáng tiền.",
                      phone: "098***7654",
                      time: "Hôm nay 20:45",
                    },
                    {
                      store: "Cơm Chay An Lành",
                      stars: 4,
                      comment: "Đậu hũ nấm kho vừa vị, hy vọng quán ra thêm nhiều túi hơn.",
                      phone: "091***9876",
                      time: "Hôm qua 19:30",
                    },
                  ].map((r, i) => (
                    <div
                      key={i}
                      className="bg-white p-5 rounded-2xl border border-stone-200 shadow-2xs space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#173F35]">{r.store}</span>
                        <div className="flex text-amber-500">
                          {Array.from({ length: r.stars }).map((_, j) => (
                            <Star key={j} size={14} className="fill-amber-500" />
                          ))}
                        </div>
                      </div>
                      <p className="text-stone-700 italic">"{r.comment}"</p>
                      <div className="text-[11px] text-stone-400 pt-2 border-t border-stone-100 flex justify-between">
                        <span>{r.phone}</span>
                        <span>{r.time}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ===================================================================
                MODULE 10: REFERRALS
                =================================================================== */}
            {activeTab === "referrals" && (
              <div className="space-y-6">
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="font-serif text-2xl md:text-3xl font-bold text-[#173F35]">
                      Chương trình Giới thiệu (Referral Program)
                    </h1>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold border border-amber-200">
                      DỮ LIỆU DEMO
                    </span>
                  </div>
                  <p className="text-stone-600 text-xs mt-1">
                    Theo dõi hệ số lan tỏa (Viral K-factor) và danh sách người dùng tích cực rủ bạn
                    bè (dữ liệu mô phỏng thử nghiệm).
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-center">
                  <div className="bg-white p-5 rounded-2xl border border-stone-200 shadow-2xs">
                    <div className="text-xs text-stone-500 font-semibold uppercase">
                      Mã giới thiệu đã tạo
                    </div>
                    <div className="font-serif text-3xl font-bold text-[#173F35] mt-1">68</div>
                  </div>
                  <div className="bg-white p-5 rounded-2xl border border-stone-200 shadow-2xs">
                    <div className="text-xs text-stone-500 font-semibold uppercase">
                      Bạn bè được mời thành công
                    </div>
                    <div className="font-serif text-3xl font-bold text-[#F26A3D] mt-1">34</div>
                  </div>
                  <div className="bg-white p-5 rounded-2xl border border-stone-200 shadow-2xs">
                    <div className="text-xs text-stone-500 font-semibold uppercase">
                      Hệ số lan tỏa (K-Factor)
                    </div>
                    <div className="font-serif text-3xl font-bold text-emerald-700 mt-1">0.50</div>
                  </div>
                </div>
              </div>
            )}

            {/* ===================================================================
                MODULE 11: ANALYTICS (MEASUREMENT PLAN EVENTS)
                =================================================================== */}
            {activeTab === "analytics" && (
              <div className="space-y-6">
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="font-serif text-2xl md:text-3xl font-bold text-[#173F35]">
                      Phân tích Sự kiện Đo lường (Analytics Events)
                    </h1>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold border border-amber-200">
                      DỮ LIỆU DEMO
                    </span>
                  </div>
                  <p className="text-stone-600 text-xs mt-1">
                    Chuỗi sự kiện hành trình khách hàng theo đúng Measurement Plan, tuyệt đối không
                    chứa thông tin cá nhân (PII; số liệu mô phỏng thử nghiệm).
                  </p>
                </div>

                <div className="bg-white p-6 rounded-2xl border border-stone-200 space-y-4">
                  <div className="font-serif font-bold text-base text-[#173F35]">
                    Phễu chuyển đổi chính (Dữ liệu mẫu)
                  </div>
                  <div className="space-y-3 text-xs">
                    {[
                      { step: "1. Xem trang chủ (page_view)", count: 1820, pct: "100%" },
                      { step: "2. Xem danh mục túi (view_catalog)", count: 1140, pct: "62.6%" },
                      { step: "3. Xem chi tiết túi (view_item)", count: 680, pct: "37.4%" },
                      { step: "4. Bắt đầu giữ túi (reserve_start)", count: 240, pct: "13.2%" },
                      { step: "5. Giữ túi thành công (reserve_success)", count: 184, pct: "10.1%" },
                      { step: "6. Xác nhận nhận món (pickup_verified)", count: 142, pct: "7.8%" },
                    ].map((f, i) => (
                      <div key={i} className="flex items-center gap-3">
                        <span className="w-56 font-medium text-stone-700 truncate">{f.step}</span>
                        <div className="flex-1 bg-stone-100 rounded-full h-3 overflow-hidden">
                          <div
                            className="bg-[#173F35] h-full rounded-full"
                            style={{ width: f.pct }}
                          />
                        </div>
                        <span className="w-16 text-right font-bold text-stone-800">{f.count}</span>
                        <span className="w-14 text-right text-stone-500">{f.pct}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* ===================================================================
                MODULE 12: GOOGLE SHEETS EXPORT (10 SHEETS)
                =================================================================== */}
            {activeTab === "sheets_export" && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div>
                    <h1 className="font-serif text-2xl md:text-3xl font-bold text-[#173F35]">
                      Xuất dữ liệu 10 Bảng tính (CSV UTF-8)
                    </h1>
                    <p className="text-stone-600 text-xs mt-1">
                      Đặc tả xuất định kỳ 00:15 (Asia/Ho_Chi_Minh) phục vụ báo cáo thị trường và đối
                      soát. Xuất file CSV UTF-8 định dạng chuẩn 10 bảng tính (chưa tự động đồng bộ
                      qua Google Sheets API).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownloadSheetCsv(selectedSheet)}
                    className="px-4 py-2.5 rounded-xl bg-emerald-700 text-white font-bold text-xs flex items-center gap-2 hover:bg-emerald-800 transition-colors shadow-xs"
                  >
                    <Download size={15} />
                    <span>Tải CSV UTF-8 ({selectedSheet})</span>
                  </button>
                </div>

                {/* Sheet Tabs */}
                <div className="flex flex-wrap gap-2">
                  {CBT_GOOGLE_SHEETS_SPEC.map((s) => (
                    <button
                      key={s.sheetName}
                      type="button"
                      onClick={() => setSelectedSheet(s.sheetName)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        selectedSheet === s.sheetName
                          ? "bg-[#173F35] text-white shadow-xs"
                          : "bg-white text-stone-600 hover:bg-stone-200 border border-stone-200"
                      }`}
                    >
                      {s.sheetName}
                    </button>
                  ))}
                </div>

                {/* Sheet Preview */}
                <div className="bg-white p-6 rounded-2xl border border-stone-200 shadow-2xs space-y-4">
                  <div className="flex items-center justify-between text-xs">
                    <div>
                      <span className="font-bold text-[#173F35] text-sm">
                        Bảng tính: {selectedSheet}
                      </span>
                      <p className="text-stone-500 mt-0.5">
                        {
                          CBT_GOOGLE_SHEETS_SPEC.find((s) => s.sheetName === selectedSheet)
                            ?.description
                        }
                      </p>
                    </div>
                    <span className="font-mono text-stone-400">Định dạng UTF-8 BOM CSV</span>
                  </div>

                  <div className="bg-stone-900 text-emerald-400 font-mono text-xs p-4 rounded-xl overflow-x-auto max-h-80 leading-relaxed">
                    <pre>
                      {generateSheetCsvPreview(selectedSheet, getSheetSampleRows(selectedSheet))}
                    </pre>
                  </div>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* ===================================================================
          PR05.4 REAL OPERATIONAL MODALS
          =================================================================== */}
      <AdminReservationDetailModal
        reservationId={selectedDetailId}
        isOpen={Boolean(selectedDetailId)}
        onClose={() => setSelectedDetailId(null)}
        onTriggerReconcile={(kind, item) => {
          setReconcileKind(kind);
          setReconcileTarget(item);
        }}
      />
      <AdminReconciliationActionModal
        kind={reconcileKind}
        reservation={reconcileTarget}
        isOpen={Boolean(reconcileKind && reconcileTarget)}
        onClose={() => {
          setReconcileKind(null);
          setReconcileTarget(null);
        }}
        onSuccess={() => void fetchRealBoard()}
      />
      <AdminStoreCreateModal
        isOpen={showCreateStoreModal}
        onClose={() => setShowCreateStoreModal(false)}
        onSuccess={() => void fetchRealBoard()}
      />

      {/* Store PIN Rotate / Issue Modal */}
      {pinModalStore && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md space-y-4 rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2">
                <Key className="h-5 w-5 text-[#173F35]" />
                <h3 className="font-serif text-lg font-bold text-[#173F35]">
                  Phát hành mã PIN cửa hàng
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPinModalStore(null)}
                className="rounded-lg p-1 text-stone-400 hover:text-stone-700"
                aria-label="Đóng"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3 text-xs text-stone-700">
              <p>
                Phát hành mã PIN 6 chữ số mới cho <strong>{pinModalStore.name}</strong>. Mã PIN cũ
                (nếu có) sẽ hết hiệu lực ngay lập tức.
              </p>
              <label className="block space-y-1 font-semibold">
                <span>Thời hạn hiệu lực (ngày)</span>
                <select
                  value={pinExpirationDays}
                  onChange={(e) => setPinExpirationDays(Number(e.target.value))}
                  className="w-full rounded-xl border border-stone-300 bg-white p-2.5 text-sm"
                >
                  <option value={7}>7 ngày</option>
                  <option value={30}>30 ngày</option>
                  <option value={90}>90 ngày</option>
                </select>
              </label>
            </div>

            <div className="flex justify-end gap-2 border-t border-stone-100 pt-3 text-xs">
              <button
                type="button"
                disabled={isRotatingPin}
                onClick={() => setPinModalStore(null)}
                className="rounded-xl border border-stone-300 px-4 py-2 font-semibold text-stone-700"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isRotatingPin}
                onClick={() => void handleExecuteRotatePin()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#173F35] px-4 py-2 font-bold text-white hover:bg-[#123129] disabled:opacity-50"
              >
                {isRotatingPin ? "Đang phát hành…" : "Xác nhận phát hành PIN"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* One-Time Issued PIN Display Modal */}
      {issuedPinData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md space-y-4 rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl">
            <div className="space-y-1 text-center">
              <h3 className="font-serif text-xl font-bold text-[#173F35]">
                Mã PIN mới cho {issuedPinData.storeName}
              </h3>
              <p className="text-xs text-amber-800">
                Mã PIN chỉ hiển thị một lần duy nhất. Hãy sao chép và gửi an toàn cho quản lý quán.
              </p>
            </div>

            <div className="rounded-2xl border border-[#DED2BE] bg-[#F7F1E5] p-4 text-center">
              <div className="font-mono text-3xl font-bold tracking-[0.35em] text-[#173F35]">
                {issuedPinData.pin}
              </div>
              <div className="mt-2 text-[11px] text-stone-600">
                Phiên bản {issuedPinData.version} · Hết hạn:{" "}
                {new Date(issuedPinData.expiresAt).toLocaleDateString("vi-VN")}
              </div>
            </div>

            <div className="flex flex-col gap-2 text-xs sm:flex-row">
              <button
                type="button"
                onClick={() => void handleCopyIssuedPin()}
                className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#173F35] bg-white px-4 py-2.5 font-bold text-[#173F35] hover:bg-stone-50"
              >
                <Copy size={14} />
                <span>{hasCopiedPin ? "Đã sao chép mã PIN" : "Sao chép mã PIN"}</span>
              </button>
              <button
                type="button"
                onClick={handleCloseIssuedPinModal}
                className="flex-1 cursor-pointer rounded-xl bg-[#173F35] px-4 py-2.5 font-bold text-white hover:bg-[#123129]"
              >
                Đã lưu & Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Store PIN Revoke Confirmation Modal */}
      {revokeModalStore && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md space-y-4 rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center gap-2 text-red-700">
              <ShieldAlert size={20} />
              <h3 className="font-serif text-lg font-bold">
                Thu hồi mã PIN cửa hàng
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-stone-700">
              Bạn có chắc muốn vô hiệu hóa mã PIN hiện tại của{" "}
              <strong>{revokeModalStore.name}</strong>? Nhân viên tại quầy sẽ không thể mở khóa vé
              QR cho đến khi được cấp mã PIN mới.
            </p>
            <div className="flex justify-end gap-2 border-t border-stone-100 pt-3 text-xs">
              <button
                type="button"
                disabled={isRevokingPin}
                onClick={() => setRevokeModalStore(null)}
                className="rounded-xl border border-stone-300 px-4 py-2 font-semibold text-stone-700"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isRevokingPin}
                onClick={() => void handleExecuteRevokePin()}
                className="cursor-pointer rounded-xl bg-red-700 px-4 py-2 font-bold text-white hover:bg-red-800 disabled:opacity-50"
              >
                {isRevokingPin ? "Đang thu hồi…" : "Xác nhận thu hồi PIN"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
