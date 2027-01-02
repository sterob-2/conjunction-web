// The website's sign-in to a player's cloud account, by Google or by a code the player confirms in the game on his
// phone: Google's ID token signs in to the account linked to that Google account in the game and never makes a new one,
// a confirmed code signs in to the account of the phone that confirmed it, and either first session is swapped at once
// for a child session that only Cloud Save and Cloud Code accept and that ends after 30 days. Measured from this origin
// on 2026-11-24 and 2026-12-11 (game repo, docs/evidence/task-1506/ and task-1469/). No DOM in here: the page passes in
// the network, the clock and the storage.

const PROJECT_ID = "c06069c5-7c65-4890-9e21-73686c2bd25b";
const ENVIRONMENT = "production";
const AUTHENTICATION = "https://player-auth.services.api.unity.com/v1/authentication";
const CODE_LINK = `${AUTHENTICATION}/code-link`;
const PLAYER_DATA = `https://cloud-save.services.api.unity.com/v1/data/projects/${PROJECT_ID}/players`;
const GAME_DATA = `https://cloud-save.services.api.unity.com/v1/data/projects/${PROJECT_ID}/custom`;
const HERO_VIEW = `https://cloud-code.services.api.unity.com/v1/projects/${PROJECT_ID}/modules/HeroView/List`;
const MONSTER_DIARY = `https://cloud-code.services.api.unity.com/v1/projects/${PROJECT_ID}/modules/HeroView/Monsters`;
const GOOGLE_PROVIDER = "google.com";

// Unity's answer when the project has no Google provider; every other "not found" of a sign-in-only call is the
// missing account, which the game reads the same way.
const PROVIDER_MISSING = "id provider not found";
const SESSION_RAN_OUT = "INVALID_SESSION_TOKEN";

const NOT_FOUND = 404;
const UNAUTHORIZED = 401;
const TOO_MANY_REQUESTS = 429;
const SERVER_ERRORS = 500;
const MILLISECONDS = 1000;

/** The web client that Unity's Google provider names, the same one the game's Link with Google signs in with. */
export const GOOGLE_CLIENT_ID = "707037398277-vifo4ajj9oh0qauop6gkiko7nao0uv00.apps.googleusercontent.com";

/** The only services the website's session reaches; Unity refuses it everywhere else, account changes included. */
export const WEB_AUDIENCES = Object.freeze(["cloud-save", "cloud-code"]);

/** How long a sign-in is remembered on a device and browser, counted from the sign-in and never extended by a visit. */
export const WEB_SESSION_DAYS = 30;

/** The lifetime asked of Unity for the website's session, and the end the page keeps beside it. */
export const WEB_SESSION_SECONDS = WEB_SESSION_DAYS * 24 * 60 * 60;

export const STORAGE_KEY = "conjunction.webSession";

/** Where the last hero view is kept beside the session, and for how long it stands in for a new call: the first call
 * after an idle hour starts Cloud Code's container and took 16.6 s (game repo, docs/evidence/task-1767/). */
export const HERO_VIEW_KEY = "conjunction.heroView";
export const HERO_VIEW_KEPT_MILLISECONDS = 5 * 60 * 1000;

/** The words a code names the website by; the phone's confirm question reads them as a device kind (game repo,
 * DeviceKinds). */
export const WEB_IDENTIFIER = "Web browser";

/** The link a code's QR names: on a phone with the game it opens the confirm step (game repo, SignInCodes.LINK_PREFIX). */
export const CODE_LINK_PREFIX = "https://conjunctiongame.com/c#";

/** How often the page asks whether its code was confirmed, as often as the game does (Unity's SDK default). */
export const CODE_POLL_MILLISECONDS = 5000;

// The proof only this page holds that the code is its own (PKCE): its SHA-256 goes to Unity with the code request, the
// verifier itself only with the sign-in, so whoever reads the code off the screen cannot sign in with it.
const VERIFIER_LENGTH = 125;
const VERIFIER_CHARACTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/** Why a step failed, each with its own line on the page. */
export const Failure = Object.freeze({
    UNREACHABLE: "unreachable",
    BUSY: "busy",
    NOT_SET_UP: "notSetUp",
    REFUSED: "refused",
    RAN_OUT: "ranOut",
    MISSING: "missing",
});

/** The key under which the arena job writes each results page's item (game repo, arena_keys.WEB_PAGE_KEY). */
export const RESULTS_PAGE_KEY = "page";

/** The arena's tracks with the key prefix each writes its entries under (game repo, ArenaKeys). */
export const ARENA_TRACKS = Object.freeze([
    Object.freeze({ prefix: "arena", label: "Arena" }),
    Object.freeze({ prefix: "arenaTest", label: "Test arena" }),
]);

const HERO_SLOTS = Object.freeze([1, 2, 3]);

export const ARENA_ENTRY_KEYS = Object.freeze(
    ARENA_TRACKS.flatMap(track => HERO_SLOTS.map(slot => `${track.prefix}Entry${slot}`)));

export const signedIn = session => ({ status: "signedIn", session });
export const NOT_LINKED = Object.freeze({ status: "notLinked" });
export const failed = (failure, answer) => ({ status: "failed", failure, answer });
export const WAITING = Object.freeze({ status: "waiting" });
export const CODE_RAN_OUT = Object.freeze({ status: "codeRanOut" });

/**
 * A new sign-in code for this page, named 'Web browser': the code to show, the link its QR carries, and when it runs out
 * by Unity's clock (Unix milliseconds; measured 2026-12-11: six lower-case letters and digits, case-sensitive, two minutes).
 */
export async function makeSignInCode(net) {
    const verifier = newVerifier();
    const made = await call(net, "POST", `${CODE_LINK}/generate`,
        { body: { identifier: WEB_IDENTIFIER, codeChallenge: await challengeOf(verifier) } });
    if (!made.ok) return failed(failureOf(made), made);
    const { signInCode, codeLinkSessionId, expiration } = made.body;
    const endsAt = Number(expiration);
    const whole = typeof signInCode === "string" && signInCode.length > 0 && typeof codeLinkSessionId === "string"
        && Number.isFinite(endsAt);
    if (!whole) return failed(Failure.REFUSED, made);
    return { status: "code", code: { signInCode, link: CODE_LINK_PREFIX + signInCode, sessionId: codeLinkSessionId, verifier, endsAt } };
}

/** Whether the phone confirmed the code yet: WAITING until it does, then signed in through the website's child
 * session; Unity forgets a code that ran out (404). */
export async function checkSignInCode(code, net) {
    const answer = await call(net, "POST", `${CODE_LINK}/sign-in/${encodeURIComponent(code.sessionId)}`,
        { body: { codeLinkSessionId: code.sessionId, codeVerifier: code.verifier } });
    if (answer.status === NOT_FOUND) return CODE_RAN_OUT;
    if (!answer.ok) return failed(failureOf(answer), answer);
    return answer.body.idToken ? swapForTheWebSession(answer.body, net) : WAITING;
}

/**
 * Signs in to the cloud account that Google account is linked to in the game: sign-in only, so a Google account the game
 * never linked makes no player and comes back as NOT_LINKED.
 */
export async function signInWithGoogle(googleIdToken, net) {
    const first = await call(net, "POST", `${AUTHENTICATION}/external-token/${GOOGLE_PROVIDER}`,
        { body: { idProvider: GOOGLE_PROVIDER, token: googleIdToken, signInOnly: true } });
    if (first.ok) return swapForTheWebSession(first.body, net);
    return isTheMissingAccount(first) ? NOT_LINKED : failed(failureOf(first), first);
}

/** The first session's token is presented once, for the child, and then dropped; it never reaches the storage. */
async function swapForTheWebSession(firstSession, net) {
    const startedAt = net.now();
    const child = await call(net, "POST", `${AUTHENTICATION}/session-token`, {
        body: { sessionToken: firstSession.sessionToken, audiences: WEB_AUDIENCES, ttlSeconds: WEB_SESSION_SECONDS },
    });
    if (!child.ok) return failed(failureOf(child), child);
    return signedIn({
        playerId: child.body.userId,
        sessionToken: child.body.sessionToken,
        endsAt: startedAt + WEB_SESSION_SECONDS * MILLISECONDS,
        accessToken: child.body.idToken,
    });
}

/** A fresh access for a session kept from earlier; Unity keeps the child's services and end date on every refresh. */
export async function refreshAccess(session, net) {
    if (hasEnded(session, net.now())) return failed(Failure.RAN_OUT);
    const refreshed = await call(net, "POST", `${AUTHENTICATION}/session-token`,
        { body: { sessionToken: session.sessionToken } });
    if (!refreshed.ok) return failed(failureOf(refreshed), refreshed);
    return signedIn({ ...session, sessionToken: refreshed.body.sessionToken, accessToken: refreshed.body.idToken });
}

/** Whether a failure passes by itself: no answer or a busy service. */
export function isPassing(failure) {
    return failure === Failure.UNREACHABLE || failure === Failure.BUSY;
}

/** Whether a failed call means the kept session is no good any more; a passing failure or an item not written yet
 * leaves it be. */
export function endsTheSession(failure) {
    return !isPassing(failure) && failure !== Failure.MISSING;
}

/** The names of the player's handed-in heroes (the entry's arena_name), as the game wrote them into his entries; read only. */
export async function readArenaNames(session, net) {
    const query = ARENA_ENTRY_KEYS.map(key => `keys=${encodeURIComponent(key)}`).join("&");
    const read = await call(net, "GET", `${PLAYER_DATA}/${encodeURIComponent(session.playerId)}/items?${query}`,
        { access: session.accessToken });
    if (!read.ok) return { ok: false, failure: failureOf(read), answer: read };
    return { ok: true, names: arenaNamesIn(read.body.results ?? []) };
}

/** Each entry the game writes, in track and slot order; a value the game never writes counts as no entry. */
export function arenaNamesIn(items) {
    const byKey = new Map(items.map(item => [item.key, item.value]));
    return ARENA_TRACKS.flatMap(track => HERO_SLOTS.flatMap(slot => {
        const entry = byKey.get(`${track.prefix}Entry${slot}`);
        const named = entry && typeof entry.arena_name === "string" && entry.arena_name.trim().length > 0;
        return named ? [{ arenaName: entry.arena_name.trim(), slot, track: track.label }] : [];
    }));
}

/**
 * A results page as the arena job wrote it into Cloud Save's game data: its results, and a week page's week. Unity
 * hands the item only to a signed-in player; an item the job has not written yet is MISSING.
 */
export async function readResultsPage(session, item, net) {
    const read = await call(net, "GET", `${GAME_DATA}/${encodeURIComponent(item)}/items?keys=${RESULTS_PAGE_KEY}`,
        { access: session.accessToken });
    if (!read.ok) return { ok: false, failure: failureOf(read) };
    const page = (read.body.results ?? []).find(result => result.key === RESULTS_PAGE_KEY)?.value;
    if (typeof page?.results !== "string") return { ok: false, failure: Failure.MISSING };
    return { ok: true, page };
}

/** Reads the signed-in player's projected heroes using the Cloud Code audience. */
export async function readHeroViews(session, net) {
    return readProjection(session, net, HERO_VIEW, view => Array.isArray(view?.heroes)
        && typeof view.wheelVersion === "string" && /^[a-f0-9]{64}$/.test(view.wheelVersion));
}

/** Reads the monsters any of the signed-in player's heroes met, each as far as a hero unlocked it. */
export async function readMonsterDiary(session, net) {
    return readProjection(session, net, MONSTER_DIARY, view => Array.isArray(view?.monsters) && typeof view.frame === "string");
}

/**
 * The hero view for the hero page: the one kept from a call of the last minutes, else a new call, kept for the next page.
 * The sign-in page calls it right at sign-in, so the slow start of Cloud Code's container is over by the time the hero page opens.
 */
export async function readHeroViewsKept(session, storage, net) {
    const kept = keptHeroView(storage, session.playerId, net.now());
    if (kept) return { ok: true, view: kept };
    const read = await readHeroViews(session, net);
    // Signing out while the answer was on its way leaves nothing behind: keep it only while this player's sign-in stands.
    if (read.ok && readKept(storage)?.playerId === session.playerId) keepHeroView(storage, session.playerId, read.view, net.now());
    return read;
}

function keptHeroView(storage, playerId, now) {
    const kept = readKeptHeroView(storage);
    const fresh = kept?.playerId === playerId && now - kept.at < HERO_VIEW_KEPT_MILLISECONDS && now >= kept.at;
    return fresh ? kept.view : undefined;
}

function readKeptHeroView(storage) {
    try {
        return JSON.parse(storage.getItem(HERO_VIEW_KEY) ?? "null") ?? undefined;
    } catch (unreadable) {
        console.warn("The kept hero view could not be read and is ignored:", unreadable);
        return undefined;
    }
}

function keepHeroView(storage, playerId, view, now) {
    try {
        storage.setItem(HERO_VIEW_KEY, JSON.stringify({ playerId, at: now, view }));
    } catch (full) {
        console.warn("The hero view could not be kept for the next page:", full);
    }
}

async function readProjection(session, net, url, isProjection) {
    const read = await call(net, "POST", url, { access: session.accessToken, body: { params: {} } });
    if (!read.ok) return { ok: false, failure: failureOf(read) };
    const view = typeof read.body.output === "string" ? bodyOf(read.body.output) : read.body.output;
    if (!isProjection(view)) return { ok: false, failure: Failure.REFUSED };
    return { ok: true, view };
}

/** Keeps the session in the device's storage without its access token, which every page load asks for anew. */
export function keepSession(storage, session) {
    const { playerId, sessionToken, endsAt } = session;
    storage.setItem(STORAGE_KEY, JSON.stringify({ playerId, sessionToken, endsAt }));
}

/**
 * Keeps a refreshed session in place of the kept one, and only while this device still holds that sign-in: a Sign out in
 * another tab while the refresh was on its way stays signed out. False when the sign-in is gone.
 */
export function renewSession(storage, session) {
    const kept = readKept(storage);
    if (kept?.playerId !== session.playerId) return false;
    keepSession(storage, session);
    return true;
}

/** The session kept on this device and browser, or none: one that ended or that this page never wrote is dropped. */
export function restoreSession(storage, now) {
    const kept = readKept(storage);
    if (kept && !hasEnded(kept, now)) return kept;
    forgetSession(storage);
    return undefined;
}

export function forgetSession(storage) {
    storage.removeItem(STORAGE_KEY);
    storage.removeItem(HERO_VIEW_KEY);
}

function readKept(storage) {
    try {
        const kept = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null");
        const whole = kept && typeof kept.playerId === "string" && typeof kept.sessionToken === "string"
            && Number.isFinite(kept.endsAt);
        return whole ? kept : undefined;
    } catch (unreadable) {
        console.warn("The kept website session could not be read and is dropped:", unreadable);
        return undefined;
    }
}

function hasEnded(session, now) {
    return now >= session.endsAt;
}

function newVerifier() {
    const random = crypto.getRandomValues(new Uint8Array(VERIFIER_LENGTH));
    return Array.from(random, byte => VERIFIER_CHARACTERS[byte % VERIFIER_CHARACTERS.length]).join("");
}

/** The verifier's SHA-256 as lower-case hex, the form Unity's SDK sends (CodeChallengeGenerator.S256EncodeChallenge). */
async function challengeOf(verifier) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function isTheMissingAccount(answer) {
    return answer.status === NOT_FOUND && answer.detail !== PROVIDER_MISSING;
}

function failureOf(answer) {
    if (answer.status === 0) return Failure.UNREACHABLE;
    if (answer.status === TOO_MANY_REQUESTS || answer.status >= SERVER_ERRORS) return Failure.BUSY;
    if (answer.status === NOT_FOUND && answer.detail === PROVIDER_MISSING) return Failure.NOT_SET_UP;
    if (answer.status === UNAUTHORIZED && answer.title === SESSION_RAN_OUT) return Failure.RAN_OUT;
    return Failure.REFUSED;
}

/** One call to Unity: the answer's status, body and RFC 7807 title and detail; status 0 when no whole answer came. */
async function call(net, method, url, { body, access } = {}) {
    const headers = { "ProjectId": PROJECT_ID, "UnityEnvironment": ENVIRONMENT, "Error-Version": "v1" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (access !== undefined) headers["Authorization"] = `Bearer ${access}`;
    let response, text;
    try {
        response = await net.fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
        text = await response.text();
    } catch (unreached) {
        return { ok: false, status: 0, detail: String(unreached) };
    }
    const answer = bodyOf(text);
    return { ok: response.ok, status: response.status, body: answer, title: answer.title, detail: answer.detail };
}

/** The answer's JSON object; anything else is kept as its detail. */
function bodyOf(text) {
    try {
        const parsed = text ? JSON.parse(text) : {};
        return parsed !== null && typeof parsed === "object" ? parsed : { detail: text };
    } catch (notJson) {
        return { detail: text };
    }
}
