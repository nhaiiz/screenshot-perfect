import { useEffect, useRef, useState } from "react";
import { Clock3, ShoppingBag, UtensilsCrossed } from "lucide-react";

const STEPS = [
  {
    num: "01",
    title: "Chọn bếp gần",
    body: "Ảnh món thật và số túi còn lại theo từng tối.",
    Icon: UtensilsCrossed,
  },
  {
    num: "02",
    title: "Giữ túi 1 chạm",
    body: "Nhận vé CBT & mã QR ngay trên trình duyệt, không cần trả trước.",
    Icon: ShoppingBag,
  },
  {
    num: "03",
    title: "Ghé quầy đúng giờ",
    body: "Thanh toán trực tiếp tại quán và mang bữa tối ấm về nhà.",
    Icon: Clock3,
  },
] as const;

/**
 * Three Steps Sequential Scroll Motion (01 -> 02 -> 03).
 * Uses IntersectionObserver to play a subtle staggered reveal once per visit,
 * stays readable without JS/IO, and honors prefers-reduced-motion.
 */
export function ThreeStepsJourney() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [revealed, setRevealed] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    if (typeof IntersectionObserver === "undefined") return true;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return true;
    return false;
  });

  useEffect(() => {
    if (revealed) return;
    const node = sectionRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setRevealed(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setRevealed(true);
          observer.disconnect();
        }
      },
      { threshold: 0.18 }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [revealed]);

  return (
    <section
      ref={sectionRef}
      className={`vnvh-m04-steps-section ${revealed ? "is-revealed" : ""}`}
      aria-label="Ba bước giữ bữa tối"
      data-testid="m04-three-steps"
    >
      <div className="vnvh-m04-section-head">
        <span className="vnvh-m04-eyebrow">QUY TRÌNH NHẸ NHÀNG</span>
        <h2 className="vnvh-m04-section-title">Ba bước có bữa tối ấm.</h2>
      </div>

      <ol className="vnvh-m04-steps-list">
        {STEPS.map(({ num, title, body, Icon }, idx) => (
          <li
            key={num}
            className="vnvh-m04-step-item"
            style={{ transitionDelay: revealed ? `${idx * 140}ms` : "0ms" }}
          >
            <div className="vnvh-m04-step-rail" aria-hidden="true">
              <span className="vnvh-m04-step-icon">
                <Icon size={17} strokeWidth={2.1} />
              </span>
              {idx < STEPS.length - 1 && <span className="vnvh-m04-step-connector" />}
            </div>

            <div className="vnvh-m04-step-body">
              <span className="vnvh-m04-step-num">{num}</span>
              <h3 className="vnvh-m04-step-title">{title}</h3>
              <p className="vnvh-m04-step-desc">{body}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
