import { z } from "zod";
import type { ApiConfig, ServerEnvironment } from "./config";
import { ApiError, errorResponse, jsonResponse } from "./errors";
import { base64url, fromBase64url, keyBytes, verifyTicketToken } from "./ticket-qr";
import { readJson, upstream, type Transport } from "./transport";

const uuid = z.string().uuid();
const time = z.string().datetime({ offset: true });
const immutableSecret = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const pickupVerification = z
  .object({
    qrToken: z.string().min(1).max(180),
    pin: z.string().regex(/^\d{6}$/),
  })
  .strict();
export const pickupReport = z.object({
  reportProof: z.string().min(1).max(500),
  fulfilledQuantity: z.number().int().min(1).max(3).optional(),
}).strict();
export const pickupPinRotation = z.object({ expiresAt: time }).strict();

const reportingScope = z
  .object({
    reservationId: uuid,
    storeId: uuid,
    pinVersion: uuid,
    expiresAt: time,
  })
  .strict();
const contextSchema = reportingScope
  .omit({ expiresAt: true })
  .extend({
    status: z.enum(["verified_early", "eligible", "supplemental", "already_reported", "reporting_expired"]),
    salt: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
    verifier: immutableSecret,
    quantity: z.number().int().min(1).max(3),
    pickupStartsAt: time,
    pickupEndsAt: time,
    reportingDeadline: time,
    verifiedAt: time,
    reportedAt: time.nullable(),
    pinExpiresAt: time,
    proofExpiresAt: time.nullable(),
  })
  .refine((context) => {
    const canReport = context.status === "eligible" || context.status === "supplemental";
    if ((context.status === "already_reported") !== (context.reportedAt !== null)) return false;
    const startsAt = Date.parse(context.pickupStartsAt);
    const endsAt = Date.parse(context.pickupEndsAt);
    const deadline = Date.parse(context.reportingDeadline);
    const verifiedAt = Date.parse(context.verifiedAt);
    if (!(startsAt < endsAt && endsAt < deadline)) return false;
    const phase = verifiedAt < startsAt ? "verified_early"
      : verifiedAt < endsAt ? "eligible"
        : verifiedAt < deadline ? "supplemental" : "reporting_expired";
    if (context.status !== "already_reported" && context.status !== phase) return false;
    if (context.proofExpiresAt === null) return !canReport;
    const proofExpiry = Date.parse(context.proofExpiresAt);
    return canReport && proofExpiry > verifiedAt &&
      proofExpiry <= Math.min(verifiedAt + 300_000, Date.parse(context.pinExpiresAt), deadline);
  });

const encoder = new TextEncoder();
const denied = () => new ApiError(403, "PICKUP_VERIFICATION_FAILED");

export interface PickupDependencies {
  config: ApiConfig;
  environment: ServerEnvironment;
  transport: Transport;
  signal: AbortSignal;
  now: () => number;
}

function pickupSecrets({ environment }: PickupDependencies) {
  const root = keyBytes(environment["BFF_PICKUP_CRYPTO_KEY"]);
  const apiKey = environment["BFF_PICKUP_SUPABASE_SECRET_KEY"];
  const previous = environment["BFF_PICKUP_PREVIOUS_SESSION_KEY"];
  const previousKey = previous === undefined ? undefined : keyBytes(previous);
  if (
    !root ||
    typeof apiKey !== "string" ||
    !/^sb_secret_[A-Za-z0-9_-]+$/.test(apiKey) ||
    (previous !== undefined && !previousKey)
  ) {
    throw new ApiError(503, "PICKUP_UNAVAILABLE");
  }
  return { root, apiKey, previousKey };
}

function deriveKey(
  secret: CryptoKey,
  project: string,
  purpose: string,
  algorithm: AesDerivedKeyParams | HmacImportParams,
  usages: KeyUsage[],
) {
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: encoder.encode(project), info: encoder.encode(purpose) },
    secret,
    algorithm,
    false,
    usages,
  );
}

async function secretKey(root: Uint8Array<ArrayBuffer>) {
  return crypto.subtle.importKey("raw", root, "HKDF", false, ["deriveKey"]);
}

async function pinVerifier(
  pin: string,
  salt: string,
  root: Uint8Array<ArrayBuffer>,
  project: string,
) {
  const pepperKey = await deriveKey(
    await secretKey(root),
    project,
    "cbt-store-pin-v1",
    { name: "HMAC", hash: "SHA-256" },
    ["sign"],
  );
  const peppered = await crypto.subtle.sign("HMAC", pepperKey, encoder.encode(pin));
  const password = await crypto.subtle.importKey("raw", peppered, "PBKDF2", false, ["deriveBits"]);
  const verifier = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      // Keep within the Workers Web Crypto limit. The server pepper protects a database-only leak.
      iterations: 100_000,
      salt: fromBase64url(salt),
    },
    password,
    256,
  );
  return base64url(new Uint8Array(verifier));
}

async function pinFingerprint(pin: string, root: Uint8Array<ArrayBuffer>, project: string) {
  const key = await deriveKey(
    await secretKey(root),
    project,
    "cbt-store-pin-fingerprint-v1",
    { name: "HMAC", hash: "SHA-256" },
    ["sign"],
  );
  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(pin))));
}

function equalVerifier(first: string, second: string) {
  let difference = first.length ^ second.length;
  for (let index = 0; index < 43; index += 1) {
    difference |= first.charCodeAt(index) ^ second.charCodeAt(index);
  }
  return difference === 0;
}

async function proofKey(root: Uint8Array<ArrayBuffer>, project: string) {
  return deriveKey(
    await secretKey(root),
    project,
    "cbt-store-report-proof-v1",
    { name: "AES-GCM", length: 256 },
    ["encrypt", "decrypt"],
  );
}

async function createProof(
  root: Uint8Array<ArrayBuffer>,
  project: string,
  scope: z.infer<typeof reportingScope>,
) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = encoder.encode(JSON.stringify(scope));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await proofKey(root, project),
    data,
  );
  return "v1." + base64url(iv) + "." + base64url(new Uint8Array(encrypted));
}

async function readProof(root: Uint8Array<ArrayBuffer>, project: string, proof: string) {
  const match = /^v1\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{23,450})$/.exec(proof);
  if (!match?.[1] || !match[2]) throw denied();
  try {
    const decrypted = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64url(match[1]) },
      await proofKey(root, project),
      fromBase64url(match[2]),
    );
    return reportingScope.parse(
      JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(decrypted)),
    );
  } catch {
    throw denied();
  }
}

async function callPickupRpc(
  deps: PickupDependencies,
  name:
    | "pickup_verification_v2"
    | "report_store_pickup_v1"
    | "report_store_pickup_quantity_v1"
    | "rotate_store_pickup_pin_v1"
    | "revoke_store_pickup_pin_v1",
  params: Record<string, string | number>,
  apiKey: string,
  adminToken?: string,
) {
  const headers = new Headers({
    apikey: apiKey,
    "Content-Type": "application/json",
    Accept: "application/json",
  });
  if (adminToken) headers.set("Authorization", "Bearer " + adminToken);
  return upstream(
    deps.transport,
    deps.config.supabaseUrl + "/rest/v1/rpc/" + name,
    { method: "POST", headers, body: JSON.stringify(params), signal: deps.signal },
    "PICKUP_UNAVAILABLE",
    async (response, signal) => {
      const value = await readJson(response, 8192, signal);
      if (response.ok) return value;
      const error = z.object({ code: z.string(), message: z.string() }).safeParse(value);
      if (adminToken && error.success) {
        if (error.data.code === "42501") throw new ApiError(403, "FORBIDDEN");
        if (error.data.code === "22023") throw new ApiError(400, "BAD_REQUEST");
        if (error.data.code === "P0001" && error.data.message === "PICKUP_STORE_NOT_FOUND") {
          throw new ApiError(404, "NOT_FOUND");
        }
        if (error.data.code === "P0001" && error.data.message === "PICKUP_PIN_RETRY") {
          throw new ApiError(409, "PICKUP_PIN_RETRY");
        }
      }
      throw new ApiError(502, "PICKUP_UNAVAILABLE");
    },
  );
}

export async function verifyPickup(
  deps: PickupDependencies,
  body: z.infer<typeof pickupVerification>,
) {
  const { apiKey, root, previousKey } = pickupSecrets(deps);
  const nonce = await verifyTicketToken(deps.config, body.qrToken, previousKey);
  if (!nonce) throw denied();
  const raw = await callPickupRpc(deps, "pickup_verification_v2", { p_nonce: nonce }, apiKey);
  const rejection = z.object({ status: z.enum(["invalid", "rate_limited"]) }).safeParse(raw);
  if (rejection.success) {
    if (rejection.data.status === "invalid") throw denied();
    const response = errorResponse(new ApiError(429, "RATE_LIMITED"));
    response.headers.set("Retry-After", "300");
    return response;
  }
  const context = contextSchema.safeParse(raw);
  if (!context.success) throw new ApiError(502, "PICKUP_UNAVAILABLE");
  const {
    salt,
    verifier,
    quantity,
    pickupStartsAt,
    pickupEndsAt,
    reportingDeadline,
    verifiedAt,
    reportedAt,
    status,
    reservationId,
    storeId,
    pinVersion,
    pinExpiresAt,
    proofExpiresAt,
  } = context.data;
  const now = deps.now() * 1000;
  if (
    !equalVerifier(await pinVerifier(body.pin, salt, root, deps.config.supabaseUrl), verifier) ||
    Date.parse(pinExpiresAt) <= now
  )
    throw denied();
  if (status === "reporting_expired") {
    return jsonResponse({ status, verifiedAt, reportingDeadline, reportProof: null, reportProofExpiresAt: null });
  }
  if (status === "already_reported") {
    return jsonResponse({ status, reportedAt, reconciliationStatus: "pending", reportProof: null, reportProofExpiresAt: null });
  }
  if (proofExpiresAt && Date.parse(proofExpiresAt) <= now) throw denied();
  const proof = proofExpiresAt
    ? await createProof(root, deps.config.supabaseUrl, {
        reservationId,
        storeId,
        pinVersion,
        expiresAt: proofExpiresAt,
      })
    : null;
  return jsonResponse({
    status,
    quantity,
    pickupStartsAt,
    pickupEndsAt,
    reportingDeadline,
    verifiedAt,
    reportedAt: null,
    reconciliationStatus: null,
    reportProof: proof,
    reportProofExpiresAt: proofExpiresAt,
  });
}

export async function submitPickupReport(deps: PickupDependencies, proof: string, key: string, fulfilledQuantity?: number) {
  const { apiKey, root } = pickupSecrets(deps);
  const scope = await readProof(root, deps.config.supabaseUrl, proof);
  if (Date.parse(scope.expiresAt) <= deps.now() * 1000) throw denied();
  const raw = await callPickupRpc(
    deps,
    fulfilledQuantity === undefined ? "report_store_pickup_v1" : "report_store_pickup_quantity_v1",
    {
      p_reservation_id: scope.reservationId,
      p_store_id: scope.storeId,
      p_pin_version: scope.pinVersion,
      p_expires_at: scope.expiresAt,
      p_idempotency_key: key,
      ...(fulfilledQuantity === undefined ? {} : { p_fulfilled_quantity: fulfilledQuantity }),
    },
    apiKey,
  );
  if (z.object({ status: z.literal("invalid") }).safeParse(raw).success) throw denied();
  if (z.object({ status: z.literal("quantity_conflict") }).safeParse(raw).success) {
    throw new ApiError(409, "IDEMPOTENCY_CONFLICT");
  }
  const result = z
    .object({ status: z.enum(["reported", "already_reported"]), reportedAt: time })
    .safeParse(raw);
  if (!result.success) throw new ApiError(502, "PICKUP_UNAVAILABLE");
  const { status, reportedAt } = result.data;
  return jsonResponse(
    { status, reportedAt, reconciliationStatus: "pending" },
    status === "reported" ? 201 : 200,
  );
}

function createPin() {
  const random = new Uint32Array(1);
  const limit = Math.floor(2 ** 32 / 1_000_000) * 1_000_000;
  do {
    crypto.getRandomValues(random);
  } while (random[0]! >= limit);
  return (random[0]! % 1_000_000).toString().padStart(6, "0");
}

export async function rotatePickupPin(
  deps: PickupDependencies,
  storeId: string,
  expiresAt: string,
  adminToken: string,
) {
  const { root } = pickupSecrets(deps);
  const pin = createPin();
  const salt = base64url(crypto.getRandomValues(new Uint8Array(16)));
  const [verifier, fingerprint] = await Promise.all([
    pinVerifier(pin, salt, root, deps.config.supabaseUrl),
    pinFingerprint(pin, root, deps.config.supabaseUrl),
  ]);
  const raw = await callPickupRpc(
    deps,
    "rotate_store_pickup_pin_v1",
    {
      p_store_id: storeId,
      p_salt: salt,
      p_verifier: verifier,
      p_fingerprint: fingerprint,
      p_expires_at: expiresAt,
    },
    deps.config.publicKey,
    adminToken,
  );
  const result = z.object({ version: uuid, expiresAt: time }).safeParse(raw);
  if (!result.success) throw new ApiError(502, "PICKUP_UNAVAILABLE");
  return jsonResponse({ pin, ...result.data });
}

export async function revokePickupPin(
  deps: PickupDependencies,
  storeId: string,
  adminToken: string,
) {
  const result = await callPickupRpc(
    deps,
    "revoke_store_pickup_pin_v1",
    { p_store_id: storeId },
    deps.config.publicKey,
    adminToken,
  );
  if (result !== true) throw new ApiError(502, "PICKUP_UNAVAILABLE");
  return jsonResponse({ ok: true });
}
