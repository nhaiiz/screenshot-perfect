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
  Layers,
  Leaf,
  LogOut,
  MapPin,
  Menu,
  Minus,
  Phone,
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

  // Search & Filter States
  const [resSearch, setResSearch] = useState("");
  const [bagFilter, setBagFilter] = useState<"all" | "published" | "sold_out">("all");

  const refreshData = () => {
    setBags(mockMarketplace.getBags());
    setReservations(mockMarketplace.getReservations("admin"));
    setCampaigns(mockMarketplace.getCampaigns());
    setCustomers(mockMarketplace.getCustomers());
  };

  const handleLogout = () => {
    sessionStorage.removeItem("cbt_admin_preview");
    sessionStorage.removeItem("cbt_admin_user");
    toast.info("Đã đăng xuất khỏi cổng Quản trị.");
    void navigate({ to: "/admin/login" });
  };

  // Stock update stepper
  const handleStockDelta = (bagId: string, delta: number) => {
    try {
      mockMarketplace.updateBagStock(bagId, delta, "admin");
      refreshData();
      toast.success(delta > 0 ? "Đã tăng số lượng túi" : "Đã giảm số lượng túi");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Không thể cập nhật số lượng.");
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
            <span>Cứu Bữa Tối · Admin Portal</span>
          </Link>

          <span className="hidden lg:inline-flex text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/10 text-emerald-200">
            Track A · Market Validation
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
            <span className="hidden md:inline font-semibold">{MOCK_ADMIN_USER.name}</span>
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
            <div>Cứu Bữa Tối · Track A MVP</div>
            <div className="text-stone-400">12 Modules · Không chia sẻ PII</div>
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
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-900 flex items-start justify-between gap-4">
              <div className="flex items-start gap-2.5">
                <Info size={18} className="text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Môi trường Kiểm thử Thị trường (Track A): </span>
                  Tất cả giao dịch, túi đồ ăn và mã nhận là dữ liệu thử nghiệm nội bộ phục vụ xác
                  thực hành vi khách hàng. Không có giao dịch thanh toán trực tuyến hoặc giải ngân
                  thật.
                </div>
              </div>
              <button
                type="button"
                onClick={refreshData}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-200/80 hover:bg-amber-200 font-semibold text-amber-900 text-xs transition-colors"
              >
                Làm mới dữ liệu
              </button>
            </div>

            {/* ===================================================================
                MODULE 1: OVERVIEW
                =================================================================== */}
            {activeTab === "overview" && (
              <div className="space-y-6">
                <div>
                  <h1 className="font-serif text-2xl md:text-3xl font-bold text-[#173F35]">
                    Tổng quan Vận hành hôm nay
                  </h1>
                  <p className="text-stone-600 text-xs mt-1">
                    Chỉ số thực tế về lượt giữ chỗ, số túi cứu bữa và hiệu quả chiến dịch.
                  </p>
                </div>

                {/* KPI Cards */}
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

                {/* Quick Actions */}
                <div className="bg-white p-6 rounded-2xl border border-stone-200 space-y-4">
                  <div className="font-serif text-lg font-bold text-[#173F35]">
                    Thao tác nhanh cho Admin
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => setActiveTab("verify_pickup")}
                      className="px-4 py-2.5 rounded-xl bg-[#F26A3D] text-white font-bold text-xs flex items-center gap-2 hover:bg-[#d8582d] transition-colors shadow-xs"
                    >
                      <QrCode size={15} />
                      <span>Xác nhận mã nhận túi tại quầy</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("bags");
                        setShowAddBag(true);
                      }}
                      className="px-4 py-2.5 rounded-xl bg-[#173F35] text-white font-bold text-xs flex items-center gap-2 hover:bg-[#123129] transition-colors shadow-xs"
                    >
                      <Plus size={15} />
                      <span>Đăng túi cứu bữa mới</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("sheets_export")}
                      className="px-4 py-2.5 rounded-xl border border-stone-300 text-stone-700 font-bold text-xs flex items-center gap-2 hover:bg-stone-50 transition-colors"
                    >
                      <FileSpreadsheet size={15} />
                      <span>Xuất dữ liệu 10 Bảng tính (CSV UTF-8)</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ===================================================================
                MODULE 2: STORES
                =================================================================== */}
            {activeTab === "stores" && (
              <div className="space-y-6">
                <div>
                  <h1 className="font-serif text-2xl md:text-3xl font-bold text-[#173F35]">
                    Quản lý Cửa hàng Đối tác
                  </h1>
                  <p className="text-stone-600 text-xs mt-1">
                    Danh sách các quán ăn, tiệm bánh tham gia cứu bữa tối tại TP. Hồ Chí Minh.
                  </p>
                </div>

                <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-2xs">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-stone-50 border-b border-stone-200 font-bold text-stone-600 uppercase tracking-wider">
                        <tr>
                          <th className="p-3.5 pl-5">Tên quán</th>
                          <th className="p-3.5">Loại hình</th>
                          <th className="p-3.5">Địa chỉ</th>
                          <th className="p-3.5">Khu vực</th>
                          <th className="p-3.5">Trạng thái</th>
                          <th className="p-3.5 pr-5 text-right">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {[
                          {
                            id: "str_banh_moi",
                            name: "Tiệm Bánh Mới",
                            category: "Tiệm bánh",
                            address: "124 Nguyễn Trãi, Phường 3",
                            district: "Quận 5",
                            status: "Đang hoạt động",
                          },
                          {
                            id: "str_com_coba",
                            name: "Bếp Cơm Cô Ba",
                            category: "Cơm nhà / Bữa tối",
                            address: "48 Lê Thị Riêng, Bến Thành",
                            district: "Quận 1",
                            status: "Đang hoạt động",
                          },
                          {
                            id: "str_chay_an",
                            name: "Cơm Chay An Lành",
                            category: "Món chay",
                            address: "215 Nam Kỳ Khởi Nghĩa",
                            district: "Quận 3",
                            status: "Đang hoạt động",
                          },
                          {
                            id: "str_cafe_moc",
                            name: "Cà Phê Mộc Sài Gòn",
                            category: "Cà phê & Bánh",
                            address: "12 Đặng Dung, Tân Định",
                            district: "Quận 1",
                            status: "Đang hoạt động",
                          },
                        ].map((s) => (
                          <tr key={s.id} className="hover:bg-stone-50/80 transition-colors">
                            <td className="p-3.5 pl-5 font-bold text-[#173F35]">{s.name}</td>
                            <td className="p-3.5 text-stone-600">{s.category}</td>
                            <td className="p-3.5 text-stone-600">{s.address}</td>
                            <td className="p-3.5 font-medium">{s.district}</td>
                            <td className="p-3.5">
                              <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
                                {s.status}
                              </span>
                            </td>
                            <td className="p-3.5 pr-5 text-right">
                              <button
                                type="button"
                                onClick={() => toast.info(`Đang mở hồ sơ quản trị của ${s.name}`)}
                                className="text-emerald-700 hover:text-emerald-800 font-semibold"
                              >
                                Xem túi quán →
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* ===================================================================
                MODULE 3: DAILY BAGS
                =================================================================== */}
            {activeTab === "bags" && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div>
                    <h1 className="font-serif text-2xl md:text-3xl font-bold text-[#173F35]">
                      Quản lý Túi Cứu Bữa Hôm Nay
                    </h1>
                    <p className="text-stone-600 text-xs mt-1">
                      Cập nhật tồn kho, mở bán hoặc tạm dừng túi cứu bữa của các quán.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAddBag(!showAddBag)}
                    className="px-4 py-2.5 rounded-xl bg-[#173F35] text-white font-bold text-xs flex items-center gap-2 hover:bg-[#123129] transition-colors"
                  >
                    <Plus size={15} />
                    <span>Thêm túi mới</span>
                  </button>
                </div>

                {/* Add Bag Modal/Form */}
                {showAddBag && (
                  <form
                    onSubmit={handleCreateBag}
                    className="bg-white p-6 rounded-2xl border-2 border-[#173F35]/20 shadow-sm space-y-4 animate-in fade-in duration-200"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="font-serif font-bold text-lg text-[#173F35]">
                        Đăng túi cứu bữa mới
                      </h3>
                      <button
                        type="button"
                        onClick={() => setShowAddBag(false)}
                        className="text-stone-400 hover:text-stone-700"
                      >
                        <X size={18} />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                      <div>
                        <label className="block font-semibold text-stone-700 mb-1">
                          Cửa hàng đối tác
                        </label>
                        <select
                          value={newBagStore}
                          onChange={(e) => setNewBagStore(e.target.value)}
                          className="w-full p-2.5 rounded-xl border border-stone-300"
                        >
                          <option value="str_banh_moi">Tiệm Bánh Mới (Quận 5)</option>
                          <option value="str_com_coba">Bếp Cơm Cô Ba (Quận 1)</option>
                          <option value="str_chay_an">Cơm Chay An Lành (Quận 3)</option>
                          <option value="str_cafe_moc">Cà Phê Mộc (Quận 1)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block font-semibold text-stone-700 mb-1">Tên túi</label>
                        <input
                          type="text"
                          required
                          value={newBagTitle}
                          onChange={(e) => setNewBagTitle(e.target.value)}
                          placeholder="Ví dụ: Túi cơm gia đình cuối ngày"
                          className="w-full p-2.5 rounded-xl border border-stone-300"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-stone-700 mb-1">
                          Giá gốc (đ)
                        </label>
                        <input
                          type="number"
                          required
                          value={newBagOrigPrice}
                          onChange={(e) => setNewBagOrigPrice(Number(e.target.value))}
                          className="w-full p-2.5 rounded-xl border border-stone-300"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-stone-700 mb-1">
                          Giá cứu bữa (đ)
                        </label>
                        <input
                          type="number"
                          required
                          value={newBagRescuePrice}
                          onChange={(e) => setNewBagRescuePrice(Number(e.target.value))}
                          className="w-full p-2.5 rounded-xl border border-stone-300"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-stone-700 mb-1">
                          Số lượng túi mở bán
                        </label>
                        <input
                          type="number"
                          min={1}
                          required
                          value={newBagStock}
                          onChange={(e) => setNewBagStock(Number(e.target.value))}
                          className="w-full p-2.5 rounded-xl border border-stone-300"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-stone-700 mb-1">Danh mục</label>
                        <select
                          value={newBagCategory}
                          onChange={(e) =>
                            setNewBagCategory(e.target.value as DailyRescueBagItem["category"])
                          }
                          className="w-full p-2.5 rounded-xl border border-stone-300"
                        >
                          <option value="dinner">Bữa tối</option>
                          <option value="bakery">Tiệm bánh</option>
                          <option value="vegetarian">Món chay</option>
                          <option value="cafe">Cà phê</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setShowAddBag(false)}
                        className="px-4 py-2 rounded-xl border border-stone-200 text-stone-600 text-xs font-semibold"
                      >
                        Hủy
                      </button>
                      <button
                        type="submit"
                        className="px-5 py-2 rounded-xl bg-[#F26A3D] text-white text-xs font-bold hover:bg-[#d8582d]"
                      >
                        Đăng túi ngay
                      </button>
                    </div>
                  </form>
                )}

                {/* Bags Table */}
                <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-2xs">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-stone-50 border-b border-stone-200 font-bold text-stone-600 uppercase tracking-wider">
                        <tr>
                          <th className="p-3.5 pl-5">Túi cứu bữa</th>
                          <th className="p-3.5">Quán</th>
                          <th className="p-3.5">Giờ nhận</th>
                          <th className="p-3.5">Giá cứu</th>
                          <th className="p-3.5">Tồn kho</th>
                          <th className="p-3.5">Trạng thái</th>
                          <th className="p-3.5 pr-5 text-right">Điều chỉnh</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {bags.map((b) => (
                          <tr key={b.id} className="hover:bg-stone-50/80 transition-colors">
                            <td className="p-3.5 pl-5">
                              <div className="font-bold text-[#173F35]">{b.title}</div>
                              <div className="text-[11px] text-stone-500 line-clamp-1">
                                {b.description}
                              </div>
                            </td>
                            <td className="p-3.5 font-medium">{b.storeName}</td>
                            <td className="p-3.5 text-stone-600">{b.pickupWindow}</td>
                            <td className="p-3.5 font-bold text-[#F26A3D]">
                              {formatPrice(b.rescuePrice)}
                            </td>
                            <td className="p-3.5">
                              <span className="font-bold text-stone-800">{b.stock}</span> /{" "}
                              {b.initialStock}
                            </td>
                            <td className="p-3.5">
                              {b.stock <= 0 ? (
                                <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-bold">
                                  Hết hàng
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                  Đang bán
                                </span>
                              )}
                            </td>
                            <td className="p-3.5 pr-5 text-right">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleStockDelta(b.id, -1)}
                                  disabled={b.stock <= 0}
                                  className="w-7 h-7 rounded-lg border border-stone-200 flex items-center justify-center text-stone-600 hover:bg-stone-100 disabled:opacity-30"
                                  title="Giảm 1 túi"
                                >
                                  <Minus size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleStockDelta(b.id, 1)}
                                  className="w-7 h-7 rounded-lg border border-stone-200 flex items-center justify-center text-stone-600 hover:bg-stone-100"
                                  title="Tăng 1 túi"
                                >
                                  <Plus size={13} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* ===================================================================
                MODULE 4: RESERVATIONS
                =================================================================== */}
            {activeTab === "reservations" && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div>
                    <h1 className="font-serif text-2xl md:text-3xl font-bold text-[#173F35]">
                      Danh sách Đơn Giữ Túi
                    </h1>
                    <p className="text-stone-600 text-xs mt-1">
                      Toàn bộ lượt đặt chỗ của khách hàng và trạng thái nhận tại quầy.
                    </p>
                  </div>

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
                </div>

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
              </div>
            )}

            {/* ===================================================================
                MODULE 5: VERIFY PICKUP
                =================================================================== */}
            {activeTab === "verify_pickup" && (
              <div className="space-y-6 max-w-xl mx-auto">
                <div className="text-center">
                  <h1 className="font-serif text-2xl md:text-3xl font-bold text-[#173F35]">
                    Xác nhận Nhận món tại Quầy
                  </h1>
                  <p className="text-stone-600 text-xs mt-1">
                    Nhập mã nhận dạng CBT-XXXX khách cung cấp để hoàn tất đơn và giải phóng giữ chỗ.
                  </p>
                </div>

                <div className="bg-white p-6 md:p-8 rounded-3xl border border-stone-200 shadow-sm space-y-6">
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
                  </form>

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
                </div>
              </div>
            )}

            {/* ===================================================================
                MODULE 6: CUSTOMERS & ONBOARDING SURVEY
                =================================================================== */}
            {activeTab === "customers" && (
              <div className="space-y-6">
                <div>
                  <h1 className="font-serif text-2xl md:text-3xl font-bold text-[#173F35]">
                    Khách hàng & Khảo sát Tiếp cận
                  </h1>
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
                    <h1 className="font-serif text-2xl md:text-3xl font-bold text-[#173F35]">
                      Chiến dịch & Điểm dán Poster QR
                    </h1>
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
                  <h1 className="font-serif text-2xl md:text-3xl font-bold text-[#173F35]">
                    Đăng ký Thông báo Hết hàng (Waitlist)
                  </h1>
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
    </div>
  );
}
