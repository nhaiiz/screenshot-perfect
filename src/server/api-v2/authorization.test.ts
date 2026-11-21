import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAuthAdapter, type VerifiedIdentity } from "./auth";
import {
  authorize,
  orderFulfillmentRequirement,
  type AccessSnapshot,
  type AuthorizationRequirement,
} from "./authorization";
import {
  createAuthorizationRepository,
  type AuthorizationRepository,
} from "./authorization-repository";
import type { ApiConfig } from "./config";
import type { Transport } from "./transport";

const userA = "a0000000-0000-4000-8000-000000000001";
const userB = "b0000000-0000-4000-8000-000000000002";
const storeA = "a1111111-1111-4111-8111-111111111111";
const storeB = "b2222222-2222-4222-8222-222222222222";
const config: ApiConfig = {
  environment: "development",
  appOrigin: "https://app.example.test",
  supabaseUrl: "https://auth.example.test",
  publicKey: "synthetic-public-key",
  sessionKey: "unused-by-this-test",
};

async function verifyFixture(subject: string): Promise<VerifiedIdentity> {
  const transport = vi.fn<Transport>().mockResolvedValue(
    new Response(
      JSON.stringify({
        id: subject,
        is_anonymous: false,
        user_metadata: { role: "owner", storeId: storeA },
        app_metadata: { role: "admin", capability: "finance.reconcile" },
      }),
    ),
  );
  const identity = await createAuthAdapter(config, transport, () => 0).user(
    "synthetic-access-token",
  );
  expect(transport.mock.calls[0]?.[0]).toBe("https://auth.example.test/auth/v1/user");
  return identity;
}

const empty = (subject = userA): AccessSnapshot => ({
  version: 1,
  subject,
  stores: [],
  system: [],
});
const owner = { storeId: storeA, role: "owner", status: "active" } as const;
const staff = { storeId: storeB, role: "staff", status: "active" } as const;
const admin = { capability: "admin.operations", status: "active" } as const;
const finance = { capability: "finance.reconcile", status: "active" } as const;
const ownInventory = { scope: "store", storeId: storeA, action: "inventory.manage" } as const;
const adminOnly = { scope: "system", capability: "admin.operations" } as const;
const financeOnly = { scope: "system", capability: "finance.reconcile" } as const;

function fakeRepository(snapshot: unknown) {
  const readOwnAccess = vi
    .fn<AuthorizationRepository["readOwnAccess"]>()
    .mockResolvedValue(snapshot);
  return { readOwnAccess } satisfies AuthorizationRepository;
}

function deferredLookup() {
  let resolve!: (value: unknown) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<unknown>((accept, decline) => {
    resolve = accept;
    reject = decline;
  });
  const repo = fakeRepository(null);
  repo.readOwnAccess.mockReturnValue(promise);
  return { repo, resolve, reject };
}

describe("offline authorization foundation", () => {
  let identity: VerifiedIdentity;
  let signal: AbortSignal;
  beforeEach(async () => {
    identity = await verifyFixture(userA);
    signal = new AbortController().signal;
  });

  it("gives a customer with no grants no privileged access, even with provider metadata", async () => {
    const repo = fakeRepository(empty());
    for (const requirement of [ownInventory, adminOnly, financeOnly]) {
      expect(await authorize(identity, requirement, signal, repo)).toBe("forbidden");
    }
    expect(JSON.parse(JSON.stringify(identity))).toEqual({ id: userA });
  });

  it("keeps owner access in the granted store after normalizing UUID case", async () => {
    const repo = fakeRepository({ ...empty(), stores: [owner] });
    expect(
      await authorize(identity, { ...ownInventory, storeId: storeA.toUpperCase() }, signal, repo),
    ).toBe("allowed");
    expect(await authorize(identity, { ...ownInventory, storeId: storeB }, signal, repo)).toBe(
      "forbidden",
    );
  });

  it("checks the role for the selected store when the user owns A and works at B", async () => {
    const repo = fakeRepository({ ...empty(), stores: [owner, staff] });
    expect(await authorize(identity, ownInventory, signal, repo)).toBe("allowed");
    expect(
      await authorize(
        identity,
        { scope: "store", storeId: storeB, action: "operations.read" },
        signal,
        repo,
      ),
    ).toBe("allowed");
    for (const action of ["inventory.manage", "bags.configure", "dashboard.read"] as const) {
      expect(
        await authorize(identity, { scope: "store", storeId: storeB, action }, signal, repo),
      ).toBe("forbidden");
    }
  });

  it.each([owner, staff])(
    "allows $role to fulfill orders only in their own store",
    async (grant) => {
      const repo = fakeRepository({ ...empty(), stores: [grant] });
      const otherStore = grant.storeId === storeA ? storeB : storeA;
      expect(
        await authorize(identity, orderFulfillmentRequirement(grant.storeId), signal, repo),
      ).toBe("allowed");
      expect(await authorize(identity, orderFulfillmentRequirement(otherStore), signal, repo)).toBe(
        "forbidden",
      );
    },
  );

  it("keeps staff out of finance and admin even when able to fulfill", async () => {
    const repo = fakeRepository({ ...empty(), stores: [staff] });
    for (const requirement of [financeOnly, adminOnly]) {
      expect(await authorize(identity, requirement, signal, repo)).toBe("forbidden");
    }
    expect(
      await authorize(
        identity,
        orderFulfillmentRequirement(storeB),
        signal,
        fakeRepository({ ...empty(), stores: [{ ...staff, status: "revoked" }] }),
      ),
    ).toBe("forbidden");
  });

  it("does not reuse the RPC adapter for even the same user from a different request", async () => {
    const transport = vi.fn<Transport>();
    const repo = createAuthorizationRepository(
      config,
      transport,
      identity,
      "synthetic-access-token",
    );
    await expect(repo.readOwnAccess(await verifyFixture(userA), signal)).rejects.toThrow(
      "AUTHORIZATION_UNAVAILABLE",
    );
    expect(transport).not.toHaveBeenCalled();
  });

  it.each([
    { grant: admin, allowed: adminOnly, denied: financeOnly },
    { grant: finance, allowed: financeOnly, denied: adminOnly },
  ])(
    "keeps $grant.capability separate from other system and store grants",
    async ({ grant, allowed, denied }) => {
      const repo = fakeRepository({ ...empty(), system: [grant] });
      expect(await authorize(identity, allowed, signal, repo)).toBe("allowed");
      expect(await authorize(identity, denied, signal, repo)).toBe("forbidden");
      expect(await authorize(identity, ownInventory, signal, repo)).toBe("forbidden");
    },
  );

  it("denies revoked store and system grants", async () => {
    const repo = fakeRepository({
      ...empty(),
      stores: [{ ...owner, status: "revoked" }],
      system: [{ ...admin, status: "revoked" }],
    });
    expect(await authorize(identity, ownInventory, signal, repo)).toBe("forbidden");
    expect(await authorize(identity, adminOnly, signal, repo)).toBe("forbidden");
  });

  it.each([
    ["missing snapshot", undefined],
    ["missing system list", { version: 1, subject: userA, stores: [owner] }],
    ["different subject", { ...empty(userB), stores: [owner] }],
    ["unknown version", { ...empty(), version: 2, stores: [owner] }],
    ["invalid UUID", { ...empty(), stores: [owner, { ...staff, storeId: "bad" }] }],
    ["unknown role", { ...empty(), stores: [owner, { ...staff, role: "admin" }] }],
    ["unknown status", { ...empty(), stores: [owner, { ...staff, status: "pending" }] }],
    ["missing status", { ...empty(), stores: [{ storeId: storeA, role: "owner" }] }],
    [
      "unknown capability",
      { ...empty(), stores: [owner], system: [{ ...admin, capability: "admin.*" }] },
    ],
    ["extra claim", { ...empty(), stores: [owner], role: "owner" }],
    [
      "duplicate store",
      {
        ...empty(),
        stores: [owner, { ...staff, storeId: storeA.toUpperCase(), status: "revoked" }],
      },
    ],
    [
      "duplicate capability",
      { ...empty(), stores: [owner], system: [admin, { ...admin, status: "revoked" }] },
    ],
    [
      "oversized store list",
      {
        ...empty(),
        stores: Array.from({ length: 101 }, (_, i) => ({
          ...owner,
          storeId: `10000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
        })),
      },
    ],
  ])("rejects the entire snapshot for %s", async (_name, snapshot) => {
    expect(await authorize(identity, ownInventory, signal, fakeRepository(snapshot))).toBe(
      "unavailable",
    );
  });

  it.each([
    { ...ownInventory, action: "pickup.confirm" },
    { ...ownInventory, role: "owner" },
    { ...ownInventory, storeId: "bad" },
    { ...adminOnly, capability: "finance.payout" },
    { ...adminOnly, scope: "global" },
    { ...adminOnly, storeId: storeA },
  ])(
    "rejects malformed or unsupported requirements before calling the source %#",
    async (requirement) => {
      const repo = fakeRepository({ ...empty(), stores: [owner], system: [admin] });
      expect(await authorize(identity, requirement as AuthorizationRequirement, signal, repo)).toBe(
        "forbidden",
      );
      expect(repo.readOwnAccess).not.toHaveBeenCalled();
    },
  );

  it("rejects a request-supplied identity and grants before calling the source", async () => {
    const repo = fakeRepository({ ...empty(), stores: [owner] });
    const claimed = { id: userA, role: "owner", stores: [owner], system: [admin] };
    for (const input of [
      claimed,
      { ...identity, id: userB },
      JSON.parse(JSON.stringify(identity)),
    ]) {
      expect(await authorize(input as VerifiedIdentity, ownInventory, signal, repo)).toBe(
        "forbidden",
      );
    }
    expect(repo.readOwnAccess).not.toHaveBeenCalled();
  });

  it("fails closed with no configured source or a rejected lookup", async () => {
    expect(await authorize(identity, ownInventory, signal)).toBe("unavailable");
    const repo = fakeRepository(null);
    repo.readOwnAccess.mockRejectedValueOnce(new Error("synthetic provider detail"));
    expect(await authorize(identity, ownInventory, signal, repo)).toBe("unavailable");
  });

  it("re-reads grants after a revocation with the same verified identity", async () => {
    const repo = fakeRepository({ ...empty(), stores: [{ ...owner, status: "revoked" }] });
    repo.readOwnAccess.mockResolvedValueOnce({ ...empty(), stores: [owner] });
    expect(await authorize(identity, ownInventory, signal, repo)).toBe("allowed");
    expect(await authorize(identity, ownInventory, signal, repo)).toBe("forbidden");
    expect(repo.readOwnAccess).toHaveBeenCalledTimes(2);
    expect(repo.readOwnAccess.mock.calls.map(([caller]) => caller)).toEqual([identity, identity]);
  });

  it("keeps simultaneous lookups isolated by verified subject", async () => {
    const other = await verifyFixture(userB);
    const repo = fakeRepository(null);
    repo.readOwnAccess.mockImplementation(async ({ id }) =>
      id === userA ? { ...empty(), stores: [owner] } : empty(userB),
    );
    expect(
      await Promise.all([
        authorize(identity, ownInventory, signal, repo),
        authorize(other, ownInventory, signal, repo),
      ]),
    ).toEqual(["allowed", "forbidden"]);
  });

  it("denies aborted lookups before calling the source and before using its result", async () => {
    const abort = new AbortController();
    const repo = fakeRepository(null);
    repo.readOwnAccess.mockImplementationOnce(async () => {
      abort.abort();
      return { ...empty(), stores: [owner] };
    });
    expect(await authorize(identity, ownInventory, abort.signal, repo)).toBe("unavailable");
    expect(await authorize(identity, ownInventory, abort.signal, repo)).toBe("unavailable");
    expect(repo.readOwnAccess).toHaveBeenCalledTimes(1);
  });

  describe("bounded grant lookup", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("returns promptly after caller abort even when the repository never settles", async () => {
      const { repo } = deferredLookup();
      const caller = new AbortController();
      const pending = authorize(identity, ownInventory, caller.signal, repo);
      await vi.advanceTimersByTimeAsync(0);
      const lookupSignal = repo.readOwnAccess.mock.calls[0]?.[1];
      if (!lookupSignal) throw new Error("MISSING_LOOKUP_SIGNAL");
      const removeListener = vi.spyOn(lookupSignal, "removeEventListener");
      caller.abort();
      expect(await pending).toBe("unavailable");
      expect(lookupSignal.aborted).toBe(true);
      expect(removeListener).toHaveBeenCalledWith("abort", expect.any(Function));
      expect(vi.getTimerCount()).toBe(0);
    });

    it("enforces the eight-second deadline for a lookup that never settles", async () => {
      const { repo } = deferredLookup();
      const settled = vi.fn();
      const pending = authorize(identity, ownInventory, signal, repo).then((decision) => {
        settled(decision);
        return decision;
      });
      await vi.advanceTimersByTimeAsync(7999);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(await pending).toBe("unavailable");
      expect(repo.readOwnAccess.mock.calls[0]?.[1].aborted).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    });

    it.each(["caller abort", "deadline"] as const)(
      "ignores a late grant after %s",
      async (stop) => {
        const { repo, resolve } = deferredLookup();
        const caller = new AbortController();
        const pending = authorize(identity, ownInventory, caller.signal, repo);
        await vi.advanceTimersByTimeAsync(0);
        if (stop === "caller abort") caller.abort();
        else await vi.advanceTimersByTimeAsync(8000);
        const decision = await pending;
        expect(decision).toBe("unavailable");
        const inspect = vi.fn(Reflect.getPrototypeOf);
        resolve(new Proxy({ ...empty(), stores: [owner] }, { getPrototypeOf: inspect }));
        await vi.advanceTimersByTimeAsync(0);
        expect(inspect).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
      },
    );

    it("handles rejection after the deadline result has already returned", async () => {
      const { repo, reject } = deferredLookup();
      const pending = authorize(identity, ownInventory, signal, repo);
      await vi.advanceTimersByTimeAsync(8000);
      expect(await pending).toBe("unavailable");
      reject(new Error("synthetic late repository failure"));
      await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("preserves an allowed decision and removes the listener before deadline", async () => {
      const { repo, resolve } = deferredLookup();
      const pending = authorize(identity, ownInventory, signal, repo);
      await vi.advanceTimersByTimeAsync(7999);
      const lookupSignal = repo.readOwnAccess.mock.calls[0]?.[1];
      if (!lookupSignal) throw new Error("MISSING_LOOKUP_SIGNAL");
      const removeListener = vi.spyOn(lookupSignal, "removeEventListener");
      resolve({ ...empty(), stores: [owner] });
      expect(await pending).toBe("allowed");
      expect(removeListener).toHaveBeenCalledWith("abort", expect.any(Function));
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe("own fields at the authorization boundary", () => {
    it.each([
      [
        "snapshot",
        Object.assign(Object.create({ version: 1 }), {
          subject: userA,
          stores: [owner],
          system: [],
        }),
      ],
      [
        "membership",
        {
          ...empty(),
          stores: [
            Object.assign(Object.create({ role: "owner" }), {
              storeId: storeA,
              status: "active",
            }),
          ],
        },
      ],
      [
        "system grant",
        {
          ...empty(),
          system: [
            Object.assign(Object.create({ status: "active" }), {
              capability: "admin.operations",
            }),
          ],
        },
      ],
    ])("rejects an inherited required field in %s", async (_name, snapshot) => {
      const requirement = _name === "system grant" ? adminOnly : ownInventory;
      expect(await authorize(identity, requirement, signal, fakeRepository(snapshot))).toBe(
        "unavailable",
      );
    });

    it("rejects an inherited required field in a requirement before lookup", async () => {
      const requirement = Object.assign(Object.create({ action: "inventory.manage" }), {
        scope: "store",
        storeId: storeA,
      }) as AuthorizationRequirement;
      const repo = fakeRepository({ ...empty(), stores: [owner] });
      expect(await authorize(identity, requirement, signal, repo)).toBe("forbidden");
      expect(repo.readOwnAccess).not.toHaveBeenCalled();
    });

    it("does not evaluate accessor fields in grants", async () => {
      const getRole = vi.fn(() => "owner");
      const grant = Object.defineProperty({ storeId: storeA, status: "active" }, "role", {
        enumerable: true,
        get: getRole,
      });
      const repo = fakeRepository({ ...empty(), stores: [grant] });
      expect(await authorize(identity, ownInventory, signal, repo)).toBe("unavailable");
      expect(getRole).not.toHaveBeenCalled();
    });

    it("rejects a sparse grant list", async () => {
      const stores = [owner];
      stores.length = 2;
      expect(
        await authorize(identity, ownInventory, signal, fakeRepository({ ...empty(), stores })),
      ).toBe("unavailable");
    });

    it("accepts normal parsed JSON for snapshots and requirements", async () => {
      const repo = fakeRepository(
        JSON.parse(JSON.stringify({ ...empty(), stores: [owner], system: [admin] })),
      );
      for (const requirement of [ownInventory, adminOnly]) {
        expect(
          await authorize(identity, JSON.parse(JSON.stringify(requirement)), signal, repo),
        ).toBe("allowed");
      }
    });
  });
});
