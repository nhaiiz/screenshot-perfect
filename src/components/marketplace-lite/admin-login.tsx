import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  Eye,
  EyeOff,
  Leaf,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { AdminAuthError, hasAdminAccess, loginAdmin } from "@/lib/marketplace/admin-auth";

export function AdminLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void hasAdminAccess(controller.signal)
      .then((allowed) => {
        if (allowed && !controller.signal.aborted) void navigate({ to: "/admin", replace: true });
      })
      .catch(() => {
        // A failed session check leaves the password form available.
      });
    return () => controller.abort();
  }, [navigate]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMessage(null);

    try {
      await loginAdmin(email, password);
      setPassword("");
      toast.success("Đăng nhập quản trị thành công!");
      void navigate({ to: "/admin", replace: true });
    } catch (error) {
      const code = error instanceof AdminAuthError ? error.code : "UNAVAILABLE";
      const messages = {
        CREDENTIALS: "Email hoặc mật khẩu không chính xác.",
        FORBIDDEN: "Tài khoản này không có quyền quản trị.",
        CSRF: "Phiên xác thực đã thay đổi. Vui lòng thử đăng nhập lại.",
        UNAVAILABLE: "Chưa thể hoàn tất xác thực quản trị. Vui lòng thử lại.",
      };
      setErrorMessage(messages[code]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F1E5] flex flex-col justify-center items-center px-4 py-12 text-[#173F35]">
      {/* Brand Header */}
      <div className="text-center mb-8">
        <Link to="/" className="inline-flex items-center gap-2.5 font-serif font-bold text-2xl">
          <span className="w-10 h-10 rounded-2xl bg-[#173F35] text-white flex items-center justify-center shadow-md">
            <Leaf size={20} />
          </span>
          <span className="text-[#173F35]">Vừa Ngon Vừa Hời</span>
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
            Dành riêng cho nhân sự vận hành Vừa Ngon Vừa Hời và điều phối túi cứu bữa.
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
              placeholder="admin@example.com"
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
          ← Quay lại trang chủ Vừa Ngon Vừa Hời
        </Link>
      </div>
    </div>
  );
}
