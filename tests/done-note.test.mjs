/**
 * Done note, 2026-12-05. After ✓ the board offers a free-text "what happened?"
 * box (built for dictation). Skip is fine. The text lands in tasks.notes.
 *
 * No DOM environment: the pure helper sits between markers in the inline
 * script, and the wiring is checked by reading the markup.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf-8");

function mergeNote() {
  const start = html.indexOf("// --- done note ---");
  const end = html.indexOf("// --- end done note ---");
  assert.ok(start !== -1 && end > start, "done note block not found");
  return new Function(`${html.slice(start, end)}; return mergeNote;`)();
}

describe("mergeNote", () => {
  it("a first note becomes the notes", () => {
    assert.equal(mergeNote()(null, "  Called Peter, he agreed.  "), "Called Peter, he agreed.");
  });
  it("a second note is appended after a blank line", () => {
    assert.equal(mergeNote()("First.", "Second."), "First.\n\nSecond.");
  });
  it("blank input leaves the notes alone", () => {
    assert.equal(mergeNote()("Keep me", "   "), "Keep me");
    assert.equal(mergeNote()(null, ""), null);
    assert.equal(mergeNote()(undefined, ""), null);
  });
});

describe("done note wiring", () => {
  it("the modal has a textarea, Skip, Save and an undo", () => {
    for (const id of ["done-note-modal", "done-note-text", "done-note-skip", "done-note-save", "done-note-undo"]) {
      assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
    }
  });
  it("the ✓ handler opens the note without waiting on it, before saving the tick", () => {
    const start = html.indexOf("document.querySelectorAll('.done-btn')");
    const block = html.slice(start, html.indexOf("// Drop (", start));
    const open = block.indexOf("openDoneNote(snapshot, undoDone)");
    const save = block.indexOf("await patchTask(id, { status: 'done' })");
    assert.ok(open !== -1, "✓ does not open the note");
    assert.ok(!/await\s+openDoneNote/.test(block), "the note must never be awaited");
    assert.ok(open < save, "the note should open at once, not after the save round-trip");
  });
  it("saving writes notes, never the description", () => {
    const start = html.indexOf("async function saveDoneNote");
    const fn = html.slice(start, html.indexOf("(function setupDoneNote", start));
    assert.match(fn, /patchTask\(task\.id, \{ notes \}\)/);
    assert.doesNotMatch(fn, /description/);
  });
});
