// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { clearIntent, readIntent, recordConversion, saveIntent } from "./reservation-intent";

const bag = "20000000-0000-4000-8000-000000000003";
beforeEach(() => localStorage.clear());

it("reuses the exact saved payload and key on reload and isolates accounts", async () => {
  const saved = await saveIntent("customer-a", bag, 2);
  expect(readIntent("customer-a", bag)).toEqual(saved);
  expect(await saveIntent("customer-a", bag, 3)).toEqual(saved);
  expect(readIntent("customer-b", bag)).toBeNull();
  const other = await saveIntent("customer-b", bag, 3);
  expect(other.idempotencyKey).not.toBe(saved.idempotencyKey);
  clearIntent("customer-a", other);
  expect(readIntent("customer-a", bag)).toEqual(saved);
  clearIntent("customer-a", saved);
  expect(readIntent("customer-a", bag)).toBeNull();
});

it("exits before reservation submission if intent cannot be saved", async () => {
  const storage = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new Error("full"); });
  try {
    await expect(saveIntent("customer-a", bag, 2)).rejects.toThrow("full");
    expect(readIntent("customer-a", bag)).toBeNull();
  } finally { storage.mockRestore(); }
});

it("emits a consented conversion once, allowing a later opt-in", async () => {
  const denied = vi.fn(() => false);
  const send = vi.fn(() => true);
  await recordConversion(bag, denied);
  await recordConversion(bag, send);
  await recordConversion(bag, send);
  expect(denied).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledTimes(1);
});

it("blocks new intent inside the lock boundary when eligibility expires while waiting, without touching persisted intents", async () => {
  const originalLocks = Object.getOwnPropertyDescriptor(navigator, "locks");
  try {
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: {
        request: vi.fn(async (_name: string, cb: () => unknown) => cb()),
      },
    });

    // Case 1: no existing intent and gate returns false -> returns null and writes nothing
    const denied = await saveIntent("customer-lock", bag, 2, () => false);
    expect(denied).toBeNull();
    expect(readIntent("customer-lock", bag)).toBeNull();

    // Case 2: persisted intent already exists before cutoff -> preserved verbatim even when gate returns false
    const committed = await saveIntent("customer-lock", bag, 2, () => true);
    expect(committed).not.toBeNull();
    const replayed = await saveIntent("customer-lock", bag, 3, () => false);
    expect(replayed).toEqual(committed);
    expect(readIntent("customer-lock", bag)).toEqual(committed);
  } finally {
    if (originalLocks) {
      Object.defineProperty(navigator, "locks", originalLocks);
    } else {
      delete (navigator as { locks?: unknown }).locks;
    }
  }
});