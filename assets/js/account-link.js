// The site's link to the sign-in page names what it opens: the sign-in for a signed-out browser, the account for a browser
// that holds a website session. Nothing is sent anywhere; the kept session is only read.

import { browserNet, openDeviceStorage } from "./browser.js";
import { restoreSession } from "./web-session.js";

export const ACCOUNT_LINK_SELECTOR = "[data-account-link]";

const LINES = Object.freeze({ signIn: "Sign in", yourAccount: "Your account" });

/** The link's words for a browser with or without a kept session. */
export function accountLinkText(keptSession) {
    return keptSession ? LINES.yourAccount : LINES.signIn;
}

function nameTheAccountLinks() {
    const kept = restoreSession(openDeviceStorage(), browserNet.now());
    const text = accountLinkText(kept);
    for (const link of document.querySelectorAll(ACCOUNT_LINK_SELECTOR)) link.textContent = text;
    for (const link of document.querySelectorAll("[data-heroes-link]")) link.hidden = !kept;
}

if (typeof document !== "undefined") window.addEventListener("pageshow", nameTheAccountLinks);
