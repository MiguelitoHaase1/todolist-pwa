/**
 * Offers (f82141de), 2026-12-23. Asked if good unasked work may just happen next time,
 * Michael said "yes". A kind of job starts as an offer and earns it after five yeses.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf-8"), day = readFileSync(new URL("../day.js", import.meta.url), "utf-8");
const between = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b); assert.ok(i >= 0 && j > i, a); return s.slice(i, j); };
const { answersFor, checkedOff, verdict } = new Function(`${between(html, "// --- inbox helpers ---", "// --- end inbox helpers ---")}; return { answersFor, checkedOff, verdict };`)();
const { jobsLine } = new Function(`${between(day, "// --- jobs ---", "// --- end jobs ---")}; return { jobsLine };`)();
const offer = { kind: "suggest", action: "offer", status: "pending" };

describe("an offer", () => {
  it("asks go ahead or no thanks", () => {
    assert.deepEqual(answersFor(offer).map((x) => x.slice(0, 2)), [["accept", "Go ahead"], ["reject", "No thanks"]]);
  });
  it("is off the list after a yes, with nothing to undo: it's sent", () => {
    const a = { ...offer, status: "accepted" };
    assert.deepEqual(answersFor(a), []);
    assert.equal(checkedOff(a), true);
    assert.equal(verdict(a), "You said go ahead");
  });
  it("is answered by its own function, which sends the job", () => {
    assert.match(html, /agent_answer_offer/);
  });
});

describe("the Agenda says what agents may start", () => {
  const row = (job, yeses, may_start = false) => ({ job, yeses, recent_noes: 0, may_start });
  it("only once there is something to say", () => {
    assert.equal(jobsLine([row("draft", 0), row("plan", 0)]), "");
  });
  it("names what they earned and what is on its way", () => {
    assert.equal(jobsLine([row("draft", 6, true), row("plan", 2), row("check", 0)]), "Your agents may start drafts by themselves. They still ask first for plans (2 of 5 yeses).");
  });
  it("one that lost it doesn't count up past five", () => {
    assert.equal(jobsLine([row("draft", 7)]), "They ask first for drafts again, after your noes.");
  });
});
