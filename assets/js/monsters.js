import { browserNet, openDeviceStorage } from "./browser.js";
import { endsTheSession, forgetSession, readMonsterDiary, refreshAccess, renewSession, restoreSession } from "./web-session.js";

const ART = "/assets/img/monsters/";
const PICTURE_FILE = /^[a-f0-9]{32}\.webp$/;
const SPECIES = /^MNT_[A-Z0-9_]+$/;
const TRY_AGAIN = "Your monsters could not be read. Reload the page to try again.";
const TIER_WORDS = { sighted: "Sighted", defeated: "Defeated", researched: "Researched" };
const RESISTANCE_PAIRS = [["Fire", "Cold"], ["Lightning", "Poison"], ["Light", "Dark"]];

export function pictureUrl(file) {
    if (!PICTURE_FILE.test(file)) throw new Error("The monster picture has an unexpected name");
    return ART + file;
}

/** The listed monster a route names; the first one when it names none. */
export function monsterIndex(hash, monsters) {
    const wanted = /^#(MNT_[A-Z0-9_]+)$/.exec(hash)?.[1];
    return Math.max(0, monsters.findIndex(monster => monster.species === wanted));
}

export function monsterLink(monster) {
    if (!SPECIES.test(monster.species)) throw new Error("The monster has an unexpected id");
    return `#${monster.species}`;
}

export function killsLine(kills) {
    if (kills === 0) return "Met, not defeated yet";
    return kills === 1 ? "1 kill" : `${kills} kills`;
}

export function countLine(count) {
    return count === 1 ? "1 monster met across your heroes" : `${count} monsters met across your heroes`;
}

export function unreadLine(count) {
    return count === 0 ? "" : count === 1 ? "1 hero could not be read from its cloud backup and adds nothing here."
        : `${count} heroes could not be read from their cloud backups and add nothing here.`;
}

export function tierWord(tier) {
    return TIER_WORDS[tier];
}

function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function picture(file, className, alt) {
    const image = element("img", className);
    image.src = pictureUrl(file);
    image.alt = alt;
    return image;
}

function statCell(label, value) {
    return withChildren(element("div", "mcard__stat"), element("dt", "", label), element("dd", "", String(value)));
}

function withChildren(parent, ...children) {
    parent.append(...children);
    return parent;
}

function sheet(card, category) {
    const stats = withChildren(element("dl", "mcard__stats"), ...[["HP", card.hp], ["Damage", card.damage],
        ["Attack Rating", card.attackRating], ["Defense Rating", card.defenseRating]].map(([label, value]) => statCell(label, value)));
    const resistance = new Map(card.resistances.map(row => [row.label, `${row.label} ${row.percent}%`]));
    const rows = [[resistance.get("Physical")], ...RESISTANCE_PAIRS.map(pair => pair.map(label => resistance.get(label)))]
        .map(parts => element("p", "mcard__resist", parts.join("  ·  ")));
    const parts = [element("h4", "", "Stats"), stats];
    if (card.specials.length) {
        parts.push(element("h4", "", "Specials"),
            withChildren(element("ul", "mcard__specials"), ...card.specials.map(name => element("li", "", name))));
    }
    parts.push(element("h4", "", "Resistances"), ...rows, element("p", "mcard__category", category));
    return withChildren(element("div", "mcard__sheet"), ...parts);
}

/** The game's Chronicle card at the tier the heroes reached: name, and at Researched its stat sheet; the picture stands beside it. */
export function chronicleCard(monster, frame) {
    const card = withChildren(element("div", "mcard"), element("p", "mcard__title", monster.card?.title ?? monster.name));
    card.style.setProperty("--monster-frame", `url("${pictureUrl(frame)}")`);
    if (monster.card) card.append(sheet(monster.card, monster.category));
    else card.append(element("p", "mcard__category", monster.category));
    return card;
}

function areaFigure(area) {
    return withChildren(element("figure", "diary__area"), picture(area.map, "diary__map", `Map of ${area.name}`),
        element("figcaption", "", area.name));
}

function heroRow(hero) {
    return withChildren(element("li", ""), element("span", "", hero.name), element("span", "", killsLine(hero.kills)));
}

export function renderEntry(entry, monster, frame) {
    const tier = withChildren(element("h2", ""), monster.name, element("span", `tier tier--${monster.tier}`, tierWord(monster.tier)));
    tier.tabIndex = -1;
    const pictureTitle = monster.card || monster.tier === "defeated" ? "Portrait" : "Silhouette";
    entry.replaceChildren(tier, withChildren(element("div", "diary__columns"),
        withChildren(element("section", ""), element("h3", "", pictureTitle),
            picture(monster.picture, "diary__picture", `${monster.name} ${pictureTitle.toLowerCase()}`)),
        withChildren(element("div", "diary__details"),
            withChildren(element("section", ""), element("h3", "", "Chronicle card"), chronicleCard(monster, frame)),
            withChildren(element("section", ""), element("h3", "", monster.areas.length === 1 ? "Area" : "Areas"),
                withChildren(element("div", "diary__areas"), ...monster.areas.map(areaFigure))),
            withChildren(element("section", ""), element("h3", "", "Heroes who met it"),
                withChildren(element("ul", "diary__heroes"), ...monster.heroes.map(heroRow))))));
    return tier;
}

function directoryItem(monster, selected) {
    const link = withChildren(element("a", ""), picture(monster.picture, "diary__thumb", ""), element("span", "", monster.name));
    link.href = monsterLink(monster);
    if (selected) link.setAttribute("aria-current", "true");
    return withChildren(element("li", ""), link);
}

function start(page, storage) {
    const logIn = () => {
        page.status.textContent = "Sign in to see your monsters.";
        page.signIn.hidden = false;
    };
    const show = async () => {
        const kept = restoreSession(storage, browserNet.now());
        if (!kept) return logIn();
        const refreshed = await refreshAccess(kept, browserNet);
        if (refreshed.status !== "signedIn") {
            if (!endsTheSession(refreshed.failure)) {
                page.status.textContent = TRY_AGAIN;
                return;
            }
            forgetSession(storage);
            return logIn();
        }
        if (!renewSession(storage, refreshed.session)) return logIn();
        const result = await readMonsterDiary(refreshed.session, browserNet);
        if (!result.ok) {
            page.status.textContent = TRY_AGAIN;
            return;
        }
        showDiary(page, result.view);
    };
    show().catch(() => {
        page.status.hidden = false;
        page.status.textContent = TRY_AGAIN;
    });
    window.addEventListener("pagehide", () => {
        page.diary.hidden = true;
    });
    window.addEventListener("pageshow", event => {
        if (event.persisted) location.reload();
    });
}

function showDiary(page, { monsters, frame, heroesRead, heroesUnreadable }) {
    page.unread.textContent = unreadLine(heroesUnreadable);
    page.unread.hidden = !page.unread.textContent;
    if (monsters.length === 0) {
        page.status.textContent = heroesRead === 0 ? "No cloud backups yet. On your phone, turn on cloud backup in Settings."
            : "None of your heroes has met a monster yet.";
        return;
    }
    page.status.hidden = true;
    page.count.textContent = countLine(monsters.length);
    page.count.hidden = false;
    page.diary.hidden = false;
    const route = focus => {
        const index = monsterIndex(location.hash, monsters);
        page.directory.replaceChildren(...monsters.map((monster, at) => directoryItem(monster, at === index)));
        const heading = renderEntry(page.entry, monsters[index], frame);
        if (focus) heading.focus();
    };
    route(false);
    window.addEventListener("hashchange", () => route(true));
}

if (typeof document !== "undefined") {
    const page = {
        status: document.getElementById("monsters-status"), signIn: document.getElementById("monsters-sign-in"),
        count: document.getElementById("monsters-count"), unread: document.getElementById("monsters-unread"),
        diary: document.getElementById("monsters-diary"), directory: document.getElementById("monsters-directory"),
        entry: document.getElementById("monster-entry"),
    };
    start(page, openDeviceStorage());
}
