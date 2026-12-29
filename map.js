/**
 * The map: the Kanban's to-dos as branches, area → topic → card (65bd5937).
 * A second way to look at the same board, so it draws inside #board and a tap opens the same card.
 * A card's topic is one line, "People / Meet". bin/card-topics.mjs in the todolist repo fills it in.
 */
const TaskMap = (() => {
  // --- map rules ---
  const AREAS = ['Time To Build', 'People', 'Agents & tools', 'Home & money']; // the order he saw and picked
  const UNSORTED = 'Not sorted yet';
  const split = topic => { const [area, ...rest] = (topic || UNSORTED).split(' / '); return { area, name: rest.join(' / ') }; };
  const rank = area => area === UNSORTED ? AREAS.length + 1 : AREAS.includes(area) ? AREAS.indexOf(area) : AREAS.length;
  const byArea = (a, b) => rank(a) - rank(b) || a.localeCompare(b);

  function branches(tasks, done, tomorrow) {
    const areas = new Map();
    for (const t of [...tasks].sort((a, b) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9') || a.priority - b.priority)) {
      const { area, name } = split(t.topic);
      if (!areas.has(area)) areas.set(area, new Map());
      const topics = areas.get(area);
      if (!topics.has(name)) topics.set(name, []);
      topics.get(name).push({ ...t, soon: !!t.due_date && t.due_date <= tomorrow });
    }
    return [...areas].sort(([a], [b]) => byArea(a, b)).map(([name, topics]) => ({
      name,
      topics: [...topics].map(([name, cards]) => ({ name, cards })).sort((a, b) => b.cards.length - a.cards.length || a.name.localeCompare(b.name)),
      open: [...topics.values()].reduce((n, cards) => n + cards.length, 0),
      last: done.filter(d => split(d.topic).area === name).map(d => d.completed_at).sort().at(-1) ?? null,
    }));
  }

  /** Where a card can go: every topic in use, plus the one it has. */
  function topicChoices(tasks, done, current) {
    return [...new Set([...tasks, ...done].map(t => t.topic).concat(current).filter(Boolean))]
      .sort((a, b) => byArea(split(a).area, split(b).area) || a.localeCompare(b));
  }
  // --- end map rules ---

  const WOOL = ['#35618C', '#96590F', '#3F7A56', '#74568F', '#2F7379']; // as the yarn. No red: that's P0
  const color = area => area === UNSORTED ? '#5D687B' : WOOL[Math.min(rank(area), WOOL.length - 1)];
  const SHUT = 'map-shut';
  const shut = new Set((() => { try { return JSON.parse(localStorage.getItem(SHUT)) ?? []; } catch { return []; } })());
  let watcher;

  function show(board, { tasks, done, tomorrow, undated, esc, day, state, who, news, open }) {
    const root = document.createElement('div');
    root.className = 'map';
    const card = c => `<button type="button" class="map-card${state(c)}${c.soon ? ' is-soon' : ''}" data-id="${c.id}" data-who="${who(c)}"><i class="map-dot"></i><span>${c.is_next ? '★ ' : ''}${esc(c.title)}</span>${news(c.id) ? '<b class="map-news" role="img" aria-label="New from an agent"></b>' : ''}</button>`;
    root.innerHTML = `<svg class="map-lines" aria-hidden="true"></svg>
      <div class="map-head"><b class="map-root">${tasks.length}</b><p><i class="map-dot is-key"></i> due by tomorrow. Tap an area to fold it.${undated ? ` ${undated} without a date ${undated === 1 ? 'isn\'t' : 'aren\'t'} shown.` : ''}</p></div>
      ${branches(tasks, done, tomorrow).map(a => `
        <section class="map-area" style="--wool:${color(a.name)}">
          <div class="map-side"><button type="button" class="map-box" data-area="${esc(a.name)}" aria-expanded="${!shut.has(a.name)}">${esc(a.name)}</button>
            <p>${a.open} open${a.last ? `<br>last done ${day(a.last).replace(' ', '\u00a0')}` : ''}</p></div>
          ${shut.has(a.name) ? '' : `<div class="map-topics">${a.topics.map(q => `
            <div class="map-topic"><h3><span>${esc(q.name)}</span></h3><div class="map-cards">${q.cards.map(card).join('')}</div></div>`).join('')}</div>`}
        </section>`).join('')}`;
    root.addEventListener('click', e => {
      const box = e.target.closest('.map-box'), id = e.target.closest('.map-card')?.dataset.id;
      if (id) return open(id);
      if (!box) return;
      const area = box.dataset.area;
      if (!shut.delete(area)) shut.add(area);
      localStorage.setItem(SHUT, JSON.stringify([...shut]));
      const { scrollTop } = board;
      show(board, { tasks, done, tomorrow, undated, esc, day, state, who, news, open });
      board.scrollTop = scrollTop;
      [...board.querySelectorAll('.map-box')].find(b => b.dataset.area === area)?.focus({ preventScroll: true });
    });
    board.replaceChildren(root);
    watcher?.disconnect();
    watcher = new ResizeObserver(() => lines(root)); // a turned phone, or the font arriving
    watcher.observe(root);
  }

  /** The branches are drawn after the page has placed the words. */
  function lines(root) {
    const o = root.getBoundingClientRect();
    if (!o.width) return;
    const at = el => { const r = el.getBoundingClientRect(); return { l: r.left - o.left, r: r.right - o.left, y: r.top - o.top + r.height / 2, b: r.bottom - o.top }; };
    const curve = (x1, y1, x2, y2) => { const m = (x1 + x2) / 2; return `M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}`; };
    const start = at(root.querySelector('.map-root')), trunk = (start.l + start.r) / 2;
    let out = '';
    for (const area of root.querySelectorAll('.map-area')) {
      const box = at(area.querySelector('.map-box')), wool = area.style.getPropertyValue('--wool');
      out += `<path class="map-trunk" d="M${trunk} ${start.b}V${box.y - 10}Q${trunk} ${box.y} ${box.l} ${box.y}"/>`;
      for (const topic of area.querySelectorAll('.map-topic')) {
        const name = topic.querySelector('h3 span'), h = at(name);
        const from = name.textContent ? h : box; // unsorted cards have no topic to pass through
        if (name.textContent) out += `<path stroke="${wool}" stroke-width="3" d="${curve(box.r, box.y, h.l - 4, h.y)}"/>`;
        for (const dot of topic.querySelectorAll('.map-dot')) { const d = at(dot); out += `<path stroke="${wool}" stroke-opacity=".55" stroke-width="1.4" d="${curve(from.r + 3, from.y, d.l, d.y)}"/>`; }
      }
    }
    const svg = root.querySelector('.map-lines');
    svg.setAttribute('width', o.width); svg.setAttribute('height', o.height);
    svg.innerHTML = out;
  }

  return { show, topicChoices };
})();
