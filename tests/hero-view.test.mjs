import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { backupLine, chestMessage, heroIndex, heroLinks, heroTitle, readWithWaitingLine } from "../assets/js/hero-view.js";
import { nodeCard, wheelWidth } from "../assets/js/hero-wheel.js";
import { chartedLabels, chestItem, loadWheel, pictureOf, renderPaperdoll } from "../assets/js/paperdoll.js";
import { HERO_VIEW_KEPT_MILLISECONDS, HERO_VIEW_KEY, forgetSession, keepSession, readHeroViews, readHeroViewsKept } from "../assets/js/web-session.js";
import { memoryStorage } from "./unity-fake.mjs";

test("Cloud Code receives the access token and no player or hero identifier", async () => {
    const view = { heroes: [], wheelVersion: "1".repeat(64) };
    const net = {
        fetch: async (url, request) => {
            assert.match(url, /^https:\/\/cloud-code\.services\.api\.unity\.com\/v1\/projects\/[^/]+\/modules\/HeroView\/List$/);
            assert.equal(request.headers.Authorization, "Bearer child-access");
            assert.equal(request.method, "POST");
            assert.deepEqual(JSON.parse(request.body), { params: {} });
            return new Response(JSON.stringify({ output: JSON.stringify(view) }));
        },
    };
    assert.deepEqual(await readHeroViews({ playerId: "excluded", accessToken: "child-access" }, net), { ok: true, view });
});

const HERO_VIEW = { heroes: [], wheelVersion: "1".repeat(64) };
const SESSION = { playerId: "player-1", accessToken: "child-access" };

function signedInStorage(playerId = SESSION.playerId) {
    const storage = memoryStorage();
    keepSession(storage, { playerId, sessionToken: "session", endsAt: 9e12 });
    return storage;
}

function heroViewNet(now = { at: 1000 }) {
    const net = {
        calls: 0, now: () => now.at,
        fetch: async () => { net.calls++; return new Response(JSON.stringify({ output: JSON.stringify(HERO_VIEW) })); },
    };
    return net;
}

test("the hero view read at sign-in is kept, so the hero page opened soon after makes no call", async () => {
    const storage = signedInStorage(), now = { at: 1000 }, net = heroViewNet(now);
    await readHeroViewsKept(SESSION, storage, net);
    now.at += HERO_VIEW_KEPT_MILLISECONDS - 1;
    assert.deepEqual(await readHeroViewsKept(SESSION, storage, net), { ok: true, view: HERO_VIEW });
    assert.equal(net.calls, 1);
});

test("a kept hero view that is too old, or another player's, is read anew", async () => {
    const storage = signedInStorage(), now = { at: 1000 }, net = heroViewNet(now);
    await readHeroViewsKept(SESSION, storage, net);
    await readHeroViewsKept({ ...SESSION, playerId: "player-2" }, storage, net);
    now.at += HERO_VIEW_KEPT_MILLISECONDS;
    await readHeroViewsKept({ ...SESSION, playerId: "player-2" }, storage, net);
    assert.equal(net.calls, 3);
});

test("a failed read keeps nothing, and Sign out forgets the kept hero view", async () => {
    const storage = signedInStorage();
    const closed = { now: () => 1000, fetch: async () => new Response("{}", { status: 500 }) };
    assert.equal((await readHeroViewsKept(SESSION, storage, closed)).ok, false);
    assert.equal(storage.getItem(HERO_VIEW_KEY), null);
    const net = heroViewNet();
    await readHeroViewsKept(SESSION, storage, net);
    forgetSession(storage);
    await readHeroViewsKept(SESSION, storage, net);
    assert.equal(net.calls, 2);
});

test("a hero view that arrives after Sign out, or after another player signed in, is not kept", async () => {
    const signedOutMeanwhile = signedInStorage();
    const net = heroViewNet();
    const reading = net.fetch;
    net.fetch = async () => { forgetSession(signedOutMeanwhile); return reading(); };
    for (const [storage, using] of [[signedOutMeanwhile, net], [signedInStorage("player-2"), heroViewNet()]]) {
        assert.equal((await readHeroViewsKept(SESSION, storage, using)).ok, true);
        assert.equal(storage.getItem(HERO_VIEW_KEY), null);
    }
});

test("a storage that is full still hands back the read hero view", async t => {
    t.mock.method(console, "warn", () => {});
    const storage = { ...signedInStorage(), setItem: () => { throw new Error("quota"); } };
    assert.equal((await readHeroViewsKept(SESSION, storage, heroViewNet())).ok, true);
});

test("a read that takes long says on the status line that it is still going, a quick one does not", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const quick = { textContent: "Reading" };
    assert.equal(await readWithWaitingLine(quick, async () => "done"), "done");
    t.mock.timers.tick(60000);
    assert.equal(quick.textContent, "Reading");
    const slow = { textContent: "Reading" };
    let finish;
    const reading = readWithWaitingLine(slow, () => new Promise(resolve => { finish = resolve; }));
    t.mock.timers.tick(3000);
    assert.match(slow.textContent, /^Still reading your cloud heroes/);
    finish("late");
    assert.equal(await reading, "late");
});

test("a malformed projection stays closed", async () => {
    const net = { fetch: async () => new Response(JSON.stringify({ output: { hero: {} } })) };
    assert.equal((await readHeroViews({ accessToken: "child-access" }, net)).ok, false);
});

test("the versioned wheel is fetched once for concurrent views and subsequent routes", async () => {
    const version = "2".repeat(64);
    const layout = { nodes: [], edges: [], backdrop: `backdrop-${"a".repeat(64)}.webp` };
    let reads = 0;
    const request = async (url, options) => {
        reads++;
        assert.equal(url, `/assets/wheel/layout-${version}.json`);
        assert.deepEqual(options, { cache: "force-cache" });
        return Response.json(layout);
    };
    const opening = loadWheel(version, request);
    assert.strictEqual(loadWheel(version, request), opening);
    assert.deepEqual(await opening, layout);
    assert.deepEqual(await loadWheel(version, request), layout);
    assert.equal(reads, 1);
});

test("an absent version does not fall back to another wheel", async () => {
    const version = "3".repeat(64);
    await assert.rejects(loadWheel(version, async () => new Response("", { status: 404 })), /Update the website/);
    await assert.rejects(loadWheel("../other", () => assert.fail("invalid version issued a request")), /Update the website/);
});

test("the node card displays the hero's values and distinguishes ownership from a grant", () => {
    const node = { type: "ATT_A" };
    const layout = { cards: { ATT_A: { name: "Stab", description: "Deals damage." } },
        words: { locked: "Locked", granted: "GRANTED", imbued: "IMBUED", level: "Level {level}" } };
    const baseline = { ATT_A: { effects: [{ label: "Damage", value: "100%" }], weapons: ["Sword"] } };
    const adjusted = { ATT_A: { level: 3, effects: [{ label: "Damage", value: "110%" }] } };
    assert.deepEqual(nodeCard(node, layout, baseline, adjusted, { learned: true }), {
        name: "Stab", description: "Deals damage.", weapons: ["Sword"],
        effects: adjusted.ATT_A.effects, level: "Level 3", status: "UNLOCKED",
    });
    assert.equal(nodeCard(node, layout, baseline, {}, undefined).status, "LOCKED");
    assert.equal(nodeCard(node, layout, baseline, {}, { granted: true }).status, "GRANTED · LOCKED");
    assert.equal(nodeCard(node, layout, baseline, adjusted, { granted: true, learned: true }).status, "IMBUED · UNLOCKED");
    assert.deepEqual(nodeCard(node, layout, baseline, {}, undefined).effects, baseline.ATT_A.effects);
});

test("the wheel close-up leaves 48 CSS pixels between square targets", () => {
    const layout = { size: 768, cardSpacing: 7.582 };
    const width = wheelWidth(layout);
    assert.ok(width * layout.cardSpacing / layout.size >= 48);
    assert.ok((width - 1) * layout.cardSpacing / layout.size < 48);
});

test("only a listed hero can open, and All heroes goes back to the list", () => {
    assert.equal(heroIndex("#hero-1", 2), 0);
    assert.equal(heroIndex("#hero-2", 2), 1);
    for (const hash of ["#hero-3", "#hero-0", "#hero--1", "#hero-2?x=1", "#heroes", ""]) {
        assert.equal(heroIndex(hash, 2), -1, hash);
    }
});

test("the chest route belongs to a listed hero and has a direct route back", () => {
    const { hero, chest } = heroLinks(1);
    assert.equal(hero, "#hero-2");
    assert.equal(chest, "#hero-2/chest");
    assert.equal(heroIndex(chest, 2), 1);
    assert.equal(heroIndex(chest, 1), -1);
    assert.equal(heroIndex("#hero-2/chest/extra", 2), -1);
});

test("unreadable chest items are distinct from an empty chest", () => {
    assert.equal(chestMessage({ items: [] }), "Your chest is empty.");
    assert.equal(chestMessage({ items: [{}] }), "");
    assert.match(chestMessage({ items: [], hasUnreadableItems: true }), /could not be read/);
    assert.match(chestMessage({ items: [{}], hasUnreadableItems: true }), /Some items/);
});

test("item pictures are local files from the hero catalogue", () => {
    const file = "6510f833cc66c5a4cb3f6cafd529527e.webp";
    assert.equal(pictureOf(file), `/assets/img/hero-items/${file}`);
    for (const invalid of [null, `../${file}`, `https://example.com/${file}`, file + "?query"]) {
        assert.equal(pictureOf(invalid), "");
    }
});

const markup = node => [node.tag, node.className, node.textContent, node.children.map(markup)];
const RING = { name: "<Galeshard>", summary: "Ring · Legendary · Lvl 28", slotIndex: 8,
    lines: ["Defense Rating: 94"], level: 28, rarity: 5, slot: "Ring" };

/** The paperdoll drawn for the items into a stand-in of the page's DOM: its grid and its item cards. */
function paperdollOf(items) {
    const previous = globalThis.document;
    globalThis.document = { createElement: tag => ({
        tag, children: [], attributes: {},
        append(...children) { this.children.push(...children); },
        replaceChildren(...children) { this.children = children; },
        removeAttribute(name) { delete this.attributes[name]; },
        setAttribute(name, value) { this.attributes[name] = value; },
        addEventListener(_, handler) { this.click = handler; },
    }) };
    try {
        const equipment = document.createElement("section");
        renderPaperdoll(equipment, items);
        const [grid, ...cards] = equipment.children;
        return { grid, cards, chest: chestItem(items[0]) };
    } finally {
        if (previous === undefined) delete globalThis.document;
        else globalThis.document = previous;
    }
}

test("equipment and chest open the same item card", () => {
    const { grid, cards: [card], chest } = paperdollOf([RING]);
    const [rings] = grid.children;
    const [button, emptyRing] = rings.children;
    assert.equal(grid.children.length, 9);
    assert.equal(emptyRing.attributes["aria-label"], "Ring slot empty");
    assert.equal(card.hidden, true);
    assert.equal(button.attributes["aria-controls"], card.id);
    button.click();
    assert.equal(card.hidden, false);
    assert.equal(button.attributes["aria-expanded"], "true");
    assert.deepEqual(markup(card), markup(chest.children[0].children[1]));
    assert.equal(card.children[0].textContent, "<Galeshard>");
    button.click();
    assert.equal(card.hidden, true);
});

test("the paperdoll shows no item level on the gear, and the item's card still names it", () => {
    const { grid, cards: [card] } = paperdollOf([RING]);
    const [rings] = grid.children;
    const [button] = rings.children;
    const shown = JSON.stringify(markup(button));
    assert.doesNotMatch(shown, /gear__level|28/);
    assert.equal(card.children[1].textContent, "Ring · Legendary · Lvl 28");
});

test("only the shared module creates item-card markup anywhere on the site", async () => {
    const root = new URL("../", import.meta.url);
    const paths = await readdir(root, { recursive: true });
    const markers = /gear__cell|item__name|item--rarity-|hero-item-body/;
    const files = paths.map(path => path.replaceAll("\\", "/")).filter(path =>
        !path.startsWith("tests/") && !path.startsWith("temp/") && !path.startsWith(".git/")
        && /\.(?:html|js|mjs)$/.test(path));
    const owners = [];
    for (const path of files) {
        const source = await readFile(new URL(path, root), "utf8");
        if (markers.test(source)) owners.push(path);
    }
    assert.deepEqual(owners, ["assets/js/paperdoll.js"]);
});

test("newer heroes have a generic title and keep their cloud backup date", () => {
    assert.equal(heroTitle({ status: "ready", details: { name: "Bran", level: 12 } }, 0), "Bran · Level 12");
    assert.equal(heroTitle({ status: "updateRequired" }, 1), "Cloud hero 2");
    assert.match(backupLine("2026-11-25T12:00:00Z"), /^Backed up Nov 25, 2026, .* from your phone$/);
    assert.equal(backupLine(""), "Backup date unavailable");
});

test("the text alternative distinguishes learned skills, passive nodes, and equipment grants", () => {
    const wheel = { nodes: [
        { id: "sword", name: "Slash" }, { id: "sword-again", name: "Slash" },
        { id: "dexterity", name: "+5 Dexterity", passive: true },
        { id: "dexterity-again", name: "+5 Dexterity", passive: true },
        { id: "guard", name: "Guard" }, { id: "unlearned", name: "Unlearned" },
    ] };
    const charted = [
        { id: "sword", level: 3, learned: true }, { id: "sword-again", level: 3, learned: true },
        { id: "dexterity", level: 0, learned: true }, { id: "dexterity-again", level: 0, learned: true },
        { id: "guard", level: 0, learned: false, granted: true },
    ];
    assert.deepEqual(chartedLabels(wheel, charted), ["Slash · Level 3", "+5 Dexterity ×2", "Guard · Granted by equipment"]);
});

test("both entry points lead to My heroes and hero details link back", async () => {
    const html = name => readFile(new URL(`../${name}.html`, import.meta.url), "utf8");
    assert.match(await html("index"), /data-heroes-link hidden><a href="\/hero.html">My heroes</);
    assert.match(await html("sign-in"), /id="signed-in" hidden>\s*<a[^>]+href="\/hero.html">My heroes</);
    const page = await html("hero");
    assert.match(page, /href="\/sign-in.html">&larr; Your account</);
    assert.match(page, /href="#heroes">&larr; All heroes</);
    assert.match(page, /id="hero-chest-link"[^>]*>Chest</);
    assert.match(page, /id="hero-chest-back"[^>]*>&larr; Back to hero</);
    assert.doesNotMatch(page, /<form\b|<input\b|<button\b/i);
});
