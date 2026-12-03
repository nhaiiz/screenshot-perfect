import { useRef } from "react";
import { Clock3, ShoppingBag, UtensilsCrossed } from "lucide-react";
import { useScrollRevealOnce } from "@/lib/marketplace/scroll-motion";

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
 * Uses the shared useScrollRevealOnce primitive so there is a single unified
 * observer/reveal system with keyboard focus-reveal and prefers-reduced-motion support.
 */
export function ThreeStepsJourney() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const { isArmed, isRevealed, motionClassName } = useScrollRevealOnce(sectionRef, {
    threshold: 0.16,
  });

  const legacyStateClass = isArmed ? "is-io-armed" : isRevealed ? "is-revealed" : "";

  return (
    <section
      ref={sectionRef}
      className={`vnvh-m04-steps-section ${legacyStateClass} ${motionClassName}`.trim()}
      aria-label="Ba bước giữ bữa tối"
      data-testid="m04-three-steps"
    >
      <div className="vnvh-m04-section-head">
        <span className="vnvh-m04-eyebrow">QUY TRÌNH NHẸ NHÀNG</span>
        <h2 className="vnvh-m04-section-title vnvh-m04-reveal-heading">
          Ba bước có bữa tối ấm.
        </h2>
      </div>

      <ol className="vnvh-m04-steps-list">
        {STEPS.map(({ num, title, body, Icon }, idx) => (
          <li
            key={num}
            className="vnvh-m04-step-item"
            style={{
              transitionDelay: isRevealed ? `${STEP_DELAY_MS[idx]}ms` : "0ms",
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
                      transitionDelay: isRevealed ? `${CONNECTOR_DELAY_MS[idx]}ms` : "0ms",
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
