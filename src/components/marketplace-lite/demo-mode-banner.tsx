import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { FlaskConical, LogIn, LogOut, RotateCcw, ChevronDown, ChevronUp } from "lucide-react";

export function DemoModeBanner() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/v2/auth/session")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setAuthed(Boolean(data.authenticated));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function handleDemoLogin() {
    setBusy(true);
    try {
      await fetch("/api/v2/auth/otp/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "demo@example.com", code: "123456" }),
      });
      window.location.reload();
    } finally {
      setBusy(false);
    }
  }

  async function handleDemoLogout() {
    setBusy(true);
    try {
      await fetch("/api/v2/auth/logout", { method: "POST" });
      window.location.reload();
    } finally {
      setBusy(false);
    }
  }

  async function handleResetDemo() {
    setBusy(true);
    try {
      await fetch("/api/v2/demo/reset", { method: "POST" });
      window.location.reload();
    } finally {
      setBusy(false);
    }
  }

  if (collapsed) {
    return (
      <div
        data-testid="demo-mode-banner"
        style={{
          position: "fixed",
          bottom: 12,
          right: 12,
          zIndex: 60,
          background: "#fffcf7",
          border: "1px solid #f2d4c4",
          borderRadius: 999,
          padding: "6px 12px",
          display: "inline-flex",
          alignItems: "center",
          gap: 8,
          fontSize: 12,
          fontWeight: 600,
          color: "#1f1a17",
        }}
      >
        <FlaskConical size={14} className="text-[#c3441b]" aria-hidden="true" />
        <span>Demo Mode</span>
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-label="Mở thanh điều khiển Demo"
          style={{ display: "inline-flex", alignItems: "center", cursor: "pointer" }}
        >
          <ChevronUp size={14} />
        </button>
      </div>
    );
  }

  return (
    <aside
      data-testid="demo-mode-banner"
      aria-label="Chế độ Demo cục bộ"
      style={{
        position: "fixed",
        bottom: 12,
        right: 12,
        zIndex: 60,
        maxWidth: "calc(100vw - 24px)",
        background: "rgba(255, 252, 247, 0.96)",
        backdropFilter: "blur(8px)",
        border: "1px solid #f2d4c4",
        borderRadius: 16,
        padding: "8px 12px",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "8px 12px",
        fontSize: 12,
        color: "#1f1a17",
      }}
    >
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700, color: "#c3441b" }}>
        <FlaskConical size={14} aria-hidden="true" />
        <span>Chế độ Demo cục bộ</span>
      </span>

      <span style={{ color: "#6e655f" }}>Dữ liệu giả lập · Không kết nối máy chủ thật</span>

      <div style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        {authed ? (
          <button
            type="button"
            disabled={busy}
            onClick={handleDemoLogout}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: "4px 10px",
              borderRadius: 999,
              border: "1px solid #ebe3db",
              background: "#ffffff",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <LogOut size={12} aria-hidden="true" />
            <span>Đăng xuất Demo</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={handleDemoLogin}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: "4px 10px",
              borderRadius: 999,
              border: "1px solid #e55a2b",
              background: "#fbeae1",
              color: "#c3441b",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <LogIn size={12} aria-hidden="true" />
            <span>Đăng nhập Demo</span>
          </button>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={handleResetDemo}
          data-testid="demo-reset-btn"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            padding: "4px 10px",
            borderRadius: 999,
            border: "1px solid #ebe3db",
            background: "#ffffff",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          <RotateCcw size={12} aria-hidden="true" />
          <span>Đặt lại dữ liệu</span>
        </button>

        <Link to="/my-reservations" style={{ textDecoration: "underline", color: "#1f1a17", fontWeight: 600 }}>
          Vé của tôi
        </Link>
        <Link to="/admin" style={{ textDecoration: "underline", color: "#1f1a17", fontWeight: 600 }}>
          Admin Demo
        </Link>

        <button
          type="button"
          onClick={() => setCollapsed(true)}
          aria-label="Thu gọn thanh Demo"
          style={{ display: "inline-flex", alignItems: "center", padding: 4, cursor: "pointer" }}
        >
          <ChevronDown size={14} />
        </button>
      </div>
    </aside>
  );
}
