'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseServices, takePlan, backPlan } = require('../../src/mac/system');
const OURS = 'http://127.0.0.1:18450/proxy.pac';
const isOurs = (u) => /^http:\/\/127\.0\.0\.1:\d+\/proxy\.pac$/.test(u || '');

test('reads every connection', () => {
  assert.deepEqual(parseServices('Wi-Fi\t(null)\tNo\nUSB 10/100 LAN\thttp://office/a.pac\tYes\n'),
    { 'Wi-Fi': { url: null, on: false }, 'USB 10/100 LAN': { url: 'http://office/a.pac', on: true } });
});
test('remembers old settings and gives them back', () => {
  const now = { 'Wi-Fi': { url: null, on: false }, "Sam's iPhone": { url: 'http://office/a.pac', on: true }, VPN: { url: 'http://old/b.pac', on: false } };
  const { before, commands } = takePlan(now, {}, OURS, isOurs);
  assert.deepEqual(before, now);
  assert.equal(commands.length, 3);
  assert.ok(commands[1].includes(`'Sam'\\''s iPhone' '${OURS}'`), commands[1]);
  const taken = Object.fromEntries(Object.keys(now).map((n) => [n, { url: OURS, on: true }]));
  assert.deepEqual(takePlan(taken, before, OURS, isOurs), { before, commands: [] });
  assert.deepEqual(backPlan(taken, before, isOurs).map((c) => c.replace('/usr/sbin/networksetup ', '')), [
    "-setautoproxystate 'Wi-Fi' off", "-setautoproxyurl 'Sam'\\''s iPhone' 'http://office/a.pac'",
    "-setautoproxyurl 'VPN' 'http://old/b.pac'", "-setautoproxystate 'VPN' off"]);
});
test('leaves a setting alone that someone changed since', () => {
  assert.deepEqual(backPlan({ 'Wi-Fi': { url: 'http://vpn/x.pac', on: true } }, { 'Wi-Fi': { url: null, on: false } }, isOurs), []);
});
test('its own address left over from before is never saved as the old one', () => {
  assert.deepEqual(takePlan({ 'Wi-Fi': { url: OURS, on: false } }, {}, OURS, isOurs).before, { 'Wi-Fi': { url: null, on: false } });
  assert.deepEqual(backPlan({ 'Wi-Fi': { url: OURS, on: false } }, {}, isOurs), []);
});
