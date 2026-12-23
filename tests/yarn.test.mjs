/**
 * The yarn on a card (hypothesis 9ef54b09), 2026-12-23.
 *
 * Michael: "The yarn - but the logic needs to make sense --- and a great design of
 * the actual thread when clicking one is also needed". And before: "There should
 * always be a copy context button that includes guidance".
 *
 * One strand is one topic. Its end says who moves next: he, an agent, or nobody.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf-8");
const js = read("yarn.js"), html = read("index.html");
const start = js.indexOf("// --- yarn rules ---"), end = js.indexOf("// --- end yarn rules ---");
assert.ok(start > 0 && end > start);
const { spin, lanes, contextText, knotTime, renamed } = new Function(`${js.slice(start, end)}; return { spin, lanes, contextText, knotTime, renamed };`)();

const T0 = Date.UTC(2026, 11, 21, 8, 0);
const at = (min) => new Date(T0 + min * 60000).toISOString();
const NOW = new Date(T0 + 600 * 60000);
const fn = (head) => { const i = html.indexOf(head); assert.ok(i > 0, head); return html.slice(i, html.indexOf("\n  }\n", i)); };
let n = 0;
const act = (thread, min, o = {}) => ({ id: `a${++n}`, agent: "#todo", kind: "did", status: "applied", title: `${thread} ${min}`, thread, thread_from: null, needs: null, needs_met_at: null, links: [], created_at: at(min), ...o });
const ask = (thread, min, o = {}) => ({ id: `q${++n}`, words: "Please look", channel: "todo", thread, posted_at: at(min), error: null, created_at: at(min), ...o });
const askState = (a, answers) => ({ text: a.error ?? "With #todo", taken: answers.some((x) => x.created_at > a.created_at), waiting: false });
const by = (y, name) => y.threads.find((t) => t.name === name);

describe("what a strand is", () => {
  it("one topic, whoever worked on it, in the order things happened", () => {
    const y = spin([act("Prices", 30, { agent: "PA" }), act("Plan", 10), act("Prices", 20)], [ask("Plan", 0)], askState, NOW);
    assert.deepEqual(y.threads.map((t) => t.name), ["Plan", "Prices"]);
    assert.deepEqual(y.knots.map((k) => [k.thread, k.mine]), [["Plan", true], ["Plan", false], ["Prices", false], ["Prices", false]]);
  });
  it("an agent's change and its finished work in the same breath are one knot", () => {
    const y = spin([act("Plan", 10), act("Plan", 11, { kind: "work", status: "ready" }), act("Plan", 40)], [], askState, NOW);
    assert.deepEqual(y.knots.map((k) => k.acts.length), [2, 1]);
  });
  it("grows out of another strand only when an agent said so and that one is older", () => {
    const y = spin([act("Plan", 10), act("Prices", 20, { thread_from: "Plan" }), act("Trip", 30), act("Odd", 5, { thread_from: "Plan" })], [], askState, NOW);
    assert.equal(by(y, "Prices").from, "Plan");
    assert.equal(by(y, "Trip").from, null);
    assert.equal(by(y, "Odd").from, null);
  });
  it("a prompt that never started goes away once there is something after it", () => {
    const y = spin([], [ask("Plan", 0, { error: "didn't start: off" }), ask("Plan", 5)], askState, NOW);
    assert.equal(y.knots.length, 1);
  });
});

describe("how a strand ends", () => {
  const state = (acts, asks = []) => { const t = spin(acts, asks, askState, NOW).threads[0]; return [t.state, t.next]; };
  it("loose when only he can go on, with what he has to do", () => {
    assert.deepEqual(state([act("Plan", 1, { needs: "Pick one" }), act("Plan", 2, { kind: "work", status: "ready" })]), ["you", "Pick one"]);
    assert.equal(state([act("Plan", 1, { status: "pending", kind: "suggest" })])[0], "you");
    assert.equal(state([], [ask("Plan", 1, { error: "didn't start: off" })])[0], "you");
  });
  it("tied once he did it, or something newer came", () => {
    assert.equal(state([act("Plan", 1, { needs: "Pick one", needs_met_at: at(5) })])[0], "done");
    assert.equal(state([act("Plan", 1, { needs: "Pick one" }), act("Plan", 30)])[0], "done");
    assert.equal(state([act("Plan", 1, { needs: "Pick one", status: "undone" })])[0], "done");
  });
  it("still being spun after his prompt, and while an agent works on it", () => {
    assert.deepEqual(state([act("Plan", 1, { needs: "Pick one" })], [ask("Plan", 5)]), ["agent", "With #todo"]);
    const y = spin([act("Plan", 1), act("Plan", 9, { kind: "work", status: "working", title: "Comparing" })], [], askState, NOW);
    assert.deepEqual([y.threads[0].state, y.threads[0].next, y.knots.length], ["agent", "#todo: Comparing", 1]);
  });
  it("tied when the answer landed in another strand", () => {
    const y = spin([act("Other", 9)], [ask("Plan", 5)], (a) => ({ text: "x", taken: true }), NOW);
    assert.equal(by(y, "Plan").state, "done");
  });
});

describe("where the strands run", () => {
  it("open ones reach the bottom, his first, and no two share a lane at the same time", () => {
    const y = spin([act("Plan", 1), act("Prices", 10, { thread_from: "Plan" }), act("Trip", 20, { needs: "Book" }), act("Run", 30), act("Run", 31, { kind: "work", status: "working" })], [], askState, NOW);
    const l = lanes(y, 0);
    assert.deepEqual(l.ends.map((t) => t.name), ["Trip", "Run"]);
    for (const a of l.strands) for (const b of l.strands) if (a !== b && a.lane === b.lane) assert.ok(a.to <= b.start || b.to <= a.start, `${a.name} and ${b.name}`);
  });
  it("a lane is free again after a strand is tied, so ten topics stay narrow", () => {
    const y = spin(Array.from({ length: 10 }, (_, i) => act(`T${i}`, i * 10)), [], askState, NOW);
    assert.ok(Math.max(...lanes(y, 0).strands.map((s) => s.lane)) <= 1);
  });
  it("shows the last six knots, and more when more is new", () => {
    const list = Array.from({ length: 12 }, (_, i) => act("Plan", i * 10));
    const y = spin(list, [], askState, NOW);
    assert.equal(lanes(y, y.fold(new Set())).rows.length, 6);
    assert.equal(lanes(y, y.fold(new Set([list[2].id]))).rows.length, 10);
    assert.equal(y.fold(new Set(), true), 0);
  });
  it("a strand that began before the fold comes in from the top", () => {
    const y = spin([act("Old", 0), ...Array.from({ length: 7 }, (_, i) => act("Old", 10 + i * 10))], [], askState, NOW);
    assert.equal(lanes(y, 2).strands[0].start, -1);
  });
});

describe("Copy context", () => {
  const card = { title: "Buy a laptop", description: "Under 10.000 kr", due_date: "2026-12-28" };
  const y = spin([act("Prices", 10, { title: "Three compared", needs: "Pick one", links: [{ label: "Open it", url: "https://x.dev/1" }] })], [ask("Prices", 0, { words: "Compare three" })], askState, NOW);
  const text = contextText(card, y, ["sketch.png"], null, NOW);
  it("asks for I'm ready first, and guides a spoken talk", () => {
    assert.match(text, /reply with only these two words: I'm ready/);
    assert.match(text, /one question at a time/i);
    assert.match(text, /wrap up/);
  });
  it("holds the card, his words, what agents did, what waits and the files", () => {
    for (const bit of ["Buy a laptop", "Under 10.000 kr", "Compare three", "Three compared", "Pick one", "https://x.dev/1", "sketch.png"]) assert.ok(text.includes(bit), bit);
  });
  it("from a thread, says which one he wants to talk about", () => {
    assert.match(contextText(card, y, [], "Prices", NOW), /talk about the thread "Prices"/);
  });
});

describe("the time on a knot", () => {
  it("a clock today, a day name yesterday, a date before that", () => {
    const now = new Date(2026, 11, 23, 18, 0);
    assert.equal(knotTime(new Date(2026, 11, 23, 9, 5), now), "09:05");
    assert.equal(knotTime(new Date(2026, 11, 22, 9, 5), now), "Yesterday 09:05");
    assert.equal(knotTime(new Date(2026, 11, 14, 9, 5), now), "14 Dec");
  });
});

describe("on the board", () => {
  it("an answer in a thread goes to that thread, and the card stays open", () => {
    assert.match(fn("async function sendAsk("), /p_thread/);
  });
  it("the inbox opens the card at the thread the change is in", () => {
    assert.match(fn("function openEditModal("), /Yarn\.open/);
  });
  it("the build ships the new files", () => {
    assert.match(read("build.mjs"), /"yarn\.js", "yarn\.css"/);
  });
});

describe("what the review found", () => {
  const block = (name, pick) => { const a = html.indexOf(`// --- ${name} ---`), b = html.indexOf(`// --- end ${name} ---`); assert.ok(a > 0 && b > a, name); return new Function(`${html.slice(a, b)}; return { ${pick} };`)(); };
  it("a thread that got its real name takes his unsent words along", () => {
    const q = ask("Compare the", 0), old = spin([act("Plan", 1)], [q], askState, NOW);
    const now = spin([act("Plan", 1), act("Prices", 5)], [{ ...q, thread: "Prices" }], askState, NOW);
    assert.deepEqual(renamed(old, now), [["Compare the", "Prices"]]);
    assert.deepEqual(renamed(old, old), []);
  });
  it("a working row that the agent finished doesn't come back on the open card", () => {
    const { olderOnCard } = block("thread helpers", "olderOnCard");
    const fresh = [{ id: "3", created_at: "3" }, { id: "2", created_at: "2" }];
    const ours = [{ id: "gone", task_id: "t", created_at: "2.5" }, { id: "1", task_id: "t", created_at: "1" }, { id: "0", task_id: "u", created_at: "0" }];
    assert.deepEqual(olderOnCard(ours, fresh, "t").map((x) => x.id), ["1"]);
    assert.deepEqual(olderOnCard(ours, [], "t"), []);
  });
  it("words in a thread keep the card open when the task leaves the board", () => {
    const { hasDraft } = block("thread helpers", "hasDraft");
    assert.equal(hasDraft({ "t1 Prices": "wait" }, "t1"), true);
    assert.equal(hasDraft({ "t1 Prices": " ", t2: "x" }, "t1"), false);
    assert.match(fn("function refreshSheet("), /hasDraft\(/);
  });
  it("an agent's text can't bring its own buttons", () => {
    assert.match(html, /ALLOW_DATA_ATTR: false[\s\S]{0,200}FORBID_ATTR: \['style', 'class', 'id'/);
  });
  it("a broken link is left out", () => {
    const { webLinks } = block("inbox helpers", "webLinks");
    assert.deepEqual(webLinks([{ label: "x", url: "https://" }, { label: "y", url: "https://exa mple.com/x" }, { label: "z", url: "https://z.dev" }]).map((l) => l.label), ["z"]);
  });
});
