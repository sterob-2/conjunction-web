// A locked page (an arena results page, the compendium) ships with only its heading and the sign-in panel; this fills its
// results area from the Cloud Save item the area names, read with the website session this browser keeps
// (arena-access.js), and otherwise keeps the panel, whose button leads to the sign-in and back.
import { openResults } from "./arena-access.js";
import { signInHrefFor } from "./arena-return.js";
import { browserNet, openDeviceStorage } from "./browser.js";

const page = {
    results: document.getElementById("arena-results"),
    gate: document.getElementById("arena-gate"),
    line: document.getElementById("arena-gate-line"),
    signIn: document.getElementById("arena-gate-sign-in"),
};

const offerSignIn = () => page.signIn.href = signInHrefFor(location.pathname + location.hash);
offerSignIn();
// Another entry's or hero's link opened in this tab changes the fragment alone, without a new load.
addEventListener("hashchange", offerSignIn);
openResults(openDeviceStorage(), browserNet, page.results.dataset.results).then(show).catch(unexpected => {
    console.error("The page's content could not be opened:", unexpected);
    showGate("This page could not be opened. Reload it to try again.");
});

function show(outcome) {
    if (outcome.status === "shown") return showResults(outcome.page);
    showGate(outcome.line);
}

/** The content the game repo wrote, and a week page's week for arena-hero.js, which renders the hero the address names.
 * A page whose script reads the content (the compendium) starts on "gate-opened". */
function showResults({ results, week }) {
    page.results.innerHTML = results;
    if (week) page.results.dispatchEvent(new CustomEvent("arena-week", { detail: week }));
    page.gate.hidden = true;
    page.results.hidden = false;
    page.results.dispatchEvent(new CustomEvent("gate-opened"));
    // The hero the address names exists only now: navigating to the same fragment again lets :target and the scroll
    // find him.
    if (location.hash) location.replace(location.href);
}

function showGate(line) {
    page.results.hidden = true;
    page.gate.hidden = false;
    page.line.textContent = line;
    page.line.hidden = line.length === 0;
}
