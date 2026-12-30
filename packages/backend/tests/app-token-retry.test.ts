// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
// Die echten Klassen aus der installierten Version der App, damit ein Update von Convex oder Clerk hier auffällt
import { AuthenticationManager } from "../../../apps/mobile/node_modules/convex/dist/esm/browser/sync/authentication_manager.js";
import { LocalSyncState } from "../../../apps/mobile/node_modules/convex/dist/esm/browser/sync/local_state.js";
import { BaseConvexClient } from "../../../apps/mobile/node_modules/convex/dist/esm/browser/sync/client.js";
import { ClerkAPIResponseError, ClerkOfflineError, ClerkRuntimeError } from "../../../apps/mobile/node_modules/@clerk/shared/dist/error.js";
import { getTokenWithRetry, isRejection, type TokenSource } from "../../../apps/mobile/src/lib/tokenRetry";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** So meldet clerk-js in React Native eine fehlende Verbindung (fapiClient). */
const networkError = () => new Error('ClerkJS: Network error at "https://clerk.example.org" - TypeError: Network request failed. Please try again.');
const apiError = (status: number, code = "x") => new ClerkAPIResponseError("abgelehnt", { data: [{ code, message: "x" }], status });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** Clerk und Netz zum Umschalten. Wie das echte getToken gibt es offline erst nach 2,5 Minuten auf. */
function fakeClerk({ giveUpAfter = 2.5 * MINUTE }: { giveUpAfter?: number } = {}) {
  let count = 0;
  const state = { online: true, session: "s1" as string | null, error: null as unknown, tokens: 0 };
  const source: TokenSource = {
    sessionId: () => state.session,
    getToken: () => {
      count++;
      const session = state.session;
      if (state.error) return Promise.reject(state.error);
      if (!session) return Promise.resolve(null);
      if (state.online) return Promise.resolve(jwt(session, ++state.tokens));
      return new Promise((_, reject) => setTimeout(() => reject(networkError()), giveUpAfter));
    },
    isOnline: () => Promise.resolve(state.online),
  };
  return { state, source, calls: () => count };
}

const jwt = (session: string, n: number) => {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const iat = Math.floor(Date.now() / 1000);
  return `${part({ alg: "x" })}.${part({ iat, exp: iat + 60, session, n })}.s`;
};
const sessionOf = (token: string | null | undefined) => token && JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).session;

describe("Netzfehler oder Ablehnung", () => {
  test("Ablehnungen von Clerk sind endgültig", () => {
    for (const status of [400, 401, 403, 404, 422]) expect(isRejection(apiError(status))).toBe(true);
  });
  test("fehlende Verbindung, überlastete und kaputte Server nicht", () => {
    const errors = [networkError(), new ClerkRuntimeError("x", { code: "network_error" }), new ClerkOfflineError("x"), apiError(429), apiError(500), apiError(503), undefined, "x"];
    for (const error of errors) expect(isRejection(error)).toBe(false);
  });
});

describe("Token holen", () => {
  test("mit Verbindung genau ein Aufruf und keine Verzögerung", async () => {
    const { source, calls } = fakeClerk();
    expect(sessionOf(await getTokenWithRetry(source, { template: "convex", skipCache: true }))).toBe("s1");
    expect(calls()).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  test("gibt offline nicht auf und ist nach der Rückkehr in wenigen Sekunden da, auch während Clerk noch wartet", async () => {
    const { state, source } = fakeClerk();
    state.online = false;
    let token: string | null | undefined;
    void getTokenWithRetry(source, {}).then((t) => (token = t));
    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    expect(token).toBeUndefined();
    state.online = true;
    await vi.advanceTimersByTimeAsync(6 * SECOND);
    expect(sessionOf(token)).toBe("s1");
    // Der noch offene Aufruf von Clerk darf auslaufen, eigene Timer bleiben keine
    await vi.advanceTimersByTimeAsync(3 * MINUTE);
    expect(vi.getTimerCount()).toBe(0);
  });

  test("wachsende Pausen, wenn das Netz da ist, aber Clerk nicht antwortet", async () => {
    const { state, source, calls } = fakeClerk();
    state.error = apiError(503);
    void getTokenWithRetry(source, {});
    await vi.advanceTimersByTimeAsync(MINUTE);
    const first = calls();
    expect(first).toBeGreaterThan(3);
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(calls() - first).toBeLessThanOrEqual(21);
    state.error = null;
    await vi.advanceTimersByTimeAsync(31 * SECOND);
    expect(vi.getTimerCount()).toBe(0);
  });

  test("Ablehnung kommt sofort durch", async () => {
    for (const error of [apiError(401), apiError(403, "user_banned"), apiError(404)]) {
      const { state, source, calls } = fakeClerk();
      state.error = error;
      expect(await getTokenWithRetry(source, {})).toBeNull();
      expect(calls()).toBe(1);
    }
  });

  test("Sitzung beendet, während offline gewartet wird: kein Token", async () => {
    const { state, source } = fakeClerk();
    state.online = false;
    let token: string | null | undefined;
    void getTokenWithRetry(source, {}).then((t) => (token = t));
    await vi.advanceTimersByTimeAsync(10 * SECOND);
    state.session = null;
    await vi.advanceTimersByTimeAsync(6 * SECOND);
    expect(token).toBeNull();
  });

  test("anderer Account: weder das alte noch das neue Token für die alte Anfrage", async () => {
    const { state, source } = fakeClerk();
    let answer!: (token: string) => void;
    source.getToken = () => new Promise((resolve) => (answer = resolve));
    const result = getTokenWithRetry(source, {});
    state.session = "s2";
    answer(jwt("s1", 1));
    expect(await result).toBeNull();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(vi.getTimerCount()).toBe(0);
  });
});

/** Der echte AuthenticationManager mit echtem Zustand; der Test spielt den Server. */
function connect(fetchToken: () => Promise<string | null>) {
  const sync = new LocalSyncState();
  const sent: string[] = [];
  const reported: boolean[] = [];
  const none = () => {};
  const manager = new AuthenticationManager(
    sync,
    {
      authenticate: (token: string) => { sent.push(token); return sync.setAuth(token).baseVersion; },
      stopSocket: async () => {}, tryRestartSocket: none, pauseSocket: none, resumeSocket: none,
      clearAuth: () => void sync.clearAuth(),
    },
    { refreshTokenLeewaySeconds: 10, logger: { logVerbose: none, log: none, warn: none, error: none } as never, initialAuthTokenReuse: false },
  );
  const confirm = () => manager.onTransition({ startVersion: { identity: 0 }, endVersion: { identity: 1_000_000 }, clientClockSkew: 0 } as never);
  void manager.setConfig(fetchToken, (ok: boolean) => void reported.push(ok));
  return { manager, sync, sent, reported, confirm };
}
/** Angemeldet mit frischem Token, die nächste Erneuerung ist geplant. */
async function signedIn(clerk: ReturnType<typeof fakeClerk>, fetchToken: () => Promise<string | null>) {
  const convex = connect(fetchToken);
  await vi.advanceTimersByTimeAsync(50);
  convex.confirm();
  await vi.advanceTimersByTimeAsync(50);
  convex.confirm();
  // Convex meldet jede bestätigte Erneuerung noch einmal, wichtig ist nur der letzte Stand
  expect(convex.reported.at(-1)).toBe(true);
  convex.reported.length = 0;
  return convex;
}

describe("mit dem AuthenticationManager von Convex", () => {
  /** Wie ConvexProviderWithClerk: Jeder Fehler wird zu null. */
  const plain = (source: TokenSource) => () => source.getToken({}).catch(() => null);

  test("Ursache: Ohne Wiederholung gilt man nach einigen Minuten offline als abgemeldet und bleibt es", async () => {
    const clerk = fakeClerk();
    const convex = await signedIn(clerk, plain(clerk.source));
    clerk.state.online = false;
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(convex.reported).toEqual([false]);
    clerk.state.online = true;
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(convex.reported).toEqual([false]);
  });

  test("mit Wiederholung bleibt man 30 Minuten offline angemeldet und bekommt danach ein neues Token", async () => {
    const clerk = fakeClerk();
    const convex = await signedIn(clerk, () => getTokenWithRetry(clerk.source, {}));
    const before = convex.sent.length;
    clerk.state.online = false;
    await vi.advanceTimersByTimeAsync(30 * MINUTE);
    expect(convex.reported).toEqual([]);
    expect(convex.sync.hasAuth()).toBe(true);
    clerk.state.online = true;
    await vi.advanceTimersByTimeAsync(6 * SECOND);
    expect(convex.sent.length).toBe(before + 1);
    expect(convex.reported).toEqual([]);
  });

  test("der Server lehnt das abgelaufene Token nach der Rückkehr ab: neues Token statt Abmeldung", async () => {
    const clerk = fakeClerk();
    const convex = await signedIn(clerk, () => getTokenWithRetry(clerk.source, {}));
    clerk.state.online = false;
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    clerk.state.online = true;
    convex.manager.onAuthError({ type: "AuthError", error: "expired", baseVersion: 1_000_000, authUpdateAttempted: false } as never);
    await vi.advanceTimersByTimeAsync(6 * SECOND);
    convex.confirm();
    expect(convex.reported).not.toContain(false);
    expect(sessionOf(convex.sent.at(-1))).toBe("s1");
  });

  test("beendete Sitzung meldet sofort ab", async () => {
    const clerk = fakeClerk();
    const convex = await signedIn(clerk, () => getTokenWithRetry(clerk.source, {}));
    clerk.state.error = apiError(401);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(convex.reported).toEqual([false]);
    expect(convex.sync.hasAuth()).toBe(false);
  });

  test("Abmelden offline und neuer Account: Das alte Token erreicht Convex nicht mehr", async () => {
    const clerk = fakeClerk();
    const convex = await signedIn(clerk, () => getTokenWithRetry(clerk.source, {}));
    clerk.state.online = false;
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    convex.manager.stop();
    convex.sync.clearAuth();
    const before = convex.sent.length;
    clerk.state.session = "s2";
    clerk.state.online = true;
    void convex.manager.setConfig(() => getTokenWithRetry(clerk.source, {}), () => {});
    await vi.advanceTimersByTimeAsync(3 * MINUTE);
    const later = convex.sent.slice(before);
    expect(later.length).toBeGreaterThan(0);
    expect(later.every((token) => sessionOf(token) === "s2")).toBe(true);
  });

  test("Start ohne Verbindung zu Clerk: wartet und meldet sich an, sobald sie da ist", async () => {
    const clerk = fakeClerk();
    clerk.state.online = false;
    const convex = connect(() => getTokenWithRetry(clerk.source, {}));
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(convex.reported).toEqual([]);
    clerk.state.online = true;
    await vi.advanceTimersByTimeAsync(6 * SECOND);
    convex.confirm();
    expect(convex.reported).toEqual([true]);
  });
});

/** Kleiner Server für den ganzen Convex-Client: prüft den Ablauf des Tokens und führt Mutationen nur angemeldet aus. */
function fakeServer() {
  const state = { online: true, saved: [] as string[], refused: 0 };
  const sockets = new Set<FakeSocket>();
  class FakeSocket {
    onopen?: () => void;
    onclose?: (event: { code: number; reason: string }) => void;
    onmessage?: (event: { data: string }) => void;
    onerror?: (event: object) => void;
    identity = 0;
    version = { querySet: 0, identity: 0, ts: 0 };
    expires: number | null = null;
    session: string | null = null;
    constructor() {
      setTimeout(() => (state.online ? (sockets.add(this), this.onopen?.()) : this.drop()), 10);
    }
    drop(reason = "") {
      sockets.delete(this);
      this.onclose?.({ code: 1006, reason });
    }
    close() {
      sockets.delete(this);
      setTimeout(() => this.onclose?.({ code: 1000, reason: "" }), 1);
    }
    reply(message: object) {
      setTimeout(() => sockets.has(this) && this.onmessage?.({ data: JSON.stringify(message) }), 5);
    }
    /** `before` geht wie beim echten Server vor dem neuen Stand hinaus. */
    transition(change: { querySet?: number; identity?: number }, before?: (ts: string) => object) {
      const ts = (value: number) => Buffer.from(new BigUint64Array([BigInt(value)]).buffer).toString("base64");
      const start = this.version;
      this.version = { ...start, ...change, ts: ++clock };
      if (before) this.reply(before(ts(clock)));
      this.reply({ type: "Transition", startVersion: { ...start, ts: ts(start.ts) }, endVersion: { ...this.version, ts: ts(this.version.ts) }, modifications: [] });
    }
    send(data: string) {
      const message = JSON.parse(data);
      if (message.type === "ModifyQuerySet") this.transition({ querySet: message.newVersion });
      if (message.type === "Authenticate") {
        const claims = message.tokenType === "User" ? JSON.parse(Buffer.from(message.value.split(".")[1], "base64url").toString()) : null;
        if (claims && claims.exp * 1000 < Date.now()) {
          this.expires = 0;
          return this.reply({ type: "AuthError", error: "expired", baseVersion: message.baseVersion, authUpdateAttempted: true });
        }
        this.expires = claims && claims.exp * 1000;
        this.session = claims?.session ?? null;
        this.transition({ identity: message.baseVersion + 1 });
      }
      if (message.type === "Mutation") {
        if (this.expires === 0) return; // Nach einem AuthError führt der Server auf dieser Verbindung nichts mehr aus
        if (!this.session) {
          state.refused++;
          return this.reply({ type: "MutationResponse", requestId: message.requestId, success: false, result: "Nicht angemeldet", logLines: [] });
        }
        state.saved.push(this.session);
        this.transition({}, (ts) => ({ type: "MutationResponse", requestId: message.requestId, success: true, result: 1, ts, logLines: [] }));
      }
    }
  }
  let clock = 1;
  return { state, FakeSocket, goOffline: () => { state.online = false; for (const socket of [...sockets]) socket.drop(); } };
}

describe("Speichern ohne Verbindung mit dem ganzen Convex-Client", () => {
  /** Speichert nach einer Minute offline und kommt nach `minutes` zurück. */
  async function saveOffline(minutes: number, retry: boolean) {
    const clerk = fakeClerk();
    const server = fakeServer();
    const reported: boolean[] = [];
    const client = new BaseConvexClient("https://example.invalid", () => {}, {
      webSocketConstructor: server.FakeSocket as never, unsavedChangesWarning: false, logger: false,
    });
    client.setAuth(() => (retry ? getTokenWithRetry(clerk.source, {}) : clerk.source.getToken({}).catch(() => null)), (ok: boolean) => void reported.push(ok));
    await vi.advanceTimersByTimeAsync(5 * SECOND);
    expect(reported.at(-1)).toBe(true);
    reported.length = 0;
    server.goOffline();
    clerk.state.online = false;
    await vi.advanceTimersByTimeAsync(MINUTE);
    let outcome = "offen";
    client.mutation("affiliate_billing/mutations:saveMine", {}).then(() => (outcome = "gespeichert"), () => (outcome = "abgelehnt"));
    await vi.advanceTimersByTimeAsync(minutes * MINUTE);
    server.state.online = clerk.state.online = true;
    await vi.advanceTimersByTimeAsync(40 * SECOND);
    void client.close();
    return { outcome, reported, server: server.state };
  }

  test("ohne Wiederholung wird das wartende Speichern abgelehnt", async () => {
    const { outcome, reported } = await saveOffline(10, false);
    expect(outcome).toBe("abgelehnt");
    expect(reported).toContain(false);
  });

  test("mit Wiederholung wird genau einmal gespeichert, auch nach langer Zeit", async () => {
    for (const minutes of [0.1, 2, 10, 60]) {
      const { outcome, reported, server } = await saveOffline(minutes, true);
      expect({ minutes, outcome, saved: server.saved, refused: server.refused }).toEqual({ minutes, outcome: "gespeichert", saved: ["s1"], refused: 0 });
      expect(reported).not.toContain(false);
    }
  });
});
