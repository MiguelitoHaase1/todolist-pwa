/**
 * "Continue in #todo" on a card (34eaae94), 2026-12-22.
 *
 * Michael: "with a click of a button … go to the right Discord session. With that
 * context let's get to work." And: "one or two artifacts capture everything we've
 * discussed … and I still can, with a click of a button, get into the right Claude
 * Code session via Discord".
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf-8");
const block = (name, out) => {
  const start = html.indexOf(`// --- ${name} ---`), end = html.indexOf(`// --- end ${name} ---`);
  assert.ok(start > 0 && end > start, `${name} not found`);
  return new Function(`${html.slice(start, end)}; return { ${out} };`)();
};
const fn = (head) => { const at = html.indexOf(head); assert.ok(at > 0, head); return html.slice(at, html.indexOf("\n  }\n", at)); };

const row = (agent, minutes, task_id = "t") => ({ agent, task_id, created_at: new Date(Date.UTC(2026, 11, 22, 9, minutes)).toISOString() });

describe("which sessions can pick a card up again", () => {
  const { continueChannels } = block("ask helpers", "continueChannels");
  it("every channel whose agent worked on the card, newest first, each once", () => {
    const actions = [row("PA", 1), row("#todo", 5), row("#research", 3), row("#todo", 2)];
    assert.deepEqual(continueChannels(actions, "t"), ["todo", "research", "pa"]);
  });
  it("only this card, and only agents that sit behind a channel", () => {
    assert.deepEqual(continueChannels([row("#todo", 1, "u"), row("Claude", 2), row("card-prep", 3)], "t"), []);
  });
  it("three at most", () => {
    const actions = ["#a", "#b", "#c", "#d"].map((a, i) => row(a, i));
    assert.equal(continueChannels(actions, "t").length, 3);
  });
});

describe("the Continue button", () => {
  it("sits next to Do it now on the card", () => {
    assert.match(html, /id="edit-continue"/);
  });
  it("sends to that channel, with his words if he typed some, else a ready-made start", () => {
    const send = fn("async function sendAsk(");
    assert.match(send, /p_channel/);
    assert.match(send, /CONTINUE_WORDS/);
    const { CONTINUE_WORDS } = block("ask helpers", "CONTINUE_WORDS");
    assert.match(CONTINUE_WORDS, /where it stands/);
    assert.match(CONTINUE_WORDS, /wait/);
  });
});
