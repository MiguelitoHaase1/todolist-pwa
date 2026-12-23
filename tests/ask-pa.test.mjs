/**
 * "Do it now" on a card (108d608b), "Good" in the inbox (c939bd05) and the plus in the top bar, 2026-12-14.
 *
 * Michael: "within a Kanban to-do card, click it and send a prompt straight to
 * the PA channel in Discord so that it right away acts on it". "Not just click
 * Undo but also click Good. It just checks it off as fine and won't show there
 * anymore". "When I click plus it opens up a full new card set by default at P3
 * and for doing it tomorrow."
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

const NOW = new Date("2026-12-14T15:00:00Z");
const ago = (s) => new Date(NOW - s * 1000).toISOString();
const state = (ask, actions = []) => block("ask helpers", "askState").askState({ task_id: "t", created_at: ago(10), ...ask }, actions, NOW);

describe("where a prompt is", () => {
  it("on its way, then in the channel the router picked", () => {
    assert.deepEqual([state({}).text, state({}).waiting], ["On its way to Discord", true]);
    assert.equal(state({ claimed_at: ago(8), posted_at: ago(7), channel: "crm-assistant" }).text, "With #crm-assistant");
    assert.equal(state({ claimed_at: ago(8), posted_at: ago(7) }).text, "With #pa"); // rows from before 2026-12-21
  });
  it("says so when the Mac mini doesn't pick it up", () => {
    assert.match(state({ created_at: ago(120) }).text, /Waiting for the Mac mini/);
    assert.match(state({ created_at: ago(120), claimed_at: ago(110) }).text, /may have started/i);
  });
  it("says so when the channel stays silent, and when it never started", () => {
    assert.equal(state({ created_at: ago(900), claimed_at: ago(899), posted_at: ago(898), channel: "research" }).text, "No sign from #research yet. Look there");
    const failed = state({ error: "didn't start: Claude is logged out" });
    assert.equal(failed.text, "Didn't start: Claude is logged out");
    assert.equal(failed.waiting, false);
  });
  it("steps aside once the PA has put something on that card, but not for older or other work", () => {
    const row = (a) => ({ agent: "PA", task_id: "t", created_at: ago(1), status: "applied", ...a });
    const posted = { claimed_at: ago(8), posted_at: ago(7) };
    assert.deepEqual([state(posted, [row()]).taken, state(posted, [row()]).waiting], [true, false]);
    assert.equal(state(posted, [row({ status: "working" })]).waiting, true); // the result is still to come
    for (const other of [{ created_at: ago(60) }, { task_id: "u" }, { agent: "Claude" }]) assert.equal(state(posted, [row(other)]).taken, false);
  });
  it("a session other than the PA signs as its channel", () => {
    const posted = { claimed_at: ago(8), posted_at: ago(7), channel: "bistrup" };
    const row = (agent) => ({ agent, task_id: "t", created_at: ago(1), status: "applied" });
    assert.equal(state(posted, [row("#bistrup")]).text, "#bistrup took it");
    assert.equal(state(posted, [row("PA")]).taken, false);
  });
  it("stops looking after half an hour", () => {
    assert.equal(state({ created_at: ago(3600), claimed_at: ago(3599), posted_at: ago(3598) }).waiting, false);
  });
  it("shows on the card only for the newest prompt of the last day", () => {
    const { askOnCards } = block("ask helpers", "askOnCards");
    const asks = [{ id: "new", task_id: "t", created_at: ago(5) }, { id: "old", task_id: "t", created_at: ago(50), error: "didn't start: x" }, { id: "ancient", task_id: "u", created_at: ago(90000) }];
    assert.deepEqual(Object.keys(askOnCards(asks, [], NOW)), ["t"]);
    assert.equal(askOnCards(asks, [], NOW).t.label, "On its way to Discord");
  });
});

describe("sending it", () => {
  const send = () => fn("async function sendAsk(");
  it("saves the card first, so the PA reads what he sees", () => {
    assert.ok(send().indexOf("saveEdits(") > 0 && send().indexOf("saveEdits(") < send().indexOf("ask_pa"));
  });
  it("uses the same id when the same words are tried again, so it can't start twice", () => {
    const { tryId } = block("ask helpers", "tryId");
    const first = tryId(undefined, "do it", () => "1");
    assert.equal(tryId(first, "do it", () => "2").id, "1");
    assert.equal(tryId(first, "do that", () => "2").id, "2");
  });
  it("keeps what he wrote until it is sent", () => {
    assert.match(fn("function openEditModal("), /askDrafts\[taskId\]/);
    assert.match(send(), /delete askDrafts\[/);
  });
  it("two cards sending at once each keep their own id", () => {
    assert.match(send(), /const attempt = askTries\[key\] = tryId\(askTries\[key\]/);
    assert.match(send(), /p_id: attempt\.id/);
  });
  it("the button says Discord, and the link names the channel", () => {
    assert.match(html, /id="edit-ask-send" disabled>Send to Discord</);
    assert.match(fn("function showSheetAsks("), /Open in #\$\{escHtml\(a\.channel \?\? 'pa'\)\}/);
    assert.match(fn("async function fetchAsks("), /ASK_COLUMNS/);
    assert.match(html, /ASK_COLUMNS = '[^']*,channel,thread'/);
    assert.doesNotMatch(html, /your PA/);
  });
  it("a prompt that never started can be used again", () => {
    assert.match(fn("function showSheetAsks("), /didn't start[\s\S]*data-again/);
  });
  it("the answer reaches a card that is still open", () => {
    assert.match(fn("async function loadTasks("), /if \(editingId\) \{ showSheetAsks\(\); showSheetActions\(editingId\); \}/);
  });
  it("a new card has no box, it isn't on the board yet", () => {
    assert.match(fn("function setSheetMode("), /edit-ask-field/);
  });
});

describe("Good", () => {
  const { sortInbox, checkedOff } = block("inbox helpers", "sortInbox, checkedOff");
  const good = ago(5);
  it("takes the row out of the inbox", () => {
    const rows = [{ id: 1, kind: "did", status: "applied", good_at: good }, { id: 2, kind: "did", status: "applied" }, { id: 3, kind: "work", status: "ready", good_at: good }];
    const { ask, work, done } = sortInbox(rows);
    assert.deepEqual([ask, work, done].map((l) => l.map((a) => a.id)), [[], [], [2]]);
  });
  it("a later Undo brings it back", () => {
    assert.equal(checkedOff({ status: "undone", good_at: good }), false);
  });
  it("sits next to Undo, on what's done and on finished work, never on a suggestion or work in progress", () => {
    const { answersFor } = block("inbox helpers", "answersFor");
    const names = (a) => answersFor(a).map((x) => x[0]);
    assert.deepEqual(names({ kind: "did", status: "applied" }), ["good", "undo"]);
    assert.deepEqual(names({ kind: "work", status: "ready" }), ["good", "not_quite"]); // since c3e49aae
    assert.deepEqual(names({ kind: "work", status: "working" }), []);
    assert.deepEqual(names({ kind: "suggest", status: "pending" }), ["accept", "reject"]);
    assert.deepEqual(names({ kind: "did", status: "undone" }), []);
    assert.deepEqual(names({ kind: "did", status: "applied", good_at: good }), ["undo"]);
  });
  it("comes along with the list", () => {
    assert.match(fn("async function fetchInbox("), /ACTION_COLUMNS/);
    assert.match(html, /ACTION_COLUMNS = '[^']*,good_at,/);
  });
});

describe("the plus", () => {
  it("is in the top bar and opens a full card, P3 and tomorrow", () => {
    const bar = html.slice(html.indexOf('<header id="top-bar">'), html.indexOf("</header>"));
    assert.match(bar, /id="add-btn"[^>]*aria-label="New task"/);
    assert.match(html, /getElementById\('add-btn'\)\.addEventListener\('click', \(\) => openCreateSheet\(localDateStr\(1\)\)\)/);
  });
  it("More still brings along what he typed in the column", () => {
    assert.match(html, /openCreateSheet\(btn\.dataset\.date, form\.querySelector\('\.add-title'\)\.value, form\.querySelector\('\.add-priority'\)\.value\)/);
    assert.match(html, /function openCreateSheet\(date, title = '', priority = '3', /);
  });
  it("is hidden while the board is locked", () => {
    assert.match(fn("function showGate("), /add-btn'\)\.hidden = shut/);
  });
});
