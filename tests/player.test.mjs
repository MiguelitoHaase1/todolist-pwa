/** The player for agents' spoken updates (de8f61a1). Playing itself was checked in a browser. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf-8");
const js = read("player.js"), html = read("index.html");
const cut = (s, name) => s.slice(s.indexOf(`// --- ${name} ---`), s.indexOf(`// --- end ${name} ---`));
const { nextRate, clockTime, resumeAt } = new Function(`${cut(js, "player rules")}; return { nextRate, clockTime, resumeAt };`)();
const listenHtml = new Function("escHtml", `${cut(html, "listen")}; return listenHtml;`)((s) => String(s).replace(/"/g, "&quot;"));

it("goes through the speeds and back to 1", () => assert.deepEqual([1, 1.25, 1.5, 2].map(nextRate), [1.25, 1.5, 2, 1]));
it("writes the time as minutes and seconds", () => assert.deepEqual([0, 65, NaN].map(clockTime), ["0:00", "1:05", "0:00"]));
it("picks up where he stopped, but starts over near either end", () => {
  assert.deepEqual([resumeAt(60, 180), resumeAt(3, 180), resumeAt(175, 180), resumeAt(NaN, 180)], [60, 0, 0, 0]);
});
describe("the Listen button", () => {
  it("only shows once there is audio, with its length", () => {
    assert.equal(listenHtml({ title: "x" }), "");
    assert.match(listenHtml({ audio_path: "t/a.m4a", audio_seconds: 130, title: "A \"b\"", agent: "#todo" }), /data-title="A &quot;b&quot;".*Listen · 2 min/);
  });
});
describe("keeps playing", () => {
  it("sits outside every sheet, so closing the card doesn't stop it", () => {
    assert.ok(html.indexOf('id="player"') < html.indexOf('id="edit-modal"'));
    assert.match(js, /new Audio\(\)/);
  });
  it("has lock-screen buttons, and starts inside the tap", () => {
    for (const a of ["play", "pause", "seekbackward", "seekforward"]) assert.match(js, new RegExp(`${a}:`));
    assert.match(html, /Player\.ready\(a\.audio_path\)/);
  });
});
