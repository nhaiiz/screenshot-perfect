import { useState, useEffect } from "react";
import type { Listing } from "@/lib/marketplace/catalog";
import {
  getVietnamCurrentMinutes,
  isPickupWindowActive,
} from "@/lib/marketplace/pickup-window";

interface DinnerClockProps {
  listings: readonly Listing[];
}

export function DinnerClock({ listings }: DinnerClockProps) {
  const [currentMinutes, setCurrentMinutes] = useState<number>(() => {
    return getVietnamCurrentMinutes().totalMinutes;
  });
  const [timeDisplay, setTimeDisplay] = useState<string>(() => {
    return getVietnamCurrentMinutes().timeStr;
  });

  useEffect(() => {
    const update = () => {
      const now = getVietnamCurrentMinutes();
      setCurrentMinutes(now.totalMinutes);
      setTimeDisplay(now.timeStr);
    };

    update();
    const interval = setInterval(update, 15000); // Check every 15s
    return () => clearInterval(interval);
  }, []);

  const totalPortions = listings.reduce((sum, item) => sum + item.stock, 0);

  // Distinct verified pickup schedule for A01 stores
  const scheduleItems = [
    {
      timeWindow: "16:30–18:30",
      store: "Quầy Cà Phê Nâu",
      district: "Phú Nhuận",
    },
    {
      timeWindow: "17:30–19:30",
      store: "Lò Bánh Bơ Vàng",
      district: "Quận 3",
    },
    {
      timeWindow: "18:00–19:30",
      store: "Bếp Mầm Xanh",
      district: "Bình Thạnh",
    },
    {
      timeWindow: "18:00–20:00",
      store: "Bếp Mâm Nhỏ",
      district: "Quận 1",
    },
  ];

  return (
    <div
      className="v6-dinner-clock-bar"
      aria-label="Đồng hồ nhịp điệu mở nhận phần ăn buổi tối tại các quán"
    >
      <div className="v6-dinner-clock-inner">
        {/* Left: Prominent Live Clock & Total Inventory */}
        <div className="v6-clock-meta">
          <div className="v6-clock-time-badge">
            <span className="v6-clock-live-dot" />
            <span className="v6-clock-city">SÀI GÒN (GMT+7)</span>
            <span className="v6-clock-digits">{timeDisplay}</span>
          </div>

          <span className="v6-clock-sep" aria-hidden="true">·</span>

          <span className="v6-clock-portions">
            <strong>{totalPortions}</strong> phần ăn sẵn sàng cứu tối nay
          </span>
        </div>

        {/* Right: Compact Pickup Windows (Evaluated Strictly with startTime <= current < endTime) */}
        <div className="v6-windows-ledger" role="list">
          {scheduleItems.map((item) => {
            const isActive = isPickupWindowActive(item.timeWindow, currentMinutes);

            return (
              <div
                key={item.timeWindow + item.district}
                className={`v6-window-chip ${isActive ? "is-active" : ""}`}
                role="listitem"
              >
                <div className="v6-window-header">
                  <span className="v6-window-time">{item.timeWindow}</span>
                  <span
                    className={`v6-window-status ${
                      isActive ? "status-active" : "status-upcoming"
                    }`}
                  >
                    {isActive ? "Đang mở nhận" : "Chưa đến giờ"}
                  </span>
                </div>
                <span className="v6-window-store">
                  {item.store} ({item.district})
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
