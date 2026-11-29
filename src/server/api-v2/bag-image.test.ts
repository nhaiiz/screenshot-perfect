import { PhotonImage } from "@cf-wasm/photon";
import { describe, expect, it } from "vitest";
import { createAuthAdapter } from "./auth";
import { maxImageBytes } from "./bag-image";
import { PRODUCTION_PROJECT_REF } from "./config";
import { handleApiRequest } from "./handler";
import { CSRF_COOKIE, setCustomerSession, setSession } from "./session";
import type { Transport } from "./transport";

const origin = "https://app.example.test";
const projectRef = "abcdefghijklmnopqrst";
const base = `https://${projectRef}.supabase.co`;
const bagId = "10000000-0000-4000-8000-000000000001";
const missingId = "10000000-0000-4000-8000-000000000002";
const now = 1_800_000_000;
const time = "2027-01-15T10:00:00Z";
const csrf = "a".repeat(43);
const secret = "sb_secret_synthetic_image_test";
const basePath = "/api/v2/admin/bags/";
const capabilitiesPath = `${basePath}image-capabilities`;
const path = `${basePath}${bagId}/image`;
const config = {
  environment: "development" as const,
  appOrigin: origin,
  supabaseUrl: base,
  publicKey: "sb_publishable_synthetic_fixture_only",
  sessionKey: Buffer.alloc(32, 5).toString("base64url"),
};

function image(format: "png" | "jpeg" | "webp", color = 10, side = 1) {
  const input = new PhotonImage(new Uint8Array(side * 4).fill(color), side, 1);
  try {
    const bytes =
      format === "png"
        ? input.get_bytes()
        : format === "jpeg"
          ? input.get_bytes_jpeg(90)
          : input.get_bytes_webp();
    return Uint8Array.from(bytes);
  } finally {
    input.free();
  }
}

async function fixture() {
  const objects = new Map<string, Uint8Array<ArrayBuffer>>();
  const writes: string[] = [];
  const mediaRequests: string[] = [];
  let attached: string | null = null;
  let isPublic = true;
  let imageEnabled = "true";
  let adminLiteEnabled = "true";
  let allowAdmin = true;
  let uploadFails = false;
  let attachFails = false;
  const transport: Transport = async (input, init) => {
    const url = new URL(input);
    expect(url.origin).toBe(base);
    const headers = new Headers(init.headers);
    if (url.pathname === "/auth/v1/user") return Response.json({ id: bagId, is_anonymous: false });
    if (url.pathname.endsWith("/get_my_access_v1"))
      return Response.json({
        version: 1,
        subject: bagId,
        stores: [],
        system: allowAdmin ? [{ capability: "admin.operations", status: "active" }] : [],
      });
    if (url.pathname.endsWith("/catalog_reservation_bags_v1"))
      return Response.json([
        {
          id: bagId,
          store_id: bagId,
          title: "fixture",
          original_price: 50000,
          min_value: 50000,
          rescue_price: 30000,
          stock: 4,
          pickup_window: "fixture",
          opens_at: time,
          closes_at: time,
          active_date: "2027-01-15",
          created_at: time,
          availability: "open",
          reservationOpensAt: time,
          reservationClosesAt: time,
          pickupStartsAt: time,
          pickupEndsAt: time,
        },
      ]);
    if (url.pathname.endsWith("/catalog_bag_images_v1")) {
      expect(headers.get("apikey")).toBe(config.publicKey);
      expect(headers.has("authorization")).toBe(false);
      return Response.json(isPublic && attached ? [{ id: bagId, image_path: attached }] : []);
    }
    mediaRequests.push(url.pathname);
    expect(headers.get("apikey")).toBe(secret);
    expect(headers.has("authorization")).toBe(false);
    if (url.pathname.endsWith("/admin_bag_image_v1")) {
      const { p_bag_id, p_image_path, p_expected_path } = JSON.parse(String(init.body));
      if (p_bag_id !== bagId) return Response.json({ status: "not_found" });
      if (p_image_path && p_image_path !== attached) {
        if (attachFails) return new Response(secret, { status: 500 });
        if (p_expected_path !== attached) return Response.json({ status: "conflict" });
        attached = p_image_path;
      }
      return Response.json({ status: "ok", image_path: attached });
    }
    const key = url.pathname.split("/rescue-bag-images/")[1]!;
    if (init.method === "POST") {
      expect(headers.get("x-upsert")).toBe("false");
      expect(headers.get("Content-Type")).toBe("image/webp");
      writes.push(key);
      if (uploadFails) return new Response(secret, { status: 503 });
      if (objects.has(key)) return new Response(null, { status: 400 });
      objects.set(key, Uint8Array.from(init.body as Uint8Array));
      return Response.json({ Key: key });
    }
    expect(url.pathname).toContain("/object/authenticated/");
    const bytes = objects.get(key);
    if (!bytes) return new Response(null, { status: 404 });
    return new Response(init.method === "HEAD" ? null : bytes, {
      headers: { "Content-Type": "image/webp", "Content-Length": String(bytes.byteLength) },
    });
  };

  async function cookie(customer: boolean) {
    const response = new Response();
    const identity = await createAuthAdapter(config, transport, () => now).user(
      "synthetic-session",
    );
    const session = { accessToken: "synthetic-session", expiresAt: now + 3600, user: identity };
    if (customer)
      await setCustomerSession(response, config, { ...session, refreshToken: "synthetic" }, now);
    else await setSession(response, config, session, now);
    return response.headers.getSetCookie()[0]!.split(";")[0]!;
  }
  const sessions = { admin: await cookie(false), customer: await cookie(true), guest: "" };
  function run(
    url: string,
    method: string,
    actor: keyof typeof sessions = "admin",
    init: RequestInit = {},
  ) {
    const headers = new Headers(init.headers);
    headers.set("Origin", origin);
    headers.set("Cookie", `${sessions[actor]}; ${CSRF_COOKIE}=${csrf}`);
    if (!headers.has("X-CSRF-Token")) headers.set("X-CSRF-Token", csrf);
    return handleApiRequest(new Request(origin + url, { ...init, headers, method }), {
      now: () => now,
      transport,
      environment: {
        BFF_APP_ENV: config.environment,
        BFF_APP_ORIGIN: origin,
        BFF_SUPABASE_URL: base,
        BFF_SUPABASE_PROJECT_REF: projectRef,
        BFF_SUPABASE_PUBLISHABLE_KEY: config.publicKey,
        BFF_SESSION_KEY: config.sessionKey,
        BFF_BAG_IMAGES_ENABLED: imageEnabled,
        BFF_BAG_IMAGE_SUPABASE_SECRET_KEY: secret,
        BFF_ADMIN_LITE_ENABLED: adminLiteEnabled,
        BFF_TARGET_POLICY: JSON.stringify({
          productionProjectRefs: [PRODUCTION_PROJECT_REF],
          approvedTargets: [{ environment: "development", origin: base, projectRef }],
        }),
      },
    });
  }
  function put(
    body: BodyInit = image("png"),
    type = "image/png",
    expected = "none",
    url = path,
    actor: keyof typeof sessions = "admin",
  ) {
    return run(url, "PUT", actor, {
      body,
      headers: { "Content-Type": type, "If-Match": `"${expected}"` },
    });
  }
  return {
    run,
    put,
    writes,
    objects,
    mediaRequests,
    disableAdminLite: () => {
      adminLiteEnabled = "false";
    },
    setPublic: (value: boolean) => {
      isPublic = value;
    },
    failures: (upload: boolean, attach: boolean) => {
      uploadFails = upload;
      attachFails = attach;
    },
    revokeAdmin: () => {
      allowAdmin = false;
    },
    disableImages: () => {
      imageEnabled = "false";
    },
  };
}

describe("B01 image routes", () => {
  it("serves the persisted draft image only through the authorized ADMIN preview", async () => {
    const app = await fixture();
    app.setPublic(false);
    expect(await (await app.run(path, "GET")).json()).toMatchObject({ preview_url: null });
    const stored = await (await app.put()).json();
    expect(stored.preview_url).toBe(`${path}/preview?v=${stored.imageVersion}`);
    const metadata = await app.run(path, "GET");
    expect(await metadata.json()).toEqual(stored);

    expect((await app.run(stored.image_url, "GET", "guest")).status).toBe(404);
    const catalog = await app.run("/api/v2/catalog/bags", "GET", "guest");
    expect((await catalog.json()).items[0]).toMatchObject({ image_url: null });
    const beforeDenied = app.mediaRequests.length;
    expect((await app.run(stored.preview_url, "GET", "guest")).status).toBe(401);
    expect((await app.run(stored.preview_url, "GET", "customer")).status).toBe(401);
    expect(
      (
        await app.run(stored.preview_url, "GET", "admin", {
          headers: { "Sec-Fetch-Site": "cross-site" },
        })
      ).status,
    ).toBe(403);
    expect(app.mediaRequests).toHaveLength(beforeDenied);

    const preview = await app.run(stored.preview_url, "GET");
    expect(preview.status).toBe(200);
    expect(preview.headers.get("Content-Type")).toBe("image/webp");
    expect(preview.headers.get("Cache-Control")).toBe("private, no-store");
    expect(new Uint8Array(await preview.arrayBuffer())).toEqual(app.objects.get(app.writes[0]!));
    expect((await app.run(`${path}/preview?v=invalid`, "GET")).status).toBe(404);
    expect((await app.run(stored.preview_url.replace(bagId, missingId), "GET")).status).toBe(404);
    app.revokeAdmin();
    const beforeRevoked = app.mediaRequests.length;
    expect((await app.run(stored.preview_url, "GET")).status).toBe(403);
    expect(app.mediaRequests).toHaveLength(beforeRevoked);
  });

  it("reports the effective feature flags only to verified administrators", async () => {
    const app = await fixture();
    const response = await app.run(capabilitiesPath, "GET");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ enabled: true });
    expect((await app.run(capabilitiesPath, "GET", "guest")).status).toBe(401);
    expect((await app.run(capabilitiesPath, "GET", "customer")).status).toBe(401);
    app.revokeAdmin();
    expect((await app.run(capabilitiesPath, "GET")).status).toBe(403);
    expect(app.mediaRequests).toHaveLength(0);
  });

  it.each(["images", "admin-lite"] as const)(
    "reports disabled and blocks preview when %s is off",
    async (flag) => {
      const app = await fixture();
      const stored = await (await app.put()).json();
      if (flag === "images") app.disableImages();
      else app.disableAdminLite();
      const before = app.mediaRequests.length;
      const response = await app.run(capabilitiesPath, "GET");
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ enabled: false });
      expect((await app.run(stored.preview_url, "GET")).status).toBe(404);
      expect((await app.run(path, "GET")).status).toBe(404);
      expect((await app.put()).status).toBe(404);
      expect(app.mediaRequests).toHaveLength(before);
    },
  );

  it.each(["png", "jpeg", "webp"] as const)(
    "decodes %s and stores WebP using the same BFF gate",
    async (kind) => {
      const app = await fixture();
      await expect((await app.run(path, "GET")).json()).resolves.toMatchObject({
        imageVersion: null,
        image_url: null,
      });
      const response = await app.put(image(kind), `image/${kind}`);
      expect(response.status).toBe(200);
      const data = await response.json();
      expect(data.imageVersion).toMatch(/^[a-f0-9]{64}$/);
      expect(data.image_url).toBe(`/api/v2/catalog/bags/${bagId}/image?v=${data.imageVersion}`);
      expect(app.writes).toEqual([`${bagId}/${data.imageVersion}.webp`]);
      const photo = await app.run(data.image_url, "GET", "guest");
      expect(photo.status).toBe(200);
      expect(photo.headers.get("Content-Type")).toBe("image/webp");
      expect(photo.headers.get("Cache-Control")).toBe("no-store");
      expect(new Uint8Array(await photo.arrayBuffer())).toEqual(app.objects.get(app.writes[0]!));
    },
  );

  it("rejects guest, CUSTOMER, revoked capability and invalid CSRF before any upload", async () => {
    const app = await fixture();
    expect((await app.put(undefined, undefined, undefined, path, "guest")).status).toBe(401);
    expect((await app.put(undefined, undefined, undefined, path, "customer")).status).toBe(401);
    expect(
      (await app.run(path, "PUT", "admin", { headers: { "X-CSRF-Token": "wrong" } })).status,
    ).toBe(403);
    app.revokeAdmin();
    expect((await app.put()).status).toBe(403);
    expect(app.writes).toHaveLength(0);
  });

  it("rejects malformed or misleading types, oversized files, dimensions and unknown bags", async () => {
    const app = await fixture();
    expect((await app.put("<svg/>", "image/svg+xml")).status).toBe(415);
    expect((await app.put(image("png"), "image/jpeg")).status).toBe(422);
    expect((await app.put(image("png").slice(0, -1))).status).toBe(422);
    expect((await app.put(new Uint8Array(maxImageBytes + 1))).status).toBe(413);
    expect((await app.put(image("png", 2, 4097))).status).toBe(422);
    expect(
      (await app.put(undefined, undefined, undefined, `${basePath}not-a-uuid/image`)).status,
    ).toBe(404);
    expect(
      (await app.put(undefined, undefined, undefined, `${basePath}${missingId}/image`)).status,
    ).toBe(404);
    expect(app.writes).toHaveLength(0);
  });

  it("keeps the old image on failure, recovers the orphan, rejects stale replacements and replays safely", async () => {
    const app = await fixture();
    const original = await (await app.put()).json();
    const replaced = image("png", 188);
    app.failures(true, false);
    const failed = await app.put(replaced, "image/png", original.imageVersion);
    expect(failed.status).toBe(502);
    expect(await failed.text()).not.toContain(secret);
    app.failures(false, true);
    expect((await app.put(replaced, "image/png", original.imageVersion)).status).toBe(502);
    expect(await (await app.run(path, "GET")).json()).toMatchObject(original);
    app.failures(false, false);
    const next = await (await app.put(replaced, "image/png", original.imageVersion)).json();
    expect(next.imageVersion).not.toBe(original.imageVersion);
    expect(app.objects.size).toBe(2);
    const attempts = app.writes.length;
    expect(
      await (await app.put(replaced, "image/png", original.imageVersion)).json(),
    ).toMatchObject(next);
    expect((await app.put(image("png", 129), "image/png", original.imageVersion)).status).toBe(409);
    expect(app.writes).toHaveLength(attempts);
    expect((await app.run(original.image_url, "GET", "guest")).status).toBe(404);
    expect((await app.run(original.preview_url, "GET")).status).toBe(404);
    app.setPublic(false);
    expect((await app.run(next.image_url, "GET", "guest")).status).toBe(404);
  });

  it("adds nullable image URLs for public bags with Reservation OFF and preserves the flag-off contract", async () => {
    const app = await fixture();
    const catalog = "/api/v2/catalog/bags";
    expect((await (await app.run(catalog, "GET", "guest")).json()).items[0].image_url).toBeNull();
    const active = await (await app.put()).json();
    expect((await (await app.run(catalog, "GET", "guest")).json()).items[0].image_url).toBe(
      active.image_url,
    );
    app.disableImages();
    expect(
      (await (await app.run(catalog, "GET", "guest")).json()).items[0].image_url,
    ).toBeUndefined();
    expect((await app.run(active.image_url, "GET", "guest")).status).toBe(404);
  });
});
