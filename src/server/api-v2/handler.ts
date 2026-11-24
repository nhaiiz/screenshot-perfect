import { z } from "zod";
import { createAuthAdapter } from "./auth";
import { readEffectiveAccess } from "./authorization";
import { createAuthorizationRepository } from "./authorization-repository";
import { getCatalog } from "./catalog";
import { validateConfig, type ServerEnvironment } from "./config";
import { ApiError, errorResponse, jsonResponse } from "./errors";
import { interestSignup, submitInterest } from "./interests";
import {
  clearSession,
  cookies,
  csrfCookie,
  csrfValue,
  CSRF_COOKIE,
  randomCsrf,
  readSession,
  SESSION_COOKIE,
  setSession,
  verifyMutation,
} from "./session";
import { PayloadLimitError, readJson, type Transport } from "./transport";

const endpoints = new Map([
  ["/api/v2/auth/login", "POST"],
  ["/api/v2/auth/logout", "POST"],
  ["/api/v2/auth/session", "GET"],
  ["/api/v2/auth/access", "GET"],
  ["/api/v2/catalog/stores", "GET"],
  ["/api/v2/catalog/bags", "GET"],
  ["/api/v2/interests", "POST"],
]);
const credentials = z
  .object({ email: z.string().email().max(254), password: z.string().min(1).max(128) })
  .strict();
const JSON_BODY_LIMIT_BYTES = 4096;
const JSON_BODY_DEADLINE_MS = 8_000;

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
  const timeout = setTimeout(() => deadline.abort(), JSON_BODY_DEADLINE_MS);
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
    const method = endpoints.get(url.pathname);
    if (!method) throw new ApiError(404, "NOT_FOUND");
    if (request.method !== method) {
      const response = errorResponse(new ApiError(405, "METHOD_NOT_ALLOWED"));
      response.headers.set("Allow", method);
      return response;
    }
    const config = validateConfig(deps.environment);
    if (url.origin !== config.appOrigin) throw new ApiError(403, "FORBIDDEN");
    if (url.pathname.startsWith("/api/v2/catalog/")) {
      const kind = url.pathname.endsWith("/stores") ? "stores" : "bags";
      return jsonResponse(
        await getCatalog(kind, url.searchParams, config, deps.transport, request.signal),
      );
    }
    if (url.search) throw new ApiError(400, "BAD_REQUEST");
    const jar = cookies(request);
    const now = deps.now ?? (() => Math.floor(Date.now() / 1000));
    if (request.method === "POST") verifyMutation(request, config, jar);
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
    const auth = createAuthAdapter(config, deps.transport, now, request.signal);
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
      csrfCookie(response, csrfToken);
      return response;
    }
    if (url.pathname.endsWith("/logout")) {
      if (request.body !== null) throw new ApiError(400, "BAD_REQUEST");
      let failure: unknown;
      try {
        const session = await readSession(config, jar.get(SESSION_COOKIE), now());
        if (session) await auth.logout(session.accessToken);
      } catch (error) {
        // Invalid/expired cookies can always be removed after CSRF verification.
        if (!(error instanceof ApiError && error.code === "UNAUTHENTICATED")) failure = error;
      }
      const csrfToken = randomCsrf();
      const response = failure ? errorResponse(failure) : jsonResponse({ ok: true, csrfToken });
      clearSession(response);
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
      const verified = await verifiedSession();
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
