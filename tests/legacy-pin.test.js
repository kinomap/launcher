'use strict';
// Run: node tests/legacy-pin.test.js
// The 6-digit PC-bridge code screen, silent reconnect splash, error modal, and modern TV start screen,
// run in a fake old-TV runtime (node:vm, no dependencies).
var fs = require('fs');
var path = require('path');
var vm = require('vm');
var assert = require('assert');

var html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
var src = /<script>([\s\S]*)<\/script>/.exec(html)[1];

// 1. The entire script is strict ES5 (no arrows, let/const, template strings, fetch, Promise, async, ES6 helpers).
var a = src.indexOf('Legacy TV: 6-digit code');
var b = src.indexOf('function renderTvRoute()');
assert(a > 0 && b > a, 'pin code region not found');
var region = src.slice(a, b);
[/=>/, /\blet\s+[A-Za-z_$]/, /\bconst\s+[A-Za-z_$]/, /`/, /\bfetch\s*\(/, /\bPromise\b/, /\basync\b/, /\bawait\b/, /\.includes\(/, /\.startsWith\(/, /\.endsWith\(/, /\.padStart\(/, /Object\.assign/, /\bclass\s+\w+/, /\.\.\.[A-Za-z_$]/].forEach(function (re) {
  assert(!re.test(region), 'ES6 construct in the PIN screen: ' + re);
});
new Function(src);

var ORSAY = 'Mozilla/5.0 (SmartHub; SMART-TV; U; Linux/SmartTV; Maple2012) AppleWebKit/534.7 (KHTML, like Gecko) SmartTV Safari/534.7';
var MODERN = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/69.0.3497.106 TV Safari/537.36';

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
  var requestsBeforeDcl = xhrs.length;
  if (listeners.document.DOMContentLoaded) listeners.document.DOMContentLoaded();
  var classAfterDcl = docEl.className;
  var focusAfterDcl = el('card-app').className;
  var requestsAfterDcl = xhrs.length;
  if (listeners.window.load) listeners.window.load();
  if (listeners.window.pageshow) listeners.window.pageshow();

  var api = {
    el: el, navigations: navigations, xhrs: xhrs, store: store, win: win, timers: timers,
    flushTimers: function (minMs, maxMs) {
      timers.slice().forEach(function (t) {
        if (!t.cleared && t.ms >= (minMs || 0) && (!maxMs || t.ms <= maxMs)) {
          t.cleared = true; t.fn();
        }
      });
    },
    key: function (props) { var prevented = false; listeners.document.keydown({ keyCode: props.code || 0, which: props.code || 0, key: props.key, preventDefault: function () { prevented = true; } }); return prevented; },
    type: function (digits) { for (var i = 0; i < digits.length; i++) api.key({ key: digits.charAt(i), code: 48 + Number(digits.charAt(i)) }); },
    pin: function () { var s = ''; for (var i = 0; i < 6; i++) s += el('pin-cell-' + i).innerText; return s; },
    status: function () { return el('pin-status').innerText; },
    statusClass: function () { return el('pin-status').className; },
    modalVisible: function () { return el('legacy-modal').style.display === 'block'; },
    modalTitle: function () { return el('modal-title').innerText; },
    modalBody: function () { return el('modal-body').innerText; },
    modalTip: function () { return el('modal-tip').innerText; },
    modalAll: function () { return (el('modal-title').innerText + ' ' + el('modal-body').innerText + ' ' + el('modal-tip').innerText); },
    ctx: ctx, docEl: docEl, firstPaintClass: firstPaintClass, classAfterDcl: classAfterDcl, focusAfterDcl: focusAfterDcl,
    requestsBeforeDcl: requestsBeforeDcl, requestsAfterDcl: requestsAfterDcl
  };
  return api;
}

var tests = [];
function test(name, fn) { tests.push([name, fn]); }

var LAN = 'http://192.168.0.143:18470/tv/KeyKeyKey123/lite/';
var GOOD = { ok: true, lan_url: LAN, pair_ticket: 'T'.repeat(32), expires_in: 120 };
var CONFIRMED = { ok: true, tv_token: 'eyJ.tv.token', device: { id: 'x' } };
function finishPairing(tv, claimBody, tokenOut) {
  tv.xhrs[0].reply(200, claimBody || GOOD);
  var lan = (claimBody && claimBody.lan_url) || LAN;
  tv.xhrs[1].reply(200, { ok: true });
  tv.xhrs[2].reply(200, { ok: true, tv_token: tokenOut || 'eyJ.tv.token' });
  return lan;
}

test('an old TV gets the code screen, a modern one gets the clean portal entry without Android TV', function () {
  var tv = boot();
  assert.strictEqual(tv.el('legacy-screen').style.display, 'block');
  assert.strictEqual(tv.el('main-page').style.display, 'none');
  var modern = boot({ ua: MODERN });
  assert.notStrictEqual(modern.el('legacy-screen').style.display, 'block');
  assert.strictEqual(modern.el('main-page').style.display, 'table');
  assert.strictEqual(html.indexOf('card-android'), -1, 'Android TV card must be completely removed');
  assert.strictEqual(html.indexOf('ANDROID TV'), -1, 'Android TV copy must be completely removed');
  assert.strictEqual(html.indexOf('installAndroidTV'), -1);
});

test('screen markup: brand mascot, 6 PIN cells, keypad, dedicated Connect CTA, Back button, and error modal', function () {
  assert(html.indexOf('Включите «ТВ-мост» в KINOSOTA Player на компьютере и введите 6-значный код') !== -1);
  assert(html.indexOf('← Назад в MSX') !== -1 && html.indexOf('Стереть') !== -1 && html.indexOf('Подключить') !== -1);
  assert(html.indexOf('id="legacy-connect"') !== -1 && html.indexOf('id="legacy-modal"') !== -1);
  assert(html.indexOf('img/mascot.png') !== -1 && html.indexOf('img/bg_soti.jpg') !== -1);
  assert.strictEqual((html.match(/id="pin-cell-\d"/g) || []).length, 6);
});

test('remote digit keys 0-9 (main row, numpad, key names, Orsay codes) fill six cells, stop at six, and focus Connect', function () {
  var tv = boot();
  tv.type('123456');
  assert.strictEqual(tv.pin(), '123456');
  assert(tv.el('legacy-connect').className.indexOf('focused') !== -1, '6th digit moves focus to Connect CTA');
  tv.type('9');
  assert.strictEqual(tv.pin(), '123456');
  var other = boot();
  other.key({ code: 96 }); other.key({ code: 105 }); other.key({ code: 101 }); other.key({ code: 17 }); other.key({ key: '7', code: 0 }); other.key({ code: 12 });
  assert.strictEqual(other.pin(), '091077');
  var modern = boot({ ua: 'Mozilla/5.0 (Linux; NetCast) AppleWebKit/534.26 Safari/534.26' });
  modern.key({ code: 101 }); modern.key({ code: 98 });
  assert.strictEqual(modern.pin(), '52');
});

test('delete removes one digit, Clear (Стереть) clears the full PIN', function () {
  var tv = boot();
  tv.type('1234');
  assert.strictEqual(tv.key({ code: 8 }), true);
  assert.strictEqual(tv.pin(), '123');
  tv.key({ key: 'Backspace', code: 0 });
  assert.strictEqual(tv.pin(), '12');
  tv.ctx.legacyPadPress('del');
  assert.strictEqual(tv.pin(), '1');
  tv.type('987');
  assert.strictEqual(tv.pin(), '1987');
  tv.ctx.legacyPadPress('clear');
  assert.strictEqual(tv.pin(), '');
});

test('the on-screen keypad works with arrows and OK: starts on 5, navigates to Connect CTA and Back to MSX', function () {
  var tv = boot();
  // starts on 5 (pad-1-1): OK -> 5, Right -> 6, Down -> 9, Down -> Clear, Left -> 0, Left -> Del
  assert.strictEqual(tv.el('pad-1-1').className, 'pin-key focused');
  tv.key({ code: 13 }); // 5
  tv.key({ code: 39 }); tv.key({ code: 13 }); // 6
  tv.key({ code: 40 }); tv.key({ code: 13 }); // 9
  assert.strictEqual(tv.pin(), '569');
  tv.key({ code: 40 }); // row 3, col 2 = Стереть
  assert.strictEqual(tv.el('pad-3-2').className, 'pin-key key-sm focused');
  tv.key({ code: 37 }); tv.key({ code: 13 }); // 0
  assert.strictEqual(tv.pin(), '5690');
  tv.key({ code: 37 }); tv.key({ code: 13 }); // del
  assert.strictEqual(tv.pin(), '569');
  tv.key({ code: 40 }); // row 4: Connect CTA
  assert.strictEqual(tv.el('legacy-connect').className, 'cta-btn focused');
  assert.strictEqual(tv.xhrs.length, 0);
  tv.key({ code: 40 }); // row 5: Back to MSX
  assert.strictEqual(tv.el('legacy-back').className, 'back-btn focused');
  tv.key({ code: 13 });
  assert.deepStrictEqual(tv.navigations, ['https://msx.benzac.de/']);
});

test('Return / Exit / Back keys go back to MSX from PIN screen', function () {
  [10009, 461, 88, 45, 27].forEach(function (code) {
    var tv = boot({ tvx: true });
    tv.key({ code: code });
    assert.deepStrictEqual(tv.navigations, ['TVX:back'], 'code ' + code);
  });
});

test('Connect with fewer than 6 digits shows compact inline prompt and sends nothing', function () {
  var tv = boot();
  tv.type('123');
  tv.ctx.legacyPadPress('ok');
  assert.strictEqual(tv.xhrs.length, 0);
  assert(/6/.test(tv.status()) && tv.statusClass() === 'error');
  assert.strictEqual(tv.modalVisible(), false);
});

test('a good code: claim, LAN probe, confirm over the LAN, then the bridge opens with the token in the fragment', function () {
  var tv = boot();
  tv.type('482917');
  tv.key({ code: 13 }); // focus moved to Connect CTA automatically on 6th digit!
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
  assert.deepStrictEqual(tv.navigations, []);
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
  assert.strictEqual(tv.store.kinosota_tv_bridge_token, 'eyJ.tv.token');
  assert.strictEqual(tv.statusClass(), 'ok');
  assert.strictEqual(tv.modalVisible(), false);
});

test('the device id survives a reload and is reused for every claim', function () {
  var first = boot();
  first.type('111111');
  first.ctx.legacyPadPress('ok');
  var id = JSON.parse(first.xhrs[0].body).device_id;
  first.xhrs[0].reply(404, { detail: { code: 'PIN_INVALID_OR_EXPIRED' } });
  assert.strictEqual(first.modalVisible(), true);
  // Typing a new digit dismisses the error modal cleanly and inputs the digit
  first.type('222222');
  assert.strictEqual(first.modalVisible(), false);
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

test('the TV limit opens a clean Russian error modal and clears the code', function () {
  var tv = boot();
  tv.type('482917');
  tv.ctx.legacyPadPress('ok');
  tv.xhrs[0].reply(409, { detail: { code: 'TV_DEVICE_LIMIT_REACHED', limit: 2, active_count: 2 } });
  assert.strictEqual(tv.modalVisible(), true);
  assert(tv.modalAll().indexOf('2 телевизора') !== -1);
  assert.strictEqual(tv.el('modal-btn-secondary').style.display, 'none');
  assert.strictEqual(tv.pin(), '');
  assert.deepStrictEqual(tv.navigations, []);
  tv.key({ code: 13 }); // OK closes modal
  assert.strictEqual(tv.modalVisible(), false);
});

test('wrong code, rate limit and network failure open styled error modals', function () {
  var cases = [
    [404, { detail: { code: 'PIN_INVALID_OR_EXPIRED' } }, 'Код не подходит'],
    [429, { detail: { code: 'TV_CLAIM_RATE_LIMITED' } }, 'Слишком много'],
    [0, null, 'Нет связи'],
    [500, 'oops', 'Не удалось']
  ];
  cases.forEach(function (c) {
    var tv = boot();
    tv.type('482917');
    tv.ctx.legacyPadPress('ok');
    tv.xhrs[0].reply(c[0], c[1] === null ? '' : c[1]);
    assert.strictEqual(tv.modalVisible(), true, 'modal should open for ' + c[0]);
    assert(tv.modalAll().indexOf(c[2]) !== -1, c[0] + ': ' + tv.modalAll());
    assert.strictEqual(tv.pin(), '');
  });
  var t = boot();
  t.type('482917');
  t.ctx.legacyPadPress('ok');
  t.xhrs[0].ontimeout();
  assert(t.modalVisible() && t.modalAll().indexOf('Нет связи') !== -1);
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
    assert.strictEqual(tv.modalVisible(), true);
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

test('claim timeout fallback and an unreachable LAN PC show modal with firewall guidance, IP:port tip, and Retry button', function () {
  var stuck = boot();
  stuck.type('482917');
  stuck.ctx.legacyPadPress('ok');
  stuck.flushTimers(16000);
  assert.strictEqual(stuck.xhrs[0].aborted, true);
  assert(stuck.modalVisible() && stuck.modalAll().indexOf('Нет связи') !== -1);
  assert.strictEqual(stuck.pin(), '');

  var thrown = boot({ xhrThrow: true });
  thrown.type('482917');
  thrown.ctx.legacyPadPress('ok');
  assert(thrown.modalVisible() && thrown.modalAll().indexOf('Нет связи') !== -1);

  [0, 404].forEach(function (healthStatus) {
    var blocked = boot({ tvx: true });
    blocked.type('482917');
    blocked.ctx.legacyPadPress('ok');
    blocked.xhrs[0].reply(200, GOOD);
    blocked.xhrs[1].reply(healthStatus, healthStatus ? '' : null);
    assert.strictEqual(blocked.modalVisible(), true, 'modal open on health ' + healthStatus);
    assert(blocked.modalBody().indexOf('файрвол') !== -1, 'firewall hint in modal body');
    assert(blocked.modalTip().indexOf('Start Parameter MSX') !== -1, 'IP:port fallback tip shown in modal');
    assert.strictEqual(blocked.el('modal-btn-primary').innerText, 'Повторить');
    assert.strictEqual(blocked.el('modal-btn-secondary').style.display, 'inline-block');
    assert.strictEqual(blocked.xhrs.length, 2, 'no confirm-claim, so no slot is taken');
    assert.deepStrictEqual(blocked.navigations, []);
    assert.strictEqual(blocked.pin(), '482917');
    assert.strictEqual(blocked.store.kinosota_tv_bridge_token, undefined);
    // Back inside modal closes modal without exiting MSX
    blocked.key({ code: 27 });
    assert.strictEqual(blocked.modalVisible(), false);
    assert.deepStrictEqual(blocked.navigations, []);
  });

  // Pressing OK on Retry button inside modal immediately retries
  var retryTv = boot();
  retryTv.type('482917');
  retryTv.ctx.legacyPadPress('ok');
  retryTv.xhrs[0].reply(200, GOOD);
  retryTv.flushTimers(5000);
  assert(retryTv.modalVisible() && retryTv.modalBody().indexOf('файрвол') !== -1);
  retryTv.key({ code: 13 }); // OK -> Retry
  assert.strictEqual(retryTv.modalVisible(), false);
  assert.strictEqual(retryTv.xhrs.length, 3);
  assert.strictEqual(retryTv.xhrs[2].url, 'http://watch.scenrix.com/api/v1/tv/bridge/claim');
});

test('a failed confirmation (limit / expired ticket) opens modal and nothing opens', function () {
  var tv = boot();
  tv.type('482917');
  tv.ctx.legacyPadPress('ok');
  tv.xhrs[0].reply(200, GOOD);
  tv.xhrs[1].reply(200, { ok: true });
  tv.xhrs[2].reply(409, { detail: { code: 'TV_DEVICE_LIMIT_REACHED' } });
  assert(tv.modalVisible() && tv.modalAll().indexOf('2 телевизора') !== -1);
  assert.deepStrictEqual(tv.navigations, []);
  var late = boot();
  late.type('482917');
  late.ctx.legacyPadPress('ok');
  late.xhrs[0].reply(200, GOOD);
  late.xhrs[1].reply(200, { ok: true });
  late.xhrs[2].reply(404, { detail: { code: 'PAIR_TICKET_INVALID' } });
  assert(late.modalVisible() && late.modalAll().indexOf('Код не подходит') !== -1);
});

test('a bridge page that does not open shows retryable modal and keeps PIN', function () {
  var tv = boot();
  tv.type('482917');
  tv.ctx.legacyPadPress('ok');
  finishPairing(tv);
  tv.flushTimers(12000);
  assert(tv.modalVisible() && tv.modalAll().indexOf('Повторить') !== -1);
});

var RECONNECT_URL = 'http://watch.scenrix.com/api/v1/tv/bridge/reconnect';
function paired() { return { store: { kinosota_tv_device_id: 'tv-0123456789abcdef', kinosota_tv_bridge_token: 'old.tv.token' } }; }

test('paired old TV: reconnect starts IMMEDIATELY before DOMContentLoaded with silent brand splash (no Back button flash)', function () {
  var tv = boot(paired());
  assert.strictEqual(tv.requestsBeforeDcl, 1, 'reconnect starts immediately in <head>');
  assert.strictEqual(tv.requestsAfterDcl, 1, 'no duplicate reconnect at DOMContentLoaded');
  assert(/is-legacy-conn/.test(tv.firstPaintClass) && !/is-legacy-pin/.test(tv.firstPaintClass));
  assert.strictEqual(tv.el('main-page').style.display, 'none');
  assert.strictEqual(tv.el('legacy-screen').style.display, 'none');
  assert.strictEqual(tv.el('legacy-connecting').style.display, 'table');
  // Critical UX invariant: status text and Back button are HIDDEN during initial fast reconnect!
  assert.strictEqual(tv.el('legacy-connecting-slow').style.display, 'none');
  var x = tv.xhrs[0];
  assert.strictEqual(x.url, RECONNECT_URL);
  assert.deepStrictEqual(JSON.parse(x.body), { tv_token: 'old.tv.token', device_id: 'tv-0123456789abcdef' });
  x.reply(200, { status: 'ready', lan_url: LAN, tv_token: 'new.tv.token' });
  assert.strictEqual(tv.xhrs[1].url, 'http://192.168.0.143:18470/tv/KeyKeyKey123/health');
  assert.deepStrictEqual(tv.navigations, []);
  tv.xhrs[1].reply(200, { ok: true });
  assert.deepStrictEqual(tv.navigations, [LAN + '?d=tv-0123456789abcdef#tv_token=new.tv.token']);
  assert.strictEqual(tv.store.kinosota_tv_bridge_token, 'new.tv.token');
  assert.strictEqual(tv.el('legacy-connecting-slow').style.display, 'none');
  assert.strictEqual(tv.el('legacy-screen').style.display, 'none');
});

test('paired old TV: slow reconnect (>2.2s) reveals status & Back button; Back works always, OK works only after reveal', function () {
  var tv = boot(Object.assign({ tvx: true }, paired()));
  assert.strictEqual(tv.el('legacy-connecting-slow').style.display, 'none');
  // Accidental double-OK during silent splash must NOT kick user back to MSX
  tv.key({ code: 13 });
  assert.deepStrictEqual(tv.navigations, []);
  // Back/Return STILL exits to MSX immediately even during silent splash
  assert.strictEqual(tv.key({ code: 27 }), true);
  assert.deepStrictEqual(tv.navigations, ['TVX:back']);

  // After 2.2s, slow status + Back button become visible and OK works on the button
  var slow = boot(Object.assign({ tvx: true }, paired()));
  slow.flushTimers(2000, 3000);
  assert.strictEqual(slow.el('legacy-connecting-slow').style.display, 'block');
  slow.key({ code: 13 });
  assert(slow.navigations.indexOf('TVX:back') !== -1);
});

test('reconnect errors reveal PIN screen + styled error modal (409, 401, 0, LAN unreachable); Retry and new code both work', function () {
  [[409, { detail: { code: 'BRIDGE_OFFLINE' } }, 'ПК-мост не запущен'],
   [401, { detail: { code: 'TV_DEVICE_REVOKED' } }, 'отвязан'],
   [0, null, 'Нет связи']].forEach(function (c) {
    var tv = boot(paired());
    assert.strictEqual(tv.el('legacy-screen').style.display, 'none');
    tv.xhrs[0].reply(c[0], c[1]);
    assert.strictEqual(tv.el('legacy-screen').style.display, 'block');
    assert.strictEqual(tv.el('legacy-connecting').style.display, 'none');
    assert.strictEqual(tv.modalVisible(), true);
    assert(tv.modalAll().indexOf(c[2]) !== -1, c[0] + ': ' + tv.modalAll());
    assert(/is-legacy-pin/.test(tv.docEl.className) && !/is-legacy-conn/.test(tv.docEl.className));
  });

  // 409 BRIDGE_OFFLINE keeps token: OK on Retry retries reconnect; closing modal + entering new code claims
  var off = boot(paired());
  off.xhrs[0].reply(409, { detail: { code: 'BRIDGE_OFFLINE' } });
  assert.strictEqual(off.store.kinosota_tv_bridge_token, 'old.tv.token');
  off.key({ code: 13 }); // OK -> Повторить
  assert.strictEqual(off.xhrs.length, 2);
  assert.strictEqual(off.xhrs[1].url, RECONNECT_URL);
  off.xhrs[1].reply(409, { detail: { code: 'BRIDGE_OFFLINE' } });
  // Switch modal focus Right -> Закрыть -> OK, then type a new 6-digit code
  off.key({ code: 39 });
  assert(off.el('modal-btn-secondary').className.indexOf('focused') !== -1);
  off.key({ code: 13 });
  assert.strictEqual(off.modalVisible(), false);
  off.type('482917');
  off.key({ code: 13 }); // Connect CTA
  assert.strictEqual(off.xhrs[2].url, 'http://watch.scenrix.com/api/v1/tv/bridge/claim');

  // 401 drops token
  var rev = boot(paired());
  rev.xhrs[0].reply(401, { detail: { code: 'TV_DEVICE_REVOKED' } });
  assert.strictEqual(rev.store.kinosota_tv_bridge_token, '');
  rev.key({ code: 13 }); // OK closes modal
  rev.ctx.legacyPadPress('ok');
  assert.strictEqual(rev.xhrs.length, 1);

  // LAN unreachable keeps token and opens modal with firewall guidance
  var lan = boot(paired());
  lan.xhrs[0].reply(200, { status: 'ready', lan_url: LAN, tv_token: 'new.tv.token' });
  lan.xhrs[1].reply(0, null);
  assert.strictEqual(lan.el('legacy-screen').style.display, 'block');
  assert(lan.modalVisible() && lan.modalBody().indexOf('файрвол') !== -1);
  assert.strictEqual(lan.navigations.length, 0);
  assert.strictEqual(lan.store.kinosota_tv_bridge_token, 'old.tv.token');
});

test('debug=1 prints pairing steps without codes or tokens', function () {
  var tv = boot({ search: '?debug=1' });
  tv.type('482917');
  tv.ctx.legacyPadPress('ok');
  tv.xhrs[0].reply(200, GOOD);
  var text = tv.el('legacy-debug').innerText;
  assert(text.indexOf('/api/v1/tv/bridge/claim -> 200') !== -1 && text.indexOf('482917') === -1);
});

test('pre-paint single <script> in <head> and modern TV navigation (only Enter Portal + Back to MSX)', function () {
  var headEnd = html.indexOf('</head>');
  assert(html.indexOf('<script>') > 0 && html.indexOf('<script>') < headEnd, 'script must be in <head>');
  assert.strictEqual((html.match(/<script>/g) || []).length, 1);
  assert(html.indexOf('html.is-legacy #main-page { display: none; }') !== -1);

  var tv = boot({ ua: MODERN, tvx: true });
  assert.strictEqual(tv.firstPaintClass, '');
  assert.strictEqual(tv.docEl.className, '');
  assert.strictEqual(tv.el('legacy-screen').style.display, 'none');
  assert.strictEqual(tv.el('legacy-connecting').style.display, 'none');
  assert.strictEqual(tv.el('main-page').style.display, 'table');
  assert(tv.focusAfterDcl.indexOf('focused') !== -1, 'focus set on #card-app at DOMContentLoaded');
  assert.strictEqual(tv.xhrs.length, 0);

  // Down moves focus to Back to MSX, Up returns to Enter Portal
  tv.key({ code: 40 });
  assert(tv.el('btn-back').className.indexOf('focused') !== -1);
  assert(tv.el('card-app').className.indexOf('focused') === -1);
  tv.key({ code: 38 });
  assert(tv.el('card-app').className.indexOf('focused') !== -1);

  // Double OK on Enter Portal navigates once
  tv.key({ code: 13 }); tv.key({ code: 13 });
  assert.strictEqual(tv.navigations.length, 1);
  assert.strictEqual(tv.navigations[0], 'TVX:link:http://watch.scenrix.com/tv');
});

test('launcher stays Orsay-safe: no backdrop-filter, var(), clamp(), calc(), clip-path, webp, or emoji', function () {
  var css = /<style>([\s\S]*?)<\/style>/.exec(html)[1];
  assert(!/backdrop-filter|var\(|clamp\(|calc\(|clip-path/.test(css), 'unsafe CSS for Orsay WebKit 534.7');
  assert(!/\.webp\b/i.test(html), 'WebP images are unsupported on Orsay Maple 2012');
  assert(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html.replace(/[\u2190-\u2193\u2026]/g, '')), 'emoji in UI');
});

var failed = 0;
tests.forEach(function (t) {
  try { t[1](); console.log('ok   ' + t[0]); } catch (e) { failed++; console.log('FAIL ' + t[0] + '\n     ' + (e && e.message)); }
});
if (failed) { console.error(failed + ' PIN screen test(s) failed'); process.exit(1); }
console.log('ALL OK (' + tests.length + ' PIN screen tests)');
