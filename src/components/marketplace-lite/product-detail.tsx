import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock3,
  Heart,
  HelpCircle,
  Info,
  Leaf,
  MapPin,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Store,
  Tag,
} from "lucide-react";
import { toast } from "sonner";

import { catalog, formatPrice, type Listing } from "@/lib/marketplace/catalog";
import type { DailyRescueBagItem } from "@/lib/marketplace/contracts";
import { mockMarketplace } from "@/lib/marketplace/mock-service";

interface ProductDetailProps {
  bagId: string;
}

export function ProductDetail({ bagId }: ProductDetailProps) {
  const navigate = useNavigate();
  const [liked, setLiked] = useState(false);

  // Lookup bag from mockMarketplace first, then fallback to catalog
  const mockBags = mockMarketplace.getBags();
  let bag: DailyRescueBagItem | undefined = mockMarketplace.getBagById(bagId);

  if (!bag) {
    const catalogItem = catalog.find((c) => c.id === bagId);
    if (catalogItem) {
      bag = {
        id: catalogItem.id,
        storeId: catalogItem.storeId,
        storeName: catalogItem.store,
        storeAddress: `${catalogItem.district}, TP. Hồ Chí Minh`,
        storeDistrict: catalogItem.district,
        title: catalogItem.title,
        description: catalogItem.description,
        category: catalogItem.category,
        originalPrice: catalogItem.originalPrice,
        rescuePrice: catalogItem.price,
        stock: catalogItem.stock,
        initialStock: catalogItem.stock + 2,
        pickupWindow: catalogItem.pickup,
        activeDate: new Date().toISOString().slice(0, 10),
        status: catalogItem.stock > 0 ? "published" : "sold_out",
        allergens: ["Thông tin chi tiết tại quán"],
        imageUrl: catalogItem.image,
      };
    } else {
      // Fallback to first bag to prevent broken state
      bag = mockBags[0];
    }
  }

  if (!bag) {
    return (
      <div className="min-h-screen bg-[#F7F1E5] flex items-center justify-center p-6 text-[#173F35]">
        <div className="bg-white p-8 rounded-2xl shadow-sm text-center max-w-md">
          <ShoppingBag className="w-12 h-12 text-[#F26A3D] mx-auto mb-4" />
          <h1 className="font-serif text-2xl font-bold mb-2">Không tìm thấy túi đồ ăn</h1>
          <p className="text-stone-600 mb-6 text-sm">
            Túi này có thể đã hết hạn hoặc đã được khách hàng khác giải cứu.
          </p>
          <Link
            to="/explore"
            className="inline-flex items-center gap-2 bg-[#173F35] text-white px-5 py-2.5 rounded-xl font-medium text-sm hover:bg-[#123129] transition-colors"
          >
            <ArrowLeft size={16} /> Khám phá các túi khác
          </Link>
        </div>
      </div>
    );
  }

  const discountPercent = Math.round(
    ((bag.originalPrice - bag.rescuePrice) / bag.originalPrice) * 100,
  );
  const isSoldOut = bag.stock <= 0 || bag.status === "sold_out";

  const handleShare = () => {
    if (navigator.share) {
      void navigator.share({
        title: `${bag.title} — Cứu Bữa Tối`,
        text: `Cùng mình cứu túi ${bag.title} tại ${bag.storeName} với giá chỉ ${formatPrice(bag.rescuePrice)} nhé!`,
        url: window.location.href,
      });
    } else {
      void navigator.clipboard.writeText(window.location.href);
      toast.success("Đã sao chép liên kết túi đồ ăn vào bộ nhớ tạm!");
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F1E5] text-[#173F35] pb-24 md:pb-16">
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 bg-[#F7F1E5]/90 backdrop-blur-md border-b border-[#173F35]/10">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link
            to="/explore"
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#173F35] hover:text-[#F26A3D] transition-colors"
          >
            <ArrowLeft size={18} />
            <span>Quay lại danh mục</span>
          </Link>

          <Link to="/" className="flex items-center gap-2 font-serif font-bold text-lg">
            <span className="w-8 h-8 rounded-full bg-[#173F35] text-white flex items-center justify-center">
              <Leaf size={16} />
            </span>
            <span className="hidden sm:inline">Cứu Bữa Tối</span>
          </Link>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleShare}
              className="w-9 h-9 rounded-full bg-white/80 hover:bg-white flex items-center justify-center border border-[#173F35]/10 text-stone-700 transition-colors"
              aria-label="Chia sẻ túi này"
            >
              <Share2 size={16} />
            </button>
            <button
              type="button"
              onClick={() => {
                setLiked(!liked);
                toast.success(!liked ? "Đã lưu vào danh sách yêu thích" : "Đã bỏ lưu");
              }}
              className={`w-9 h-9 rounded-full flex items-center justify-center border border-[#173F35]/10 transition-colors ${
                liked ? "bg-[#F26A3D] text-white" : "bg-white/80 text-stone-700 hover:bg-white"
              }`}
              aria-label="Lưu yêu thích"
            >
              <Heart size={16} className={liked ? "fill-white" : ""} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-6xl mx-auto px-4 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column: Image and Store Info */}
          <div className="lg:col-span-7 space-y-6">
            {/* Food Image Banner */}
            <div className="relative rounded-3xl overflow-hidden shadow-lg bg-stone-900 border border-[#173F35]/10 aspect-4/3 md:aspect-16/10">
              <img
                src={bag.imageUrl}
                alt={bag.title}
                className="w-full h-full object-cover object-center"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/20 pointer-events-none" />

              {/* Status & Category Badges */}
              <div className="absolute top-4 left-4 flex flex-wrap gap-2">
                <span className="bg-[#F26A3D] text-white text-xs font-bold px-3 py-1.5 rounded-full shadow-sm">
                  Giảm {discountPercent}%
                </span>
                <span className="bg-[#173F35]/90 text-[#F7F1E5] backdrop-blur-sm text-xs font-medium px-3 py-1.5 rounded-full">
                  Chế biến trong ngày
                </span>
              </div>

              {isSoldOut && (
                <div className="absolute inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center">
                  <div className="bg-red-600 text-white font-bold text-lg px-6 py-2 rounded-xl shadow-lg uppercase tracking-wider">
                    Đã hết túi hôm nay
                  </div>
                </div>
              )}

              <div className="absolute bottom-4 left-4 right-4 text-white">
                <div className="flex items-center gap-2 text-xs text-white/80 mb-1">
                  <MapPin size={14} className="text-[#FBBF24]" />
                  <span>{bag.storeDistrict} · TP. Hồ Chí Minh</span>
                </div>
                <h1 className="font-serif text-2xl md:text-3xl font-bold leading-tight drop-shadow-sm">
                  {bag.title}
                </h1>
              </div>
            </div>

            {/* Store Card */}
            <div className="bg-white rounded-2xl p-6 shadow-xs border border-[#173F35]/10">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-[#173F35]/10 text-[#173F35] flex items-center justify-center">
                    <Store size={24} />
                  </div>
                  <div>
                    <span className="text-xs font-semibold text-[#F26A3D] tracking-wider uppercase">
                      Quán đối tác Cứu Bữa Tối
                    </span>
                    <h2 className="font-serif text-xl font-bold text-[#173F35]">{bag.storeName}</h2>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                  <ShieldCheck size={14} /> Quán đối tác cam kết chất lượng
                </span>
              </div>

              <div className="mt-4 pt-4 border-t border-stone-100 space-y-2 text-sm text-stone-600">
                <div className="flex items-start gap-2.5">
                  <MapPin size={16} className="text-[#173F35] shrink-0 mt-0.5" />
                  <span>{bag.storeAddress}</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Clock3 size={16} className="text-[#173F35] shrink-0" />
                  <span>Khung giờ quán mở nhận: {bag.pickupWindow}</span>
                </div>
              </div>
            </div>

            {/* Rescue Food Concept Transparency */}
            <div className="bg-[#173F35]/5 rounded-2xl p-6 border border-[#173F35]/15 space-y-3">
              <div className="flex items-center gap-2 text-[#173F35] font-serif font-bold text-base">
                <Info size={18} className="text-[#F26A3D]" />
                <span>Về túi cứu bữa của chúng tôi</span>
              </div>
              <p className="text-sm text-stone-700 leading-relaxed">
                Túi cứu bữa là phần ăn ngẫu nhiên gồm các món tươi ngon cuối ngày của quán. Quán đối
                tác tự công bố và cam kết tiêu chuẩn chất lượng an toàn vệ sinh thực phẩm; Cứu Bữa
                Tối hỗ trợ kết nối và điều phối. Phần ăn không phải là đồ thừa của khách.
              </p>
              {bag.allergens && bag.allergens.length > 0 && (
                <div className="text-xs text-stone-500 pt-2 border-t border-[#173F35]/10">
                  <span className="font-semibold text-stone-700">Lưu ý dị ứng: </span>
                  {bag.allergens.join(", ")}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Pricing, Window, and Reservation Action */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white rounded-3xl p-6 md:p-8 shadow-sm border border-[#173F35]/10 space-y-6">
              {/* Price Block */}
              <div className="space-y-2">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs uppercase tracking-wider text-stone-500 font-medium">
                    Giá cứu bữa hôm nay
                  </span>
                  <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-[#F26A3D]/10 text-[#F26A3D]">
                    Tiết kiệm {formatPrice(bag.originalPrice - bag.rescuePrice)}
                  </span>
                </div>
                <div className="flex items-baseline gap-3">
                  <span className="font-serif text-3xl md:text-4xl font-extrabold text-[#F26A3D]">
                    {formatPrice(bag.rescuePrice)}
                  </span>
                  <span className="text-lg text-stone-400 line-through">
                    {formatPrice(bag.originalPrice)}
                  </span>
                </div>
              </div>

              <div className="h-px bg-stone-100" />

              {/* Pickup Window Highlight */}
              <div className="bg-[#F7F1E5] rounded-2xl p-4 border border-[#173F35]/10 space-y-2">
                <div className="flex items-center justify-between text-xs text-stone-600 font-medium">
                  <span className="flex items-center gap-1.5">
                    <Calendar size={14} className="text-[#173F35]" /> Hôm nay
                  </span>
                  <span className="flex items-center gap-1.5 text-emerald-700 font-semibold">
                    <CheckCircle2 size={14} /> Có thể nhận tại quán
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Clock3 size={20} className="text-[#F26A3D]" />
                  <span className="font-serif text-xl font-bold text-[#173F35]">
                    {bag.pickupWindow}
                  </span>
                </div>
                <p className="text-xs text-stone-500">
                  Vui lòng đến đúng khung giờ để nhận món tươi ngon nhất.
                </p>
              </div>

              {/* Stock Availability */}
              <div className="flex items-center justify-between text-sm">
                <span className="text-stone-600">Số lượng còn lại:</span>
                {isSoldOut ? (
                  <span className="font-semibold text-red-600 bg-red-50 px-2.5 py-1 rounded-full">
                    Đã hết hàng hôm nay
                  </span>
                ) : (
                  <span className="font-semibold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                    Còn {bag.stock} túi có thể giữ
                  </span>
                )}
              </div>

              {/* Reservation CTA Button */}
              <div>
                {isSoldOut ? (
                  <button
                    type="button"
                    onClick={() => {
                      toast.info("Đã mở đăng ký nhận thông báo cho túi này khi mở bán lại!");
                    }}
                    className="w-full py-4 px-6 rounded-2xl bg-stone-200 text-stone-700 font-semibold text-base hover:bg-stone-300 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Info size={18} /> Nhận thông báo khi có túi mới
                  </button>
                ) : (
                  <Link
                    to="/reserve/$id"
                    params={{ id: bag.id }}
                    className="w-full py-4 px-6 rounded-2xl bg-[#F26A3D] hover:bg-[#d8582d] text-white font-bold text-base shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 text-center"
                  >
                    <span>Tiến hành giữ túi này</span>
                    <ShoppingBag size={18} />
                  </Link>
                )}
                <p className="text-center text-xs text-stone-500 mt-3">
                  Không thu tiền online · Thanh toán trực tiếp tại quán khi nhận túi
                </p>
              </div>

              {/* Reassurance Checklist */}
              <div className="pt-4 border-t border-stone-100 space-y-2 text-xs text-stone-600">
                <div className="flex items-center gap-2">
                  <CheckCircle2 size={14} className="text-[#173F35]" />
                  <span>Nhận mã giữ túi CBT-XXXX tức thì, không cần đợi duyệt lâu</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 size={14} className="text-[#173F35]" />
                  <span>Hủy giữ chỗ linh hoạt nếu không sắp xếp đến được</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Mobile Sticky Bottom CTA */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#173F35]/15 p-3 px-4 flex items-center justify-between gap-3 shadow-lg">
        <div>
          <div className="text-[11px] text-stone-500">Giá cứu bữa</div>
          <div className="font-serif text-xl font-bold text-[#F26A3D]">
            {formatPrice(bag.rescuePrice)}
          </div>
        </div>
        {isSoldOut ? (
          <span className="text-xs font-semibold text-stone-500 bg-stone-100 px-4 py-2.5 rounded-xl">
            Đã hết hàng
          </span>
        ) : (
          <Link
            to="/reserve/$id"
            params={{ id: bag.id }}
            className="flex-1 max-w-[220px] py-3 px-4 rounded-xl bg-[#F26A3D] text-white font-bold text-sm text-center shadow-md active:scale-98 transition-transform"
          >
            Giữ túi ngay
          </Link>
        )}
      </div>
    </div>
  );
}
