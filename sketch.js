// The drawing on a card: the field in the sheet, the mark on the board, and
// opening and closing the full-screen board. The board itself (Excalidraw) is
// in sketch/ and is fetched only when he opens a sketch.
const Sketch = (() => {
  const $ = id => document.getElementById(id);
  const COLUMNS = 'elements,rev,png_rev';
  let app = null;         // { fetch, rpc, say, redraw } from index.html
  let on = new Set();     // cards with something on their sketch
  let ready = false;      // the table answers
  let shown = null;       // the card whose sheet is open
  let open = null;        // { taskId, board } while drawing

  // --- sketch helpers ---
  const STATUS = { saving: 'Saving…', saved: 'Saved', failed: 'Not saved yet, trying again', opening: 'Opening…' };
  function sketchMark(has) {
    return has ? ' <span class="sketch-mark" role="img" aria-label="Has a sketch" title="Has a sketch"><svg viewBox="0 0 24 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12C5 2 9 2 9 8s-3 6-1 6 5-11 8-11-1 9 1 9 3-3 5-4"/></svg></span>' : '';
  }
  const keepKey = taskId => `sketch-unsaved:${taskId}`;
  // --- end sketch helpers ---

  async function get(query) {
    const res = await app.fetch(`/rest/v1/task_sketches?${query}`);
    if (!res.ok) throw new Error(`Sketch failed: ${res.status}`);
    return res.json();
  }

  /** Which open cards have one. Until the table is there the button stays away. */
  async function loadMarks() {
    try {
      const rows = await get('select=task_id,tasks!inner(status)&tasks.status=eq.open&items=gt.0');
      on = new Set(rows.map(r => r.task_id));
      ready = true;
    } catch (err) { console.error(err); } // keep what we had
  }

  function drawField(png) {
    const thumb = $('edit-sketch-thumb');
    thumb.hidden = !png;
    if (png) thumb.querySelector('img').src = `data:image/png;base64,${png}`;
    else thumb.querySelector('img').removeAttribute('src');
    $('edit-sketch-open').textContent = on.has(shown) ? 'Open sketch' : 'Draw';
  }

  async function showField(taskId) {
    shown = taskId;
    $('edit-sketch-field').hidden = !ready || !taskId;
    drawField(null);
    if (!ready || !taskId || !on.has(taskId)) return;
    try {
      const [row] = await get(`select=png&task_id=eq.${taskId}`);
      if (shown === taskId && !open) drawField(row?.png);
    } catch (err) { console.error(err); }
  }

  function hostFor(taskId) {
    const eq = `task_id=eq.${taskId}`;
    return {
      load: async () => (await get(`select=${COLUMNS}&${eq}`))[0] ?? null,
      revNow: async () => (await get(`select=rev,png_rev&${eq}`))[0] ?? null,
      save: async changed => {
        const answer = await app.rpc('sketch_save', { p_task_id: taskId, p_elements: changed });
        on[answer.items > 0 ? 'add' : 'delete'](taskId);
        return answer;
      },
      sendPicture: (rev, png, box) => app.rpc('sketch_picture', { p_task_id: taskId, p_rev: rev, p_png: png, p_box: box }),
      kept: () => { try { return JSON.parse(localStorage.getItem(keepKey(taskId))); } catch { return null; } },
      keep: list => {
        try { if (list?.length) localStorage.setItem(keepKey(taskId), JSON.stringify(list)); else localStorage.removeItem(keepKey(taskId)); } catch (err) { console.error(err); }
      },
      status: s => { $('sketch-status').textContent = STATUS[s]; $('sketch-status').classList.toggle('is-bad', s === 'failed'); },
    };
  }

  function loadCss() {
    if ($('sketch-css')) return;
    const link = Object.assign(document.createElement('link'), { id: 'sketch-css', rel: 'stylesheet', href: '/sketch/board.css' });
    document.head.append(link);
    return new Promise(done => { link.onload = done; link.onerror = () => { link.remove(); done(); }; });
  }

  async function start() {
    const taskId = shown;
    if (!taskId || open) return;
    const mine = open = { taskId, board: null };
    const host = hostFor(taskId);
    $('sketch-title').textContent = $('edit-title').value;
    host.status('opening');
    $('sketch').hidden = false;
    try {
      window.EXCALIDRAW_ASSET_PATH = '/sketch/';
      const [{ mount }] = await Promise.all([import('/sketch/board.js'), loadCss()]);
      if (open !== mine) return; // he went back already
      const el = document.createElement('div');
      el.className = 'sketch-host';
      $('sketch-room').replaceChildren(el);
      const board = await mount(el, host);
      if (open !== mine) { board.close().catch(() => {}); return; }
      mine.board = board;
      if ($('sketch-status').textContent === STATUS.opening) $('sketch-status').textContent = '';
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
    if (!mine.board) { shut(); return; }
    mine.closing = true;
    // Without a connection he shouldn't be kept waiting. The strokes are safe on this device by then.
    const saved = mine.board.close().then(() => true, () => false);
    const inTime = await Promise.race([saved, new Promise(done => setTimeout(() => done(null), 6000))]);
    shut();
    app.redraw();
    if (shown === mine.taskId) drawField($('edit-sketch-thumb').querySelector('img').getAttribute('src')?.split(',')[1]);
    if (!inTime) app.say('Your last strokes aren\'t saved yet. They\'re kept on this device: open the sketch again when you\'re online.');
    await saved;
    const png = await Promise.resolve(mine.board.pictured).catch(err => { console.error(err); return null; });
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

  return { init, loadMarks, showField, mark: taskId => sketchMark(on.has(taskId)), isOpen: () => !!open };
})();
