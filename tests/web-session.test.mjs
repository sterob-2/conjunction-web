import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
    ARENA_ENTRY_KEYS, CODE_RAN_OUT, Failure, NOT_LINKED, WAITING, checkSignInCode, isPassing, makeSignInCode, RESULTS_PAGE_KEY, STORAGE_KEY, WEB_AUDIENCES, WEB_SESSION_SECONDS,
    arenaNamesIn, endsTheSession, forgetSession, keepSession, readArenaNames, readResultsPage, refreshAccess,
    renewSession, restoreSession, signInWithGoogle,
} from "../assets/js/web-session.js";
import { memoryStorage, unityAt } from "./unity-fake.mjs";

const NOW = Date.UTC(2026, 10, 24, 9, 0, 0);
const A_DAY = 24 * 60 * 60 * 1000;
const THIRTY_DAYS = 30 * A_DAY;
const unity = routes => unityAt(routes, NOW);

const SIGNED_IN_WITH_GOOGLE = {
    method: "POST", path: "/external-token/google.com",
    answer: { userId: "player-1", idToken: "full-access", sessionToken: "full-session", expiresIn: 3599 },
};
const CHILD_SESSION = {
    method: "POST", path: "/session-token",
    answer: { userId: "player-1", idToken: "web-access", sessionToken: "web-session", expiresIn: 3599 },
};

function entry(slot, arenaName) {
    return { week: "2026-W47", entry_id: `e${slot}`, slot, arena_name: arenaName, internal_build: false, snapshot: {} };
}

test("signInWithGoogle asks Unity to sign in only, so an unlinked Google account never makes a player", async () => {
    const { net, calls } = unity([SIGNED_IN_WITH_GOOGLE, CHILD_SESSION]);
    await signInWithGoogle("google-id-token", net);
    assert.deepEqual(calls[0].body, { idProvider: "google.com", token: "google-id-token", signInOnly: true });
});

test("signInWithGoogle swaps the first session for a child scoped to Cloud Save and Cloud Code for 30 days", async () => {
    const { net, calls } = unity([SIGNED_IN_WITH_GOOGLE, CHILD_SESSION]);
    const outcome = await signInWithGoogle("google-id-token", net);
    assert.deepEqual(calls[1].body, { sessionToken: "full-session", audiences: ["cloud-save", "cloud-code"], ttlSeconds: 2592000 });
    assert.equal(outcome.status, "signedIn");
    assert.deepEqual(outcome.session,
        { playerId: "player-1", sessionToken: "web-session", endsAt: NOW + THIRTY_DAYS, accessToken: "web-access" });
});

test("the website session lives 30 days, not a year", () => {
    assert.equal(WEB_SESSION_SECONDS, 30 * 24 * 3600);
    assert.ok(WEB_SESSION_SECONDS < 365 * 24 * 3600);
    assert.deepEqual([...WEB_AUDIENCES], ["cloud-save", "cloud-code"]);
});

test("signInWithGoogle keeps nothing of the first session in what it hands back", async () => {
    const { net } = unity([SIGNED_IN_WITH_GOOGLE, CHILD_SESSION]);
    const outcome = await signInWithGoogle("google-id-token", net);
    assert.doesNotMatch(JSON.stringify(outcome), /full-session|full-access/);
});

test("a Google account no account is linked to comes back as not linked", async () => {
    const { net, calls } = unity([{ method: "POST", path: "/external-token/google.com", status: 404,
        answer: { status: 404, title: "RESOURCE_NOT_FOUND", detail: "player not found" } }]);
    assert.equal(await signInWithGoogle("google-id-token", net), NOT_LINKED);
    assert.equal(calls.length, 1);
});

test("a project without Unity's Google provider is a set-up failure, never an unlinked account", async () => {
    const { net } = unity([{ method: "POST", path: "/external-token/google.com", status: 404,
        answer: { status: 404, title: "RESOURCE_NOT_FOUND", detail: "id provider not found" } }]);
    const outcome = await signInWithGoogle("google-id-token", net);
    assert.equal(outcome.status, "failed");
    assert.equal(outcome.failure, Failure.NOT_SET_UP);
});

test("no answer from Unity is told as unreachable", async () => {
    const { net } = unity([{ method: "POST", path: "/external-token/google.com", unreached: true }]);
    assert.equal((await signInWithGoogle("google-id-token", net)).failure, Failure.UNREACHABLE);
});

test("an answer cut off on its way is told as unreachable", async () => {
    const cutOff = { ok: true, status: 200, text: async () => { throw new TypeError("network error"); } };
    const net = { fetch: async () => cutOff, now: () => NOW };
    assert.equal((await signInWithGoogle("google-id-token", net)).failure, Failure.UNREACHABLE);
});

test("an answer whose body is no JSON object is refused, not a crash", async () => {
    const net = { fetch: async () => new Response("null", { status: 400 }), now: () => NOW };
    const outcome = await signInWithGoogle("google-id-token", net);
    assert.equal(outcome.failure, Failure.REFUSED);
    assert.equal(outcome.answer.detail, "null");
});

test("a busy Unity is told as busy", async () => {
    for (const status of [429, 503]) {
        const { net } = unity([{ method: "POST", path: "/external-token/google.com", status, answer: { status } }]);
        assert.equal((await signInWithGoogle("google-id-token", net)).failure, Failure.BUSY);
    }
});

test("a Google token Unity refuses is refused, and nothing is signed in", async () => {
    const { net, calls } = unity([{ method: "POST", path: "/external-token/google.com", status: 401,
        answer: { status: 401, title: "PERMISSION_DENIED", detail: "invalid audience" } }]);
    const outcome = await signInWithGoogle("google-id-token", net);
    assert.equal(outcome.failure, Failure.REFUSED);
    assert.equal(calls.length, 1);
});

test("a refused swap signs nothing in", async () => {
    const { net } = unity([SIGNED_IN_WITH_GOOGLE, { method: "POST", path: "/session-token", status: 400,
        answer: { status: 400, title: "INVALID_PARAMETERS" } }]);
    const outcome = await signInWithGoogle("google-id-token", net);
    assert.equal(outcome.status, "failed");
    assert.equal(outcome.failure, Failure.REFUSED);
});

test("refreshAccess presents only the kept child session and keeps its end date", async () => {
    const kept = { playerId: "player-1", sessionToken: "web-session", endsAt: NOW + 1000 };
    const { net, calls } = unity([{ ...CHILD_SESSION, answer: { ...CHILD_SESSION.answer, idToken: "web-access-2" } }]);
    const outcome = await refreshAccess(kept, net);
    assert.deepEqual(calls[0].body, { sessionToken: "web-session" });
    assert.equal(outcome.session.accessToken, "web-access-2");
    assert.equal(outcome.session.endsAt, NOW + 1000);
});

test("only a failed refresh that reached Unity ends the kept session", () => {
    assert.equal(endsTheSession(Failure.UNREACHABLE), false);
    assert.equal(endsTheSession(Failure.BUSY), false);
    assert.equal(endsTheSession(Failure.RAN_OUT), true);
    assert.equal(endsTheSession(Failure.REFUSED), true);
    assert.equal(endsTheSession(Failure.NOT_SET_UP), true);
    assert.equal(endsTheSession(Failure.MISSING), false);
});

test("a session Unity says ran out is told as ran out", async () => {
    const kept = { playerId: "player-1", sessionToken: "web-session", endsAt: NOW + 1000 };
    const { net } = unity([{ method: "POST", path: "/session-token", status: 401,
        answer: { status: 401, title: "INVALID_SESSION_TOKEN", detail: "The session token has expired." } }]);
    assert.equal((await refreshAccess(kept, net)).failure, Failure.RAN_OUT);
});

test("a session past its end date is not presented to Unity at all", async () => {
    const kept = { playerId: "player-1", sessionToken: "web-session", endsAt: NOW };
    const { net, calls } = unity([CHILD_SESSION]);
    assert.equal((await refreshAccess(kept, net)).failure, Failure.RAN_OUT);
    assert.equal(calls.length, 0);
});

test("readArenaNames reads the player's arena entries with the website's access", async () => {
    const session = { playerId: "player-1", sessionToken: "web-session", endsAt: NOW + THIRTY_DAYS, accessToken: "web-access" };
    const { net, calls } = unity([{ method: "GET", path: "/players/player-1/items",
        answer: { results: [{ key: "arenaEntry2", value: entry(2, "Grimwald") }] } }]);
    const read = await readArenaNames(session, net);
    assert.deepEqual(read, { ok: true, names: [{ arenaName: "Grimwald", slot: 2, track: "Arena" }] });
    assert.equal(calls[0].headers.Authorization, "Bearer web-access");
    for (const key of ARENA_ENTRY_KEYS) assert.match(calls[0].url, new RegExp(`keys=${key}(&|$)`));
});

test("arenaNamesIn lists each track's entries in slot order and skips values the game never writes", () => {
    const names = arenaNamesIn([
        { key: "arenaTestEntry1", value: entry(1, "Ash") },
        { key: "arenaEntry3", value: entry(3, "  Brann  ") },
        { key: "arenaEntry1", value: entry(1, "Cora") },
        { key: "arenaEntry2", value: { arena_name: 7 } },
        { key: "arenaWeek", value: "2026-W47" },
    ]);
    assert.deepEqual(names, [
        { arenaName: "Cora", slot: 1, track: "Arena" },
        { arenaName: "Brann", slot: 3, track: "Arena" },
        { arenaName: "Ash", slot: 1, track: "Test arena" },
    ]);
});

test("keepSession stores the child session and its end, never an access token", () => {
    const storage = memoryStorage();
    keepSession(storage, { playerId: "player-1", sessionToken: "web-session", endsAt: NOW + THIRTY_DAYS, accessToken: "web-access" });
    assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEY)),
        { playerId: "player-1", sessionToken: "web-session", endsAt: NOW + THIRTY_DAYS });
});

test("restoreSession hands back a kept session before its end", () => {
    const kept = { playerId: "player-1", sessionToken: "web-session", endsAt: NOW + 1 };
    const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify(kept) });
    assert.deepEqual(restoreSession(storage, NOW), kept);
});

test("a signed-in session is restored on day 29 of a later visit and refused on day 31, kept on the device", async () => {
    const { net } = unity([SIGNED_IN_WITH_GOOGLE, CHILD_SESSION]);
    const storage = memoryStorage();
    keepSession(storage, (await signInWithGoogle("google-id-token", net)).session);
    assert.equal(restoreSession(storage, NOW + 29 * A_DAY)?.playerId, "player-1");
    assert.equal(restoreSession(storage, NOW + 31 * A_DAY), undefined);
    assert.equal(storage.getItem(STORAGE_KEY), null);
});

test("a refresh on day 29 does not extend the session beyond its 30 days", async () => {
    const { net } = unityAt([{ method: "POST", path: "/session-token", answer: { sessionToken: "web-session", idToken: "web-access-2" } }],
        NOW + 29 * A_DAY);
    const refreshed = await refreshAccess({ playerId: "player-1", sessionToken: "web-session", endsAt: NOW + THIRTY_DAYS }, net);
    assert.equal(refreshed.session.endsAt, NOW + THIRTY_DAYS);
});

test("restoreSession drops a session at its end", () => {
    const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ playerId: "p", sessionToken: "s", endsAt: NOW }) });
    assert.equal(restoreSession(storage, NOW), undefined);
    assert.equal(storage.getItem(STORAGE_KEY), null);
});

test("restoreSession drops what this page never wrote", () => {
    for (const foreign of [JSON.stringify({ playerId: "p" }), JSON.stringify("text")]) {
        const storage = memoryStorage({ [STORAGE_KEY]: foreign });
        assert.equal(restoreSession(storage, NOW), undefined);
        assert.equal(storage.getItem(STORAGE_KEY), null);
    }
});

test("restoreSession says so when it drops a session it cannot read", t => {
    const warn = t.mock.method(console, "warn", () => {});
    const storage = memoryStorage({ [STORAGE_KEY]: "{not json" });
    assert.equal(restoreSession(storage, NOW), undefined);
    assert.equal(storage.getItem(STORAGE_KEY), null);
    assert.equal(warn.mock.callCount(), 1);
});

test("forgetSession, the sign-out, leaves no session on the device", () => {
    const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ playerId: "p", sessionToken: "s", endsAt: NOW + 1 }) });
    forgetSession(storage);
    assert.equal(storage.getItem(STORAGE_KEY), null);
    assert.equal(restoreSession(storage, NOW), undefined);
});

test("renewSession replaces the kept session, and writes nothing back once the sign-in is gone", () => {
    const kept = { playerId: "player-1", sessionToken: "web-session", endsAt: NOW + THIRTY_DAYS };
    const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify(kept) });
    assert.equal(renewSession(storage, { ...kept, sessionToken: "web-session-2", accessToken: "web-access" }), true);
    assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).sessionToken, "web-session-2");
    forgetSession(storage);
    assert.equal(renewSession(storage, { ...kept, sessionToken: "web-session-3" }), false);
    assert.equal(storage.getItem(STORAGE_KEY), null);
});

test("renewSession does not put another player's session in place of the kept one", () => {
    const kept = { playerId: "player-1", sessionToken: "web-session", endsAt: NOW + THIRTY_DAYS };
    const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify(kept) });
    assert.equal(renewSession(storage, { ...kept, playerId: "player-2", sessionToken: "other" }), false);
    assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEY)), kept);
});

const SIGNED_IN = { playerId: "player-1", sessionToken: "web-session", endsAt: NOW + THIRTY_DAYS, accessToken: "web-access" };
const WEEK_ITEM = "arena-web-closed-60210-2026-W46";

test("readResultsPage reads the page's game data item with the website's access", async () => {
    const page = { results: "<p>Week 46</p>", week: { rows: [] } };
    const { net, calls } = unity([{ method: "GET", path: `/custom/${WEEK_ITEM}/items`,
        answer: { results: [{ key: RESULTS_PAGE_KEY, value: page }] } }]);
    assert.deepEqual(await readResultsPage(SIGNED_IN, WEEK_ITEM, net), { ok: true, page });
    assert.equal(calls[0].headers.Authorization, "Bearer web-access");
    assert.match(calls[0].url, /\/v1\/data\/projects\/[^/]+\/custom\/arena-web-closed-60210-2026-W46\/items\?keys=page$/);
});

test("readResultsPage tells an item the job has not written as missing", async () => {
    const { net } = unity([{ method: "GET", path: "/custom/", answer: { results: [] } }]);
    assert.deepEqual(await readResultsPage(SIGNED_IN, WEEK_ITEM, net), { ok: false, failure: Failure.MISSING });
});

test("readResultsPage tells an access Unity refuses as refused", async () => {
    const { net } = unity([{ method: "GET", path: "/custom/", status: 401,
        answer: { status: 401, title: "Unauthorized", detail: "invalid token" } }]);
    assert.deepEqual(await readResultsPage(SIGNED_IN, WEEK_ITEM, net), { ok: false, failure: Failure.REFUSED });
});

const CODE_MADE = {
    method: "POST", path: "/code-link/generate",
    answer: { signInCode: "qwerty", codeLinkSessionId: "link-1", expiration: String(NOW + 120000) },
};
const CODE_WAITING = { method: "POST", path: "/code-link/sign-in/link-1", answer: { userId: "", idToken: "", expiresIn: 0 } };
const CODE_CONFIRMED = {
    method: "POST", path: "/code-link/sign-in/link-1",
    answer: { userId: "player-1", idToken: "full-access", sessionToken: "full-session", expiresIn: 3599 },
};

async function madeCode() {
    const { net } = unity([CODE_MADE]);
    return (await makeSignInCode(net)).code;
}

test("makeSignInCode names the website 'Web browser' and sends only the SHA-256 of its verifier, as hex", async () => {
    const { net, calls } = unity([CODE_MADE]);
    const { code } = await makeSignInCode(net);
    assert.equal(calls[0].body.identifier, "Web browser");
    const expected = createHash("sha256").update(code.verifier).digest("hex");
    assert.equal(calls[0].body.codeChallenge, expected);
    assert.equal(code.verifier.length, 125);
    assert.doesNotMatch(JSON.stringify(calls[0].body), new RegExp(code.verifier));
});

test("makeSignInCode hands back the code, the link its QR carries and its end by Unity's clock", async () => {
    const code = await madeCode();
    assert.equal(code.signInCode, "qwerty");
    assert.equal(code.link, "https://conjunctiongame.com/c#qwerty");
    assert.equal(code.sessionId, "link-1");
    assert.equal(code.endsAt, NOW + 120000);
});

test("makeSignInCode makes a new verifier for every code", async () => {
    assert.notEqual((await madeCode()).verifier, (await madeCode()).verifier);
});

test("an answer without a code or an end is no code", async () => {
    const { net } = unity([{ ...CODE_MADE, answer: { codeLinkSessionId: "link-1", expiration: "soon" } }]);
    assert.equal((await makeSignInCode(net)).failure, Failure.REFUSED);
});

test("a busy code service is said to be busy", async () => {
    const { net } = unity([{ ...CODE_MADE, status: 429, answer: { status: 429, title: "TOO_MANY_REQUESTS" } }]);
    assert.equal((await makeSignInCode(net)).failure, Failure.BUSY);
});

test("checkSignInCode waits while the phone has not confirmed, presenting the code's own verifier", async () => {
    const code = await madeCode();
    const { net, calls } = unity([CODE_WAITING]);
    assert.equal(await checkSignInCode(code, net), WAITING);
    assert.deepEqual(calls[0].body, { codeLinkSessionId: "link-1", codeVerifier: code.verifier });
});

test("a confirmed code is swapped for the website's child session, scoped and for 30 days", async () => {
    const code = await madeCode();
    const { net, calls } = unity([CODE_CONFIRMED, CHILD_SESSION]);
    const outcome = await checkSignInCode(code, net);
    assert.deepEqual(calls[1].body, { sessionToken: "full-session", audiences: ["cloud-save", "cloud-code"], ttlSeconds: 2592000 });
    assert.deepEqual(outcome.session,
        { playerId: "player-1", sessionToken: "web-session", endsAt: NOW + THIRTY_DAYS, accessToken: "web-access" });
    assert.doesNotMatch(JSON.stringify(outcome), /full-session|full-access/);
});

test("a code Unity no longer knows has run out", async () => {
    const code = await madeCode();
    const { net } = unity([{ ...CODE_WAITING, status: 404,
        answer: { status: 404, title: "RESOURCE_NOT_FOUND", detail: "code link session not found" } }]);
    assert.equal(await checkSignInCode(code, net), CODE_RAN_OUT);
});

test("a code's sign-in is kept like Google's: restored on the next visit and gone after Sign out", async () => {
    const code = await madeCode();
    const { net } = unity([CODE_CONFIRMED, CHILD_SESSION]);
    const { session } = await checkSignInCode(code, net);
    const storage = memoryStorage();
    keepSession(storage, session);
    assert.equal(restoreSession(storage, NOW + A_DAY).sessionToken, "web-session");
    forgetSession(storage);
    assert.equal(restoreSession(storage, NOW + A_DAY), undefined);
});

test("no answer and a busy service pass by themselves; a refusal does not", () => {
    assert.ok(isPassing(Failure.UNREACHABLE));
    assert.ok(isPassing(Failure.BUSY));
    assert.ok(!isPassing(Failure.REFUSED));
});
