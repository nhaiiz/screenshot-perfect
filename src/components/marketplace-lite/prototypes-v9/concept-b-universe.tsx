import { useState, useRef, useEffect } from "react";
import { ArrowRight, Compass, Sparkles, Orbit, Clock3, Eye, Zap } from "lucide-react";
import gsap from "gsap";
import { catalog, formatPrice } from "@/lib/marketplace/catalog";

/**
 * CONCEPT B: FLOATING FOOD UNIVERSE
 * "Vũ Trụ Ẩm Thực Không Gian"
 *
 * Artistic Direction:
 * Surreal, zero-gravity culinary cosmos.
 * The 4 dishes float as celestial gastronomic bodies in 2.5D space at varying
 * depths and scales against a deep botanical midnight canvas (#07130F).
 * Cursor movement shifts depth parallax; clicking any dish draws it into the
 * central astrolabe HUD with orbital rings and purchase parameters.
 */
export function ConceptBUniverse() {
  const [selectedDishId, setSelectedDishId] = useState<string>(catalog[0]!.id);
  const cosmosRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);

  const selectedDish = catalog.find((item) => item.id === selectedDishId) || catalog[0]!;
  const savings = selectedDish.originalPrice - selectedDish.price;
  const discountPercent = Math.round((savings / selectedDish.originalPrice) * 100);

  // Mouse parallax on desktop
  useEffect(() => {
    const el = cosmosRef.current;
    if (!el) return;

    function handleMouseMove(e: MouseEvent) {
      const { innerWidth, innerHeight } = window;
      const offsetX = (e.clientX - innerWidth / 2) / 35;
      const offsetY = (e.clientY - innerHeight / 2) / 35;

      const celestialBodies = el?.querySelectorAll(".concept-b-celestial-body");
      celestialBodies?.forEach((body, idx) => {
        const factor = (idx + 1) * 0.7;
        gsap.to(body, {
          x: offsetX * factor,
          y: offsetY * factor,
          duration: 1.2,
          ease: "power2.out",
        });
      });
    }

    window.addEventListener("mousemove", handleMouseMove);
    return () => window.removeEventListener("mousemove", handleMouseMove);
  }, []);

  // Animate astrolabe HUD on selection change
  useEffect(() => {
    if (hudRef.current) {
      gsap.fromTo(
        hudRef.current,
        { scale: 0.94, opacity: 0 },
        { scale: 1, opacity: 1, duration: 0.45, ease: "power2.out" }
      );
    }
  }, [selectedDishId]);

  // Random celestial warp
  function handleRandomWarp() {
    const remaining = catalog.filter((d) => d.id !== selectedDishId);
    const randomPick = remaining[Math.floor(Math.random() * remaining.length)] || catalog[0]!;
    setSelectedDishId(randomPick.id);
  }

  // Planetary coordinates and visual scales in the cosmos
  const orbits = [
    { x: "18%", y: "24%", scale: 1.05, ring: "Quỹ đạo A · Cơm nhà" },
    { x: "74%", y: "22%", scale: 0.95, ring: "Quỹ đạo B · Bánh ngọt" },
    { x: "24%", y: "72%", scale: 0.92, ring: "Quỹ đạo C · Chay thanh" },
    { x: "78%", y: "74%", scale: 0.88, ring: "Quỹ đạo D · Cà phê chiều" },
  ];

  return (
    <div className="concept-b-root">
      {/* Cosmos Header */}
      <header className="concept-b-header">
        <div className="concept-b-badge">
          <Orbit size={14} className="text-[#F26A3D] animate-spin" style={{ animationDuration: "8s" }} />
          <span>CONCEPT B · FLOATING FOOD UNIVERSE</span>
        </div>
        <h2 className="concept-b-title">Vũ Trụ Ẩm Thực Phi Trọng Lực</h2>
        <p className="concept-b-subtitle">
          Khám phá 4 thiên thể ẩm thực lơ lửng trong không gian chiều tà. Di chuột để cảm nhận chiều sâu parallax, nhấp vào một hành tinh ẩm thực để khởi động vòng định vị Astrolabe.
        </p>

        <div className="concept-b-actions">
          <button type="button" onClick={handleRandomWarp} className="concept-b-warp-btn">
            <Sparkles size={15} />
            <span>Định vị ngẫu nhiên</span>
          </button>
        </div>
      </header>

      {/* Zero-Gravity Cosmos Stage */}
      <div ref={cosmosRef} className="concept-b-cosmos-stage">
        {/* Deep Space Background Effects */}
        <div className="concept-b-stars-layer" aria-hidden="true" />
        <div className="concept-b-nebula-glow" aria-hidden="true" />
        <div className="concept-b-giant-text-bg" aria-hidden="true">
          FOOD UNIVERSE
        </div>

        {/* Orbit Grid Wireframe Lines */}
        <svg className="concept-b-orbit-svg" aria-hidden="true">
          <circle cx="50%" cy="50%" r="38%" className="concept-b-orbit-line" />
          <circle cx="50%" cy="50%" r="24%" className="concept-b-orbit-line--dash" />
        </svg>

        {/* 4 Floating Celestial Food Objects */}
        {catalog.map((dish, idx) => {
          const orbit = orbits[idx % orbits.length]!;
          const isTarget = dish.id === selectedDishId;

          return (
            <div
              key={dish.id}
              className={`concept-b-celestial-body ${isTarget ? "is-target" : ""}`}
              style={{
                left: orbit.x,
                top: orbit.y,
                transform: `translate(-50%, -50%) scale(${isTarget ? 1.12 : orbit.scale})`,
              }}
              onClick={() => setSelectedDishId(dish.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  setSelectedDishId(dish.id);
                }
              }}
              aria-label={`Quan sát thiên thể ${dish.title}`}
            >
              {/* Planetary Corona Glow */}
              <div className="concept-b-planet-corona" />

              {/* Floating Spherical Food Orb */}
              <div className="concept-b-planet-orb">
                <img
                  src={dish.image}
                  alt={dish.title}
                  className="concept-b-planet-img"
                />
                <div className="concept-b-planet-atmosphere" />
              </div>

              {/* Planetary Satellite Ring Label */}
              <div className="concept-b-planet-label">
                <span className="concept-b-planet-name">{dish.title}</span>
                <span className="concept-b-planet-price">{formatPrice(dish.price)}</span>
              </div>
            </div>
          );
        })}

        {/* Central / Anchored Astrolabe HUD */}
        <div ref={hudRef} className="concept-b-astrolabe-hud">
          <div className="concept-b-hud-inner">
            <div className="concept-b-hud-origin">
              <span className="concept-b-hud-dot" />
              <span>ĐANG KHÓA MỤC TIÊU · {selectedDish.district}</span>
            </div>

            <h3 className="concept-b-hud-title">{selectedDish.title}</h3>
            <p className="concept-b-hud-merchant">{selectedDish.store}</p>
            <p className="concept-b-hud-desc">{selectedDish.description}</p>

            <div className="concept-b-hud-stats">
              <div className="concept-b-hud-stat">
                <span className="concept-b-stat-k">Cửa sổ thời gian</span>
                <span className="concept-b-stat-v">{selectedDish.pickup}</span>
              </div>
              <div className="concept-b-hud-stat">
                <span className="concept-b-stat-k">Cứu bữa</span>
                <span className="concept-b-stat-v text-[#F26A3D]">-{discountPercent}%</span>
              </div>
              <div className="concept-b-hud-stat">
                <span className="concept-b-stat-k">Giá cứu</span>
                <span className="concept-b-stat-v text-[#22C55E]">{formatPrice(selectedDish.price)}</span>
              </div>
            </div>

            <a
              href={`/bags/${selectedDish.id}`}
              className="concept-b-hud-cta"
            >
              <span>Hạ cánh & Đặt phần ăn này</span>
              <ArrowRight size={14} />
            </a>
          </div>
        </div>
      </div>

      {/* Asset Audit Callout */}
      <div className="concept-asset-report concept-asset-report--dark">
        <strong>Phân tích tài sản hình ảnh (Concept B):</strong>
        <p>
          Concept B ứng dụng hiệu ứng quả cầu thiên thể (spherical planet orb) kết hợp vòng ánh sáng corona và quỹ đạo 2.5D.
          Để đạt đẳng cấp creative studio quốc tế: Cần 4 ảnh Food Render / PNG trong suốt không nền (bento box lơ lửng, túi bánh croissant mở hé, bát cơm chay nghi ngút khói) để các hạt ánh sáng vũ trụ và vòng quỹ đạo SVG có thể luồn lách ra phía trước và sau món ăn chân thực.
        </p>
      </div>
    </div>
  );
}
