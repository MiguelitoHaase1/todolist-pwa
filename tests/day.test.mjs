/**
 * The Day view (card 17d9b101): the rules under his taps. The drawing was
 * checked in a browser.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf-8");
const js = read("day.js"), html = read("index.html"), css = read("day.css");
const block = js.slice(js.indexOf("// --- day rules ---"), js.indexOf("// --- end day rules ---"));
const { dayFromTasks, current, unexplained, timeline, esc, planDay } = new Function(`${block}; return { dayFromTasks, current, unexplained, timeline, esc, planDay };`)();

const task = (id, over = {}) => ({ id, title: id, status: "open", due_date: "2026-12-23", priority: 2, ...over });
const slot = { start: "10:00", end: "11:00", options: ["a", "b"].map((task_id) => ({ task_id, title: task_id, due: "2026-12-23" })) };
const no = (task_id, at, reason = null) => ({ task_id, answer: "no", reason, answered_at: at });

describe("tapping through a slot", () => {
  const tasks = [task("a"), task("b")];
  it("takes the first as right, then the next, then stops", () => {
    assert.equal(current(slot, {}, tasks).option.task_id, "a");
    assert.equal(current(slot, { a: no("a", "1") }, tasks).option.task_id, "b");
    assert.equal(current(slot, { a: no("a", "1"), b: no("b", "2") }, tasks), null);
  });
  it("keeps an earlier yes, also after he moves it", () => {
    assert.equal(current(slot, { a: { answer: "yes" } }, [task("a", { due_date: "2026-12-30" })]).option.task_id, "a");
  });
  it("skips what he dropped or moved to a later day on the board", () => {
    assert.equal(current(slot, {}, [task("a", { due_date: "2026-12-24" }), task("b")]).option.task_id, "b");
    assert.equal(current(slot, {}, [task("b")]).option.task_id, "b");
  });
  it("shows a finished one as done", () => assert.equal(current(slot, {}, [task("a", { status: "done" })]).state, "done"));
  it("asks why about the latest no only, and not once he said it", () => {
    assert.equal(unexplained(slot, { a: no("a", "1"), b: no("b", "2") }).task_id, "b");
    assert.equal(unexplained(slot, { a: no("a", "1", "Wrong time") }), null);
  });
});

it("without a plan it takes the top of today's column: next first, then P", () => {
  const got = dayFromTasks([task("p3", { priority: 3 }), task("p1", { priority: 1 }), task("next", { priority: 4, is_next: true }), task("later", { due_date: "2026-12-30", priority: 0 })], "2026-12-23");
  assert.deepEqual(got[0].options.map((o) => o.task_id), ["next", "p1", "p3"]);
  assert.deepEqual(dayFromTasks([], "2026-12-23"), []);
});

it("shows tomorrow's plan in the evening, but never instead of today's", () => {
  const a = { date: "2026-12-22", planned_at: "x" }, b = { date: "2026-12-23", planned_at: "x" };
  const day = (days) => planDay(days, "2026-12-22", "2026-12-23");
  assert.equal(day([b, a]), a);
  assert.equal(day([b]), b);
  assert.equal(day([{ ...a, planned_at: null }, b]), b); // a recap alone is no plan
  assert.equal(day([]), null);
});

it("puts calendar and suggestions in one line of time", () => {
  const got = timeline({ events: [{ start: "12:00", kind: "fixed" }, { start: "09:00", kind: "routine" }], slots: [slot] });
  assert.deepEqual(got.map((x) => x.type), ["routine", "slot", "fixed"]);
});

it("titles can't put code on the page", () => assert.doesNotMatch(esc('<img onerror="x">'), /[<>"]/));

describe("in the board", () => {
  it("Plan comes first, Recap second, and it always opens on Plan", () => {
    assert.ok(js.indexOf('data-tab="plan"') < js.indexOf('data-tab="recap"'));
    assert.match(js, /let tab = 'plan'/);
  });
  it("never asks him to say yes: Done or Something else (22 Dec)", () => {
    assert.doesNotMatch(js, /data-yes|>Yes</);
    assert.match(js, /data-done="\$\{task\.id\}">Done<\/button><button data-no=/);
    assert.equal(current(slot, {}, [task("a"), task("b")]).state, "open");
  });
  it("the most important one sits in the day at its own time, not only on top", () => {
    assert.match(js, /item\.main \? ' is-main'/);
    assert.doesNotMatch(js, /if \(item\.main\) return ''/);
  });
  it("a meeting is solid, a suggestion is dashed", () => {
    assert.match(css, /\.is-fixed \.day-box \{ background: var\(--text\)/);
    assert.match(css, /\.is-suggested \.day-box \{ border: 1\.5px dashed/);
  });
  it("stays shut while the board is locked, and has its own address", () => {
    assert.match(html, /if \(shut\) Day\.show\(false\)/);
    assert.match(read("vercel.json"), /"\/day"/);
    assert.match(read("build.mjs"), /"day\.js", "day\.css"/);
  });
});
