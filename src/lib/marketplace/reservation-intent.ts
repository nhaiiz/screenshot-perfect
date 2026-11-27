import { z } from "zod";

const intentSchema = z.object({
  bagId: z.string().uuid(),
  quantity: z.number().int().min(1).max(3),
  idempotencyKey: z.string().uuid(),
}).strict();

export type ReservationIntent = z.infer<typeof intentSchema>;

function key(customerId: string, bagId: string) {
  return `vnvh:reservation-intent:${customerId}:${bagId}`;
}

export function readIntent(customerId: string, bagId: string): ReservationIntent | null {
  const value = localStorage.getItem(key(customerId, bagId));
  if (value === null) return null;
  const intent = intentSchema.parse(JSON.parse(value));
  if (intent.bagId !== bagId) throw new Error("MISMATCHED_RESERVATION_INTENT");
  return intent;
}

export async function saveIntent(
  customerId: string,
  bagId: string,
  quantity: number,
): Promise<ReservationIntent>;
export async function saveIntent(
  customerId: string,
  bagId: string,
  quantity: number,
  canCreateNew: () => boolean,
): Promise<ReservationIntent | null>;
export async function saveIntent(
  customerId: string,
  bagId: string,
  quantity: number,
  canCreateNew?: () => boolean,
): Promise<ReservationIntent | null> {
  const save = () => {
    const pending = readIntent(customerId, bagId);
    if (pending) return pending;
    if (canCreateNew && !canCreateNew()) return null;
    const intent = intentSchema.parse({ bagId, quantity, idempotencyKey: crypto.randomUUID() });
    // Never submit a new intent if browser storage could not persist it.
    localStorage.setItem(key(customerId, bagId), JSON.stringify(intent));
    return intent;
  };
  return navigator.locks ? navigator.locks.request(key(customerId, bagId), save) : save();
}

export function clearIntent(customerId: string, intent: ReservationIntent) {
  if (readIntent(customerId, intent.bagId)?.idempotencyKey === intent.idempotencyKey) {
    localStorage.removeItem(key(customerId, intent.bagId));
  }
}

export async function recordConversion(reservationId: string, emit: () => boolean) {
  const name = `vnvh:reservation-conversion:${reservationId}`;
  const send = () => {
    if (!localStorage.getItem(name) && emit()) localStorage.setItem(name, "1");
  };
  try {
    if (navigator.locks) await navigator.locks.request(name, send);
    else send();
  } catch {
    // Browser storage or analytics errors must not affect a committed reservation.
  }
}
