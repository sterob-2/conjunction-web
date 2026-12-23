// The way from a locked page to the sign-in and back. The sign-in page follows only a path on this site under the
// arena results or the compendium, so a link that names somewhere else can never send a player there after he signs in.

export const ARENA_RESULTS_PATH = "/arena-results/";
const LOCKED_PAGES = Object.freeze([
    Object.freeze({ path: ARENA_RESULTS_PATH, back: "Back to the arena results" }),
    Object.freeze({ path: "/compendium/", back: "Back to the compendium" }),
]);
const SIGN_IN_PATH = "/sign-in.html";
const RETURN_PARAMETER = "next";

const lockedPageOf = path => LOCKED_PAGES.find(page => path.startsWith(page.path));

/** The sign-in page's address that brings the player back to the locked page he stands on. */
export function signInHrefFor(lockedPath) {
    return `${SIGN_IN_PATH}?${new URLSearchParams({ [RETURN_PARAMETER]: lockedPath })}`;
}

/** The locked page the sign-in page was opened from, or none: anything not such a path on this site is ignored. */
export function returnPathFrom(search, origin) {
    const asked = new URLSearchParams(search).get(RETURN_PARAMETER);
    if (!asked || !lockedPageOf(asked)) return undefined;
    const target = new URL(asked, origin);
    const onThisSite = target.origin === origin && lockedPageOf(target.pathname);
    return onThisSite ? target.pathname + target.hash : undefined;
}

/** What the signed-in panel's button calls the way back to the path returnPathFrom gave. */
export function backLineFor(returnPath) {
    return lockedPageOf(returnPath).back;
}
