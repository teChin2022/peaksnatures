import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { createSupabaseMock, type SupabaseMockOptions } from "../../../../../test/helpers/supabase";
import { makeRequest, readJson, uniqueIp } from "../../../../../test/helpers/request";

const h = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn(),
  createServiceRoleClient: vi.fn(),
  isAdmin: vi.fn(),
  logEvent: vi.fn(),
  notifyAdminsNewHostRegistration: vi.fn(),
  afterCallbacks: [] as Array<() => unknown>,
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: h.createServerSupabaseClient,
  createServiceRoleClient: h.createServiceRoleClient,
}));
vi.mock("@/lib/history-log", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/history-log")>()),
  logEvent: h.logEvent,
}));
vi.mock("@/lib/admin", () => ({ isAdmin: h.isAdmin }));
vi.mock("@/lib/notifications", () => ({
  notifyAdminsNewHostRegistration: h.notifyAdminsNewHostRegistration,
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (cb: () => unknown) => {
    h.afterCallbacks.push(cb);
  },
}));

let emailSeq = 0;
const freshEmail = () => `host${++emailSeq}@example.com`;

const verify = async (email: string, ip = uniqueIp()) =>
  readJson(await POST(makeRequest("/api/auth/verify-otp", { body: { email, password: "pw", otp: "000000" }, ip })));

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.afterCallbacks.length = 0;
  h.logEvent.mockReset().mockResolvedValue(undefined);
  h.isAdmin.mockReset().mockResolvedValue(false);
  h.notifyAdminsNewHostRegistration.mockReset().mockResolvedValue(undefined);
  // No OTP row matches: every try is a wrong code.
  h.createServiceRoleClient.mockReturnValue(createSupabaseMock({ tables: { login_otps: { data: null } } }));
});

describe("POST /api/auth/verify-otp: guessing the code", () => {
  // F-11: there was no limit at all, so a 6-digit code could be walked.
  it("stops a sixth try at one email's code, even from new addresses each time", async () => {
    const email = freshEmail();

    for (let i = 0; i < 5; i++) {
      expect((await verify(email)).status).toBe(401);
    }
    expect((await verify(email)).status).toBe(429);
  });

  it("treats the email the same whatever its case or spaces", async () => {
    const email = freshEmail();

    for (let i = 0; i < 5; i++) await verify(email);

    expect((await verify(` ${email.toUpperCase()} `)).status).toBe(429);
  });

  it("does not let one email's lockout touch another's", async () => {
    const locked = freshEmail();
    for (let i = 0; i < 6; i++) await verify(locked);

    expect((await verify(freshEmail())).status).toBe(401);
  });

  it("stops one address trying many emails", async () => {
    const ip = uniqueIp();
    for (let i = 0; i < 20; i++) {
      expect((await verify(freshEmail(), ip)).status).toBe(401);
    }
    expect((await verify(freshEmail(), ip)).status).toBe(429);
  });
});

describe("POST /api/auth/verify-otp: a refused sign-in after a right code", () => {
  it("answers INVALID_CREDENTIALS, not Supabase's own message", async () => {
    h.createServiceRoleClient.mockReturnValue(
      createSupabaseMock({ tables: { login_otps: { data: { id: "otp-1", expires_at: "2999-01-01T00:00:00Z" } } } }),
    );
    h.createServerSupabaseClient.mockResolvedValue({
      auth: { signInWithPassword: vi.fn(async () => ({ error: { message: "Invalid login credentials" } })) },
    });

    await expect(verify(freshEmail())).resolves.toEqual({ status: 401, body: { error: "INVALID_CREDENTIALS" } });
  });
});

describe("POST /api/auth/verify-otp: the login audit entry", () => {
  const signedIn = (access: { host?: unknown; staff?: unknown; admin: boolean }) => {
    h.createServiceRoleClient.mockReturnValue(
      createSupabaseMock({
        tables: {
          login_otps: [{ data: { id: "otp-1", expires_at: "2999-01-01T00:00:00Z" } }, {}],
          hosts: { data: access.host ?? null },
          host_staff: { data: access.staff ?? null },
          platform_admins: { data: access.admin ? { id: "admin-1" } : null },
        },
      }),
    );
    h.createServerSupabaseClient.mockResolvedValue({
      auth: { signInWithPassword: vi.fn(async () => ({ data: { user: { id: "user-9" } }, error: null })) },
    });
    h.isAdmin.mockResolvedValue(access.admin);
  };
  const loggedEvents = async () => {
    for (const cb of h.afterCallbacks.splice(0)) await cb();
    return h.logEvent.mock.calls.map(([p]) => (p as { eventType: string }).eventType);
  };

  it("records HOST_LOGIN for a host owner", async () => {
    signedIn({ host: { id: "host-1" }, admin: false });
    expect((await verify(freshEmail())).status).toBe(200);
    expect(await loggedEvents()).toEqual(["HOST_LOGIN"]);
  });

  it("records HOST_LOGIN for a staff login", async () => {
    signedIn({ staff: { host_id: "host-1" }, admin: false });
    await verify(freshEmail());
    expect(await loggedEvents()).toEqual(["HOST_LOGIN"]);
  });

  // The admin sign-in used to read as a host login in the audit trail;
  // /api/admin/auth/verify records ADMIN_LOGIN for it instead.
  it("records no HOST_LOGIN for a platform admin who is not a host", async () => {
    signedIn({ admin: true });
    expect((await verify(freshEmail())).status).toBe(200);
    expect(await loggedEvents()).toEqual([]);
  });

  it("still records HOST_LOGIN for an admin who also owns a host", async () => {
    signedIn({ host: { id: "host-1" }, admin: true });
    await verify(freshEmail());
    expect(await loggedEvents()).toEqual(["HOST_LOGIN"]);
  });
});

// The confirmation link, opened in another browser, confirms the email but
// cannot sign in there, so the callback never made the host row. The owner then
// signed in here to a dashboard that only ever failed, and no admin heard of them.
describe("POST /api/auth/verify-otp: an owner with no host record yet", () => {
  const OTP_ROWS = [{ data: { id: "otp-1", expires_at: "2999-01-01T00:00:00Z" } }, {}];
  const signIn = async (tables: NonNullable<SupabaseMockOptions["tables"]>) => {
    const db = createSupabaseMock({ tables: { login_otps: OTP_ROWS, ...tables } });
    h.createServiceRoleClient.mockReturnValue(db);
    h.createServerSupabaseClient.mockResolvedValue({
      auth: {
        signInWithPassword: vi.fn(async () => ({
          data: { user: { id: "user-9", email: "somchai@example.com", user_metadata: { name: "Somchai", phone: "0812345678" } } },
          error: null,
        })),
      },
    });
    const { status } = await verify(freshEmail());
    for (const cb of h.afterCallbacks.splice(0)) await cb();
    const inserted = db.calls
      .filter((c) => c.table === "hosts")
      .flatMap((c) => (c.builder.insert as ReturnType<typeof vi.fn>).mock.calls.map(([row]) => row));
    return { status, inserted };
  };

  it("creates it, waiting for approval, and tells the admins", async () => {
    const { status, inserted } = await signIn({ hosts: [{ data: null }, {}] });

    expect(status).toBe(200);
    expect(inserted).toEqual([
      expect.objectContaining({ user_id: "user-9", name: "Somchai", email: "somchai@example.com", phone: "0812345678", status: "pending" }),
    ]);
    expect(h.notifyAdminsNewHostRegistration).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["an owner who has one", { hosts: { data: { id: "host-1" } } }],
    ["a staff login", { host_staff: { data: { id: "staff-1" } } }],
    ["a platform admin", { platform_admins: { data: { id: "admin-1" } } }],
    // Unread is not "none": a stray row would split the login from its real role.
    ["a login whose host lookup fails", { hosts: { error: { message: "timeout" } } }],
    ["a login whose staff lookup fails", { host_staff: { error: { message: "timeout" } } }],
    ["a login whose admin lookup fails", { platform_admins: { error: { message: "timeout" } } }],
  ])("creates nothing for %s, and still signs them in", async (_, tables) => {
    const { status, inserted } = await signIn(tables);

    expect(status).toBe(200);
    expect(inserted).toEqual([]);
    expect(h.notifyAdminsNewHostRegistration).not.toHaveBeenCalled();
  });

  it("still signs in when the record cannot be saved, and tells no admin", async () => {
    const { status } = await signIn({ hosts: [{ data: null }, { error: { message: "insert failed" } }] });

    expect(status).toBe(200);
    expect(h.notifyAdminsNewHostRegistration).not.toHaveBeenCalled();
  });
});
