import { useState, useRef, useEffect } from "react";
import { ArrowRight, Clock3, Tag, Sparkles, ChevronRight, SlidersHorizontal } from "lucide-react";
import gsap from "gsap";
import { catalog, formatPrice } from "@/lib/marketplace/catalog";

/**
 * CONCEPT C: EXPERIMENTAL FOOD CAMPAIGN
 * "Chiến Dịch Ẩm Thực Đương Đại"
 *
 * Artistic Direction:
 * High-fashion gastronomy editorial campaign (Jacquemus × Apartamento Magazine).
 * Asymmetric editorial runway with massive kinetic display typography,
 * horizontal timeline scrubbing, oversized diagonal price stamps, and an
 * avant-garde culinary manifesto ticket.
 */
export function ConceptCCampaign() {
  const [currentActIndex, setCurrentActIndex] = useState(0);
  const heroImageRef = useRef<HTMLImageElement>(null);
  const typographyRef = useRef<HTMLDivElement>(null);

  const currentDish = catalog[currentActIndex] || catalog[0]!;
  const savings = currentDish.originalPrice - currentDish.price;
  const discountPercent = Math.round((savings / currentDish.originalPrice) * 100);

  // Animate transitions between campaign acts
  useEffect(() => {
    if (heroImageRef.current) {
      gsap.fromTo(
        heroImageRef.current,
        { scale: 1.08, filter: "blur(6px)", opacity: 0.7 },
        { scale: 1, filter: "blur(0px)", opacity: 1, duration: 0.6, ease: "power3.out" }
      );
    }
    if (typographyRef.current) {
      gsap.fromTo(
        typographyRef.current,
        { y: 24, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.5, ease: "power2.out" }
      );
    }
  }, [currentActIndex]);

  const actLabels = [
    { time: "18:00", title: "MÀN 01 · CƠM GIA ĐÌNH", district: "Quận 1" },
    { time: "17:30", title: "MÀN 02 · MẺ BÁNH VÀNG", district: "Quận 3" },
    { time: "18:00", title: "MÀN 03 · CHAY THANH TỊNH", district: "Bình Thạnh" },
    { time: "16:30", title: "MÀN 04 · CÀ PHÊ CHIỀU", district: "Phú Nhuận" },
  ];

  return (
    <div className="concept-c-root">
      {/* Campaign Header */}
      <header className="concept-c-header">
        <div className="concept-c-badge">
          <span className="concept-c-badge-pill">ACT {currentActIndex + 1} OF 4</span>
          <span>CONCEPT C · EXPERIMENTAL FOOD CAMPAIGN</span>
        </div>
        <h2 className="concept-c-title">Chiến Dịch Ẩm Thực Đương Đại</h2>
        <p className="concept-c-subtitle">
          Ngôn ngữ thiết kế thời trang kết hợp nghệ thuật sắp đặt ẩm thực. Trượt timeline hoặc chọn từng màn biểu diễn ẩm thực để theo dõi hành trình cứu bữa tối nay.
        </p>

        {/* Timeline Act Scrubber */}
        <div className="concept-c-timeline-scrubber" role="tablist">
          {catalog.map((item, idx) => {
            const meta = actLabels[idx]!;
            const isActive = idx === currentActIndex;

            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`concept-c-act-btn ${isActive ? "is-active" : ""}`}
                onClick={() => setCurrentActIndex(idx)}
              >
                <span className="concept-c-act-time">{meta.time}</span>
                <span className="concept-c-act-name">{item.title}</span>
                <span className="concept-c-act-district">{meta.district}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Avant-Garde Editorial Canvas */}
      <div className="concept-c-campaign-stage">
        {/* Kinetic Layered Background Typography */}
        <div className="concept-c-kinetic-type-wrap" aria-hidden="true">
          <span className="concept-c-giant-char">BÀN ĂN</span>
          <span className="concept-c-giant-char--italic">CHƯA KHÉP LẠI</span>
        </div>

        {/* Main Editorial Hero Visual Pillar */}
        <div className="concept-c-editorial-visual">
          <div className="concept-c-image-viewport">
            <img
              ref={heroImageRef}
              src={currentDish.image}
              alt={currentDish.title}
              className="concept-c-hero-image"
            />
            {/* Theatrical Vignette & Grain */}
            <div className="concept-c-theatrical-scrim" />

            {/* Brutalist Diagonal Price Tag Stamp */}
            <div className="concept-c-price-stamp">
              <span className="concept-c-stamp-discount">TIẾT KIỆM {discountPercent}%</span>
              <span className="concept-c-stamp-price">{formatPrice(currentDish.price)}</span>
              <span className="concept-c-stamp-original">GỐC {formatPrice(currentDish.originalPrice)}</span>
            </div>
          </div>
        </div>

        {/* Editorial Narrative & Direct Reserve Ticket */}
        <aside ref={typographyRef} className="concept-c-editorial-sidebar">
          <div className="concept-c-manifesto-badge">
            <Sparkles size={14} className="text-[#F26A3D]" />
            <span>THỰC ĐƠN GIỚI HẠN TRONG NGÀY</span>
          </div>

          <h3 className="concept-c-dish-heading">{currentDish.title}</h3>

          <div className="concept-c-meta-line">
            <span className="concept-c-merchant-bold">{currentDish.store}</span>
            <span className="concept-c-district-pill">{currentDish.district}</span>
          </div>

          <blockquote className="concept-c-culinary-quote">
            "{currentDish.description}"
          </blockquote>

          <div className="concept-c-ticket-details">
            <div className="concept-c-ticket-row">
              <span>Khung giờ lấy đồ:</span>
              <strong>{currentDish.pickup}</strong>
            </div>
            <div className="concept-c-ticket-row">
              <span>Số lượng sẵn có:</span>
              <strong className="text-[#E05326]">Chỉ còn {currentDish.stock} phần tối nay</strong>
            </div>
            <div className="concept-c-ticket-row">
              <span>Hình thức thanh toán:</span>
              <strong>Thanh toán trực tiếp tại quán</strong>
            </div>
          </div>

          <div className="concept-c-ticket-actions">
            <a
              href={`/bags/${currentDish.id}`}
              className="concept-c-ticket-primary-btn"
            >
              <span>Giữ phần ăn ngay</span>
              <ArrowRight size={15} />
            </a>

            <button
              type="button"
              onClick={() => setCurrentActIndex((currentActIndex + 1) % catalog.length)}
              className="concept-c-ticket-next-btn"
            >
              <span>Màn kế tiếp</span>
              <ChevronRight size={15} />
            </button>
          </div>
        </aside>
      </div>

      {/* Asset Audit Callout */}
      <div className="concept-asset-report">
        <strong>Phân tích tài sản hình ảnh (Concept C):</strong>
        <p>
          Concept C khai thác bố cục tạp chí thời trang (editorial campaign) với khung hình macro tỷ lệ vàng và typography khổ lớn đan xen.
          Để đạt đẳng cấp creative studio quốc tế: Cần bộ ảnh chụp cận cảnh (editorial macro photography) độ phân giải cực cao (4K), chụp sâu vào chất liệu hạt cơm, độ giòn của vỏ bánh croissant và màu xanh của rau tươi để lấp đầy khung hình thị giác áp đảo.
        </p>
      </div>
    </div>
  );
}
