/**
 * The map: the Kanban's to-dos as branches (hypothesis 65bd5937), 2026-12-24.
 *
 * Michael: "Go with the branches… but anyway to show it as an alternative view
 * under 'kanban'… just via a small icon somewhere there?"
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf-8");
const js = read("map.js"), html = read("index.html");
const start = js.indexOf("// --- map rules ---"), end = js.indexOf("// --- end map rules ---");
assert.ok(start > 0 && end > start);
const { branches, topicChoices } = new Function(`${js.slice(start, end)}; return { branches, topicChoices };`)();
const block = (name, out) => {
  const a = html.indexOf(`// --- ${name} ---`), b = html.indexOf(`// --- end ${name} ---`);
  return new Function(`${html.slice(a, b)}; return { ${out} };`)();
};
const t = (id, topic, o = {}) => ({ id, title: id, topic, priority: 3, due_date: "2026-12-28", ...o });

describe("branches", () => {
  it("every open to-do hangs on exactly one branch, sorted or not", () => {
    const tasks = [t("a", "People / Meet"), t("b", "Time To Build / Offer"), t("c", null), t("d", "Garden / Trees"), t("e", "People / Write"), t("f", "People")];
    const map = branches(tasks, [], "2026-12-25");
    assert.deepEqual(map.map((a) => a.name), ["Time To Build", "People", "Garden", "Not sorted yet"]);
    assert.deepEqual(map.flatMap((a) => a.topics.flatMap((q) => q.cards.map((c) => c.id))).sort(), ["a", "b", "c", "d", "e", "f"]);
    assert.equal(map[1].open, 3);
  });
  it("the first due comes first, and today, tomorrow and overdue are marked", () => {
    const [area] = branches([t("late", "People / Meet"), t("soon", "People / Meet", { due_date: "2026-12-25" }), t("over", "People / Meet", { due_date: "2026-12-20" })], [], "2026-12-25");
    assert.deepEqual(area.topics[0].cards.map((c) => [c.id, c.soon]), [["over", true], ["soon", true], ["late", false]]);
  });
  it("says when he last finished something in an area", () => {
    const done = [{ topic: "People / Write", completed_at: "2026-12-10T09:00:00Z" }, { topic: "People / Meet", completed_at: "2026-12-16T09:00:00Z" }];
    const map = branches([t("a", "People / Meet"), t("b", "Time To Build / Offer")], done, "2026-12-25");
    assert.deepEqual(map.map((a) => a.last), [null, "2026-12-16T09:00:00Z"]);
  });
});

describe("moving a card", () => {
  it("offers each topic once, in the order of the map, also one that only has finished cards", () => {
    assert.deepEqual(topicChoices([t("a", "People / Meet"), t("b", "People / Meet"), t("c", null)], [{ topic: "Time To Build / Reach" }], "Garden / Trees"),
      ["Time To Build / Reach", "People / Meet", "Garden / Trees"]);
  });
  it("saves the topic he picked, and hands it back to the sorter when he clears it", () => {
    const { sheetValues, sheetEdits } = block("open sheet helpers", "sheetValues, sheetEdits");
    const opened = sheetValues(t("a", "People / Meet"));
    assert.deepEqual(sheetEdits(opened, { ...opened, topic: "People / Write" }), { topic: "People / Write" });
    assert.deepEqual(sheetEdits(opened, { ...opened, topic: "" }), { topic: null });
    assert.deepEqual(sheetEdits(opened, { ...opened }), {});
  });
});

describe("the page", () => {
  it("has the icon in the top bar, and ships the map's files", () => {
    assert.match(html, /<div class="header-actions">\s*<button class="header-btn" id="map-btn"/);
    for (const f of ["map.js", "map.css"]) { assert.ok(html.includes(`/${f}`)); assert.ok(read("build.mjs").includes(`"${f}"`)); }
  });
  it("the news square goes when he opens the card, a move is named, and a half-typed task blocks the switch", () => {
    const fn = (head) => { const i = html.indexOf(head); assert.ok(i > 0, head); return html.slice(i, html.indexOf("\n  }", i)); };
    assert.match(fn("function dropMark("), /map-news/);
    assert.match(html, /'topic' in updates\) changes\.push/);
    assert.match(fn("getElementById('map-btn').addEventListener"), /blockedByNewTask\(\)\) return/);
    assert.match(fn("function halfTyped("), /add-title/);
  });
  it("shows a title as text, never as markup", () => { assert.match(js, /esc\(c\.title\)/); });
});
