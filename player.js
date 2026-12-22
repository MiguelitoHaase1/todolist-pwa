/**
 * Listen to what an agent did (de8f61a1), 2026-12-22.
 *
 * Michael: "an audio player within the to-do … where I can shut down the screen and
 * all that stuff and it will still be playing on my phone".
 *
 * One <audio> element for the whole app, outside every sheet, so closing the card or a
 * redraw never stops it. A real file in a real audio element is what iOS keeps playing
 * with the screen off. The Media Session gives the lock screen its title and buttons.
 */
const Player = (() => {
  // --- player rules ---
  const RATES = [1, 1.25, 1.5, 2];
  const nextRate = r => RATES[(RATES.indexOf(r) + 1) % RATES.length];
  const clockTime = s => { const t = Math.max(0, Math.round(s || 0)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
  /** Where to pick up again: not in the first seconds, and not at the very end. */
  const resumeAt = (saved, duration) => saved > 5 && saved < duration - 10 ? saved : 0;
  // --- end player rules ---

  let sign, say;
  let now = null; // { path, title, by }
  let retried = false;
  const urls = {}; // path → { url, until }
  const audio = new Audio();
  audio.preload = 'metadata';
  const $ = id => document.getElementById(id);
  const placeKey = path => `listen:${path}`;

  /** Asked for when the card opens: iOS only lets sound start inside the tap itself. */
  async function ready(path) {
    if (urls[path]?.until > Date.now()) return urls[path].url;
    const url = await sign(path);
    urls[path] = { url, until: Date.now() + 50 * 60_000 }; // the link works for an hour
    return url;
  }

  function start(url, at = null) {
    audio.src = url;
    audio.playbackRate = Number(localStorage.getItem('listen-rate')) || 1;
    audio.addEventListener('loadedmetadata', () => {
      audio.currentTime = at ?? resumeAt(Number(localStorage.getItem(placeKey(now.path))), audio.duration);
    }, { once: true });
    return audio.play();
  }

  function play(item) {
    if (now?.path === item.path) { toggle(); return; }
    now = item;
    retried = false;
    $('player').hidden = false;
    $('player-title').textContent = item.title;
    lockScreen();
    const known = urls[item.path]?.until > Date.now() ? urls[item.path].url : null;
    (known ? start(known) : ready(item.path).then(url => start(url))).catch(failed);
    draw();
  }

  function failed(err) {
    if (err?.name === 'AbortError') return; // he picked another one
    if (err?.name !== 'NotAllowedError') console.error(err);
    say(err?.name === 'NotAllowedError' ? 'Tap play once more.' : 'Couldn’t play this. Try again.');
    draw();
  }

  const toggle = () => audio.paused ? audio.play().catch(failed) : audio.pause();
  const skip = by => { audio.currentTime = Math.min(Math.max(0, audio.currentTime + by), audio.duration || 0); };

  function close() {
    audio.pause();
    remember();
    now = null;
    audio.removeAttribute('src');
    audio.load();
    $('player').hidden = true;
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
    draw();
  }

  function remember() {
    if (now && audio.currentTime) localStorage.setItem(placeKey(now.path), String(Math.floor(audio.currentTime)));
  }

  function lockScreen() {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: now.title, artist: now.by, album: 'Tasks',
      artwork: [{ src: '/piece-j-tick-512.png', sizes: '512x512', type: 'image/png' }],
    });
    const on = { play: () => audio.play(), pause: () => audio.pause(), seekbackward: d => skip(-(d.seekOffset || 15)), seekforward: d => skip(d.seekOffset || 30), seekto: d => { audio.currentTime = d.seekTime; } };
    for (const [name, fn] of Object.entries(on)) try { navigator.mediaSession.setActionHandler(name, fn); } catch { /* not on this phone */ }
  }

  function draw() {
    const playing = !!now && !audio.paused;
    $('player-play').textContent = playing ? '❚❚' : '▶';
    $('player-play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
    $('player-rate').textContent = `${audio.playbackRate}×`;
    $('player-time').textContent = `${clockTime(audio.currentTime)} / ${clockTime(audio.duration)}`;
    const bar = $('player-bar');
    bar.max = Math.floor(audio.duration) || 1;
    if (document.activeElement !== bar || playing) bar.value = Math.floor(audio.currentTime);
    document.querySelectorAll('[data-listen]').forEach(b => b.setAttribute('aria-pressed', String(playing && b.dataset.listen === now.path)));
  }

  function init(tools) {
    ({ sign, say } = tools);
    for (const e of ['play', 'pause', 'timeupdate', 'loadedmetadata', 'ratechange']) audio.addEventListener(e, draw);
    audio.addEventListener('pause', remember);
    window.addEventListener('pagehide', remember);
    audio.addEventListener('ended', () => { if (now) localStorage.removeItem(placeKey(now.path)); });
    // Paused for over an hour, the link has run out. Get a new one and go on from there.
    audio.addEventListener('error', () => {
      if (!now || !audio.getAttribute('src')) return;
      if (retried) { failed(audio.error); return; }
      retried = true;
      const at = audio.currentTime;
      delete urls[now.path];
      ready(now.path).then(url => start(url, at || null)).catch(failed);
    });
    $('player-play').addEventListener('click', toggle);
    $('player-back').addEventListener('click', () => skip(-15));
    $('player-on').addEventListener('click', () => skip(30));
    $('player-close').addEventListener('click', close);
    $('player-bar').addEventListener('input', e => { audio.currentTime = Number(e.target.value); });
    $('player-rate').addEventListener('click', () => {
      const r = nextRate(audio.playbackRate);
      audio.defaultPlaybackRate = r; // or the next file starts at 1 again
      audio.playbackRate = r;
      localStorage.setItem('listen-rate', String(r));
    });
    document.addEventListener('click', e => {
      const b = e.target.closest('[data-listen]');
      if (b) play({ path: b.dataset.listen, title: b.dataset.title, by: b.dataset.by });
    });
  }

  return { init, ready, draw };
})();
