import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@tanstack/react-router");
  return {
    ...actual,
    Link: ({ to, params, search, hash, children, className, onClick, ...props }: any) => {
      const baseHref =
        typeof to === "string" && params?.id ? to.replace("$id", params.id) : typeof to === "string" ? to : "#";
      const qs =
        search && typeof search === "object"
          ? new URLSearchParams(
              Object.entries(search).filter(([, v]) => v !== undefined) as [string, string][],
            ).toString()
          : "";
      const resolvedHref = qs ? `${baseHref}?${qs}` : baseHref;
      return (
        <a href={resolvedHref} className={className} onClick={onClick} {...props}>
          {children}
        </a>
      );
    },
    useNavigate: () => vi.fn(),
  };
});

import { catalog } from "@/lib/marketplace/catalog";
import * as checkout from "@/lib/marketplace/checkout";
import { clearPublicCatalogCache } from "@/lib/marketplace/public-catalog-cache";
import { Marketplace } from "./marketplace";
import { BehindTheDinner } from "./dinner-edition/behind-the-dinner";

const futureServiceDate = new Date(Date.now() + 31 * 60 * 60 * 1000).toISOString().slice(0, 10);
const scheduledCatalog = catalog.map((item) => ({
  ...item,
  schedule: {
    availability: "open" as const,
    serviceDate: futureServiceDate,
    reservationOpensAt: `${futureServiceDate}T00:00:00+07:00`,
    reservationClosesAt: `${futureServiceDate}T17:45:00+07:00`,
    pickupStartsAt: `${futureServiceDate}T18:00:00+07:00`,
    pickupEndsAt: `${futureServiceDate}T19:30:00+07:00`,
  },
}));

const sampleStores: checkout.PublicPartnerStore[] = scheduledCatalog.map((item, idx) => ({
  id: item.storeId,
  slug: `store-${idx + 1}`,
  name: item.store,
  address: item.district,
  rawCategory: item.category === "bakery" ? "bakery" : item.category === "vegetarian" ? "fresh" : "rice",
  category: item.category,
  publicEligible: true,
}));

describe("Marketplace Lite", () => {
  beforeEach(() => {
    clearPublicCatalogCache();
    vi.restoreAllMocks();
    vi.spyOn(checkout, "loadPublicCatalogSnapshot").mockImplementation(async (_signal, opts) => {
      const storeFilter = opts?.storeId?.trim().toLowerCase();
      return {
        stores: sampleStores,
        listings: storeFilter
          ? scheduledCatalog.filter((item) => item.storeId.toLowerCase() === storeFilter)
          : [...scheduledCatalog],
      };
    });
  });

  it("combines category and unaccented search, then restores the catalog on reset", async () => {
    render(<Marketplace initialView="catalog" />);
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(4));

    const search = screen.getByRole("searchbox", { name: "Tìm món hoặc tên quán" });
    expect(screen.getByRole("status")).toHaveTextContent("4 túi đồ ăn");

    fireEvent.change(search, { target: { value: "BEP   quan 1" } });
    expect(screen.getByRole("article")).toHaveTextContent("Túi cơm nhà");

    const bakery = screen.getByRole("button", { name: "Bánh" });
    fireEvent.click(bakery);
    expect(bakery).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("status")).toHaveTextContent("0 túi đồ ăn");
    expect(screen.queryByRole("article")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
    expect(search).toHaveValue("");
    expect(screen.getByRole("button", { name: "Tất cả" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByRole("article")).toHaveLength(4);
  });

  it("sorts prices in both directions and preserves the default order when restored", async () => {
    render(<Marketplace initialView="catalog" />);
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(4));

    const sort = screen.getByRole("combobox", { name: "Sắp xếp" });
    const first = () => screen.getAllByRole("article")[0];
    fireEvent.change(sort, { target: { value: "price-asc" } });
    expect(first()).toHaveTextContent("Túi bánh mới nướng");
    fireEvent.change(sort, { target: { value: "price-desc" } });
    expect(first()).toHaveTextContent("Túi bánh và cà phê");
    fireEvent.change(sort, { target: { value: "featured" } });
    expect(first()).toHaveTextContent("Túi cơm nhà");
  });

  it("renders single-navigation product cards with VND-only savings and no course number clutter", async () => {
    render(<Marketplace initialView="catalog" />);
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(4));

    expect(screen.queryByText(/MÓN SỐ/i)).toBeNull();
    expect(screen.getByText(/Tiết kiệm 41\.000/i)).toBeInTheDocument();

    const firstCardLink = screen.getByRole("link", { name: /Túi cơm nhà tại Bếp Mâm Nhỏ/i });
    expect(firstCardLink).toHaveAttribute("href", `/bags/${catalog[0]!.id}?from=%2Fexplore`);

    // Switch to Index view and verify single-link rows
    fireEvent.click(screen.getByRole("radio", { name: /Chế độ Mục lục/i }));
    expect(screen.getAllByRole("article")).toHaveLength(4);
  });

  it("filters catalog by partner store and handles active 0-bag and invalid/inactive store_id states", async () => {
    const emptyActiveStore: checkout.PublicPartnerStore = {
      id: "10000000-0000-4000-8000-000000000099",
      slug: "bep-chua-mo-tui",
      name: "Bếp Chưa Mở Túi",
      address: "Quận 7",
      rawCategory: "rice",
      category: "dinner",
      publicEligible: true,
    };

    vi.spyOn(checkout, "loadPublicCatalogSnapshot").mockImplementation(async (_signal, opts) => {
      const storeFilter = opts?.storeId?.trim().toLowerCase();
      const allStores = [...sampleStores, emptyActiveStore];
      return {
        stores: allStores,
        listings: storeFilter
          ? scheduledCatalog.filter((item) => item.storeId.toLowerCase() === storeFilter)
          : [...scheduledCatalog],
      };
    });

    const { rerender } = render(
      <Marketplace initialView="catalog" initialStoreId={sampleStores[0]!.id} />,
    );
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(1));
    expect(screen.getAllByText("Bếp Mâm Nhỏ").length).toBeGreaterThanOrEqual(2);

    // Switch to active partner store with 0 bags today
    const storeSelect = screen.getByRole("combobox", { name: "Lọc theo cửa hàng" });
    fireEvent.change(storeSelect, { target: { value: emptyActiveStore.id } });
    await waitFor(() => {
      expect(screen.getByText(/Quán Bếp Chưa Mở Túi hôm nay chưa có túi mở đặt/i)).toBeInTheDocument();
    });

    // Invalid or deactivated store_id shows explicit fallback & reset button
    rerender(<Marketplace initialView="catalog" initialStoreId="99999999-9999-4999-8999-999999999999" />);
    await waitFor(() => {
      expect(
        screen.getByText(/Cửa hàng này hiện không còn mở công khai hoặc không tồn tại/i),
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Xem tất cả cửa hàng" }));
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(4));
  });

  it("renders Behind the Dinner from real ACTIVE stores including 0-bag partner and store filter CTA", () => {
    const dynamicStores: checkout.PublicPartnerStore[] = [
      sampleStores[0]!,
      {
        id: "10000000-0000-4000-8000-000000000077",
        slug: "bep-thuc-te",
        name: "Bếp Đối Tác Thật 0 Túi",
        address: "Quận 5",
        rawCategory: "fresh",
        category: "vegetarian",
        publicEligible: true,
      },
    ];

    render(
      <BehindTheDinner
        stores={dynamicStores}
        listings={[catalog[0]!]}
        catalogStatus="ready"
      />,
    );

    expect(screen.getByText("Bếp Mâm Nhỏ")).toBeInTheDocument();
    expect(screen.getByText("Bếp Đối Tác Thật 0 Túi")).toBeInTheDocument();
    expect(screen.getByText("Hôm nay chưa có túi mở đặt")).toBeInTheDocument();
    expect(screen.queryByText("Lò Bánh Bơ Vàng")).not.toBeInTheDocument();

    const cta = screen.getByRole("link", { name: /Xem túi của Bếp Đối Tác Thật 0 Túi/i });
    expect(cta).toHaveAttribute(
      "href",
      "/explore?store_id=10000000-0000-4000-8000-000000000077",
    );
  });

  it("keeps sticky header CSS free of global html/body overflow-x: hidden regressions", async () => {
    render(<Marketplace initialView="catalog" />);
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(4));
    const header = document.querySelector("header.marketplace-header");
    expect(header).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Vừa Ngon Vừa Hời Trang chủ" })).toBeInTheDocument();
    expect(screen.getByText("TP. Hồ Chí Minh")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Xem danh sách Vé của tôi" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Khám phá tất cả túi phần ăn hôm nay" })).toBeInTheDocument();

    const dinnerTicketCss = readFileSync(resolve(__dirname, "dinner-ticket.css"), "utf8");
    const marketplaceCss = readFileSync(resolve(__dirname, "marketplace.css"), "utf8");
    expect(marketplaceCss).toMatch(/\.marketplace-header\s*\{[^}]*position:\s*sticky/s);
    expect(dinnerTicketCss).not.toMatch(/(?:html|body)[^{]*\{[^}]*overflow-x:\s*hidden/s);
    expect(dinnerTicketCss).not.toMatch(/\.cbt-reservation-root\s*\{[^}]*overflow-x:\s*hidden/s);
  });
});
