// tests/events/reservations-tray-connect.test.js
// The listing card's tray offers Connect Google whenever a line can only be
// booked once the member connects, and stops saying so once they have.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createReservationsHandler } from "../../src/events/reservations.js";
import { buildCatalog } from "../../src/lib/reservation-catalog.js";
import { LIST_PAGE_ACTION, TRAY_CONNECT_ACTION } from "../../src/lib/reservation-listing.js";

const SETS = [{ label: "Tech Set 1", category: "tech", backend: "rms", calendarId: "t1" }];
const CATALOG = buildCatalog({ rooms: false, kitchen: false, rms: SETS });
const NOW = new Date("2026-10-20T16:00:00Z");
const URL = "https://hooks.slack/actions/r1";
const MEMBER_CLIENTS = { calendarClient: { id: "member" } };
const NOT_CONNECTED = "You haven't connected your Google account yet.";

function makeRms() {
  return {
    backend: "rms", link: "https://rms",
    findConflicts: vi.fn().mockResolvedValue([]),
    listReservations: vi.fn().mockResolvedValue({ reservations: [], errors: [] }),
    // Like the real adapter with bot booking off.
    checkDates: vi.fn(async ({ dates, clients }) => Object.fromEntries(dates.map((d) => [d, clients
      ? { conflicts: [], unavailable: null }
      : { conflicts: [], unavailable: NOT_CONNECTED, needsConnect: true }]))),
    book: vi.fn(), cancel: vi.fn(),
  };
}

function makeConnect(status) {
  return {
    authStore: {
      createPending: vi.fn().mockResolvedValue({ pendingId: "P1", nonce: "NONCE" }),
      getPending: vi.fn(),
      deletePending: vi.fn().mockResolvedValue(),
      markRevoked: vi.fn(),
    },
    memberGoogle: {
      clientsFor: vi.fn().mockResolvedValue(status === "active" ? { status, clients: MEMBER_CLIENTS } : { status }),
      forget: vi.fn(), revoke: vi.fn(),
    },
    consentUrl: vi.fn(({ state }) => `https://accounts.google.com/auth?state=${state}`),
  };
}

function makeTrayStore(tray) {
  let row = { version: 1, ...tray };
  return {
    getTray: vi.fn(async () => structuredClone(row)),
    putTray: vi.fn(async (u, t, { expectVersion }) => {
      if (row.version !== expectVersion) return false;
      row = structuredClone({ ...t, version: expectVersion + 1 });
      return true;
    }),
    deleteTray: vi.fn(),
  };
}

const line = { id: "L1", item: "Tech Set 1", date: "2026-10-24", start: 600, end: 720, title: null, appliances: {}, repeat: null, onlyDates: null, progress: {} };
const press = (action) => ({
  type: "block_actions", user: { id: "U9" }, channel: { id: "CRES" },
  container: { type: "message", message_ts: "300.1", channel_id: "CRES", is_ephemeral: true },
  response_url: URL, actions: [action], state: { values: {} },
});
const elements = (m) => m.blocks.flatMap((b) => [...(b.elements || []), ...(b.accessory ? [b.accessory] : [])]);

describe("Connect Google on the tray", () => {
  let client, fetchSpy, rms;
  beforeEach(() => {
    client = {
      chat: { postMessage: vi.fn(), postEphemeral: vi.fn().mockResolvedValue({ ok: true }), update: vi.fn() },
      users: { info: vi.fn().mockResolvedValue({ user: { real_name: "Jon", profile: { email: "jon@acts2.network" } } }), lookupByEmail: vi.fn() },
    };
    fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true });
    rms = makeRms();
    return () => fetchSpy.mockRestore();
  });
  const handler = (status) => {
    const connect = makeConnect(status);
    const h = createReservationsHandler({
      llm: {}, adapters: { rms }, catalog: CATALOG, channelId: "CRES", now: () => NOW,
      connect, trayStore: makeTrayStore({ lines: [line], view: { q: "", c: "all", p: 0 }, editing: null, running: null }),
    });
    return { h, connect };
  };
  const card = () => JSON.parse(fetchSpy.mock.calls.at(-1)[1].body);

  it("shows the button with the note when the member isn't connected (even with an untitled line)", async () => {
    const { h } = handler("none");
    await h.handleCardAction({ payload: press({ action_id: LIST_PAGE_ACTION, value: "0" }), client });
    const m = card();
    expect(JSON.stringify(m.blocks)).toContain(NOT_CONNECTED);
    expect(elements(m).find((e) => e.action_id === TRAY_CONNECT_ACTION)).toMatchObject({ text: { text: "Connect Google" } });
  });

  it("checks as the member and drops the note and button once connected", async () => {
    const { h } = handler("active");
    await h.handleCardAction({ payload: press({ action_id: LIST_PAGE_ACTION, value: "0" }), client });
    const m = card();
    expect(JSON.stringify(m.blocks)).not.toContain(NOT_CONNECTED);
    expect(elements(m).some((e) => e.action_id === TRAY_CONNECT_ACTION)).toBe(false);
    expect(rms.checkDates).toHaveBeenCalledWith(expect.objectContaining({ clients: MEMBER_CLIENTS }));
  });

  it("a press posts the connect prompt privately, with a connect-only pending row", async () => {
    const { h, connect } = handler("none");
    await h.handleCardAction({ payload: press({ action_id: TRAY_CONNECT_ACTION, value: "connect" }), client });
    expect(connect.authStore.createPending).toHaveBeenCalledWith(expect.objectContaining({
      slackUserId: "U9", slackEmail: "jon@acts2.network", request: { kind: "connect", user: "U9", channel: "CRES" },
    }));
    const posted = client.chat.postEphemeral.mock.calls.at(-1)[0];
    expect(posted).toMatchObject({ channel: "CRES", user: "U9" });
    const button = elements(posted).find((e) => e.url);
    expect(button).toMatchObject({ text: { text: "Connect Google" }, url: "https://accounts.google.com/auth?state=NONCE" });
  });

  it("a press when already connected just says so", async () => {
    const { h, connect } = handler("active");
    await h.handleCardAction({ payload: press({ action_id: TRAY_CONNECT_ACTION, value: "connect" }), client });
    expect(connect.authStore.createPending).not.toHaveBeenCalled();
    expect(client.chat.postEphemeral.mock.calls.at(-1)[0].text).toContain("is connected");
  });

  it("after connecting, books nothing and confirms privately when the prompt wasn't pressed", async () => {
    const { h, connect } = handler("none");
    connect.authStore.getPending.mockResolvedValue({ slackUserId: "U9", channel: "CRES", request: { kind: "connect", user: "U9", channel: "CRES" } });
    await h.resume({ pendingId: "P1", client });
    expect(connect.authStore.deletePending).toHaveBeenCalledWith("P1");
    expect(rms.book).not.toHaveBeenCalled();
    expect(client.chat.postEphemeral.mock.calls.at(-1)[0]).toMatchObject({ user: "U9", channel: "CRES" });
    expect(client.chat.postEphemeral.mock.calls.at(-1)[0].text).toContain("Reserve all");
  });
});
