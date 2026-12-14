/**
 * Enough on a notification to decide, and a way to the card (fdcdb3aa), 2026-12-14.
 *
 * Michael: "please put in the date of that task. We need to see the basics of
 * the updates when you click through it there or I cannot make the decision
 * about undoing. Also need to be able to just go there, like go to a card"
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf-8");
const block = (name, out) => {
  const start = html.indexOf(`// --- ${name} ---`), end = html.indexOf(`// --- end ${name} ---`);
  assert.ok(start > 0 && end > start, `${name} not found`);
  return new Function("PRIORITY_LABELS", "friendlyDate", `${html.slice(start, end)}; return { ${out} };`)(["P0", "P1", "P2", "P3", "P4"], (d) => `<${d}>`);
};
const fn = (head) => { const at = html.indexOf(head); assert.ok(at > 0, head); return html.slice(at, html.indexOf("\n  }\n", at)); };
const rowHead = (...a) => block("inbox helpers", "rowHead").rowHead(...a);
const whatChanged = (...a) => block("card mark helpers", "whatChanged").whatChanged(...a);
const task = { title: "Write to Anna", due_date: "2026-12-17", priority: 2, status: "open" };

describe("the top of a notification", () => {
  it("is the task with its day and P level, then what was done", () => {
    assert.deepEqual(rowHead({ title: "Wrote a description" }, task), { heading: "Write to Anna", doing: "Wrote a description", facts: "due <2026-12-17> · P2" });
  });
  it("doesn't say the task's name twice", () => {
    assert.deepEqual(rowHead({ title: 'Moved "Write to Anna" to Thursday' }, task), { heading: 'Moved "Write to Anna" to Thursday', doing: "", facts: "due <2026-12-17> · P2" });
  });
  it("says when the task is closed or has no date", () => {
    assert.equal(rowHead({ title: "x" }, { ...task, status: "done" }).facts, "done · was due <2026-12-17> · P2");
    assert.equal(rowHead({ title: "x" }, { ...task, due_date: null, priority: null }).facts, "no date");
  });
  it("shows the day of a new task before he accepts it", () => {
    const h = rowHead({ title: "New task: call Ben" }, { due_date: "2026-12-17", priority: 1 });
    assert.equal(h.facts, "due <2026-12-17> · P1");
    assert.match(fn("function actionHtml("), /a\.action === 'add'/);
  });
  it("manages without a task, like a new one he hasn't accepted", () => {
    assert.deepEqual(rowHead({ title: "New task: call Ben" }, undefined), { heading: "New task: call Ben", doing: "", facts: "" });
  });
});

describe("the change itself", () => {
  it("covers notes and type too, agents can change those", () => {
    assert.deepEqual(whatChanged({ notes: "Old\nNew" }, { notes: "Old" }), [{ label: "Added to the notes", text: "New" }]);
    assert.deepEqual(whatChanged({ task_type: "call" }, { task_type: null }), [{ label: "Type", text: "none → call" }]);
  });
  it("is fetched when the inbox opens, also when nothing in it is new", () => {
    const open = fn("async function openInbox(");
    assert.ok(open.indexOf("loadDetails(") > 0 && open.indexOf("loadDetails(") < open.indexOf("newInInbox.size === 0"));
  });
  it("the task's day, P level and state come along with the list", () => {
    assert.match(html, /tasks\(title,due_date,priority,status\)/);
  });
});

describe("to the card", () => {
  it("every row whose card is on the board has the button", () => {
    assert.match(fn("function actionHtml("), /data-open-card[\s\S]*Open card/);
  });
  it("closes the inbox, and opens the card with that change on top", () => {
    const f = fn("function openCard(");
    assert.match(f, /closeInbox\(\)[\s\S]*openEditModal\(a\.task_id, a\.id\)/);
    const list = block("card mark helpers", "cardActions").cardActions(
      Array.from({ length: 9 }, (_, i) => ({ id: `h${i}`, task_id: "t", status: "applied", card_seen_at: "x", created_at: `2026-12-0${i + 1}T10:00:00Z` })), "t", new Set(["h0"]));
    assert.equal(list[0].id, "h0");
    assert.equal(list.length, 4);
  });
});

describe("what the row claims is what happened", () => {
  const changesOn = (a, tasks = []) => {
    const at = html.indexOf("  const saysName =");
    const helpers = html.slice(html.indexOf("// --- card mark helpers ---"), html.indexOf("// --- end card mark helpers ---"));
    return new Function("PRIORITY_LABELS", "friendlyDate", "tasks", "details", "a", `${html.slice(at, html.indexOf("\n", at))}\n${helpers}\n${fn("  function changesOn(")}\n  }\n return changesOn(a);`)(
      ["P0", "P1", "P2", "P3", "P4"], (d) => `<${d}>`, tasks, {}, a);
  };
  const changes = { due_date: "2026-12-18", priority: 2, description: "Mine" };
  it("leaves out fields the agent sent but didn't change", () => {
    const a = { title: "x", action: "mixed", status: "applied", task_id: "t", changes, previous: { due_date: "2026-12-16" } };
    assert.deepEqual(changesOn(a), [{ label: "Date", text: "<2026-12-16> → <2026-12-18>" }]);
  });
  it("compares a suggestion with the task as it is, also after a no", () => {
    const now = [{ id: "t", due_date: "2026-12-16", priority: 2, description: "Mine" }];
    for (const status of ["pending", "rejected"])
      assert.deepEqual(changesOn({ title: "x", action: "mixed", status, task_id: "t", changes, previous: {} }, now), [{ label: "Date", text: "<2026-12-16> → <2026-12-18>" }]);
  });
  it("shows the real title of a new task, unless the row says it already", () => {
    const add = { action: "add", status: "pending", task_id: null, changes: { title: "Send the contract", due_date: "2026-12-18", priority: 1 }, previous: {} };
    assert.deepEqual(changesOn({ ...add, title: "New task from the call" }), [{ label: "Title", text: "Send the contract" }]);
    assert.deepEqual(changesOn({ ...add, title: "New task: send the contract" }), []);
  });
  it("crosses out what was undone, not the task", () => {
    assert.match(html, /\.act\.is-over \.act-what \{[^}]*line-through/);
    assert.doesNotMatch(html, /\.act\.is-over \.act-title \{/);
  });
  it("never shows new rows next to old tasks", () => {
    const load = fn("async function loadTasks(");
    assert.ok(load.indexOf("actions = rows") > load.indexOf("saves !== savesBefore"));
  });
  it("says so when he closed the card himself a moment ago", () => {
    assert.match(fn("async function closeTask("), /a\.tasks\.status = status/);
  });
});
