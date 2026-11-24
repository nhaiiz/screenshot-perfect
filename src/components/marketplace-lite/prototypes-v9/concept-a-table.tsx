import { useState, useRef, useEffect } from "react";
import { ArrowRight, RotateCw, Sparkles, Clock3, MapPin, Check, X } from "lucide-react";
import gsap from "gsap";
import { catalog, formatPrice, type Listing } from "@/lib/marketplace/catalog";

/**
 * CONCEPT A: THE INTERACTIVE OVERHEAD DINNER TABLE
 * "Bàn Ăn Tương Tác"
 *
 * Artistic Direction:
 * An overhead flat-lay / bird's-eye view of an authentic communal dinner table.
 * Instead of product cards, the 4 dishes sit on ceramic plates arranged around
 * an illuminated centerpiece. Users can click any plate to inspect its handwritten
 * dining note or click "Xoay bàn tiệc" (Lazy Susan) to rotate dishes into the spotlight.
 */
export function ConceptATable() {
  const [activeDishId, setActiveDishId] = useState<string>(catalog[0]!.id);
  const [rotationAngle, setRotationAngle] = useState(0);
  const tableDiscRef = useRef<HTMLDivElement>(null);
  const noteRef = useRef<HTMLDivElement>(null);

  const activeDish = catalog.find((item) => item.id === activeDishId) || catalog[0]!;
  const savings = activeDish.originalPrice - activeDish.price;
  const discountPercent = Math.round((savings / activeDish.originalPrice) * 100);

  // Rotate table when clicking "Xoay bàn tiệc"
  function handleRotateTable() {
    const currentIndex = catalog.findIndex((item) => item.id === activeDishId);
    const nextIndex = (currentIndex + 1) % catalog.length;
    const nextDish = catalog[nextIndex]!;

    setActiveDishId(nextDish.id);
    const newAngle = rotationAngle + 90;
    setRotationAngle(newAngle);

    if (tableDiscRef.current) {
      gsap.to(tableDiscRef.current, {
        rotation: newAngle,
        duration: 0.8,
        ease: "power3.out",
      });
    }
  }

  // Animate menu note transition on dish change
  useEffect(() => {
    if (noteRef.current) {
      gsap.fromTo(
        noteRef.current,
        { opacity: 0, y: 15, scale: 0.98 },
        { opacity: 1, y: 0, scale: 1, duration: 0.4, ease: "power2.out" }
      );
    }
  }, [activeDishId]);

  // Positions on the circular banquet table (0°, 90°, 180°, 270°)
  const platePositions = [
    { label: "BẮC", top: "12%", left: "50%", transform: "translate(-50%, -50%)" },
    { label: "ĐÔNG", top: "50%", left: "88%", transform: "translate(-50%, -50%)" },
    { label: "NAM", top: "88%", left: "50%", transform: "translate(-50%, -50%)" },
    { label: "TÂY", top: "50%", left: "12%", transform: "translate(-50%, -50%)" },
  ];

  return (
    <div className="concept-a-root">
      {/* Editorial Room Header */}
      <header className="concept-a-header">
        <div className="concept-a-badge">
          <span className="concept-a-badge-dot" />
          <span>CONCEPT A · INTERACTIVE DINNER TABLE</span>
        </div>
        <h2 className="concept-a-title">Bàn Ăn Tương Tác</h2>
        <p className="concept-a-subtitle">
          Góc nhìn từ trên cao của chiếc bàn tiệc chưa khép lại. Chạm hoặc nhấp vào bất kỳ đĩa ăn nào để thưởng lãm, hoặc xoay bàn để khám phá các món ngon tối nay.
        </p>

        <div className="concept-a-actions">
          <button type="button" onClick={handleRotateTable} className="concept-a-rotate-btn">
            <RotateCw size={16} />
            <span>Xoay bàn tiệc (+90°)</span>
          </button>
          <span className="concept-a-counter">4 món ăn sẵn sàng</span>
        </div>
      </header>

      {/* Main Dining Room Canvas */}
      <div className="concept-a-dining-room">
        {/* Tablecloth Canvas with Circular Lazy Susan Platter */}
        <div className="concept-a-table-arena">
          <div className="concept-a-tablecloth-texture" aria-hidden="true" />
          <div className="concept-a-ambient-light" aria-hidden="true" />

          {/* Rotating Dining Disc */}
          <div ref={tableDiscRef} className="concept-a-lazy-susan">
            {/* Centerpiece Candle / Botanical Accent */}
            <div className="concept-a-centerpiece">
              <div className="concept-a-candle-flame" />
              <span className="concept-a-centerpiece-text">CỨU BỮA TỐI</span>
            </div>

            {/* 4 Ceramic Food Plates Distributed on the Disc */}
            {catalog.map((dish, i) => {
              const pos = platePositions[i % platePositions.length]!;
              const isSelected = dish.id === activeDishId;

              return (
                <div
                  key={dish.id}
                  className={`concept-a-plate-setting ${isSelected ? "is-selected" : ""}`}
                  style={{ top: pos.top, left: pos.left, transform: pos.transform }}
                  onClick={() => setActiveDishId(dish.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      setActiveDishId(dish.id);
                    }
                  }}
                  aria-label={`Chọn đĩa ${dish.title}`}
                >
                  {/* Plate Shadow */}
                  <div className="concept-a-plate-shadow" />

                  {/* Ceramic Plate */}
                  <div className="concept-a-ceramic-plate">
                    <img
                      src={dish.image}
                      alt={dish.title}
                      className="concept-a-plate-food-img"
                    />
                    <div className="concept-a-plate-glaze" />
                  </div>

                  {/* Plate Pin / Number */}
                  <span className="concept-a-plate-pin">0{i + 1}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Floating Handwritten Dining Bill / Dish Setting Note */}
        <aside ref={noteRef} className="concept-a-menu-note">
          <div className="concept-a-note-tape" />
          <div className="concept-a-note-header">
            <span className="concept-a-note-kitchen">
              {activeDish.store} · {activeDish.district}
            </span>
            <span className="concept-a-note-discount">-{discountPercent}%</span>
          </div>

          <h3 className="concept-a-note-title">{activeDish.title}</h3>
          <p className="concept-a-note-desc">{activeDish.description}</p>

          <div className="concept-a-note-specs">
            <div className="concept-a-spec-item">
              <span className="concept-a-spec-label">Giờ ghé lấy</span>
              <span className="concept-a-spec-val">
                <Clock3 size={13} /> {activeDish.pickup}
              </span>
            </div>
            <div className="concept-a-spec-item">
              <span className="concept-a-spec-label">Khả dụng</span>
              <span className="concept-a-spec-val">Còn {activeDish.stock} phần</span>
            </div>
          </div>

          <div className="concept-a-note-footer">
            <div className="concept-a-note-price">
              <span className="concept-a-price-rescue">{formatPrice(activeDish.price)}</span>
              <del className="concept-a-price-orig">{formatPrice(activeDish.originalPrice)}</del>
            </div>
            <a
              href={`/bags/${activeDish.id}`}
              className="concept-a-note-order-btn"
            >
              <span>Đặt phần này</span>
              <ArrowRight size={14} />
            </a>
          </div>
        </aside>
      </div>

      {/* Asset Audit Callout */}
      <div className="concept-asset-report">
        <strong>Phân tích tài sản hình ảnh (Concept A):</strong>
        <p>
          Concept A hiện mô phỏng đĩa sứ tròn mộc (ceramic plate) bằng kỹ thuật viền men gốm và hiệu ứng đổ bóng tiếp xúc (contact shadow) trực tiếp trên nền bàn tiệc.
          Để đạt đẳng cấp creative studio quốc tế: Cần bổ sung 4 file ảnh PNG/WebP trong suốt (isolated food platter) chụp từ góc thẳng 90° (top-down flat-lay), cắt bỏ phông nền carton/bàn gỗ xung quanh để món ăn hòa tan hoàn toàn vào bề mặt khăn trải bàn.
        </p>
      </div>
    </div>
  );
}
