// Unity and the tab's storage as the website's scripts meet them, for the tests: no network, no browser.

/** Unity as the page meets it: each call is answered by the first route whose method and path match. */
export function unityAt(routes, now) {
    const calls = [];
    const fetch = async (url, init) => {
        calls.push({ url, method: init.method, headers: init.headers, body: init.body && JSON.parse(init.body) });
        const route = routes.find(r => r.method === init.method && url.includes(r.path));
        if (!route) throw new Error(`no route for ${init.method} ${url}`);
        if (route.unreached) throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify(route.answer ?? {}), { status: route.status ?? 200 });
    };
    return { net: { fetch, now: () => now }, calls };
}

export function memoryStorage(seed = {}) {
    const items = new Map(Object.entries(seed));
    return {
        getItem: key => items.has(key) ? items.get(key) : null,
        setItem: (key, value) => items.set(key, String(value)),
        removeItem: key => items.delete(key),
        items,
    };
}
