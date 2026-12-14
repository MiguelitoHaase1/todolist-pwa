/**
 * Only Michael gets in (hypothesis 5f6d56f7) and the agents' inbox (84430bc4),
 * 2026-12-14.
 *
 * Michael: "lock the view behind my Gmail so it's only me and the agent that
 * can get in there", and "have it do things but then I go up there and undo".
 *
 * The rules themselves live in the database and are tested there
 * (todolist/supabase/tests). This covers what the page does with the answers.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf-8");
function block(name, names) {
  const start = html.indexOf(`// --- ${name} ---`);
  const end = html.indexOf(`// --- end ${name} ---`);
  assert.ok(start !== -1 && end > start, `${name} block not found`);
  return new Function(`${html.slice(start, end)}; return { ${names} };`)();
}

describe("sign-in", () => {
  const h = () => block("sign-in helpers", "tokenFromHash, needsRefresh, gateFor");

  it("takes the Google token out of the address", () => {
    assert.equal(h().tokenFromHash("#id_token=a.b%2Dc.d"), "a.b-c.d");
    assert.equal(h().tokenFromHash("#something"), null);
    assert.equal(h().tokenFromHash(""), null);
  });

  it("renews the session a minute before it runs out", () => {
    const now = 1_000_000;
    assert.equal(h().needsRefresh({ expires_at: 1_000_061 }, now), false);
    assert.equal(h().needsRefresh({ expires_at: 1_000_059 }, now), true);
    assert.equal(h().needsRefresh(null, now), false);
  });

  it("shows the board to the owner, asks while the lock is open, and shuts everyone else out", () => {
    assert.equal(h().gateFor("owner", true), "board");
    assert.equal(h().gateFor("open", false), "invite");
    assert.equal(h().gateFor("none", false), "sign-in");
    assert.equal(h().gateFor("none", true), "wrong-account");
    assert.equal(h().gateFor(null, true), "board", "offline or an error must not look like a lock-out");
  });

  it("every call to the database goes through the signed-in fetch", () => {
    assert.doesNotMatch(html, /(?<!sb)\bfetch\(\s*`\$\{SB_URL\}\/(rest|storage)/);
  });

  it("a save that changed nothing is an error, not a silent success", () => {
    const body = html.slice(html.indexOf("async function patchTask("), html.indexOf("async function setNextTask("));
    assert.match(body, /\.length === 0\) throw/);
  });

  it("scripts from another site are pinned to exact contents", () => {
    for (const tag of html.match(/<script src="https[^>]*>/g)) assert.match(tag, /integrity="sha384-/);
  });

  it("task titles are escaped in the toast", () => {
    const start = html.indexOf("function truncate(");
    assert.match(html.slice(start, html.indexOf("\n  }\n", start)), /escHtml/);
  });
});

describe("inbox", () => {
  const h = () => block("inbox helpers", "sortInbox, bellCount, webLinks, workOnCards, timeAgo");
  const a = (id, kind, status, extra = {}) => ({ id, kind, status, links: [], created_at: "2026-12-14T10:00:00Z", seen_at: null, ...extra });

  it("puts what needs an answer first, then work, then what was done", () => {
    const s = h().sortInbox([a(1, "did", "applied"), a(2, "suggest", "pending"), a(3, "work", "ready"), a(4, "did", "undone"), a(5, "suggest", "accepted")]);
    assert.deepEqual(s.ask.map((x) => x.id), [2]);
    assert.deepEqual(s.work.map((x) => x.id), [3]);
    assert.deepEqual(s.done.map((x) => x.id), [1, 4, 5]);
  });

  it("the bell counts open questions and news he hasn't seen", () => {
    const seen = { seen_at: "2026-12-14T11:00:00Z" };
    assert.equal(h().bellCount([
      a(1, "suggest", "pending", seen), a(2, "did", "applied"), a(3, "did", "applied", seen),
      a(4, "work", "ready"), a(5, "work", "working"), a(6, "did", "undone"),
    ]), 3);
  });

  it("only web links become links", () => {
    assert.deepEqual(h().webLinks([{ label: "ok", url: "https://x.dev" }, { label: "no", url: "javascript:alert(1)" }, { url: "https://y.dev/z" }, null]),
      [{ label: "ok", url: "https://x.dev" }, { label: "y.dev", url: "https://y.dev/z" }]);
    assert.deepEqual(h().webLinks(null), []);
  });

  it("a card shows its newest work, and not work that was undone", () => {
    const link = [{ label: "Draft", url: "https://x.dev" }];
    const m = h().workOnCards([
      a(1, "work", "ready", { task_id: "t", links: link, created_at: "2026-12-14T12:00:00Z" }),
      a(2, "work", "working", { task_id: "t", created_at: "2026-12-14T09:00:00Z" }),
      a(3, "did", "undone", { task_id: "u", links: link }),
      a(4, "did", "applied", { task_id: "v", links: link }),
      a(5, "did", "applied", { task_id: "w" }),
    ]);
    assert.equal(m.t.ready, true);
    assert.deepEqual(m.t.links, link);
    assert.equal(m.u, undefined);
    assert.equal(m.v.ready, true);
    assert.equal(m.w, undefined);
  });

  it("says when in plain words", () => {
    const now = new Date("2026-12-14T12:00:00Z");
    const ago = (iso) => h().timeAgo(iso, now);
    assert.equal(ago("2026-12-14T11:59:40Z"), "just now");
    assert.equal(ago("2026-12-14T11:48:00Z"), "12 min ago");
    assert.equal(ago("2026-12-14T09:00:00Z"), "3 hours ago");
    assert.equal(ago("2026-12-13T11:00:00Z"), "yesterday");
    assert.equal(ago("2026-12-10T11:00:00Z"), "4 days ago");
  });

  it("the bell sits in the bar, left of refresh", () => {
    const bar = html.slice(html.indexOf('<header id="top-bar">'), html.indexOf("</header>"));
    assert.ok(bar.indexOf('id="bell-btn"') > 0 && bar.indexOf('id="bell-btn"') < bar.indexOf('id="refresh-btn"'));
  });

  it("answers go through the database function, with room for a reason", () => {
    assert.match(html, /sbRpc\('agent_decide'/);
    assert.match(html, /decide\([^)]*'feedback'/);
  });
});
