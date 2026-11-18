import { handleApiRequest } from "./handler";
import { errorResponse, ApiError } from "./errors";

type RuntimeRequest = Request & { runtime?: { cloudflare?: { env?: Record<string, unknown> } } };

export async function apiV2Entry(request: Request): Promise<Response> {
  try {
    // Nitro's Cloudflare adapter attaches bindings to the request. Node uses runtime env.
    // Neither comes from headers or request JSON. Never read import.meta.env here.
    const bindings = (request as RuntimeRequest).runtime?.cloudflare?.env;
    const environment = bindings ?? (typeof process !== "undefined" ? process.env : undefined);
    if (!environment) throw new ApiError(503, "CONFIG_UNAVAILABLE");
    return await handleApiRequest(request, {
      environment,
      transport: (url, init) => fetch(url, init),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
