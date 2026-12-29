/**
 * Who does it (hypothesis fe10ca3e), 2026-12-29.
 *
 * Michael: "group tasks in the to-do list into tasks that have to be done by me,
 * tasks that can be prepared by an AI, and then tasks that the AI can do fully
 * end-to-end. Perhaps just give them different colors and a filtering function"
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf-8");
const html = read("index.html");
const block = (name, out) => {
  const a = html.indexOf(`// --- ${name} ---`), b = html.indexOf(`// --- end ${name} ---`);
  assert.ok(a > 0 && b > a, name);
  return new Function(`${html.slice(a, b)}; return { ${out} };`)();
};
const { WHO, onlyWho, whoCounts, whoOf, columnIndex, stepsOf } = block("who does it", "WHO, onlyWho, whoCounts, whoOf, columnIndex, stepsOf");
const t = (id, who) => ({ id, who });
const all = [t("a", "me"), t("b", "prep"), t("c", "ai"), t("d", null), t("e", "me")];

describe("the filter", () => {
  it("shows everything until he picks one", () => { assert.deepEqual(onlyWho(all, null), all); });
  it("shows one kind, and a card not sorted yet, so a new card never vanishes", () => {
    assert.deepEqual(onlyWho(all, "me").map((x) => x.id), ["a", "d", "e"]);
    assert.deepEqual(onlyWho(all, "ai").map((x) => x.id), ["c", "d"]);
  });
  it("counts each kind", () => { assert.deepEqual(whoCounts(all), { me: 2, prep: 1, ai: 1 }); });
  it("opens on everything: a filter from yesterday would hide work", () => { assert.doesNotMatch(html, /localStorage\.setItem\([^)]*who/i); });
});

describe("behind one icon", () => {
  const fn = (head) => { const i = html.indexOf(head); assert.ok(i > 0, head); return html.slice(i, html.indexOf("\n  }", i)); };
  it("is one button in the top bar, and the three choices start closed", () => {
    assert.match(html, /<div class="header-actions">[\s\S]*id="who-btn"[^>]*aria-expanded="false"[\s\S]*id="bell-btn"/);
    assert.match(html, /id="who-bar"[^>]*hidden/);
  });
  it("wears the colour of the filter that is on, so hidden cards are no surprise", () => {
    assert.match(fn("function drawWhoBar("), /btn\.dataset\.who = whoFilter \?\? ''/);
  });
  it("closes when he leaves the Kanban, not when the board reloads by itself", () => { assert.match(fn("function markView("), /if \(btn\.hidden\) openWho\(false\)/); });
});

describe("the colour", () => {
  it("each kind has its own, and an unsorted card has none", () => {
    assert.deepEqual(Object.keys(WHO), ["me", "prep", "ai"]);
    assert.equal(whoOf(t("a", "prep")), "prep");
    assert.equal(whoOf(t("a", null)), "");
    assert.equal(whoOf(t("a", 'x" onclick="')), "");
    for (const k of Object.keys(WHO)) assert.ok(html.includes(`--who-${k}:`));
  });
});

describe("dragging while the filter is on", () => {
  const column = ["h1", "a", "h2", "b", "h3", "c"].map((id) => ({ id })), shown = ["a", "b", "c"];
  it("lands next to the card he sees, and the hidden ones keep their place", () => {
    assert.equal(columnIndex(column, shown, "c", 0), 1); // above a
    assert.equal(columnIndex(column, shown, "c", 1), 3); // above b
    assert.equal(columnIndex(column, shown, "a", 2), 5); // below c, the last he sees
  });
  it("is the same number when nothing is hidden", () => {
    const ids = column.map((x) => x.id);
    for (let i = 0; i < ids.length; i++) assert.equal(columnIndex(column, ids, "a", i), i);
  });
  it("a card put back where it was stays there, also past a hidden neighbour", () => {
    assert.equal(columnIndex(column, shown, "a", 0), 1);
    assert.equal(columnIndex(column, shown, "b", 1), 3);
    assert.equal(columnIndex(column, shown, "c", 2), 5);
  });
  it("a card alone on screen stays where it was", () => { assert.equal(columnIndex(column, ["b"], "b", 0), 3); });
});

describe("the steps (bf4bcf5d)", () => {
  it("says what the AI does first and what is left for him", () => {
    assert.deepEqual(stepsOf({ who: "prep", ai_step: "Draft the mail", your_step: "Send it" }), [["AI first", "Draft the mail"], ["Then you", "Send it"]]);
    assert.deepEqual(stepsOf({ who: "ai", ai_step: "Build it", your_step: null }), [["AI first", "Build it"]]);
  });
  it("says nothing on his own card, or before they are written", () => {
    assert.deepEqual(stepsOf({ who: "me", ai_step: "x" }), []);
    assert.deepEqual(stepsOf({ who: "prep", ai_step: null, your_step: "x" }), []);
    assert.deepEqual(stepsOf(undefined), []);
  });
  it("shows them as text, and drops them when he changes the title or who does it", () => {
    assert.match(html, /stepsOf\([^)]*\)[^;]*escHtml\(text\)/);
    assert.match(html, /'who' in updates \|\| 'title' in updates\) task\.ai_step = null/);
  });
});

describe("on the card", () => {
  const { sheetValues, sheetEdits } = block("open sheet helpers", "sheetValues, sheetEdits");
  it("keeps what he picks, away from the sorter, and hands it back when he clears it", () => {
    const opened = sheetValues({ title: "x", who: "me" });
    assert.deepEqual(sheetEdits(opened, { ...opened, who: "ai" }), { who: "ai", who_fixed: true, who_tried: false });
    assert.deepEqual(sheetEdits(opened, { ...opened, who: "" }), { who: null, who_fixed: false, who_tried: false });
    assert.deepEqual(sheetEdits(opened, { ...opened }), {});
  });
  it("a half-typed task blocks the filter", () => {
    const i = html.indexOf("getElementById('who-bar').addEventListener");
    assert.match(html.slice(i, html.indexOf("\n  });", i)), /blockedByNewTask\(\)\) return/);
  });
  it("opening a hidden card from the inbox doesn't wipe a half-typed task", () => {
    const i = html.indexOf("function scrollToCard(");
    assert.match(html.slice(i, html.indexOf("\n  }", i)), /!halfTyped\(\)/);
  });
  it("the map takes the filter too", () => { assert.match(html, /TaskMap\.show\(board, \{\s*tasks: onlyWho\(tasks, whoFilter\)/); });
});
