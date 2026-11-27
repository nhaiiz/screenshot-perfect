import bakery from "@/assets/bakery.jpg";
import cafe from "@/assets/cafe.jpg";
import dinner from "@/assets/dinner.jpg";
import vegetarian from "@/assets/vegetarian.jpg";

export const categories = {
  dinner: "Bữa tối",
  bakery: "Bánh",
  vegetarian: "Món chay",
  cafe: "Cà phê",
} as const;

export type Category = keyof typeof categories;
export type CatalogSort = "featured" | "price-asc" | "price-desc";

export interface Listing {
  id: string;
  storeId: string;
  category: Category;
  title: string;
  store: string;
  district: string;
  price: number;
  originalPrice: number;
  stock: number;
  pickup: string;
  image: string;
  description: string;
  schedule?: {
    availability: "opens_later" | "open" | "paused" | "closed" | "sold_out";
    serviceDate: string;
    pickupStartsAt: string;
    pickupEndsAt: string;
    reservationOpensAt?: string | null;
    reservationClosesAt?: string | null;
  };
}

// Synthetic public listings for A01. IDs use the same UUID shape as stores and rescue bags.
export const catalog: readonly Listing[] = [
  {
    id: "731dea10-0412-4481-a000-000000000001",
    storeId: "3a732110-0412-4481-a000-000000000001",
    category: "dinner",
    title: "Túi cơm nhà",
    store: "Bếp Mâm Nhỏ",
    district: "Quận 1",
    price: 49000,
    originalPrice: 90000,
    stock: 4,
    pickup: "18:00–20:00",
    image: dinner,
    description: "Một phần cơm, một món mặn và rau theo thực đơn trong ngày của bếp.",
  },
  {
    id: "731dea10-0412-4481-a000-000000000002",
    storeId: "3a732110-0412-4481-a000-000000000002",
    category: "bakery",
    title: "Túi bánh mới nướng",
    store: "Lò Bánh Bơ Vàng",
    district: "Quận 3",
    price: 39000,
    originalPrice: 75000,
    stock: 6,
    pickup: "17:30–19:30",
    image: bakery,
    description: "Các loại bánh mì và bánh ngọt còn lại từ mẻ nướng trong ngày.",
  },
  {
    id: "731dea10-0412-4481-a000-000000000003",
    storeId: "3a732110-0412-4481-a000-000000000003",
    category: "vegetarian",
    title: "Túi rau củ và cơm chay",
    store: "Bếp Mầm Xanh",
    district: "Bình Thạnh",
    price: 45000,
    originalPrice: 85000,
    stock: 3,
    pickup: "18:00–19:30",
    image: vegetarian,
    description: "Cơm chay dùng cùng rau củ và món từ đậu theo thực đơn trong ngày.",
  },
  {
    id: "731dea10-0412-4481-a000-000000000004",
    storeId: "3a732110-0412-4481-a000-000000000004",
    category: "cafe",
    title: "Túi bánh và cà phê",
    store: "Quầy Cà Phê Nâu",
    district: "Phú Nhuận",
    price: 55000,
    originalPrice: 95000,
    stock: 2,
    pickup: "16:30–18:30",
    image: cafe,
    description: "Một ly cà phê và bánh trong ngày từ quầy.",
  },
];

function normalizeSearch(value: string) {
  return value
    .trim()
    .toLocaleLowerCase("vi")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/g, "d");
}

export function filterCatalog(query: string, category: Category | "all", sort: CatalogSort, source: readonly Listing[] = catalog) {
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
  const listings = source.filter((listing) => {
    if (category !== "all" && listing.category !== category) return false;
    const searchable = normalizeSearch(
      `${listing.title} ${listing.store} ${listing.district} ${categories[listing.category]}`,
    );
    return terms.every((term) => searchable.includes(term));
  });

  if (sort === "price-asc") return listings.sort((a, b) => a.price - b.price);
  if (sort === "price-desc") return listings.sort((a, b) => b.price - a.price);
  return listings;
}

const currency = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });

export function formatPrice(price: number) {
  return currency.format(price);
}
