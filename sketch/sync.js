// Keeps the open drawing and the database the same, without anyone losing an
// item. Only what changed is sent; the database merges it element by element
// (sketch_save). When its answer shows that someone else drew meanwhile, their
// version is fetched and merged in here. No browser and no Excalidraw in this
// file, so tests/sketch.test.mjs can run two of them against each other.

const mark = e => `${e.version}:${e.versionNonce}`;

/**
 * mine()          all elements on the screen, removed ones too
 * takeIn(list)    merge the database's elements into the screen
 * save(changed)   → { rev, was, lost }
 * load()          → { elements, rev, png_rev } or null
 * revNow()        → { rev, png_rev } or null
 * picture(rev)    make and send the picture of what is on the screen
 * keep(list)      put unsaved elements on this device, null = nothing left
 */
export function makeSync({ mine, takeIn, save, load, revNow, picture, keep, status, wait = 800, longest = 4000, pictureWait = 2500 }) {
  const known = new Map(); // element id → what the database has
  let rev = 0, pictured = 0, running = null, timer = null, since = 0, pictureTimer = null, stopped = false;

  const unsaved = () => mine().filter(e => known.get(e.id) !== mark(e));

  function start(row) {
    known.clear();
    for (const e of row?.elements ?? []) known.set(e.id, mark(e));
    rev = row?.rev ?? 0;
    pictured = row?.png_rev ?? 0;
    changed();
    if (pictured < rev) pictureSoon();
  }

  /** The screen changed. Saves a moment after he pauses, and every few seconds when he doesn't. */
  function changed() {
    if (stopped || !unsaved().length) return;
    status('saving');
    since ||= Date.now();
    clearTimeout(timer);
    timer = setTimeout(() => push().catch(() => {}), Math.max(0, Math.min(wait, since + longest - Date.now())));
  }

  async function pull() {
    const row = await load();
    if (!row) return;
    takeIn(row.elements);
    for (const e of row.elements) known.set(e.id, mark(e));
    rev = row.rev;
    pictured = row.png_rev;
  }

  async function run() {
    for (let changed; (changed = unsaved()).length;) {
      // Kept as they are now: he goes on drawing while this is on its way.
      const sent = changed.map(e => [e.id, mark(e)]);
      const answer = await save(changed);
      for (const [id, m] of sent) known.set(id, m);
      if (answer.was !== rev || answer.lost?.length) await pull();
      else rev = answer.rev;
    }
  }

  /** Save now. One at a time; what he draws meanwhile goes along. */
  function push() {
    clearTimeout(timer);
    since = 0;
    if (!unsaved().length && !running) return Promise.resolve();
    running ??= run().then(() => {
      keep(null);
      status('saved');
      if (pictured < rev) pictureSoon();
    }, err => {
      keep(unsaved());
      status('failed');
      if (!stopped) timer = setTimeout(() => push().catch(() => {}), 5000);
      throw err;
    }).finally(() => { running = null; });
    return running;
  }

  /** Did an agent, or another device, change it? */
  async function look() {
    if (running || stopped) return;
    const now = await revNow();
    if (!now || running || stopped) return;
    if (now.rev > rev) { await pull(); changed(); }
    pictured = Math.max(pictured, now.png_rev);
    if (pictured < rev) pictureSoon();
  }

  /** Something else changed the drawing for him: he accepted a suggestion, or went back. */
  async function refresh() {
    await push();
    await pull();
    changed();
    if (pictured < rev) pictureSoon();
  }

  function pictureSoon() {
    clearTimeout(pictureTimer);
    if (!stopped) pictureTimer = setTimeout(() => sendPicture().catch(err => console.error(err)), pictureWait);
  }

  async function sendPicture() {
    clearTimeout(pictureTimer);
    // Only when the screen is exactly what the database has. Otherwise the next save asks again.
    if (running || unsaved().length || pictured >= rev) return;
    const of = rev;
    await picture(of);
    pictured = Math.max(pictured, of);
  }

  /** Going back to the card: everything saved, then the picture. */
  async function finish() {
    clearTimeout(timer);
    try {
      await push();
      if (unsaved().length) await push(); // drawn in the last moment
    } finally {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(pictureTimer);
    }
  }

  return { start, changed, push, look, refresh, sendPicture, finish, unsaved, get rev() { return rev; } };
}
