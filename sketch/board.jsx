// The drawing board itself: Excalidraw, loaded only when he opens a sketch.
// Built into dist/sketch/ by build.mjs. sketch.js opens and closes it.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { CaptureUpdateAction, Excalidraw, exportToBlob, getCommonBounds, reconcileElements, restoreElements } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import { makeSync } from './sync.js';

const PICTURE_EDGE = 20;
const LOOK_EVERY = 4000;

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
 * host: { load, save, revNow, sendPicture, keep, kept, status }
 * Resolves once the board is there. close() resolves when all is saved.
 */
export async function mount(el, host) {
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
        appState: { activeTool: { type: 'freedraw', customType: null, locked: false, fromSelection: false, lastActiveTool: null }, currentItemStrokeWidth: 1, viewBackgroundColor: '#ffffff' },
      }}
      // It hands out its API before it has put the first elements in, and those replace what is there.
      onChange={(_, state) => { if (sync) sync.changed(); else if (api && !state.isLoading) ready(); }}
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
  if (first.length) api.scrollToContent(undefined, { fitToContent: true, animate: false });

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
    async close() {
      try {
        await sync.finish();
      } finally {
        clearInterval(looking);
        document.removeEventListener('visibilitychange', leaving);
        window.removeEventListener('pagehide', leaving);
        const elements = all(), rev = sync.rev, left = sync.unsaved().length;
        setTimeout(() => root.unmount());
        // The card is back already; the picture follows by itself.
        this.pictured = left ? Promise.resolve(null) : makePicture(elements)
          .then(made => made && host.sendPicture(rev, made.png, made.box).then(() => made.png));
      }
    },
  };
}
