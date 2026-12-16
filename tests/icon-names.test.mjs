import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

// Chrome keeps an installed app's icon until the icon's address changes.
// New artwork under an old name never reaches a desktop that has the app.
// Change the picture: change the name too, and add the old name here.
const retired = ['icon-192.png', 'icon-512.png', 'favicon.svg', 'favicon-ttb.svg', 'icon-ttb-192.png', 'icon-ttb-512.png', 'apple-touch-icon.png', 'piece-o.svg', 'piece-o-180.png', 'piece-o-192.png', 'piece-o-512.png', 'piece-o-tilt.svg', 'piece-o-tilt-180.png', 'piece-o-tilt-192.png', 'piece-o-tilt-512.png'];
const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const html = read('index.html');
const icons = JSON.parse(read('manifest.json')).icons.map(i => i.src);
const linked = [...html.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]+)"/g)].map(m => m[1]);

test('no icon uses a name that once held other artwork', () => {
  assert.ok(icons.length >= 2 && linked.length >= 3);
  for (const f of [...icons, ...linked]) assert.ok(!retired.includes(f), f);
});

test('every icon exists and the build copies it', () => {
  const build = read('build.mjs');
  for (const f of new Set([...icons, ...linked])) {
    assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), f);
    assert.ok(build.includes(`"${f}"`), `build.mjs skips ${f}`);
  }
});

// Michael, 14 Dec 2026: every app is a Tetris piece, and the top-right brick is always red.
// Michael, 16 Dec 2026: the to-do list is a tick. The J piece, three bricks up and one foot,
// leaned like a hand-drawn tick. The red brick is the tip of the long stroke.
test('the icon and the mark in the top bar are the J piece, leaned into a tick', () => {
  const at = (s, fill) => new RegExp(`fill="${fill}" d="([^"]+)"`).exec(s)[1].match(/M\d+ \d+/g);
  const bar = html.slice(html.indexOf('<h1><svg'), html.indexOf('</h1>'));
  for (const s of [read('piece-j-tick.svg'), bar]) {
    assert.deepEqual(at(s, '#161F36'), ['M48 48', 'M48 96', 'M0 96']);
    assert.deepEqual(at(s, '#BB452F'), ['M48 0']);
    assert.match(s, /rotate\(35[ )]/);
  }
});
