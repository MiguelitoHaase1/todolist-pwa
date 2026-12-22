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
  function dayFromTasks(tasks, today, answers = {}) {
    const due = tasks.filter(t => t.status === 'open' && answers[t.id]?.answer !== 'no' && t.due_date && t.due_date <= today)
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

  /** What he skipped here and can still take back: everything but what is done or gone. */
  function skipped(slot, answers, tasks) {
    return slot.options.filter(o => answers[o.task_id]?.answer === 'no' && tasks.some(t => t.id === o.task_id && t.status === 'open'));
  }

  /**
   * "Sometimes I just want to roll without choosing" (22 Dec): the one thing for now.
   * What the calendar has on, else the most important one once its time has come,
   * else the first that is still open. Returns { now, meeting: the next one }.
   */
  function rolling(day, answers, tasks, clock) {
    const line = timeline(day);
    const meeting = line.find(x => x.type === 'fixed' && x.start > clock) ?? null;
    const running = line.filter(x => x.type !== 'slot' && x.start <= clock && clock < x.end);
    const on = running.findLast(x => x.type === 'fixed') ?? running.at(-1); // a call during lunch wins
    if (on) return { now: on, meeting };
    const open = [...line.filter(x => x.type === 'slot'), ...day.slots.filter(s => !s.start)]
      .map(s => ({ ...s, type: 'slot', ...current(s, answers, tasks) })).filter(s => s.state === 'open');
    return { now: open.find(s => s.main && s.start <= clock) ?? open[0] ?? null, meeting };
  }

  /** Where his last words about this plan stand: null | 'busy' | 'failed' | 'answered'. */
  function sayState(said, at) {
    if (!said) return null;
    if (said.finished_at) return said.error ? 'failed' : 'answered';
    return at - Date.parse(said.created_at) > 8 * 60_000 ? 'failed' : 'busy';
  }

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  // --- end day rules ---

  let app = null; // what the board lends: fetching, saving, toast
  let tab = 'plan';
  let state = null; // { today, planDate, day (today's recap), plan, answers, tasks, lessons, score, said (his last words about this plan) }
  let failed = false;
  let saying = false; // the box for them is open
  const ROLL = 'day-roll'; // the date he said "just roll" for: it holds that whole day
  const isRolling = () => localStorage.getItem(ROLL) === state.planDate;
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
      const [days, answers, tasks, lessons, said] = await Promise.all([
        rows(`brew_days?select=*&date=in.(${today},${tomorrow})`),
        rows(`brew_answers?select=*&date=gte.${monthAgo}`),
        rows(`tasks?select=id,title,priority,due_date,status,is_next,sort_order,completed_at&or=(status.eq.open,completed_at.gte.${midnight})&order=priority.asc`),
        rows('agent_lessons?select=*&scope=eq.brew&status=neq.dropped&order=created_at.desc'),
        rows(`brew_feedback?select=*&date=in.(${today},${tomorrow})&order=created_at.desc&limit=10`),
      ]);
      const planned = planDay(days, today, tomorrow);
      const planDate = planned?.date ?? today;
      state = {
        today, planDate, tasks, lessons, planned: !!planned,
        day: { recap_note: null, tomorrow_note: null, ...days.find(d => d.date === today) },
        plan: planned ?? { events: [], slots: dayFromTasks(tasks, today) },
        answers: Object.fromEntries(answers.filter(a => a.date === planDate).map(a => [a.task_id, a])),
        said: said.find(f => f.date === planDate) ?? null,
        score: { done: answers.filter(a => a.answer === 'yes').length, swapped: answers.filter(a => a.answer === 'no').length },
      };
      failed = false;
    } catch (err) { console.error(err); failed = true; }
    draw({ byItself: true });
    watch();
  }

  // ── Drawing ─────────────────────────────────────────────────────────────
  const ahead = () => state.planDate > state.today; // looking at tomorrow already

  function slotHtml(slot, i) {
    const at = current(slot, state.answers, state.tasks);
    const why = unexplained(slot, state.answers);
    const asked = why ? `<div class="day-asked">Why skip “${esc(why.title)}”?
      <div class="day-acts">${REASONS.map(r => `<button data-why="${r.key}" data-task="${why.task_id}">${r.key === 'tomorrow' && ahead() ? 'Move a day later' : r.label}</button>`).join('')}</div></div>` : '';
    const back = skipped(slot, state.answers, state.tasks).map(o => `<div class="day-skipped"><span>Skipped “${esc(state.tasks.find(t => t.id === o.task_id).title)}”</span><button data-back="${o.task_id}">Bring back</button></div>`).join('');
    if (!at) return { cls: 'is-suggested', html: `<div class="day-note">Nothing more to suggest here. The time is yours.</div>${asked}${back}` };
    const { option, task, state: is } = at;
    const tag = is === 'done' ? 'Done' : slot.main ? 'Suggestion · most important' : 'Suggestion';
    return {
      id: task.id,
      cls: is === 'done' ? 'is-yes is-done' : 'is-suggested',
      html: `<div class="day-tag">${tag}</div>
        <div class="day-title">${esc(task.title)}</div>
        ${is === 'done' ? '' : `${option.why ? `<div class="day-why">${esc(option.why)}</div>` : ''}
        <div class="day-acts"><button class="is-first" data-done="${task.id}">Done</button><button data-no="${i}">Something else</button></div>`}${asked}${back}`,
    };
  }

  function rowHtml(item) {
    const past = !ahead() && item.end <= clock(now()) ? ' is-past' : '';
    if (item.type === 'slot') {
      const { cls, html, id } = slotHtml(item, state.plan.slots.findIndex(s => s.start === item.start));
      return `<div class="day-row ${cls}${past}${item.main ? ' is-main' : ''}"><time>${item.start}</time><div class="day-box"${id ? ` data-card="${id}"` : ''}>${html}</div></div>`;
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
    return `<h2>What it learned from you</h2>${count}${list || '<p class="day-note">Nothing yet. Every Done, every skip and what you say about a plan goes into the next one.</p>'}`;
  }

  const ROLL_BUTTON = '<button class="is-first" data-roll>Just roll</button>';

  /** "Hey, feedback": he talks, Claude Code on the Mac mini makes a new plan (src/replan.ts in todolist). */
  function sayHtml() {
    const { said } = state;
    const is = sayState(said, Date.now());
    if (is === 'busy') return `<div class="day-say" aria-live="polite"><p class="day-quote">“${esc(said.words)}”</p><p class="day-working">Making a new plan. It shows up here by itself.</p></div>`;
    if (saying) return `<div class="day-say"><label for="day-words">What should be different?</label>
      <textarea id="day-words" maxlength="4000" placeholder="Just talk. Say what’s wrong and why."></textarea>
      <div class="day-acts"><button class="is-first" data-say>Make a new plan</button><button data-say-close>Cancel</button></div></div>`;
    const answer = is === 'failed' ? `<p class="day-quote">“${esc(said.words)}”</p><p>That didn’t give a new plan. The old one still stands.</p>`
      : is === 'answered' ? `<p class="day-quote">“${esc(said.words)}”</p><p>${said.undone_at ? 'You went back to the plan from before.' : esc(said.reply)}</p>` : '';
    return `<div class="day-say${answer ? '' : ' is-quiet'}" aria-live="polite">${answer}<div class="day-acts">${answer ? '' : ROLL_BUTTON}<button data-say-open>${answer ? 'Say more' : 'Change this plan'}</button>
      ${is === 'failed' ? '<button data-say-again>Try again</button>' : is === 'answered' && said.before && !said.undone_at ? '<button data-say-undo>Back to the old plan</button>' : ''}</div></div>`;
  }

  const dateHtml = date => `<p class="day-tag day-date">${new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</p>`;

  /** Without a plan the next thing is the new top of today's column, less what he skipped. */
  const rollDay = () => state.planned ? state.plan : { events: [], slots: dayFromTasks(state.tasks, state.today, state.answers) };

  /** One thing, one button. The rest of the day waits behind "Show the whole day". */
  function rollHtml() {
    const { now: it, meeting } = rolling(rollDay(), state.answers, state.tasks, ahead() ? '' : clock(now()));
    const card = !it ? '<h1 class="day-top">That’s everything. The rest of the day is yours.</h1>'
      : it.type === 'slot' ? `<div class="is-yes is-main"><div class="day-box day-main" data-card="${it.task.id}">
        <div class="day-tag">${ahead() ? `First tomorrow · ${it.start}` : it.start > clock(now()) ? `Next · ${it.start}` : 'Now'}</div>
        <div class="day-title">${esc(it.task.title)}</div>${it.option.why ? `<div class="day-why">${esc(it.option.why)}</div>` : ''}
        <div class="day-acts"><button class="is-first" data-done="${it.task.id}">Done</button></div></div></div>`
      : `<div class="is-${it.type}"><div class="day-box day-main"><div class="day-tag">Now · until ${it.end}${it.place ? ` · ${esc(it.place)}` : ''}</div>
        <div class="day-title">${esc(it.title)}</div>${it.link ? `<a href="${esc(it.link)}" target="_blank" rel="noopener">Join</a>` : ''}</div></div>`;
    return `${dateHtml(state.planDate)}${card}
      ${meeting ? `<p class="day-note day-then">In your calendar at ${meeting.start}: ${esc(meeting.title)}</p>` : ''}
      <div class="day-acts"><button data-roll-stop>Show the whole day</button></div>`;
  }

  function planHtml() {
    if (isRolling()) return rollHtml();
    const { plan, planned } = state;
    const mainAt = plan.slots.findIndex(s => s.main);
    const main = plan.slots[mainAt];
    const at = main && current(main, state.answers, state.tasks);
    const line = timeline(plan).map(rowHtml).join('');
    // The top only names it. Its time and buttons are in the day below, at one place.
    // Without a plan there is no day below, so the whole card stands here.
    const top = !main ? `<p class="day-note">Nothing on your list has to happen ${ahead() ? 'tomorrow' : 'today'}.</p>`
      : main.start ? (at ? `<p class="day-tag">Most important ${ahead() ? 'tomorrow' : 'today'}</p><h1 class="day-top${at.state === 'done' ? ' is-done' : ''}">${esc(at.task.title)}</h1>` : '')
      : (({ cls, html, id }) => `<div class="${cls}"><div class="day-box day-main"${id ? ` data-card="${id}"` : ''}>${html}</div></div>`)(slotHtml(main, mainAt));
    return `${dateHtml(state.planDate)}${top}
      ${sayState(state.said, Date.now()) && !saying ? `<div class="day-acts">${ROLL_BUTTON}</div>` : ''}${sayHtml()}
      ${line ? `<h2>${ahead() ? 'Your day tomorrow' : 'Your day'}</h2>${line}` : ''}
      ${planned ? '' : '<p class="day-note" style="margin-top:20px">No plan was made for today, so this is the top of your board. Your calendar isn’t in it.</p>'}
      ${lessonsHtml()}`;
  }

  function recapHtml() {
    const { day, plan, tasks, today, answers } = state;
    const done = tasks.filter(t => t.status === 'done');
    const open = ahead() ? [] : plan.slots.map(s => current(s, answers, tasks)).filter(x => x?.state === 'open' && x.task.due_date <= today).map(x => x.task);
    return `${dateHtml(today)}<h2 class="day-first">Done today</h2>
      ${done.length ? `<ul class="day-list">${done.map(t => `<li data-card="${t.id}">${esc(t.title)}</li>`).join('')}</ul>` : '<p class="day-note">Nothing ticked off yet.</p>'}
      ${open.length ? `<h2>Planned, still open</h2><ul class="day-list">${open.map(t => `<li data-card="${t.id}">${esc(t.title)}<div class="day-acts"><button data-done="${t.id}">Done</button><button data-tomorrow="${t.id}">Move to tomorrow</button></div></li>`).join('')}</ul>` : ''}
      <label for="day-recap">How was today?</label><textarea id="day-recap" maxlength="4000">${esc(day.recap_note)}</textarea>
      <label for="day-tomorrow">What matters most tomorrow?</label><textarea id="day-tomorrow" maxlength="1000" style="min-height:64px">${esc(day.tomorrow_note)}</textarea>
      <div class="day-acts"><button class="is-first" data-save-recap>Save</button></div>
      <p class="day-note" style="margin-top:12px">The next plan reads this.</p>`;
  }

  const FIELDS = ['day-recap', 'day-tomorrow', 'day-words'];
  function draw({ byItself = false } = {}) {
    if (!app || root().hidden) return;
    // Fresh data must not take the box away while he types or dictates in it.
    if (byItself && FIELDS.includes(document.activeElement?.id)) return;
    // A redraw must not eat what he is writing.
    const typed = FIELDS.map(id => document.getElementById(id)?.value);
    const body = state ? (tab === 'plan' ? planHtml() : recapHtml())
      : failed ? '<p class="day-note">Couldn’t load your day. Tap ↻ to try again.</p>' : '<p class="day-note">Loading…</p>';
    root().innerHTML = `<div class="day-in">${body}</div>`;
    FIELDS.forEach((id, i) => { const el = document.getElementById(id); if (el && typed[i] !== undefined) el.value = typed[i]; });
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

  /** He changed his mind about a skip. If the skip moved the card to a later day, it comes back to this one. */
  async function bringBack(id) {
    const { due } = state.plan.slots.flatMap(s => s.options).find(o => o.task_id === id);
    const task = state.tasks.find(t => t.id === id);
    if (due && task.due_date > due) {
      const was = task.due_date;
      await app.patchTask(id, { due_date: due });
      app.emitEvent(id, 'due_date_set', was, due);
      task.due_date = due;
    }
    await putBack(id, null);
    draw();
    app.toast('Back in your plan.');
  }

  // "Now" moves with the clock while he rolls, also when he leaves the page open.
  setInterval(() => { if (state && tab === 'plan' && isRolling() && !document.hidden && !root().querySelector('button:disabled')) draw({ byItself: true }); }, 60_000);

  let watching = null;
  /** While a new plan is being made: look every few seconds, then show it. */
  function watch() {
    clearTimeout(watching);
    if (root().hidden || !state || sayState(state.said, Date.now()) !== 'busy') return;
    const { id } = state.said;
    watching = setTimeout(async () => {
      try {
        const [row] = await rows(`brew_feedback?select=finished_at&id=eq.${id}`);
        if (row?.finished_at) return load();
      } catch (err) { console.error(err); } // away for a moment: look again
      if (sayState(state.said, Date.now()) === 'failed') draw();
      watch();
    }, 3000);
  }

  async function say(words) {
    if (!words) { app.toast('Say something first.'); return; }
    const [row] = await rows('brew_feedback', { method: 'POST', prefer: 'return=representation', body: JSON.stringify({ date: state.planDate, words }) });
    if (!row) throw new Error('feedback not saved');
    state.said = row;
    saying = false;
    document.activeElement?.blur();
    draw();
    watch();
  }
  async function oldPlan() {
    const { id, before } = state.said;
    await upsert('brew_days', 'date', { date: state.planDate, ...before });
    state.said = (await rows(`brew_feedback?id=eq.${id}`, { method: 'PATCH', prefer: 'return=representation', body: JSON.stringify({ undone_at: now().toISOString() }) }))[0] ?? state.said;
    await load();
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
    const slot = [...state.plan.slots, ...rollDay().slots].find(s => current(s, state.answers, state.tasks)?.task.id === id);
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
    if ('sayOpen' in d) { saying = true; draw(); document.getElementById('day-words').focus(); return; }
    if ('sayClose' in d) { saying = false; draw(); return; }
    if ('roll' in d || 'rollStop' in d) {
      if ('roll' in d) localStorage.setItem(ROLL, state.planDate); else localStorage.removeItem(ROLL);
      draw(); root().scrollTop = 0; return;
    }
    const job = 'say' in d ? () => say(document.getElementById('day-words').value.trim())
      : 'sayAgain' in d ? () => say(state.said.words)
      : 'sayUndo' in d ? oldPlan
      : d.back ? () => bringBack(d.back)
      : d.no ? () => swap(state.plan.slots[d.no])
      : d.why ? () => explain(d.task, d.why)
      : d.done ? () => finish(d.done)
      : d.tomorrow ? () => postpone(d.tomorrow)
      : d.lesson ? () => judge(d.id, d.lesson)
      : 'saveRecap' in d ? saveRecap : null;
    if (!job) return;
    btn.closest('.day-acts, .day-skipped').querySelectorAll('button').forEach(b => { b.disabled = true; }); // no double taps
    job().catch(err => { console.error(err); app.toast('Not saved. Try again.'); draw(); })
      .finally(() => { if (btn.isConnected) btn.closest('.day-acts, .day-skipped').querySelectorAll('button').forEach(b => { b.disabled = false; }); });
  }

  return {
    start(tools) { app = tools; root().addEventListener('click', onTap); },
    /** Shows 'plan' or 'recap', or hides with null. Call load() after it for fresh data. */
    show(which) {
      root().hidden = !which;
      if (!which) { clearTimeout(watching); return; }
      if (which !== tab) root().scrollTop = 0;
      tab = which;
      draw();
    },
    load,
  };
})();
