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
  var store = opts.storage === false ? null : {};
  var navigations = [];
  var xhrs = [];
  var timers = [];

  function el(id) {
    if (!elements[id]) {
      elements[id] = {
        id: id, style: {}, innerText: '', className: '', _attrs: {},
        classList: { add: function () {}, remove: function () {} },
        setAttribute: function (k, v) { this._attrs[k] = v; }, getAttribute: function (k) { return this._attrs[k] || null; },
        querySelector: function () { return el(id + ':child'); }, focus: function () {}
      };
    }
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
    location: { search: '', assign: function (u) { navigations.push(u); }, href: '' },
    history: { length: 1, back: function () { navigations.push('BACK'); } },
    addEventListener: function (n, f) { listeners.window[n] = f; },
    TVXInteractionPlugin: opts.tvx ? { executeAction: function (a) { navigations.push('TVX:' + a); } } : undefined
  };
  Object.defineProperty(win.location, 'href', { get: function () { return ''; }, set: function (v) { navigations.push(v); } });
  if (store) win.localStorage = { getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; }, setItem: function (k, v) { store[k] = String(v); } };
  else win.localStorage = { getItem: function () { throw new Error('denied'); }, setItem: function () { throw new Error('denied'); } };
  win.Proxy = function () {};
  var doc = {
    getElementById: el, createElement: function () { return { noModule: false }; },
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
    ctx: ctx
  };
  return api;
}

var tests = [];
function test(name, fn) { tests.push([name, fn]); }

var GOOD = { ok: true, lan_url: 'http://192.168.0.143:18470/tv/KeyKeyKey123/lite/', tv_token: 'eyJ.tv.token', device: { id: 'x' } };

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

test('a good code posts JSON to the claim endpoint and opens the LAN url with the token in the fragment', function () {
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
  assert.deepStrictEqual(tv.navigations, ['http://192.168.0.143:18470/tv/KeyKeyKey123/lite/#tv_token=eyJ.tv.token']);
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
    tv.xhrs[0].reply(200, { ok: true, lan_url: url, tv_token: 't' });
    assert.deepStrictEqual(tv.navigations, [], url);
    assert.strictEqual(tv.statusClass(), 'error');
  });
  ['http://10.0.0.5:1024/tv/abcdef/lite/', 'http://172.16.0.1:18470/tv/KeyKeyKey123/lite/', 'http://169.254.1.2:18470/tv/KeyKeyKey123/lite/'].forEach(function (url) {
    var tv = boot();
    tv.type('482917');
    tv.ctx.legacyPadPress('ok');
    tv.xhrs[0].reply(200, { ok: true, lan_url: url, tv_token: 'a b' });
    assert.deepStrictEqual(tv.navigations, [url + '#tv_token=a%20b'], url);
  });
});

test('inside MSX the address is opened through the interaction plugin', function () {
  var tv = boot({ tvx: true });
  tv.type('482917');
  tv.ctx.legacyPadPress('ok');
  tv.xhrs[0].reply(200, GOOD);
  assert.deepStrictEqual(tv.navigations, ['TVX:link:http://192.168.0.143:18470/tv/KeyKeyKey123/lite/#tv_token=eyJ.tv.token']);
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

test('claim timeout fallback and unreachable LAN PC show firewall guidance instead of hanging', function () {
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

  var blocked = boot({ tvx: true });
  blocked.type('482917');
  blocked.ctx.legacyPadPress('ok');
  blocked.xhrs[0].reply(200, GOOD);
  assert.strictEqual(blocked.statusClass(), 'ok');
  blocked.flushTimers(8000);
  assert(blocked.status().indexOf('файрвол') !== -1 && blocked.statusClass() === 'error');
  assert.strictEqual(blocked.pin(), '');
});

var failed = 0;
tests.forEach(function (t) {
  try { t[1](); console.log('ok   ' + t[0]); } catch (e) { failed++; console.log('FAIL ' + t[0] + '\n     ' + (e && e.message)); }
});
if (failed) { console.error(failed + ' PIN screen test(s) failed'); process.exit(1); }
console.log('ALL OK (' + tests.length + ' PIN screen tests)');
