'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {createHash} = require('node:crypto');

const read = file => fs.readFileSync('examples/open-studio/' + file, 'utf8').replaceAll('\r\n', '\n');
const page = read('index.html');
const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)];
assert.equal(scripts.length, 1);
const script = scripts[0][1];
const hash = createHash('sha256').update(script).digest('base64');
assert.ok(page.includes("default-src 'none'; script-src 'sha256-" + hash + "';"));
assert.doesNotMatch(page, /\b(?:src|href|action)\s*=/i);
assert.match(read('room.md'), /60 guest seats/);
assert.match(read('hosts.md'), /Two hosts are confirmed[\s\S]*20 guests/);

const controls = new Map();
for (const [, id] of page.matchAll(/\bid="([^"]+)"/g)) {
  assert.ok(!controls.has(id), 'Duplicate id ' + id);
  controls.set(id, {
    children: [],
    appendChild(child) { this.children.push(child); return child; },
    addEventListener(event, listener) { this[event] = listener; },
  });
}
const get = id => controls.get(id);
const slider = get('requests');
const third = get('third');
const tag = page.match(/<input id="requests"[^>]+>/)[0];
assert.match(tag, /min="1" max="72"/);
slider.defaultValue = slider.value = tag.match(/value="(\d+)"/)[1];
third.checked = false;
vm.runInNewContext(script, {document: {getElementById: get, createElement: () => ({})}});

function check(guests, limit) {
  const count = state => get('seats').children.filter(seat => seat.className === state).length;
  const admitted = Math.min(guests, limit);
  assert.equal(Number(get('count').textContent), guests);
  assert.equal(Number(get('admit').textContent), admitted);
  assert.equal(Number(get('wait').textContent), guests - admitted);
  assert.equal(get('seats').children.length, 60);
  assert.equal(count('booked'), admitted);
  assert.equal(count('open'), limit - admitted);
  assert.equal(count('held'), 60 - limit);
  assert.ok(get('reason').textContent.includes(limit + ' places'));
}
check(48, 40);
for (let guests = 1; guests <= 72; guests++) {
  slider.value = String(guests);
  slider.input();
  check(guests, third.checked ? 60 : 40);
  third.checked = !third.checked;
  third.change();
  check(guests, third.checked ? 60 : 40);
}
third.checked = true;
third.change();
get('reset').click();
check(48, 40);
assert.equal(third.checked, false);
console.log('Open Studio passed all 144 combinations and reset.');
