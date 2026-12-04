// An arena results page ships with only its heading and the sign-in panel; this fills its results area from the Cloud
// Save item the area names, read with the website session this browser keeps (arena-access.js), and otherwise keeps the
// panel, whose button leads to the sign-in and back.
import { openResults } from "./arena-access.js";
import { signInHrefFor } from "./arena-return.js";
import { browserNet, openDeviceStorage } from "./browser.js";

const page = {
    results: document.getElementById("arena-results"),
    gate: document.getElementById("arena-gate"),
    line: document.getElementById("arena-gate-line"),
    signIn: document.getElementById("arena-gate-sign-in"),
};

page.signIn.href = signInHrefFor(location.pathname + location.hash);
openResults(openDeviceStorage(), browserNet, page.results.dataset.results).then(show).catch(unexpected => {
    console.error("The arena results could not be opened:", unexpected);
    showGate("The results could not be opened. Reload the page to try again.");
});

function show(outcome) {
    if (outcome.status === "shown") return showResults(outcome.page);
    showGate(outcome.line);
}

/** The results the job wrote, and a week page's week for arena-hero.js, which renders the hero the address names. */
function showResults({ results, week }) {
    page.results.innerHTML = results;
    if (week) page.results.dispatchEvent(new CustomEvent("arena-week", { detail: week }));
    page.gate.hidden = true;
    page.results.hidden = false;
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
