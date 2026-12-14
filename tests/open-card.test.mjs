/**
 * An open card while things change under it (review of e1df4fa4), 2026-12-14.
 * Undo and Accept sit next to the fields he types in, so neither an answer
 * nor a reload may eat his text or send old text back.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf-8");
const block = (name, out, args = [], vals = []) => {
  const start = html.indexOf(`// --- ${name} ---`), end = html.indexOf(`// --- end ${name} ---`);
  assert.ok(start > 0 && end > start, `${name} not found`);
  return new Function(...args, `${html.slice(start, end)}; return { ${out} };`)(...vals);
};
const s = () => block("open sheet helpers", "sheetValues, freshSheet, sheetEdits");
const m = () => block("card mark helpers", "whatChanged", ["PRIORITY_LABELS", "friendlyDate"], [["P0", "P1", "P2", "P3", "P4"], (d) => `<${d}>`]);
const fn = (head) => { const at = html.indexOf(head); assert.ok(at > 0, head); return html.slice(at, html.indexOf("\n  }\n", at)); };
const task = { title: "Call", description: "Mine.\nOne", priority: 2, due_date: "2026-12-15" };

describe("a change under an open card", () => {
  it("shows up in the fields he hasn't touched", () => {
    const opened = s().sheetValues(task);
    const r = s().freshSheet(opened, { ...opened }, s().sheetValues({ ...task, description: "Mine.", priority: 1 }));
    assert.equal(r.form.description, "Mine.");
    assert.equal(r.form.priority, "1");
    assert.deepEqual(r.kept, []);
  });
  it("never replaces what he typed, and says which field it kept", () => {
    const opened = s().sheetValues(task);
    const typed = { ...opened, description: "Mine.\nOne\nMY NEW PARAGRAPH" };
    const r = s().freshSheet(opened, typed, s().sheetValues({ ...task, description: "Mine.", title: "Call Anna" }));
    assert.equal(r.form.description, typed.description);
    assert.equal(r.form.title, "Call Anna");
    assert.deepEqual(r.kept, ["description"]);
  });
  it("doesn't mention typing that nothing clashed with", () => {
    const opened = s().sheetValues(task);
    assert.deepEqual(s().freshSheet(opened, { ...opened, title: "X" }, opened).kept, []);
  });
});

describe("what Save sends", () => {
  it("only what he changed himself", () => {
    const opened = s().sheetValues(task);
    assert.deepEqual(s().sheetEdits(opened, { ...opened }), {});
    assert.deepEqual(s().sheetEdits(opened, { ...opened, description: " New ", priority: "0" }), { description: "New", priority: 0 });
    assert.deepEqual(s().sheetEdits(opened, { ...opened, description: "" }), { description: null });
  });
  it("no empty title or date, and no change for stray spaces or Windows line ends", () => {
    const opened = s().sheetValues({ ...task, title: "Call ", description: "a\r\nb\n" });
    assert.deepEqual(s().sheetEdits(opened, { ...opened, title: " ", due_date: "" }), {});
    assert.deepEqual(s().sheetEdits(opened, { ...opened, description: "a\nb" }), {});
  });
  it("compares with what the sheet showed, not with the reloaded task", () => {
    const at = html.indexOf("getElementById('edit-save').addEventListener");
    assert.match(html.slice(at, at + 700), /sheetEdits\(sheetOpened, readSheet\(\)\)/);
  });
});

describe("the agents' part of the card", () => {
  it("a suggested rewrite says what goes and what comes", () => {
    assert.deepEqual(m().whatChanged({ description: "Short." }, { description: "Mine.\nOne" }), [
      { label: "New text", text: "Short." }, { label: "Removed", text: "Mine.\nOne" }]);
    assert.match(fn("async function showSheetActions("), /'pending'/);
  });
  it("never claims a text was added when the old one isn't known", () => {
    assert.deepEqual(m().whatChanged({ description: "Short." }, undefined), [{ label: "New text", text: "Short." }]);
  });
  it("tapping the link clears that work only", () => {
    const cards = block("inbox helpers", "workOnCards").workOnCards([
      { id: "w", kind: "work", status: "ready", task_id: "t", links: [], created_at: "2026-12-14T10:00:00Z" }]);
    assert.equal(cards.t.id, "w");
    assert.match(html, /markCardSeen\(id, cardWork\[id\]\?\.id\)/);
  });
  it("a question about one change doesn't follow him to the next card", () => {
    assert.match(fn("function openEditModal("), /askReasonFor = null/);
  });
});
