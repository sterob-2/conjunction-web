// The compendium's search, filters, links and pictures. The preview holds the book from the start; on the website it arrives
// only after the sign-in, when arena-gate.js has filled the results area.
"use strict";

const filters = { q: "", kind: "", act: "", element: "" };
let listed = [];
let itemByKey = new Map();
let openPage = null;

function matches(item) {
    const data = item.dataset;
    return data.name.includes(filters.q)
        && data.kind === filters.kind
        && (!filters.act || data.acts.split(" ").includes(filters.act))
        && (!filters.element || data.elements.split(" ").includes(filters.element));
}

function applyFilters() {
    let shown = 0;
    for (const item of listed) {
        item.hidden = !matches(item);
        shown += item.hidden ? 0 : 1;
    }
    document.querySelectorAll(".book__group").forEach(heading => heading.hidden = !hasShownEntry(heading));
    document.querySelector(".nothing").hidden = shown > 0;
}

function hasShownEntry(heading) {
    for (let row = heading.nextElementSibling; row && !row.matches(".book__group"); row = row.nextElementSibling)
        if (!row.hidden) return true;
    return false;
}

function selectTab(kind) {
    filters.kind = kind;
    document.querySelectorAll("[data-tab]").forEach(tab => tab.setAttribute("aria-selected", tab.dataset.tab === kind));
    applyFilters();
}

function open(key) {
    const item = itemByKey.get(key);
    if (!item) return;
    if (item.dataset.kind !== filters.kind) selectTab(item.dataset.kind);
    if (openPage) openPage.hidden = true;
    openPage = document.getElementById(key);
    openPage.hidden = false;
    listed.forEach(other => other.classList.toggle("is-current", other === item));
    document.querySelector(".book__empty").hidden = true;
    item.scrollIntoView({ block: "nearest" });
    if (window.matchMedia("(max-width: 640px)").matches) openPage.scrollIntoView();
}

function turnThePicture(art) {
    const pictures = [...art.querySelectorAll(".book__zoom")];
    const shown = pictures.findIndex(picture => !picture.hidden);
    const next = pictures[(shown + 1) % pictures.length];
    pictures.forEach(picture => picture.hidden = picture !== next);
    art.querySelector(".book__turn").textContent = next.firstElementChild.alt;
}

function enlarge(art, large) {
    large.replaceChildren(art.cloneNode(true));
    large.showModal();
}

function onPictureClick(event) {
    const large = document.querySelector(".book__large");
    const art = event.target.closest(".book__art");
    if (event.target.closest(".book__turn")) turnThePicture(art);
    else if (large.open) large.close();
    else if (art) enlarge(art, large);
}

function openFromAddress() {
    open(decodeURIComponent(location.hash.slice(1)));
}

function start() {
    listed = [...document.querySelectorAll(".book__item")];
    itemByKey = new Map(listed.map(item => [item.dataset.key, item]));
    document.querySelectorAll("[data-filter]").forEach(control => control.addEventListener("input", () => {
        filters[control.dataset.filter] = control.value.trim().toLowerCase();
        applyFilters();
    }));
    document.querySelectorAll("[data-tab]").forEach(tab => tab.addEventListener("click", () => selectTab(tab.dataset.tab)));
    document.addEventListener("click", onPictureClick);
    window.addEventListener("hashchange", openFromAddress);
    selectTab(document.querySelector("[data-tab]").dataset.tab);
    openFromAddress();
}

const lockedArea = document.getElementById("arena-results");
if (lockedArea) lockedArea.addEventListener("gate-opened", start, { once: true });
else start();
