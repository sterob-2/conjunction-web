// The browser's parts the sign-in pages hand to web-session.js: the network with the clock, and the device's storage.

export const browserNet = Object.freeze({ fetch: (url, init) => window.fetch(url, init), now: () => Date.now() });

/** The browser's local storage, which every tab and visit of this device and browser shares; where the browser blocks
 * it, the page's memory, so signing in still works until reload. */
export function openDeviceStorage() {
    try {
        const device = window.localStorage;
        device.getItem("");
        return device;
    } catch (blocked) {
        console.warn("This browser blocks the local storage; the website session lives in the page only:", blocked);
        const items = new Map();
        return {
            getItem: key => items.get(key) ?? null,
            setItem: (key, value) => items.set(key, String(value)),
            removeItem: key => items.delete(key),
        };
    }
}
