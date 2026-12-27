// A card's drawing while it is open: the tabs, the bar with an agent's
// suggestion, earlier versions, and the board of the tab he is on.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { openBoard } from './board.jsx';
import { acceptInto, noTo, openParts, sayPart, yesTo } from './proposal.js';

const PROPOSAL = 'id,task_id,tab_id,agent,say,parts,round,feedback,asked_at,updated_at';
const FULL = 'elements,rev,png_rev';
const WAIT = 6000; // how long going back to the card, or to another tab, waits for a save

const stored = {
  get: key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set: (key, value) => { try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch (err) { console.error(err); } },
};
/** An agent whose name is a channel gets the answer itself. Anyone else: the router picks, as for every job from a card. */
export const channelOf = agent => (agent === 'PA' ? 'pa' : /^#[a-z0-9-]{1,40}$/.test(agent) ? agent.slice(1) : null);
function when(iso) {
  const d = new Date(iso), time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? `today ${time}` : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${time}`;
}

/** app: { taskId, get, rpc, status, say(text, undo), asked(ask), saved(items) } */
export async function mount(el, app) {
  const { taskId, get, rpc } = app;
  el.innerHTML = '<div class="sk-head"></div><div class="sk-room"></div>';
  const [headEl, room] = el.children;
  const head = createRoot(headEl);
  const s = { tabs: [], tab: null, proposal: null, busy: false, asking: false, words: '', menu: null, name: '', versions: [], ended: false };
  let board = null, askId = null, leavingTab = Promise.resolve();
  const pictures = [];

  const first = () => ({ id: taskId, name: 'Sketch', pending: false, hidden: false, items: 0 });
  const seen = () => s.tabs.filter(t => !t.hidden);
  const draw = () => { if (!s.ended) head.render(<Head />); };
  const set = more => { Object.assign(s, more); draw(); };

  // ── The database ──
  const hostFor = id => ({
    load: async () => (await get(`sketch_tabs?select=${FULL}&id=eq.${id}`))[0] ?? null,
    save: async changed => {
      const answer = await rpc('sketch_tab_save', { p_tab: id, p_elements: changed });
      const tab = s.tabs.find(t => t.id === id);
      if (tab) { tab.items = answer.items; if (tab.pending) { tab.pending = false; draw(); } } // drawing on a suggested tab keeps it
      app.saved(s.tabs.reduce((n, t) => n + t.items, 0));
      return answer;
    },
    revNow: async () => {
      const now = await rpc('sketch_now', { p_task_id: taskId });
      await news(now);
      const tab = now.tabs.find(t => t.id === id);
      return tab && { rev: tab.rev, png_rev: tab.png_rev };
    },
    sendPicture: (rev, png, box) => rpc('sketch_picture', { p_task_id: id, p_rev: rev, p_png: png, p_box: box }),
    kept: () => stored.get(`sketch-unsaved:${id}`),
    keep: list => stored.set(`sketch-unsaved:${id}`, list?.length ? list : null),
    status: x => { if (s.tab === id) app.status(x); },
  });
  const readProposal = async id => (await get(`task_sketch_proposals?select=${PROPOSAL}&id=eq.${id}&status=eq.open`))[0] ?? null;
  async function readVersions() {
    const tab = s.tab;
    const list = await get(`task_sketch_versions?select=id,why,items,created_at&tab_id=eq.${tab}&order=created_at.desc&limit=30`);
    if (s.tab === tab) set({ versions: list });
  }
  let waiting = []; // open suggestions on this card, all tabs: { id, tab_id, agent, updated_at }

  /** What came in while he had it open: tabs, a new suggestion, an answer from his other device. */
  async function news(now, { quiet = false } = {}) {
    if (s.busy && !quiet) return;
    const before = JSON.stringify([s.tabs, waiting]);
    s.tabs = now.tabs.some(t => t.id === taskId) ? now.tabs : [first(), ...now.tabs];
    waiting = now.proposals;
    const mine = waiting.find(p => p.tab_id === s.tab);
    // The bar coming or going moves the drawing. Never under his pen: then it waits for the next look.
    if (s.tab && (quiet || !board || board.idle()) && (mine?.id !== s.proposal?.id || mine?.updated_at !== s.proposal?.updated_at)) {
      const had = s.proposal, tab = s.tab, next = mine ? await readProposal(mine.id) : null;
      if (s.tab !== tab || (!quiet && (s.busy || (board && !board.idle())))) return;
      show(next);
      if (next && next.id !== had?.id && !quiet) setTimeout(() => board?.fit({ onlyIfHidden: true }), 100);
      readVersions().catch(err => console.error(err));
    }
    if (JSON.stringify([s.tabs, waiting]) !== before) draw();
  }
  function show(proposal) {
    if (proposal?.id !== s.proposal?.id) Object.assign(s, { asking: false, words: '' });
    s.proposal = proposal;
    board?.suggest(proposal);
    draw();
  }

  // ── Tabs ──
  const inTime = work => Promise.race([work.then(() => true, () => false), new Promise(done => setTimeout(() => done(null), WAIT))]);
  async function leave() {
    const old = board;
    board = null;
    if (!old) return true;
    const ok = await inTime(old.close());
    pictures.push(Promise.resolve(old.pictured).catch(err => { console.error(err); return null; }));
    if (!ok) app.say('Your last strokes aren\'t saved yet. They\'re kept on this device: open the sketch again when you\'re online.');
    return ok;
  }
  async function go(id, { rename = false } = {}) {
    if (s.busy || (id === s.tab && board)) return;
    set({ busy: true, menu: null });
    try {
      await leave();
      app.status('opening');
      const open = waiting.find(p => p.tab_id === id);
      const proposal = open ? await readProposal(open.id) : null;
      Object.assign(s, { tab: id, proposal, asking: false, words: '', versions: [] });
      draw(); // the bar takes its room first, so the drawing fits what is left
      const place = document.createElement('div');
      place.className = 'sketch-host';
      room.replaceChildren(place);
      board = await openBoard(place, hostFor(id), {
        pick: key => board?.pick(key), yes: key => decide(true, yesTo(s.proposal.parts, key)), no: key => decide(false, noTo(s.proposal.parts, key)), say: key => sayPart(s.proposal?.parts ?? [], key), with: key => yesTo(s.proposal?.parts ?? [], key),
      }, proposal);
      if (s.ended) { board.close().catch(() => {}); return; }
      stored.set(`sketch-tab:${taskId}`, id);
      app.status('');
      if (rename) openMenu(id);
    } finally { set({ busy: false }); }
    readVersions().catch(err => console.error(err));
  }
  const openMenu = id => set({ menu: 'tab', name: s.tabs.find(t => t.id === id)?.name ?? '' });
  const attempt = work => work().catch(err => { console.error(err); app.say(/^[a-z' ,-]+$/i.test(err.message) ? `Not done: ${err.message}.` : 'That didn\'t work. Check the connection and try again.'); });
  const fresh = async () => news(await rpc('sketch_now', { p_task_id: taskId }), { quiet: true });

  const addTab = () => attempt(async () => {
    let n = 2;
    while (s.tabs.some(t => t.name === `Sketch ${n}`)) n++;
    const id = await rpc('sketch_tab_add', { p_task_id: taskId, p_name: `Sketch ${n}` });
    await fresh();
    await go(id, { rename: true });
  });
  const rename = () => attempt(async () => {
    const tab = s.tabs.find(t => t.id === s.tab), name = s.name.trim();
    set({ menu: null });
    if (!name || name === tab.name) return;
    tab.name = name;
    draw();
    await rpc('sketch_tab_set', { p_tab: tab.id, p_name: name });
  });
  const hide = (id, hidden) => attempt(async () => {
    const tab = s.tabs.find(t => t.id === id);
    set({ menu: null });
    if (hidden && id === s.tab) await board.push();
    await rpc('sketch_tab_set', { p_tab: id, p_hidden: hidden });
    await fresh();
    if (hidden) {
      await go(seen().find(t => t.id !== id)?.id ?? taskId);
      app.say(`"${tab.name}" is hidden.`, () => hide(id, false));
    } else await go(id);
  });

  // ── His answer to a suggestion ──
  const decide = (yes, keys = null) => attempt(async () => {
    const p = s.proposal;
    if (!p || s.busy) return;
    const chosen = keys ?? openParts(p).map(x => x.key), all = chosen.length === openParts(p).length;
    set({ busy: true });
    board.busy(true);
    try {
      await board.push(); // what he drew just now first
      let answer;
      for (let turn = 1; !answer; turn++) {
        try {
          const now = yes ? await hostFor(s.tab).load() : null;
          answer = await rpc('sketch_decide', { p_id: p.id, p_accept: yes, p_keys: chosen, ...(yes && { p_elements: acceptInto(now?.elements ?? [], p.parts, chosen) }) });
        } catch (err) {
          if (turn === 4 || !/changed meanwhile/.test(err.message)) throw err; // his other device drew at that very moment: again, on top of that
        }
      }
      await board.refresh();
      show(answer.proposal.status === 'open' ? { ...answer.proposal } : null);
      if (yes) app.say(all ? 'Added to your drawing.' : 'Added.', () => goBack(answer.version));
      else app.say(all ? 'Rejected.' : 'Rejected that part.', () => attempt(async () => { await rpc('sketch_reopen', { p_id: p.id, p_keys: answer.keys }); await fresh(); }));
      // A suggested tab he turned down is out of sight now.
      s.busy = false;
      await fresh();
      if (s.tabs.find(t => t.id === s.tab)?.hidden) await go(taskId);
      await readVersions();
    } catch (err) {
      s.busy = false;
      await fresh().catch(() => {}); // answered on his other device?
      throw err;
    } finally { board?.busy(false); set({ busy: false }); }
  });

  const goBack = version => attempt(async () => {
    if (s.busy) return;
    set({ busy: true, menu: null });
    try {
      await board.push();
      const { undo } = await rpc('sketch_go_back', { p_version: version });
      await board.refresh();
      app.say('Went back.', () => goBack(undo));
    } finally { set({ busy: false }); }
    await fresh();
    await readVersions();
  });

  const send = () => attempt(async () => {
    const words = s.words.trim(), p = s.proposal;
    if (!words || s.busy) return;
    askId ??= { id: crypto.randomUUID(), words }; // sending twice makes one job
    if (askId.words !== words) askId = { id: crypto.randomUUID(), words };
    set({ busy: true });
    try {
      await board.push(); // the agent reads the drawing from the database
      app.asked(await rpc('sketch_ask', { p_proposal: p.id, p_id: askId.id, p_words: words, p_channel: channelOf(p.agent) }));
      askId = null;
      set({ asking: false, words: '' });
      app.say(`Sent to ${p.agent}.`);
    } finally { set({ busy: false }); }
    await fresh();
  });

  // ── What he sees ──
  function Head() {
    const { proposal: p, busy } = s, tabs = seen(), left = openParts(p).length, hidden = s.tabs.filter(t => t.hidden && !t.pending);
    return <>
      <div className="sk-tabs" role="tablist" aria-label="Tabs">
        <div className="sk-tabs-list">
          {tabs.map(t => <button key={t.id} type="button" role="tab" aria-selected={t.id === s.tab} className={`sk-tab${t.pending ? ' is-pending' : ''}`} disabled={busy}
            onClick={() => (t.id !== s.tab ? go(t.id) : s.menu === 'tab' ? set({ menu: null }) : openMenu(t.id))}>
            <span>{t.name}</span>{waiting.some(w => w.tab_id === t.id) && <i title="A suggestion" aria-label="has a suggestion" />}{t.id === s.tab && <small aria-hidden="true">▾</small>}
          </button>)}
          <button type="button" className="sk-tab sk-plus" onClick={addTab} disabled={busy} aria-label="New tab" title="New tab">+</button>
        </div>
        {s.versions.length > 0 && <button type="button" className="sk-tab sk-back" onClick={() => set({ menu: s.menu === 'versions' ? null : 'versions' })} aria-expanded={s.menu === 'versions'}><span aria-hidden="true">↶</span> Earlier</button>}
      </div>
      {s.menu && <div className="sk-shade" onPointerDown={() => (s.menu === 'tab' ? rename() : set({ menu: null }))} />}
      {s.menu === 'tab' && <form className="sk-menu" onSubmit={e => { e.preventDefault(); rename(); }}>
        <label>Name of this tab<input value={s.name} maxLength={40} autoFocus onFocus={e => e.target.select()} onChange={e => set({ name: e.target.value })} /></label>
        <button type="submit" className="sk-yes">Done</button>
        {tabs.filter(t => !t.pending).length > 1 && <button type="button" onClick={() => hide(s.tab, true)}>Hide this tab</button>}
        {hidden.map(t => <button type="button" key={t.id} onClick={() => hide(t.id, false)}>Show "{t.name}" again</button>)}
      </form>}
      {s.menu === 'versions' && <div className="sk-menu is-right" role="dialog" aria-label="Earlier versions">
        <p>Go back to how it was. You can undo that.</p>
        {s.versions.map(v => <button type="button" key={v.id} disabled={busy} onClick={() => goBack(v.id)}>{v.why}<small>{when(v.created_at)}</small></button>)}
      </div>}
      {p && <div className={`sk-bar${p.asked_at ? ' is-asked' : ''}`} role="region" aria-label={`Suggestion from ${p.agent}`}>
        <div className="sk-says">
          <p><b>{p.agent} suggests:</b> {p.say}</p>
          <small>{p.asked_at ? `You asked for changes: "${p.feedback}". The new suggestion will show up here.` : 'The violet parts are not in your drawing yet. Tap a round button to answer only that one.'}</small>
        </div>
        {!s.asking && <div className="sk-do">
          <button type="button" className="sk-ask" disabled={busy} onClick={() => set({ asking: true })}>Ask for changes</button>
          <button type="button" className="sk-no" disabled={busy} onClick={() => decide(false)}>{left === p.parts.length ? 'Reject' : 'Reject the rest'}</button>
          <button type="button" className="sk-yes" disabled={busy} onClick={() => decide(true)}>{left === p.parts.length ? 'Accept all' : 'Accept the rest'}</button>
        </div>}
        {s.asking && <form className="sk-asking" onSubmit={e => { e.preventDefault(); send(); }}>
          <textarea autoFocus rows={2} maxLength={1200} value={s.words} onChange={e => set({ words: e.target.value })} placeholder={`What should ${p.agent} do differently?`} aria-label="What should be different" />
          <div className="sk-do"><button type="button" disabled={busy} onClick={() => set({ asking: false })}>Cancel</button><button type="submit" className="sk-yes" disabled={busy || !s.words.trim()}>Send</button></div>
        </form>}
      </div>}
    </>;
  }

  await fresh();
  const last = stored.get(`sketch-tab:${taskId}`), has = id => seen().some(t => t.id === id);
  await go(waiting.find(p => !p.asked_at && has(p.tab_id))?.tab_id ?? waiting.find(p => has(p.tab_id))?.tab_id ?? (has(last) ? last : seen().find(t => !t.pending)?.id ?? taskId));

  return {
    /** null: not in time. The strokes are safe on this device by then. */
    async close() {
      s.ended = true;
      const ok = await leave();
      setTimeout(() => head.unmount());
      return ok;
    },
    pictured: () => Promise.all(pictures).then(all => all.at(-1)),
    waiting: () => waiting[0]?.agent ?? null,
  };
}
