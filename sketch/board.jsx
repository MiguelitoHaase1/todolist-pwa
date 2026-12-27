// One tab of a drawing: Excalidraw, kept in step with the database (sync.js),
// with an agent's suggestion on top (overlay.js). session.jsx opens and closes it.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { CaptureUpdateAction, Excalidraw, exportToBlob, getCommonBounds, reconcileElements, restoreElements } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import { makeOverlay } from './overlay.js';
import { ghostsOf, openParts } from './proposal.js';
import { makeSync } from './sync.js';

const PICTURE_EDGE = 20;
const LOOK_EVERY = 4000;
const tool = type => ({ type, customType: null, locked: false, fromSelection: false, lastActiveTool: null });

async function makePicture(all) {
  const elements = all.filter(e => !e.isDeleted);
  if (!elements.length) return null;
  const [x, y] = getCommonBounds(elements);
  let scale = 1;
  const blob = await exportToBlob({
    elements, files: null, mimeType: 'image/png', exportPadding: PICTURE_EDGE,
    appState: { exportBackground: true, viewBackgroundColor: '#ffffff', exportWithDarkMode: false },
    getDimensions: (width, height) => { scale = Math.min(2, 2000 / Math.max(width, height)); return { width: width * scale, height: height * scale, scale }; },
  });
  const url = await new Promise((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result); r.onerror = () => fail(r.error); r.readAsDataURL(blob); });
  return { png: url.slice(url.indexOf(',') + 1), box: { x: x - PICTURE_EDGE, y: y - PICTURE_EDGE, scale } };
}

/**
 * host: { load, save, revNow, sendPicture, keep, kept, status } for this tab
 * on: what overlay.js needs. proposal: the open suggestion, or null.
 * Resolves once the board is there. close() resolves when all is saved.
 */
export async function openBoard(el, host, on, proposal) {
  const row = await host.load();
  const first = restoreElements(row?.elements ?? [], null).filter(e => !e.isDeleted);
  let api, sync, ready;
  const isReady = new Promise(done => { ready = done; });

  const root = createRoot(el);
  root.render(
    <Excalidraw
      excalidrawAPI={a => { api = a; }}
      initialData={{
        elements: first,
        // With a suggestion open he looks and taps first. Otherwise the pen is ready.
        appState: { activeTool: tool(proposal ? 'hand' : 'freedraw'), currentItemStrokeWidth: 1, viewBackgroundColor: '#ffffff' },
      }}
      // It hands out its API before it has put the first elements in, and those replace what is there.
      onChange={(_, state) => { if (sync) { sync.changed(); redraw(); } else if (api && !state.isLoading) ready(); }}
      autoFocus
      langCode="en"
      theme="light"
      validateEmbeddable={false}
      UIOptions={{
        canvasActions: { loadScene: false, export: false, saveToActiveFile: false, saveAsImage: false, clearCanvas: false, changeViewBackgroundColor: false, toggleTheme: false },
        tools: { image: false }, // pictures belong in the card's Files
      }}
    />,
  );
  await isReady;

  const all = () => api.getSceneElementsIncludingDeleted();
  const overlay = makeOverlay(el.querySelector('.excalidraw'), api, on);
  let drawnFor = '';
  /** The suggestion follows his drawing: when he moves a box, its suggested arrow goes along. */
  function redraw() {
    if (!proposal && !drawnFor) return;
    const parts = openParts(proposal), needed = new Set(parts.flatMap(p => [...(p.ids ?? []), ...(p.anchors ? [p.anchors.start.id, p.anchors.end.id] : [])]));
    const now = proposal ? JSON.stringify([proposal.id, parts.map(p => p.key), all().filter(e => needed.has(e.id)).map(e => [e.id, e.version])]) : '';
    if (now === drawnFor) return;
    drawnFor = now;
    overlay.draw(ghostsOf(all(), proposal?.parts ?? [])).catch(err => console.error(err));
  }
  function fit({ onlyIfHidden = false } = {}) {
    const shown = [...all().filter(e => !e.isDeleted), ...ghostsOf(all(), proposal?.parts ?? []).flatMap(g => g.draw)];
    if (onlyIfHidden && shown.length) {
      const { scrollX, scrollY, zoom } = api.getAppState(), [x1, y1, x2, y2] = getCommonBounds(shown.filter(e => e.id.startsWith('s-')));
      if ((x1 + scrollX) * zoom.value > 0 && (y1 + scrollY) * zoom.value > 60 && (x2 + scrollX) * zoom.value < el.clientWidth && (y2 + scrollY) * zoom.value < el.clientHeight - 80) return;
    }
    // Clear of Excalidraw's own buttons: along the top, and at the side or, on a phone, at the bottom.
    const wide = el.clientWidth > 730;
    if (shown.length) api.scrollToContent(shown, { fitToContent: true, animate: false, canvasOffsets: { top: 90, right: 40, bottom: wide ? 70 : 110, left: wide ? 230 : 20 } });
  }

  let touched = 0; // when he last had a finger or pencil on it
  const touch = () => { touched = Date.now(); };
  for (const type of ['pointerdown', 'pointermove']) el.addEventListener(type, touch, true);

  const picture = async rev => {
    const made = await makePicture(all());
    if (made) await host.sendPicture(rev, made.png, made.box);
  };
  const takeIn = list => api.updateScene({
    elements: reconcileElements(all(), restoreElements(list, null), api.getAppState()),
    captureUpdate: CaptureUpdateAction.NEVER, // his undo is for his own strokes
  });
  sync = makeSync({
    mine: all, takeIn,
    load: host.load, save: host.save, revNow: host.revNow, keep: host.keep, status: host.status, picture,
  });
  sync.start(row);
  // Strokes this device couldn't save last time. The version decides, as always.
  const kept = host.kept();
  if (kept?.length) { takeIn(kept); sync.changed(); }
  fit();
  redraw();

  const leaving = () => {
    if (document.visibilityState !== 'hidden') { look(); return; }
    // The page may be gone before the save arrives.
    const left = sync.unsaved();
    if (left.length) { host.keep(left); sync.push().catch(() => {}); }
  };
  const look = () => { if (document.visibilityState === 'visible') sync.look().catch(err => console.error(err)); };
  const looking = setInterval(look, LOOK_EVERY);
  document.addEventListener('visibilitychange', leaving);
  window.addEventListener('pagehide', leaving);

  return {
    push: () => sync.push(),
    refresh: () => sync.refresh(),
    look: () => sync.look(),
    pick: key => overlay.pick(key),
    busy: is => overlay.busy(is),
    fit,
    idle: () => Date.now() - touched > 3000,
    /** Another suggestion, the same one with fewer open parts, or none. */
    suggest(next) {
      const had = !!proposal;
      proposal = next;
      redraw();
      if (had && !next && api.getAppState().activeTool.type === 'hand') api.setActiveTool({ type: 'freedraw' });
    },
    async close() {
      try {
        await sync.finish();
      } finally {
        clearInterval(looking);
        document.removeEventListener('visibilitychange', leaving);
        window.removeEventListener('pagehide', leaving);
        overlay.end();
        const elements = all(), rev = sync.rev, left = sync.unsaved().length;
        setTimeout(() => root.unmount());
        // The card is back already; the picture follows by itself.
        this.pictured = left ? Promise.resolve(null) : makePicture(elements)
          .then(made => made && host.sendPicture(rev, made.png, made.box).then(() => made.png));
      }
    },
  };
}
