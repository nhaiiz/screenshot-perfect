import { z } from "zod";
import type { ApiConfig, ServerEnvironment } from "./config";
import { ApiError, jsonResponse } from "./errors";
import { readBytes, readJson, upstream, type Transport } from "./transport";

const bucket = "rescue-bag-images";
const uuid = z.string().uuid();
const version = /^[a-f0-9]{64}$/;
const mime = "image/webp";
export const maxImageBytes = 5 * 1024 * 1024;

function imagePath(id: string, digest: string): string {
  return `${id}/${digest}.webp`;
}

async function imageDigest(bytes: Uint8Array<ArrayBuffer>) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function readPrivateImage(
  config: ApiConfig,
  path: string,
  headers: ReturnType<typeof credentials>,
  transport: Transport,
  signal: AbortSignal,
) {
  return upstream(
    transport,
    `${config.supabaseUrl}/storage/v1/object/authenticated/${bucket}/${path}`,
    { method: "GET", headers, signal },
    "BAG_IMAGE_UNAVAILABLE",
    async (response, deadline) => {
      if (!response.ok || response.headers.get("Content-Type") !== mime) {
        throw new ApiError(502, "BAG_IMAGE_UNAVAILABLE");
      }
      return readBytes(response, maxImageBytes, deadline);
    },
  );
}

export function bagImageReference(id: string, path: string | null | undefined) {
  const digest = path?.slice(id.length + 1, -5);
  if (!digest || !version.test(digest) || path !== imagePath(id, digest)) {
    return { imageVersion: null, image_url: null };
  }
  return { imageVersion: digest, image_url: `/api/v2/catalog/bags/${id}/image?v=${digest}` };
}

function adminImageMetadata(id: string, reference: ReturnType<typeof bagImageReference>) {
  return jsonResponse({
    id,
    ...reference,
    preview_url: reference.imageVersion
      ? `/api/v2/admin/bags/${id}/image/preview?v=${reference.imageVersion}`
      : null,
  });
}

function requestedVersion(url: URL) {
  const query = [...url.searchParams];
  if (query.length !== 1 || query[0]?.[0] !== "v" || !version.test(query[0][1])) {
    throw new ApiError(404, "NOT_FOUND");
  }
  return query[0][1];
}

function imageResponse(
  bytes: Uint8Array<ArrayBuffer>,
  cacheControl: "private, no-store" | "no-store",
) {
  return new Response(bytes, {
    headers: {
      "Content-Type": mime,
      "Cache-Control": cacheControl,
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}

function credentials(env: ServerEnvironment) {
  const key = env["BFF_BAG_IMAGE_SUPABASE_SECRET_KEY"];
  if (typeof key !== "string" || !/^sb_secret_[a-zA-Z0-9_-]+$/.test(key)) {
    throw new ApiError(503, "BAG_IMAGE_UNAVAILABLE");
  }
  return { apikey: key, "User-Agent": "VNVH-BFF/1.0" };
}

export async function catalogImagePaths(
  config: ApiConfig,
  transport: Transport,
  ids: string[],
  signal: AbortSignal,
) {
  if (!ids.length) return new Map<string, string>();
  const params = new URLSearchParams({
    select: "id,image_path",
    id: `in.(${ids.join(",")})`,
    limit: String(ids.length),
  });
  return upstream(
    transport,
    `${config.supabaseUrl}/rest/v1/catalog_bag_images_v1?${params}`,
    {
      method: "GET",
      headers: { apikey: config.publicKey, Accept: "application/json", "Accept-Profile": "public" },
      signal,
    },
    "BAG_IMAGE_UNAVAILABLE",
    async (response, deadline) => {
      if (!response.ok) throw new ApiError(502, "BAG_IMAGE_UNAVAILABLE");
      const rows = z
        .array(z.object({ id: uuid, image_path: z.string().max(128) }))
        .max(ids.length)
        .parse(await readJson(response, 32_768, deadline));
      const allowed = new Set(ids);
      return new Map(
        rows.filter((row) => allowed.has(row.id)).map((row) => [row.id, row.image_path]),
      );
    },
  );
}

async function lookupOrAttach(
  id: string,
  config: ApiConfig,
  transport: Transport,
  headers: ReturnType<typeof credentials>,
  signal: AbortSignal,
  path: string | null = null,
  expected: string | null = null,
) {
  return upstream(
    transport,
    `${config.supabaseUrl}/rest/v1/rpc/admin_bag_image_v1`,
    {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ p_bag_id: id, p_expected_path: expected, p_image_path: path }),
      signal,
    },
    "BAG_IMAGE_UNAVAILABLE",
    async (response, deadline) => {
      if (!response.ok) throw new ApiError(502, "BAG_IMAGE_UNAVAILABLE");
      const result = z
        .discriminatedUnion("status", [
          z.object({ status: z.literal("ok"), image_path: z.string().max(128).nullable() }),
          z.object({ status: z.literal("not_found") }),
          z.object({ status: z.literal("conflict") }),
        ])
        .parse(await readJson(response, 4096, deadline));
      if (result.status === "not_found") throw new ApiError(404, "NOT_FOUND");
      if (result.status === "conflict") throw new ApiError(409, "BAG_IMAGE_CONFLICT");
      const reference = bagImageReference(id, result.image_path);
      if (result.image_path && !reference.imageVersion)
        throw new ApiError(502, "BAG_IMAGE_UNAVAILABLE");
      return reference;
    },
  );
}

export async function adminBagImage(
  rawId: string,
  request: Request,
  config: ApiConfig,
  env: ServerEnvironment,
  transport: Transport,
  preview: boolean,
): Promise<Response> {
  const bag = uuid.safeParse(rawId);
  if (!bag.success) throw new ApiError(404, "NOT_FOUND");
  const id = bag.data.toLowerCase();
  const url = new URL(request.url);
  const serviceHeaders = credentials(env);
  if (preview) {
    const digest = requestedVersion(url);
    const current = await lookupOrAttach(id, config, transport, serviceHeaders, request.signal);
    if (current.imageVersion !== digest) throw new ApiError(404, "NOT_FOUND");
    const bytes = await readPrivateImage(
      config,
      imagePath(id, digest),
      serviceHeaders,
      transport,
      request.signal,
    );
    return imageResponse(bytes, "private, no-store");
  }
  if (url.search) throw new ApiError(400, "BAD_REQUEST");

  if (request.method === "GET") {
    const current = await lookupOrAttach(id, config, transport, serviceHeaders, request.signal);
    return adminImageMetadata(id, current);
  }

  const match = /^"(none|[a-f0-9]{64})"$/.exec(request.headers.get("If-Match") ?? "")?.[1];
  if (!match) throw new ApiError(400, "BAD_REQUEST");
  const { prepareBagImage } = await import("./bag-image-codec");
  const bytes = await prepareBagImage(request);
  const digest = await imageDigest(bytes);
  const desired = imagePath(id, digest);

  const current = await lookupOrAttach(id, config, transport, serviceHeaders, request.signal);
  if (current.imageVersion === digest) return adminImageMetadata(id, current);
  const expected = match === "none" ? null : match;
  if (current.imageVersion !== expected) throw new ApiError(409, "BAG_IMAGE_CONFLICT");

  const root = `${config.supabaseUrl}/storage/v1/object`;
  const uploaded = await upstream(
    transport,
    `${root}/${bucket}/${desired}`,
    {
      method: "POST",
      headers: { ...serviceHeaders, "Content-Type": mime, "x-upsert": "false" },
      body: bytes,
      signal: request.signal,
    },
    "BAG_IMAGE_UNAVAILABLE",
    (response) => {
      if (response.ok) return true;
      if (response.status === 400 || response.status === 409) return false;
      throw new ApiError(502, "BAG_IMAGE_UNAVAILABLE");
    },
  );
  if (!uploaded) {
    // An ambiguous first upload may already have committed these exact bytes.
    const existing = await readPrivateImage(
      config,
      desired,
      serviceHeaders,
      transport,
      request.signal,
    );
    if ((await imageDigest(existing)) !== digest) throw new ApiError(502, "BAG_IMAGE_UNAVAILABLE");
  }
  const attached = await lookupOrAttach(
    id,
    config,
    transport,
    serviceHeaders,
    request.signal,
    desired,
    expected ? imagePath(id, expected) : null,
  );
  if (attached.imageVersion !== digest) throw new ApiError(502, "BAG_IMAGE_UNAVAILABLE");
  return adminImageMetadata(id, attached);
}

export async function publicBagImage(
  rawId: string,
  request: Request,
  config: ApiConfig,
  env: ServerEnvironment,
  transport: Transport,
): Promise<Response> {
  const bag = uuid.safeParse(rawId);
  if (!bag.success) throw new ApiError(404, "NOT_FOUND");
  const id = bag.data.toLowerCase();
  const digest = requestedVersion(new URL(request.url));
  const paths = await catalogImagePaths(config, transport, [id], request.signal);
  const path = imagePath(id, digest);
  if (paths.get(id) !== path) throw new ApiError(404, "NOT_FOUND");

  const bytes = await readPrivateImage(config, path, credentials(env), transport, request.signal);
  return imageResponse(bytes, "no-store");
}
