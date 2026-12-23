import { test } from "node:test";
import assert from "node:assert/strict";
import { backLineFor, returnPathFrom, signInHrefFor } from "../assets/js/arena-return.js";

const SITE = "https://conjunctiongame.com";
const WEEK = "/arena-results/closed/60306/2026-W47.html";

test("signInHrefFor sends the player to the sign-in page with the results page he stands on", () => {
    assert.equal(signInHrefFor(`${WEEK}#0123456789abcdef`),
        "/sign-in.html?next=%2Farena-results%2Fclosed%2F60306%2F2026-W47.html%230123456789abcdef");
});

test("returnPathFrom reads back the results page signInHrefFor named, with its hero", () => {
    const href = signInHrefFor(`${WEEK}#0123456789abcdef`);
    assert.equal(returnPathFrom(new URL(href, SITE).search, SITE), `${WEEK}#0123456789abcdef`);
});

test("returnPathFrom brings a player back to the compendium, on the entry the link named", () => {
    const href = signInHrefFor("/compendium/#mnt-spider");
    assert.equal(returnPathFrom(new URL(href, SITE).search, SITE), "/compendium/#mnt-spider");
});

test("returnPathFrom follows no address off the locked pages or off this site", () => {
    const offTheList = ["/privacy.html", "/compendium", "/compendiumx/", "/arena-results/../privacy.html",
        "/compendium/../privacy.html", "/compendium/%2e%2e/privacy.html", "/compendium/..//example.com/",
        "/compendium\\..\\privacy.html", "javascript:alert(1)", ""];
    const offTheSite = ["https://example.com/arena-results/", "https://example.com/compendium/",
        "//example.com/compendium/", "\\\\example.com\\compendium\\",
        "https://conjunctiongame.com.example.com/compendium/"];
    for (const next of [...offTheList, ...offTheSite]) {
        assert.equal(returnPathFrom(`?${new URLSearchParams({ next })}`, SITE), undefined, next);
    }
    assert.equal(returnPathFrom("", SITE), undefined);
});

test("the signed-in panel names the page it leads back to", () => {
    assert.equal(backLineFor(WEEK), "Back to the arena results");
    assert.equal(backLineFor("/compendium/#leg-boots-01"), "Back to the compendium");
});
