import { z } from "zod";
import { isVerifiedIdentity, type VerifiedIdentity } from "./auth";
import type { AuthorizationRepository } from "./authorization-repository";

const storeRole = z.enum(["owner", "staff"]);
const systemCapability = z.enum(["admin.operations", "finance.reconcile"]);
const storeAction = z.enum([
  "dashboard.read",
  "operations.read",
  "inventory.manage",
  "bags.configure",
  "orders.fulfill",
]);
const grantStatus = z.enum(["active", "revoked"]);
const uuid = z
  .string()
  .uuid()
  .transform((value) => value.toLowerCase());

export type StoreRole = z.infer<typeof storeRole>;
export type SystemCapability = z.infer<typeof systemCapability>;
export type StoreAction = z.infer<typeof storeAction>;

const actionsByRole: Readonly<Record<StoreRole, readonly StoreAction[]>> = {
  owner: [
    "dashboard.read",
    "operations.read",
    "inventory.manage",
    "bags.configure",
    "orders.fulfill",
  ],
  staff: ["operations.read", "orders.fulfill"],
};

/** Copy only own data fields before Zod reads the record. */
function plainRecord<Shape extends z.ZodRawShape>(shape: Shape) {
  const keys = Object.keys(shape);
  return z.preprocess((value) => {
    if (typeof value !== "object" || value === null) return undefined;
    try {
      const prototype = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== null) return undefined;
      if (Reflect.ownKeys(value).length !== keys.length) return undefined;
      const record: Record<string, unknown> = Object.create(null);
      for (const key of keys) {
        const field = Object.getOwnPropertyDescriptor(value, key);
        if (!field?.enumerable || !Object.hasOwn(field, "value")) return undefined;
        record[key] = field.value;
      }
      return record;
    } catch {
      return undefined;
    }
  }, z.object(shape).strict());
}

/** Reject holes, accessors and custom prototypes before reading grant array entries. */
function grantList<Item extends z.ZodTypeAny>(item: Item, max: number) {
  return z.preprocess((value) => {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return undefined;
    const length: unknown = Object.getOwnPropertyDescriptor(value, "length")?.value;
    if (
      typeof length !== "number" ||
      !Number.isInteger(length) ||
      length < 0 ||
      length > max ||
      Reflect.ownKeys(value).length !== length + 1
    )
      return undefined;
    const grants: unknown[] = [];
    for (let i = 0; i < length; i++) {
      const field = Object.getOwnPropertyDescriptor(value, String(i));
      if (!field?.enumerable || !Object.hasOwn(field, "value")) return undefined;
      grants.push(field.value);
    }
    return grants;
  }, z.array(item).max(max));
}

const accessSchema = plainRecord({
  version: z.literal(1),
  subject: uuid,
  stores: grantList(plainRecord({ storeId: uuid, role: storeRole, status: grantStatus }), 100),
  system: grantList(plainRecord({ capability: systemCapability, status: grantStatus }), 2),
});
export type AccessSnapshot = z.infer<typeof accessSchema>;

const requirementSchema = z.union([
  plainRecord({ scope: z.literal("store"), storeId: uuid, action: storeAction }),
  plainRecord({ scope: z.literal("system"), capability: systemCapability }),
]);
export type AuthorizationRequirement = z.infer<typeof requirementSchema>;
export type AuthorizationDecision = "allowed" | "forbidden" | "unavailable";
export interface EffectiveAccess {
  readonly subject: string;
  readonly stores: readonly { storeId: string; actions: readonly StoreAction[] }[];
  readonly system: readonly SystemCapability[];
}

/** Supply the order's authoritative store ID. The mutation must also check order eligibility. */
export function orderFulfillmentRequirement(storeId: string): AuthorizationRequirement {
  return { scope: "store", storeId, action: "orders.fulfill" };
}

const LOOKUP_DEADLINE_MS = 8_000;

function validateSnapshot(rawSnapshot: unknown, subject: string): AccessSnapshot | undefined {
  const result = accessSchema.safeParse(rawSnapshot);
  if (!result.success || result.data.subject !== subject) return undefined;
  const { stores, system } = result.data;
  if (
    new Set(stores.map((grant) => grant.storeId)).size !== stores.length ||
    new Set(system.map((grant) => grant.capability)).size !== system.length
  ) {
    return undefined;
  }
  return result.data;
}

/** Pure store/system policy with no fallback from one scope to the other. */
function evaluate(
  { stores, system }: AccessSnapshot,
  requirement: AuthorizationRequirement,
): "allowed" | "forbidden" {
  if (requirement.scope === "system") {
    return system.some(
      (grant) => grant.status === "active" && grant.capability === requirement.capability,
    )
      ? "allowed"
      : "forbidden";
  }
  const membership = stores.find((grant) => grant.storeId === requirement.storeId);
  return membership?.status === "active" &&
    actionsByRole[membership.role].includes(requirement.action)
    ? "allowed"
    : "forbidden";
}

/** Read and validate a fresh snapshot before making a decision or projecting effective access. */
async function withAccessSnapshot<T>(
  identity: VerifiedIdentity,
  signal: AbortSignal,
  repository: AuthorizationRepository | undefined,
  decide: (snapshot: AccessSnapshot) => T,
): Promise<T | "forbidden" | "unavailable"> {
  if (!isVerifiedIdentity(identity)) return "forbidden";
  const subject = uuid.safeParse(identity.id);
  if (!subject.success) return "forbidden";
  if (!repository || signal.aborted) return "unavailable";

  const deadline = new AbortController();
  const lookupSignal = AbortSignal.any([signal, deadline.signal]);
  const expiresAt = performance.now() + LOOKUP_DEADLINE_MS;
  const isInterrupted = () => lookupSignal.aborted || performance.now() >= expiresAt;
  const timeout = setTimeout(() => deadline.abort(), LOOKUP_DEADLINE_MS);
  let onAbort: (() => void) | undefined;

  try {
    const interrupted = new Promise<never>((_, reject) => {
      onAbort = () => reject(new Error("AUTHORIZATION_LOOKUP_ABORTED"));
      lookupSignal.addEventListener("abort", onAbort, { once: true });
    });
    // Attach both race handlers before invoking the repository, including for a late rejection.
    const lookup = Promise.resolve().then(() => {
      lookupSignal.throwIfAborted();
      return repository.readOwnAccess(identity, lookupSignal);
    });
    const rawSnapshot = await Promise.race([interrupted, lookup]);
    if (isInterrupted()) return "unavailable";
    const snapshot = validateSnapshot(rawSnapshot, subject.data);
    if (!snapshot) return "unavailable";
    const decision = decide(snapshot);
    return isInterrupted() ? "unavailable" : decision;
  } catch {
    return "unavailable";
  } finally {
    clearTimeout(timeout);
    if (onAbort) lookupSignal.removeEventListener("abort", onAbort);
  }
}

export async function authorize(
  identity: VerifiedIdentity,
  requirement: AuthorizationRequirement,
  signal: AbortSignal,
  repository?: AuthorizationRepository,
): Promise<AuthorizationDecision> {
  if (!isVerifiedIdentity(identity)) return "forbidden";
  const parsed = requirementSchema.safeParse(requirement);
  if (!parsed.success) return "forbidden";
  return withAccessSnapshot(identity, signal, repository, (snapshot) =>
    evaluate(snapshot, parsed.data),
  );
}

export function readEffectiveAccess(
  identity: VerifiedIdentity,
  signal: AbortSignal,
  repository?: AuthorizationRepository,
): Promise<EffectiveAccess | "forbidden" | "unavailable"> {
  return withAccessSnapshot<EffectiveAccess | "forbidden">(
    identity,
    signal,
    repository,
    ({ subject, stores, system }) => {
      const effectiveStores = stores
        .filter((grant) => grant.status === "active")
        .map(({ storeId, role }) => ({ storeId, actions: [...actionsByRole[role]] }));
      const effectiveSystem = system
        .filter((grant) => grant.status === "active")
        .map((grant) => grant.capability);
      if (effectiveStores.length === 0 && effectiveSystem.length === 0) return "forbidden";
      return { subject, stores: effectiveStores, system: effectiveSystem };
    },
  );
}
