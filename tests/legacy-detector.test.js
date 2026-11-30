'use strict';
// Run: node tests/legacy-detector.test.js
// Verifies the ES5 TV detector inside index.html (no dependencies, uses node:vm).
var fs = require('fs');
var path = require('path');
var vm = require('vm');
var assert = require('assert');

var root = path.join(__dirname, '..');
var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

var b = html.indexOf('KINOSOTA-TV-DETECTOR-BEGIN');
var e = html.indexOf('KINOSOTA-TV-DETECTOR-END');
assert(b > 0 && e > b, 'detector markers not found');
var code = html.slice(html.indexOf('\n', b), e);

// 1. Detector must be strict ES5 (parses as a plain function body).
new Function(code);

function detect(ua, opts) {
  opts = opts || {};
  var win = { navigator: { userAgent: ua, appVersion: opts.appVersion || '' } };
  if (opts.noProxy !== true) win.Proxy = function () {};
  if (opts.curWidget) win.curWidget = {};
  var doc = {
    createElement: function () { return opts.noModule ? {} : { noModule: false }; }
  };
  var ctx = vm.createContext({ window: win, document: doc, String: String, parseInt: parseInt });
  vm.runInContext(code + '\nthis.result = isUnsupportedLegacyTv();', ctx);
  return ctx.result;
}

var ORSAY = 'Mozilla/5.0 (SmartHub; SMART-TV; U; Linux/SmartTV; Maple2012) AppleWebKit/534.7 (KHTML, like Gecko) SmartTV Safari/534.7';
var NETCAST = 'Mozilla/5.0 (DirectFB; U; Linux armv7l; en) AppleWebKit/534.26+ (KHTML, like Gecko) Version/5.0 Safari/534.26+ LG Browser/5.00.00(+mouse+3D+SCREEN+TUNER; LGE; GLOBAL-PLAT4; 04.10.10; 0x00000001;); LG NetCast.TV-2012 0',
  TIZEN = function (chrome) { return 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 5.0) AppleWebKit/537.36 (KHTML, like Gecko) ' + chrome + ' TV Safari/537.36'; };

var cases = [
  ['Orsay Maple2012', detect(ORSAY), true],
  ['Orsay via curWidget', detect('Mozilla/5.0 (X11; Linux) AppleWebKit/537.36 Chrome/80 Safari/537.36', { curWidget: true }), true],
  ['LG NetCast', detect(NETCAST), true],
  ['No Proxy', detect(TIZEN('Chrome/76.0.3809.146'), { noProxy: true }), true],
  ['No noModule', detect(TIZEN('Chrome/76.0.3809.146'), { noModule: true }), true],
  ['Chrome 63', detect(TIZEN('Chrome/63.0.3239.0')), true],
  ['Tizen Chrome/69', detect(TIZEN('Chrome/69.0.3497.106')), false],
  ['Tizen UA without Chrome token (69.0.3497.106.1/5.0 TV)', detect('Mozilla/5.0 (SMART-TV; LINUX; Tizen 5.0) AppleWebKit/537.36 (KHTML, like Gecko) 69.0.3497.106.1/5.0 TV Safari/537.36'), false],
  ['Tizen Chrome/76', detect(TIZEN('Chrome/76.0.3809.146')), false],
  ['Tizen Chrome/85 (no CSS inset)', detect(TIZEN('Chrome/85.0.4183.93')), false],
  ['Tizen Chrome/64', detect(TIZEN('Chrome/64.0.3282.0')), false],
  ['webOS Chrome/79', detect('Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Safari/537.36 WebAppManager'), false],
  ['Android TV Chrome/100', detect('Mozilla/5.0 (Linux; Android 11; BRAVIA 4K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/100.0.4896.127 Safari/537.36'), false],
  ['Desktop Chrome', detect('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'), false]
];

var failed = 0;
cases.forEach(function (c) {
  var ok = c[1] === c[2];
  if (!ok) failed++;
  console.log((ok ? 'ok   ' : 'FAIL ') + c[0] + ' => ' + c[1]);
});

// 2. Page-level checks.
assert(html.indexOf('/tv/lite') === -1, 'index.html must not reference /tv/lite');
assert(html.indexOf('KINOSOTA_LITE_URL') === -1);
assert(html.indexOf('engine=legacy') === -1);
assert(html.indexOf('TV_MODE_KEY') === -1);
assert(html.indexOf('http://watch.scenrix.com/tv') !== -1, 'modern route must target /tv');
assert(html.indexOf('KINOSOTA Player') !== -1, 'legacy screen must mention KINOSOTA Player');
assert(html.indexOf('ТВ-мост') !== -1, 'legacy screen must mention the TV bridge');

// 3. The whole inline script is ES5-parseable.
var scripts = html.match(/<script>([\s\S]*?)<\/script>/g) || [];
scripts.forEach(function (s) { new Function(s.replace(/^<script>|<\/script>$/g, '')); });

// 4. No /tv/lite anywhere in the Launcher directory (JSON must also parse).
var bad = [];
function walk(d) {
  fs.readdirSync(d).forEach(function (n) {
    if (n === '.git' || n === 'tests' || n === 'node_modules') return;
    var p = path.join(d, n);
    var st = fs.statSync(p);
    if (st.isDirectory()) return walk(p);
    if (/\.(json|html|md|js)$/.test(n)) {
      var t = fs.readFileSync(p, 'utf8');
      if (/\.json$/.test(n)) JSON.parse(t);
      if (t.indexOf('tv/lite') !== -1) bad.push(p);
    }
  });
}
walk(root);
assert.deepStrictEqual(bad, [], 'tv/lite references: ' + bad.join(', '));

if (failed) { console.error(failed + ' detector case(s) failed'); process.exit(1); }
console.log('ALL OK (' + cases.length + ' detector cases)');
