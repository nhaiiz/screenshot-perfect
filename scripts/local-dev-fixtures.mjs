import http from "node:http";

const TARGET_HOST = "127.0.0.1";
const TARGET_PORT = Number(process.env.FIXTURE_TARGET_PORT || 4173);
const LISTEN_PORT = Number(process.env.FIXTURE_LISTEN_PORT || 4174);

const EXPECTED_DISCONNECT_CODES = new Set([
  "ECONNRESET",
  "EPIPE",
  "ECONNABORTED",
  "ERR_STREAM_PREMATURE_CLOSE",
  "ERR_STREAM_DESTROYED",
]);

function isExpectedDisconnectError(err) {
  return Boolean(err && typeof err === "object" && EXPECTED_DISCONNECT_CODES.has(err.code));
}

function logUnexpectedProxyError(context, err) {
  if (!isExpectedDisconnectError(err)) {
    const code = err && typeof err === "object" && "code" in err && err.code ? `${err.code}: ` : "";
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[fixture-proxy] ${context}: ${code}${message}`);
  }
}

const STORES = [
  {
    id: "3a732110-0412-4481-a000-000000000001",
    slug: "bep-mam-nho",
    name: "Bếp Mâm Nhỏ",
    category: "rice",
    address: "Nguyễn Thị Minh Khai, Quận 1",
    distance_km: 1.2,
    emoji: "🍚",
    allergens: "Đậu nành",
    trust_badge: "Bếp xác thực",
    rating: 4.8,
    review_count: 24,
    created_at: "2026-11-01T10:00:00+07:00",
  },
  {
    id: "3a732110-0412-4481-a000-000000000002",
    slug: "lo-banh-bo-vang",
    name: "Lò Bánh Bơ Vàng",
    category: "bakery",
    address: "Võ Văn Tần, Quận 3",
    distance_km: 1.8,
    emoji: "🥐",
    allergens: "Bơ sữa, Gluten",
    trust_badge: "Bếp xác thực",
    rating: 4.9,
    review_count: 31,
    created_at: "2026-11-02T10:00:00+07:00",
  },
  {
    id: "3a732110-0412-4481-a000-000000000003",
    slug: "com-chay-an-lanh",
    name: "Cơm Chay An Lành",
    category: "fresh",
    address: "Phan Xích Long, Phú Nhuận",
    distance_km: 2.4,
    emoji: "🥬",
    allergens: "Mè, Đậu phộng",
    trust_badge: "Bếp xác thực",
    rating: 4.7,
    review_count: 19,
    created_at: "2026-11-03T10:00:00+07:00",
  },
  {
    id: "3a732110-0412-4481-a000-000000000004",
    slug: "quay-ca-phe-nau",
    name: "Quầy Cà Phê Nâu",
    category: "cafe",
    address: "Điện Biên Phủ, Bình Thạnh",
    distance_km: 2.9,
    emoji: "☕",
    allergens: "Sữa hạt",
    trust_badge: "Bếp xác thực",
    rating: 4.8,
    review_count: 15,
    created_at: "2026-11-04T10:00:00+07:00",
  },
];

const FIXTURE_SERVICE_DATE = new Date(Date.now() + 31 * 60 * 60 * 1000).toISOString().slice(0, 10);

const BAGS = [
  {
    id: "731dea10-0412-4481-a000-000000000001",
    store_id: "3a732110-0412-4481-a000-000000000001",
    title: "Túi cơm nhà chiều muộn",
    original_price: 90000,
    min_value: 90000,
    rescue_price: 49000,
    stock: 4,
    pickup_window: "18:00–20:00",
    opens_at: `${FIXTURE_SERVICE_DATE}T18:00:00+07:00`,
    closes_at: `${FIXTURE_SERVICE_DATE}T20:00:00+07:00`,
    active_date: FIXTURE_SERVICE_DATE,
    created_at: `${FIXTURE_SERVICE_DATE}T08:00:00+07:00`,
    availability: "open",
    reservationOpensAt: `${FIXTURE_SERVICE_DATE}T00:00:00+07:00`,
    reservationClosesAt: `${FIXTURE_SERVICE_DATE}T19:45:00+07:00`,
    pickupStartsAt: `${FIXTURE_SERVICE_DATE}T18:00:00+07:00`,
    pickupEndsAt: `${FIXTURE_SERVICE_DATE}T20:00:00+07:00`,
  },
  {
    id: "731dea10-0412-4481-a000-000000000002",
    store_id: "3a732110-0412-4481-a000-000000000002",
    title: "Túi bánh bơ mới nướng",
    original_price: 75000,
    min_value: 75000,
    rescue_price: 39000,
    stock: 2,
    pickup_window: "17:30–19:30",
    opens_at: `${FIXTURE_SERVICE_DATE}T17:30:00+07:00`,
    closes_at: `${FIXTURE_SERVICE_DATE}T19:30:00+07:00`,
    active_date: FIXTURE_SERVICE_DATE,
    created_at: `${FIXTURE_SERVICE_DATE}T08:10:00+07:00`,
    availability: "open",
    reservationOpensAt: `${FIXTURE_SERVICE_DATE}T00:00:00+07:00`,
    reservationClosesAt: `${FIXTURE_SERVICE_DATE}T19:15:00+07:00`,
    pickupStartsAt: `${FIXTURE_SERVICE_DATE}T17:30:00+07:00`,
    pickupEndsAt: `${FIXTURE_SERVICE_DATE}T19:30:00+07:00`,
  },
  {
    id: "731dea10-0412-4481-a000-000000000003",
    store_id: "3a732110-0412-4481-a000-000000000003",
    title: "Túi cơm chay thanh đạm",
    original_price: 70000,
    min_value: 70000,
    rescue_price: 35000,
    stock: 3,
    pickup_window: "18:00–19:30",
    opens_at: `${FIXTURE_SERVICE_DATE}T18:00:00+07:00`,
    closes_at: `${FIXTURE_SERVICE_DATE}T19:30:00+07:00`,
    active_date: FIXTURE_SERVICE_DATE,
    created_at: `${FIXTURE_SERVICE_DATE}T08:20:00+07:00`,
    availability: "opens_later",
    reservationOpensAt: `${FIXTURE_SERVICE_DATE}T17:30:00+07:00`,
    reservationClosesAt: `${FIXTURE_SERVICE_DATE}T19:15:00+07:00`,
    pickupStartsAt: `${FIXTURE_SERVICE_DATE}T18:00:00+07:00`,
    pickupEndsAt: `${FIXTURE_SERVICE_DATE}T19:30:00+07:00`,
  },
  {
    id: "731dea10-0412-4481-a000-000000000004",
    store_id: "3a732110-0412-4481-a000-000000000004",
    title: "Túi cà phê ủ lạnh & bánh chiều",
    original_price: 85000,
    min_value: 85000,
    rescue_price: 42000,
    stock: 2,
    pickup_window: "16:30–18:30",
    opens_at: `${FIXTURE_SERVICE_DATE}T16:30:00+07:00`,
    closes_at: `${FIXTURE_SERVICE_DATE}T18:30:00+07:00`,
    active_date: FIXTURE_SERVICE_DATE,
    created_at: `${FIXTURE_SERVICE_DATE}T08:30:00+07:00`,
    availability: "open",
    reservationOpensAt: `${FIXTURE_SERVICE_DATE}T00:00:00+07:00`,
    reservationClosesAt: `${FIXTURE_SERVICE_DATE}T18:15:00+07:00`,
    pickupStartsAt: `${FIXTURE_SERVICE_DATE}T16:30:00+07:00`,
    pickupEndsAt: `${FIXTURE_SERVICE_DATE}T18:30:00+07:00`,
  },
];

const RESERVATIONS = [
  {
    id: "80000000-0000-4000-8000-000000000001",
    bag_id: "731dea10-0412-4481-a000-000000000001",
    bag_title: "Túi cơm nhà chiều muộn",
    store_id: "3a732110-0412-4481-a000-000000000001",
    store_name: "Bếp Mâm Nhỏ",
    store_address: "Nguyễn Thị Minh Khai, Quận 1",
    quantity: 1,
    unit_price: 49000,
    total_price: 49000,
    status: "confirmed",
    active_date: "2026-11-25",
    pickup_starts_at: "2026-11-25T18:00:00+07:00",
    pickup_ends_at: "2026-11-25T20:00:00+07:00",
    pickup_code: "CBT-4829",
    qr_url: `http://127.0.0.1:${LISTEN_PORT}/pickup/verify#tok_fixture_4829`,
    qr_expires_at: "2026-11-25T20:00:00+07:00",
    created_at: "2026-11-25T15:30:00+07:00",
  },
  {
    id: "80000000-0000-4000-8000-000000000002",
    bag_id: "731dea10-0412-4481-a000-000000000002",
    bag_title: "Túi bánh bơ mới nướng",
    store_id: "3a732110-0412-4481-a000-000000000002",
    store_name: "Lò Bánh Bơ Vàng",
    store_address: "Võ Văn Tần, Quận 3",
    quantity: 2,
    unit_price: 39000,
    total_price: 78000,
    status: "expired",
    active_date: "2026-11-24",
    pickup_starts_at: "2026-11-24T17:30:00+07:00",
    pickup_ends_at: "2026-11-24T19:30:00+07:00",
    pickup_code: null,
    qr_url: null,
    created_at: "2026-11-24T15:00:00+07:00",
  },
  {
    id: "80000000-0000-4000-8000-000000000003",
    bag_id: "731dea10-0412-4481-a000-000000000003",
    bag_title: "Túi cơm chay thanh đạm",
    store_id: "3a732110-0412-4481-a000-000000000003",
    store_name: "Cơm Chay An Lành",
    store_address: "Phan Xích Long, Phú Nhuận",
    quantity: 1,
    unit_price: 35000,
    total_price: 35000,
    status: "cancelled",
    active_date: "2026-11-23",
    pickup_starts_at: "2026-11-23T18:00:00+07:00",
    pickup_ends_at: "2026-11-23T19:30:00+07:00",
    pickup_code: null,
    qr_url: null,
    created_at: "2026-11-23T14:00:00+07:00",
  },
];

const REWARD_RESERVATION = {
  id: "80000000-0000-4000-8000-000000000099",
  bag_id: "731dea10-0412-4481-a000-000000000002",
  bag_title: "Túi bánh bơ mới nướng",
  store_id: "3a732110-0412-4481-a000-000000000002",
  store_name: "Lò Bánh Bơ Vàng",
  store_address: "Võ Văn Tần, Quận 3",
  customer_display_name: "Nguyễn An",
  quantity: 1,
  unit_price: 39000,
  total_price: 39000,
  reward_pricing: {
    grossVnd: 39000,
    discountVnd: 39000,
    customerPayableVnd: 0,
    fundingSource: "VNVH",
    partnerSettlementVnd: null,
  },
  status: "confirmed",
  active_date: "2099-11-25",
  pickup_starts_at: "2099-11-25T17:30:00+07:00",
  pickup_ends_at: "2099-11-25T19:30:00+07:00",
  pickup_code: "CBT-G0LDEN99",
  qr_url: `http://127.0.0.1:${LISTEN_PORT}/pickup/verify#tok_fixture_gold`,
  qr_expires_at: "2099-11-25T20:00:00+07:00",
  created_at: "2026-11-25T16:15:00+07:00",
  cancelled_at: null,
};

function buildFixtureLoyalty(mode) {
  const campaignId = "61100000-0000-4000-8000-000000000001";
  const cardId = "61400000-0000-4000-8000-000000000001";
  switch (mode) {
    case "provisional":
      return {
        campaignId,
        cardId,
        cycle: 1,
        stamps: 1,
        confirmedStamps: 1,
        pendingStamps: 1,
        displayedStamps: 2,
        stampsRequired: 3,
        cardRevision: 2,
        pendingSources: [{ sourceId: "61300000-0000-4000-8000-000000000001", slots: 1 }],
        lastProvisionalRevocationAt: null,
        earningOpen: true,
        confirmationPending: false,
        state: "earning",
        reward: null,
        updatedAt: "2026-11-25T18:10:00+07:00",
      };
    case "three_pending":
      return {
        campaignId,
        cardId,
        cycle: 1,
        stamps: 1,
        confirmedStamps: 1,
        pendingStamps: 2,
        displayedStamps: 3,
        stampsRequired: 3,
        cardRevision: 3,
        pendingSources: [
          { sourceId: "61300000-0000-4000-8000-000000000001", slots: 1 },
          { sourceId: "61300000-0000-4000-8000-000000000002", slots: 1 },
        ],
        lastProvisionalRevocationAt: null,
        earningOpen: true,
        confirmationPending: true,
        state: "earning",
        reward: null,
        updatedAt: "2026-11-25T18:20:00+07:00",
      };
    case "available":
      return {
        campaignId,
        cardId,
        cycle: 1,
        stamps: 3,
        confirmedStamps: 3,
        pendingStamps: 0,
        displayedStamps: 3,
        stampsRequired: 3,
        cardRevision: 4,
        pendingSources: [],
        lastProvisionalRevocationAt: null,
        earningOpen: true,
        confirmationPending: false,
        state: "complete",
        reward: { id: cardId, state: "available", maxListedPriceVnd: 39000 },
        updatedAt: "2026-11-25T18:30:00+07:00",
      };
    case "held":
      return {
        campaignId,
        cardId,
        cycle: 1,
        stamps: 3,
        confirmedStamps: 3,
        pendingStamps: 0,
        displayedStamps: 3,
        stampsRequired: 3,
        cardRevision: 5,
        pendingSources: [],
        lastProvisionalRevocationAt: null,
        earningOpen: true,
        confirmationPending: false,
        state: "complete",
        reward: { id: cardId, state: "held", maxListedPriceVnd: 39000 },
        updatedAt: "2026-11-25T18:35:00+07:00",
      };
    case "cycle2":
      return {
        campaignId,
        cardId: "61400000-0000-4000-8000-000000000002",
        cycle: 2,
        stamps: 0,
        confirmedStamps: 0,
        pendingStamps: 0,
        displayedStamps: 0,
        stampsRequired: 3,
        cardRevision: 0,
        pendingSources: [],
        lastProvisionalRevocationAt: null,
        earningOpen: true,
        confirmationPending: false,
        state: "earning",
        reward: null,
        updatedAt: "2026-11-25T19:00:00+07:00",
      };
    default:
      return {
        campaignId,
        cardId,
        cycle: 1,
        stamps: 0,
        confirmedStamps: 0,
        pendingStamps: 0,
        displayedStamps: 0,
        stampsRequired: 3,
        cardRevision: 0,
        pendingSources: [],
        lastProvisionalRevocationAt: null,
        earningOpen: true,
        confirmationPending: false,
        state: "earning",
        reward: null,
        updatedAt: "2026-11-25T17:00:00+07:00",
      };
  }
}

const ADMIN_ITEMS = [
  {
    id: "80000000-0000-4000-8000-000000000001",
    bagId: "731dea10-0412-4481-a000-000000000001",
    bagTitle: "Túi cơm nhà chiều muộn",
    storeId: "3a732110-0412-4481-a000-000000000001",
    storeName: "Bếp Mâm Nhỏ",
    pickupCode: "CBT-4829",
    pickupDate: "2026-11-25",
    pickupStartsAt: "2026-11-25T18:00:00+07:00",
    pickupEndsAt: "2026-11-25T20:00:00+07:00",
    createdAt: "2026-11-25T15:30:00+07:00",
    cancelledAt: null,
    quantity: 1,
    committedAmountVnd: 49000,
    reportedAt: "2026-11-25T18:22:00+07:00",
    status: "confirmed",
    reconciliationState: "pending",
    pickup: { state: "pending", revision: 0, recordedAt: null },
    payment: { state: "pending", revision: 0, recordedAt: null, collectedAmountVnd: null },
  },
  {
    id: "80000000-0000-4000-8000-000000000004",
    bagId: "731dea10-0412-4481-a000-000000000002",
    bagTitle: "Túi bánh bơ mới nướng",
    storeId: "3a732110-0412-4481-a000-000000000002",
    storeName: "Lò Bánh Bơ Vàng",
    pickupCode: "CBT-5910",
    pickupDate: "2026-11-25",
    pickupStartsAt: "2026-11-25T17:30:00+07:00",
    pickupEndsAt: "2026-11-25T19:30:00+07:00",
    createdAt: "2026-11-25T15:10:00+07:00",
    cancelledAt: null,
    quantity: 2,
    committedAmountVnd: 78000,
    reportedAt: "2026-11-25T18:05:00+07:00",
    status: "confirmed",
    reconciliationState: "completed",
    pickup: { state: "confirmed", revision: 1, recordedAt: "2026-11-25T18:15:00+07:00" },
    payment: { state: "reconciled", revision: 1, recordedAt: "2026-11-25T18:16:00+07:00", collectedAmountVnd: 78000 },
  },
];

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(body);
}

function readCookies(req) {
  const header = req.headers.cookie || "";
  return Object.fromEntries(
    header
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const idx = part.indexOf("=");
        return idx === -1 ? [part, ""] : [part.slice(0, idx), part.slice(idx + 1)];
      })
  );
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        resolve({});
      }
    });
  });
}

function formatVietnamOffsetIso(ms) {
  const vnMs = ms + 7 * 60 * 60 * 1000;
  return new Date(vnMs).toISOString().replace("Z", "+07:00");
}

function formatVietnamHHMM(ms) {
  return formatVietnamOffsetIso(ms).slice(11, 16);
}

function createInitialDemoState() {
  const isDemoMode = process.env.DEMO_ISOLATED === "1";
  const nowMs = Date.now();
  const bags = BAGS.map((b, index) => {
    if (!isDemoMode) return { ...b };
    // In interactive Demo Mode, keep bags open and reservable right now
    // with valid chronological ordering: opens < closes <= pickupStarts - 15m < pickupEnds.
    const resOpensMs = nowMs - 60 * 60 * 1000;
    const resClosesMs = nowMs + (2 + index * 0.5) * 60 * 60 * 1000;
    const pickupStartsMs = resClosesMs + 15 * 60 * 1000;
    const pickupEndsMs = pickupStartsMs + 2 * 60 * 60 * 1000;
    const serviceDate = formatVietnamOffsetIso(pickupStartsMs).slice(0, 10);
    return {
      ...b,
      active_date: serviceDate,
      opens_at: formatVietnamOffsetIso(pickupStartsMs),
      closes_at: formatVietnamOffsetIso(pickupEndsMs),
      pickup_window: `${formatVietnamHHMM(pickupStartsMs)}–${formatVietnamHHMM(pickupEndsMs)}`,
      reservationOpensAt: formatVietnamOffsetIso(resOpensMs),
      reservationClosesAt: formatVietnamOffsetIso(resClosesMs),
      pickupStartsAt: formatVietnamOffsetIso(pickupStartsMs),
      pickupEndsAt: formatVietnamOffsetIso(pickupEndsMs),
    };
  });

  return {
    bags,
    stores: STORES.map((s) => ({ ...s })),
    reservations: RESERVATIONS.map((r) => ({ ...r })),
    adminItems: ADMIN_ITEMS.map((item) => ({
      ...item,
      pickup: { ...item.pickup },
      payment: { ...item.payment },
    })),
    nextReservationSeq: 100,
  };
}

let demoState = createInitialDemoState();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://127.0.0.1:${LISTEN_PORT}`);
  const cookies = readCookies(req);
  const isAuthed = cookies.fixture_customer_auth === "1";

  if (url.pathname.startsWith("/api/")) {
    if (url.pathname === "/api/v2/demo/status" && req.method === "GET") {
      return sendJson(res, 200, {
        demoMode: true,
        isolated: true,
        listenPort: LISTEN_PORT,
        bagsCount: demoState.bags.length,
        reservationsCount: demoState.reservations.length,
      });
    }

    if (url.pathname === "/api/v2/demo/reset" && req.method === "POST") {
      demoState = createInitialDemoState();
      return sendJson(
        res,
        200,
        { ok: true, reset: true },
        {
          "Set-Cookie": [
            "fixture_loyalty_mode=0; Path=/; SameSite=Lax",
            "fixture_catalog_mode=; Path=/; Max-Age=0",
          ],
        }
      );
    }

    if (url.pathname === "/api/v2/catalog/stores" && req.method === "GET") {
      const id = url.searchParams.get("id");
      const items = id
        ? demoState.stores.filter((s) => s.id === id.toLowerCase())
        : demoState.stores;
      return sendJson(res, 200, { items, pagination: { limit: 50, offset: 0, returned: items.length } });
    }

    if (url.pathname === "/api/v2/catalog/bags" && req.method === "GET") {
      if (cookies.fixture_catalog_mode === "empty") {
        return sendJson(res, 200, { items: [], pagination: { limit: 50, offset: 0, returned: 0 } });
      }
      const id = url.searchParams.get("id");
      const storeId = url.searchParams.get("store_id");
      let items = demoState.bags;
      if (id) items = items.filter((b) => b.id === id.toLowerCase());
      if (storeId) items = items.filter((b) => b.store_id === storeId.toLowerCase());
      return sendJson(res, 200, { items, pagination: { limit: 50, offset: 0, returned: items.length } });
    }

    if (url.pathname === "/api/v2/auth/session" && req.method === "GET") {
      if (isAuthed) {
        return sendJson(res, 200, {
          authenticated: true,
          user: { id: "90000000-0000-4000-8000-000000000001", email: "khach@example.com" },
          capabilities: [],
          expiresAt: "2026-11-25T23:59:59+07:00",
          csrfToken: "csrf_fixture_token_1234567890",
        });
      }
      return sendJson(res, 200, {
        authenticated: false,
        user: null,
        capabilities: [],
        expiresAt: null,
        csrfToken: "csrf_fixture_token_1234567890",
      });
    }

    if (url.pathname === "/api/v2/auth/access" && req.method === "GET") {
      return sendJson(res, 200, { system: ["admin.operations"], stores: [] });
    }

    if (url.pathname === "/api/v2/auth/otp/start" && req.method === "POST") {
      return sendJson(res, 202, { ok: true });
    }

    if (url.pathname === "/api/v2/auth/otp/verify" && req.method === "POST") {
      const body = await readBody(req);
      if (body.code === "000000") {
        return sendJson(res, 401, { error: { code: "UNAUTHENTICATED" } });
      }
      return sendJson(
        res,
        200,
        {
          authenticated: true,
          user: { id: "90000000-0000-4000-8000-000000000001", email: body.email || "khach@example.com" },
          capabilities: [],
          expiresAt: "2026-11-25T23:59:59+07:00",
          csrfToken: "csrf_fixture_token_1234567890",
        },
        { "Set-Cookie": "fixture_customer_auth=1; Path=/; SameSite=Lax" }
      );
    }

    if (url.pathname === "/api/v2/auth/logout" && req.method === "POST") {
      return sendJson(
        res,
        200,
        { ok: true },
        { "Set-Cookie": "fixture_customer_auth=0; Path=/; Max-Age=0" }
      );
    }

    if (url.pathname === "/api/v2/me/profile") {
      if (!isAuthed) return sendJson(res, 401, { error: { code: "UNAUTHENTICATED" } });
      if (req.method === "PUT") {
        const body = await readBody(req);
        return sendJson(res, 200, {
          profile: {
            full_name: body.full_name || "Nguyễn An",
            contact_phone: body.contact_phone || "+84901234567",
          },
        });
      }
      return sendJson(res, 200, {
        profile: { full_name: "Nguyễn An", contact_phone: "0901234567" },
      });
    }

    if (url.pathname === "/api/v2/me/reservations" && req.method === "GET") {
      if (!isAuthed) return sendJson(res, 401, { error: { code: "UNAUTHENTICATED" } });
      const items =
        cookies.fixture_loyalty_mode === "held"
          ? [REWARD_RESERVATION, ...demoState.reservations]
          : demoState.reservations;
      return sendJson(res, 200, { ok: true, reservations: items });
    }

    const resCancelMatch = /^\/api\/v2\/me\/reservations\/([0-9a-f-]+)\/cancel$/i.exec(url.pathname);
    if (resCancelMatch && req.method === "POST") {
      if (!isAuthed) return sendJson(res, 401, { error: { code: "UNAUTHENTICATED" } });
      const targetId = resCancelMatch[1].toLowerCase();
      if (targetId === REWARD_RESERVATION.id) {
        const cancelledReward = {
          ...REWARD_RESERVATION,
          status: "cancelled",
          cancelled_at: new Date().toISOString(),
          pickup_code: null,
          qr_url: null,
        };
        return sendJson(
          res,
          200,
          { ok: true, reservation: cancelledReward },
          { "Set-Cookie": "fixture_loyalty_mode=available; Path=/; SameSite=Lax" }
        );
      }

      const idx = demoState.reservations.findIndex((r) => r.id === targetId);
      if (idx === -1) {
        return sendJson(res, 404, { error: { code: "RESERVATION_NOT_FOUND" } });
      }

      const existing = demoState.reservations[idx];
      if (existing.status === "cancelled") {
        // Idempotent: repeated cancellation must NOT restore stock twice
        return sendJson(res, 200, { ok: true, reservation: existing });
      }

      if (existing.status === "confirmed") {
        const bag = demoState.bags.find((b) => b.id === existing.bag_id);
        if (bag) bag.stock += existing.quantity || 1;
      }

      const cancelledAt = new Date().toISOString();
      const cancelled = {
        ...existing,
        status: "cancelled",
        cancelled_at: cancelledAt,
        pickup_code: null,
        qr_url: null,
      };
      demoState.reservations[idx] = cancelled;

      const adminIdx = demoState.adminItems.findIndex((a) => a.id === targetId);
      if (adminIdx !== -1) {
        demoState.adminItems[adminIdx] = {
          ...demoState.adminItems[adminIdx],
          status: "cancelled",
          cancelledAt,
        };
      }

      return sendJson(res, 200, { ok: true, reservation: cancelled });
    }

    const resDetailMatch = /^\/api\/v2\/me\/reservations\/([0-9a-f-]+)$/i.exec(url.pathname);
    if (resDetailMatch && req.method === "GET") {
      if (!isAuthed) return sendJson(res, 401, { error: { code: "UNAUTHENTICATED" } });
      const targetId = resDetailMatch[1].toLowerCase();
      const found =
        targetId === REWARD_RESERVATION.id
          ? REWARD_RESERVATION
          : demoState.reservations.find((r) => r.id === targetId);
      if (!found) return sendJson(res, 404, { error: { code: "RESERVATION_NOT_FOUND" } });
      return sendJson(res, 200, { ok: true, reservation: found });
    }

    if (url.pathname === "/api/v2/me/loyalty" && req.method === "GET") {
      if (!isAuthed) return sendJson(res, 401, { error: { code: "UNAUTHENTICATED" } });
      if (cookies.fixture_loyalty_mode === "disabled") {
        return sendJson(res, 404, { error: { code: "NOT_FOUND" } });
      }
      return sendJson(res, 200, buildFixtureLoyalty(cookies.fixture_loyalty_mode || "0"));
    }

    if (url.pathname === "/api/v2/me/loyalty/eligible-bags" && req.method === "GET") {
      if (!isAuthed) return sendJson(res, 401, { error: { code: "UNAUTHENTICATED" } });
      const eligible = BAGS.filter((b) => b.rescue_price <= 39000 && b.stock > 0).map((b) => {
        const store = STORES.find((s) => s.id === b.store_id);
        return {
          bagId: b.id,
          storeId: b.store_id,
          title: b.title,
          storeName: store?.name || "Cửa hàng đối tác",
          listedPriceVnd: b.rescue_price,
          stock: b.stock,
          reservationClosesAt: b.reservationClosesAt,
          pickupDay: b.active_date,
        };
      });
      return sendJson(res, 200, { items: eligible, nextCursor: null });
    }

    if (url.pathname === "/api/v2/me/loyalty/redeem" && req.method === "POST") {
      if (!isAuthed) return sendJson(res, 401, { error: { code: "UNAUTHENTICATED" } });
      return sendJson(
        res,
        201,
        { ok: true, replayed: false, reservation: REWARD_RESERVATION },
        { "Set-Cookie": "fixture_loyalty_mode=held; Path=/; SameSite=Lax" }
      );
    }

    if (url.pathname === "/api/v2/reservations" && req.method === "POST") {
      if (!isAuthed) return sendJson(res, 401, { error: { code: "UNAUTHENTICATED" } });
      const body = await readBody(req);
      const rawBagId =
        typeof body.bagId === "string"
          ? body.bagId.trim().toLowerCase()
          : typeof body.bag_id === "string"
            ? body.bag_id.trim().toLowerCase()
            : "";
      if (!rawBagId) {
        return sendJson(res, 400, { error: { code: "BAG_ID_REQUIRED" } });
      }
      const bag = demoState.bags.find((b) => b.id.toLowerCase() === rawBagId);
      if (!bag) {
        return sendJson(res, 404, { error: { code: "BAG_NOT_FOUND" } });
      }
      const rawQty = body.quantity ?? 1;
      if (typeof rawQty !== "number" || !Number.isInteger(rawQty) || rawQty < 1 || rawQty > 5) {
        return sendJson(res, 400, { error: { code: "INVALID_QUANTITY" } });
      }
      const qty = rawQty;
      if (bag.stock < qty) {
        return sendJson(res, 409, { error: { code: "OUT_OF_STOCK" } });
      }
      bag.stock -= qty;
      const store = demoState.stores.find((s) => s.id === bag.store_id);
      const seq = demoState.nextReservationSeq++;
      const pickupCode = `CBT-DEMO${seq}`;
      const created = {
        id: `80000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
        bag_id: bag.id,
        bag_title: bag.title,
        store_id: bag.store_id,
        store_name: store?.name || "Bếp Đối Tác Demo",
        store_address: store?.address || "TP. Hồ Chí Minh",
        quantity: qty,
        unit_price: bag.rescue_price,
        total_price: bag.rescue_price * qty,
        status: "confirmed",
        active_date: bag.active_date,
        pickup_starts_at: bag.pickupStartsAt,
        pickup_ends_at: bag.pickupEndsAt,
        pickup_code: pickupCode,
        qr_url: `http://127.0.0.1:${LISTEN_PORT}/pickup/verify#tok_demo_${seq}`,
        qr_expires_at: bag.pickupEndsAt,
        created_at: new Date().toISOString(),
      };
      demoState.reservations.unshift(created);
      demoState.adminItems.unshift({
        id: created.id,
        bagId: bag.id,
        bagTitle: bag.title,
        storeId: bag.store_id,
        storeName: created.store_name,
        pickupCode,
        pickupDate: bag.active_date,
        pickupStartsAt: bag.pickupStartsAt,
        pickupEndsAt: bag.pickupEndsAt,
        createdAt: created.created_at,
        cancelledAt: null,
        quantity: qty,
        committedAmountVnd: created.total_price,
        reportedAt: null,
        status: "confirmed",
        reconciliationState: "pending",
        pickup: { state: "pending", revision: 0, recordedAt: null },
        payment: { state: "pending", revision: 0, recordedAt: null, collectedAmountVnd: null },
      });
      return sendJson(res, 201, { ok: true, reservation: created });
    }

    if (url.pathname === "/api/v2/pickup/verify" && req.method === "POST") {
      const body = await readBody(req);
      if (body.pin === "000000") {
        return sendJson(res, 403, { error: { code: "PICKUP_VERIFICATION_FAILED" } });
      }
      const qty = cookies.fixture_pickup_qty === "2" ? 2 : 1;
      return sendJson(res, 200, {
        status: "eligible",
        quantity: qty,
        pickupStartsAt: "2026-11-25T18:00:00+07:00",
        pickupEndsAt: "2026-11-25T20:00:00+07:00",
        reportingDeadline: "2026-11-25T22:00:00+07:00",
        verifiedAt: "2026-11-25T18:10:00+07:00",
        reportedAt: null,
        reconciliationStatus: null,
        reportProof: "proof_fixture_token_123",
        reportProofExpiresAt: "2099-11-25T20:00:00+07:00",
      });
    }

    if (url.pathname === "/api/v2/pickup/reports" && req.method === "POST") {
      return sendJson(res, 201, {
        status: "reported",
        reportedAt: "2026-11-25T18:35:00+07:00",
        reconciliationStatus: "pending",
      });
    }

    if (url.pathname === "/api/v2/admin/stores" && req.method === "GET") {
      return sendJson(res, 200, {
        items: demoState.stores.map((s) => ({
          id: s.id,
          name: s.name,
          category: s.category,
          address: s.address,
          publicationState: "public",
        })),
      });
    }

    if (url.pathname === "/api/v2/admin/bags" && req.method === "GET") {
      return sendJson(res, 200, {
        items: demoState.bags.map((b) => ({
          id: b.id,
          storeId: b.store_id,
          title: b.title,
          rescuePriceVnd: b.rescue_price,
          originalPriceVnd: b.original_price,
          stock: b.stock,
          availability: b.availability,
          serviceDate: b.active_date,
          reservationOpensAt: b.reservationOpensAt,
          reservationClosesAt: b.reservationClosesAt,
          pickupStartsAt: b.pickupStartsAt,
          pickupEndsAt: b.pickupEndsAt,
        })),
      });
    }

    const adminBagStockMatch = /^\/api\/v2\/admin\/bags\/([0-9a-f-]+)\/stock$/i.exec(url.pathname);
    if (adminBagStockMatch && req.method === "POST") {
      const targetId = adminBagStockMatch[1].toLowerCase();
      const body = await readBody(req);
      const bag = demoState.bags.find((b) => b.id === targetId);
      if (!bag) return sendJson(res, 404, { error: { code: "BAG_NOT_FOUND" } });
      if (typeof body.stock === "number" && Number.isFinite(body.stock)) {
        bag.stock = Math.max(0, Math.floor(body.stock));
      } else if (typeof body.delta === "number" && Number.isFinite(body.delta)) {
        bag.stock = Math.max(0, bag.stock + Math.trunc(body.delta));
      }
      return sendJson(res, 200, { ok: true, id: bag.id, stock: bag.stock });
    }

    if (url.pathname === "/api/v2/admin/reservations" && req.method === "GET") {
      const adminRewardItem = {
        id: REWARD_RESERVATION.id,
        bagId: REWARD_RESERVATION.bag_id,
        bagTitle: `${REWARD_RESERVATION.bag_title} (Bữa tặng)`,
        storeId: REWARD_RESERVATION.store_id,
        storeName: REWARD_RESERVATION.store_name,
        pickupCode: REWARD_RESERVATION.pickup_code,
        pickupDate: REWARD_RESERVATION.active_date,
        pickupStartsAt: REWARD_RESERVATION.pickup_starts_at,
        pickupEndsAt: REWARD_RESERVATION.pickup_ends_at,
        createdAt: REWARD_RESERVATION.created_at,
        cancelledAt: null,
        quantity: 1,
        committedAmountVnd: 39000,
        reportedAt: null,
        status: "confirmed",
        reconciliationState: "pending",
        pickup: { state: "pending", revision: 0, recordedAt: null },
        payment: { state: "pending", revision: 0, recordedAt: null, collectedAmountVnd: null },
      };
      return sendJson(res, 200, {
        items: [adminRewardItem, ...demoState.adminItems],
        summary: {
          confirmedReservations: demoState.adminItems.filter((i) => i.status === "confirmed").length + 1,
          reservedQuantity: demoState.adminItems.reduce((sum, i) => sum + i.quantity, 0) + 1,
          pendingPickupReports: demoState.adminItems.filter((i) => i.pickup.state === "pending").length,
          officialPickupQuantity: demoState.adminItems.filter((i) => i.pickup.state === "confirmed").reduce((sum, i) => sum + i.quantity, 0),
          cancelledReservations: demoState.reservations.filter((r) => r.status === "cancelled").length,
          reconciledCollectedVnd: demoState.adminItems.reduce((sum, i) => sum + (i.payment.collectedAmountVnd || 0), 0),
        },
        pagination: { limit: 50, offset: 0 },
      });
    }

    const adminDetailMatch = /^\/api\/v2\/admin\/reservations\/([0-9a-f-]+)$/i.exec(url.pathname);
    if (adminDetailMatch && req.method === "GET") {
      const targetId = adminDetailMatch[1].toLowerCase();
      if (targetId === REWARD_RESERVATION.id) {
        return sendJson(res, 200, {
          reservation: {
            id: REWARD_RESERVATION.id,
            bagId: REWARD_RESERVATION.bag_id,
            bagTitle: REWARD_RESERVATION.bag_title,
            storeId: REWARD_RESERVATION.store_id,
            storeName: REWARD_RESERVATION.store_name,
            pickupCode: REWARD_RESERVATION.pickup_code,
            pickupDate: REWARD_RESERVATION.active_date,
            pickupStartsAt: REWARD_RESERVATION.pickup_starts_at,
            pickupEndsAt: REWARD_RESERVATION.pickup_ends_at,
            createdAt: REWARD_RESERVATION.created_at,
            cancelledAt: null,
            quantity: 1,
            committedAmountVnd: 39000,
            reportedAt: null,
            status: "confirmed",
            reconciliationState: "pending",
            pickup: { state: "pending", revision: 0, recordedAt: null },
            payment: { state: "pending", revision: 0, recordedAt: null, collectedAmountVnd: null },
          },
          history: [],
          rewardPricing: REWARD_RESERVATION.reward_pricing,
        });
      }
      const found = demoState.adminItems.find((r) => r.id === targetId) || demoState.adminItems[0];
      return sendJson(res, 200, { reservation: found, history: [] });
    }

    // Fail closed on any unknown /api/* route so demo never falls through to Vite/SSR or external backends
    return sendJson(res, 404, {
      error: {
        code: "DEMO_API_ROUTE_NOT_FOUND",
        message: "Unknown API route in isolated local demo mode",
      },
    });
  }

  // Proxy everything else to Vite dev server
  const proxyReq = http.request({
    hostname: TARGET_HOST,
    port: TARGET_PORT,
    path: req.url,
    method: req.method,
    headers: { ...req.headers, host: `${TARGET_HOST}:${TARGET_PORT}` },
  });

  const cleanupHttp = () => {
    if (!proxyReq.destroyed) proxyReq.destroy();
  };

  req.on("aborted", cleanupHttp);
  req.on("error", (err) => {
    logUnexpectedProxyError("http req", err);
    cleanupHttp();
    if (!res.destroyed && !res.writableEnded) res.destroy();
  });
  res.on("close", () => {
    if (!res.writableEnded) cleanupHttp();
  });
  res.on("error", (err) => {
    logUnexpectedProxyError("http res", err);
    cleanupHttp();
  });

  proxyReq.on("response", (proxyRes) => {
    if (res.destroyed || res.writableEnded || res.headersSent) {
      proxyRes.destroy();
      return;
    }
    proxyRes.on("error", (err) => {
      logUnexpectedProxyError("http proxyRes", err);
      if (!res.destroyed && !res.writableEnded) res.destroy();
    });
    res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
    proxyRes.pipe(res);
  });

  proxyReq.on("error", (err) => {
    logUnexpectedProxyError("http proxyReq", err);
    if (!res.headersSent && !res.writableEnded && !res.destroyed) {
      res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
      res.end("Vite upstream unavailable");
    } else if (!res.destroyed && !res.writableEnded) {
      res.destroy();
    }
  });

  req.pipe(proxyReq);
});

server.on("clientError", (err, socket) => {
  logUnexpectedProxyError("clientError", err);
  if (!isExpectedDisconnectError(err) && socket.writable && !socket.destroyed) {
    socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
  } else if (!socket.destroyed) {
    socket.destroy();
  }
});

server.on("upgrade", (req, socket, head) => {
  const proxyReq = http.request({
    hostname: TARGET_HOST,
    port: TARGET_PORT,
    path: req.url,
    method: req.method,
    headers: { ...req.headers, host: `${TARGET_HOST}:${TARGET_PORT}` },
  });

  let proxySocketRef = null;
  let cleaned = false;
  const cleanupUpgrade = () => {
    if (cleaned) return;
    cleaned = true;
    if (!proxyReq.destroyed) proxyReq.destroy();
    if (proxySocketRef && !proxySocketRef.destroyed) proxySocketRef.destroy();
    if (!socket.destroyed) socket.destroy();
  };

  req.on("error", (err) => {
    logUnexpectedProxyError("ws req", err);
    cleanupUpgrade();
  });
  socket.on("error", (err) => {
    logUnexpectedProxyError("ws client socket", err);
    cleanupUpgrade();
  });
  socket.on("close", cleanupUpgrade);

  proxyReq.on("upgrade", (proxyRes, proxySocket, proxyHead) => {
    proxySocketRef = proxySocket;
    proxySocket.on("error", (err) => {
      logUnexpectedProxyError("ws upstream socket", err);
      cleanupUpgrade();
    });
    proxySocket.on("close", cleanupUpgrade);
    proxySocket.on("end", () => {
      if (!socket.destroyed) socket.end();
    });
    socket.on("end", () => {
      if (!proxySocket.destroyed) proxySocket.end();
    });

    if (socket.destroyed || !socket.writable) {
      cleanupUpgrade();
      return;
    }

    socket.write("HTTP/1.1 101 Switching Protocols\r\n");
    for (const [k, v] of Object.entries(proxyRes.headers)) {
      if (Array.isArray(v)) {
        for (const item of v) socket.write(`${k}: ${item}\r\n`);
      } else if (v !== undefined) {
        socket.write(`${k}: ${v}\r\n`);
      }
    }
    socket.write("\r\n");
    if (proxyHead.length) socket.write(proxyHead);
    proxySocket.pipe(socket);
    socket.pipe(proxySocket);
  });

  proxyReq.on("response", (proxyRes) => {
    proxyRes.destroy();
    cleanupUpgrade();
  });

  proxyReq.on("error", (err) => {
    logUnexpectedProxyError("ws proxyReq", err);
    cleanupUpgrade();
  });

  proxyReq.end(head);
});

server.listen(LISTEN_PORT, "127.0.0.1", () => {
  console.log(`Fixture proxy listening on http://127.0.0.1:${LISTEN_PORT} -> http://127.0.0.1:${TARGET_PORT}`);
});
