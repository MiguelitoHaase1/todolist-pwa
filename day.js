/**
 * The Day view (card 17d9b101), 2026-12-22: the morning brew behind the board's lock.
 *
 * Michael: "the planning first, recap second tab", "super simple", "clear which are
 * actual hardcore meetings and which ones are proposed actions", and "tap through
 * suggestions so it improves".
 *
 * A planning run saves one row per day (`td brew save`). A suggestion counts as right
 * until he says otherwise: he taps Done or "Something else", never Yes (22 Dec). Both
 * go into brew_answers, and the next run reads them. Loaded before the
 * board's own script, which hands over its sign-in and saving in Day.start().
 */
const Day = (() => {
  // --- day rules ---
  const REASONS = [
    { key: 'tomorrow', label: 'Move to tomorrow', said: 'Not that day, moved a day later' },
    { key: 'time', label: 'Wrong time', said: 'Wrong time of day' },
    { key: 'minor', label: 'Not important', said: 'Not important enough' },
    { key: 'done', label: 'Already done', said: 'Already done' },
  ];

  /** Without a plan the page still answers "what matters most": the top of today's column. */
  function dayFromTasks(tasks, today) {
    const due = tasks.filter(t => t.status === 'open' && t.due_date && t.due_date <= today)
      .sort((a, b) => (b.is_next === true) - (a.is_next === true) || (a.priority ?? 3) - (b.priority ?? 3));
    if (!due.length) return [];
    return [{ main: true, options: due.slice(0, 3).map(t => ({ task_id: t.id, title: t.title, due: t.due_date, why: '' })) }];
  }

  /**
   * What a slot shows now: { option, state: 'open' | 'done' } or null when he has been through them all.
   * A task he dropped, or moved to a later day on the board, is out.
   */
  function current(slot, answers, tasks) {
    for (const option of slot.options) {
      const task = tasks.find(t => t.id === option.task_id);
      const answer = answers[option.task_id]?.answer;
      if (!task || answer === 'no') continue;
      if (task.status === 'done') return { option, task, state: 'done' };
      if (answer !== 'yes' && option.due && task.due_date > option.due) continue;
      return { option, task, state: 'open' };
    }
    return null;
  }

  /** The no he gave last in this slot, as long as he hasn't said why. */
  function unexplained(slot, answers) {
    return slot.options.map(o => answers[o.task_id]).filter(a => a?.answer === 'no' && !a.reason)
      .sort((a, b) => a.answered_at < b.answered_at ? 1 : -1)[0] ?? null;
  }

  /** Which day the Plan tab shows: today, or tomorrow once that is planned and today isn't. */
  const planDay = (days, today, tomorrow) =>
    [today, tomorrow].map(d => days.find(x => x.date === d && x.planned_at)).find(Boolean) ?? null;

  /** Calendar and suggestions in one line of time. */
  function timeline(day) {
    return [...day.events.map(e => ({ ...e, type: e.kind })), ...day.slots.filter(s => s.start).map(s => ({ ...s, type: 'slot' }))]
      .sort((a, b) => a.start < b.start ? -1 : a.start > b.start ? 1 : 0);
  }

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  // --- end day rules ---

  let app = null; // what the board lends: fetching, saving, toast
  let tab = 'plan';
  let state = null; // { today, planDate, day (today's recap), plan, answers, tasks, lessons, score }
  let failed = false;
  const root = () => document.getElementById('day');
  const now = () => new Date();
  const localDate = d => d.toLocaleDateString('sv-SE');
  const dayAfter = date => { const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() + 1); return localDate(d); };
  const clock = d => d.toTimeString().slice(0, 5);

  async function rows(path, options) {
    const res = await app.fetch(`/rest/v1/${path}`, options);
    if (!res.ok) throw new Error(`${path.split('?')[0]}: ${res.status}`);
    return res.json();
  }
  /** Insert or update by key. A locked-out save gets a cheerful answer with no rows. */
  async function upsert(table, key, row) {
    const saved = await rows(`${table}?on_conflict=${key}`, {
      method: 'POST', prefer: 'resolution=merge-duplicates,return=representation', body: JSON.stringify(row),
    });
    if (!saved.length) throw new Error(`${table}: nothing saved`);
    return saved[0];
  }

  async function load() {
    const today = localDate(now()), tomorrow = dayAfter(today);
    const midnight = new Date(`${today}T00:00:00`).toISOString();
    const monthAgo = localDate(new Date(Date.now() - 30 * 86400_000));
    try {
      const [days, answers, tasks, lessons] = await Promise.all([
        rows(`brew_days?select=*&date=in.(${today},${tomorrow})`),
        rows(`brew_answers?select=*&date=gte.${monthAgo}`),
        rows(`tasks?select=id,title,priority,due_date,status,is_next,sort_order,completed_at&or=(status.eq.open,completed_at.gte.${midnight})&order=priority.asc`),
        rows('agent_lessons?select=*&scope=eq.brew&status=neq.dropped&order=created_at.desc'),
      ]);
      const planned = planDay(days, today, tomorrow);
      const planDate = planned?.date ?? today;
      state = {
        today, planDate, tasks, lessons, planned: !!planned,
        day: { recap_note: null, tomorrow_note: null, ...days.find(d => d.date === today) },
        plan: planned ?? { events: [], slots: dayFromTasks(tasks, today) },
        answers: Object.fromEntries(answers.filter(a => a.date === planDate).map(a => [a.task_id, a])),
        score: { done: answers.filter(a => a.answer === 'yes').length, swapped: answers.filter(a => a.answer === 'no').length },
      };
      failed = false;
    } catch (err) { console.error(err); failed = true; }
    draw();
  }

  // ── Drawing ─────────────────────────────────────────────────────────────
  const ahead = () => state.planDate > state.today; // looking at tomorrow already

  function slotHtml(slot, i) {
    const at = current(slot, state.answers, state.tasks);
    const why = unexplained(slot, state.answers);
    const asked = why ? `<div class="day-asked">Skipped “${esc(why.title)}”. Why?
      <div class="day-acts">${REASONS.map(r => `<button data-why="${r.key}" data-task="${why.task_id}">${r.key === 'tomorrow' && ahead() ? 'Move a day later' : r.label}</button>`).join('')}</div></div>` : '';
    if (!at) return { cls: 'is-suggested', html: `${asked}<div class="day-note">Nothing more to suggest here. The time is yours.</div>` };
    const { option, task, state: is } = at;
    const tag = is === 'done' ? 'Done' : slot.main ? 'Suggestion · most important' : 'Suggestion';
    return {
      cls: is === 'done' ? 'is-yes is-done' : 'is-suggested',
      html: `${asked}<div class="day-tag">${tag}</div>
        <div class="day-title">${esc(task.title)}</div>
        ${is === 'done' ? '' : `${option.why ? `<div class="day-why">${esc(option.why)}</div>` : ''}
        <div class="day-acts"><button class="is-first" data-done="${task.id}">Done</button><button data-no="${i}">Something else</button></div>`}`,
    };
  }

  function rowHtml(item) {
    const past = !ahead() && item.end <= clock(now()) ? ' is-past' : '';
    if (item.type === 'slot') {
      const { cls, html } = slotHtml(item, state.plan.slots.findIndex(s => s.start === item.start));
      return `<div class="day-row ${cls}${past}${item.main ? ' is-main' : ''}"><time>${item.start}</time><div class="day-box">${html}</div></div>`;
    }
    const link = item.link ? `<a href="${esc(item.link)}" target="_blank" rel="noopener">Join</a>` : '';
    return `<div class="day-row is-${item.type === 'fixed' ? 'fixed' : 'routine'}${past}"><time>${item.start}</time><div class="day-box">
      ${item.type === 'fixed' ? `<div class="day-tag">Calendar · until ${item.end}${item.place ? ` · ${esc(item.place)}` : ''}</div>` : ''}
      <div class="day-title">${esc(item.title)}</div>${link}</div></div>`;
  }

  function lessonsHtml() {
    const { score, lessons } = state;
    const list = lessons.map(l => `<div class="day-lesson"><div class="day-title">${esc(l.lesson)}</div><div class="day-why">${esc(l.evidence)}</div>
      <div class="day-acts">${l.status === 'kept' ? '' : `<button data-lesson="kept" data-id="${l.id}">Keep</button>`}<button data-lesson="dropped" data-id="${l.id}">Drop</button></div></div>`).join('');
    const count = score.done + score.swapped >= 5 ? `<p class="day-note">In the last 30 days you finished ${score.done} suggestions and swapped ${score.swapped}.</p>` : '';
    return `<h2>What it learned from you</h2>${count}${list || '<p class="day-note">Nothing yet. Every Done and Something else goes into the next plan.</p>'}`;
  }

  function planHtml() {
    const { plan, planned } = state;
    const mainAt = plan.slots.findIndex(s => s.main);
    const main = plan.slots[mainAt];
    const at = main && current(main, state.answers, state.tasks);
    const line = timeline(plan).map(rowHtml).join('');
    // The top only names it. Its time and buttons are in the day below, at one place.
    // Without a plan there is no day below, so the whole card stands here.
    const top = !main ? `<p class="day-note">Nothing on your list has to happen ${ahead() ? 'tomorrow' : 'today'}.</p>`
      : main.start ? (at ? `<p class="day-tag">Most important ${ahead() ? 'tomorrow' : 'today'}</p><h1 class="day-top${at.state === 'done' ? ' is-done' : ''}">${esc(at.task.title)}</h1>` : '')
      : (({ cls, html }) => `<div class="${cls}"><div class="day-box day-main">${html}</div></div>`)(slotHtml(main, mainAt));
    return `${top}
      ${line ? `<h2>${ahead() ? 'Your day tomorrow' : 'Your day'}</h2>${line}` : ''}
      ${planned ? '' : '<p class="day-note" style="margin-top:20px">No plan was made for today, so this is the top of your board. Your calendar isn’t in it.</p>'}
      ${lessonsHtml()}`;
  }

  function recapHtml() {
    const { day, plan, tasks, today, answers } = state;
    const done = tasks.filter(t => t.status === 'done');
    const open = ahead() ? [] : plan.slots.map(s => current(s, answers, tasks)).filter(x => x?.state === 'open' && x.task.due_date <= today).map(x => x.task);
    return `<h2 style="margin-top:0">Done today</h2>
      ${done.length ? `<ul class="day-list">${done.map(t => `<li>${esc(t.title)}</li>`).join('')}</ul>` : '<p class="day-note">Nothing ticked off yet.</p>'}
      ${open.length ? `<h2>Planned, still open</h2><ul class="day-list">${open.map(t => `<li>${esc(t.title)}<div class="day-acts"><button data-done="${t.id}">Done</button><button data-tomorrow="${t.id}">Move to tomorrow</button></div></li>`).join('')}</ul>` : ''}
      <label for="day-recap">How was today?</label><textarea id="day-recap" maxlength="4000">${esc(day.recap_note)}</textarea>
      <label for="day-tomorrow">What matters most tomorrow?</label><textarea id="day-tomorrow" maxlength="1000" style="min-height:64px">${esc(day.tomorrow_note)}</textarea>
      <div class="day-acts"><button class="is-first" data-save-recap>Save</button></div>
      <p class="day-note" style="margin-top:12px">The next plan reads this.</p>`;
  }

  function draw() {
    if (!app || root().hidden) return;
    // A redraw must not eat what he is writing.
    const typed = ['day-recap', 'day-tomorrow'].map(id => document.getElementById(id)?.value);
    const head = `<div class="day-tabs" role="tablist"><button role="tab" data-tab="plan" aria-selected="${tab === 'plan'}">Plan</button><button role="tab" data-tab="recap" aria-selected="${tab === 'recap'}">Recap</button>
      <time>${(tab === 'plan' && state ? new Date(`${state.planDate}T12:00:00`) : now()).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</time></div>`;
    const body = state ? (tab === 'plan' ? planHtml() : recapHtml())
      : failed ? '<p class="day-note">Couldn’t load your day. Tap ↻ to try again.</p>' : '<p class="day-note">Loading…</p>';
    root().innerHTML = `<div class="day-in">${head}${body}</div>`;
    ['day-recap', 'day-tomorrow'].forEach((id, i) => { const el = document.getElementById(id); if (el && typed[i] !== undefined) el.value = typed[i]; });
  }

  // ── His taps ────────────────────────────────────────────────────────────
  async function save(task, start, value) {
    const row = { date: state.planDate, task_id: task.id, title: task.title, start: start ?? null, answer: value, reason: null, answered_at: now().toISOString() };
    await upsert('brew_answers', 'date,task_id', row);
    state.answers[task.id] = row;
  }
  async function putBack(id, before) {
    if (before) { await upsert('brew_answers', 'date,task_id', before); state.answers[id] = before; }
    else { await rows(`brew_answers?date=eq.${state.planDate}&task_id=eq.${id}`, { method: 'DELETE' }); delete state.answers[id]; }
  }

  async function swap(slot) {
    const { task } = current(slot, state.answers, state.tasks);
    const before = state.answers[task.id];
    await save(task, slot.start, 'no');
    draw();
    app.toast('Skipped.', async () => { await putBack(task.id, before); draw(); });
  }

  /** Changes a task the way the board does, with Undo. */
  async function change(id, updates, event, said, alsoUndo = null) {
    const task = state.tasks.find(t => t.id === id);
    const before = Object.fromEntries(Object.keys(updates).map(k => [k, task[k] ?? null]));
    await app.patchTask(id, updates);
    app.emitEvent(id, event, before.due_date ?? before.status, updates.due_date ?? updates.status);
    Object.assign(task, updates);
    draw();
    app.toast(said, async () => { await app.patchTask(id, before); Object.assign(task, before); await alsoUndo?.(); draw(); });
  }
  /** Finishes the to-do itself, as ✓ on the board does. Doing a suggestion is the yes the next plan learns from. */
  async function finish(id) {
    const slot = state.plan.slots.find(s => current(s, state.answers, state.tasks)?.task.id === id);
    const before = state.answers[id];
    await change(id, { status: 'done' }, 'status_changed', '✓ Done, also on your board', slot && (() => putBack(id, before)));
    if (slot) await save(state.tasks.find(t => t.id === id), slot.start, 'yes').catch(err => console.error(err)); // the tick is what counts
  }
  const postpone = (id, from = state.today) => change(id, { due_date: dayAfter(from), sort_order: null }, 'deferred', from > state.today ? 'Moved a day later' : 'Moved to tomorrow');

  async function explain(id, key) {
    const { said } = REASONS.find(r => r.key === key);
    const row = { ...state.answers[id], reason: said };
    await upsert('brew_answers', 'date,task_id', row);
    state.answers[id] = row;
    if (key === 'tomorrow') return postpone(id, state.planDate);
    if (key === 'done') return finish(id);
    draw();
    app.toast('Got it. The next plan knows.');
  }

  async function judge(id, status) {
    const saved = await rows(`agent_lessons?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify({ status, decided_at: now().toISOString() }) });
    if (!saved.length) throw new Error('lesson not saved');
    state.lessons = state.lessons.map(l => l.id === id ? saved[0] : l).filter(l => l.status !== 'dropped');
    draw();
    app.toast(status === 'kept' ? 'Kept.' : 'Dropped. It won’t use that again.');
  }

  async function saveRecap() {
    const note = id => document.getElementById(id).value.trim() || null;
    const texts = { recap_note: note('day-recap'), tomorrow_note: note('day-tomorrow') };
    await upsert('brew_days', 'date', { date: state.today, ...texts });
    Object.assign(state.day, texts);
    app.toast('Saved. The next plan reads it.');
  }

  function onTap(e) {
    const btn = e.target.closest('button');
    if (!btn) return;
    const d = btn.dataset;
    if (d.tab) { tab = d.tab; draw(); root().scrollTop = 0; return; }
    const job = d.no ? () => swap(state.plan.slots[d.no])
      : d.why ? () => explain(d.task, d.why)
      : d.done ? () => finish(d.done)
      : d.tomorrow ? () => postpone(d.tomorrow)
      : d.lesson ? () => judge(d.id, d.lesson)
      : 'saveRecap' in d ? saveRecap : null;
    if (!job) return;
    btn.closest('.day-acts').querySelectorAll('button').forEach(b => { b.disabled = true; }); // no double taps
    job().catch(err => { console.error(err); app.toast('Not saved. Try again.'); draw(); })
      .finally(() => { if (btn.isConnected) btn.closest('.day-acts').querySelectorAll('button').forEach(b => { b.disabled = false; }); });
  }

  return {
    start(tools) { app = tools; root().addEventListener('click', onTap); },
    /** Shows or hides the view. Fresh data each time it opens. */
    show(open) { root().hidden = !open; if (open) { draw(); load(); } },
    load,
  };
})();
