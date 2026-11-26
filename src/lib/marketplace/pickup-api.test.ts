import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { clearCachedCsrfToken } from "./interest-api";
import {
  isValidStorePin,
  generateReportIdempotencyKey,
  parsePickupVerificationResponse,
  verifyPickupTicket,
  submitPickupReport,
  rotateStorePin,
  revokeStorePin,
} from "./pickup-api";
import { handleApiRequest } from "@/server/api-v2/handler";
import { PRODUCTION_PROJECT_REF } from "@/server/api-v2/config";
import { ticketUrl } from "@/server/api-v2/ticket-qr";
import { setSession, CSRF_COOKIE } from "@/server/api-v2/session";
import type { Transport } from "@/server/api-v2/transport";

describe("pickup-api (PR05.3 Canonical Contract)", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
    clearCachedCsrfToken();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  describe("isValidStorePin", () => {
    it("accepts exactly 6 numeric digits", () => {
      expect(isValidStorePin("012345")).toBe(true);
      expect(isValidStorePin("000000")).toBe(true);
      expect(isValidStorePin("999999")).toBe(true);
      expect(isValidStorePin("  481920  ")).toBe(true);
    });

    it("rejects non-6-digit or non-numeric strings", () => {
      expect(isValidStorePin("12345")).toBe(false);
      expect(isValidStorePin("1234567")).toBe(false);
      expect(isValidStorePin("abcdef")).toBe(false);
      expect(isValidStorePin("12345a")).toBe(false);
      expect(isValidStorePin("")).toBe(false);
    });
  });

  describe("generateReportIdempotencyKey", () => {
    it("generates a valid UUID v4", () => {
      const key = generateReportIdempotencyKey();
      expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    });
  });

  describe("verifyPickupTicket", () => {
    it("validates PIN and token format before making network request", async () => {
      const fetchSpy = vi.fn();
      globalThis.fetch = fetchSpy;

      const res1 = await verifyPickupTicket({ qrToken: "v1.token.mac", pin: "123" });
      expect(res1.ok).toBe(false);
      if (!res1.ok) {
        expect(res1.code).toBe("BAD_REQUEST");
      }
      expect(fetchSpy).not.toHaveBeenCalled();

      const res2 = await verifyPickupTicket({ qrToken: "", pin: "123456" });
      expect(res2.ok).toBe(false);
      if (!res2.ok) {
        expect(res2.code).toBe("BAD_REQUEST");
      }
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("verifies eligible ticket successfully (200 OK)", async () => {
      const mockSession = { csrfToken: "csrf-session-token-123" };
      const mockVerifyResponse = {
        status: "eligible",
        quantity: 2,
        pickupStartsAt: "2026-11-25T18:00:00Z",
        pickupEndsAt: "2026-11-25T20:00:00Z",
        reportingDeadline: "2026-11-25T22:00:00Z",
        verifiedAt: "2026-11-25T18:02:00Z",
        reportedAt: null,
        reconciliationStatus: null,
        reportProof: "v1.proof-iv.proof-encrypted-data",
        reportProofExpiresAt: "2026-11-25T18:05:00Z",
      };

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/api/v2/auth/session")) {
          return new Response(JSON.stringify(mockSession), { status: 200 });
        }
        if (url.includes("/api/v2/pickup/verify")) {
          expect(init?.headers).toMatchObject({
            "Content-Type": "application/json",
            "X-CSRF-Token": "csrf-session-token-123",
          });
          const body = JSON.parse(String(init?.body));
          expect(body).toEqual({ qrToken: "v1.nonce.sig", pin: "012345" });
          return new Response(JSON.stringify(mockVerifyResponse), { status: 200 });
        }
        return new Response("Not found", { status: 404 });
      });

      const result = await verifyPickupTicket({ qrToken: "v1.nonce.sig", pin: "012345" });
      expect(result.ok).toBe(true);
      if (result.ok && result.data.status === "eligible") {
        expect(result.data.quantity).toBe(2);
        expect(result.data.reportProof).toBe("v1.proof-iv.proof-encrypted-data");
      } else {
        expect.unreachable("Expected ok eligible verification");
      }
    });

    it("handles already_reported minimal response (200 OK)", async () => {
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v2/auth/session")) {
          return new Response(JSON.stringify({ csrfToken: "csrf-token" }), { status: 200 });
        }
        if (url.includes("/api/v2/pickup/verify")) {
          return new Response(
            JSON.stringify({
              status: "already_reported",
              reportedAt: "2026-11-25T18:15:00Z",
              reconciliationStatus: "pending",
              reportProof: null,
              reportProofExpiresAt: null,
            }),
            { status: 200 },
          );
        }
        return new Response("Not found", { status: 404 });
      });

      const result = await verifyPickupTicket({ qrToken: "v1.nonce.sig", pin: "012345" });
      expect(result.ok).toBe(true);
      if (result.ok && result.data.status === "already_reported") {
        expect(result.data.reportedAt).toBe("2026-11-25T18:15:00Z");
      } else {
        expect.unreachable("Expected ok already_reported verification");
      }
    });

    it("handles 403 PICKUP_VERIFICATION_FAILED error", async () => {
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v2/auth/session")) {
          return new Response(JSON.stringify({ csrfToken: "csrf-token" }), { status: 200 });
        }
        if (url.includes("/api/v2/pickup/verify")) {
          return new Response(JSON.stringify({ error: { code: "PICKUP_VERIFICATION_FAILED" } }), {
            status: 403,
          });
        }
        return new Response("Not found", { status: 404 });
      });

      const result = await verifyPickupTicket({ qrToken: "v1.nonce.sig", pin: "999999" });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.status).toBe(403);
        expect(result.code).toBe("PICKUP_VERIFICATION_FAILED");
        expect(result.message).toContain("Mã QR hoặc mã PIN không hợp lệ");
      }
    });

    it("handles 429 RATE_LIMITED with Retry-After header", async () => {
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v2/auth/session")) {
          return new Response(JSON.stringify({ csrfToken: "csrf-token" }), { status: 200 });
        }
        if (url.includes("/api/v2/pickup/verify")) {
          return new Response(JSON.stringify({ error: { code: "RATE_LIMITED" } }), {
            status: 429,
            headers: { "Retry-After": "180" },
          });
        }
        return new Response("Not found", { status: 404 });
      });

      const result = await verifyPickupTicket({ qrToken: "v1.nonce.sig", pin: "012345" });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.status).toBe(429);
        expect(result.retryAfter).toBe(180);
        expect(result.message).toContain("180 giây");
      }
    });
  });

  describe("submitPickupReport", () => {
    it("rejects missing reportProof before network call", async () => {
      const fetchSpy = vi.fn();
      globalThis.fetch = fetchSpy;

      const result = await submitPickupReport({ reportProof: "" });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe("BAD_REQUEST");
      }
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("submits report with Idempotency-Key and receives 201 Created", async () => {
      const customKey = "11111111-2222-4333-8444-555555555555";
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/api/v2/auth/session")) {
          return new Response(JSON.stringify({ csrfToken: "csrf-val" }), { status: 200 });
        }
        if (url.includes("/api/v2/pickup/reports")) {
          expect(init?.headers).toMatchObject({
            "Content-Type": "application/json",
            "X-CSRF-Token": "csrf-val",
            "Idempotency-Key": customKey,
          });
          const body = JSON.parse(String(init?.body));
          expect(body).toEqual({ reportProof: "valid-proof-string" });
          return new Response(
            JSON.stringify({
              status: "reported",
              reportedAt: "2026-11-25T18:02:00Z",
              reconciliationStatus: "pending",
            }),
            { status: 201 },
          );
        }
        return new Response("Not found", { status: 404 });
      });

      const result = await submitPickupReport({
        reportProof: "valid-proof-string",
        idempotencyKey: customKey,
      });

      expect(result.ok).toBe(true);
      expect(result.status).toBe(201);
      if (result.ok) {
        expect(result.data.status).toBe("reported");
        expect(result.data.reconciliationStatus).toBe("pending");
      }
    });

    it("handles idempotent replay (200 OK)", async () => {
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v2/auth/session")) {
          return new Response(JSON.stringify({ csrfToken: "csrf-val" }), { status: 200 });
        }
        if (url.includes("/api/v2/pickup/reports")) {
          return new Response(
            JSON.stringify({
              status: "already_reported",
              reportedAt: "2026-11-25T18:02:00Z",
              reconciliationStatus: "pending",
            }),
            { status: 200 },
          );
        }
        return new Response("Not found", { status: 404 });
      });

      const result = await submitPickupReport({ reportProof: "valid-proof" });
      expect(result.ok).toBe(true);
      expect(result.status).toBe(200);
      if (result.ok) {
        expect(result.data.status).toBe("already_reported");
      }
    });
  });

  describe("rotateStorePin and revokeStorePin", () => {
    it("rotateStorePin enforces future date and max 30-day validity", async () => {
      const fetchSpy = vi.fn();
      globalThis.fetch = fetchSpy;

      // Past date
      const pastRes = await rotateStorePin("store-1", new Date(Date.now() - 1000).toISOString());
      expect(pastRes.ok).toBe(false);
      if (!pastRes.ok) {
        expect(pastRes.code).toBe("BAD_REQUEST");
      }

      // > 30 days
      const futureRes = await rotateStorePin(
        "store-1",
        new Date(Date.now() + 45 * 24 * 60 * 60 * 1000).toISOString(),
      );
      expect(futureRes.ok).toBe(false);
      if (!futureRes.ok) {
        expect(futureRes.code).toBe("BAD_REQUEST");
        expect(futureRes.message).toContain("tối đa là 30 ngày");
      }

      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("rotateStorePin succeeds with valid store and 30-day window", async () => {
      const validFuture = new Date(Date.now() + 25 * 24 * 60 * 60 * 1000).toISOString();
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/api/v2/auth/session")) {
          return new Response(JSON.stringify({ csrfToken: "csrf-pin" }), { status: 200 });
        }
        if (url.includes("/pickup-pin/rotate")) {
          expect(init?.headers).toMatchObject({
            "Content-Type": "application/json",
            "X-CSRF-Token": "csrf-pin",
          });
          return new Response(
            JSON.stringify({
              pin: "481920",
              version: "12345678-1234-4000-8000-123456789abc",
              expiresAt: validFuture,
            }),
            { status: 200 },
          );
        }
        return new Response("Not found", { status: 404 });
      });

      const res = await rotateStorePin("3a732110-0412-4481-a000-000000000001", validFuture);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.pin).toBe("481920");
        expect(res.data.version).toBe("12345678-1234-4000-8000-123456789abc");
      }
    });

    it("revokeStorePin calls revoke endpoint and handles success", async () => {
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/api/v2/auth/session")) {
          return new Response(JSON.stringify({ csrfToken: "csrf-revoke" }), { status: 200 });
        }
        if (url.includes("/pickup-pin/revoke")) {
          expect(init?.headers).toMatchObject({
            "X-CSRF-Token": "csrf-revoke",
          });
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response("Not found", { status: 404 });
      });

      const res = await revokeStorePin("3a732110-0412-4481-a000-000000000001");
      expect(res.ok).toBe(true);
    });
  });

  describe("V10.2 D3 Early Verification & Minimal Late Payloads", () => {
    it("accepts verified_early and supplemental verification contracts", () => {
      const early = parsePickupVerificationResponse({
        status: "verified_early",
        quantity: 2,
        pickupStartsAt: "2026-11-26T18:00:00+07:00",
        pickupEndsAt: "2026-11-26T20:00:00+07:00",
        reportingDeadline: "2026-11-26T22:00:00+07:00",
        verifiedAt: "2026-11-26T17:45:00+07:00",
        reportedAt: null,
        reconciliationStatus: null,
        reportProof: null,
        reportProofExpiresAt: null,
      });
      expect(early?.status).toBe("verified_early");

      const supplemental = parsePickupVerificationResponse({
        status: "supplemental",
        quantity: 1,
        pickupStartsAt: "2026-11-26T18:00:00+07:00",
        pickupEndsAt: "2026-11-26T20:00:00+07:00",
        verifiedAt: "2026-11-26T20:15:00+07:00",
        reportingDeadline: "2026-11-26T22:00:00+07:00",
        reportedAt: null,
        reconciliationStatus: null,
        reportProof: "v1.supp.proof",
        reportProofExpiresAt: "2026-11-26T20:20:00+07:00",
      });
      expect(supplemental?.status).toBe("supplemental");
    });

    it("enforces minimal payload shapes for already_reported and reporting_expired", () => {
      expect(
        parsePickupVerificationResponse({
          status: "already_reported",
          reportedAt: "2026-11-26T18:10:00Z",
          reconciliationStatus: "pending",
          reportProof: null,
          reportProofExpiresAt: null,
        })?.status,
      ).toBe("already_reported");

      expect(
        parsePickupVerificationResponse({
          status: "already_reported",
          reportedAt: "2026-11-26T18:10:00Z",
          reconciliationStatus: "pending",
          reportProof: null,
          reportProofExpiresAt: null,
          quantity: 2,
        }),
      ).toBeNull();

      expect(
        parsePickupVerificationResponse({
          status: "reporting_expired",
          verifiedAt: "2026-11-26T22:05:00Z",
          reportingDeadline: "2026-11-26T22:00:00Z",
          reportProof: null,
          reportProofExpiresAt: null,
        })?.status,
      ).toBe("reporting_expired");

      expect(
        parsePickupVerificationResponse({
          status: "reporting_expired",
          verifiedAt: "2026-11-26T22:05:00Z",
          reportingDeadline: "2026-11-26T22:00:00Z",
          reportProof: null,
          reportProofExpiresAt: null,
          reportedAt: "2026-11-26T18:10:00Z",
        }),
      ).toBeNull();
    });

    it("parses actual BFF D3 handleApiRequest responses across all 5 statuses and rejects forbidden keys fail-closed", async () => {
      const origin = "https://app.example.test";
      const projectRef = "abcdefghijklmnopqrst";
      const project = "https://" + projectRef + ".supabase.co";
      const admin = "10000000-0000-4000-8000-000000000001";
      const store = "10000000-0000-4000-8000-000000000002";
      const nonce = "10000000-0000-4000-8000-000000000003";
      const reservation = "10000000-0000-4000-8000-000000000004";
      const version = "10000000-0000-4000-8000-000000000005";
      const nowEpoch = 1_800_000_000;
      const expiryIso = new Date((nowEpoch + 300) * 1000).toISOString();
      const verifiedIso = new Date(nowEpoch * 1000).toISOString();
      const config = {
        environment: "development" as const,
        appOrigin: origin,
        supabaseUrl: project,
        publicKey: "sb_publishable_contract_fixture",
        sessionKey: Buffer.alloc(32, 5).toString("base64url"),
      };
      const env = {
        BFF_APP_ENV: config.environment,
        BFF_APP_ORIGIN: origin,
        BFF_SUPABASE_URL: project,
        BFF_SUPABASE_PROJECT_REF: projectRef,
        BFF_SUPABASE_PUBLISHABLE_KEY: config.publicKey,
        BFF_SESSION_KEY: config.sessionKey,
        BFF_TARGET_POLICY: JSON.stringify({
          productionProjectRefs: [PRODUCTION_PROJECT_REF],
          approvedTargets: [{ environment: "development", origin: project, projectRef }],
        }),
        BFF_PICKUP_ENABLED: "true",
        BFF_PICKUP_CRYPTO_KEY: Buffer.alloc(32, 6).toString("base64url"),
        BFF_PICKUP_SUPABASE_SECRET_KEY: "sb_secret_contract_fixture",
      };

      let stored: { salt: string; verifier: string } | undefined;
      let activePhase: "verified_early" | "eligible" | "supplemental" | "already_reported" | "reporting_expired" = "verified_early";

      const transport: Transport = async (url, request) => {
        if (url.endsWith("/auth/v1/user")) return Response.json({ id: admin, is_anonymous: false });
        if (url.endsWith("/get_my_access_v1")) {
          return Response.json({
            version: 1,
            subject: admin,
            stores: [],
            system: [{ capability: "admin.operations", status: "active" }],
          });
        }
        const rpc = url.split("/").at(-1)!;
        const input = JSON.parse(String(request.body));
        if (rpc === "rotate_store_pickup_pin_v1") {
          stored = { salt: input.p_salt, verifier: input.p_verifier };
          return Response.json({ version, expiresAt: input.p_expires_at });
        }
        if (rpc === "pickup_verification_v2") {
          const startEpoch =
            activePhase === "verified_early"
              ? nowEpoch + 600
              : activePhase === "supplemental" || activePhase === "reporting_expired"
                ? nowEpoch - 3600
                : nowEpoch - 120;
          const endEpoch =
            activePhase === "supplemental"
              ? nowEpoch - 60
              : activePhase === "reporting_expired"
                ? nowEpoch - 1800
                : nowEpoch + 1200;
          return Response.json({
            status: activePhase,
            ...stored!,
            reservationId: reservation,
            storeId: store,
            pinVersion: version,
            pinExpiresAt: expiryIso,
            proofExpiresAt:
              activePhase === "eligible" || activePhase === "supplemental" ? expiryIso : null,
            quantity: 2,
            pickupStartsAt: new Date(startEpoch * 1000).toISOString(),
            pickupEndsAt: new Date(endEpoch * 1000).toISOString(),
            reportingDeadline: new Date((endEpoch + 1800) * 1000).toISOString(),
            verifiedAt: verifiedIso,
            reportedAt: activePhase === "already_reported" ? expiryIso : null,
          });
        }
        throw new Error(`Unexpected RPC ${rpc}`);
      };

      const adminRes = new Response();
      await setSession(
        adminRes,
        config,
        { accessToken: "admin-tok", expiresAt: nowEpoch + 3600, user: { id: admin } },
        nowEpoch,
      );
      const adminSessionCookie = adminRes.headers.getSetCookie()[0]!.split(";")[0]!;
      const csrfVal = "b".repeat(43);

      const rotateRes = await handleApiRequest(
        new Request(`${origin}/api/v2/admin/stores/${store}/pickup-pin/rotate`, {
          method: "POST",
          headers: {
            Origin: origin,
            "Sec-Fetch-Site": "same-origin",
            "Content-Type": "application/json",
            "X-CSRF-Token": csrfVal,
            Cookie: `${CSRF_COOKIE}=${csrfVal}; ${adminSessionCookie}`,
          },
          body: JSON.stringify({ expiresAt: expiryIso }),
        }),
        { environment: env, now: () => nowEpoch, transport },
      );
      expect(rotateRes.status).toBe(200);
      const issuedPin = ((await rotateRes.json()) as { pin: string }).pin;
      const qrToken = new URL(await ticketUrl(config, nonce)).hash.slice(1);

      const observedRawByStatus: Record<string, Record<string, unknown>> = {};
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const rawUrl = String(input);
        const targetUrl = rawUrl.startsWith("/") ? `${origin}${rawUrl}` : rawUrl;
        const headers = new Headers(init?.headers);
        headers.set("Origin", origin);
        headers.set("Sec-Fetch-Site", "same-origin");
        if (targetUrl.endsWith("/api/v2/pickup/verify")) {
          headers.set("Cookie", `${CSRF_COOKIE}=${csrfVal}`);
          headers.set("X-CSRF-Token", csrfVal);
        }
        const res = await handleApiRequest(
          new Request(targetUrl, {
            method: init?.method ?? "GET",
            headers,
            ...(init?.body ? { body: init.body } : {}),
          }),
          { environment: env, now: () => nowEpoch, transport },
        );
        const clone = res.clone();
        if (targetUrl.endsWith("/api/v2/pickup/verify") && res.ok) {
          observedRawByStatus[activePhase] = (await clone.json()) as Record<string, unknown>;
        }
        return res;
      });

      for (const phase of [
        "verified_early",
        "eligible",
        "supplemental",
        "already_reported",
        "reporting_expired",
      ] as const) {
        clearCachedCsrfToken();
        activePhase = phase;
        const verified = await verifyPickupTicket({ qrToken, pin: issuedPin });
        expect(verified.ok).toBe(true);
        if (!verified.ok) throw new Error(`Expected ok for ${phase}`);
        expect(verified.data.status).toBe(phase);
      }

      // Verify minimal late disclosures produced by actual BFF code
      expect(Object.keys(observedRawByStatus["already_reported"]!).sort()).toEqual([
        "reconciliationStatus",
        "reportProof",
        "reportProofExpiresAt",
        "reportedAt",
        "status",
      ]);
      expect(observedRawByStatus["already_reported"]!["reportedAt"]).toBe(expiryIso);

      expect(Object.keys(observedRawByStatus["reporting_expired"]!).sort()).toEqual([
        "reportProof",
        "reportProofExpiresAt",
        "reportingDeadline",
        "status",
        "verifiedAt",
      ]);
      for (const forbidden of [
        "quantity",
        "pickupStartsAt",
        "pickupEndsAt",
        "reportedAt",
        "reconciliationStatus",
        "reservationId",
        "storeId",
      ]) {
        expect(observedRawByStatus["reporting_expired"]).not.toHaveProperty(forbidden);
        expect(
          parsePickupVerificationResponse({
            ...observedRawByStatus["reporting_expired"],
            [forbidden]: forbidden === "quantity" ? 2 : "extra",
          }),
        ).toBeNull();
      }
      expect(
        parsePickupVerificationResponse({
          ...observedRawByStatus["eligible"],
          reservationId: reservation,
        }),
      ).toBeNull();
    });
  });
});
