import { ApiError } from "./errors";

export type Transport = (url: string, init: RequestInit) => Promise<Response>;

export class PayloadLimitError extends Error {
  constructor() {
    super("RESPONSE_LIMIT");
  }
}

function cancelWithoutWaiting(cancel: () => Promise<void>): void {
  try {
    void cancel().catch(() => undefined);
  } catch {
    // Cleanup is best effort and must not replace the operation's result.
  }
}

/** Read a bounded body and interrupt a pending stream read when aborted. */
export async function readBytes(
  { body }: Pick<Response, "body">,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!body) throw new Error("EMPTY_RESPONSE");
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let complete = false;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    if (!complete) cancelWithoutWaiting(() => reader.cancel());
    // Releasing also interrupts a pending read if cancellation itself throws.
    reader.releaseLock();
  };
  signal?.addEventListener("abort", release, { once: true });
  try {
    signal?.throwIfAborted();
    for (;;) {
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      if (done) {
        complete = true;
        break;
      }
      size += value.byteLength;
      if (size > maxBytes) throw new PayloadLimitError();
      chunks.push(value);
    }
  } finally {
    signal?.removeEventListener("abort", release);
    release();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

export async function readJson(
  response: Pick<Response, "body">, maxBytes: number, signal?: AbortSignal,
): Promise<unknown> {
  const bytes = await readBytes(response, maxBytes, signal);
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

export async function upstream<T>(
  transport: Transport,
  url: string,
  init: RequestInit,
  failure:
    | "AUTH_UNAVAILABLE"
    | "AUTHORIZATION_UNAVAILABLE"
    | "PROFILE_UNAVAILABLE"
    | "LOYALTY_UNAVAILABLE"
    | "CATALOG_UNAVAILABLE"
    | "RESERVATION_UNAVAILABLE"
    | "ADMIN_UNAVAILABLE"
    | "BAG_IMAGE_UNAVAILABLE"
    | "ANALYTICS_UNAVAILABLE"
    | "PICKUP_UNAVAILABLE"
    | "INTEREST_UNAVAILABLE"
    | "EMAIL_UNAVAILABLE",
  consume: (response: Response, signal: AbortSignal) => T | Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const signal = init.signal
    ? AbortSignal.any([init.signal, controller.signal])
    : controller.signal;
  const timeout = setTimeout(() => controller.abort(), 8_000);
  let onAbort: (() => void) | undefined;
  try {
    signal.throwIfAborted();
    const interrupted = new Promise<never>((_, reject) => {
      onAbort = () => reject(new ApiError(502, failure));
      signal.addEventListener("abort", onAbort, { once: true });
    });
    const operation = async () => {
      let response: Response;
      try {
        response = await transport(url, {
          ...init,
          redirect: "manual",
          credentials: "omit",
          cache: "no-store",
          signal,
        });
      } catch (error) {
        if (!signal.aborted) console.warn("[BFF transport] Fetch failed", { code: failure });
        throw error;
      }
      try {
        signal.throwIfAborted();
        // Workers only support manual or follow. Reject redirects before any consumer reads them.
        if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
          console.warn("[BFF transport] Redirect rejected", {
            code: failure,
            status: response.status,
          });
          throw new ApiError(502, failure);
        }
        return await consume(response, signal);
      } finally {
        // Also discard responses that arrive after the deadline. The transport
        // may ignore abort, so keep this cleanup with the operation itself.
        const body = response.body;
        if (body && !body.locked) cancelWithoutWaiting(() => body.cancel());
      }
    };
    return await Promise.race([interrupted, operation()]);
  } catch (error) {
    if (!signal.aborted && error instanceof ApiError) throw error;
    throw new ApiError(502, failure);
  } finally {
    clearTimeout(timeout);
    if (onAbort) signal.removeEventListener("abort", onAbort);
  }
}
