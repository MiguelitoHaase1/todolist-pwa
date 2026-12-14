/**
 * Which cards an agent touched that he hasn't opened (hypothesis e1df4fa4), 2026-12-14.
 *
 * Michael: "can I add a little marker that marks out that that card has had an
 * agent on it that I haven't seen yet? If I click it it should be obvious what
 * the agent did so I can see that on a card-per-card basis"
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf-8");
const start = html.indexOf("// --- card mark helpers ---");
const end = html.indexOf("// --- end card mark helpers ---");
const h = () => {
  assert.ok(start > 0 && end > start, "card mark helpers not found");
  return new Function("PRIORITY_LABELS", "friendlyDate", `${html.slice(start, end)}; return { isNewOnCard, cardActions, whatChanged };`)(
    ["P0", "P1", "P2", "P3", "P4"], (d) => `<${d}>`);
};
const act = (o) => ({ id: "1", task_id: "t", kind: "did", status: "applied", created_at: "2026-12-14T10:00:00Z", card_seen_at: null, ...o });

describe("the mark on a card", () => {
  it("is there for a change, finished work or a question, until he opens the card", () => {
    for (const status of ["applied", "ready", "pending"]) assert.equal(h().isNewOnCard(act({ status })), true, status);
    assert.equal(h().isNewOnCard(act({ card_seen_at: "2026-12-14T11:00:00Z" })), false);
  });
  it("stays when he has only looked in the inbox", () => {
    assert.equal(h().isNewOnCard(act({ seen_at: "2026-12-14T11:00:00Z" })), true);
  });
  it("isn't there for work in progress, or for what he already answered", () => {
    for (const status of ["working", "undone", "rejected", "accepted"]) assert.equal(h().isNewOnCard(act({ status })), false, status);
  });
});

describe("what the card's sheet shows", () => {
  it("only this card's, the new ones first, and not the whole history", () => {
    const list = [
      act({ id: "old", card_seen_at: "x", created_at: "2026-12-14T12:00:00Z" }),
      act({ id: "new", created_at: "2026-12-13T10:00:00Z" }),
      act({ id: "other", task_id: "u" }),
      ...Array.from({ length: 6 }, (_, i) => act({ id: `h${i}`, card_seen_at: "x", created_at: `2026-12-0${i + 1}T10:00:00Z` })),
    ];
    const ids = h().cardActions(list, "t").map((a) => a.id);
    assert.deepEqual(ids.slice(0, 2), ["new", "old"]);
    assert.equal(ids.length, 4);
  });
  it("shows the text that was added, not the text he wrote", () => {
    assert.deepEqual(h().whatChanged({ description: "Mine.\n\nNote: https://x.dev" }, { description: "Mine." }), [{ label: "Added", text: "Note: https://x.dev" }]);
  });
  it("shows new lines when the text was reworked, and says so when text only went away", () => {
    assert.deepEqual(h().whatChanged({ description: "A\nB2\nC" }, { description: "A\nB\nC" }), [{ label: "New text", text: "B2" }, { label: "Removed", text: "B" }]);
    assert.deepEqual(h().whatChanged({ description: "A" }, { description: "A\nB" }), [{ label: "Removed", text: "B" }]);
  });
  it("shows before and after for the short fields", () => {
    assert.deepEqual(h().whatChanged({ due_date: "2026-12-18", priority: 1 }, { due_date: "2026-12-16", priority: 3 }), [
      { label: "Date", text: "<2026-12-16> → <2026-12-18>" },
      { label: "Priority", text: "P3 → P1" },
    ]);
    assert.deepEqual(h().whatChanged({ due_date: null }, { due_date: "2026-12-16" }), [{ label: "Date", text: "<2026-12-16> → none" }]);
    assert.deepEqual(h().whatChanged({ due_date: "2026-12-18" }, {}), [{ label: "Date", text: "<2026-12-18>" }], "a suggestion has no before yet");
  });
});

describe("wiring", () => {
  it("opening the card clears its mark, and saves that", () => {
    const at = html.indexOf("function openEditModal(");
    assert.match(html.slice(at, html.indexOf("\n  }\n", at)), /showSheetActions\(taskId, actionId\);\s*markCardSeen\(taskId\)/);
    assert.match(html, /card_seen_at: now/);
  });
  it("opening the inbox doesn't", () => {
    const at = html.indexOf("async function openInbox(");
    assert.doesNotMatch(html.slice(at, html.indexOf("\n  }\n", at)), /card_seen_at/);
  });
});
