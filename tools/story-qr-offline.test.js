'use strict';

// Сторис-экспорт и QR: проверяем на управляемой заглушке Image, без браузера
// и без обращений к api.qrserver.com. Функции берём из самого content-creator.html,
// поэтому тест ловит расхождение, если кэш/повтор загрузки перепишут в HTML.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const filename = path.join(__dirname, '..', 'content-creator.html');
const html = fs.readFileSync(filename, 'utf8');

const scriptTag = /(<script(?=[\s/>])((?:[^'"<>]|"[^"]*"|'[^']*')*)>)([\s\S]*?)<\/script\s*>/gi;
const attribute = /([^\s=/'"<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

function compiledScripts() {
  const scripts = [];
  for (const match of html.matchAll(scriptTag)) {
    const [, openingTag, attributes, source] = match;
    const attrs = new Map();
    for (const [, name, doubleQuoted, singleQuoted, unquoted] of attributes.matchAll(attribute)) {
      attrs.set(name.toLowerCase(), doubleQuoted ?? singleQuoted ?? unquoted ?? '');
    }
    if (attrs.has('src')) continue;
    const type = attrs.get('type')?.trim().toLowerCase();
    if (type && !/^(?:module|(?:text|application)\/(?:java|ecma)script)$/.test(type)) continue;

    const sourceStart = match.index + openingTag.length;
    const lineOffset = html.slice(0, sourceStart).split('\n').length - 1;
    const options = { filename, lineOffset };
    scripts.push({ source, options, compiled: new vm.Script(source, options) });
  }

  // Как в pure-load.js: в исполняемой копии глушим только запуск интерфейса.
  const initMarker = /^\/\/ ── Init ─+[^\S\r\n]*\r?$/m;
  const initCalls = /^\r?\n(_brandRenderSel\(\);\r?\nloadSnapshot\(\);\r?\nloadTgTemplate\(\);)(?=\s*$)/;
  const initScripts = scripts.filter(({ source }) => initMarker.test(source));
  const [initScript] = initScripts;
  const marker = initScript?.source.match(initMarker);
  const initStart = marker && marker.index + marker[0].length;
  const startup = marker && initScript.source.slice(initStart).match(initCalls);
  if (initScripts.length !== 1 || !startup) {
    throw new Error(`${filename}: ожидается секция Init с финальными вызовами _brandRenderSel(), loadSnapshot() и loadTgTemplate()`);
  }
  const withoutStartup = initScript.source.slice(0, initStart)
    + startup[0].replace(/[^\r\n]/g, ' ')
    + initScript.source.slice(initStart + startup[0].length);
  initScript.compiled = new vm.Script(withoutStartup, initScript.options);

  return scripts;
}

// Один свежий контекст на сценарий: кэш QR (const _stQrCache) не протекает между тестами.
function loadStoryQr({ qrOn = true } = {}) {
  const images = [];
  const errors = [];

  class FakeImage {
    constructor() {
      this.onload = null;
      this.onerror = null;
      this.crossOrigin = '';
      this._src = '';
      images.push(this);
    }
    set src(value) { this._src = value; }
    get src() { return this._src; }
    succeed() { if (typeof this.onload === 'function') this.onload(); }
    fail() { if (typeof this.onerror === 'function') this.onerror(); }
  }

  const context = vm.createContext();
  vm.runInContext(`
    globalThis.window = globalThis;
    globalThis.addEventListener = () => {};
    globalThis.document = { addEventListener() {}, getElementById() { return null; } };
  `, context);

  // _stQrOn читается из localStorage в момент выполнения скрипта.
  context.localStorage = {
    getItem(key) { return key === 'cc_qr_on' && !qrOn ? '0' : null; },
    setItem() {},
  };
  context.Image = FakeImage;

  for (const { compiled } of compiledScripts()) compiled.runInContext(context);

  // Сбой кода в журнал уходит через jError; здесь только фиксируем аргументы.
  context.jError = (stage, message, extra) => { errors.push({ stage, message, extra }); };

  const api = vm.runInContext(`({
    _stQrLoad, _stQrImg, _stQrEnsure, _stQrMissing, _stQrSrc, _stGameUrl
  })`, context);

  return { ...api, images, errors };
}

const gameWithLink = { id: 42, title: 'Game X', _platform: 'PS5' };
const gameWithoutLink = { title: 'Игра без id' };

test('параллельные превью и экспорт делят одну загрузку QR', async () => {
  const qr = loadStoryQr();

  // Превью начинает загрузку и пока не отдаёт картинку.
  assert.equal(qr._stQrImg(gameWithLink), null);
  assert.equal(qr.images.length, 1);
  const url = qr._stQrSrc(qr._stGameUrl(gameWithLink));
  assert.equal(qr.images[0].src, url);
  assert.match(qr.images[0].src, /qrserver\.com/);

  // Экспорт перед выгрузкой PNG ждёт те же коды: второго запроса быть не должно.
  const ready = qr._stQrEnsure([gameWithLink]);
  assert.equal(qr.images.length, 1);

  // Пока картинка не пришла, обе стороны видят пустой QR.
  assert.equal(qr._stQrImg(gameWithLink), null);

  qr.images[0].succeed();
  await ready;

  assert.equal(qr._stQrImg(gameWithLink), qr.images[0]);
  assert.equal(qr._stQrMissing([gameWithLink]), 0);
  assert.equal(qr.images.length, 1);
});

test('сбой загрузки фиксируется в журнале и считается в предупреждении', () => {
  const qr = loadStoryQr();

  assert.equal(qr._stQrImg(gameWithLink), null);
  assert.equal(qr.images.length, 1);
  qr.images[0].fail();

  assert.deepEqual(qr.errors.map(({ stage, message }) => ({ stage, message })), [
    { stage: 'story_qr', message: 'load_failed' },
  ]);

  // Ошибка закэширована: превью не начинает второй запрос на каждой перерисовке.
  assert.equal(qr._stQrImg(gameWithLink), null);
  assert.equal(qr.images.length, 1);

  // «Сколько кодов не доехало» — из этого числа экспорт собирает предупреждение.
  assert.equal(qr._stQrMissing([gameWithLink]), 1);
});

test('ручной экспорт после сбоя повторяет загрузку QR', async () => {
  const qr = loadStoryQr();

  qr._stQrImg(gameWithLink);
  qr.images[0].fail();
  assert.equal(qr._stQrMissing([gameWithLink]), 1);

  // «Экспорт» человек запускает руками — это повод попробовать снова.
  const retry = qr._stQrEnsure([gameWithLink]);
  assert.equal(qr.images.length, 2);
  assert.equal(qr.images[1].src, qr._stQrSrc(qr._stGameUrl(gameWithLink)));

  qr.images[1].succeed();
  await retry;

  assert.equal(qr._stQrImg(gameWithLink), qr.images[1]);
  assert.equal(qr._stQrMissing([gameWithLink]), 0);
});

test('выключенный QR не грузится и не считается пропавшим', async () => {
  const qr = loadStoryQr({ qrOn: false });

  assert.equal(qr._stQrImg(gameWithLink), null);
  assert.equal(qr.images.length, 0);

  await qr._stQrEnsure([gameWithLink]);
  assert.equal(qr.images.length, 0);

  assert.equal(qr._stQrMissing([gameWithLink]), 0);
});

test('игра без ссылки не грузится и не считается пропавшей', async () => {
  const qr = loadStoryQr();

  assert.equal(qr._stGameUrl(gameWithoutLink), '');
  assert.equal(qr._stQrImg(gameWithoutLink), null);
  assert.equal(qr.images.length, 0);

  await qr._stQrEnsure([gameWithoutLink]);
  assert.equal(qr.images.length, 0);

  assert.equal(qr._stQrMissing([gameWithoutLink]), 0);
});

test('в предупреждение попадают только реально не загрузившиеся коды', async () => {
  const qr = loadStoryQr();
  const okGame = { id: 7, title: 'Ok Game', _platform: 'PS4' };
  const badGame = { id: 8, title: 'Bad Game', _platform: 'PS4' };
  const noLink = { title: 'No Id' };

  const ready = qr._stQrEnsure([okGame, badGame, noLink]);
  assert.equal(qr.images.length, 2); // noLink без id — запроса нет

  qr.images[0].succeed();
  qr.images[1].fail();
  await ready;

  assert.equal(qr._stQrMissing([okGame, badGame, noLink]), 1);
});
