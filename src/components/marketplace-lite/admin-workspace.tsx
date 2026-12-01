import { AdminInventory } from "./admin-inventory";
import { AdminAnalytics } from "./admin-analytics";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Clock,
  Clock3,
  Copy,
  Key,
  Leaf,
  LogOut,
  MapPin,
  Menu,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  Store,
  TrendingUp,
  X,
} from "lucide-react";
import { toast } from "sonner";

import type { CustomerReservation } from "@/lib/marketplace/contracts";
import { formatPrice } from "@/lib/marketplace/catalog";
import { logoutAdmin } from "@/lib/marketplace/admin-auth";
import { rotateStorePin, revokeStorePin } from "@/lib/marketplace/pickup-api";
import {
  getAdminReservationsBoard,
  getVietnamTodayDate,
  searchAdminReservationByCode,
  type AdminBoardFilters,
  type AdminBoardResponse,
  type AdminReservationItem,
} from "@/lib/marketplace/admin-api";
import {
  AdminReservationDetailModal,
  AdminReconciliationActionModal,
  AdminStoreCreateModal,
} from "./admin-reconciliation";

type AdminTab = "overview" | "stores" | "bags" | "reservations" | "verify_pickup" | "analytics";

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

  // Authoritative Backend Board & Operational Metrics State
  const [realBoard, setRealBoard] = useState<AdminBoardResponse | null>(null);
  const [isLoadingBoard, setIsLoadingBoard] = useState<boolean>(true);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [inventoryRefreshKey, setInventoryRefreshKey] = useState<number>(0);

  // Board Filters (business dates use Asia/Ho_Chi_Minh)
  const [pickupDateFilter, setPickupDateFilter] = useState<string>(() => getVietnamTodayDate());
  const [statusFilter, setStatusFilter] = useState<"all" | "confirmed" | "cancelled" | "expired">("all");
  const [reconciliationStateFilter, setReconciliationStateFilter] = useState<
    "all" | "pending" | "partial" | "completed"
  >("all");
  const [pendingReportsOnly, setPendingReportsOnly] = useState<boolean>(false);

  // Detail & Reconciliation Modals
  const [selectedDetailId, setSelectedDetailId] = useState<string | null>(null);
  const [reconcileTarget, setReconcileTarget] = useState<AdminReservationItem | null>(null);
  const [reconcilePayable, setReconcilePayable] = useState<number>();
  const [reconcileKind, setReconcileKind] = useState<"pickup" | "payment" | null>(null);
  const [showCreateStoreModal, setShowCreateStoreModal] = useState<boolean>(false);

  // Search by exact CBT Code via POST body-only
  const [searchCbtCode, setSearchCbtCode] = useState<string>("");
  const [isSearchingCbt, setIsSearchingCbt] = useState<boolean>(false);
  const [searchCbtResult, setSearchCbtResult] = useState<AdminReservationItem | null>(null);
  const [searchCbtError, setSearchCbtError] = useState<string | null>(null);

  const fetchRealBoard = async () => {
    setIsLoadingBoard(true);
    setBoardError(null);
    try {
      const filters: AdminBoardFilters = {};
      if (pickupDateFilter) filters.pickupDate = pickupDateFilter;
      if (statusFilter !== "all") filters.status = statusFilter;
      if (reconciliationStateFilter !== "all") filters.reconciliationState = reconciliationStateFilter;
      if (pendingReportsOnly) filters.pendingReports = true;

      const res = await getAdminReservationsBoard(filters);
      if (res.ok) {
        setRealBoard(res.data);
      } else {
        setBoardError(
          res.status === 404 ? "Tính năng vận hành đơn và đối soát hiện chưa bật." : res.message,
        );
      }
    } catch (err: unknown) {
      setBoardError(err instanceof Error ? err.message : "Lỗi kết nối khi tải bảng quản trị.");
    } finally {
      setIsLoadingBoard(false);
    }
  };

  useEffect(() => {
    void fetchRealBoard();
  }, [pickupDateFilter, statusFilter, reconciliationStateFilter, pendingReportsOnly]);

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

  const navItems: {
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ size?: number; className?: string }>;
  }[] = [
    { id: "overview", label: "Tổng quan", icon: BarChart3 },
    { id: "stores", label: "Cửa hàng đối tác", icon: Store },
    { id: "bags", label: "Túi hôm nay", icon: MapPin },
    { id: "reservations", label: "Đơn giữ túi", icon: Clock },
    { id: "verify_pickup", label: "Xác nhận nhận món", icon: QrCode },
    { id: "analytics", label: "Phân tích", icon: TrendingUp },
  ];

  const pendingReportsBadgeCount = realBoard?.summary.pendingPickupReports ?? 0;

  // Keep type reference if imported anywhere; unused in real-mode workspace
  type _UnusedCompat = CustomerReservation;

  return (
    <div className="min-h-screen bg-[#F7F8F7] font-sans text-[#182420] antialiased selection:bg-[#E55A2B] selection:text-white flex flex-col">
      {/* Top Header (Unified Pure White + Tangerine Brand) */}
      <header className="sticky top-0 z-40 border-b border-[#E8E8E8] bg-white/95 backdrop-blur-md text-[#182420] h-16 px-4 md:px-6 flex items-center justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="md:hidden w-9 h-9 rounded-lg border border-[#E8E8E8] bg-[#F7F8F7] flex items-center justify-center text-[#182420] hover:border-[#FF884D] hover:text-[#C3441B]"
            aria-label="Toggle menu"
          >
            {sidebarOpen ? <X size={20} /> : <Menu size={20} />}
          </button>

          <Link to="/admin" className="flex items-center gap-2 font-display font-bold text-base sm:text-lg tracking-[-0.02em] text-[#182420] truncate">
            <span className="w-8 h-8 rounded-lg bg-[#E55A2B] text-white flex items-center justify-center shrink-0">
              <Leaf size={16} />
            </span>
            <span className="truncate">Vừa Ngon Vừa Hời · Admin</span>
          </Link>

          <span className="hidden lg:inline-flex text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#FFF0E6] border border-[#FFD9C2] text-[#C3441B]">
            Trung tâm điều hành
          </span>
        </div>

        <div className="flex items-center gap-3 text-xs shrink-0">
          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#E8E8E8] bg-[#F7F8F7] text-[#54625E] font-mono tabular-nums">
            <Clock3 size={13} className="text-[#E55A2B]" />
            <span>{vietnamTime || "Asia/Ho_Chi_Minh"}</span>
          </div>

          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-full bg-[#FFF0E6] border border-[#FFD9C2] text-[#C3441B] flex items-center justify-center font-bold text-xs">
              AD
            </div>
            <span className="hidden md:inline font-semibold text-[#182420]">Quản trị viên</span>
          </div>

          <Link
            to="/"
            target="_blank"
            className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E8E8E8] bg-white hover:border-[#FF884D] hover:text-[#C3441B] transition-colors text-xs font-semibold text-[#182420]"
          >
            <span>Trang khách hàng</span>
            <ArrowRight size={13} />
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 font-semibold text-xs transition-colors cursor-pointer"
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
          className={`fixed md:static inset-y-16 left-0 z-30 w-64 bg-white border-r border-[#E8E8E8] flex flex-col transition-transform duration-200 md:translate-x-0 ${
            sidebarOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full"
          }`}
        >
          <div className="p-4 border-b border-[#E8E8E8]">
            <div className="text-[11px] font-bold text-[#54625E] uppercase tracking-wider">
              Phân hệ điều hành
            </div>
            <div className="text-xs font-medium text-[#182420] mt-0.5">Quyền: Quản trị viên (Admin)</div>
          </div>

          <nav className="flex-1 p-2.5 space-y-1 overflow-y-auto">
            {navItems.map((item) => {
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
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors text-left cursor-pointer border ${
                    isActive
                      ? "bg-[#FFF0E6] text-[#C3441B] border-[#FFD9C2]"
                      : "bg-transparent text-[#54625E] border-transparent hover:bg-[#F7F8F7] hover:text-[#182420]"
                  }`}
                >
                  <Icon size={16} className={isActive ? "text-[#E55A2B]" : "text-[#54625E]"} />
                  <span className="flex-1 truncate">{item.label}</span>
                  {item.id === "reservations" && pendingReportsBadgeCount > 0 && (
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full tabular-nums ${
                        isActive ? "bg-[#C3441B] text-white" : "bg-[#FFF6E3] border border-[#F3D8A0] text-[#7C4A05]"
                      }`}
                    >
                      {pendingReportsBadgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="p-3 bg-[#F7F8F7] border-t border-[#E8E8E8] text-[11px] text-[#54625E]">
            <div className="font-semibold text-[#182420]">Vừa Ngon Vừa Hời</div>
            <div>Dữ liệu vận hành thực tế</div>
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
        <main className="flex-1 overflow-y-auto p-4 md:p-8 bg-[#F7F8F7]">
          <div className="max-w-6xl mx-auto space-y-6">
            {/* Top Operational Banner */}
            <div className="bg-white border border-[#E8E8E8] rounded-2xl p-4 text-xs text-[#182420] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-2xs">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-full bg-[#E8F3EC] text-[#287A4D] flex items-center justify-center shrink-0 mt-0.5">
                  <CheckCircle2 size={18} />
                </div>
                <div>
                  <div className="font-bold text-sm text-[#182420] flex items-center gap-2">
                    <span>Cổng Quản trị Vận hành Thực tế</span>
                    <span className="px-2 py-0.5 rounded-full bg-[#E8F3EC] border border-[#CCE3D4] text-[#287A4D] text-[10px] uppercase font-bold tracking-wider">
                      Trực tiếp
                    </span>
                  </div>
                  <p className="text-[#54625E] text-xs mt-0.5 leading-relaxed">
                    Dữ liệu đối tác công bố, túi nháp, đơn giữ chỗ và đối soát được đồng bộ trực
                    tiếp từ PostgreSQL qua BFF Admin.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                <button
                  type="button"
                  onClick={() => void fetchRealBoard()}
                  disabled={isLoadingBoard}
                  className="px-3.5 py-2 rounded-xl border border-[#D4D8D6] bg-white hover:border-[#FF884D] hover:bg-[#FFF0E6] hover:text-[#C3441B] text-[#182420] font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw size={13} className={isLoadingBoard ? "animate-spin" : ""} />
                  <span>{isLoadingBoard ? "Đang tải..." : "Làm mới bảng"}</span>
                </button>
              </div>
            </div>

            {boardError && (
              <div
                role="alert"
                className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-xs text-rose-800 flex items-center justify-between gap-3"
              >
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
                MODULE 1: OVERVIEW (7 REAL AUTHORITATIVE METRICS, ZERO FABRICATION)
                =================================================================== */}
            {activeTab === "overview" && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h1 className="font-display text-xl md:text-2xl font-bold tracking-[-0.02em] text-[#182420]">
                      Tổng quan vận hành hôm nay
                    </h1>
                    <p className="text-[#54625E] text-xs mt-1">
                      Chỉ số tổng hợp toàn tập từ máy chủ theo bộ lọc hiện tại (không cộng từ trang
                      hiển thị).
                    </p>
                  </div>
                  <div className="text-xs text-[#54625E]">
                    Ngày vận hành (VN):{" "}
                    <strong className="font-mono text-[#182420]">
                      {pickupDateFilter || `${getVietnamTodayDate()} (mặc định máy chủ)`}
                    </strong>
                  </div>
                </div>

                {isLoadingBoard && !realBoard ? (
                  <div
                    role="status"
                    className="flex items-center gap-2.5 rounded-2xl border border-[#E8E8E8] bg-white p-6 text-sm text-[#54625E]"
                  >
                    <RefreshCw size={16} className="animate-spin text-[#E55A2B]" />
                    <span>Đang tải chỉ số vận hành thực tế từ máy chủ…</span>
                  </div>
                ) : !realBoard ? (
                  <div className="rounded-2xl border border-[#E8E8E8] bg-white p-6 text-sm text-[#54625E]">
                    Chưa có số liệu chỉ số vận hành. Vui lòng kiểm tra kết nối và bấm Thử lại.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white p-5 rounded-2xl border border-[#E8E8E8] shadow-2xs">
                      <div className="text-xs font-semibold text-[#54625E] uppercase tracking-wider">
                        Tổng đơn xác nhận
                      </div>
                      <div className="font-display text-2xl md:text-3xl font-bold text-[#182420] mt-2 tabular-nums">
                        {realBoard.summary.confirmedReservations} đơn
                      </div>
                      <div className="text-xs text-[#54625E] mt-1">Đơn ở trạng thái confirmed</div>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-[#E8E8E8] shadow-2xs">
                      <div className="text-xs font-semibold text-[#54625E] uppercase tracking-wider">
                        Số lượng túi đã giữ
                      </div>
                      <div className="font-display text-2xl md:text-3xl font-bold text-[#E55A2B] mt-2 tabular-nums">
                        {realBoard.summary.reservedQuantity} phần
                      </div>
                      <div className="text-xs text-[#54625E] mt-1">Tổng suất thuộc đơn xác nhận</div>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-[#E8E8E8] shadow-2xs">
                      <div className="text-xs font-semibold text-[#54625E] uppercase tracking-wider">
                        Chờ quầy đối soát báo cáo
                      </div>
                      <div
                        className={`font-display text-2xl md:text-3xl font-bold mt-2 tabular-nums ${
                          realBoard.summary.pendingPickupReports > 0
                            ? "text-amber-700"
                            : "text-[#182420]"
                        }`}
                      >
                        {realBoard.summary.pendingPickupReports} đơn
                      </div>
                      <div className="text-xs text-[#54625E] mt-1">Đã báo cáo · chờ ADMIN đối soát</div>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-[#E8E8E8] shadow-2xs">
                      <div className="text-xs font-semibold text-[#54625E] uppercase tracking-wider">
                        Đã nhận món thực tế
                      </div>
                      <div className="font-display text-2xl md:text-3xl font-bold text-[#287A4D] mt-2 tabular-nums">
                        {realBoard.summary.officialPickupQuantity} phần
                      </div>
                      <div className="text-xs text-[#54625E] mt-1">Đối soát giao nhận chính thức</div>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-[#E8E8E8] shadow-2xs">
                      <div className="text-xs font-semibold text-[#54625E] uppercase tracking-wider">
                        Đơn đã hủy
                      </div>
                      <div className="font-display text-2xl md:text-3xl font-bold text-[#54625E] mt-2 tabular-nums">
                        {realBoard.summary.cancelledReservations} đơn
                      </div>
                      <div className="text-xs text-[#54625E] mt-1">Khách hủy trước giờ nhận</div>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-[#E8E8E8] shadow-2xs">
                      <div className="text-xs font-semibold text-[#54625E] uppercase tracking-wider">
                        Đơn đã hết hạn
                      </div>
                      <div className="font-display text-2xl md:text-3xl font-bold text-[#54625E] mt-2 tabular-nums">
                        {realBoard.summary.expiredReservations} đơn
                      </div>
                      <div className="text-xs text-[#54625E] mt-1">Quá khung giờ nhận tại quán</div>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-[#E8E8E8] shadow-2xs col-span-2">
                      <div className="text-xs font-semibold text-[#54625E] uppercase tracking-wider">
                        Doanh số thu tại quầy của quán
                      </div>
                      <div className="font-display text-2xl font-bold text-[#182420] mt-2 tabular-nums">
                        {formatPrice(realBoard.summary.reconciledCollectedVnd)}
                      </div>
                      <div className="text-[11px] text-[#7C4A05] mt-1 font-medium">
                        *Tiền cửa hàng thực thu đã đối soát · Không tính vào doanh thu nền tảng
                      </div>
                    </div>
                  </div>
                )}

                {/* Quick Actions */}
                <div className="bg-white p-6 rounded-2xl border border-[#E8E8E8] space-y-4">
                  <div className="font-display text-lg font-bold text-[#182420]">
                    Thao tác nhanh cho Admin
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => setActiveTab("reservations")}
                      className="px-4 py-2.5 rounded-xl bg-[#C3441B] text-white font-bold text-xs flex items-center gap-2 hover:bg-[#A63612] transition-colors shadow-xs cursor-pointer"
                    >
                      <Clock size={15} />
                      <span>Quản lý Đơn & Đối soát (Board)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCreateStoreModal(true)}
                      className="px-4 py-2.5 rounded-xl border border-[#FFD9C2] bg-[#FFF0E6] text-[#C3441B] font-bold text-xs flex items-center gap-2 hover:bg-[#FFE3D1] transition-colors cursor-pointer"
                    >
                      <Plus size={15} />
                      <span>Thêm Cửa hàng Đối tác mới</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("verify_pickup")}
                      className="px-4 py-2.5 rounded-xl border border-[#D4D8D6] bg-white text-[#182420] font-bold text-xs flex items-center gap-2 hover:border-[#FF884D] hover:text-[#C3441B] transition-colors cursor-pointer"
                    >
                      <QrCode size={15} />
                      <span>Đối soát / Tra cứu mã CBT</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ===================================================================
                MODULE 2 & 3: STORES (PARTNER PUBLICATION & PIN) + PRIVATE BAGS
                =================================================================== */}
            {(activeTab === "stores" || activeTab === "bags") && (
              <AdminInventory
                section={activeTab}
                refreshKey={inventoryRefreshKey}
                onOpenCreateStore={() => setShowCreateStoreModal(true)}
                onCatalogUpdated={() => void fetchRealBoard()}
                onRotate={handleOpenRotatePinModal}
                onRevoke={(store) => setRevokeModalStore(store)}
              />
            )}

            {/* ===================================================================
                MODULE 4: RESERVATIONS BOARD & SEARCH
                =================================================================== */}
            {activeTab === "reservations" && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div>
                    <h1 className="font-display text-xl md:text-2xl font-bold tracking-[-0.02em] text-[#182420]">
                      Bảng Đơn Giữ Túi & Đối Soát (Board)
                    </h1>
                    <p className="text-[#54625E] text-xs mt-1">
                      Theo dõi toàn bộ đơn giữ chỗ theo ngày nhận, đối soát quầy và trạng thái thanh
                      toán từ backend.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void fetchRealBoard()}
                    disabled={isLoadingBoard}
                    className="px-3.5 py-2 rounded-xl border border-[#D4D8D6] bg-white text-[#182420] font-semibold text-xs flex items-center gap-1.5 hover:border-[#FF884D] hover:bg-[#FFF0E6] hover:text-[#C3441B] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw size={13} className={isLoadingBoard ? "animate-spin" : ""} />
                    <span>Làm mới bảng</span>
                  </button>
                </div>

                <div className="space-y-4">
                  {/* Filters Toolbar */}
                  <div className="bg-white p-4 rounded-2xl border border-[#E8E8E8] shadow-2xs space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                      <div>
                        <label className="block font-semibold text-[#182420] mb-1">
                          Ngày nhận túi (pickupDate):
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            type="date"
                            value={pickupDateFilter}
                            onChange={(e) => setPickupDateFilter(e.target.value)}
                            className="w-full p-2 rounded-xl border border-[#D4D8D6] bg-[#F7F8F7] font-mono text-xs text-[#182420] focus:border-[#E55A2B] focus:bg-white focus:outline-hidden"
                          />
                          {pickupDateFilter && (
                            <button
                              type="button"
                              onClick={() => setPickupDateFilter("")}
                              className="px-2 rounded-xl border border-[#D4D8D6] text-[#54625E] hover:border-[#FF884D] hover:text-[#C3441B] cursor-pointer"
                              title="Dùng ngày mặc định theo giờ Việt Nam tại máy chủ"
                            >
                              Xóa
                            </button>
                          )}
                        </div>
                      </div>

                      <div>
                        <label className="block font-semibold text-[#182420] mb-1">
                          Trạng thái đơn:
                        </label>
                        <select
                          value={statusFilter}
                          onChange={(e) =>
                            setStatusFilter(
                              e.target.value as "all" | "confirmed" | "cancelled" | "expired",
                            )
                          }
                          className="w-full p-2 rounded-xl border border-[#D4D8D6] bg-[#F7F8F7] text-xs text-[#182420] focus:border-[#E55A2B] focus:bg-white focus:outline-hidden"
                        >
                          <option value="all">Tất cả trạng thái</option>
                          <option value="confirmed">Đã xác nhận (confirmed)</option>
                          <option value="cancelled">Đã hủy (cancelled)</option>
                          <option value="expired">Hết hạn (expired)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block font-semibold text-[#182420] mb-1">
                          Trạng thái đối soát:
                        </label>
                        <select
                          value={reconciliationStateFilter}
                          onChange={(e) =>
                            setReconciliationStateFilter(
                              e.target.value as "all" | "pending" | "partial" | "completed",
                            )
                          }
                          className="w-full p-2 rounded-xl border border-[#D4D8D6] bg-[#F7F8F7] text-xs text-[#182420] focus:border-[#E55A2B] focus:bg-white focus:outline-hidden"
                        >
                          <option value="all">Tất cả đối soát</option>
                          <option value="pending">Chờ đối soát (pending)</option>
                          <option value="partial">Đối soát 1 phần (partial)</option>
                          <option value="completed">Đối soát hoàn tất (completed)</option>
                        </select>
                      </div>

                      <div className="flex items-end pb-1.5">
                        <label className="flex items-center gap-2 cursor-pointer font-semibold text-[#182420] select-none text-xs">
                          <input
                            type="checkbox"
                            checked={pendingReportsOnly}
                            onChange={(e) => setPendingReportsOnly(e.target.checked)}
                            className="rounded-sm border-[#D4D8D6] accent-[#E55A2B] text-[#E55A2B] focus:ring-[#E55A2B] w-4 h-4"
                          />
                          <span>Chỉ đơn chờ đối soát quầy</span>
                        </label>
                      </div>
                    </div>

                    {/* Search exact CBT Code */}
                    <form
                      onSubmit={handleSearchCbtCode}
                      className="pt-2 border-t border-[#E8E8E8] flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
                    >
                      <div className="relative flex-1">
                        <Search
                          size={14}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-[#54625E]"
                        />
                        <input
                          type="text"
                          value={searchCbtCode}
                          onChange={(e) => {
                            setSearchCbtCode(e.target.value);
                            if (searchCbtError) setSearchCbtError(null);
                          }}
                          placeholder="Tra cứu chính xác mã CBT (Ví dụ: CBT-0123456789AB)..."
                          className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#D4D8D6] text-xs font-mono uppercase bg-[#F7F8F7] text-[#182420] focus:border-[#E55A2B] focus:bg-white focus:outline-hidden"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={isSearchingCbt}
                        className="px-4 py-2 rounded-xl bg-[#C3441B] hover:bg-[#A63612] text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                      >
                        {isSearchingCbt ? (
                          <RefreshCw size={12} className="animate-spin" />
                        ) : (
                          <Search size={12} />
                        )}
                        <span>Tìm mã CBT</span>
                      </button>
                      {searchCbtResult && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchCbtResult(null);
                            setSearchCbtCode("");
                          }}
                          className="px-3 py-2 rounded-xl border border-[#D4D8D6] text-[#54625E] hover:bg-[#F7F8F7] font-semibold text-xs transition-colors cursor-pointer shrink-0"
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
                      <div className="p-4 bg-[#E8F3EC]/70 border border-[#CCE3D4] rounded-2xl text-xs space-y-3 animate-in fade-in duration-150">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#CCE3D4] pb-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-sm text-[#182420] bg-white border border-[#E8E8E8] px-2 py-0.5 rounded-md">
                              {searchCbtResult.pickupCode}
                            </span>
                            <span className="font-semibold text-[#182420]">
                              {searchCbtResult.bagTitle}
                            </span>
                            <span className="text-[#54625E]">· {searchCbtResult.storeName}</span>
                          </div>
                          <span className="font-bold text-[#E55A2B] text-sm tabular-nums">
                            {formatPrice(searchCbtResult.committedAmountVnd)} (
                            {searchCbtResult.quantity} phần)
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                          <div>
                            <span className="text-[#54625E] block">Khung giờ:</span>
                            <span className="font-medium text-[#182420] tabular-nums">
                              {new Date(searchCbtResult.pickupStartsAt).toLocaleTimeString("vi-VN", {
                                timeZone: "Asia/Ho_Chi_Minh",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}{" "}
                              –{" "}
                              {new Date(searchCbtResult.pickupEndsAt).toLocaleTimeString("vi-VN", {
                                timeZone: "Asia/Ho_Chi_Minh",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                          </div>
                          <div>
                            <span className="text-[#54625E] block">Báo cáo quầy:</span>
                            <span className="font-semibold">
                              {searchCbtResult.reportedAt ? (
                                <span className="text-[#287A4D]">Đã báo giao túi</span>
                              ) : (
                                <span className="text-[#54625E]">Chưa báo</span>
                              )}
                            </span>
                          </div>
                          <div>
                            <span className="text-[#54625E] block">Đối soát nhận món:</span>
                            <span
                              className={`font-semibold ${
                                searchCbtResult.pickup.state === "confirmed"
                                  ? "text-[#287A4D]"
                                  : "text-amber-700"
                              }`}
                            >
                              {searchCbtResult.pickup.state === "confirmed" ? "Đã xác nhận" : "Chờ nhận"} (r
                              {searchCbtResult.pickup.revision})
                            </span>
                          </div>
                          <div>
                            <span className="text-[#54625E] block">Đối soát tiền mặt:</span>
                            <span
                              className={`font-semibold ${
                                searchCbtResult.payment.state === "reconciled"
                                  ? "text-[#287A4D]"
                                  : "text-amber-700"
                              }`}
                            >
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
                            className="px-3 py-1.5 rounded-lg border border-[#CCE3D4] bg-[#E8F3EC] text-[#287A4D] font-bold text-xs hover:bg-[#d7ebdf] cursor-pointer"
                          >
                            Đối soát nhận món
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReconcileKind("payment");
                              setReconcileTarget(searchCbtResult);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#C3441B] text-white font-bold text-xs hover:bg-[#A63612] cursor-pointer"
                          >
                            Đối soát tiền thu
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedDetailId(searchCbtResult.id)}
                            className="px-3 py-1.5 rounded-lg border border-[#D4D8D6] bg-white text-[#182420] font-semibold text-xs hover:border-[#FF884D] hover:text-[#C3441B] cursor-pointer"
                          >
                            Xem chi tiết & Lịch sử
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Authoritative Table */}
                  <div className="bg-white rounded-2xl border border-[#E8E8E8] overflow-hidden shadow-2xs">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#F7F8F7] border-b border-[#E8E8E8] font-bold text-[#54625E] uppercase tracking-wider">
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
                        <tbody className="divide-y divide-[#E8E8E8]">
                          {isLoadingBoard ? (
                            <tr>
                              <td colSpan={8} className="p-8 text-center text-[#54625E]">
                                <div className="flex items-center justify-center gap-2">
                                  <RefreshCw size={16} className="animate-spin text-[#E55A2B]" />
                                  <span>Đang đồng bộ dữ liệu thực tế từ cơ sở dữ liệu...</span>
                                </div>
                              </td>
                            </tr>
                          ) : boardError && !realBoard ? (
                            <tr>
                              <td colSpan={8} className="p-8 text-center text-rose-700">
                                Không tải được danh sách đơn đặt chỗ. Vui lòng thử lại.
                              </td>
                            </tr>
                          ) : !realBoard || realBoard.items.length === 0 ? (
                            <tr>
                              <td colSpan={8} className="p-8 text-center text-[#54625E]">
                                Không có đơn giữ túi nào phù hợp với bộ lọc hiện tại.
                              </td>
                            </tr>
                          ) : (
                            realBoard.items.map((r) => (
                              <tr key={r.id} className="hover:bg-[#F7F8F7]/80 transition-colors">
                                <td className="p-3.5 pl-5 font-mono font-bold text-[#C3441B] text-xs whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedDetailId(r.id)}
                                    className="underline hover:text-[#A63612] cursor-pointer font-bold whitespace-nowrap"
                                    title="Nhấp để xem chi tiết đầy đủ và lịch sử kiểm toán"
                                  >
                                    {r.pickupCode}
                                  </button>
                                </td>
                                <td className="p-3.5">
                                  <div className="font-semibold text-[#182420]">{r.bagTitle}</div>
                                  <div className="text-[11px] text-[#54625E]">{r.storeName}</div>
                                </td>
                                <td className="p-3.5">
                                  <div className="font-bold text-[#182420] tabular-nums">{r.quantity} phần</div>
                                  <div className="text-[11px] text-[#E55A2B] font-semibold tabular-nums">
                                    {formatPrice(r.committedAmountVnd)}
                                  </div>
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
                                      Đã thu{" "}
                                      {r.payment.collectedAmountVnd !== null
                                        ? formatPrice(r.payment.collectedAmountVnd)
                                        : ""}{" "}
                                      (r{r.payment.revision})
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
                                      className="px-2 py-1 rounded-lg border border-[#D4D8D6] bg-white text-[#182420] hover:border-[#FF884D] hover:bg-[#FFF0E6] hover:text-[#C3441B] font-semibold text-[11px] transition-colors cursor-pointer whitespace-nowrap"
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
              </div>
            )}

            {/* ===================================================================
                MODULE 5: VERIFY PICKUP & RECONCILIATION BY CBT CODE
                =================================================================== */}
            {activeTab === "verify_pickup" && (
              <div className="space-y-6 max-w-xl mx-auto">
                <div className="text-center">
                  <h1 className="font-display text-2xl md:text-3xl font-bold tracking-[-0.02em] text-[#182420]">
                    Tra cứu & Đối soát Mã Nhận Túi
                  </h1>
                  <p className="text-[#54625E] text-xs mt-1">
                    Nhập mã nhận dạng CBT (12 ký tự hex hoa) để kiểm tra trạng thái và mở đối soát
                    chính thức (Nhận món / Tiền mặt).
                  </p>
                </div>

                <div className="bg-white p-6 md:p-8 rounded-3xl border border-[#E8E8E8] shadow-xs space-y-6">
                  <form onSubmit={handleSearchCbtCode} className="space-y-4">
                    <div>
                      <label
                        htmlFor="pickup-code-input"
                        className="block text-xs font-semibold text-[#182420] mb-1.5"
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
                        className="w-full px-4 py-3.5 rounded-2xl border-2 border-[#D4D8D6] bg-[#F7F8F7] text-[#182420] font-mono text-xl font-bold text-center uppercase tracking-widest focus:border-[#E55A2B] focus:bg-white outline-hidden"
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
                      className="w-full py-3.5 rounded-2xl bg-[#C3441B] hover:bg-[#A63612] text-white font-bold text-sm shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {isSearchingCbt ? (
                        <RefreshCw size={18} className="animate-spin" />
                      ) : (
                        <Search size={18} />
                      )}
                      <span>Tra cứu thông tin đơn từ Backend</span>
                    </button>

                    {searchCbtResult && (
                      <div className="p-5 bg-[#E8F3EC]/80 border border-[#CCE3D4] rounded-2xl text-xs space-y-3 animate-in fade-in duration-200">
                        <div className="flex items-center gap-2 text-[#287A4D] font-bold text-sm">
                          <CheckCircle2 size={18} />
                          <span>Đã tìm thấy đơn đặt chỗ của mã {searchCbtResult.pickupCode}</span>
                        </div>
                        <div className="text-[#182420] pt-2 border-t border-[#CCE3D4] space-y-1.5">
                          <div>
                            <b>Túi:</b> {searchCbtResult.bagTitle} ({searchCbtResult.quantity} phần)
                          </div>
                          <div>
                            <b>Quán:</b> {searchCbtResult.storeName}
                          </div>
                          <div>
                            <b>Khung giờ nhận:</b>{" "}
                            {new Date(searchCbtResult.pickupStartsAt).toLocaleTimeString("vi-VN", {
                              timeZone: "Asia/Ho_Chi_Minh",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}{" "}
                            –{" "}
                            {new Date(searchCbtResult.pickupEndsAt).toLocaleTimeString("vi-VN", {
                              timeZone: "Asia/Ho_Chi_Minh",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}{" "}
                            ({searchCbtResult.pickupDate})
                          </div>
                          <div>
                            <b>Số tiền phải thu:</b>{" "}
                            <span className="font-bold text-[#E55A2B] tabular-nums">
                              {formatPrice(searchCbtResult.committedAmountVnd)}
                            </span>
                          </div>
                          <div>
                            <b>Báo cáo quầy:</b>{" "}
                            {searchCbtResult.reportedAt
                              ? "Đã có báo cáo giao túi từ quán"
                              : "Chưa có báo cáo từ quán"}
                          </div>
                          <div>
                            <b>Đối soát nhận:</b>{" "}
                            {searchCbtResult.pickup.state === "confirmed" ? "Đã xác nhận" : "Chờ nhận"}{" "}
                            (r{searchCbtResult.pickup.revision})
                          </div>
                          <div>
                            <b>Đối soát tiền:</b>{" "}
                            {searchCbtResult.payment.state === "reconciled"
                              ? "Đã thu tiền"
                              : "Chờ thu"}{" "}
                            (r{searchCbtResult.payment.revision})
                          </div>
                        </div>

                        <div className="flex flex-col gap-2 pt-2">
                          <button
                            type="button"
                            onClick={() => {
                              setReconcileKind("pickup");
                              setReconcileTarget(searchCbtResult);
                            }}
                            className="w-full py-2.5 rounded-xl border border-[#CCE3D4] bg-[#287A4D] text-white font-bold text-xs hover:bg-[#1f623d] cursor-pointer transition-colors"
                          >
                            Thực hiện Đối soát Nhận món
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReconcileKind("payment");
                              setReconcileTarget(searchCbtResult);
                            }}
                            className="w-full py-2.5 rounded-xl bg-[#C3441B] text-white font-bold text-xs hover:bg-[#A63612] cursor-pointer transition-colors"
                          >
                            Thực hiện Đối soát Tiền mặt
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedDetailId(searchCbtResult.id)}
                            className="w-full py-2 rounded-xl border border-[#D4D8D6] bg-white text-[#182420] font-semibold text-xs hover:border-[#FF884D] hover:bg-[#FFF0E6] hover:text-[#C3441B] cursor-pointer transition-colors"
                          >
                            Xem toàn bộ Lịch sử Kiểm toán
                          </button>
                        </div>
                      </div>
                    )}
                  </form>
                </div>
              </div>
            )}

            {/* ==============================================================
                TAB 6: ANALYTICS (Track A03-FE — PostHog BFF Overview)
                ============================================================== */}
            {activeTab === "analytics" && <AdminAnalytics />}
          </div>
        </main>
      </div>

      {/* ===================================================================
          PR05.4 & V10.2 REAL OPERATIONAL MODALS
          =================================================================== */}
      <AdminReservationDetailModal
        reservationId={selectedDetailId}
        isOpen={Boolean(selectedDetailId)}
        onClose={() => setSelectedDetailId(null)}
        onTriggerReconcile={(kind, item, payable) => {
          setReconcilePayable(payable);
          setReconcileKind(kind);
          setReconcileTarget(item);
        }}
      />
      <AdminReconciliationActionModal
        kind={reconcileKind}
        customerPayableVnd={reconcilePayable}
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
        onSuccess={() => {
          setInventoryRefreshKey((n) => n + 1);
          void fetchRealBoard();
        }}
      />

      {/* Store PIN Rotate / Issue Modal */}
      {pinModalStore && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md space-y-4 rounded-[20px] border border-[#E8E8E8] bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E8E8E8] pb-3">
              <div className="flex items-center gap-2">
                <Key className="h-5 w-5 text-[#E55A2B]" />
                <h3 className="font-display text-lg font-bold text-[#182420]">
                  Phát hành mã PIN cửa hàng
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPinModalStore(null)}
                className="rounded-lg p-1 text-[#54625E] hover:text-[#182420]"
                aria-label="Đóng"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3 text-xs text-[#182420]">
              <p>
                Phát hành mã PIN 6 chữ số mới cho <strong>{pinModalStore.name}</strong>. Mã PIN cũ
                (nếu có) sẽ hết hiệu lực ngay lập tức.
              </p>
              <label className="block space-y-1 font-semibold">
                <span>Thời hạn hiệu lực (ngày)</span>
                <select
                  value={pinExpirationDays}
                  onChange={(e) => setPinExpirationDays(Number(e.target.value))}
                  className="w-full rounded-xl border border-[#D4D8D6] bg-white p-2.5 text-sm text-[#182420] focus:border-[#E55A2B] focus:outline-hidden"
                >
                  <option value={7}>7 ngày</option>
                  <option value={30}>30 ngày</option>
                  <option value={90}>90 ngày</option>
                </select>
              </label>
            </div>

            <div className="flex justify-end gap-2 border-t border-[#E8E8E8] pt-3 text-xs">
              <button
                type="button"
                disabled={isRotatingPin}
                onClick={() => setPinModalStore(null)}
                className="rounded-xl border border-[#D4D8D6] bg-white px-4 py-2 font-semibold text-[#182420] hover:bg-[#F7F8F7]"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isRotatingPin}
                onClick={() => void handleExecuteRotatePin()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#C3441B] px-4 py-2 font-bold text-white hover:bg-[#A63612] disabled:opacity-50"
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
          <div className="w-full max-w-md space-y-4 rounded-[20px] border border-[#E8E8E8] bg-white p-6 shadow-2xl">
            <div className="space-y-1 text-center">
              <h3 className="font-display text-xl font-bold text-[#182420]">
                Mã PIN mới cho {issuedPinData.storeName}
              </h3>
              <p className="text-xs text-[#7C4A05]">
                Mã PIN chỉ hiển thị một lần duy nhất. Hãy sao chép và gửi an toàn cho quản lý quán.
              </p>
            </div>

            <div className="rounded-2xl border border-[#F3D8A0] bg-[#FFF6E3] p-4 text-center">
              <div className="font-mono text-3xl font-bold tracking-[0.35em] text-[#182420]">
                {issuedPinData.pin}
              </div>
              <div className="mt-2 text-[11px] text-[#54625E]">
                Phiên bản {issuedPinData.version} · Hết hạn:{" "}
                {new Date(issuedPinData.expiresAt).toLocaleDateString("vi-VN", {
                  timeZone: "Asia/Ho_Chi_Minh",
                })}
              </div>
            </div>

            <div className="flex flex-col gap-2 text-xs sm:flex-row">
              <button
                type="button"
                onClick={() => void handleCopyIssuedPin()}
                className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#FFD9C2] bg-[#FFF0E6] px-4 py-2.5 font-bold text-[#C3441B] hover:bg-[#FFE3D1]"
              >
                <Copy size={14} />
                <span>{hasCopiedPin ? "Đã sao chép mã PIN" : "Sao chép mã PIN"}</span>
              </button>
              <button
                type="button"
                onClick={handleCloseIssuedPinModal}
                className="flex-1 cursor-pointer rounded-xl bg-[#C3441B] px-4 py-2.5 font-bold text-white hover:bg-[#A63612]"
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
              <h3 className="font-serif text-lg font-bold">Thu hồi mã PIN cửa hàng</h3>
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
