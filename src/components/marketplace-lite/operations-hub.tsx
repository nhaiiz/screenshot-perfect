import { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChevronRight,
  Copy,
  DollarSign,
  Download,
  Eye,
  FileSpreadsheet,
  Layers,
  Lock,
  Minus,
  Plus,
  QrCode,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  Users,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import {
  MOCK_ADMIN_USER,
  MOCK_CAMPAIGNS,
  MOCK_SELLER_USERS,
  mockMarketplace,
} from "@/lib/marketplace/mock-service";
import type {
  DailyRescueBagItem,
  ManagementRole,
  PosterCampaign,
  SystemUser,
} from "@/lib/marketplace/contracts";
import {
  CBT_GOOGLE_SHEETS_SPEC,
  generateSheetCsvPreview,
} from "@/lib/marketplace/sheets-export-spec";

export function OperationsHub() {
  // Active role switcher: Admin or Seller (and which seller)
  const [currentUser, setCurrentUser] = useState<SystemUser>(MOCK_ADMIN_USER);
  const [activeTab, setActiveTab] = useState<
    "overview" | "bags" | "reservations" | "verify_pickup" | "campaigns" | "sheets_export"
  >("overview");

  // State
  const [bags, setBags] = useState<readonly DailyRescueBagItem[]>(
    mockMarketplace.getBags(currentUser.role === "seller" ? currentUser.storeId : undefined),
  );
  const [reservations, setReservations] = useState(
    mockMarketplace.getReservations(currentUser.role, currentUser.storeId),
  );
  const [campaigns, setCampaigns] = useState<readonly PosterCampaign[]>(
    mockMarketplace.getCampaigns(),
  );

  // Pickup verification form state
  const [pickupCodeInput, setPickupCodeInput] = useState("");
  const [verifyResult, setVerifyResult] = useState<string | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  // New bag form state
  const [showAddBag, setShowAddBag] = useState(false);
  const [newBagTitle, setNewBagTitle] = useState("");
  const [newBagCategory, setNewBagCategory] = useState<DailyRescueBagItem["category"]>("dinner");
  const [newBagOrigPrice, setNewBagOrigPrice] = useState(70000);
  const [newBagRescuePrice, setNewBagRescuePrice] = useState(35000);
  const [newBagStock, setNewBagStock] = useState(5);

  // Campaign create form state
  const [showAddCampaign, setShowAddCampaign] = useState(false);
  const [newCampTitle, setNewCampTitle] = useState("");
  const [newCampCode, setNewCampCode] = useState("");
  const [newCampLocation, setNewCampLocation] = useState("");
  const [newCampChannel, setNewCampChannel] = useState<PosterCampaign["channel"]>("poster");

  // Selected Google Sheet preview
  const [selectedSheet, setSelectedSheet] = useState<string>("Daily_Summary");

  function refreshData(user = currentUser) {
    const storeFilter = user.role === "seller" ? user.storeId : undefined;
    setBags(mockMarketplace.getBags(storeFilter));
    setReservations(mockMarketplace.getReservations(user.role, storeFilter));
    setCampaigns(mockMarketplace.getCampaigns());
  }

  function handleSwitchUser(user: SystemUser) {
    setCurrentUser(user);
    setActiveTab(user.role === "admin" ? "overview" : "verify_pickup");
    refreshData(user);
    toast.success(`Đã chuyển vai trò: ${user.name} (${user.role.toUpperCase()})`);
  }

  function handleStockChange(bagId: string, delta: number) {
    try {
      mockMarketplace.updateBagStock(bagId, delta, currentUser.role, currentUser.storeId);
      refreshData();
      toast.success("Đã cập nhật số lượng túi.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi cập nhật.");
    }
  }

  function handleVerifyPickup(e: React.FormEvent) {
    e.preventDefault();
    setVerifyResult(null);
    setVerifyError(null);
    if (!currentUser.storeId) {
      toast.error("Chỉ tài khoản Chủ quán (Seller) mới có quyền xác nhận mã nhận túi tại quầy.");
      return;
    }

    try {
      const res = mockMarketplace.verifyPickupCode(
        pickupCodeInput,
        currentUser.storeId,
        currentUser.id,
      );
      setVerifyResult(
        `XÁC NHẬN THÀNH CÔNG: Đơn #${res.pickupCode} (${res.bagTitle}) - Khách hàng: ${res.customerPhone.slice(0, 3)}***${res.customerPhone.slice(-4)}`,
      );
      setPickupCodeInput("");
      refreshData();
      toast.success("Đã giao túi thành công! Chúc khách ngon miệng.");
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : "Mã không hợp lệ.");
      toast.error(err instanceof Error ? err.message : "Xác nhận thất bại.");
    }
  }

  function handleApproveBag(bagId: string) {
    mockMarketplace.approveBagListing(bagId);
    refreshData();
    toast.success("Admin đã duyệt và mở bán túi đồ ăn!");
  }

  function handleRejectBag(bagId: string) {
    const reason = prompt("Nhập lý do không duyệt gửi về quán:", "Chưa rõ thời gian chế biến món.");
    if (reason) {
      mockMarketplace.rejectBagListing(bagId, reason);
      refreshData();
      toast.info("Đã từ chối và gửi lý do cho quán.");
    }
  }

  function handleCreateBag(e: React.FormEvent) {
    e.preventDefault();
    const storeId = currentUser.role === "seller" ? currentUser.storeId! : "str_banh_moi";
    const storeName =
      currentUser.role === "seller" ? currentUser.name.replace(" — Chủ quán", "") : "Tiệm Bánh Mới";

    mockMarketplace.submitBagListing(
      {
        storeId,
        storeName,
        storeAddress: "124 Nguyễn Trãi, Quận 5",
        storeDistrict: "Quận 5",
        title: newBagTitle,
        description: "Phần ăn thơm ngon nóng sốt được gom trong ngày.",
        category: newBagCategory,
        originalPrice: newBagOrigPrice,
        rescuePrice: newBagRescuePrice,
        stock: newBagStock,
        initialStock: newBagStock,
        pickupWindow: "19:30 – 21:00",
        activeDate: new Date().toISOString().slice(0, 10),
        allergens: ["Trứng", "Gluten"],
        imageUrl: "/placeholder.svg",
      },
      currentUser.role,
    );

    setShowAddBag(false);
    setNewBagTitle("");
    refreshData();
    toast.success(
      currentUser.role === "admin"
        ? "Admin đã đăng trực tiếp túi đồ ăn!"
        : "Đã gửi túi mới lên admin duyệt.",
    );
  }

  function handleCreateCampaign(e: React.FormEvent) {
    e.preventDefault();
    mockMarketplace.createCampaign(newCampTitle, newCampCode, newCampLocation, newCampChannel);
    setShowAddCampaign(false);
    setNewCampTitle("");
    setNewCampCode("");
    setNewCampLocation("");
    refreshData();
    toast.success("Đã tạo chiến dịch mã QR mới!");
  }

  // Calculate overview metrics
  const totalGMV = reservations.reduce((acc, curr) => acc + curr.grossAmount, 0);
  const deliveredCount = reservations.filter((r) => r.status === "delivered").length;
  const pickupRate = reservations.length
    ? Math.round((deliveredCount / reservations.length) * 100)
    : 0;

  return (
    <div className="min-h-screen bg-[#F7F1E5] text-[#202823] font-sans">
      {/* Top Bar: Role Switcher & Notice */}
      <div className="border-b border-[#E5DFD3] bg-[#173F35] text-white px-6 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F26A3D] font-bold text-white">
              <Store size={18} />
            </span>
            <div>
              <span className="font-serif text-lg font-bold tracking-tight">
                Cứu Bữa Tối · Trung Tâm Vận Hành (A02 Hub)
              </span>
              <span className="ml-2.5 rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-semibold">
                Mock Environment
              </span>
            </div>
          </div>

          {/* Role switcher buttons */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-white/70 mr-1">Chuyển vai trò:</span>
            <button
              onClick={() => handleSwitchUser(MOCK_ADMIN_USER)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
                currentUser.role === "admin"
                  ? "bg-[#F26A3D] text-white shadow"
                  : "bg-white/10 text-white/80 hover:bg-white/20"
              }`}
            >
              Quản trị viên (Admin)
            </button>
            {MOCK_SELLER_USERS.map((seller) => (
              <button
                key={seller.id}
                onClick={() => handleSwitchUser(seller)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
                  currentUser.id === seller.id
                    ? "bg-[#FBBF24] text-[#173F35] shadow"
                    : "bg-white/10 text-white/80 hover:bg-white/20"
                }`}
              >
                Chủ quán: {seller.name.split(" — ")[0]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="max-w-7xl mx-auto p-6 space-y-6">
        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-[#E5DFD3] pb-3">
          <button
            onClick={() => setActiveTab("overview")}
            className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-all ${
              activeTab === "overview"
                ? "bg-[#173F35] text-white shadow-sm"
                : "bg-white text-gray-700 hover:bg-gray-100"
            }`}
          >
            <BarChart3 size={16} /> Tổng quan {currentUser.role === "admin" ? "hệ thống" : "quán"}
          </button>

          {currentUser.role === "seller" && (
            <button
              onClick={() => setActiveTab("verify_pickup")}
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-all ${
                activeTab === "verify_pickup"
                  ? "bg-[#F26A3D] text-white shadow-sm"
                  : "bg-white text-gray-700 hover:bg-gray-100"
              }`}
            >
              <ShieldCheck size={16} /> Xác nhận mã lấy túi
            </button>
          )}

          <button
            onClick={() => setActiveTab("bags")}
            className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-all ${
              activeTab === "bags"
                ? "bg-[#173F35] text-white shadow-sm"
                : "bg-white text-gray-700 hover:bg-gray-100"
            }`}
          >
            <ShoppingBag size={16} /> Quản lý túi hôm nay ({bags.length})
          </button>

          <button
            onClick={() => setActiveTab("reservations")}
            className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-all ${
              activeTab === "reservations"
                ? "bg-[#173F35] text-white shadow-sm"
                : "bg-white text-gray-700 hover:bg-gray-100"
            }`}
          >
            <Users size={16} /> Đơn giữ túi ({reservations.length})
          </button>

          {currentUser.role === "admin" && (
            <>
              <button
                onClick={() => setActiveTab("campaigns")}
                className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-all ${
                  activeTab === "campaigns"
                    ? "bg-[#173F35] text-white shadow-sm"
                    : "bg-white text-gray-700 hover:bg-gray-100"
                }`}
              >
                <QrCode size={16} /> Quản lý Poster & Mã QR
              </button>

              <button
                onClick={() => setActiveTab("sheets_export")}
                className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-all ${
                  activeTab === "sheets_export"
                    ? "bg-[#173F35] text-white shadow-sm"
                    : "bg-white text-gray-700 hover:bg-gray-100"
                }`}
              >
                <FileSpreadsheet size={16} /> Xuất Google Sheets (00:15)
              </button>
            </>
          )}
        </div>

        {/* ===================================================================
            TAB 1: OVERVIEW DASHBOARD
           =================================================================== */}
        {activeTab === "overview" && (
          <div className="space-y-6">
            {/* KPI Cards */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="rounded-2xl border border-[#E5DFD3] bg-white p-5 shadow-sm">
                <span className="text-xs font-semibold text-gray-500 uppercase">
                  Tổng tiền đặt giữ (GMV)
                </span>
                <div className="mt-2 text-2xl font-black text-[#173F35]">
                  {totalGMV.toLocaleString("vi-VN")}đ
                </div>
                <p className="mt-1 text-xs text-gray-400">
                  {currentUser.role === "admin"
                    ? `Thu hộ quán (75%): ${(totalGMV * 0.75).toLocaleString("vi-VN")}đ`
                    : `Doanh thu ước tính (75%): ${(totalGMV * 0.75).toLocaleString("vi-VN")}đ`}
                </p>
              </div>

              <div className="rounded-2xl border border-[#E5DFD3] bg-white p-5 shadow-sm">
                <span className="text-xs font-semibold text-gray-500 uppercase">
                  Số đơn đã nhận tại quầy
                </span>
                <div className="mt-2 text-2xl font-black text-[#F26A3D]">
                  {deliveredCount} / {reservations.length}
                </div>
                <p className="mt-1 text-xs text-gray-400">Tỷ lệ hoàn tất nhận món: {pickupRate}%</p>
              </div>

              <div className="rounded-2xl border border-[#E5DFD3] bg-white p-5 shadow-sm">
                <span className="text-xs font-semibold text-gray-500 uppercase">
                  Túi đang mở bán hôm nay
                </span>
                <div className="mt-2 text-2xl font-black text-[#173F35]">
                  {bags.filter((b) => b.status === "published").length} túi
                </div>
                <p className="mt-1 text-xs text-gray-400">
                  {bags.filter((b) => b.stock === 0).length} túi đã hết hàng
                </p>
              </div>

              <div className="rounded-2xl border border-[#E5DFD3] bg-white p-5 shadow-sm">
                <span className="text-xs font-semibold text-gray-500 uppercase">
                  Đánh giá trung bình
                </span>
                <div className="mt-2 text-2xl font-black text-amber-500 flex items-center gap-1.5">
                  <Star size={24} fill="currentColor" /> 4.9{" "}
                  <small className="text-xs text-gray-400">/ 5.0</small>
                </div>
                <p className="mt-1 text-xs text-gray-400">Từ các đơn đã xác thực nhận món</p>
              </div>
            </div>

            {/* Quick Actions */}
            <div className="rounded-2xl border border-[#E5DFD3] bg-white p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-serif text-lg font-bold text-[#173F35]">
                    Vận hành nhanh hôm nay ({new Date().toLocaleDateString("vi-VN")})
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Đang đăng nhập với vai trò: <b>{currentUser.name}</b> ({currentUser.email})
                  </p>
                </div>
                <button
                  onClick={() => setShowAddBag(true)}
                  className="flex items-center gap-2 rounded-xl bg-[#173F35] px-4 py-2 text-xs font-bold text-white hover:bg-[#102F27]"
                >
                  <Plus size={15} /> Thêm túi cứu bữa mới
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-4 space-y-1.5">
                  <span className="text-xs font-bold uppercase text-emerald-800">
                    Quy trình giữ chỗ & lấy túi tại quầy
                  </span>
                  <p className="text-xs text-emerald-700 leading-relaxed">
                    Khách giữ túi trực tuyến → Nhận mã 4 chữ số (VD: <b>CBT-4921</b>) → Đến quán lúc
                    19:30–21:00 → Chủ quán vào tab "Xác nhận mã lấy túi" để hoàn tất đơn và ghi nhận
                    thanh toán.
                  </p>
                </div>
                <div className="rounded-xl border border-amber-100 bg-amber-50/50 p-4 space-y-1.5">
                  <span className="text-xs font-bold uppercase text-amber-800">
                    Phân quyền nghiêm ngặt (Role Isolation)
                  </span>
                  <p className="text-xs text-amber-700 leading-relaxed">
                    Chủ quán chỉ xem và xác nhận mã cho các đơn thuộc quán mình. Tuyệt đối không thể
                    xem doanh thu hay đơn hàng của quán đối tác khác.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ===================================================================
            TAB 2: SELLER PICKUP VERIFICATION (AT THE COUNTER)
           =================================================================== */}
        {activeTab === "verify_pickup" && (
          <div className="max-w-xl mx-auto space-y-6">
            <div className="rounded-2xl border border-[#E5DFD3] bg-white p-6 shadow-sm space-y-5">
              <div className="text-center space-y-1.5">
                <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F26A3D]/10 text-[#F26A3D]">
                  <ShieldCheck size={28} />
                </span>
                <h3 className="font-serif text-xl font-black text-[#173F35]">
                  Xác nhận mã lấy túi tại quầy
                </h3>
                <p className="text-xs text-gray-500">
                  Quán: <b>{currentUser.name}</b>
                </p>
              </div>

              <form onSubmit={handleVerifyPickup} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold uppercase text-gray-700 mb-2">
                    Nhập mã nhận túi của khách (4 chữ số hoặc CBT-XXXX)
                  </label>
                  <input
                    type="text"
                    placeholder="VD: CBT-4921 hoặc 4921"
                    value={pickupCodeInput}
                    onChange={(e) => setPickupCodeInput(e.target.value)}
                    className="w-full text-center font-mono text-2xl font-black uppercase tracking-widest rounded-xl border-2 border-[#173F35] p-3 focus:outline-none focus:ring-2 focus:ring-[#F26A3D]"
                    required
                  />
                </div>

                <button
                  type="submit"
                  className="w-full rounded-xl bg-[#F26A3D] py-3.5 font-bold text-white shadow-md hover:bg-[#D9562B] transition-all"
                >
                  Xác nhận khách đã nhận túi ✓
                </button>
              </form>

              {verifyResult && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900 text-xs font-semibold flex items-center gap-2 animate-in fade-in">
                  <CheckCircle2 size={18} className="text-emerald-600 flex-shrink-0" />
                  <span>{verifyResult}</span>
                </div>
              )}

              {verifyError && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-900 text-xs font-semibold flex items-center gap-2 animate-in fade-in">
                  <XCircle size={18} className="text-red-600 flex-shrink-0" />
                  <span>{verifyError}</span>
                </div>
              )}
            </div>

            {/* List of today's pending pickups for this store */}
            <div className="rounded-2xl border border-[#E5DFD3] bg-white p-5 shadow-sm space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wide text-gray-700">
                Khách sắp đến lấy túi hôm nay (
                {reservations.filter((r) => r.status === "reserved").length})
              </h4>
              <div className="divide-y divide-gray-100">
                {reservations
                  .filter((r) => r.status === "reserved")
                  .map((res) => (
                    <div key={res.id} className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-mono font-bold text-[#F26A3D]">{res.pickupCode}</span>
                        <span className="ml-2 font-medium text-gray-800">{res.bagTitle}</span>
                        <div className="text-gray-400 text-[11px]">
                          Khách: {res.customerPhone.slice(0, 3)}***{res.customerPhone.slice(-4)} ·
                          Giờ: {res.pickupWindow}
                        </div>
                      </div>
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-bold text-amber-800">
                        Chờ lấy đồ
                      </span>
                    </div>
                  ))}
                {!reservations.filter((r) => r.status === "reserved").length && (
                  <p className="text-xs text-gray-400 py-3 text-center">
                    Chưa có đơn chờ nhận nào tại quán lúc này.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ===================================================================
            TAB 3: DAILY BAGS MANAGEMENT & INVENTORY CONTROL
           =================================================================== */}
        {activeTab === "bags" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-serif text-lg font-bold text-[#173F35]">
                  Danh sách túi cứu bữa hôm nay ({bags.length})
                </h3>
                <p className="text-xs text-gray-500">
                  {currentUser.role === "admin"
                    ? "Admin có thể duyệt túi của quán hoặc tự đăng túi trực tiếp."
                    : "Chủ quán có thể tăng giảm số lượng túi hoặc gửi túi mới chờ duyệt."}
                </p>
              </div>
              <button
                onClick={() => setShowAddBag(true)}
                className="flex items-center gap-1.5 rounded-xl bg-[#173F35] px-4 py-2 text-xs font-bold text-white hover:bg-[#102F27]"
              >
                <Plus size={15} /> Thêm túi mới
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {bags.map((b) => (
                <div
                  key={b.id}
                  className="rounded-2xl border border-[#E5DFD3] bg-white p-4 shadow-sm flex flex-col justify-between space-y-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-[#173F35]">{b.storeName}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          b.status === "published"
                            ? "bg-emerald-100 text-emerald-800"
                            : b.status === "sold_out"
                              ? "bg-red-100 text-red-800"
                              : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {b.status === "published"
                          ? "Đang mở bán"
                          : b.status === "sold_out"
                            ? "Hết hàng"
                            : "Chờ admin duyệt"}
                      </span>
                    </div>

                    <h4 className="font-bold text-gray-900">{b.title}</h4>
                    <p className="text-xs text-gray-500 line-clamp-2">{b.description}</p>

                    <div className="flex items-center justify-between text-xs pt-1 border-t border-gray-100">
                      <span className="text-gray-500">Giá cứu bữa:</span>
                      <span className="font-black text-[#F26A3D]">
                        {b.rescuePrice.toLocaleString("vi-VN")}đ
                      </span>
                    </div>
                  </div>

                  {/* Stock Stepper & Admin Approval Actions */}
                  <div className="space-y-2 pt-2 border-t border-gray-100">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-gray-600">Số lượng còn:</span>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleStockChange(b.id, -1)}
                          disabled={b.stock <= 0}
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-100 disabled:opacity-40"
                          title="Giảm 1 túi"
                        >
                          <Minus size={13} />
                        </button>
                        <span className="font-mono font-bold text-sm w-6 text-center">
                          {b.stock}
                        </span>
                        <button
                          onClick={() => handleStockChange(b.id, 1)}
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-100"
                          title="Tăng 1 túi"
                        >
                          <Plus size={13} />
                        </button>
                      </div>
                    </div>

                    {currentUser.role === "admin" && b.status === "pending_approval" && (
                      <div className="flex items-center gap-2 pt-2">
                        <button
                          onClick={() => handleApproveBag(b.id)}
                          className="flex-1 rounded-lg bg-emerald-600 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                        >
                          Duyệt & Đăng ✓
                        </button>
                        <button
                          onClick={() => handleRejectBag(b.id)}
                          className="flex-1 rounded-lg border border-red-200 bg-red-50 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100"
                        >
                          Không duyệt
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ===================================================================
            TAB 4: RESERVATIONS MONITORING
           =================================================================== */}
        {activeTab === "reservations" && (
          <div className="rounded-2xl border border-[#E5DFD3] bg-white p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-serif text-lg font-bold text-[#173F35]">
                  Danh sách đơn giữ túi ({reservations.length})
                </h3>
                <p className="text-xs text-gray-500">
                  {currentUser.role === "admin"
                    ? "Hiển thị toàn bộ lượt giữ chỗ trên toàn hệ thống."
                    : `Chỉ hiển thị các đơn thuộc ${currentUser.name}.`}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F7F1E5] text-[#173F35] font-bold">
                  <tr>
                    <th className="p-3 rounded-l-lg">Mã nhận túi</th>
                    <th className="p-3">Túi / Quán</th>
                    <th className="p-3">Số điện thoại</th>
                    <th className="p-3">Số tiền</th>
                    <th className="p-3">Khung giờ nhận</th>
                    <th className="p-3">Trạng thái</th>
                    <th className="p-3 rounded-r-lg">Nguồn giới thiệu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {reservations.map((r) => (
                    <tr key={r.id} className="hover:bg-gray-50 transition-colors">
                      <td className="p-3 font-mono font-bold text-[#F26A3D]">{r.pickupCode}</td>
                      <td className="p-3">
                        <div className="font-bold text-gray-800">{r.bagTitle}</div>
                        <div className="text-gray-400 text-[11px]">{r.storeName}</div>
                      </td>
                      <td className="p-3 font-mono">
                        {r.customerPhone.slice(0, 3)}***{r.customerPhone.slice(-4)}
                      </td>
                      <td className="p-3 font-bold">{r.grossAmount.toLocaleString("vi-VN")}đ</td>
                      <td className="p-3 text-gray-600">{r.pickupWindow}</td>
                      <td className="p-3">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            r.status === "delivered"
                              ? "bg-emerald-100 text-emerald-800"
                              : r.status === "reserved"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-gray-100 text-gray-600"
                          }`}
                        >
                          {r.status === "delivered"
                            ? "Đã nhận túi ✓"
                            : r.status === "reserved"
                              ? "Đang giữ chỗ"
                              : r.status}
                        </span>
                      </td>
                      <td className="p-3 text-gray-500">
                        {r.campaignAttribution?.trackedSource || "direct"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ===================================================================
            TAB 5: CAMPAIGN LINKS & QR CODE MANAGEMENT (ADMIN ONLY)
           =================================================================== */}
        {activeTab === "campaigns" && currentUser.role === "admin" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-serif text-lg font-bold text-[#173F35]">
                  Quản lý Poster dán tường & Mã QR Kênh ({campaigns.length})
                </h3>
                <p className="text-xs text-gray-500">
                  Tạo link và QR code riêng biệt cho từng trạm xe buýt, câu lạc bộ sinh viên và
                  poster để đo lường chính xác First-Touch Attribution.
                </p>
              </div>
              <button
                onClick={() => setShowAddCampaign(true)}
                className="flex items-center gap-1.5 rounded-xl bg-[#173F35] px-4 py-2 text-xs font-bold text-white hover:bg-[#102F27]"
              >
                <Plus size={15} /> Tạo mã QR chiến dịch mới
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {campaigns.map((camp) => (
                <div
                  key={camp.id}
                  className="rounded-2xl border border-[#E5DFD3] bg-white p-5 shadow-sm flex gap-4 items-start"
                >
                  <img
                    src={camp.qrUrl}
                    alt={camp.title}
                    className="h-28 w-28 rounded-xl border border-gray-200 p-1 flex-shrink-0"
                  />
                  <div className="flex-1 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-[#F26A3D]">{camp.code}</span>
                      <span className="rounded-full bg-blue-50 text-blue-700 font-bold px-2 py-0.5 text-[10px] uppercase">
                        {camp.channel}
                      </span>
                    </div>
                    <h4 className="font-bold text-gray-900 text-sm">{camp.title}</h4>
                    <p className="text-gray-500">{camp.location}</p>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-gray-100">
                      <div>
                        <span className="text-gray-400 text-[11px]">Số lượt quét:</span>
                        <div className="font-black text-gray-800 text-sm">{camp.scansCount}</div>
                      </div>
                      <div>
                        <span className="text-gray-400 text-[11px]">Đơn đặt giữ:</span>
                        <div className="font-black text-emerald-600 text-sm">
                          {camp.reservationsCount} (
                          {camp.scansCount
                            ? Math.round((camp.reservationsCount / camp.scansCount) * 100)
                            : 0}
                          %)
                        </div>
                      </div>
                    </div>

                    <div className="pt-2 flex items-center gap-2">
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(camp.targetUrl);
                          toast.success("Đã sao chép đường dẫn chiến dịch!");
                        }}
                        className="flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1 text-[11px] font-semibold text-gray-700 hover:bg-gray-50"
                      >
                        <Copy size={11} /> Sao chép link
                      </button>
                      <a
                        href={camp.qrUrl}
                        download={`QR_${camp.code}.png`}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1 rounded-lg bg-[#173F35] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#102F27]"
                      >
                        <Download size={11} /> Tải mã QR in poster
                      </a>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ===================================================================
            TAB 6: GOOGLE SHEETS EXPORT SPECIFICATION & STATUS (ADMIN ONLY)
           =================================================================== */}
        {activeTab === "sheets_export" && currentUser.role === "admin" && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-[#E5DFD3] bg-white p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-serif text-lg font-bold text-[#173F35]">
                    Kiến trúc xuất Google Sheets tự động (00:15 Asia/Ho_Chi_Minh)
                  </h3>
                  <p className="text-xs text-gray-500">
                    Cấu trúc 10 bảng dữ liệu sẵn sàng cho Google Apps Script / Supabase Edge
                    Functions đồng bộ mỗi đêm.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
                  <CheckCircle2 size={14} /> Scheduled at 00:15 Daily
                </span>
              </div>

              {/* Sheet tabs selector */}
              <div className="flex flex-wrap gap-1.5 border-b border-gray-100 pb-3">
                {CBT_GOOGLE_SHEETS_SPEC.map((spec) => (
                  <button
                    key={spec.sheetName}
                    onClick={() => setSelectedSheet(spec.sheetName)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
                      selectedSheet === spec.sheetName
                        ? "bg-[#173F35] text-white"
                        : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                    }`}
                  >
                    {spec.sheetName}
                  </button>
                ))}
              </div>

              {/* Selected sheet details */}
              {(() => {
                const spec = CBT_GOOGLE_SHEETS_SPEC.find((s) => s.sheetName === selectedSheet);
                if (!spec) return null;
                return (
                  <div className="space-y-4 text-xs">
                    <div className="rounded-xl bg-[#F7F1E5] p-3 border border-[#E5DFD3]">
                      <b>Mô tả:</b> {spec.description}
                      <div className="mt-1 text-gray-500 font-mono text-[11px]">
                        Deduplication Key: <b>{spec.dedupeKey}</b>
                      </div>
                    </div>

                    <div>
                      <span className="font-bold text-gray-700 uppercase">
                        Danh sách cột (Columns):
                      </span>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {spec.columns.map((col) => (
                          <span
                            key={col}
                            className="rounded-md border border-gray-200 bg-white px-2 py-1 font-mono text-[11px] text-gray-800"
                          >
                            {col}
                          </span>
                        ))}
                      </div>
                    </div>

                    {spec.kpiFormulas && (
                      <div>
                        <span className="font-bold text-gray-700 uppercase">
                          Công thức tự động (Formulas):
                        </span>
                        <ul className="mt-1 list-disc pl-5 space-y-0.5 text-gray-600 font-mono text-[11px]">
                          {spec.kpiFormulas.map((formula, idx) => (
                            <li key={idx}>{formula}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="pt-2">
                      <button
                        onClick={() => {
                          const csvText = generateSheetCsvPreview(spec.sheetName, [
                            {
                              date_vn: "2026-11-21",
                              total_bags_published: bags.length,
                              total_bags_reserved: reservations.length,
                              total_pickups_completed: deliveredCount,
                              pickup_completion_rate: pickupRate + "%",
                              gross_merchandise_value_gmv: totalGMV,
                              merchant_payable_75pct: totalGMV * 0.75,
                              platform_net_revenue_25pct: totalGMV * 0.25,
                              unique_reserving_customers: 2,
                              new_registered_customers: 2,
                              active_sellers_count: 2,
                            },
                          ]);
                          const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement("a");
                          a.href = url;
                          a.download = `CBT_Export_${spec.sheetName}_${new Date().toISOString().slice(0, 10)}.csv`;
                          a.click();
                          URL.revokeObjectURL(url);
                          toast.success(`Đã xuất file xem trước: ${spec.sheetName}.csv`);
                        }}
                        className="flex items-center gap-1.5 rounded-xl bg-[#173F35] px-4 py-2 font-bold text-white hover:bg-[#102F27]"
                      >
                        <Download size={14} /> Xuất file CSV mẫu ({spec.sheetName})
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        )}
      </div>

      {/* Modal: Add Daily Bag */}
      {showAddBag && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-[#F7F1E5] p-6 shadow-2xl border border-[#E5DFD3] space-y-4">
            <div className="flex items-center justify-between border-b border-[#E5DFD3] pb-3">
              <h3 className="font-serif text-lg font-bold text-[#173F35]">
                {currentUser.role === "admin"
                  ? "Đăng trực tiếp túi cứu bữa"
                  : "Gửi túi mới chờ admin duyệt"}
              </h3>
              <button
                onClick={() => setShowAddBag(false)}
                className="text-gray-400 hover:text-gray-700"
              >
                <XCircle size={20} />
              </button>
            </div>

            <form onSubmit={handleCreateBag} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">Tên túi đồ ăn</label>
                <input
                  type="text"
                  placeholder="VD: Túi cơm gà mật ong cuối ngày"
                  value={newBagTitle}
                  onChange={(e) => setNewBagTitle(e.target.value)}
                  className="w-full rounded-lg border border-[#E5DFD3] p-2 bg-white"
                  required
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Loại món</label>
                <select
                  value={newBagCategory}
                  onChange={(e) =>
                    setNewBagCategory(e.target.value as DailyRescueBagItem["category"])
                  }
                  className="w-full rounded-lg border border-[#E5DFD3] p-2 bg-white"
                >
                  <option value="dinner">Bữa tối / Cơm mặn</option>
                  <option value="bakery">Tiệm bánh ngọt / Bánh mì</option>
                  <option value="vegetarian">Món chay thanh nhẹ</option>
                  <option value="cafe">Cà phê & Đồ uống</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold mb-1">Giá gốc (đ)</label>
                  <input
                    type="number"
                    value={newBagOrigPrice}
                    onChange={(e) => setNewBagOrigPrice(Number(e.target.value))}
                    className="w-full rounded-lg border border-[#E5DFD3] p-2 bg-white"
                    required
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Giá cứu bữa (đ)</label>
                  <input
                    type="number"
                    value={newBagRescuePrice}
                    onChange={(e) => setNewBagRescuePrice(Number(e.target.value))}
                    className="w-full rounded-lg border border-[#E5DFD3] p-2 bg-white"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold mb-1">Số lượng túi mở bán hôm nay</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={newBagStock}
                  onChange={(e) => setNewBagStock(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#E5DFD3] p-2 bg-white"
                  required
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddBag(false)}
                  className="rounded-lg px-4 py-2 bg-white border border-gray-200 font-semibold"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="rounded-lg px-5 py-2 bg-[#173F35] font-bold text-white hover:bg-[#102F27]"
                >
                  {currentUser.role === "admin" ? "Đăng ngay ✓" : "Gửi admin duyệt"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add Campaign */}
      {showAddCampaign && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-[#F7F1E5] p-6 shadow-2xl border border-[#E5DFD3] space-y-4">
            <div className="flex items-center justify-between border-b border-[#E5DFD3] pb-3">
              <h3 className="font-serif text-lg font-bold text-[#173F35]">
                Tạo chiến dịch Poster / Mã QR mới
              </h3>
              <button
                onClick={() => setShowAddCampaign(false)}
                className="text-gray-400 hover:text-gray-700"
              >
                <XCircle size={20} />
              </button>
            </div>

            <form onSubmit={handleCreateCampaign} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">Tên chiến dịch</label>
                <input
                  type="text"
                  placeholder="VD: Poster Cột Điện Ngã Tư Hàng Xanh"
                  value={newCampTitle}
                  onChange={(e) => setNewCampTitle(e.target.value)}
                  className="w-full rounded-lg border border-[#E5DFD3] p-2 bg-white"
                  required
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Mã chiến dịch (Code)</label>
                <input
                  type="text"
                  placeholder="VD: POSTER_HANG_XANH_01"
                  value={newCampCode}
                  onChange={(e) => setNewCampCode(e.target.value)}
                  className="w-full rounded-lg border border-[#E5DFD3] p-2 bg-white font-mono uppercase"
                  required
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Địa điểm / Vị trí dán</label>
                <input
                  type="text"
                  placeholder="VD: Trạm xe buýt ngã tư Hàng Xanh, Bình Thạnh"
                  value={newCampLocation}
                  onChange={(e) => setNewCampLocation(e.target.value)}
                  className="w-full rounded-lg border border-[#E5DFD3] p-2 bg-white"
                  required
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Kênh triển khai</label>
                <select
                  value={newCampChannel}
                  onChange={(e) => setNewCampChannel(e.target.value as PosterCampaign["channel"])}
                  className="w-full rounded-lg border border-[#E5DFD3] p-2 bg-white"
                >
                  <option value="poster">Poster dán tường / Cột điện</option>
                  <option value="club">Câu lạc bộ sinh viên trường ĐH</option>
                  <option value="social">Mạng xã hội (Facebook, TikTok)</option>
                  <option value="direct">Trực tiếp tại quầy quán</option>
                </select>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddCampaign(false)}
                  className="rounded-lg px-4 py-2 bg-white border border-gray-200 font-semibold"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="rounded-lg px-5 py-2 bg-[#173F35] font-bold text-white hover:bg-[#102F27]"
                >
                  Tạo mã QR & Lưu ✓
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
