import type { PartnerStoreRoster } from "./types";

const VERIFIED_KITCHENS: readonly PartnerStoreRoster[] = [
  {
    id: "str-01",
    name: "Bếp Mâm Nhỏ",
    district: "Quận 1",
    category: "Cơm gia đình thuần Việt",
    pickupWindow: "18:00 – 20:00",
    signatureBag: "Túi cơm nhà kèm món mặn và canh rau theo ngày",
    note: "Bếp cơm gia đình nấu theo thực đơn ngày, dọn quầy lúc 20:00.",
  },
  {
    id: "str-02",
    name: "Lò Bánh Bơ Vàng",
    district: "Quận 3",
    category: "Bánh mì & Pastry thủ công",
    pickupWindow: "17:30 – 19:30",
    signatureBag: "Túi bánh croissant, baguette và bánh bơ Pháp",
    note: "Mẻ bánh nướng thơm lừng trong ngày, đóng gói trước giờ đóng cửa 19:30.",
  },
  {
    id: "str-03",
    name: "Bếp Mầm Xanh",
    district: "Bình Thạnh",
    category: "Thực đơn chay thanh tịnh",
    pickupWindow: "18:00 – 19:30",
    signatureBag: "Cơm chay dùng cùng rau củ kho nấm và đậu non",
    note: "Nguyên liệu rau củ tươi hữu cơ theo mùa, phục vụ tới 19:30.",
  },
  {
    id: "str-04",
    name: "Quầy Cà Phê Nâu",
    district: "Phú Nhuận",
    category: "Cà phê mộc & Bánh chiều",
    pickupWindow: "16:30 – 18:30",
    signatureBag: "Cà phê ủ lạnh kết hợp bánh nướng ngọt nhẹ",
    note: "Hạt rang mộc và mẻ bánh nướng nhỏ buổi xế chiều.",
  },
];

export function BehindTheDinner() {
  const totalKitchens = VERIFIED_KITCHENS.length;

  return (
    <section
      className="v6-kitchen-section"
      aria-label="Những gian bếp đối tác sau bữa ăn"
    >
      <div className="v6-kitchen-split-container">
        {/* ===================================================================
            LEFT COLUMN (~35%): Editorial Introduction
            =================================================================== */}
        <aside className="v6-kitchen-editorial-aside">
          <div className="v6-kitchen-sticky-intro">
            <span className="v6-kitchen-eyebrow">CHUYỆN GIAN BẾP SÀI GÒN</span>

            <h3 className="v6-kitchen-display-title">
              Những bếp nấu<br className="hidden lg:inline" /> giữ ấm hoàng hôn.
            </h3>

            <div className="v6-kitchen-champagne-sep" aria-hidden="true" />

            <p className="v6-kitchen-narrative-lead">
              Mỗi buổi chiều, các đầu bếp và thợ bánh tại TP.HCM cùng chung tay biến những phần ăn tươi ngon còn lại thành món quà ấm áp, không để bất kỳ mẻ ngon nào bị lãng phí.
            </p>

            <div className="v6-kitchen-roster-pill">
              <span className="v6-kitchen-roster-dot" aria-hidden="true" />
              <span className="v6-kitchen-roster-count">{totalKitchens}</span>
              <span className="v6-kitchen-roster-label">gian bếp đồng hành chiều nay</span>
            </div>
          </div>
        </aside>

        {/* ===================================================================
            RIGHT COLUMN (~65%): Editorial Kitchen Directory (2 columns, no heavy card boxes)
            =================================================================== */}
        <div className="v6-kitchen-editorial-directory" role="list">
          {VERIFIED_KITCHENS.map((kitchen, idx) => {
            const indexStr = String(idx + 1).padStart(2, "0");

            return (
              <article
                key={kitchen.id}
                className="v6-kitchen-entry"
                role="listitem"
              >
                {/* Entry Header: Number, District, Pickup Window */}
                <div className="v6-kitchen-entry-meta">
                  <div className="v6-kitchen-index-district">
                    <span className="v6-kitchen-index">{indexStr}</span>
                    <span className="v6-kitchen-meta-sep" aria-hidden="true">/</span>
                    <span className="v6-kitchen-district">{kitchen.district}</span>
                  </div>

                  <span className="v6-kitchen-pickup-badge">
                    <span className="v6-kitchen-clock-icon" aria-hidden="true">⏱</span>
                    {kitchen.pickupWindow}
                  </span>
                </div>

                {/* Partner Name & Culinary Category */}
                <div className="v6-kitchen-name-group">
                  <h4 className="v6-kitchen-store-name">{kitchen.name}</h4>
                  <span className="v6-kitchen-category">{kitchen.category}</span>
                </div>

                {/* Kitchen Story Note */}
                <p className="v6-kitchen-note">{kitchen.note}</p>

                {/* Signature Bag Summary */}
                <div className="v6-kitchen-signature-box">
                  <span className="v6-kitchen-signature-label">Túi đặc trưng</span>
                  <p className="v6-kitchen-signature-text">{kitchen.signatureBag}</p>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
