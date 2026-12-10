/**
 * Quick add "More", 2026-12-10 (hypothesis 17b6f71f). The quick add keeps its
 * title + P line, and gains a More button that opens the full card (the edit
 * sheet) in create mode, carrying over what he typed and the column's date.
 *
 * No DOM environment: the pure helper sits between markers in the inline
 * script, and the wiring is checked by reading the markup.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf-8");

function newTaskFromSheet() {
  const start = html.indexOf("// --- quick add more ---");
  const end = html.indexOf("// --- end quick add more ---");
  assert.ok(start !== -1 && end > start, "quick add more block not found");
  return new Function(`${html.slice(start, end)}; return newTaskFromSheet;`)();
}

describe("newTaskFromSheet", () => {
  it("builds the create payload from the sheet fields", () => {
    assert.deepEqual(
      newTaskFromSheet()({ title: "  Call Aino ", description: " Ask about the pilot \n", priority: "1", date: "2026-12-11" }, "2026-12-10"),
      { title: "Call Aino", priority: 1, due_date: "2026-12-11", description: "Ask about the pilot" },
    );
  });
  it("falls back to the column's date when the date field is blank", () => {
    assert.equal(
      newTaskFromSheet()({ title: "X", description: "", priority: "3", date: "" }, "2026-12-10").due_date,
      "2026-12-10",
    );
  });
  it("blank notes become null, not an empty string", () => {
    assert.equal(newTaskFromSheet()({ title: "X", description: "   ", priority: "3", date: "" }, "2026-12-10").description, null);
  });
  it("a blank title creates nothing", () => {
    assert.equal(newTaskFromSheet()({ title: "   ", description: "notes", priority: "2", date: "" }, "2026-12-10"), null);
  });
  it("a missing P defaults to P3", () => {
    assert.equal(newTaskFromSheet()({ title: "X", description: "", priority: "", date: "" }, "2026-12-10").priority, 3);
  });
});

describe("quick add more wiring", () => {
  it("every quick-add form has a More button next to Cancel and Add", () => {
    const start = html.indexOf('<div class="add-actions">');
    const form = html.slice(start, html.indexOf('class="add-btn add-btn-save"', start));
    assert.match(form, /class="add-btn add-btn-more"[^>]*data-date="\$\{def\.addDate\}"[^>]*>More</);
  });
  it("More opens the edit sheet in create mode", () => {
    assert.match(html, /\.add-btn-more'\)\.forEach[\s\S]{0,200}openCreateSheet\(/);
    assert.match(html, /function openCreateSheet\(date\)/);
  });
  it("create mode hides Drop and names the sheet 'New task'", () => {
    const fn = html.slice(html.indexOf("function setSheetMode"), html.indexOf("function setSheetMode") + 600);
    assert.ok(fn.includes("'New task'"), "create mode heading missing");
    assert.ok(fn.includes("edit-drop"), "Drop is not toggled");
  });
  it("Save creates a task when the sheet is in create mode", () => {
    const save = html.slice(html.indexOf("getElementById('edit-save').addEventListener"));
    assert.match(save.slice(0, 400), /if \(creatingDate\)[\s\S]{0,80}saveNewTask\(/);
    assert.match(html, /async function saveNewTask\(\)[\s\S]{0,600}createTask\(/);
  });
  it("closing the sheet leaves create mode", () => {
    assert.match(html, /function closeSheet\(\)[\s\S]{0,300}creatingDate = null/);
  });
  it("opening an existing card always puts the sheet back in edit mode", () => {
    const fn = html.slice(html.indexOf("function openEditModal"), html.indexOf("function openEditModal") + 900);
    assert.ok(fn.includes("creatingDate = null"), "openEditModal does not leave create mode");
    assert.ok(fn.includes("setSheetMode('edit')"), "openEditModal does not reset the heading, label and Drop");
  });
  it("Cancel and the overlay both close through closeSheet", () => {
    assert.match(html, /getElementById\('edit-cancel'\)\.addEventListener\('click', closeSheet\)/);
    assert.match(html, /getElementById\('edit-modal'\)\.addEventListener\('click', e => \{\s*if \(e\.target === e\.currentTarget\) closeSheet\(\);/);
  });
  it("a slow create does not close a card opened in the meantime", () => {
    const save = html.slice(html.indexOf("async function saveNewTask"), html.indexOf("async function saveNewTask") + 1500);
    assert.match(save, /if \(creatingDate === date\) closeSheet\(\)/);
  });
});
