/** The recap that grows every hour from 14:00, and the button that copies the whole day (b20c49a9). */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const js = readFileSync(new URL("../day.js", import.meta.url), "utf-8");
const block = js.slice(js.indexOf("// --- day rules ---"), js.indexOf("// --- end day rules ---"));
const { recapStamp, dayContext, noteToSave } = new Function(`${block}; return { recapStamp, dayContext, noteToSave };`)();
const at = (h, m = 0) => new Date(2026, 11, 30, h, m);
const log = [
  { from: at(0).toISOString(), at: at(14).toISOString(), headline: "Two buttons went live", points: ["The map button works.", "Bo said yes."], missing: ["mail"] },
  { from: at(14).toISOString(), at: at(15).toISOString(), headline: "The plan moved", points: ["You moved the call."], missing: [] },
];

describe("when it was last updated", () => {
  it("before 14:00 it says when the first one comes", () => {
    assert.match(recapStamp({}, at(10)), /first update comes at 14:00/);
    assert.match(recapStamp({ recap_at: at(10).toISOString() }, at(11)), /Updated 10:00\. The next one comes at 14:00/);
  });
  it("says the time of the last look, also after a quiet hour", () => assert.match(recapStamp({ recap_log: log, recap_at: at(16).toISOString() }, at(16, 20)), /Updated 16:00/));
  it("says so when an update didn't come", () => {
    assert.match(recapStamp({ recap_log: log, recap_at: at(15).toISOString() }, at(17, 30)), /15:00.*didn’t come/);
    assert.match(recapStamp({}, at(15, 30)), /didn’t come/);
  });
  it("gives a running update a few minutes, and is at rest after 23:00", () => {
    assert.doesNotMatch(recapStamp({ recap_at: at(15).toISOString() }, at(16, 4)), /didn’t come/);
    assert.doesNotMatch(recapStamp({ recap_at: at(23).toISOString() }, at(23, 50)), /didn’t come/);
  });
});

describe("the copied day", () => {
  const text = dayContext({
    today: "2026-12-30", day: { recap_log: log, recap_at: at(15).toISOString(), brief: { goal: "Get the money overview done" }, events: [{ start: "09:00", end: "09:20", title: "Meditate" }] },
    done: [{ title: "Buy milk", notes: "Oat this time" }], open: [{ title: "Call Bo" }], note: "Good day", tomorrow: "",
  });
  it("has every part, oldest update first", () => {
    for (const part of ["Wednesday 30 December 2026", "Get the money overview done", "09:00 to 09:20 Meditate", "Buy milk (Oat this time)", "Call Bo", "Until 14:00: Two buttons went live", "- Bo said yes.", "14:00 to 15:00: The plan moved", "Good day"]) assert.ok(text.includes(part), part);
    assert.ok(text.indexOf("Until 14:00") < text.indexOf("14:00 to 15:00"));
  });
  it("opens with the evening talk he wants: by voice, four themes, one question at a time", () => {
    const guide = text.slice(0, text.indexOf("THE DAY"));
    for (const part of [/voice mode/, /only "I'm ready"/, /One question at a time/, /went well/, /grateful/, /learned/, /tomorrow/]) assert.match(guide, part);
    assert.ok(text.indexOf("THE DAY") < text.indexOf("MOST IMPORTANT TODAY"));
  });
  it("saves the talk by itself when he says so, on the right day, else gives him one text", () => {
    const guide = text.slice(0, text.indexOf("THE DAY"));
    assert.match(guide, /"wrap up"/);
    assert.match(guide, /day_recap_save/);
    assert.match(guide, /date 2026-12-30/); // a talk past midnight is still about this day
    assert.match(guide, /one text/);
    assert.ok(js.includes(">How was today?</label>") && guide.includes('"How was today?"'));
  });
  it("names what was missing", () => {
    assert.doesNotMatch(text, /could not be read/); // the 15:00 update caught up on the mail
    assert.match(dayContext({ today: "2026-12-30", day: { recap_log: log.slice(0, 1) }, done: [], open: [], note: "", tomorrow: "" }), /could not be read.*mail/i);
  });
  it("leaves out what is empty", () => {
    assert.doesNotMatch(text, /WHAT MATTERS MOST TOMORROW/);
    assert.doesNotMatch(dayContext({ today: "2026-12-30", day: {}, done: [], open: [], note: "", tomorrow: "" }), /undefined|null|DONE/);
  });
});

it("the button is on the Recap page, and copying works on an iPhone", () => {
  const recap = js.slice(js.indexOf("function recapHtml"), js.indexOf("const FIELDS"));
  assert.match(recap, /data-copy-day[^>]*>Copy context/);
  assert.match(js, /navigator\.clipboard\.writeText/);
});

it("a page that was open shows what Claude saved meanwhile, but keeps what he is writing", () => {
  assert.match(js, /el\.value !== el\.defaultValue \? el\.value : undefined/);
});

describe("Save on a page that was open while Claude saved the talk", () => {
  it("a box he didn't touch is not sent, so it can't wipe anything", () => assert.equal(noteToSave("", "", "Claude's recap"), null));
  it("what he typed is sent when nothing changed meanwhile", () => {
    assert.deepEqual(noteToSave("", " Good day ", null), { text: "Good day", clash: false });
    assert.deepEqual(noteToSave("Old", "", "Old"), { text: null, clash: false }); // he emptied it himself
  });
  it("when both wrote, he gets both and decides", () => assert.deepEqual(noteToSave("", "My draft", "Claude's recap"), { text: "Claude's recap\n\nMy draft", clash: true }));
  it("the same words twice are no clash", () => assert.deepEqual(noteToSave("", "Same", "Same"), { text: "Same", clash: false }));
});
