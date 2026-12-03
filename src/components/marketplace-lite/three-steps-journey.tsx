import { useEffect, useRef, useState } from "react";
import { Clock3, ShoppingBag, UtensilsCrossed } from "lucide-react";

const STEPS = [
  {
    num: "01",
    title: "Chọn bếp bạn thích",
    body: "Khám phá các túi và khung giờ nhận phù hợp.",
    Icon: UtensilsCrossed,
  },
  {
    num: "02",
    title: "Giữ túi miễn phí",
    body: "Xác nhận thông tin, không cần thanh toán trước.",
    Icon: ShoppingBag,
  },
  {
    num: "03",
    title: "Ghé quầy đúng giờ",
    body: "Xuất trình vé, nhận túi và trả tiền tại quán.",
    Icon: Clock3,
  },
] as const;

const STEP_DELAY_MS = [0, 460, 920] as const;
const CONNECTOR_DELAY_MS = [220, 680] as const;

/**
 * Three Steps Sequential Scroll Motion (01 -> connector -> 02 -> connector -> 03).
 * Hydration-safe: SSR and initial client render use identical visible markup.
 * Enhanced once per visit via IntersectionObserver when below the fold,
 * and always respects prefers-reduced-motion.
 */
export function ThreeStepsJourney() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [phase, setPhase] = useState<"default" | "armed" | "revealed">("default");

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      setPhase("revealed");
      return;
    }
    const node = sectionRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setPhase("revealed");
      return;
    }

    const rect = node.getBoundingClientRect();
    if (rect.top <= window.innerHeight * 0.92) {
      setPhase("revealed");
      return;
    }

    setPhase("armed");
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setPhase("revealed");
          observer.disconnect();
        }
      },
      { threshold: 0.16 }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const stateClass =
    phase === "armed" ? "is-io-armed" : phase === "revealed" ? "is-revealed" : "";

  return (
    <section
      ref={sectionRef}
      className={`vnvh-m04-steps-section ${stateClass}`.trim()}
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
            style={{
              transitionDelay: phase === "revealed" ? `${STEP_DELAY_MS[idx]}ms` : "0ms",
            }}
          >
            <div className="vnvh-m04-step-rail" aria-hidden="true">
              <span className="vnvh-m04-step-icon">
                <Icon size={17} strokeWidth={2.1} />
              </span>
              {idx < STEPS.length - 1 && (
                <span className="vnvh-m04-step-connector-track">
                  <span
                    className="vnvh-m04-step-connector-fill"
                    style={{
                      transitionDelay:
                        phase === "revealed" ? `${CONNECTOR_DELAY_MS[idx]}ms` : "0ms",
                    }}
                  />
                </span>
              )}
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
