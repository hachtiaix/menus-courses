// Garde-fous sur app.js (pas de tests d'écran) : erreurs déjà arrivées, à ne pas refaire.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const app = fs.readFileSync(__dirname + "/../app.js", "utf8");
const sw = fs.readFileSync(__dirname + "/../sw.js", "utf8");
const html = fs.readFileSync(__dirname + "/../index.html", "utf8");

test("même version dans app.js et sw.js (sinon les téléphones ne se mettent pas à jour)", () => {
  const a = app.match(/VERSION="(v\d+)"/), s = sw.match(/const V="(v\d+)"/);
  assert.ok(a && s);
  assert.equal(a[1], s[1]);
});

test("la barre du haut ne réutilise aucun nom interne (id) des fenêtres (bug du bouton 🆕, v292)", () => {
  const ids = (src) => [...src.matchAll(/\bid="([A-Za-z][\w-]*)"/g)].map((m) => m[1]);
  const top = [...app.matchAll(/\$\("#title"\)\.innerHTML=`([^`]*)`/g)].flatMap((m) => ids(m[1]));
  const count = (id) => (app.match(new RegExp(`\\bid="${id}"`, "g")) || []).length;
  for (const id of top) assert.equal(count(id), 1, `id « ${id} » défini aussi ailleurs`);
});

test("chaque élément cherché par son id existe quelque part", () => {
  const defined = new Set([...(app + html).matchAll(/\bid="([\w-]+)"/g)].map((m) => m[1]));
  const used = [...app.matchAll(/(?:\$\(|on\()"#([\w-]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(used.filter((u) => !defined.has(u)))], []);
});
