import { handleApiRequest } from "./handler";
import { errorResponse, ApiError } from "./errors";

type RuntimeRequest = Request & { runtime?: { cloudflare?: { env?: Record<string, unknown> } } };

export async function apiV2Entry(request: Request): Promise<Response> {
  try {
    // Nitro's Cloudflare adapter attaches bindings to the request. Node uses runtime env.
    // Neither comes from headers or request JSON. Never read import.meta.env here.
    const rawBindings =
      (request as RuntimeRequest).runtime?.cloudflare?.env ??
      (globalThis as { __env__?: Record<string, unknown> }).__env__;
    const rawEnv = rawBindings ?? (typeof process !== "undefined" ? process.env : undefined);
    if (!rawEnv) throw new ApiError(503, "CONFIG_UNAVAILABLE");
    const environment: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(rawEnv)) {
      environment[key] = typeof value === "string" ? value.trim() : value;
    }
    return await handleApiRequest(request, {
      environment,
      transport: (url, init) => globalThis.fetch(url, init),
    });
  } catch (error) {
    if (!(error instanceof ApiError)) console.error("[apiV2Entry] Unexpected runtime error");
    return errorResponse(error);
  }
}
