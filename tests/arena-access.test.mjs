import { test } from "node:test";
import assert from "node:assert/strict";
import { closed, openResults, shown } from "../assets/js/arena-access.js";
import { RESULTS_PAGE_KEY, STORAGE_KEY, WEB_SESSION_SECONDS } from "../assets/js/web-session.js";
import { memoryStorage, unityAt } from "./unity-fake.mjs";

const NOW = Date.UTC(2026, 10, 29, 18, 30, 0);
const ITEM = "arena-web-closed-60210-2026-W46";
const PAGE = { results: '<section class="arena-section">Week 46</section>', week: { rows: [] } };
const KEPT = { playerId: "player-1", sessionToken: "web-session", endsAt: NOW + WEB_SESSION_SECONDS * 1000 };

const REFRESHED = {
    method: "POST", path: "/session-token",
    answer: { userId: "player-1", idToken: "web-access-2", sessionToken: "web-session-2", expiresIn: 3599 },
};
const RESULTS = { method: "GET", path: `/custom/${ITEM}/items`, answer: { results: [{ key: RESULTS_PAGE_KEY, value: PAGE }] } };
const SESSION_RAN_OUT = {
    method: "POST", path: "/session-token", status: 401,
    answer: { status: 401, title: "INVALID_SESSION_TOKEN", detail: "The session token has expired." },
};

function keeping(session) {
    return memoryStorage(session ? { [STORAGE_KEY]: JSON.stringify(session) } : {});
}

test("without a website session the page asks Unity nothing and keeps the sign-in", async () => {
    const { net, calls } = unityAt([REFRESHED, RESULTS], NOW);
    assert.deepEqual(await openResults(keeping(), net, ITEM), closed(""));
    assert.equal(calls.length, 0);
});

test("without a website session the compendium's entries are not asked for either", async () => {
    const { net, calls } = unityAt([REFRESHED, RESULTS], NOW);
    assert.deepEqual(await openResults(keeping(), net, "compendium-web"), closed(""));
    assert.equal(calls.length, 0);
});

test("a session past its end date is dropped, never presented, and the sign-in stays", async () => {
    const storage = keeping({ ...KEPT, endsAt: NOW });
    const { net, calls } = unityAt([REFRESHED, RESULTS], NOW);
    assert.deepEqual(await openResults(storage, net, ITEM), closed(""));
    assert.equal(calls.length, 0);
    assert.equal(storage.getItem(STORAGE_KEY), null);
});

test("a session Unity ended reads no results, is forgotten and the sign-in says so", async () => {
    const storage = keeping(KEPT);
    const { net, calls } = unityAt([SESSION_RAN_OUT, RESULTS], NOW);
    const outcome = await openResults(storage, net, ITEM);
    assert.equal(outcome.status, "closed");
    assert.match(outcome.line, /session has ended/);
    assert.deepEqual(calls.map(call => call.method), ["POST"]);
    assert.equal(storage.getItem(STORAGE_KEY), null);
});

test("a valid session reads the page's item with the refreshed access and shows it", async () => {
    const storage = keeping(KEPT);
    const { net, calls } = unityAt([REFRESHED, RESULTS], NOW);
    assert.deepEqual(await openResults(storage, net, ITEM), shown(PAGE));
    assert.equal(calls[1].headers.Authorization, "Bearer web-access-2");
    assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).sessionToken, "web-session-2");
});

test("a Sign out in another tab while the refresh is on its way stays signed out", async () => {
    const storage = keeping(KEPT);
    const { net, calls } = unityAt([REFRESHED, RESULTS], NOW);
    const answering = net.fetch;
    net.fetch = async (url, init) => {
        storage.removeItem(STORAGE_KEY);
        return answering(url, init);
    };
    assert.deepEqual(await openResults(storage, net, ITEM), closed(""));
    assert.equal(storage.getItem(STORAGE_KEY), null);
    assert.deepEqual(calls.map(call => call.method), ["POST"]);
});

test("an access Unity refuses at the item closes the page and forgets the session", async () => {
    const storage = keeping(KEPT);
    const refused = { method: "GET", path: "/custom/", status: 401, answer: { status: 401, title: "Unauthorized" } };
    const { net } = unityAt([REFRESHED, refused], NOW);
    const outcome = await openResults(storage, net, ITEM);
    assert.equal(outcome.status, "closed");
    assert.match(outcome.line, /no longer accepted/);
    assert.equal(storage.getItem(STORAGE_KEY), null);
});

test("an item the job has not written yet says so and keeps the session", async () => {
    const storage = keeping(KEPT);
    const { net } = unityAt([REFRESHED, { method: "GET", path: "/custom/", answer: { results: [] } }], NOW);
    assert.deepEqual(await openResults(storage, net, ITEM), closed("This page is not published yet."));
    assert.notEqual(storage.getItem(STORAGE_KEY), null);
});

test("Unity out of reach keeps the session for the next load", async () => {
    const storage = keeping(KEPT);
    const { net } = unityAt([{ method: "POST", path: "/session-token", unreached: true }], NOW);
    const outcome = await openResults(storage, net, ITEM);
    assert.match(outcome.line, /could not be reached/);
    assert.notEqual(storage.getItem(STORAGE_KEY), null);
});
