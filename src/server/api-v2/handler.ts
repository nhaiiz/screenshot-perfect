import { z } from "zod";
import { adminAnalytics } from "./admin-analytics";
import { adminBagImage, publicBagImage } from "./bag-image";
import { adminLite, matchAdminLite } from "./admin-lite";
import { createAuthAdapter } from "./auth";
import { authorize, readEffectiveAccess } from "./authorization";
import { createAuthorizationRepository } from "./authorization-repository";
import { getCatalog } from "./catalog";
import { validateConfig, type ServerEnvironment } from "./config";
import { customerProfile, ownCustomerProfile } from "./customer-profile";
import { ApiError, errorResponse, jsonResponse } from "./errors";
import { interestSignup, submitInterest } from "./interests";
import {
  pickupPinRotation,
  pickupReport,
  pickupVerification,
  revokePickupPin,
  rotatePickupPin,
  submitPickupReport,
  verifyPickup,
} from "./pickup";
import { ownEligibleBags, ownLoyalty, rewardRedemption } from "./loyalty";
import { reservationId, reservationRequest, runReservation } from "./reservations";
import {
  clearSession,
  cookies,
  csrfCookie,
  csrfValue,
  CUSTOMER_SESSION_COOKIE,
  CSRF_COOKIE,
  randomCsrf,
  readCustomerSession,
  readSession,
  SESSION_COOKIE,
  setCustomerSession,
  setSession,
  verifyMutation,
} from "./session";
import { PayloadLimitError, readJson, type Transport } from "./transport";

const endpoints = new Map([
  ["/api/v2/auth/login", "POST"],
  ["/api/v2/auth/otp/start", "POST"],
  ["/api/v2/auth/otp/verify", "POST"],
  ["/api/v2/auth/refresh", "POST"],
  ["/api/v2/auth/logout", "POST"],
  ["/api/v2/auth/session", "GET"],
  ["/api/v2/auth/access", "GET"],
  ["/api/v2/catalog/stores", "GET"],
  ["/api/v2/catalog/bags", "GET"],
  ["/api/v2/interests", "POST"],
  ["/api/v2/me/profile", "GET, PUT"],
  ["/api/v2/me/loyalty", "GET"],
  ["/api/v2/me/loyalty/eligible-bags", "GET"],
  ["/api/v2/me/loyalty/redeem", "POST"],
  ["/api/v2/reservations", "POST"],
  ["/api/v2/me/reservations", "GET"],
  ["/api/v2/pickup/verify", "POST"],
  ["/api/v2/pickup/reports", "POST"],
]);
const credentials = z
  .object({ email: z.string().email().max(254), password: z.string().min(1).max(128) })
  .strict();
const otpEmail = z.object({ email: z.string().trim().toLowerCase().email().max(254) }).strict();
const otpVerification = otpEmail.extend({ code: z.string().regex(/^[0-9]{6}$/) });
const JSON_BODY_LIMIT_BYTES = 4096;
const REQUEST_BODY_DEADLINE_MS = 8_000;

async function requestJson<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const rejectBody = (error: ApiError): never => {
    void request.body?.cancel().catch(() => undefined);
    throw error;
  };
  if (request.signal.aborted) rejectBody(new ApiError(400, "REQUEST_ABORTED"));
  if (
    request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json"
  )
    rejectBody(new ApiError(400, "BAD_REQUEST"));
  if (Number(request.headers.get("content-length") ?? "0") > JSON_BODY_LIMIT_BYTES)
    rejectBody(new ApiError(413, "PAYLOAD_TOO_LARGE"));

  const deadline = new AbortController();
  const signal = AbortSignal.any([request.signal, deadline.signal]);
  const timeout = setTimeout(() => deadline.abort(), REQUEST_BODY_DEADLINE_MS);
  try {
    const data = await readJson(request, JSON_BODY_LIMIT_BYTES, signal);
    signal.throwIfAborted();
    return schema.parse(data);
  } catch (error) {
    if (deadline.signal.aborted) throw new ApiError(408, "REQUEST_TIMEOUT");
    if (request.signal.aborted) throw new ApiError(400, "REQUEST_ABORTED");
    if (error instanceof PayloadLimitError) throw new ApiError(413, "PAYLOAD_TOO_LARGE");
    throw new ApiError(400, "BAD_REQUEST");
  } finally {
    clearTimeout(timeout);
  }
}

async function requireEmptyBody(request: Request): Promise<void> {
  if (!request.body) return;

  // Workers can represent a zero-byte POST as a readable stream.
  const deadline = new AbortController();
  const signal = AbortSignal.any([request.signal, deadline.signal]);
  const reader = request.body.getReader();
  const cancel = () => void reader.cancel().catch(() => undefined);
  const timeout = setTimeout(() => deadline.abort(), REQUEST_BODY_DEADLINE_MS);
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) return;
      if (value.byteLength > 0) throw new ApiError(400, "BAD_REQUEST");
    }
  } catch {
    cancel();
    if (deadline.signal.aborted) throw new ApiError(408, "REQUEST_TIMEOUT");
    if (request.signal.aborted) throw new ApiError(400, "REQUEST_ABORTED");
    throw new ApiError(400, "BAD_REQUEST");
  } finally {
    signal.removeEventListener("abort", cancel);
    clearTimeout(timeout);
    reader.releaseLock();
  }
}

export interface HandlerDependencies {
  readonly environment: ServerEnvironment;
  readonly transport: Transport;
  readonly now?: () => number;
}

/** No ambient env/network reads: tests supply dependencies, runtime supplies them per request. */
export async function handleApiRequest(
  request: Request,
  deps: HandlerDependencies,
): Promise<Response> {
  try {
    const url = new URL(request.url);
    const analyticsRoute = url.pathname === "/api/v2/admin/analytics/overview";
    const imageCapabilities = url.pathname === "/api/v2/admin/bags/image-capabilities";
    const adminImage = /^\/api\/v2\/admin\/bags\/([^/]+)\/image(?:\/(preview))?$/.exec(
      url.pathname,
    );
    const adminImagePreview = adminImage?.[2] === "preview";
    const catalogImage = /^\/api\/v2\/catalog\/bags\/([^/]+)\/image$/.exec(url.pathname);
    const bagImagesEnabled = deps.environment["BFF_BAG_IMAGES_ENABLED"] === "true";
    const adminLiteEnabled = deps.environment["BFF_ADMIN_LITE_ENABLED"] === "true";
    const adminRoute = matchAdminLite(url.pathname, request.method);
    const reservationDetail = /^\/api\/v2\/me\/reservations\/([^/]+)(\/cancel)?$/.exec(
      url.pathname,
    );
    const pickupPin = /^\/api\/v2\/admin\/stores\/([^/]+)\/pickup-pin\/(rotate|revoke)$/.exec(
      url.pathname,
    );
    const pickupPath =
      url.pathname === "/api/v2/pickup/verify" || url.pathname === "/api/v2/pickup/reports";
    const method =
      endpoints.get(url.pathname) ??
      (analyticsRoute || catalogImage || imageCapabilities || adminImagePreview
        ? "GET"
        : adminImage
          ? "GET, PUT"
          : undefined) ??
      adminRoute?.method ??
      (pickupPin || reservationDetail?.[2] ? "POST" : reservationDetail ? "GET" : undefined);
    if (!method) throw new ApiError(404, "NOT_FOUND");
    if (!method.split(", ").includes(request.method)) {
      const response = errorResponse(new ApiError(405, "METHOD_NOT_ALLOWED"));
      response.headers.set("Allow", method);
      return response;
    }
    const config = validateConfig(deps.environment);
    if (url.origin !== config.appOrigin) throw new ApiError(403, "FORBIDDEN");
    const customerEnabled = deps.environment["BFF_CUSTOMER_AUTH_ENABLED"] === "true";
    const reservationsEnabled =
      customerEnabled && deps.environment["BFF_RESERVATIONS_ENABLED"] === "true";
    if (catalogImage?.[1]) {
      if (!bagImagesEnabled) throw new ApiError(404, "NOT_FOUND");
      return await publicBagImage(
        catalogImage[1],
        request,
        config,
        deps.environment,
        deps.transport,
      );
    }
    if (url.pathname.startsWith("/api/v2/catalog/")) {
      const kind = url.pathname.endsWith("/stores") ? "stores" : "bags";
      // Public catalog discovery always uses schedule-aware projections; reservationsEnabled only gates booking endpoints.
      return jsonResponse(
        await getCatalog(
          kind,
          url.searchParams,
          config,
          deps.transport,
          request.signal,
          true,
          bagImagesEnabled,
        ),
      );
    }
    if (url.search && url.pathname !== "/api/v2/me/loyalty/eligible-bags" && !analyticsRoute && !adminImagePreview && adminRoute?.method !== "GET") {
      throw new ApiError(400, "BAD_REQUEST");
    }
    const jar = cookies(request);
    const now = deps.now ?? (() => Math.floor(Date.now() / 1000));
    if (request.method !== "GET") verifyMutation(request, config, jar);
    else {
      const origin = request.headers.get("origin");
      const site = request.headers.get("sec-fetch-site");
      if (
        (origin !== null && origin !== config.appOrigin) ||
        (site !== null && !["same-origin", "none"].includes(site))
      ) {
        throw new ApiError(403, "FORBIDDEN");
      }
    }
    if (url.pathname === "/api/v2/interests") {
      const body = await requestJson(request, interestSignup);
      return await submitInterest(body, config, deps.environment, deps.transport, request.signal);
    }
    const pickup = { ...deps, signal: request.signal, config, now };
    if ((pickupPath || pickupPin) && deps.environment["BFF_PICKUP_ENABLED"] !== "true") {
      throw new ApiError(404, "NOT_FOUND");
    }
    if (pickupPath) {
      if (url.pathname.endsWith("/verify")) {
        return await verifyPickup(pickup, await requestJson(request, pickupVerification));
      }
      const key = reservationId.safeParse(request.headers.get("idempotency-key"));
      if (!key.success) throw new ApiError(400, "BAD_REQUEST");
      const { reportProof, fulfilledQuantity } = await requestJson(request, pickupReport);
      if (fulfilledQuantity !== undefined && deps.environment["BFF_LOYALTY_ENABLED"] !== "true") {
        throw new ApiError(404, "NOT_FOUND");
      }
      return await submitPickupReport(pickup, reportProof, key.data, fulfilledQuantity);
    }
    const auth = createAuthAdapter(config, deps.transport, now, request.signal);
    // validateConfig only permits approved development and staging targets.
    const customerCookie = jar.get(CUSTOMER_SESSION_COOKIE);
    const customerSession = () => readCustomerSession(config, customerCookie, now());
    const requireCustomer = async (
      identity: Awaited<ReturnType<typeof auth.user>>,
      token: string,
    ) => {
      const repository = createAuthorizationRepository(config, deps.transport, identity, token);
      const access = await readEffectiveAccess(identity, request.signal, repository);
      if (access === "unavailable") throw new ApiError(503, "AUTHORIZATION_UNAVAILABLE");
      // A verified identity with no effective operational grants is eligible for a customer session.
      if (access !== "forbidden") throw new ApiError(403, "FORBIDDEN");
    };
    const verifiedCustomer = async () => {
      const session = await customerSession();
      if (!session || session.expiresAt <= now()) return null;
      const identity = await auth.user(session.accessToken, {});
      if (identity.id !== session.userId) throw new ApiError(401, "UNAUTHENTICATED");
      await requireCustomer(identity, session.accessToken);
      if (session.expiresAt <= now()) throw new ApiError(401, "UNAUTHENTICATED");
      return { session, identity };
    };
    const customerEndpoint =
      url.pathname.startsWith("/api/v2/auth/otp/") ||
      url.pathname === "/api/v2/auth/refresh" ||
      url.pathname === "/api/v2/me/profile";
    if (customerEndpoint && !customerEnabled) throw new ApiError(404, "NOT_FOUND");
    if (
      url.pathname === "/api/v2/reservations" ||
      url.pathname === "/api/v2/me/reservations" ||
      reservationDetail
    ) {
      if (!reservationsEnabled) throw new ApiError(404, "NOT_FOUND");
      const verified = await verifiedCustomer();
      if (!verified) throw new ApiError(401, "UNAUTHENTICATED");
      const customer = { id: verified.identity.id, token: verified.session.accessToken };
      const execute = async (operation: Parameters<typeof runReservation>[3]) => {
        const result = await runReservation(
          config,
          deps.transport,
          customer,
          operation,
          request.signal,
        );
        return jsonResponse(result.body, result.status);
      };
      if (url.pathname === "/api/v2/reservations") {
        const key = reservationId.safeParse(request.headers.get("idempotency-key"));
        if (!key.success) throw new ApiError(400, "BAD_REQUEST");
        const body = await requestJson(request, reservationRequest);
        return await execute({ action: "create", ...body, key: key.data });
      }
      if (!reservationDetail) return await execute({ action: "list" });
      const id = reservationId.safeParse(reservationDetail[1]);
      if (!id.success) throw new ApiError(404, "RESERVATION_NOT_FOUND");
      if (!reservationDetail[2]) return await execute({ action: "list", id: id.data });
      await requireEmptyBody(request);
      return await execute({ action: "cancel", id: id.data });
    }
    if (url.pathname === "/api/v2/auth/otp/start") {
      const { email } = await requestJson(request, otpEmail);
      await auth.startOtp(email);
      return jsonResponse({ ok: true }, 202);
    }
    if (url.pathname === "/api/v2/auth/otp/verify" || url.pathname === "/api/v2/auth/refresh") {
      const refreshing = url.pathname.endsWith("/refresh");
      const prior = refreshing ? await customerSession() : null;
      if (refreshing) await requireEmptyBody(request);
      if (refreshing && !prior) throw new ApiError(401, "UNAUTHENTICATED");
      const login = prior
        ? await auth.refreshCustomer(prior.refreshToken)
        : await requestJson(request, otpVerification).then(({ email, code }) =>
            auth.verifyOtp(email, code),
          );
      if (prior && prior.userId !== login.user.id) throw new ApiError(401, "UNAUTHENTICATED");
      await requireCustomer(login.user, login.accessToken);
      // Keep the current CSRF value on refresh so another in-flight tab does not lose it.
      const csrfToken = prior ? jar.get(CSRF_COOKIE)! : randomCsrf();
      const response = jsonResponse({
        authenticated: true,
        user: login.user,
        capabilities: [],
        expiresAt: new Date(login.expiresAt * 1000).toISOString(),
        csrfToken,
      });
      await setCustomerSession(response, config, login, now(), prior?.refreshUntil);
      if (jar.has(SESSION_COOKIE)) clearSession(response);
      csrfCookie(response, csrfToken);
      return response;
    }
    if (url.pathname === "/api/v2/me/loyalty" || url.pathname.startsWith("/api/v2/me/loyalty/")) {
      if (!customerEnabled || deps.environment["BFF_LOYALTY_ENABLED"] !== "true") {
        throw new ApiError(404, "NOT_FOUND");
      }
      const verified = await verifiedCustomer();
      if (!verified) throw new ApiError(401, "UNAUTHENTICATED");
      const customer = { id: verified.identity.id, token: verified.session.accessToken };
      if (url.pathname.endsWith("/eligible-bags")) {
        const cursor = url.searchParams.getAll("cursor");
        if ([...url.searchParams.keys()].some((key) => key !== "cursor") || cursor.length > 1 ||
            (cursor.length && !reservationId.safeParse(cursor[0]).success)) {
          throw new ApiError(400, "BAD_REQUEST");
        }
        if (!reservationsEnabled) throw new ApiError(404, "NOT_FOUND");
        return jsonResponse(await ownEligibleBags(config, deps.transport, customer.token, cursor[0] ?? null, request.signal));
      }
      if (url.pathname.endsWith("/redeem")) {
        if (!reservationsEnabled) throw new ApiError(404, "NOT_FOUND");
        const key = reservationId.safeParse(request.headers.get("idempotency-key"));
        if (!key.success) throw new ApiError(400, "BAD_REQUEST");
        const body = await requestJson(request, rewardRedemption);
        const result = await runReservation(config, deps.transport, customer,
          { action: "redeem", ...body, key: key.data, quantity: 1 }, request.signal);
        return jsonResponse(result.body, result.status);
      }
      return jsonResponse(await ownLoyalty(
        config,
        deps.transport,
        { id: verified.identity.id, token: verified.session.accessToken },
        request.signal,
      ));
    }
    if (url.pathname === "/api/v2/me/profile") {
      const verified = await verifiedCustomer();
      if (!verified) throw new ApiError(401, "UNAUTHENTICATED");
      const body =
        request.method === "PUT" ? await requestJson(request, customerProfile) : undefined;
      const profile = await ownCustomerProfile(
        config,
        deps.transport,
        verified.identity,
        verified.session.accessToken,
        request.signal,
        body,
      );
      return jsonResponse({ profile });
    }
    if (url.pathname.endsWith("/login")) {
      const body = await requestJson(request, credentials);
      if (request.signal.aborted) throw new ApiError(400, "REQUEST_ABORTED");
      const session = await auth.login(body.email, body.password);
      const csrfToken = randomCsrf();
      const response = jsonResponse({
        authenticated: true,
        user: session.user,
        capabilities: [],
        expiresAt: new Date(session.expiresAt * 1000).toISOString(),
        csrfToken,
      });
      await setSession(response, config, session, now());
      if (customerCookie) clearSession(response, CUSTOMER_SESSION_COOKIE);
      csrfCookie(response, csrfToken);
      return response;
    }
    if (url.pathname.endsWith("/logout")) {
      await requireEmptyBody(request);
      let failure: unknown;
      try {
        const session = await readSession(config, jar.get(SESSION_COOKIE), now());
        if (session) await auth.logout(session.accessToken);
        if (!session && customerCookie) {
          const customer = await customerSession();
          if (customer && customer.expiresAt > now()) await auth.logout(customer.accessToken);
          else if (customer) {
            const refreshed = await auth.refreshCustomer(customer.refreshToken);
            if (refreshed.user.id !== customer.userId) throw new ApiError(401, "UNAUTHENTICATED");
            await auth.logout(refreshed.accessToken);
          }
        }
      } catch (error) {
        // Invalid/expired cookies can always be removed after CSRF verification.
        if (!(error instanceof ApiError && error.code === "UNAUTHENTICATED")) failure = error;
      }
      const csrfToken = randomCsrf();
      const response = failure ? errorResponse(failure) : jsonResponse({ ok: true, csrfToken });
      clearSession(response);
      if (customerCookie) clearSession(response, CUSTOMER_SESSION_COOKIE);
      csrfCookie(response, csrfToken);
      return response;
    }
    const verifiedSession = async () => {
      const session = await readSession(config, jar.get(SESSION_COOKIE), now());
      if (!session) return null;
      const identity = await auth.user(session.accessToken);
      if (identity.id !== session.userId || session.expiresAt <= now())
        throw new ApiError(401, "UNAUTHENTICATED");
      return { session, identity };
    };
    if (analyticsRoute || adminRoute || adminImage || imageCapabilities || pickupPin) {
      if ((adminRoute || adminImage) && !adminLiteEnabled) {
        throw new ApiError(404, "NOT_FOUND");
      }
      const pinStore = pickupPin && reservationId.safeParse(pickupPin[1]);
      if (pinStore && !pinStore.success) throw new ApiError(404, "NOT_FOUND");
      const verified = await verifiedSession();
      if (!verified) throw new ApiError(401, "UNAUTHENTICATED");
      const { identity, session } = verified;
      const repository = createAuthorizationRepository(
        config,
        deps.transport,
        identity,
        session.accessToken,
      );
      const access = await authorize(
        identity,
        { scope: "system", capability: "admin.operations" },
        request.signal,
        repository,
      );
      if (access === "unavailable") throw new ApiError(503, "AUTHORIZATION_UNAVAILABLE");
      if (access === "forbidden") throw new ApiError(403, "FORBIDDEN");
      if (session.expiresAt <= now()) throw new ApiError(401, "UNAUTHENTICATED");
      if (imageCapabilities) return jsonResponse({ enabled: adminLiteEnabled && bagImagesEnabled });
      if (adminImage?.[1]) {
        if (!bagImagesEnabled) throw new ApiError(404, "NOT_FOUND");
        return await adminBagImage(
          adminImage[1],
          request,
          config,
          deps.environment,
          deps.transport,
          adminImagePreview,
        );
      }
      if (analyticsRoute) {
        return await adminAnalytics(
          url,
          config,
          deps.environment["POSTHOG_PERSONAL_API_KEY"],
          deps.transport,
          reservationsEnabled,
          () => now() * 1000,
        );
      }
      if (adminRoute) {
        return await adminLite(
          adminRoute,
          url,
          request,
          config,
          deps.transport,
          session.accessToken,
          requestJson,
          deps.environment["BFF_LOYALTY_ENABLED"] === "true",
        );
      }
      if (!pinStore?.success) throw new ApiError(404, "NOT_FOUND");
      if (pickupPin?.[2] === "rotate") {
        const { expiresAt } = await requestJson(request, pickupPinRotation);
        return await rotatePickupPin(pickup, pinStore.data, expiresAt, session.accessToken);
      }
      await requireEmptyBody(request);
      return await revokePickupPin(pickup, pinStore.data, session.accessToken);
    }
    if (url.pathname === "/api/v2/auth/access") {
      const verified = await verifiedSession();
      if (!verified) throw new ApiError(401, "UNAUTHENTICATED");
      const { identity, session } = verified;
      const repository =
        deps.environment["BFF_AUTHORIZATION_RPC_ENABLED"] === "true"
          ? createAuthorizationRepository(config, deps.transport, identity, session.accessToken)
          : undefined;
      const access = await readEffectiveAccess(identity, request.signal, repository);
      if (session.expiresAt <= now()) throw new ApiError(401, "UNAUTHENTICATED");
      if (access === "unavailable") throw new ApiError(503, "AUTHORIZATION_UNAVAILABLE");
      if (access === "forbidden") throw new ApiError(403, "FORBIDDEN");
      const response = jsonResponse(access);
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
    const oldCsrf = jar.get(CSRF_COOKIE);
    const csrfToken = csrfValue(oldCsrf) ? oldCsrf : randomCsrf();
    let response: Response;
    try {
      const verified =
        (await verifiedSession()) ?? (customerEnabled ? await verifiedCustomer() : null);
      response = jsonResponse({
        authenticated: verified !== null,
        user: verified?.identity ?? null,
        capabilities: [],
        expiresAt: verified ? new Date(verified.session.expiresAt * 1000).toISOString() : null,
        csrfToken,
      });
    } catch (error) {
      const safe = error instanceof ApiError ? error : new ApiError(500, "INTERNAL_ERROR");
      // Still allow a same-origin caller to reauthenticate/clear a corrupt or expired cookie.
      response = jsonResponse({ error: { code: safe.code }, csrfToken }, safe.status);
    }
    if (csrfToken !== oldCsrf) csrfCookie(response, csrfToken);
    // Never rewrite/delete the auth cookie in GET responses, including expiry errors.
    return response;
  } catch (error) {
    // Deliberately no console/error cause forwarding into the existing SSR error logger.
    return errorResponse(error);
  }
}
