// The drawing on a card: the field in the sheet, the mark on the board, and
// opening and closing the full-screen board. The board itself (Excalidraw, tabs,
// agents' suggestions) is in sketch/ and is fetched only when he opens a sketch.
const Sketch = (() => {
  const $ = id => document.getElementById(id);
  let app = null;         // { fetch, rpc, say, asked, redraw } from index.html
  let on = new Set();     // cards with something on their sketch
  let asks = new Map();   // card → the agent whose suggestion waits in its sketch
  let ready = false;      // the table answers
  let shown = null;       // the card whose sheet is open
  let open = null;        // { taskId, session } while drawing

  // --- sketch helpers ---
  const STATUS = { saving: 'Saving…', saved: 'Saved', failed: 'Not saved yet, trying again', opening: 'Opening…' };
  function sketchMark(has, agent = null) {
    const says = agent ? 'An agent suggests something in the sketch' : 'Has a sketch';
    return has || agent ? ` <span class="sketch-mark${agent ? ' is-waiting' : ''}" role="img" aria-label="${says}" title="${says}"><svg viewBox="0 0 24 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12C5 2 9 2 9 8s-3 6-1 6 5-11 8-11-1 9 1 9 3-3 5-4"/></svg></span>` : '';
  }
  // --- end sketch helpers ---

  async function get(query) {
    const res = await app.fetch(`/rest/v1/${query}`);
    if (!res.ok) throw new Error(`Sketch failed: ${res.status}`);
    return res.json();
  }

  /** Which open cards have one. Until the table is there the button stays away. */
  async function loadMarks() {
    try {
      const open = 'tasks!inner(status)&tasks.status=eq.open';
      const [first, more, waiting] = await Promise.all([get(`task_sketches?select=task_id,${open}&items=gt.0`), get(`task_sketch_tabs?select=task_id,${open}&items=gt.0`), get(`task_sketch_proposals?select=task_id,agent,${open}&status=eq.open&asked_at=is.null`)]);
      on = new Set([...first, ...more].map(r => r.task_id));
      asks = new Map(waiting.map(r => [r.task_id, r.agent]));
      ready = true;
    } catch (err) { console.error(err); } // keep what we had
  }

  function drawField(png) {
    const thumb = $('edit-sketch-thumb');
    thumb.hidden = !png;
    if (png) thumb.querySelector('img').src = `data:image/png;base64,${png}`;
    else thumb.querySelector('img').removeAttribute('src');
    const agent = asks.get(shown), button = $('edit-sketch-open');
    button.textContent = agent ? `See ${agent}'s suggestion` : on.has(shown) ? 'Open sketch' : 'Draw';
    button.classList.toggle('is-waiting', !!agent);
  }

  async function showField(taskId) {
    shown = taskId;
    $('edit-sketch-field').hidden = !ready || !taskId;
    drawField(null);
    if (!ready || !taskId || !on.has(taskId)) return;
    try {
      const [row] = await get(`sketch_tabs?select=png&task_id=eq.${taskId}&hidden_at=is.null&items=gt.0&order=updated_at.desc&limit=1`);
      if (shown === taskId && !open) drawField(row?.png);
    } catch (err) { console.error(err); }
  }

  /** What session.jsx needs from this page. */
  const pageFor = taskId => ({
    taskId, get, rpc: app.rpc, asked: app.asked, say: app.say,
    saved: items => { on[items > 0 ? 'add' : 'delete'](taskId); },
    status: s => { $('sketch-status').textContent = STATUS[s] ?? ''; $('sketch-status').classList.toggle('is-bad', s === 'failed'); },
  });

  function loadCss() {
    if ($('sketch-css')) return;
    const link = Object.assign(document.createElement('link'), { id: 'sketch-css', rel: 'stylesheet', href: '/sketch/board.css' });
    document.head.append(link);
    return new Promise(done => { link.onload = done; link.onerror = () => { link.remove(); done(); }; });
  }

  async function start() {
    const taskId = shown;
    if (!taskId || open) return;
    const mine = open = { taskId, session: null };
    const page = pageFor(taskId);
    $('sketch-title').textContent = $('edit-title').value;
    page.status('opening');
    $('sketch').hidden = false;
    try {
      window.EXCALIDRAW_ASSET_PATH = '/sketch/';
      const [{ mount }] = await Promise.all([import('/sketch/board.js'), loadCss()]);
      if (open !== mine) return; // he went back already
      const el = document.createElement('div');
      el.className = 'sk-session';
      $('sketch-room').replaceChildren(el);
      const session = await mount(el, page);
      if (open !== mine) { session.close().catch(() => {}); return; }
      mine.session = session;
    } catch (err) {
      console.error(err);
      if (open !== mine) return;
      shut();
      app.say('Couldn\'t open the sketch. Check the connection and try again.');
    }
  }

  function shut() {
    open = null;
    $('sketch').hidden = true;
  }

  async function close() {
    const mine = open;
    if (!mine || mine.closing) return;
    if (!mine.session) { shut(); return; }
    mine.closing = true;
    await mine.session.close(); // says so itself when the last strokes couldn't be saved
    const agent = mine.session.waiting();
    if (agent) asks.set(mine.taskId, agent); else asks.delete(mine.taskId);
    shut();
    app.redraw();
    if (shown === mine.taskId) drawField($('edit-sketch-thumb').querySelector('img').getAttribute('src')?.split(',')[1]);
    const png = await mine.session.pictured();
    if (shown !== mine.taskId || open) return;
    if (!on.has(mine.taskId)) drawField(null);
    else if (png) drawField(png);
  }

  function init(given) {
    app = given;
    $('edit-sketch-open').addEventListener('click', start);
    $('edit-sketch-thumb').addEventListener('click', start);
    $('sketch-back').addEventListener('click', close);
    // Excalidraw's keys (Escape, letters) are not the board's.
    $('sketch').addEventListener('keydown', e => e.stopPropagation());
  }

  return { init, loadMarks, showField, mark: taskId => sketchMark(on.has(taskId), asks.get(taskId)), isOpen: () => !!open };
})();
