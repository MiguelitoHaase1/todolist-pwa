/**
 * Saves that fail must say so (review of 5f6d56f7 and 84430bc4, 2026-12-14).
 *
 * Since the lock, a save can fail in new ways: the session couldn't be renewed,
 * or it ended. A card that says "Done" and is back tomorrow is worse than an error.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf-8");
const fn = (name) => {
  const at = html.indexOf(`function ${name}(`);
  assert.ok(at > 0, `${name} is missing`);
  return html.slice(at, html.indexOf("\n  }", at) + 4);
};

/** Runs the real closeTask with a save that fails or works. */
async function close({ saves, status = "done", undoAfter = false }) {
  const log = { toasts: [], saved: [], reloads: 0, noteOpen: false, undo: null };
  const run = new Function("log", "saves", `
    let tasks = [{ id: "a", title: "A" }, { id: "b", title: "B" }];
    let orderWrites = Promise.resolve();
    const document = { getElementById: () => ({ value: "" }) };
    const buildBoard = () => {}, emitEvent = () => {}, truncate = (t) => t, console = { error() {} };
    const toast = (text, undo) => { log.toasts.push(text); if (undo) log.undo = undo; };
    const openDoneNote = () => { log.noteOpen = true; }, closeDoneNote = () => { log.noteOpen = false; };
    const loadTasks = () => { log.reloads++; };
    const patchTask = async (id, u) => { if (!saves.shift()) throw new Error("no"); log.saved.push(u.status); };
    ${fn("inOrder")}
    async ${fn("closeTask")}
    return { closeTask, ids: () => tasks.map((t) => t.id).sort().join(), settled: () => orderWrites };
  `)(log, saves);
  await run.closeTask("a", status);
  if (undoAfter) { log.undo(); await run.settled(); await new Promise((r) => setTimeout(r)); }
  return { ...log, ids: run.ids() };
}

describe("Done and Drop", () => {
  it("take the card away when the save works", async () => {
    const r = await close({ saves: [true] });
    assert.equal(r.ids, "b");
    assert.deepEqual(r.saved, ["done"]);
    assert.equal(r.noteOpen, true);
  });
  for (const status of ["done", "dropped"]) {
    it(`put the card back and say so when "${status}" isn't saved`, async () => {
      const r = await close({ saves: [false], status });
      assert.equal(r.ids, "a,b");
      assert.match(r.toasts.at(-1), /Not saved/);
      assert.equal(r.noteOpen, false);
    });
  }
  it("say so when the undo isn't saved", async () => {
    const r = await close({ saves: [true, false], undoAfter: true });
    assert.match(r.toasts.at(-1), /Undo failed/);
    assert.equal(r.reloads, 1);
  });
  it("is the one way a card gets closed", () => {
    assert.equal(html.match(/closeTask\(/g).length, 4); // the function, ✓, ✕ and Drop in the sheet
    assert.doesNotMatch(html, /best effort \*\/ \}/);
  });
});

describe("other saves", () => {
  it("removing a file checks that a file was removed", () => {
    assert.match(fn("deleteAttachment"), /\(await res\.json\(\)\)\.length === 0/);
  });
  it("a session that ended shows the sign-in, and sends nothing without a name", () => {
    assert.match(fn("renewSession"), /showGate\('sign-in'\);\s*throw/);
  });
});

describe("loading by itself when he comes back to the app", () => {
  it("throws the answer away if he started something meanwhile", () => {
    const load = fn("loadTasks");
    assert.ok(load.indexOf("if (byItself && (isBusy() || saves !== savesBefore)) return;") > load.indexOf("await Promise.all"));
    assert.ok(load.indexOf("if (byItself &&") < load.indexOf("tasks = loaded"));
    assert.match(html, /loadTasks\(\{ byItself: true \}\)/);
    assert.match(html, /'refresh-btn'\)\.addEventListener\('click', \(\) => loadTasks\(\)\)/);
  });
  it("counts every save, also while it is on its way", () => {
    assert.equal(fn("sbFetch").match(/saves\+\+/g).length, 2);
  });
});

it("the text cleaner is newer than the known bypasses", () => {
  const [, major, minor] = html.match(/dompurify@(\d+)\.(\d+)\./);
  assert.ok(+major === 3 && +minor >= 5);
});
