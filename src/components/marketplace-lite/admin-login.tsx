import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Leaf,
  Lock,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

export function AdminLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Check if session already exists
  useEffect(() => {
    if (typeof window !== "undefined") {
      const isDev = import.meta.env.DEV;
      const isDevAuth = isDev && sessionStorage.getItem("cbt_admin_preview") === "true";
      if (isDevAuth) {
        void navigate({ to: "/admin" });
      }
    }
  }, [navigate]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMessage(null);

    try {
      // Try BFF auth endpoint
      const response = await fetch("/api/v2/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });

      if (response.ok) {
        const data = await response.json();
        sessionStorage.setItem("cbt_admin_user", JSON.stringify(data.user));
        sessionStorage.setItem("cbt_admin_preview", "true");
        toast.success("Đăng nhập quản trị thành công!");
        void navigate({ to: "/admin" });
        return;
      }

      // If backend auth returned 401 or unavailable
      const errorData = await response.json().catch(() => ({}));
      const code = errorData.error?.code || "UNAUTHENTICATED";

      if (code === "UNAUTHENTICATED") {
        setErrorMessage("Email hoặc mật khẩu không chính xác.");
      } else {
        setErrorMessage(
          "Hệ thống xác thực Supabase chưa sẵn sàng. Trong môi trường dev, vui lòng bấm nút 'Chế độ xem trước vận hành'.",
        );
      }
    } catch {
      setErrorMessage(
        "Không thể kết nối đến máy chủ xác thực. Trong môi trường thử nghiệm, bạn có thể dùng chế độ xem trước.",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleDevPreviewLogin = () => {
    sessionStorage.setItem("cbt_admin_preview", "true");
    sessionStorage.setItem(
      "cbt_admin_user",
      JSON.stringify({
        id: "usr_admin_dev",
        name: "Quản trị viên (Dev Preview)",
        email: "admin@cuubuatoi.vn",
        role: "admin",
      }),
    );
    toast.success("Đã kích hoạt chế độ xem trước Vận hành (Track A Dev Preview)");
    void navigate({ to: "/admin" });
  };

  return (
    <div className="min-h-screen bg-[#F7F1E5] flex flex-col justify-center items-center px-4 py-12 text-[#173F35]">
      {/* Brand Header */}
      <div className="text-center mb-8">
        <Link to="/" className="inline-flex items-center gap-2.5 font-serif font-bold text-2xl">
          <span className="w-10 h-10 rounded-2xl bg-[#173F35] text-white flex items-center justify-center shadow-md">
            <Leaf size={20} />
          </span>
          <span className="text-[#173F35]">Cứu Bữa Tối</span>
        </Link>
        <div className="inline-block mt-3 px-3 py-1 rounded-full bg-[#173F35]/10 text-xs font-semibold uppercase tracking-wider text-[#173F35]">
          Trung tâm điều hành & Quản trị
        </div>
      </div>

      {/* Main Login Card */}
      <div className="w-full max-w-md bg-white rounded-3xl p-8 shadow-md border border-[#173F35]/10 space-y-6">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#173F35]">Đăng nhập Quản trị</h1>
          <p className="text-stone-600 text-xs mt-1">
            Dành riêng cho nhân sự vận hành Cứu Bữa Tối và điều phối túi cứu bữa.
          </p>
        </div>

        {errorMessage && (
          <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-start gap-2.5">
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        <form onSubmit={handleLoginSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="admin-email"
              className="block text-xs font-semibold text-stone-700 mb-1.5"
            >
              Email quản trị
            </label>
            <input
              id="admin-email"
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@cuubuatoi.vn"
              className="w-full px-4 py-2.5 rounded-xl border border-stone-300 text-sm focus:border-[#173F35] focus:ring-2 focus:ring-[#173F35]/20 outline-hidden"
            />
          </div>

          <div>
            <label
              htmlFor="admin-password"
              className="block text-xs font-semibold text-stone-700 mb-1.5"
            >
              Mật khẩu bảo mật
            </label>
            <div className="relative">
              <input
                id="admin-password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-4 pr-10 py-2.5 rounded-xl border border-stone-300 text-sm focus:border-[#173F35] focus:ring-2 focus:ring-[#173F35]/20 outline-hidden"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700"
                aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 rounded-xl bg-[#173F35] hover:bg-[#123129] text-white font-bold text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {loading ? (
              <span>Đang xác thực bảo mật…</span>
            ) : (
              <>
                <Lock size={16} />
                <span>Đăng nhập hệ thống</span>
              </>
            )}
          </button>
        </form>

        {/* Development Preview Mode Bypass */}
        {import.meta.env.DEV && (
          <div className="pt-4 border-t border-stone-100 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                Môi trường thử nghiệm
              </span>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">
                Chỉ dành cho DEV
              </span>
            </div>

            <button
              type="button"
              onClick={handleDevPreviewLogin}
              className="w-full py-2.5 px-4 rounded-xl border border-dashed border-[#173F35]/30 bg-[#173F35]/5 hover:bg-[#173F35]/10 text-[#173F35] text-xs font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <Sparkles size={14} className="text-[#F26A3D]" />
              <span>Mở xem trước Vận hành (Dev Preview)</span>
              <ArrowRight size={14} />
            </button>
          </div>
        )}

        {/* Security Notice */}
        <div className="p-3 bg-stone-50 rounded-xl text-[11px] text-stone-500 flex items-start gap-2 border border-stone-200">
          <ShieldCheck size={14} className="text-emerald-700 shrink-0 mt-0.5" />
          <span>
            Hệ thống bảo vệ phân quyền đa lớp. Người dùng thông thường không có quyền truy cập khu
            vực quản trị.
          </span>
        </div>
      </div>

      <div className="mt-8 text-center text-xs text-stone-500">
        <Link to="/" className="hover:text-[#173F35] underline">
          ← Quay lại trang chủ Cứu Bữa Tối
        </Link>
      </div>
    </div>
  );
}
