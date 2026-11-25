import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowDown, ShoppingBag } from "lucide-react";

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

  // Scene references
  const bgHeroRef = useRef<HTMLDivElement>(null);
  const bgDuskRef = useRef<HTMLDivElement>(null);
  const bgSolutionRef = useRef<HTMLDivElement>(null);
  const lightingOverlayRef = useRef<HTMLDivElement>(null);

  // Text layer references
  const textScene1Ref = useRef<HTMLDivElement>(null);
  const textScene2Ref = useRef<HTMLDivElement>(null);
  const textScene3Ref = useRef<HTMLDivElement>(null);
  const textScene4Ref = useRef<HTMLDivElement>(null);

  // Floating rescue elements in scene 3
  const rescueCardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!stageWrapRef.current || !stageRef.current) return;

    const ctx = gsap.context(() => {
      const mm = gsap.matchMedia();

      // Desktop & Tablet (min-width: 768px)
      mm.add("(min-width: 768px)", () => {
        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: stageWrapRef.current,
            start: "top top",
            end: "bottom bottom",
            scrub: 0.7,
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

        // ==============================================================
        // SCENE 01 -> SCENE 02: THE FOOD -> THE PROBLEM
        // Camera pushes in (scale 1.0 -> 1.25), lighting dims into dusk twilight
        // ==============================================================
        tl.to(
          bgHeroRef.current,
          {
            scale: 1.25,
            ease: "none",
            duration: 3,
          },
          0,
        )
          .to(
            textScene1Ref.current,
            {
              y: -60,
              autoAlpha: 0,
              scale: 0.95,
              ease: "power2.inOut",
              duration: 1.4,
            },
            1,
          )
          // Dusk lighting layer fades in
          .to(
            lightingOverlayRef.current,
            {
              backgroundColor: "rgba(12, 22, 18, 0.82)",
              ease: "power1.inOut",
              duration: 2,
            },
            1.2,
          )
          .to(
            bgDuskRef.current,
            {
              opacity: 1,
              scale: 1.15,
              ease: "none",
              duration: 2.5,
            },
            1.5,
          )
          // Scene 02 typography enters with camera drift
          .fromTo(
            textScene2Ref.current,
            { y: 60, autoAlpha: 0, scale: 0.96 },
            { y: 0, autoAlpha: 1, scale: 1, ease: "power2.out", duration: 1.5 },
            2.2,
          )

          // ==============================================================
          // SCENE 02 -> SCENE 03: THE PROBLEM -> THE SECOND CHANCE
          // Dark tones yield to rich botanical green & warm amber/coral
          // Rescue bags reframe into center focus with camera pull-back
          // ==============================================================
          .to(
            textScene2Ref.current,
            {
              y: -60,
              autoAlpha: 0,
              scale: 0.95,
              ease: "power2.in",
              duration: 1.4,
            },
            4.2,
          )
          .to(
            bgDuskRef.current,
            {
              opacity: 0,
              scale: 1.3,
              ease: "none",
              duration: 2,
            },
            4.5,
          )
          .to(
            lightingOverlayRef.current,
            {
              backgroundColor: "rgba(14, 38, 30, 0.86)",
              ease: "power2.inOut",
              duration: 2,
            },
            4.5,
          )
          .to(
            bgSolutionRef.current,
            {
              opacity: 0.9,
              scale: 1,
              ease: "power2.out",
              duration: 2,
            },
            4.8,
          )
          // Rescue cards floating into camera frame
          .fromTo(
            rescueCardRef.current,
            { y: 80, opacity: 0, scale: 0.88 },
            { y: 0, opacity: 1, scale: 1, ease: "power2.out", duration: 1.8 },
            5.0,
          )
          .fromTo(
            textScene3Ref.current,
            { y: 60, autoAlpha: 0 },
            { y: 0, autoAlpha: 1, ease: "power2.out", duration: 1.5 },
            5.2,
          )

          // ==============================================================
          // SCENE 03 -> SCENE 04: THE SECOND CHANCE -> READY TO RESCUE
          // Camera settles and smoothly unpins into catalog `#danh-muc`
          // ==============================================================
          .to(
            [textScene3Ref.current, rescueCardRef.current],
            {
              y: -60,
              autoAlpha: 0,
              scale: 0.95,
              ease: "power2.in",
              duration: 1.4,
            },
            7.4,
          )
          .to(
            lightingOverlayRef.current,
            {
              backgroundColor: "rgba(10, 20, 16, 0.88)",
              ease: "power2.inOut",
              duration: 1.8,
            },
            7.6,
          )
          .to(
            bgSolutionRef.current,
            {
              opacity: 0.45,
              scale: 1.1,
              ease: "none",
              duration: 2,
            },
            7.6,
          )
          .fromTo(
            textScene4Ref.current,
            { y: 60, autoAlpha: 0, scale: 0.96 },
            { y: 0, autoAlpha: 1, scale: 1, ease: "power2.out", duration: 1.5 },
            8.0,
          );
      });

      // Mobile (max-width: 767px): Shorter scroll track, subtle scale, touch-optimized
      mm.add("(max-width: 767px)", () => {
        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: stageWrapRef.current,
            start: "top top",
            end: "bottom bottom",
            scrub: 0.5,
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

        tl.to(bgHeroRef.current, { scale: 1.15, duration: 2.5, ease: "none" }, 0)
          .to(textScene1Ref.current, { autoAlpha: 0, y: -40, duration: 1 }, 0.8)
          .to(
            lightingOverlayRef.current,
            { backgroundColor: "rgba(12, 22, 18, 0.84)", duration: 1.5 },
            1.0,
          )
          .to(bgDuskRef.current, { opacity: 1, duration: 1.5 }, 1.2)
          .fromTo(
            textScene2Ref.current,
            { autoAlpha: 0, y: 40 },
            { autoAlpha: 1, y: 0, duration: 1.2 },
            1.5,
          )
          .to(textScene2Ref.current, { autoAlpha: 0, y: -40, duration: 1 }, 3.0)
          .to(bgDuskRef.current, { opacity: 0, duration: 1.5 }, 3.2)
          .to(
            lightingOverlayRef.current,
            { backgroundColor: "rgba(14, 38, 30, 0.88)", duration: 1.5 },
            3.2,
          )
          .to(bgSolutionRef.current, { opacity: 0.85, duration: 1.5 }, 3.5)
          .fromTo(
            [textScene3Ref.current, rescueCardRef.current],
            { autoAlpha: 0, y: 40 },
            { autoAlpha: 1, y: 0, duration: 1.2 },
            3.8,
          )
          .to(
            [textScene3Ref.current, rescueCardRef.current],
            { autoAlpha: 0, y: -40, duration: 1 },
            5.2,
          )
          .to(
            lightingOverlayRef.current,
            { backgroundColor: "rgba(10, 20, 16, 0.90)", duration: 1.5 },
            5.5,
          )
          .to(bgSolutionRef.current, { opacity: 0.4, duration: 1.5 }, 5.5)
          .fromTo(
            textScene4Ref.current,
            { autoAlpha: 0, y: 40 },
            { autoAlpha: 1, y: 0, duration: 1.2 },
            5.8,
          );
      });

      // Reduced motion fallback: Unpin completely, static layout
      mm.add("(prefers-reduced-motion: reduce)", () => {
        gsap.set(
          [
            bgHeroRef.current,
            bgDuskRef.current,
            bgSolutionRef.current,
            lightingOverlayRef.current,
            textScene1Ref.current,
            textScene2Ref.current,
            textScene3Ref.current,
            textScene4Ref.current,
            rescueCardRef.current,
          ],
          { clearProps: "all" },
        );
      });
    }, stageWrapRef);

    return () => ctx.revert();
  }, []);

  return (
    <div className="cinematic-stage-wrap" ref={stageWrapRef}>
      {/* Pinned Stage Canvas */}
      <div className="cinematic-stage" ref={stageRef}>
        {/* Visual Layer 0: Background Camera Viewport */}
        <div className="cinematic-camera-viewport">
          {/* Daytime Food Feast (Scene 01) */}
          <div
            className="cinematic-bg-layer cinematic-bg-layer--hero"
            ref={bgHeroRef}
            style={{ backgroundImage: `url(${heroImage})` }}
          />

          {/* Evening Closing Hour (Scene 02) */}
          <div
            className="cinematic-bg-layer cinematic-bg-layer--dusk"
            ref={bgDuskRef}
            style={{ backgroundImage: `url(${dinnerImage})` }}
          />

          {/* Rescue Bags Feast (Scene 03 & 04) */}
          <div
            className="cinematic-bg-layer cinematic-bg-layer--solution"
            ref={bgSolutionRef}
            style={{ backgroundImage: `url(${bakeryImage})` }}
          />

          {/* Lighting & Color Wash Overlay */}
          <div className="cinematic-lighting" ref={lightingOverlayRef} />
        </div>

        {/* Top HUD: Timeline Progress Bar */}
        <div className="cinematic-progress-track" aria-hidden="true">
          <div className="cinematic-progress-bar" ref={progressBarRef} />
        </div>

        {/* Layer 1: Layered Story Overlays */}
        <div className="cinematic-narrative-overlay">
          {/* SCENE 01: ĐỒ ĂN NGON. */}
          <div className="cinematic-scene cinematic-scene--1" ref={textScene1Ref}>
            <div className="cinematic-wrap">
              <h1 className="cinematic-heading-hero">ĐỒ ĂN NGON.</h1>
              <p className="cinematic-lead">
                Từng phần cơm nóng, từng mẻ bánh mới ra lò mỗi ngày tại Sài Gòn — trọn vẹn vị ngon
                và tâm huyết của người làm bếp.
              </p>
              <div className="cinematic-actions">
                <a className="cinematic-cta-primary" href="#chuong-2">
                  Khám phá câu chuyện <ArrowDown size={16} aria-hidden="true" />
                </a>
                <a className="cinematic-skip-link" href="#dinner-edition">
                  Đến túi đồ ăn →
                </a>
              </div>
            </div>
          </div>

          {/* SCENE 02: NHƯNG KHÔNG PHẢI BỮA NÀO CŨNG CÓ NGƯỜI ĂN. */}
          <div className="cinematic-scene cinematic-scene--2" ref={textScene2Ref} id="chuong-2">
            <div className="cinematic-wrap">
              <h2 className="cinematic-heading-narrative">
                NHƯNG KHÔNG PHẢI BỮA NÀO CŨNG CÓ NGƯỜI ĂN.
              </h2>
              <p className="cinematic-lead cinematic-lead--light">
                19:30. Quán chuẩn bị đóng cửa. Thức ăn vẫn tươi nguyên trên quầy — chỉ vì hết giờ
                đón khách.
              </p>
              <div className="cinematic-stamp-time" aria-hidden="true">
                <span>19:30 · Giờ đóng quầy</span>
              </div>
            </div>
          </div>

          {/* SCENE 03: ĐỪNG ĐỂ PHÍ. (The Climax) */}
          <div className="cinematic-scene cinematic-scene--3" ref={textScene3Ref}>
            <div className="cinematic-wrap cinematic-wrap--center">
              <h2 className="cinematic-heading-climax">ĐỪNG ĐỂ PHÍ.</h2>
              <p className="cinematic-lead cinematic-lead--light cinematic-lead--center">
                Một chiếc túi bất ngờ. Giảm 50%. Trọn vẹn vị ngon.
              </p>
              <p className="cinematic-subtext">
                Các quán gom lại thành Túi Cứu Bữa cuối ngày. Bạn có bữa tối chất lượng nửa giá,
                quán không bỏ phí nguyên liệu, thành phố bớt một phần thức ăn bị lãng quên.
              </p>

              {/* Foreground Floating Visual Highlight */}
              <div className="cinematic-climax-visual" ref={rescueCardRef}>
                <div className="cinematic-duo-preview">
                  <div className="cinematic-preview-card">
                    <img src={bakeryImage} alt="Túi bánh mới nướng" loading="lazy" />
                    <span>Bánh bơ vàng</span>
                  </div>
                  <div className="cinematic-preview-card cinematic-preview-card--offset">
                    <img src={vegetarianImage} alt="Túi cơm chay lành" loading="lazy" />
                    <span>Món chay ngon</span>
                  </div>
                </div>
                <div className="cinematic-climax-stamp" aria-hidden="true">
                  <span>Tiết kiệm tới</span>
                  <strong>50%</strong>
                  <small>mỗi tối</small>
                </div>
              </div>
            </div>
          </div>

          {/* SCENE 04: ĐẾN LƯỢT BẠN CỨU MỘT BỮA NGON. */}
          <div className="cinematic-scene cinematic-scene--4" ref={textScene4Ref}>
            <div className="cinematic-wrap cinematic-wrap--center">
              <h2 className="cinematic-heading-finale">ĐẾN LƯỢT BẠN CỨU MỘT BỮA NGON.</h2>
              <p className="cinematic-lead cinematic-lead--center">
                Chọn túi từ các quán quen, nhận món trước giờ đóng cửa và thưởng thức một bữa tối
                tròn vị.
              </p>
              <div className="cinematic-actions cinematic-actions--center">
                <a className="cinematic-cta-coral" href="#dinner-edition">
                  <ShoppingBag size={17} aria-hidden="true" /> Khám phá túi ngon ↓
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
