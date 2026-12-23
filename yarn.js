/**
 * The yarn on a card (9ef54b09), 2026-12-23.
 *
 * Michael: "The yarn - but the logic needs to make sense --- and a great design of the
 * actual thread when clicking one is also needed".
 *
 * One strand is one topic on the card. A knot is something that happened: his prompt, or
 * an agent's work. The end says who moves next: loose is him, a ball of yarn is an agent,
 * a bow is nobody. Agents name the topic (`td act --thread`), so nothing here is guessed.
 */
const Yarn = (() => {
  // --- yarn rules ---
  const DAY = 24 * 3600000;
  const time = x => new Date(x).getTime();
  const isOver = a => a.status === 'undone' || a.status === 'rejected';
  const sameName = (a, b) => (a ?? '').toLowerCase() === (b ?? '').toLowerCase();

  /** Everything on one card, as strands of knots. askState says where a prompt of his is. */
  function spin(acts, asks, askState, now) {
    const threads = [];
    const threadOf = (name, at) => {
      let t = threads.find(t => sameName(t.name, name));
      if (!t) threads.push(t = { name, at, from: null, grows: null, knots: [], working: [], state: 'done', next: '' });
      return t;
    };
    const events = [
      ...asks.map(ask => ({ ask, row: ask })),
      ...acts.map(act => ({ act, row: act })),
    ].map(e => ({ ...e, at: time(e.row.created_at) })).sort((a, b) => a.at - b.at);

    for (const { ask, act, row, at } of events) {
      const t = threadOf(row.thread || 'Updates', at);
      if (act) t.grows ??= act.thread_from;
      if (act?.status === 'working') { t.working.push(act); continue; }
      const last = t.knots.at(-1);
      if (ask) t.knots.push({ id: ask.id, thread: t.name, at, until: at, mine: true, ask, acts: [] });
      // A change and the work it belongs to come seconds apart, so they are one knot.
      else if (last && !last.mine && last.acts[0].agent === act.agent && last.over === isOver(act) && at - last.until <= 120000) { last.acts.push(act); last.until = at; }
      else t.knots.push({ id: act.id, thread: t.name, at, until: at, mine: false, acts: [act], over: isOver(act) });
    }
    for (const t of threads) {
      const parent = threads.find(p => p !== t && t.grows && sameName(p.name, t.grows) && p.at < t.at);
      t.from = parent?.name ?? null;
      t.knots = t.knots.filter((k, i) => !k.ask?.error || i === t.knots.length - 1); // it never started, and he went on
      Object.assign(t, endOf(t, acts, askState, now));
    }
    const knots = threads.flatMap(t => t.knots).sort((a, b) => a.at - b.at);
    /** The first knot to show: the last six, and further back when something there is new. */
    const fold = (news, all = false) => {
      if (all) return 0;
      const firstNew = knots.findIndex(k => k.acts.some(a => news.has(a.id)));
      const from = Math.min(Math.max(0, knots.length - 6), firstNew < 0 ? Infinity : firstNew);
      return from < 2 ? 0 : from; // a button for one row saves nothing
    };
    return { threads, knots, fold };
  }

  /** Who moves next on a strand: 'you', 'agent' or 'done'. */
  function endOf(t, acts, askState, now) {
    const last = t.knots.filter(k => !k.over).at(-1);
    const working = t.working.at(-1);
    if (working && !(last && last.at > time(working.created_at) && last.acts[0]?.agent === working.agent)) {
      return { state: 'agent', next: `${working.agent}: ${working.title}`, act: working };
    }
    const pending = t.knots.flatMap(k => k.acts).findLast(a => a.status === 'pending');
    if (pending) return { state: 'you', next: `Yes or no: ${pending.title}`, act: pending };
    if (last?.ask) {
      const { text, taken } = askState(last.ask, acts, now);
      if (taken || now - last.at > DAY) return { state: 'done', next: '' };
      return { state: last.ask.error ? 'you' : 'agent', next: text, ask: last.ask };
    }
    const needs = last?.acts.findLast(a => a.needs);
    return needs && !needs.needs_met_at ? { state: 'you', next: needs.needs, act: needs } : { state: 'done', next: '' };
  }

  /**
   * Which lane each strand runs in. Rows are the knots from `fold` on, then one row for
   * every open end, his first. A strand that began above the fold starts at row -1.
   */
  function lanes(yarn, fold) {
    const rows = yarn.knots.slice(fold);
    const ends = ['you', 'agent'].flatMap(s => yarn.threads.filter(t => t.state === s));
    const strands = [];
    yarn.threads.forEach((t, colour) => {
      const mine = rows.flatMap((k, i) => k.thread === t.name ? [i] : []);
      const end = ends.indexOf(t);
      if (mine.length === 0 && end < 0) return;
      const to = end < 0 ? mine.at(-1) : rows.length + end;
      const above = t.knots.length > mine.length;
      const born = yarn.knots.findLastIndex(k => k.thread === t.from && k.at <= t.at);
      const grows = !above && born >= 0;
      const start = above || (grows && born < fold) ? -1 : grows ? born - fold : mine[0] ?? to;
      strands.push({ name: t.name, state: t.state, colour, start, to, from: grows && born >= fold ? t.from : null, first: mine[0] ?? to });
    });
    const busy = []; // lane → the last row in use
    for (const s of [...strands].sort((a, b) => a.start - b.start)) {
      const free = busy.findIndex(to => to < s.start);
      s.lane = free < 0 ? busy.length : free;
      busy[s.lane] = s.to;
    }
    return { rows, ends, strands, width: busy.length };
  }

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayOf = d => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  const clock = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  function dayName(at, now) {
    const d = new Date(at), yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    return d.toDateString() === now.toDateString() ? 'Today' : d.toDateString() === yesterday.toDateString() ? 'Yesterday' : dayOf(d);
  }
  function knotTime(at, now) {
    const day = dayName(at, now), t = clock(new Date(at));
    return day === 'Today' ? t : day === 'Yesterday' ? `Yesterday ${t}` : day;
  }

  /** What another AI needs to talk with him about this card. It answers "I'm ready", then he talks. */
  function contextText(card, yarn, files, about, now) {
    const waits = yarn.threads.filter(t => t.state === 'you');
    const link = l => `${l.label || 'Link'}: ${l.url}`;
    const line = k => k.mine ? [`- ${dayOf(new Date(k.at))} ${clock(new Date(k.at))} Me: ${k.ask.words}`]
      : k.acts.map(a => `- ${dayOf(new Date(a.created_at))} ${clock(new Date(a.created_at))} Agent (${a.agent}): ${a.title}${a.why ? ` Why: ${a.why}` : ''}`
        + ({ undone: ' (I undid this.)', rejected: ' (I said no to this.)', pending: ' (Waits for my yes or no.)' }[a.status] ?? '')
        + (a.not_quite_at && !isOver(a) ? ` (I said: not quite${a.not_quite ? `, ${a.not_quite}` : ''}.)` : '')
        + (a.feedback ? ` My answer: ${a.feedback}` : '')
        + (a.links ?? []).filter(l => l?.url).map(l => `\n  ${link(l)}`).join(''));
    const where = { you: t => `Waits for me: ${t.next}`, agent: t => `An agent has it. ${t.next}`, done: () => 'Nothing open.' };
    return [
      'You are my thinking partner for one task from my to-do board. I will talk to you by voice, so this has to feel like a natural conversation.',
      'First: read everything below. Then reply with only these two words: I\'m ready. Add nothing else. I will switch to voice and start.',
      ['HOW TO TALK WITH ME',
        '- Keep each turn to two or three short, spoken sentences. No lists, headings or links.',
        '- Ask one question at a time, then wait for my answer.',
        '- Begin by telling me in one sentence where the task stands. Then ask what I want to get out of this talk.',
        '- Guide me. If something waits for me, bring it up. If I\'m vague, ask for an example. If you disagree, say so and say why.',
        '- Only use facts from below. If you don\'t know, say so. You can\'t open my files or see my board, so ask me to describe what you need.',
        '- When I say "wrap up", stop talking and write a short note I can paste back on the task: what we decided, what an agent should do next, and what I do myself.'].join('\n'),
      about && `I want to talk about the thread "${about}" first. The rest is background.`,
      `THE TASK\n${card.title}${card.due_date ? `\nPlanned for: ${dayOf(new Date(`${card.due_date}T12:00:00`))}` : ''}\nToday: ${dayOf(now)} ${now.getFullYear()}`,
      card.description?.trim() && `THE DESCRIPTION\n${card.description.trim()}`,
      waits.length > 0 && `WAITS FOR ME\n${waits.map(t => `- ${t.name}: ${t.next}`).join('\n')}`,
      yarn.threads.length > 0 && `WHAT HAPPENED SO FAR, BY THREAD\n${yarn.threads.map(t =>
        [`${t.name}${t.from ? ` (grew out of ${t.from})` : ''}. ${where[t.state](t)}`, ...t.knots.flatMap(line)].join('\n')).join('\n\n')}`,
      files.length > 0 && `FILES ON THE CARD (you can't open them)\n${files.map(f => `- ${f}`).join('\n')}`,
    ].filter(Boolean).join('\n\n') + '\n';
  }

  /** [old name, new name] for the threads an agent renamed: the same knots, under another name. */
  function renamed(old, fresh) {
    const nameOf = id => fresh.threads.find(t => t.knots.some(k => k.id === id))?.name;
    return old.threads.filter(t => !fresh.threads.some(f => sameName(f.name, t.name)))
      .map(t => [t.name, t.knots.map(k => nameOf(k.id)).find(Boolean)]).filter(([, now]) => now);
  }
  // --- end yarn rules ---

  const WOOL = ['#3F7A56', '#35618C', '#96590F', '#74568F', '#8A5A44', '#2F7379']; // no red: that's P0
  const wool = i => WOOL[i % WOOL.length];
  const KNOT_Y = 19; // the middle of a row's first line
  const STATE_WORDS = { you: 'Waits for you', agent: 'An agent has it', done: 'Done for now' };
  const $ = id => document.getElementById(id);

  let board;           // what the board lends us, see init
  let cardId = null;   // the card whose yarn is drawn
  let showAll = false; // he tapped Earlier
  let news = new Set();
  let spun = null, laid = null;
  let open = null;     // the thread he is in: { name, ids, all, target }
  const readAll = new Set(); // long texts he unfolded

  const esc = s => board.escHtml(String(s ?? ''));
  const laneX = lane => 13 + lane * gap();
  const gap = () => Math.min(20, 100 / Math.max(1, laid.width)); // many open strands stay narrow on a phone

  // ── The yarn on the card ────────────────────────────────────────────────

  /** taskId null: a new card, with no yarn yet. */
  function draw(taskId, isNew = new Set()) {
    if (taskId !== cardId) { showAll = false; readAll.clear(); close(); spun = null; }
    cardId = taskId;
    news = isNew;
    if (!taskId) return;
    const { actions, asks } = board.rows(taskId);
    const before = spun;
    spun = spin(actions, asks, board.askState, new Date());
    for (const [was, name] of before ? renamed(before, spun) : []) follow(was, name);
    drawYarn();
    if (open) drawThread();
  }

  /** An agent gave the thread its real name. What he wrote in it goes along, and so does the open view. */
  function follow(was, name) {
    const words = [board.draft(cardId, name), board.draft(cardId, was)].filter(x => x.trim()).join('\n\n');
    board.draft(cardId, was, '');
    board.draft(cardId, name, words);
    if (!sameName(open?.name, was)) return;
    open.name = name;
    if ($('thread-ask').value !== words) $('thread-ask').value = words;
  }

  function summary() {
    const n = s => spun.threads.filter(t => t.state === s).length;
    return n('you') ? `${n('you') === 1 ? '1 thing waits' : `${n('you')} things wait`} for you`
      : n('agent') ? 'An agent is on it' : spun.threads.length ? 'Nothing waits for you' : 'No agent has worked on this yet';
  }

  /** What a knot says in one line: the finished work when there is some. */
  const mainAct = k => k.acts.findLast(a => a.kind === 'work') ?? k.acts.at(-1);

  function drawYarn() {
    const now = new Date(), box = $('edit-work');
    const fold = spun.fold(news, showAll);
    laid = lanes(spun, fold);
    const colourOf = name => wool(spun.threads.findIndex(t => t.name === name));
    let above = null;
    const row = (name, look, body, meta, id) => {
      const t = spun.threads.find(t => t.name === name);
      const from = t.from && t.knots[0]?.id === id ? ` <i>from ${esc(t.from)}</i>` : '';
      const label = name === above ? '' : `<b class="yarn-name" style="color:${colourOf(name)}">${esc(name)}${from}</b>`;
      above = name;
      return `<button type="button" class="yarn-row ${look}" data-thread="${esc(name)}"><span class="yarn-text">${label}${body}<span class="yarn-meta">${meta.filter(Boolean).map(esc).join(' · ')}</span></span></button>`;
    };
    const knots = laid.rows.map(k => k.mine
      ? row(k.thread, 'is-mine', `<q class="yarn-title">${esc(k.ask.words)}</q>`, ['You', knotTime(k.at, now)], k.id)
      : row(k.thread, k.over ? 'is-over' : '', `<span class="yarn-title">${esc(mainAct(k).title)}</span>`,
        [k.acts.some(a => news.has(a.id)) && 'New', mainAct(k).agent, knotTime(k.at, now), k.over && 'Undone'], k.id));
    const ends = laid.ends.map(t => {
      above = null; // an end always says which strand it is
      return row(t.name, `yarn-end is-${t.state}`, `<span class="yarn-title">${esc(t.next)}</span>`, [STATE_WORDS[t.state]]);
    });
    const html = `<div class="yarn-top"><span class="yarn-sum">${summary()}</span><button type="button" class="header-btn" data-copy>Copy context</button></div>`
      + (fold ? `<button type="button" class="yarn-earlier" data-earlier>Earlier (${fold})</button>` : '')
      + (laid.rows.length + laid.ends.length ? `<div class="yarn" style="--lanes:${laneX(laid.width - 1) + 17}px"><svg class="yarn-lines" aria-hidden="true"></svg>${knots.join('')}${ends.join('')}</div>` : '');
    if (box.dataset.card !== cardId || box.lastHtml !== html) { box.innerHTML = html; box.lastHtml = html; box.dataset.card = cardId; }
    drawLines();
  }

  /** The strands, once the rows have a height. The sheet is hidden the first time it is filled. */
  function drawLines() {
    const yarn = $('edit-work').querySelector('.yarn');
    if (!yarn || !yarn.offsetHeight) return;
    const rows = [...yarn.querySelectorAll('.yarn-row')];
    const y = i => rows[i].offsetTop + KNOT_Y;
    const laneOf = Object.fromEntries(laid.strands.map(s => [s.name, s]));
    const rope = (d, c, look = '') => `<path d="${d}" stroke="${c}" class="yarn-rope ${look}"/><path d="${d}" class="yarn-twist ${look}"/>`;
    /** Straight down, with the small sway of something soft. */
    const down = (x, a, b) => {
      let d = '';
      for (let at = a, side = 2; at < b; side = -side) {
        const to = b - at < 60 ? b : at + 40, third = (to - at) / 3;
        d += ` C ${x + side} ${at + third} ${x + side} ${to - third} ${x} ${to}`;
        at = to;
      }
      return d;
    };
    const lines = laid.strands.map(s => {
      const x = laneX(s.lane), c = wool(s.colour);
      let at = s.start < 0 ? 0 : y(s.start), d = `M ${x} ${at}`;
      if (s.from) {
        const bend = Math.min(34, (y(s.first) - at) * 0.8);
        d = `M ${laneX(laneOf[s.from].lane)} ${at} C ${laneX(laneOf[s.from].lane)} ${at + bend * 0.7} ${x} ${at + bend * 0.3} ${x} ${at + bend}`;
        at += bend;
      }
      if (s.state === 'done') return rope(d + down(x, at, y(s.to)), c);
      const end = y(s.to);
      const lastKnot = Math.max(at, ...laid.rows.flatMap((k, i) => k.thread === s.name ? [y(i)] : []));
      const solid = s.state === 'you' ? end - 4 : lastKnot;
      return rope(d + down(x, at, solid), c)
        + (s.state === 'you' ? fray(x, end - 5, c) : (end - 9 > solid ? rope(`M ${x} ${solid} L ${x} ${end - 9}`, c, 'is-running') : '') + ball(x, end, c));
    });
    const knots = laid.rows.map((k, i) => {
      const s = laneOf[k.thread], x = laneX(s.lane), c = wool(s.colour);
      const isNew = k.acts.some(a => news.has(a.id));
      return (s.state === 'done' && s.to === i ? bow(x, y(i), c) : '')
        + `<circle cx="${x}" cy="${y(i)}" r="6" stroke="${c}" class="yarn-knot${k.mine ? ' is-mine' : isNew ? ' is-new' : ''}"/>`;
    });
    const svg = yarn.querySelector('.yarn-lines');
    svg.setAttribute('width', laneX(laid.width - 1) + 14);
    svg.setAttribute('height', yarn.offsetHeight);
    svg.innerHTML = lines.join('') + knots.join('');
  }

  const fray = (x, y, c) => `<path class="yarn-fray" stroke="${c}" d="M ${x} ${y} q -1 6 -6 12 M ${x} ${y} q 0 7 -2 14 M ${x} ${y} q 0 7 2 13 M ${x} ${y} q 1 6 6 11"/>`;
  const bow = (x, y, c) => `<path class="yarn-bow" stroke="${c}" d="M ${x} ${y} c -4 -9 -12 -8 -11 -1 c 1 5 7 4 11 1 c 4 -9 12 -8 11 -1 c -1 5 -7 4 -11 1 M ${x} ${y} l -5 11 M ${x} ${y} l 5 11"/>`;
  const ball = (x, y, c) => `<g class="yarn-ball" style="transform-origin:${x}px ${y}px"><circle cx="${x}" cy="${y}" r="9" fill="${c}"/><path d="M ${x - 8} ${y - 2} q 8 -6 15 2 M ${x - 7} ${y + 4} q 7 -7 14 1 M ${x - 3} ${y - 8} q 8 7 2 16"/></g>`;
  const mark = (shape, c) => `<svg class="yt-mark" width="28" height="30" viewBox="0 0 28 30" aria-hidden="true">${shape(14, shape === fray ? 4 : 14, c)}</svg>`;

  // ── One thread, opened ──────────────────────────────────────────────────

  const threadNow = () => spun?.threads.find(t => sameName(t.name, open?.name));

  /** what: a thread's name, or the id of something an agent did in it. */
  function openThread(what) {
    const byId = spun?.threads.find(t => [...t.working, ...t.knots.flatMap(k => k.acts)].some(a => a.id === what));
    const t = byId ?? spun?.threads.find(t => sameName(t.name, what));
    if (!t) return;
    open = { name: t.name, all: false, target: byId ? what : null };
    $('thread').hidden = false;
    $('thread-ask').value = board.draft(cardId, t.name);
    $('thread-list').lastHtml = null;
    drawThread();
    grow();
    const list = $('thread-list');
    const first = (open.target && list.querySelector(`[data-id="${open.target}"]`)) || list.querySelector('.is-new');
    list.scrollTop = first ? Math.max(0, first.offsetTop - 60) : list.scrollHeight;
    $('thread-back').focus({ preventScroll: true });
  }

  /** The box is as tall as his words, up to a third of the screen. */
  function grow() {
    const box = $('thread-ask');
    box.style.height = 'auto';
    box.style.height = `${box.scrollHeight + 2}px`; // the border
  }

  function close() {
    if (!open) return;
    const { name } = open;
    open = null;
    $('thread').hidden = true;
    [...document.querySelectorAll('.yarn-row')].findLast(r => sameName(r.dataset.thread, name))?.focus({ preventScroll: true });
  }

  const askEntry = (ask, at) => {
    const { text } = board.askState(ask, board.rows(cardId).actions, new Date());
    const link = board.webLinks([{ url: ask.link }])[0];
    return `<article class="yt-entry is-mine"><div class="yt-meta">You · ${clock(new Date(at))}</div>
      <div class="yt-words">${esc(ask.words)}</div>
      <div class="yt-meta">${esc(text)}${link ? ` · <a href="${esc(link.url)}" target="_blank" rel="noopener noreferrer">Open in #${esc(ask.channel ?? 'pa')}</a>` : ''}</div></article>`;
  };

  function actEntry(a) {
    const said = board.verdict(a) || { undone: 'You undid this', rejected: 'You said no', accepted: 'You said yes', pending: 'A suggestion' }[a.status];
    const texts = board.changesOn(a).map(c => {
      const long = !/→/.test(c.text) && c.text.length > 60;
      const key = `${a.id}:${c.label}`;
      return `<div class="yt-changed"><b>${esc(c.label)}</b><div class="yt-md${long && !readAll.has(key) ? ' is-cut' : ''}" data-text="${esc(key)}">${board.markdown(c.text)}</div></div>`;
    }).join('');
    const tiles = board.webLinks(a.links).map(l => `<a class="yt-tile" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer"><span>${esc(l.label)}</span><small>${esc(new URL(l.url).hostname.replace(/^www\./, ''))} ↗</small></a>`).join('');
    return `<article class="act yt-entry${news.has(a.id) ? ' is-new' : ''}${isOver(a) ? ' is-over' : ''}" data-id="${esc(a.id)}">
      <div class="yt-meta">${[news.has(a.id) && '<mark>New</mark>', esc(a.agent), clock(new Date(a.created_at)), said].filter(Boolean).join(' · ')}</div>
      <h3 class="act-what">${esc(a.title)}</h3>
      ${a.why ? `<p class="yt-why">${esc(a.why)}</p>` : ''}${texts}${tiles}${board.listenHtml(a)}${board.answerHtml(a)}</article>`;
  }

  function endHtml(t, c) {
    if (t.state === 'done') return `<div class="yt-end">${mark(bow, c)}<p>Done for now. Nothing here waits for you.</p></div>`;
    if (t.state === 'agent') {
      const at = t.act?.created_at ?? t.ask?.created_at;
      return `<div class="yt-end">${mark(ball, c)}<p>${esc(t.next)}${t.act ? ` <small>${esc(board.timeAgo(at, new Date()))}</small>` : ''}</p></div>`;
    }
    const button = t.ask ? '<button type="button" class="header-btn primary" data-reuse>Use these words again</button>'
      : t.act.status === 'pending' ? '' : `<button type="button" class="header-btn primary" data-met="${esc(t.act.id)}">I did it</button>`;
    return `<div class="yt-end is-you">${mark(fray, c)}<div class="yt-need"><b>Your turn</b><p>${esc(t.next)}</p>${button}</div></div>`;
  }

  function drawThread() {
    const t = threadNow();
    if (!t) { close(); return; }

    const now = new Date(), c = wool(spun.threads.indexOf(t));
    const isShown = k => k.acts.some(a => news.has(a.id) || a.id === open.target);
    const from = open.all ? 0 : Math.max(0, Math.min(t.knots.length - 4, ...t.knots.flatMap((k, i) => isShown(k) ? [i] : [])));
    const fold = from < 2 ? 0 : from;
    const who = [...new Set([...t.knots.flatMap(k => k.mine ? ['you'] : k.acts.map(a => a.agent)), ...t.working.map(a => a.agent)])];
    const kin = (name, says) => `<button type="button" class="yt-kin" data-thread="${esc(name)}" style="color:${wool(spun.threads.findIndex(x => x.name === name))}">${says} ${esc(name)}</button>`;
    let day = null;
    const entries = t.knots.slice(fold).map(k => {
      const d = dayName(k.at, now);
      const line = d === day ? '' : `<div class="yt-day">${d}</div>`;
      day = d;
      return line + (k.mine ? askEntry(k.ask, k.at) : k.acts.map(actEntry).join(''));
    }).join('');
    const html = `<header class="yt-title"><h2 id="thread-name">${esc(t.name)}</h2>
        <div class="yt-meta"><span class="yt-state is-${t.state}">${STATE_WORDS[t.state]}</span> ${esc(who.join(', '))} · since ${esc(knotTime(t.at, now))}</div>
        ${t.from ? kin(t.from, 'Grew out of') : ''}${spun.threads.filter(x => x.from === t.name).map(x => kin(x.name, 'Led to')).join('')}</header>
      <div class="yt-strand" style="--wool:${c}">${fold ? `<button type="button" class="yarn-earlier" data-earlier>Earlier (${fold})</button>` : ''}${entries}</div>${endHtml(t, c)}`;
    const list = $('thread-list');
    if (list.lastHtml !== html) {
      list.lastHtml = html;
      const at = list.scrollTop;
      board.drawRows(list, html);
      list.scrollTop = at;
      for (const a of list.querySelectorAll('.yt-md a')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
      for (const text of list.querySelectorAll('.yt-md.is-cut')) {
        if (text.scrollHeight <= text.clientHeight + 4) text.classList.remove('is-cut');
        else text.insertAdjacentHTML('afterend', '<button type="button" class="yt-more">Show all</button>');
      }
    }
    board.ready();
  }

  // ── Copy, and "I did it" ────────────────────────────────────────────────

  async function copy(about) {
    const text = contextText(board.card(), spun, board.files(), about, new Date());
    try { await navigator.clipboard.writeText(text); }
    catch {
      const box = document.createElement('textarea');
      box.value = text;
      box.style.cssText = 'position:fixed;top:0;opacity:0';
      document.body.append(box);
      box.select();
      const ok = document.execCommand('copy');
      box.remove();
      if (!ok) { board.say('Couldn\'t copy it. Try again.'); return; }
    }
    board.say('Copied. Paste it in Claude or ChatGPT, wait for "I\'m ready", then talk.');
  }

  function init(lent) {
    board = lent;
    new ResizeObserver(() => { if (laid) drawLines(); }).observe($('edit-work'));
    document.fonts?.ready.then(() => { if (laid) drawLines(); });
    $('edit-work').addEventListener('click', e => {
      if (e.target.closest('[data-copy]')) copy(null);
      else if (e.target.closest('[data-earlier]')) { showAll = true; drawYarn(); }
      else { const row = e.target.closest('[data-thread]'); if (row) openThread(row.dataset.thread); }
    });
    $('thread-back').addEventListener('click', close);
    $('thread-ask').addEventListener('input', grow);
    $('thread').addEventListener('click', e => { if (e.target === e.currentTarget) close(); });
    $('thread-copy').addEventListener('click', () => copy(open.name));
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && open) { e.stopImmediatePropagation(); close(); }
    }, true);
    $('thread-list').addEventListener('click', e => {
      const kin = e.target.closest('.yt-kin'), more = e.target.closest('.yt-more'), met = e.target.closest('[data-met]');
      if (kin) openThread(kin.dataset.thread);
      else if (e.target.closest('[data-earlier]')) { open.all = true; drawThread(); }
      else if (more) { const text = more.previousElementSibling; readAll.add(text.dataset.text); text.classList.remove('is-cut'); more.remove(); }
      else if (met) board.met(met.dataset.met);
      else if (e.target.closest('[data-reuse]')) board.reuse(threadNow().ask.words);
    });
  }

  /** The channel an answer in the open thread goes to: the last one that worked in it, or null for the router. */
  function channel() {
    for (const k of threadNow()?.knots.toReversed() ?? []) {
      const by = k.mine ? k.ask.channel : k.acts[0].agent;
      const name = by === 'PA' ? 'pa' : by?.replace(/^#/, '');
      if (name && (k.mine || by === 'PA' || by.startsWith('#')) && /^[a-z0-9-]{1,40}$/.test(name)) return name;
    }
    return null;
  }

  return { init, draw, open: openThread, close, grow, channel, name: () => open?.name ?? null };
})();
