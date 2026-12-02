import { useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { trackAnalyticsEvent } from "@/lib/analytics/posthog";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowDown, ArrowRight, Clock3, ShoppingBag } from "lucide-react";

import bakeryImage from "@/assets/bakery.jpg";
import dinnerImage from "@/assets/dinner.jpg";
import heroImage from "@/assets/marketplace-hero.webp";
import vegetarianImage from "@/assets/vegetarian.jpg";

import "./cinematic-stage.css";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

export function CinematicStage() {
  const stageWrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const scene1Ref = useRef<HTMLDivElement>(null);
  const scene2Ref = useRef<HTMLDivElement>(null);
  const heroPhotoRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!stageWrapRef.current || !stageRef.current) return;

    const ctx = gsap.context(() => {
      const mm = gsap.matchMedia();

      // Desktop & Tablet: concise 2-beat transition (never locks users in a long dark curtain)
      mm.add("(min-width: 768px)", () => {
        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: stageWrapRef.current,
            start: "top top",
            end: "bottom bottom",
            scrub: 0.65,
            pin: stageRef.current,
            anticipatePin: 1,
            invalidateOnRefresh: true,
            onUpdate: (self) => {
              if (progressBarRef.current) {
                progressBarRef.current.style.width = `${(self.progress * 100).toFixed(1)}%`;
              }
            },
          },
        });

        tl.to(
          heroPhotoRef.current,
          { scale: 1.04, ease: "none", duration: 1.8 },
          0,
        )
          .to(
            scene1Ref.current,
            { y: -28, autoAlpha: 0, ease: "power2.inOut", duration: 1.2 },
            1.1,
          )
          .fromTo(
            scene2Ref.current,
            { y: 28, autoAlpha: 0 },
            { y: 0, autoAlpha: 1, ease: "power2.out", duration: 1.2 },
            1.5,
          );
      });

      // Reduced motion or mobile: static crisp editorial stack with zero pinning
      mm.add("(prefers-reduced-motion: reduce), (max-width: 767px)", () => {
        gsap.set(
          [scene1Ref.current, scene2Ref.current, heroPhotoRef.current],
          { clearProps: "all" },
        );
      });
    }, stageWrapRef);

    return () => ctx.revert();
  }, []);

  return (
    <section
      className="cinematic-stage-wrap"
      ref={stageWrapRef}
      aria-label="Giới thiệu Vừa Ngon Vừa Hời"
    >
      <div className="cinematic-stage" ref={stageRef}>
        <div className="cinematic-progress-track" aria-hidden="true">
          <div className="cinematic-progress-bar" ref={progressBarRef} />
        </div>

        {/* Beat 1: Immediate Above-the-Fold Pure White Editorial Hero */}
        <div className="cinematic-beat cinematic-beat--1" ref={scene1Ref}>
          <div className="cinematic-shell">
            <div className="cinematic-hero-copy">
              <div className="cinematic-eyebrow-pill">
                <span className="cinematic-eyebrow-dot" aria-hidden="true" />
                <span>Sài Gòn · Bữa tối cuối ngày</span>
              </div>

              <h1 className="cinematic-heading-hero">
                Thành phố vẫn còn một bữa tối ấm.
              </h1>

              <p className="cinematic-lead">
                Túi đồ ăn tươi cuối ngày từ các bếp quen tại Sài Gòn — tiết kiệm đến 50%, đặt giữ
                miễn phí trực tuyến và trả tiền trực tiếp tại quầy.
              </p>

              <div className="cinematic-actions">
                <a className="cinematic-cta-primary" href="#dinner-edition">
                  <span>Khám phá túi tối nay</span>
                  <ArrowDown size={16} aria-hidden="true" />
                </a>
                <Link
                  to="/explore"
                  onClick={() => trackAnalyticsEvent("explore_cta_click", { entry_point: "hero" })}
                  className="cinematic-cta-secondary"
                >
                  <span>Xem toàn bộ sàn</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </div>

              <div className="cinematic-proof-strip" aria-label="Quy trình 3 bước giữ túi">
                <div className="cinematic-proof-item">
                  <span className="cinematic-proof-num">01</span>
                  <div className="cinematic-proof-text">
                    <strong>Chọn bếp gần</strong>
                    <span>Ảnh món &amp; số túi còn thật theo từng tối.</span>
                  </div>
                </div>
                <div className="cinematic-proof-item">
                  <span className="cinematic-proof-num">02</span>
                  <div className="cinematic-proof-text">
                    <strong>Giữ túi 1 chạm</strong>
                    <span>Nhận vé CBT &amp; mã QR, không cần trả trước.</span>
                  </div>
                </div>
                <div className="cinematic-proof-item">
                  <span className="cinematic-proof-num">03</span>
                  <div className="cinematic-proof-text">
                    <strong>Ghé quầy đúng giờ</strong>
                    <span>Thanh toán trực tiếp tại quán khi nhận túi.</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="cinematic-hero-visual" ref={heroPhotoRef}>
              <div className="cinematic-photo-card">
                <img
                  src={heroImage}
                  alt="Túi phần ăn cuối ngày tươi ngon tại Sài Gòn"
                  className="cinematic-photo-img"
                  loading="eager"
                  fetchPriority="high"
                  decoding="async"
                />
                <div className="cinematic-photo-badge-top">
                  <span className="cinematic-discount-tag">-50% cuối ngày</span>
                  <span className="cinematic-pickup-pill">
                    <Clock3 size={12} aria-hidden="true" />
                    <span>Nhận tại quầy buổi tối</span>
                  </span>
                </div>
                <div className="cinematic-photo-caption">
                  <div>
                    <span className="cinematic-caption-kicker">Bếp quen Sài Gòn</span>
                    <strong className="cinematic-caption-title">
                      Đặt giữ online · Trả tiền tại quán
                    </strong>
                  </div>
                  <span className="cinematic-caption-price tabular-nums">từ 35K</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Beat 2: Concise Story Handoff into Dinner Gallery (desktop scroll crossfade, hidden cleanly on static/mobile via CSS) */}
        <div className="cinematic-beat cinematic-beat--2" ref={scene2Ref}>
          <div className="cinematic-story-shell">
            <div className="cinematic-story-grid">
              <div className="cinematic-story-text">
                <span className="cinematic-eyebrow-pill">Giờ đóng quầy · Đừng để phí</span>
                <h2 className="cinematic-heading-story">
                  Một chiếc túi bất ngờ. Trọn vị như vừa dọn mâm.
                </h2>
                <p className="cinematic-lead">
                  Thay vì bỏ phí phần ăn còn tươi cuối ca, bếp đối tác đóng gói chỉn chu theo mức
                  giá hời mỗi tối để bạn ghé nhận gọn gàng.
                </p>
                <div className="cinematic-actions">
                  <a className="cinematic-cta-primary" href="#dinner-edition">
                    <ShoppingBag size={16} aria-hidden="true" />
                    <span>Chọn túi ngay bên dưới</span>
                  </a>
                </div>
              </div>

              <div className="cinematic-trio-grid" aria-hidden="true">
                <div className="cinematic-trio-card">
                  <img src={dinnerImage} alt="" loading="lazy" />
                  <span>Cơm tối nóng</span>
                </div>
                <div className="cinematic-trio-card">
                  <img src={bakeryImage} alt="" loading="lazy" />
                  <span>Bánh bơ thủ công</span>
                </div>
                <div className="cinematic-trio-card">
                  <img src={vegetarianImage} alt="" loading="lazy" />
                  <span>Món chay thanh đạm</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
