import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@tanstack/react-router");
  return {
    ...actual,
    Link: ({ to, params, search, hash, children, className, onClick, ...props }: any) => {
      const resolvedHref =
        typeof to === "string" && params?.id ? to.replace("$id", params.id) : typeof to === "string" ? to : "#";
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
import { Marketplace } from "./marketplace";

describe("Marketplace Lite", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(checkout, "loadMarketplaceListings").mockResolvedValue([...catalog]);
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
    expect(firstCardLink).toHaveAttribute("href", `/bags/${catalog[0]!.id}`);

    // Switch to Index view and verify single-link rows
    fireEvent.click(screen.getByRole("radio", { name: /Chế độ Mục lục/i }));
    expect(screen.getAllByRole("article")).toHaveLength(4);
  });
});
