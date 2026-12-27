/**
 * The drawing on a card, 2026-12-27. Two screens and an agent save to one
 * database here, and nobody may lose an item. The real merge is SQL, tested in
 * the todo repo (supabase/tests/task_sketches.sql); `base` follows its rules.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeSync } from "../sketch/sync.js";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf-8");
const js = readFileSync(new URL("../sketch.js", import.meta.url), "utf-8");
const el = (id, version = 1, more = {}) => ({ id, version, versionNonce: 1, ...more });
const later = ms => new Promise(done => setTimeout(done, ms));
const beats = (n, o) => !o || n.version > o.version || (n.version === o.version && n.versionNonce < o.versionNonce);
const merge = (into, list) => { for (const e of list) if (beats(e, into.get(e.id))) into.set(e.id, { ...e }); };

function base() {
  const all = new Map();
  const db = {
    all, rev: 0, png_rev: 0, down: false,
    save(list) {
      if (db.down) throw new Error("offline");
      const was = db.rev, lost = list.filter(e => all.has(e.id) && beats(all.get(e.id), e)).map(e => e.id);
      if (list.some(e => beats(e, all.get(e.id)))) db.rev++;
      merge(all, list);
      return { rev: db.rev, was, lost };
    },
    row: () => (db.rev ? { elements: [...all.values()].map(e => ({ ...e })), rev: db.rev, png_rev: db.png_rev } : null),
  };
  return db;
}

function screen(db, { slow = 1 } = {}) {
  const on = new Map(), said = [], pictures = [];
  let kept = null;
  const sync = makeSync({
    mine: () => [...on.values()], takeIn: list => merge(on, list),
    save: async list => { const copy = structuredClone(list); await later(slow); return db.save(copy); },
    load: async () => { await later(slow); return db.row(); },
    revNow: async () => db.row(),
    picture: async rev => { pictures.push({ rev, items: on.size }); db.png_rev = rev; },
    keep: list => { kept = list; }, status: s => said.push(s), wait: 5, longest: 20, pictureWait: 5,
  });
  return { on, sync, said, pictures, get kept() { return kept; }, draw(e) { on.set(e.id, e); sync.changed(); } };
}

describe("two screens and an agent", () => {
  it("keeps everyone's items when they save at the same moment", async () => {
    const db = base(), a = screen(db, { slow: 8 }), b = screen(db, { slow: 3 });
    a.sync.start(null); b.sync.start(null);
    for (let i = 0; i < 10; i++) { a.draw(el(`a${i}`)); b.draw(el(`b${i}`)); if (i === 5) db.save([el("agent")]); await later(4); }
    await later(80);
    await a.sync.look(); await b.sync.look();
    for (const all of [db.all, a.on, b.on]) assert.equal(all.size, 21);
    await a.sync.finish(); await b.sync.finish();
  });

  it("shows an agent's note without a change of his own, and makes the picture again", async () => {
    const db = base(), a = screen(db);
    a.sync.start(null); a.draw(el("mine")); await later(30);
    db.save([el("note")]);
    await a.sync.look(); await later(20);
    assert.ok(a.on.has("note"));
    assert.deepEqual(a.pictures.at(-1), { rev: 2, items: 2 });
    await a.sync.finish();
  });

  it("takes the other screen's version when it is newer, removed items too", async () => {
    const db = base(), a = screen(db);
    db.save([el("x", 1)]); a.sync.start(db.row()); merge(a.on, db.row().elements);
    db.save([el("x", 5, { isDeleted: true })]);
    a.draw(el("x", 2)); await later(30);
    assert.equal(a.on.get("x").isDeleted, true);
    await a.sync.finish();
  });
});

describe("without a connection", () => {
  it("keeps the strokes on the device, says so, and saves them when it is back", async () => {
    const db = base(), a = screen(db);
    a.sync.start(null); db.down = true; a.draw(el("mine"));
    await later(20);
    assert.equal(a.said.at(-1), "failed");
    assert.deepEqual(a.kept.map(e => e.id), ["mine"]);
    db.down = false; await a.sync.push();
    assert.equal(a.kept, null); assert.ok(db.all.has("mine"));
    await a.sync.finish();
  });
  it("going back fails loudly, so the card can say it", async () => {
    const db = base(), a = screen(db);
    a.sync.start(null); db.down = true; a.draw(el("mine"));
    await assert.rejects(a.sync.finish(), /offline/);
    assert.equal(a.kept.length, 1);
  });
  it("opening and closing without drawing saves nothing", async () => {
    const db = base(), a = screen(db);
    a.sync.start(null); a.sync.changed(); await a.sync.finish();
    assert.equal(db.rev, 0);
  });
});

describe("on the page", () => {
  it("loads the drawing board only when a sketch is opened", () => {
    assert.doesNotMatch(html, /\/sketch\/board|excalidraw/i);
    assert.match(js, /import\('\/sketch\/board\.js'\)/);
  });
  it("has the field in the card, hidden until the table answers", () => {
    assert.match(html, /id="edit-sketch-field" hidden/);
    assert.match(html, /id="sketch"[^>]*hidden/);
  });
  it("marks only cards that have one", () => {
    const part = js.slice(js.indexOf("// --- sketch helpers ---"), js.indexOf("// --- end sketch helpers ---"));
    const { sketchMark } = new Function(`${part}; return { sketchMark };`)();
    assert.equal(sketchMark(false), "");
    assert.match(sketchMark(true), /Has a sketch/);
  });
});
