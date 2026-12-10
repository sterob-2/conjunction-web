import { UPDATE } from "./paperdoll.js";

const TARGET_SIZE = 48;
const DIRECTIONS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

function element(tag, className = "", text = "") {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
}

export function wheelWidth(layout) {
    return Math.ceil(layout.size * TARGET_SIZE / layout.cardSpacing);
}

export function nodeCard(node, layout, baseline, adjusted, charted) {
    const { name, description } = layout.cards[node.type];
    const { effects, weapons } = baseline[node.type];
    const skill = adjusted[node.type];
    const taken = charted?.learned;
    const state = taken ? "UNLOCKED" : layout.words.locked.toUpperCase();
    const grant = charted?.granted ? (taken ? layout.words.imbued : layout.words.granted) : "";
    return {
        name, description, weapons,
        status: grant ? `${grant} · ${state}` : state,
        level: skill ? layout.words.level.replace("{level}", skill.level) : "",
        effects: skill?.effects ?? effects,
    };
}

export function inspectWheel(canvas, layout, baseline, hero) {
    const width = wheelWidth(layout);
    if (!Number.isFinite(width) || width < TARGET_SIZE || !hero.wheelSkills ||
        layout.nodes.some(node => !layout.cards?.[node.type] || !baseline[node.type])) throw new Error(UPDATE);

    const inspector = element("div", "wheel-inspector");
    const guide = element("div", "wheel-guide");
    const overview = element("button", "wheel-overview");
    overview.type = "button";
    overview.setAttribute("aria-label", "Center the wheel close-up");
    const map = canvas.cloneNode();
    map.setAttribute("aria-hidden", "true");
    map.getContext("2d").drawImage(canvas, 0, 0);
    overview.append(map);
    guide.append(overview, element("p", "", "Tap the overview to jump to a part of the wheel. Scroll the close-up to move around, and tap a node for details."));

    const viewport = element("div", "wheel-viewport");
    const surface = element("div", "wheel-surface");
    surface.style.width = `${width}px`;
    surface.style.setProperty("--wheel-target-size", `${TARGET_SIZE}px`);
    surface.append(canvas);
    viewport.append(surface);

    const card = element("div", "wheel-card");
    card.setAttribute("aria-live", "polite");
    const picked = new Map(hero.charted.map(node => [node.id, node]));
    const buttons = new Map();
    let active;
    function select(node) {
        const button = buttons.get(node.id);
        if (button === active) return;
        if (active) {
            active.tabIndex = -1;
            active.setAttribute("aria-pressed", "false");
        }
        active = button;
        active.tabIndex = 0;
        active.setAttribute("aria-pressed", "true");
        showCard(card, nodeCard(node, layout, baseline, hero.wheelSkills, picked.get(node.id)));
    }

    for (const node of layout.nodes) {
        const button = element("button", "wheel-node");
        button.type = "button";
        button.tabIndex = -1;
        button.style.left = `${100 * node.x / layout.size}%`;
        button.style.top = `${100 * node.y / layout.size}%`;
        button.setAttribute("aria-label", node.name);
        button.setAttribute("aria-pressed", "false");
        button.addEventListener("pointerenter", event => {
            if (event.pointerType === "mouse") select(node);
        });
        button.addEventListener("focus", () => select(node));
        button.addEventListener("click", event => {
            select(node);
            if (event.pointerType === "touch") card.scrollIntoView({ block: "nearest" });
        });
        button.addEventListener("keydown", event => {
            const direction = DIRECTIONS[event.key];
            if (!direction) return;
            event.preventDefault();
            const next = closest(layout.nodes, node, direction);
            if (next) buttons.get(next.id).focus();
        });
        buttons.set(node.id, button);
        surface.append(button);
    }

    function jump(point) {
        const node = closest(layout.nodes, point);
        select(node);
        viewport.scrollTo((node.x / layout.size) * width - viewport.clientWidth / 2,
            (node.y / layout.size) * width - viewport.clientHeight / 2);
    }
    const center = { x: layout.size / 2, y: layout.size / 2 };
    overview.addEventListener("click", event => {
        const rect = map.getBoundingClientRect();
        jump(event.detail ? { x: layout.size * (event.clientX - rect.left) / rect.width,
            y: layout.size * (event.clientY - rect.top) / rect.height } : center);
    });
    inspector.append(guide, viewport, card);
    requestAnimationFrame(() => { if (inspector.isConnected) jump(center); });
    return inspector;
}

function closest(nodes, point, direction) {
    let best;
    let distance = Infinity;
    for (const node of nodes) {
        const dx = node.x - point.x;
        const dy = node.y - point.y;
        if (direction && dx * direction[0] + dy * direction[1] <= 0) continue;
        const square = dx * dx + dy * dy;
        if (square < distance) {
            best = node;
            distance = square;
        }
    }
    return best;
}

function showCard(card, node) {
    const title = element("h4", "", node.name);
    const status = element("p", "wheel-card-status", [node.status, node.level].filter(Boolean).join(" · "));
    const effects = element("ul", "wheel-effects");
    effects.append(...node.effects.map(({ label, value }) => {
        const row = element("li");
        row.append(element("span", "", label), element("strong", "", value));
        return row;
    }));
    card.replaceChildren(title, status);
    if (node.description) card.append(element("p", "", node.description.replace(/\*([^*]+)\*/g, "$1")));
    if (node.effects.length) card.append(effects);
    if (node.weapons.length) card.append(element("p", "wheel-weapons", node.weapons.join(" · ")));
}
