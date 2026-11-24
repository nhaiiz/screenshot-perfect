import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  UtensilsCrossed,
  Orbit,
  Sparkles,
  ArrowLeft,
  SlidersHorizontal,
  Compass,
  CheckCircle2,
  Layers,
} from "lucide-react";
import { ConceptATable } from "./concept-a-table";
import { ConceptBUniverse } from "./concept-b-universe";
import { ConceptCCampaign } from "./concept-c-campaign";

import "./v9-prototypes.css";

export type ConceptId = "concept-a" | "concept-b" | "concept-c";

export function V9PrototypeHub() {
  const [selectedConcept, setSelectedConcept] = useState<ConceptId>("concept-a");

  return (
    <div className="v9-hub-root">
      {/* Top Bar for Creative Director Review */}
      <header className="v9-hub-navbar">
        <div className="v9-hub-nav-inner">
          <div className="v9-hub-brand">
            <Link to="/" className="v9-hub-back-link">
              <ArrowLeft size={16} />
              <span>Quay lại trang chủ</span>
            </Link>
            <div className="v9-hub-divider" />
            <span className="v9-hub-title">CỨU BỮA TỐI · V9 CREATIVE EXPLORATION</span>
          </div>

          {/* 3-Way Prototype Switcher */}
          <nav className="v9-concept-switcher" role="tablist" aria-label="Lựa chọn concept sáng tạo V9">
            <button
              type="button"
              role="tab"
              aria-selected={selectedConcept === "concept-a"}
              className={`v9-switch-btn ${selectedConcept === "concept-a" ? "is-active" : ""}`}
              onClick={() => setSelectedConcept("concept-a")}
            >
              <UtensilsCrossed size={15} />
              <span>Concept A: Bàn Ăn Tương Tác</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={selectedConcept === "concept-b"}
              className={`v9-switch-btn ${selectedConcept === "concept-b" ? "is-active" : ""}`}
              onClick={() => setSelectedConcept("concept-b")}
            >
              <Orbit size={15} />
              <span>Concept B: Vũ Trụ Không Gian</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={selectedConcept === "concept-c"}
              className={`v9-switch-btn ${selectedConcept === "concept-c" ? "is-active" : ""}`}
              onClick={() => setSelectedConcept("concept-c")}
            >
              <Sparkles size={15} />
              <span>Concept C: Chiến Dịch Đương Đại</span>
            </button>
          </nav>
        </div>
      </header>

      {/* Main Concept Rendering Stage */}
      <main className="v9-hub-stage">
        {selectedConcept === "concept-a" && <ConceptATable />}
        {selectedConcept === "concept-b" && <ConceptBUniverse />}
        {selectedConcept === "concept-c" && <ConceptCCampaign />}
      </main>

      {/* Comparative Creative Director Matrix */}
      <section className="v9-matrix-section">
        <div className="v9-matrix-wrap">
          <div className="v9-matrix-heading">
            <Layers size={18} className="text-[#173F35]" />
            <h3>Bảng So Sánh Chiến Lược Sáng Tạo V9</h3>
          </div>

          <div className="v9-matrix-grid">
            {/* Card Concept A */}
            <div className={`v9-matrix-card ${selectedConcept === "concept-a" ? "is-active-card" : ""}`}>
              <div className="v9-matrix-badge">CONCEPT A</div>
              <h4>Bàn Ăn Tương Tác (Overhead Table)</h4>
              <p className="v9-matrix-summary">
                Bố cục bàn tiệc nhìn từ trên cao với 4 đĩa ăn sứ mộc quay quanh ngọn nến trung tâm. Xoay bàn tiệc (Lazy Susan) 360° đưa từng món vào tầm mắt.
              </p>
              <ul className="v9-matrix-list">
                <li><strong>Cảm xúc:</strong> Thân mật, ấm cúng, đậm chất ẩm thực gia đình Sài Gòn.</li>
                <li><strong>Tương tác:</strong> Xoay bàn tiệc, chạm vào đĩa để mở phiếu thực đơn giấy mộc.</li>
                <li><strong>Tài sản cần:</strong> Ảnh đĩa ăn chụp từ góc 90° (top-down), cắt nền trong suốt.</li>
              </ul>
            </div>

            {/* Card Concept B */}
            <div className={`v9-matrix-card ${selectedConcept === "concept-b" ? "is-active-card" : ""}`}>
              <div className="v9-matrix-badge">CONCEPT B</div>
              <h4>Vũ Trụ Ẩm Thực (Food Universe)</h4>
              <p className="v9-matrix-summary">
                Không gian phi trọng lực với các thiên thể ẩm thực trôi nổi ở nhiều lớp chiều sâu (2.5D parallax). Chuột di chuyển làm dịch chuyển tầng lớp không gian.
              </p>
              <ul className="v9-matrix-list">
                <li><strong>Cảm xúc:</strong> Kỳ ảo, điện ảnh, đột phá và tạo ấn tượng thị giác choáng ngợp.</li>
                <li><strong>Tương tác:</strong> Di chuột tạo hiệu ứng con quay 3D, vòng định vị Astrolabe khóa mục tiêu.</li>
                <li><strong>Tài sản cần:</strong> 4 file PNG/WebP trong suốt không nền của hộp cơm, túi bánh, tách cà phê.</li>
              </ul>
            </div>

            {/* Card Concept C */}
            <div className={`v9-matrix-card ${selectedConcept === "concept-c" ? "is-active-card" : ""}`}>
              <div className="v9-matrix-badge">CONCEPT C</div>
              <h4>Chiến Dịch Đương Đại (Avant-Garde Campaign)</h4>
              <p className="v9-matrix-summary">
                Phong cách tạp chí thời trang cao cấp (Jacquemus × Apartamento) với typography khổ lớn, thanh trượt dòng thời gian 4 màn diễn và tem giá vát chéo brutalist.
              </p>
              <ul className="v9-matrix-list">
                <li><strong>Cảm xúc:</strong> Sang trọng, thời thượng, sắc bén như một triển lãm nghệ thuật đương đại.</li>
                <li><strong>Tương tác:</strong> Trượt timeline 16:30 - 19:30, typography nhảy múa theo từng màn diễn.</li>
                <li><strong>Tài sản cần:</strong> Ảnh chụp macro siêu nét 4K đặc tả bề mặt món ăn.</li>
              </ul>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
