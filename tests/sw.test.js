// La copie gardée par l'app (sw.js) doit renvoyer la vidéo par morceaux (206) : Safari ne lit pas une vidéo sinon,
// et l'écran de l'iPad s'éteint pendant une recette.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const vm = require("vm");

function loadSW(store) {
  const handlers = {};
  const cache = { put: async (k, r) => { store.set(String(k), r); }, match: async (k) => store.get(String(k)) };
  const ctx = {
    self: { addEventListener: (t, f) => { handlers[t] = f; }, skipWaiting() {}, clients: { claim() {} } },
    caches: { open: async () => cache, match: async (k) => store.get(typeof k === "string" ? k : k.url), keys: async () => [] },
    location: { origin: "https://exemple.test" },
    fetch: async () => { throw new Error("pas de réseau dans le test"); },
    URL, Response, Request, Headers, Promise, String, Math, console,
  };
  vm.runInNewContext(fs.readFileSync(__dirname + "/../sw.js", "utf8"), ctx);
  return handlers;
}
async function ask(handlers, url, range) {
  let res;
  const e = { request: new Request(url, range ? { headers: { Range: range } } : {}), respondWith: (p) => { res = p; }, waitUntil() {} };
  handlers.fetch(e);
  return res && (await res);
}

test("vidéo demandée par morceaux : réponse 206 découpée dans la copie gardée", async () => {
  const url = "https://exemple.test/eveil.mp4", body = new Uint8Array(1000).map((_, i) => i % 256);
  const store = new Map([[url, new Response(body, { headers: { "Content-Type": "video/mp4" } })]]);
  const h = loadSW(store);
  const r1 = await ask(h, url, "bytes=0-1");
  assert.equal(r1.status, 206);
  assert.equal(r1.headers.get("Content-Range"), "bytes 0-1/1000");
  assert.equal((await r1.arrayBuffer()).byteLength, 2);
  const r2 = await ask(h, url, "bytes=990-");
  assert.equal(r2.headers.get("Content-Range"), "bytes 990-999/1000");
  assert.deepEqual([...new Uint8Array(await r2.arrayBuffer())], [...body.slice(990)]);
  const r3 = await ask(h, url, "bytes=-10");
  assert.equal(r3.headers.get("Content-Range"), "bytes 990-999/1000");
  assert.equal((await ask(h, url, "bytes=5000-")).status, 416);
});
