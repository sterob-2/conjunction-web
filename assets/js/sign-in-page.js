// The sign-in page: Sign in with Google or with a code confirmed in the game, the player's arena names once signed in,
// and Sign out. The layout is all in sign-in.html; this only shows and hides its parts and fills the list and the code.
// Google's script is fetched only after the player taps the page's own Sign in with Google, because it contacts Google
// and keeps a cookie of its own here.
import { ARENA_RESULTS_PATH, arenaReturnFrom } from "./arena-return.js";
import { browserNet as net, openDeviceStorage } from "./browser.js";
import qrcode from "./vendor/qrcode.mjs";
import {
    CODE_POLL_MILLISECONDS, CODE_RAN_OUT, Failure, GOOGLE_CLIENT_ID, checkSignInCode, endsTheSession, forgetSession, isPassing,
    keepSession, makeSignInCode, readArenaNames, readHeroViewsKept, refreshAccess, renewSession, restoreSession, signInWithGoogle,
} from "./web-session.js";

const GOOGLE_SCRIPT = "https://accounts.google.com/gsi/client";

// Six pixels a module, and the four modules of light border a QR needs to be read.
const QR_MODULE_PIXELS = 6;
const QR_QUIET_MODULES = 4;
// How long the page keeps asking past the code's end while it gets no answer, before it calls the code run out.
const NO_ANSWER_GRACE_MILLISECONDS = 60 * 1000;
const A_MINUTE = 60 * 1000;

const LINES = Object.freeze({
    notLinked: "This Google account is not linked to a Conjunction account, so nothing was signed in and nothing "
        + "was created. In the game, open Settings, then Gameplay, then Account, and tap Link with Google. Then "
        + "sign in here again.",
    [Failure.UNREACHABLE]: "The sign-in service could not be reached. Check your connection and try again.",
    [Failure.BUSY]: "The sign-in service is busy. Wait a minute and try again.",
    [Failure.NOT_SET_UP]: "Signing in with Google is not open on the website yet.",
    [Failure.REFUSED]: "The sign-in service did not accept this sign-in. Try again, or write to "
        + "info@conjunctiongame.com.",
    [Failure.RAN_OUT]: "Your website session has ended. Sign in again.",
    codeRanOut: "The code ran out. Make a new one.",
    signedOut: "You are signed out.",
    googleUnreachable: "Google's sign-in could not be loaded. Check your connection and try again.",
    chooseAccount: "Now choose your Google account with Google's button.",
    namesUnread: "You are signed in, but your arena names could not be read just now. Reload the page to try again.",
    unexpected: "Something went wrong on this page. Reload it to try again.",
    seeResults: "See the arena results",
    backToResults: "Back to the arena results",
});

const storage = openDeviceStorage();
// The arena results page that sent the player here, to go back to once he is signed in.
const resultsPage = arenaReturnFrom(location.search, location.origin);
const page = {
    line: document.getElementById("sign-in-line"),
    signedOut: document.getElementById("signed-out"),
    signedIn: document.getElementById("signed-in"),
    useGoogle: document.getElementById("use-google"),
    googleButton: document.getElementById("google-button"),
    showCode: document.getElementById("show-code"),
    codePanel: document.getElementById("code-panel"),
    codeQr: document.getElementById("code-qr"),
    codeShown: document.getElementById("code-shown"),
    codeLifetime: document.getElementById("code-lifetime"),
    cancelCode: document.getElementById("cancel-code"),
    names: document.getElementById("arena-names"),
    noNames: document.getElementById("no-arena-names"),
    signOut: document.getElementById("sign-out"),
    backToResults: document.getElementById("back-to-results"),
};

let googleReady;
// Counts the sign-ins, codes and sign-outs, so an answer that comes after Sign out, Cancel or a later sign-in shows
// nothing, and a code's wait stops.
let signInRound = 0;

page.signOut.addEventListener("click", signOut);
page.useGoogle.addEventListener("click", sayWhenItFails(showGoogleButton));
page.showCode.addEventListener("click", sayWhenItFails(showCode));
page.cancelCode.addEventListener("click", cancelCode);
sayWhenItFails(start)();

async function start() {
    const kept = restoreSession(storage, net.now());
    if (!kept) return showSignedOutPanel();
    const refreshed = await refreshAccess(kept, net);
    if (refreshed.status === "signedIn") {
        if (!renewSession(storage, refreshed.session)) return showSignedOutPanel();
        return showSignedIn(refreshed.session);
    }
    if (!endsTheSession(refreshed.failure)) {
        console.warn(`The kept session could not be refreshed (${refreshed.failure}):`, describe(refreshed.answer));
        showSignedInPanel();
        return say(LINES.namesUnread);
    }
    forgetSession(storage);
    report(refreshed);
    return showSignedOutPanel();
}

async function onGoogleCredential(response) {
    say("");
    const round = ++signInRound;
    const outcome = await signInWithGoogle(response.credential, net);
    if (round !== signInRound) return;
    if (outcome.status !== "signedIn") return report(outcome);
    enter(outcome.session);
}

async function showCode() {
    say("");
    const round = ++signInRound;
    page.showCode.hidden = true;
    const made = await makeSignInCode(net);
    if (round !== signInRound) return;
    if (made.status !== "code") {
        page.showCode.hidden = false;
        return report(made);
    }
    showCodePanel(made.code);
    const outcome = await waitForThePhone(made.code, round);
    if (round !== signInRound) return;
    hideCode();
    if (outcome.status !== "signedIn") return report(outcome);
    enter(outcome.session);
}

/** Asks Unity every few seconds until the phone confirmed the code, the code ran out, or the page stopped the wait. */
async function waitForThePhone(code, round) {
    for (;;) {
        await new Promise(resolve => setTimeout(resolve, CODE_POLL_MILLISECONDS));
        if (round !== signInRound) return undefined;
        const outcome = await checkSignInCode(code, net);
        if (outcome.status === "waiting") continue;
        if (outcome.status !== "failed" || !isPassing(outcome.failure)) return outcome;
        console.warn(`The code's confirmation could not be asked for (${outcome.failure}):`, describe(outcome.answer));
        if (net.now() > code.endsAt + NO_ANSWER_GRACE_MILLISECONDS) return CODE_RAN_OUT;
    }
}

function showCodePanel(code) {
    const qr = qrcode(0, "M");
    qr.addData(code.link);
    qr.make();
    page.codeQr.src = qr.createDataURL(QR_MODULE_PIXELS, QR_MODULE_PIXELS * QR_QUIET_MODULES);
    page.codeShown.textContent = code.signInCode;
    const minutes = Math.max(1, Math.round((code.endsAt - net.now()) / A_MINUTE));
    page.codeLifetime.textContent = `This code works for about ${minutes} minute${minutes === 1 ? "" : "s"}.`;
    page.codePanel.hidden = false;
}

function cancelCode() {
    signInRound++;
    hideCode();
}

function hideCode() {
    page.codePanel.hidden = true;
    page.codeQr.removeAttribute("src");
    page.codeShown.textContent = "";
    page.showCode.hidden = false;
}

function enter(session) {
    keepSession(storage, session);
    if (resultsPage) return location.assign(resultsPage);
    return showSignedIn(session);
}

async function showSignedIn(session) {
    const round = signInRound;
    showSignedInPanel();
    warmHeroView(session);
    const read = await readArenaNames(session, net);
    if (round !== signInRound) return;
    if (!read.ok) {
        console.warn("The arena names could not be read:", describe(read.answer));
        return say(LINES.namesUnread);
    }
    listArenaNames(read.names);
}

/** Asks for the hero view now, unawaited: the first call after an idle hour takes about 17 s and the hero page then finds it kept. */
function warmHeroView(session) {
    readHeroViewsKept(session, storage, net).then(read => {
        if (!read.ok) console.warn(`The hero view could not be read ahead (${read.failure}).`);
    });
}

function showSignedInPanel() {
    page.signedOut.hidden = true;
    page.signedIn.hidden = false;
    page.backToResults.href = resultsPage ?? ARENA_RESULTS_PATH;
    page.backToResults.textContent = resultsPage ? LINES.backToResults : LINES.seeResults;
}

function listArenaNames(names) {
    page.names.replaceChildren(...names.map(name => {
        const item = document.createElement("li");
        item.textContent = `${name.arenaName} — ${name.track}, hero slot ${name.slot}`;
        return item;
    }));
    page.noNames.hidden = names.length > 0;
}

function signOut() {
    signInRound++;
    forgetSession(storage);
    page.names.replaceChildren();
    page.noNames.hidden = true;
    say(LINES.signedOut);
    showSignedOutPanel();
}

function showSignedOutPanel() {
    page.signedIn.hidden = true;
    page.signedOut.hidden = false;
    page.googleButton.hidden = true;
    page.googleButton.replaceChildren();
    page.useGoogle.hidden = false;
    hideCode();
}

async function showGoogleButton() {
    cancelCode();
    page.useGoogle.hidden = true;
    say("");
    try {
        await loadGoogle();
    } catch (unloaded) {
        console.warn(unloaded.message);
        page.useGoogle.hidden = false;
        return say(LINES.googleUnreachable);
    }
    window.google.accounts.id.renderButton(page.googleButton, {
        type: "standard", theme: "filled_black", size: "large", text: "signin_with", shape: "rectangular",
        logo_alignment: "left", width: 280, locale: "en",
    });
    page.googleButton.hidden = false;
    say(LINES.chooseAccount);
}

/** Google's script is fetched only when the button is needed and set up once; a failure is tried again next time. */
function loadGoogle() {
    googleReady ??= new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = GOOGLE_SCRIPT;
        script.async = true;
        script.onload = resolve;
        script.onerror = () => reject(new Error(`Google's sign-in script did not load from ${GOOGLE_SCRIPT}`));
        document.head.append(script);
    }).then(() => window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID, callback: sayWhenItFails(onGoogleCredential), auto_select: false,
        ux_mode: "popup", context: "signin",
    })).catch(unready => {
        googleReady = undefined;
        throw unready;
    });
    return googleReady;
}

function sayWhenItFails(step) {
    return async (...input) => {
        try {
            await step(...input);
        } catch (unexpected) {
            console.error("The sign-in page failed:", unexpected);
            say(LINES.unexpected);
        }
    };
}

function report(outcome) {
    if (outcome.status === "notLinked") return say(LINES.notLinked);
    if (outcome.status === "codeRanOut") return say(LINES.codeRanOut);
    console.warn(`Sign-in failed (${outcome.failure}):`, describe(outcome.answer));
    say(LINES[outcome.failure]);
}

function describe(answer) {
    return answer ? `${answer.status} ${answer.title ?? ""} ${answer.detail ?? ""}`.trim() : "no call made";
}

function say(text) {
    page.line.textContent = text;
    page.line.hidden = text.length === 0;
}
