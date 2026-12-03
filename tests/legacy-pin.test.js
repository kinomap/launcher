'use strict';
// Run: node tests/legacy-pin.test.js
// The 6-digit PC-bridge code screen of the legacy-TV page, run in a fake old-TV runtime (node:vm, no dependencies).
var fs = require('fs');
var path = require('path');
var vm = require('vm');
var assert = require('assert');

var html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
var src = /<script>([\s\S]*)<\/script>/.exec(html)[1];

// 1. The code screen is strict ES5 (no arrows, let/const, template strings, fetch, Promise, async, ES6 helpers).
var a = src.indexOf('Legacy TV: 6-digit code');
var b = src.indexOf('function renderTvRoute()');
assert(a > 0 && b > a, 'pin code region not found');
var region = src.slice(a, b);
[/=>/, /\blet\s+[A-Za-z_$]/, /\bconst\s+[A-Za-z_$]/, /`/, /\bfetch\s*\(/, /\bPromise\b/, /\basync\b/, /\bawait\b/, /\.includes\(/, /\.startsWith\(/, /\.endsWith\(/, /\.padStart\(/, /Object\.assign/, /\bclass\s+\w+/, /\.\.\.[A-Za-z_$]/].forEach(function (re) {
  assert(!re.test(region), 'ES6 construct in the PIN screen: ' + re);
});
new Function(src);

var ORSAY = 'Mozilla/5.0 (SmartHub; SMART-TV; U; Linux/SmartTV; Maple2012) AppleWebKit/534.7 (KHTML, like Gecko) SmartTV Safari/534.7';

function boot(opts) {
  opts = opts || {};
  var elements = {};
  var listeners = { document: {}, window: {} };
  var store = opts.storage === false ? null : (opts.store || {});
  var navigations = [];
  var xhrs = [];
  var timers = [];

  function el(id) {
    if (!elements[id]) {
      elements[id] = {
        id: id, style: {}, innerText: '', className: '', _attrs: {},
        classes: [], classList: { add: function (c) { this.owner.classes.push(c); }, remove: function (c) { var i = this.owner.classes.indexOf(c); if (i !== -1) this.owner.classes.splice(i, 1); } },
        setAttribute: function (k, v) { this._attrs[k] = v; }, getAttribute: function (k) { return this._attrs[k] || null; },
        querySelector: function () { return el(id + ':child'); }, focus: function () {}
      };
    }
    elements[id].classList.owner = elements[id];
    return elements[id];
  }

  function XHR() { this.headers = {}; this.readyState = 0; this.status = 0; this.responseText = ''; xhrs.push(this); }
  XHR.prototype.open = function (m, u) { this.method = m; this.url = u; };
  XHR.prototype.setRequestHeader = function (k, v) { this.headers[k] = v; };
  XHR.prototype.send = function (body) { if (opts.xhrThrow) throw new Error('blocked'); this.body = body; };
  XHR.prototype.abort = function () { this.aborted = true; };
  XHR.prototype.reply = function (status, data) { this.readyState = 4; this.status = status; this.responseText = typeof data === 'string' ? data : JSON.stringify(data); this.onreadystatechange(); };

  var win = {
    navigator: { userAgent: opts.ua || ORSAY, appVersion: opts.ua ? '' : 'Maple' },
    location: { search: opts.search || '', assign: function (u) { navigations.push(u); }, href: '' },
    history: { length: 1, back: function () { navigations.push('BACK'); } },
    addEventListener: function (n, f) { listeners.window[n] = f; },
    TVXInteractionPlugin: opts.tvx ? { executeAction: function (a) { navigations.push('TVX:' + a); } } : undefined
  };
  Object.defineProperty(win.location, 'href', { get: function () { return ''; }, set: function (v) { navigations.push(v); } });
  if (store) win.localStorage = { getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; }, setItem: function (k, v) { store[k] = String(v); } };
  else win.localStorage = { getItem: function () { throw new Error('denied'); }, setItem: function () { throw new Error('denied'); } };
  win.Proxy = function () {};
  var docEl = { className: '' };
  var doc = {
    documentElement: docEl, getElementById: el, createElement: function () { return { noModule: false }; },
    addEventListener: function (n, f) { listeners.document[n] = f; }
  };
  win.window = win;
  var ctx = vm.createContext({
    window: win, document: doc, navigator: win.navigator, XMLHttpRequest: XHR,
    setTimeout: function (fn, ms) { var id = timers.length + 1; timers.push({ id: id, fn: fn, ms: ms, cleared: false }); return id; },
    clearTimeout: function (id) { timers.forEach(function (t) { if (t.id === id) t.cleared = true; }); },
    JSON: JSON, Math: Math, Date: Date, encodeURIComponent: encodeURIComponent, parseInt: parseInt, String: String, console: console
  });
  vm.runInContext(src, ctx);
  var firstPaintClass = docEl.className;
  if (listeners.document.DOMContentLoaded) listeners.document.DOMContentLoaded();
  var classAfterDcl = docEl.className;
  var focusAfterDcl = el('card-app').classes.slice();
  var requestsAfterDcl = xhrs.length;
  if (listeners.window.load) listeners.window.load();
  if (listeners.window.pageshow) listeners.window.pageshow();

  var api = {
    el: el, navigations: navigations, xhrs: xhrs, store: store, win: win, timers: timers,
    flushTimers: function (minMs) {
      timers.slice().forEach(function (t) { if (!t.cleared && t.ms >= (minMs || 0)) { t.cleared = true; t.fn(); } });
    },
    key: function (props) { var prevented = false; listeners.document.keydown({ keyCode: props.code || 0, which: props.code || 0, key: props.key, preventDefault: function () { prevented = true; } }); return prevented; },
    type: function (digits) { for (var i = 0; i < digits.length; i++) api.key({ key: digits.charAt(i), code: 48 + Number(digits.charAt(i)) }); },
    pin: function () { var s = ''; for (var i = 0; i < 6; i++) s += el('pin-cell-' + i).innerText; return s; },
    status: function () { return el('pin-status').innerText; },
    statusClass: function () { return el('pin-status').className; },
    ctx: ctx, docEl: docEl, firstPaintClass: firstPaintClass, classAfterDcl: classAfterDcl, focusAfterDcl: focusAfterDcl, requestsAfterDcl: requestsAfterDcl
  };
  return api;
}

var tests = [];
function test(name, fn) { tests.push([name, fn]); }

var LAN = 'http://192.168.0.143:18470/tv/KeyKeyKey123/lite/';
var GOOD = { ok: true, lan_url: LAN, pair_ticket: 'T'.repeat(32), expires_in: 120 };
var CONFIRMED = { ok: true, tv_token: 'eyJ.tv.token', device: { id: 'x' } };
// claim -> LAN probe (/health) -> confirm-claim over the LAN -> open the bridge
function finishPairing(tv, claimBody, tokenOut) {
  tv.xhrs[0].reply(200, claimBody || GOOD);
  var lan = (claimBody && claimBody.lan_url) || LAN;
  tv.xhrs[1].reply(200, { ok: true });
  tv.xhrs[2].reply(200, { ok: true, tv_token: tokenOut || 'eyJ.tv.token' });
  return lan;
}

test('an old TV gets the code screen, a modern one the normal page', function () {
  var tv = boot();
  assert.strictEqual(tv.el('legacy-screen').style.display, 'block');
  assert.strictEqual(tv.el('main-page').style.display, 'none');
  var modern = boot({ ua: 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/69.0.3497.106 TV Safari/537.36' });
  assert.notStrictEqual(modern.el('legacy-screen').style.display, 'block');
});

test('screen text: 2 short instruction lines and the IP:port fallback hint', function () {
  assert(html.indexOf('Включите «ТВ-мост» в KINOSOTA Player на компьютере и введите 6-значный код с экрана плеера') !== -1);
  assert(html.indexOf('Не подключается по коду? Введите в Start Parameter MSX напрямую: IP:порт с экрана плеера.') !== -1);
  assert(html.indexOf('← Назад в MSX') !== -1 && html.indexOf('Стереть') !== -1 && html.indexOf('Подключить') !== -1);
  assert.strictEqual((html.match(/id="pin-cell-\d"/g) || []).length, 6);
});

test('remote digit keys 0-9 (main row, numpad, key names, Orsay codes) fill six cells and stop at six', function () {
  var tv = boot();
  tv.type('123456');
  assert.strictEqual(tv.pin(), '123456');
  tv.type('9');
  assert.strictEqual(tv.pin(), '123456');
  var other = boot();
  other.key({ code: 96 }); other.key({ code: 105 }); other.key({ code: 101 }); other.key({ code: 17 }); other.key({ key: '7', code: 0 }); other.key({ code: 12 });
  assert.strictEqual(other.pin(), '091077');
  // Outside Orsay the same codes are plain numpad keys: 101 = 5, 98 = 2.
  var modern = boot({ ua: 'Mozilla/5.0 (Linux; NetCast) AppleWebKit/534.26 Safari/534.26' });
  modern.key({ code: 101 }); modern.key({ code: 98 });
  assert.strictEqual(modern.pin(), '52');
});

test('the delete key and the on-screen Erase remove the last digit', function () {
  var tv = boot();
  tv.type('1234');
  assert.strictEqual(tv.key({ code: 8 }), true);
  assert.strictEqual(tv.pin(), '123');
  tv.key({ key: 'Backspace', code: 0 });
  assert.strictEqual(tv.pin(), '12');
  tv.ctx.legacyPadPress('del');
  assert.strictEqual(tv.pin(), '1');
});

test('the on-screen keypad works with arrows and OK for remotes without digits', function () {
  var tv = boot();
  // starts on 2: OK -> 2, Down -> 5, Right -> 6, Down -> 9
  assert.strictEqual(tv.el('pad-0-1').className, 'pin-key focused');
  tv.key({ code: 13 });
  tv.key({ code: 40 }); tv.key({ code: 13 });
  tv.key({ code: 39 }); tv.key({ code: 13 });
  tv.key({ code: 40 }); tv.key({ code: 13 });
  assert.strictEqual(tv.pin(), '2569');
  tv.key({ code: 40 });                        // bottom row, right column: Connect (not pressed yet)
  assert.strictEqual(tv.el('pad-3-2').className, 'pin-key focused');
  assert.strictEqual(tv.el('pad-2-2').className, 'pin-key');
  assert.strictEqual(tv.xhrs.length, 0);
  tv.key({ code: 37 }); tv.key({ code: 13 });  // Left -> 0
  assert.strictEqual(tv.pin(), '25690');
  tv.key({ code: 37 }); tv.key({ code: 13 });  // Left -> Erase
  assert.strictEqual(tv.pin(), '2569');
  tv.key({ code: 40 });                        // the Back button below the keypad
  assert.strictEqual(tv.el('legacy-back').className, 'pin-key focused');
  tv.key({ code: 13 });
  assert.deepStrictEqual(tv.navigations, ['https://msx.benzac.de/']);  // no history and no MSX plugin: the MSX start page
});

test('Return / Exit / Back keys go back to MSX', function () {
  [10009, 461, 88, 45, 27].forEach(function (code) {
    var tv = boot({ tvx: true });
    tv.key({ code: code });
    assert.deepStrictEqual(tv.navigations, ['TVX:back'], 'code ' + code);
  });
});

test('Connect with fewer than 6 digits asks for 6 and sends nothing', function () {
  var tv = boot();
  tv.type('123');
  tv.ctx.legacyPadPress('ok');
  assert.strictEqual(tv.xhrs.length, 0);
  assert(/6/.test(tv.status()) && tv.statusClass() === 'error');
});

test('a good code: claim, LAN probe, confirm over the LAN, then the bridge opens with the token in the fragment', function () {
  var tv = boot();
  tv.type('482917');
  tv.ctx.legacyPadPress('ok');
  assert.strictEqual(tv.xhrs.length, 1);
  var x = tv.xhrs[0];
  assert.strictEqual(x.method, 'POST');
  assert.strictEqual(x.url, 'http://watch.scenrix.com/api/v1/tv/bridge/claim');
  assert.strictEqual(x.headers['Content-Type'], 'application/json');
  var body = JSON.parse(x.body);
  assert.strictEqual(body.pin, '482917');
  assert(/^[A-Za-z0-9_.:-]{8,128}$/.test(body.device_id), body.device_id);
  assert.strictEqual(body.device_name, 'Samsung Orsay TV');
  assert.strictEqual(tv.store.kinosota_tv_device_id, body.device_id);
  x.reply(200, GOOD);
  assert.deepStrictEqual(tv.navigations, []);  // nothing opens before the LAN is proven
  assert.strictEqual(tv.xhrs[1].method, 'GET');
  assert.strictEqual(tv.xhrs[1].url, 'http://192.168.0.143:18470/tv/KeyKeyKey123/health');
  assert.strictEqual(tv.store.kinosota_tv_bridge_token, undefined);
  tv.xhrs[1].reply(200, { ok: true });
  var c = tv.xhrs[2];
  assert.strictEqual(c.method, 'POST');
  assert.strictEqual(c.url, 'http://192.168.0.143:18470/tv/KeyKeyKey123/api/v1/desktop/tv-bridge/confirm-claim');
  assert.deepStrictEqual(JSON.parse(c.body), { pair_ticket: GOOD.pair_ticket, device_id: body.device_id });
  c.reply(200, CONFIRMED);
  assert.deepStrictEqual(tv.navigations, [LAN + '?d=' + tv.store.kinosota_tv_device_id + '#tv_token=eyJ.tv.token']);
  assert.strictEqual(tv.store.kinosota_tv_bridge_token, 'eyJ.tv.token');  // the TV remembers it: no code next time
  assert.strictEqual(tv.statusClass(), 'ok');
});

test('the device id survives a reload and is reused for every claim', function () {
  var first = boot();
  first.type('111111');
  first.ctx.legacyPadPress('ok');
  var id = JSON.parse(first.xhrs[0].body).device_id;
  first.xhrs[0].reply(404, { detail: { code: 'PIN_INVALID_OR_EXPIRED' } });
  first.type('222222');
  first.ctx.legacyPadPress('ok');
  assert.strictEqual(JSON.parse(first.xhrs[1].body).device_id, id);
});

test('without usable localStorage a stable in-memory id is used', function () {
  var tv = boot({ storage: false });
  tv.type('111111');
  tv.ctx.legacyPadPress('ok');
  var id = JSON.parse(tv.xhrs[0].body).device_id;
  assert(/^[A-Za-z0-9_.:-]{8,128}$/.test(id));
  tv.xhrs[0].reply(404, {});
  tv.type('222222');
  tv.ctx.legacyPadPress('ok');
  assert.strictEqual(JSON.parse(tv.xhrs[1].body).device_id, id);
});

test('the TV limit shows a clear Russian message and clears the code', function () {
  var tv = boot();
  tv.type('482917');
  tv.ctx.legacyPadPress('ok');
  tv.xhrs[0].reply(409, { detail: { code: 'TV_DEVICE_LIMIT_REACHED', limit: 2, active_count: 2 } });
  assert(tv.status().indexOf('2 телевизора') !== -1 && tv.statusClass() === 'error');
  assert.strictEqual(tv.pin(), '');
  assert.deepStrictEqual(tv.navigations, []);
});

test('wrong code, rate limit and network failure are explained', function () {
  var cases = [[404, { detail: { code: 'PIN_INVALID_OR_EXPIRED' } }, 'Код не подходит'], [429, { detail: { code: 'TV_CLAIM_RATE_LIMITED' } }, 'Слишком много'], [0, null, 'Нет связи'], [500, 'oops', 'Не удалось']];
  cases.forEach(function (c) {
    var tv = boot();
    tv.type('482917');
    tv.ctx.legacyPadPress('ok');
    tv.xhrs[0].reply(c[0], c[1] === null ? '' : c[1]);
    assert(tv.status().indexOf(c[2]) !== -1, c[0] + ': ' + tv.status());
    assert.strictEqual(tv.pin(), '');
  });
  var t = boot();
  t.type('482917');
  t.ctx.legacyPadPress('ok');
  t.xhrs[0].ontimeout();
  assert(t.status().indexOf('Нет связи') !== -1);
});

test('a server answer with a non-LAN address is never opened (open-redirect guard)', function () {
  ['http://8.8.8.8:18470/tv/KeyKeyKey123/lite/', 'http://evil.example.com/tv/KeyKeyKey123/lite/', 'https://192.168.0.5:18470/tv/KeyKeyKey123/lite/',
   'http://192.168.0.5:18470/other/', 'http://192.168.0.5:18470/tv/KeyKeyKey123/lite/?x=1', 'http://172.32.0.5:18470/tv/KeyKeyKey123/lite/', 'javascript:alert(1)', 'http://127.0.0.1:18470/tv/KeyKeyKey123/lite/'].forEach(function (url) {
    var tv = boot();
    tv.type('482917');
    tv.ctx.legacyPadPress('ok');
    tv.xhrs[0].reply(200, { ok: true, lan_url: url, pair_ticket: 'T'.repeat(32) });
    assert.deepStrictEqual(tv.navigations, [], url);
    assert.strictEqual(tv.xhrs.length, 1, 'no LAN request to ' + url);
    assert.strictEqual(tv.statusClass(), 'error');
  });
  ['http://10.0.0.5:1024/tv/abcdef/lite/', 'http://172.16.0.1:18470/tv/KeyKeyKey123/lite/', 'http://169.254.1.2:18470/tv/KeyKeyKey123/lite/'].forEach(function (url) {
    var tv = boot();
    tv.type('482917');
    tv.ctx.legacyPadPress('ok');
    finishPairing(tv, { ok: true, lan_url: url, pair_ticket: 'T'.repeat(32) }, 'a b');
    assert.deepStrictEqual(tv.navigations, [url + '?d=' + tv.store.kinosota_tv_device_id + '#tv_token=a%20b'], url);
  });
});

test('inside MSX the address is opened through the interaction plugin', function () {
  var tv = boot({ tvx: true });
  tv.type('482917');
  tv.ctx.legacyPadPress('ok');
  finishPairing(tv);
  assert.deepStrictEqual(tv.navigations, ['TVX:link:' + LAN + '?d=' + tv.store.kinosota_tv_device_id + '#tv_token=eyJ.tv.token']);
});

test('a second press while a request is running does not send twice and input is frozen', function () {
  var tv = boot();
  tv.type('482917');
  tv.ctx.legacyPadPress('ok');
  tv.ctx.legacyPadPress('ok');
  tv.type('1');
  assert.strictEqual(tv.xhrs.length, 1);
  assert.strictEqual(tv.pin(), '482917');
});

test('claim timeout fallback and an unreachable LAN PC show firewall guidance and bind nothing', function () {
  var stuck = boot();
  stuck.type('482917');
  stuck.ctx.legacyPadPress('ok');
  stuck.flushTimers(16000);
  assert.strictEqual(stuck.xhrs[0].aborted, true);
  assert(stuck.status().indexOf('Нет связи') !== -1 && stuck.statusClass() === 'error');
  assert.strictEqual(stuck.pin(), '');

  var thrown = boot({ xhrThrow: true });
  thrown.type('482917');
  thrown.ctx.legacyPadPress('ok');
  assert(thrown.status().indexOf('Нет связи') !== -1 && thrown.statusClass() === 'error');

  [0, 404].forEach(function (healthStatus) {
    var blocked = boot({ tvx: true });
    blocked.type('482917');
    blocked.ctx.legacyPadPress('ok');
    blocked.xhrs[0].reply(200, GOOD);
    blocked.xhrs[1].reply(healthStatus, healthStatus ? '' : null);
    assert(blocked.status().indexOf('файрвол') !== -1 && blocked.statusClass() === 'error', 'health ' + healthStatus);
    assert.strictEqual(blocked.xhrs.length, 2, 'no confirm-claim, so no slot is taken');
    assert.deepStrictEqual(blocked.navigations, []);
    assert.strictEqual(blocked.pin(), '482917');  // the code is still valid: Connect retries
    assert.strictEqual(blocked.store.kinosota_tv_bridge_token, undefined);
  });
  var slow = boot();
  slow.type('482917');
  slow.ctx.legacyPadPress('ok');
  slow.xhrs[0].reply(200, GOOD);
  slow.flushTimers(5000);  // the LAN probe never answers
  assert(slow.status().indexOf('файрвол') !== -1);
});

test('a failed confirmation (limit / expired ticket) is explained and nothing opens', function () {
  var tv = boot();
  tv.type('482917');
  tv.ctx.legacyPadPress('ok');
  tv.xhrs[0].reply(200, GOOD);
  tv.xhrs[1].reply(200, { ok: true });
  tv.xhrs[2].reply(409, { detail: { code: 'TV_DEVICE_LIMIT_REACHED' } });
  assert(tv.status().indexOf('2 телевизора') !== -1 && tv.statusClass() === 'error');
  assert.deepStrictEqual(tv.navigations, []);
  var late = boot();
  late.type('482917');
  late.ctx.legacyPadPress('ok');
  late.xhrs[0].reply(200, GOOD);
  late.xhrs[1].reply(200, { ok: true });
  late.xhrs[2].reply(404, { detail: { code: 'PAIR_TICKET_INVALID' } });
  assert(late.status().indexOf('Код не подходит') !== -1);
});

test('a bridge page that does not open is explained but the screen is not wiped', function () {
  var tv = boot();
  tv.type('482917');
  tv.ctx.legacyPadPress('ok');
  finishPairing(tv);
  tv.flushTimers(12000);
  assert(tv.status().indexOf('Нажмите «Подключить»') !== -1 && tv.statusClass() === 'error');
});

var RECONNECT_URL = 'http://watch.scenrix.com/api/v1/tv/bridge/reconnect';
function paired() { return { store: { kinosota_tv_device_id: 'tv-0123456789abcdef', kinosota_tv_bridge_token: 'old.tv.token' } }; }

test('a TV that is already bound reconnects at once WITHOUT a code', function () {
  var tv = boot(paired());
  assert.strictEqual(tv.xhrs.length, 1);
  var x = tv.xhrs[0];
  assert.strictEqual(x.url, RECONNECT_URL);
  assert.deepStrictEqual(JSON.parse(x.body), { tv_token: 'old.tv.token', device_id: 'tv-0123456789abcdef' });
  assert(tv.status().indexOf('уже привязан') !== -1);
  x.reply(200, { status: 'ready', lan_url: LAN, tv_token: 'new.tv.token' });
  assert.strictEqual(tv.xhrs[1].url, 'http://192.168.0.143:18470/tv/KeyKeyKey123/health');
  assert.deepStrictEqual(tv.navigations, []);
  tv.xhrs[1].reply(200, { ok: true });
  assert.deepStrictEqual(tv.navigations, [LAN + '?d=tv-0123456789abcdef#tv_token=new.tv.token']);
  assert.strictEqual(tv.store.kinosota_tv_bridge_token, 'new.tv.token');
});

test('reconnect: PC bridge off -> clear message, token kept, Connect retries; new code still works', function () {
  var tv = boot(paired());
  tv.xhrs[0].reply(409, { detail: { code: 'BRIDGE_OFFLINE' } });
  assert(tv.status().indexOf('ПК-мост не запущен') !== -1 && tv.statusClass() === 'error');
  assert.strictEqual(tv.store.kinosota_tv_bridge_token, 'old.tv.token');
  tv.ctx.legacyPadPress('ok');  // no digits typed: retry the reconnect
  assert.strictEqual(tv.xhrs.length, 2);
  assert.strictEqual(tv.xhrs[1].url, RECONNECT_URL);
  tv.xhrs[1].reply(409, { detail: { code: 'BRIDGE_OFFLINE' } });
  tv.type('482917');  // a different account / a new code
  tv.ctx.legacyPadPress('ok');
  assert.strictEqual(tv.xhrs[2].url, 'http://watch.scenrix.com/api/v1/tv/bridge/claim');
});

test('reconnect: an unbound TV drops its token and asks for a new code', function () {
  var tv = boot(paired());
  tv.xhrs[0].reply(401, { detail: { code: 'TV_DEVICE_REVOKED' } });
  assert(tv.status().indexOf('отвязан') !== -1 && tv.statusClass() === 'error');
  assert.strictEqual(tv.store.kinosota_tv_bridge_token, '');
  tv.ctx.legacyPadPress('ok');
  assert.strictEqual(tv.xhrs.length, 1);  // no more reconnect attempts with a dead token
  assert(tv.status().indexOf('6') !== -1);
});

test('reconnect: LAN unreachable shows firewall guidance and opens nothing; no internet is explained', function () {
  var tv = boot(paired());
  tv.xhrs[0].reply(200, { status: 'ready', lan_url: LAN, tv_token: 'new.tv.token' });
  tv.xhrs[1].reply(0, '');
  assert(tv.status().indexOf('файрвол') !== -1);
  assert.deepStrictEqual(tv.navigations, []);
  assert.strictEqual(tv.store.kinosota_tv_bridge_token, 'old.tv.token');
  var off = boot(paired());
  off.xhrs[0].reply(0, '');
  assert(off.status().indexOf('Нет связи') !== -1);
});

test('debug=1 prints pairing steps without codes or tokens', function () {
  var tv = boot({ search: '?debug=1' });
  tv.type('482917');
  tv.ctx.legacyPadPress('ok');
  tv.xhrs[0].reply(200, GOOD);
  var text = tv.el('legacy-debug').innerText;
  assert(text.indexOf('/api/v1/tv/bridge/claim -> 200') !== -1 && text.indexOf('482917') === -1);
});

// ── 0.4.2: one clean screen at start (no Launcher -> PIN -> portal flicker) ──
var MODERN = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/69.0.3497.106 TV Safari/537.36';

test('0.4.2 the whole script lives in <head> and the mode class is set synchronously before the first paint', function () {
  var headEnd = html.indexOf('</head>');
  assert(html.indexOf('<script>') > 0 && html.indexOf('<script>') < headEnd, 'script must be in <head>');
  assert.strictEqual((html.match(/<script>/g) || []).length, 1);
  assert(html.indexOf('html.is-legacy #main-page { display: none; }') !== -1);
  var old = boot();
  assert(/is-legacy/.test(old.firstPaintClass) && /is-legacy-pin/.test(old.firstPaintClass), 'class before DOMContentLoaded: ' + old.firstPaintClass);
});

test('0.4.2 case A: a modern TV sees only #main-page, no legacy class, focus on #card-app at DOMContentLoaded', function () {
  var tv = boot({ ua: MODERN });
  assert.strictEqual(tv.firstPaintClass, '');
  assert.strictEqual(tv.docEl.className, '');
  assert.strictEqual(tv.el('legacy-screen').style.display, 'none');
  assert.strictEqual(tv.el('legacy-connecting').style.display, 'none');
  assert.strictEqual(tv.el('main-page').style.display, 'block');
  assert(tv.focusAfterDcl.indexOf('focused') !== -1, 'focus must be set on DOMContentLoaded, before window.load');
  assert.strictEqual(tv.xhrs.length, 0);
});

test('0.4.2 case B: old TV with a token sees only the connecting screen, no PIN pad, reconnect runs at once', function () {
  var tv = boot(paired());
  assert(/is-legacy-conn/.test(tv.firstPaintClass) && !/is-legacy-pin/.test(tv.firstPaintClass));
  assert.strictEqual(tv.el('main-page').style.display, 'none');
  assert.strictEqual(tv.el('legacy-screen').style.display, 'none');
  assert.strictEqual(tv.el('legacy-connecting').style.display, 'block');
  assert.strictEqual(tv.requestsAfterDcl, 1);
  assert.strictEqual(tv.xhrs[0].url, RECONNECT_URL);
  assert(html.indexOf('Подключаемся к вашему ПК') !== -1 && html.indexOf('legacy-conn-back') !== -1);
  // success: straight into the portal, never through the PIN pad
  tv.xhrs[0].reply(200, { status: 'ready', lan_url: LAN, tv_token: 'new.tv.token' });
  tv.xhrs[1].reply(200, { ok: true });
  assert.strictEqual(tv.navigations.length, 1);
  assert.strictEqual(tv.el('legacy-screen').style.display, 'none');
  assert.strictEqual(tv.el('main-page').style.display, 'none');
});

test('0.4.2 case B: the PIN pad appears only after reconnect errors (409, 401, 0, LAN unreachable)', function () {
  [[409, { detail: { code: 'BRIDGE_OFFLINE' } }], [401, { detail: { code: 'TV_DEVICE_REVOKED' } }], [0, null]].forEach(function (c) {
    var tv = boot(paired());
    assert.strictEqual(tv.el('legacy-screen').style.display, 'none');
    tv.xhrs[0].reply(c[0], c[1]);
    assert.strictEqual(tv.el('legacy-screen').style.display, 'block');
    assert.strictEqual(tv.el('legacy-connecting').style.display, 'none');
    assert.strictEqual(tv.statusClass(), 'error');
    assert(/is-legacy-pin/.test(tv.docEl.className) && !/is-legacy-conn/.test(tv.docEl.className));
  });
  var lan = boot(paired());
  lan.xhrs[0].reply(200, { status: 'ready', lan_url: LAN, tv_token: 'new.tv.token' });
  assert.strictEqual(lan.el('legacy-screen').style.display, 'none');
  lan.xhrs[1].reply(0, null);
  assert.strictEqual(lan.el('legacy-screen').style.display, 'block');
  assert.strictEqual(lan.navigations.length, 0);
});

test('0.4.2 case B: Back / OK on the connecting screen return to MSX', function () {
  var tv = boot(Object.assign({ tvx: true }, paired()));
  assert.strictEqual(tv.key({ code: 27 }), true);
  assert(tv.navigations.indexOf('TVX:back') !== -1);
  var tv2 = boot(Object.assign({ tvx: true }, paired()));
  tv2.key({ code: 13 });
  assert(tv2.navigations.indexOf('TVX:back') !== -1);
  assert.strictEqual(tv2.xhrs.length, 1);
});

test('0.4.2 case C: old TV without a token sees only the PIN pad from the first frame, pad focus set at DOMContentLoaded', function () {
  var tv = boot();
  assert(/is-legacy-pin/.test(tv.firstPaintClass) && !/is-legacy-conn/.test(tv.firstPaintClass));
  assert.strictEqual(tv.el('main-page').style.display, 'none');
  assert.strictEqual(tv.el('legacy-screen').style.display, 'block');
  assert.strictEqual(tv.el('legacy-connecting').style.display, 'none');
  assert.strictEqual(tv.el('pad-0-1').className, 'pin-key focused', 'pad focus is rendered at start');
  assert.strictEqual(tv.requestsAfterDcl, 0);
  assert.strictEqual(tv.xhrs.length, 0);
});

test('0.4.2 a double OK on the main card opens the portal once', function () {
  var tv = boot({ ua: MODERN, tvx: true });
  tv.key({ code: 13 }); tv.key({ code: 13 });
  assert.strictEqual(tv.navigations.length, 1);
});

test('0.4.2 the launcher stays ES5-safe: no backdrop-filter, var(), clamp(), calc(), emoji', function () {
  var css = /<style>([\s\S]*?)<\/style>/.exec(html)[1];
  assert(!/backdrop-filter|var\(|clamp\(|calc\(/.test(css), 'unsafe CSS');
  assert(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html.replace(/[\u2190-\u2193\u2026]/g, '')), 'emoji in UI');
});

var failed = 0;
tests.forEach(function (t) {
  try { t[1](); console.log('ok   ' + t[0]); } catch (e) { failed++; console.log('FAIL ' + t[0] + '\n     ' + (e && e.message)); }
});
if (failed) { console.error(failed + ' PIN screen test(s) failed'); process.exit(1); }
console.log('ALL OK (' + tests.length + ' PIN screen tests)');
