// Whether this browser may see an arena results page, and what it shows: the results live in Cloud Save (game repo,
// tools/arena/arena_web_site.py) and Unity hands them only to a signed-in player, so a page opens only for the website
// session this browser keeps (sign-in.html, TASK-1506). No DOM in here: the page passes in the storage and the network.
import {
    Failure, endsTheSession, forgetSession, readResultsPage, refreshAccess, renewSession, restoreSession,
} from "./web-session.js";

const LINES = Object.freeze({
    [Failure.RAN_OUT]: "Your website session has ended. Sign in again to see the results.",
    [Failure.REFUSED]: "Your website session is no longer accepted. Sign in again to see the results.",
    [Failure.NOT_SET_UP]: "Signing in is not open on the website yet.",
    [Failure.UNREACHABLE]: "The results could not be reached. Reload the page to try again.",
    [Failure.BUSY]: "The results are busy right now. Reload the page in a moment.",
    [Failure.MISSING]: "These results are not published yet.",
});

export const shown = page => ({ status: "shown", page });
export const closed = line => ({ status: "closed", line });

/**
 * The page's results for the session kept on this device: refreshed at Unity first, since only a fresh access token
 * reads them. A browser without a session asks Unity nothing; a session Unity ended is forgotten.
 */
export async function openResults(storage, net, item) {
    const kept = restoreSession(storage, net.now());
    if (!kept) return closed("");
    const refreshed = await refreshAccess(kept, net);
    if (refreshed.status !== "signedIn") return closedFor(refreshed.failure, storage);
    if (!renewSession(storage, refreshed.session)) return closed("");
    const read = await readResultsPage(refreshed.session, item, net);
    return read.ok ? shown(read.page) : closedFor(read.failure, storage);
}

function closedFor(failure, storage) {
    if (endsTheSession(failure)) forgetSession(storage);
    return closed(LINES[failure]);
}
