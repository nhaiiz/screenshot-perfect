import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { FlaskConical, LogIn, LogOut, RotateCcw, ChevronDown, ChevronUp } from "lucide-react";

export function DemoModeBanner() {
  const [fixtureVerified, setFixtureVerified] = useState<boolean | null>(null);
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    let active = true;

    async function verifyDemoEnvironment() {
      try {
        const statusRes = await fetch("/api/v2/demo/status");
        if (!statusRes.ok) {
          if (active) setFixtureVerified(false);
          return;
        }
        const statusData = await statusRes.json().catch(() => null);
        const verified = Boolean(statusData?.demoMode === true && statusData?.isolated === true);
        if (!active) return;
        setFixtureVerified(verified);
        if (!verified) return;

        const sessionRes = await fetch("/api/v2/auth/session");
        if (sessionRes.ok && active) {
          const sessionData = await sessionRes.json().catch(() => null);
          if (active && sessionData) {
            setAuthed(Boolean(sessionData.authenticated));
          }
        }
      } catch {
        if (active) setFixtureVerified(false);
      }
    }

    void verifyDemoEnvironment();
    return () => {
      active = false;
    };
  }, []);

  async function handleDemoLogin() {
    if (!fixtureVerified) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/v2/auth/otp/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "demo@example.com", code: "123456" }),
      });
      if (!res.ok) {
        setErrorMsg(`Đăng nhập Demo thất bại (${res.status}).`);
        return;
      }
      window.location.reload();
    } catch {
      setErrorMsg("Không thể kết nối Fixture Proxy để đăng nhập Demo.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDemoLogout() {
    if (!fixtureVerified) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/v2/auth/logout", { method: "POST" });
      if (!res.ok) {
        setErrorMsg(`Đăng xuất Demo thất bại (${res.status}).`);
        return;
      }
      window.location.reload();
    } catch {
      setErrorMsg("Không thể kết nối Fixture Proxy để đăng xuất Demo.");
    } finally {
      setBusy(false);
    }
  }

  async function handleResetDemo() {
    if (!fixtureVerified) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/v2/demo/reset", { method: "POST" });
      if (!res.ok) {
        setErrorMsg(`Đặt lại dữ liệu Demo thất bại (${res.status}).`);
        return;
      }
      window.location.reload();
    } catch {
      setErrorMsg("Không thể kết nối Fixture Proxy để đặt lại dữ liệu.");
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
          bottom: "calc(12px + var(--vnvh-m04-sticky-clearance, 0px))",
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
        bottom: "calc(12px + var(--vnvh-m04-sticky-clearance, 0px))",
        right: 12,
        zIndex: 60,
        maxWidth: "calc(100vw - 24px)",
        background: "rgba(255, 252, 247, 0.96)",
        backdropFilter: "blur(8px)",
        border: "1px solid #f2d4c4",
        borderRadius: 16,
        padding: "8px 12px",
        display: "flex",
        flexDirection: "column",
        gap: 6,
        fontSize: 12,
        color: "#1f1a17",
      }}
    >
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 12px" }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700, color: "#c3441b" }}>
          <FlaskConical size={14} aria-hidden="true" />
          <span>Chế độ Demo cục bộ</span>
        </span>

        {fixtureVerified === false ? (
          <span style={{ color: "#b91c1c", fontWeight: 600 }} data-testid="demo-proxy-unverified">
            Chưa kết nối Fixture Proxy (hãy mở http://127.0.0.1:4174)
          </span>
        ) : (
          <span style={{ color: "#6e655f" }}>Dữ liệu giả lập · Cô lập khỏi backend thật</span>
        )}

        <div style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          {fixtureVerified && (
            <>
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
            </>
          )}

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
      </div>

      {errorMsg && (
        <div role="alert" style={{ color: "#b91c1c", fontWeight: 600 }}>
          {errorMsg}
        </div>
      )}
    </aside>
  );
}
