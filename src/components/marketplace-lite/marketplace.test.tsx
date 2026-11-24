import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@tanstack/react-router");
  return {
    ...actual,
    Link: ({ to, search, hash, children, className, onClick, ...props }: any) => (
      <a href={typeof to === "string" ? to : "#"} className={className} onClick={onClick} {...props}>
        {children}
      </a>
    ),
  };
});

import { Marketplace } from "./marketplace";

describe("Marketplace Lite", () => {
  it("combines category and unaccented search, then restores the catalog on reset", () => {
    render(<Marketplace />);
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

  it("sorts prices in both directions and preserves the default order when restored", () => {
    render(<Marketplace />);
    const sort = screen.getByRole("combobox", { name: "Sắp xếp" });
    const first = () => screen.getAllByRole("article")[0];
    fireEvent.change(sort, { target: { value: "price-asc" } });
    expect(first()).toHaveTextContent("Túi bánh mới nướng");
    fireEvent.change(sort, { target: { value: "price-desc" } });
    expect(first()).toHaveTextContent("Túi bánh và cà phê");
    fireEvent.change(sort, { target: { value: "featured" } });
    expect(first()).toHaveTextContent("Túi cơm nhà");
  });

  it("opens a read-only listing detail and restores focus when closed", async () => {
    render(<Marketplace />);
    const trigger = screen.getByRole("button", { name: "Túi cơm nhà" });
    trigger.focus();
    fireEvent.click(trigger);

    const detail = screen.getByRole("dialog", { name: "Túi cơm nhà" });
    expect(detail).toHaveTextContent("18:00–20:00");
    expect(within(detail).getAllByRole("button")).toHaveLength(1);

    fireEvent.keyDown(detail, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});
