// The page the QR of a sign-in code names (conjunctiongame.com/c#<code>, the game's TASK-1468): it shows the code
// from behind the '#', which the browser never sends to the server, so the player can type it in the game.

/** The code a link's fragment carries, without spaces and dashes, in capitals; empty when it carries none. */
export function codeOfFragment(fragment) {
    return (fragment || "").replace(/^#/, "").replace(/[\s-]/g, "").toUpperCase();
}

const shown = typeof document === "undefined" ? null : document.getElementById("sign-in-code");
if (shown) {
    const code = codeOfFragment(window.location.hash);
    shown.textContent = code;
    shown.hidden = code.length === 0;
}
