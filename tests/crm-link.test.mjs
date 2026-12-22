/**
 * The iPhone CRM widget opens New task filled in from one project:
 * /?add=1&crm=<project id>, 2026-12-19. The CRM's own server (crm-app) reads
 * the project and, once he has tapped Add, points it at the new task.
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
const ID = "3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b";

describe("the CRM link", () => {
  it("takes a project id in either case, and ignores anything else", () => {
    const { crmProject } = block("add link", "crmProject");
    assert.equal(crmProject(`?add=1&crm=${ID}`), ID);
    assert.equal(crmProject(`?add=1&crm=${ID.toUpperCase()}`), ID);
    for (const bad of ["", "?add=1", "?add=1&crm=", "?add=1&crm=1", `?add=1&crm=${ID}x`, `?add=1&crm=${ID}%0A`, `?add=1&crm=x${ID}`, "?add=1&crm=*"]) {
      assert.equal(crmProject(bad), null, bad);
    }
  });

  it("drops both from the address", () => {
    const { withoutAdd } = block("add link", "withoutAdd");
    assert.equal(withoutAdd(`/?add=1&crm=${ID}`), "/");
    assert.equal(withoutAdd(`/?add=1&crm=nonsense&x=2`), "/?x=2");
  });

  it("fills the card", () => {
    const { cardFromCrm } = block("add link", "cardFromCrm");
    const p = { next_step: "Call Anna", why_now: "She asked for January.", next_step_date: "2026-12-22", company: "Acme", champion: "Anna Holm", title: "A pilot" };
    assert.deepEqual(cardFromCrm(p, "2026-12-19"), { title: "Call Anna", description: "Acme · Anna Holm\nShe asked for January.\nCRM: A pilot", date: "2026-12-22" });
    assert.equal(cardFromCrm({ ...p, next_step_date: "2026-12-19" }, "2026-12-19").date, "2026-12-19");
    for (const next_step_date of ["2026-12-18", null]) assert.equal(cardFromCrm({ ...p, next_step_date }, "2026-12-19").date, "2026-12-19");
  });

  it("leaves no holes where the CRM knows nothing", () => {
    const { cardFromCrm } = block("add link", "cardFromCrm");
    const p = { next_step: null, why_now: null, next_step_date: null, company: "Acme", champion: null, title: "A pilot" };
    assert.deepEqual(cardFromCrm(p, "2026-12-19"), { title: "", description: "Acme\nCRM: A pilot", date: "2026-12-19" });
  });

  it("saves nothing on the X: only Add does that for a card he didn't write", () => {
    const { closeAction } = block("close x", "closeAction");
    assert.equal(closeAction({ creating: true, title: "Call Anna", fromCrm: true }), "close");
    assert.equal(closeAction({ creating: true, title: "Call Anna", fromCrm: false }), "save");
  });

  it("goes to the CRM's server as him, with no key in the page", () => {
    const { rewrites } = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf-8"));
    assert.equal(rewrites.find((r) => r.source === "/api/crm")?.destination, "https://excnocqqymvjrdvwdlym.supabase.co/functions/v1/crm-app");
    assert.match(html, /sbFetch\('\/api\/crm'/);
    assert.doesNotMatch(html, /sb_secret|service_role/);
  });
});
