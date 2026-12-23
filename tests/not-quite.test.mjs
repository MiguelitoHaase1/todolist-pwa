/**
 * "Used it" and "Not quite" (c3e49aae), 2026-12-23.
 *
 * Michael: "Create a flow whereby I give feedback on the agents as they're doing my
 * work in the to-do and they continuously improve how they act".
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf-8");
const html = read("index.html"), yarn = read("yarn.js"), day = read("day.js");
const between = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b); assert.ok(i >= 0 && j > i, a); return s.slice(i, j); };
const { answersFor, checkedOff, sortInbox, verdict, REASONS } = new Function(
  `${between(html, "// --- inbox helpers ---", "// --- end inbox helpers ---")}; return { answersFor, checkedOff, sortInbox, verdict, REASONS };`)();
const T = "2026-12-23T20:00:00Z";
const work = { id: "w", kind: "work", action: "work", status: "ready" };
const names = (a) => answersFor(a).map((x) => x[0]);

describe("the two buttons", () => {
  it("are on finished work, and an edit keeps its Undo", () => {
    assert.deepEqual(answersFor(work).map((x) => x[1]), ["Used it", "Not quite"]);
    assert.deepEqual(names({ kind: "did", action: "edit", status: "applied" }), ["good", "not_quite", "undo"]);
    assert.deepEqual(names({ kind: "did", action: "move", status: "applied" }), ["good", "undo"]);
  });
  it("let him change his mind", () => {
    assert.deepEqual(names({ ...work, not_quite_at: T, not_quite: "too long" }), ["good"]);
    assert.deepEqual(answersFor({ ...work, not_quite_at: T }).map((x) => x[1]), ["Used it", "Say why"]);
    assert.deepEqual(names({ ...work, good_at: T }), ["not_quite"]);
  });
  it("offer the four reasons from the plan, the same as the database takes", () => {
    assert.deepEqual(REASONS, ["wrong idea", "missed something", "too long", "should have asked me"]);
  });
});

describe("after an answer", () => {
  it("no message on top of the reasons he has to tap", () => {
    assert.doesNotMatch(between(html, "function sayNotQuite(", "function takeNotQuiteBack("), /toast\(/);
  });
  it("the row leaves the inbox, but not while he says why", () => {
    const a = { ...work, not_quite_at: T };
    assert.equal(checkedOff(a), true);
    assert.equal(sortInbox([a]).work.length, 0);
    assert.equal(sortInbox([a], "w").work.length, 1);
  });
  it("says what he said", () => {
    assert.equal(verdict({ ...work, good_at: T }), "You used it");
    assert.equal(verdict({ kind: "did", action: "move", status: "applied", good_at: T }), "You said good");
    assert.equal(verdict({ ...work, not_quite_at: T, not_quite: "too long" }), "Not quite: too long");
    assert.equal(verdict({ ...work, not_quite_at: T }), "Not quite");
    assert.equal(verdict(work), "");
    assert.equal(verdict({ ...work, status: "undone", not_quite_at: T }), "");
  });
  it("comes along with the list and with Copy context", () => {
    assert.match(html, /ACTION_COLUMNS = '[^']*,not_quite_at,not_quite,/);
    const { contextText, spin } = new Function(`${between(yarn, "// --- yarn rules ---", "// --- end yarn rules ---")}; return { contextText, spin };`)();
    const acts = [{ ...work, agent: "PA", title: "Draft", thread: "Mail", links: [], created_at: T, not_quite_at: T, not_quite: "too long" }];
    const now = new Date("2026-12-23T21:00:00Z");
    assert.match(contextText({ title: "T" }, spin(acts, [], () => ({}), now), [], null, now), /I said: not quite, too long/);
  });
});

describe("what they learned", () => {
  it("the Agenda lists every lesson, not only the brew's", () => {
    assert.doesNotMatch(day, /scope=eq\.brew/);
    assert.match(day, /agent_lessons\?select=\*&status=neq\.dropped/);
  });
});

describe("saving his taps", () => {
  const make = () => {
    const shown = [];
    const q = new Function(`${between(html, "// --- verdict saves ---", "// --- end verdict saves ---")}; return verdictQueue;`)()((id, stored, err) => shown.push([stored.not_quite_at ?? null, err.message]));
    return { q, shown };
  };
  const fail = async () => { throw new Error("offline"); };
  it("two taps that both fail go back to what is stored, not to the first tap", async () => {
    const { q, shown } = make();
    await Promise.all([q.add({ id: "w", not_quite_at: null }, fail), q.add({ id: "w", not_quite_at: T }, fail)]);
    assert.deepEqual(shown, [[null, "offline"]]);
  });
  it("a late failure doesn't wipe the tap that was saved after it", async () => {
    const { q, shown } = make();
    await Promise.all([q.add({ id: "w", not_quite_at: null }, fail), q.add({ id: "w", not_quite_at: T }, async () => ({ not_quite_at: T }))]);
    assert.deepEqual(shown, [[T, "offline"]]);
  });
  it("goes in the order he tapped", async () => {
    const { q } = make(), order = [];
    await Promise.all([q.add({ id: "w" }, () => new Promise((ok) => setTimeout(() => { order.push(1); ok({}); }, 20))), q.add({ id: "w" }, async () => { order.push(2); return {}; })]);
    assert.deepEqual(order, [1, 2]);
  });
  it("knows a row he tapped after a reload began", () => {
    const { q } = make();
    q.add({ id: "w" }, async () => ({}), 100);
    assert.deepEqual([q.since("w", 50), q.since("w", 150), q.since("x", 0)], [true, false, false]);
  });
});
