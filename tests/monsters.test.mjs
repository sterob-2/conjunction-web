import assert from "node:assert/strict";
import { test } from "node:test";
import { chronicleCard, countLine, killsLine, monsterIndex, monsterLink, pictureUrl, renderEntry, unreadLine } from "../assets/js/monsters.js";
import { readMonsterDiary } from "../assets/js/web-session.js";

const picture = letter => `${letter.repeat(32)}.webp`;
const WOLF = {
    species: "MNT_WOLF", name: "Wolf", category: "Animal", tier: "researched", picture: picture("a"),
    areas: [{ name: "Edge of the Forest", map: picture("c") }],
    heroes: [{ name: "Birch", kills: 5 }, { name: "Rowan", kills: 1 }],
    card: {
        title: "Wolf, Lvl 1", hp: 16, damage: "2 - 4", attackRating: 38, defenseRating: 30, specials: ["Frenzy"],
        resistances: ["Physical", "Fire", "Cold", "Lightning", "Poison", "Light", "Dark"].map(label => ({ label, percent: 0 })),
    },
};
const SPIDER = { species: "MNT_SPIDER", name: "Spider", category: "Animal", tier: "sighted", picture: picture("b"),
    areas: [], heroes: [{ name: "Rowan", kills: 0 }] };

function node(tag) {
    return {
        tag, children: [], attributes: {}, className: "", textContent: "",
        style: { values: {}, setProperty(name, value) { this.values[name] = value; } },
        append(...items) { this.children.push(...items); },
        replaceChildren(...items) { this.children = items; },
        setAttribute(name, value) { this.attributes[name] = value; },
    };
}

function withDocument(run) {
    const previous = globalThis.document;
    globalThis.document = { createElement: node };
    try {
        return run();
    } finally {
        if (previous === undefined) delete globalThis.document;
        else globalThis.document = previous;
    }
}

const texts = root => typeof root === "string" ? [root] : [root.textContent, ...root.children.flatMap(texts)].filter(Boolean);
const pictures = root => typeof root === "string" ? [] : [root.src, ...root.children.flatMap(pictures)].filter(Boolean);

test("Cloud Code receives the access token and no identifier, and a malformed diary stays closed", async () => {
    const view = { monsters: [], frame: picture("f"), heroesRead: 0, heroesUnreadable: 0 };
    const net = { fetch: async (url, request) => {
        assert.match(url, /\/modules\/HeroView\/Monsters$/);
        assert.equal(request.headers.Authorization, "Bearer child-access");
        assert.deepEqual(JSON.parse(request.body), { params: {} });
        return new Response(JSON.stringify({ output: JSON.stringify(view) }));
    } };
    assert.deepEqual(await readMonsterDiary({ playerId: "excluded", accessToken: "child-access" }, net), { ok: true, view });
    const closed = { fetch: async () => new Response(JSON.stringify({ output: { heroes: [] } })) };
    assert.equal((await readMonsterDiary({ accessToken: "child-access" }, closed)).ok, false);
});

test("the route picks a listed monster and falls back to the first", () => {
    const monsters = [WOLF, SPIDER];
    assert.equal(monsterIndex("#MNT_SPIDER", monsters), 1);
    for (const hash of ["", "#MNT_UNKNOWN", "#MNT_SPIDER?x=1", "#spider"]) assert.equal(monsterIndex(hash, monsters), 0, hash);
    assert.equal(monsterLink(WOLF), "#MNT_WOLF");
    assert.throws(() => monsterLink({ species: "x\" onfocus=\"" }));
});

test("only a content-named picture becomes a URL", () => {
    assert.equal(pictureUrl(picture("a")), `/assets/img/monsters/${picture("a")}`);
    for (const bad of ["../x.webp", "https://evil.example/a.webp", "a.webp", `${"a".repeat(32)}.png`]) assert.throws(() => pictureUrl(bad), bad);
});

test("the lines say what a hero did", () => {
    assert.equal(killsLine(0), "Met, not defeated yet");
    assert.equal(killsLine(1), "1 kill");
    assert.equal(killsLine(5), "5 kills");
    assert.equal(countLine(1), "1 monster met across your heroes");
    assert.equal(countLine(3), "3 monsters met across your heroes");
    assert.equal(unreadLine(0), "");
    assert.match(unreadLine(2), /^2 heroes could not be read/);
});

test("a researched monster shows its sheet, a sighted one only name and category; the card holds no picture", () => withDocument(() => {
    const researched = chronicleCard(WOLF, picture("f"));
    assert.deepEqual(texts(researched).slice(0, 2), ["Wolf, Lvl 1", "Stats"]);
    assert.ok(texts(researched).includes("38"));
    assert.ok(texts(researched).includes("Frenzy"));
    assert.ok(texts(researched).includes("Fire 0%  ·  Cold 0%"));
    assert.equal(researched.style.values["--monster-frame"], `url("/assets/img/monsters/${picture("f")}")`);
    const sighted = chronicleCard(SPIDER, picture("f"));
    assert.deepEqual(texts(sighted), ["Spider", "Animal"]);
    assert.deepEqual(pictures(researched), []);
    assert.deepEqual(pictures(sighted), []);
}));

test("the entry shows card, picture, area and each hero's kills", () => withDocument(() => {
    const entry = node("article");
    renderEntry(entry, WOLF, picture("f"));
    const words = texts(entry);
    for (const expected of ["Wolf", "Researched", "Chronicle card", "Portrait", "Area", "Edge of the Forest", "Heroes who met it", "Birch", "5 kills", "Rowan", "1 kill"]) {
        assert.ok(words.includes(expected), expected);
    }
    assert.ok(pictures(entry).includes(`/assets/img/monsters/${picture("c")}`));
    renderEntry(entry, SPIDER, picture("f"));
    assert.ok(texts(entry).includes("Silhouette"));
    assert.ok(texts(entry).includes("Met, not defeated yet"));
    assert.deepEqual(pictures(entry).filter(src => src.includes(picture("a"))), []);
}));
