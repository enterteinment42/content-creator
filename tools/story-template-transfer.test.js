'use strict';

// N-202: перенос собранной сторис в редактор (_stTemplateToEditor).
// Проверяем на вымышленных играх, без браузера и без сети: скрипты берём из самого
// content-creator.html, загрузку картинок, журнал (jEvent/jError) и confirm подменяем.
// Поэтому тест ловит расхождение, если перенос перепишут в боевом HTML.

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

// DOM-заглушка: любой id отдаёт живой объект. Этого достаточно машинному коду сторис
// (style/classList/innerHTML/value), а canvas не трогаем — рендер в тесте глушится ниже.
function fakeDocument() {
  const elements = new Map();
  const elementFor = (id) => {
    let el = elements.get(id);
    if (el) return el;
    const classes = new Set();
    el = {
      id,
      style: {},
      classList: {
        add: (...names) => names.forEach((name) => classes.add(name)),
        remove: (...names) => names.forEach((name) => classes.delete(name)),
        contains: (name) => classes.has(name),
        toggle: (name, on) => {
          const next = on === undefined ? !classes.has(name) : !!on;
          if (next) classes.add(name); else classes.delete(name);
          return next;
        },
      },
      innerHTML: '',
      textContent: '',
      value: '',
      checked: false,
      disabled: false,
      focus() {},
      remove() {},
      setAttribute() {},
      getAttribute() { return null; },
    };
    elements.set(id, el);
    return el;
  };
  return {
    elements,
    elementFor,
    document: {
      addEventListener() {},
      getElementById: (id) => elementFor(id),
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => elementFor('__created__'),
      visibilityState: 'visible',
      body: elementFor('body'),
    },
  };
}

// Один свежий контекст на сценарий: кэш QR и лексические let-переменные не протекают между тестами.
function loadStory({ confirmResult = true } = {}) {
  const images = [];
  const events = [];
  const errors = [];
  const toasts = [];
  const confirms = [];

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

  const { document } = fakeDocument();
  const storage = new Map();
  const context = vm.createContext();
  vm.runInContext(`
    globalThis.window = globalThis;
    globalThis.addEventListener = () => {};
  `, context);
  context.document = document;
  context.localStorage = {
    getItem(key) { return storage.has(key) ? storage.get(key) : null; },
    setItem(key, value) { storage.set(key, String(value)); },
    removeItem(key) { storage.delete(key); },
  };
  context.Image = FakeImage;
  context.fetch = () => Promise.reject(new Error('сеть в тесте запрещена'));
  // Журнал и тосты ставят таймеры; в тесте они не должны тикать и продлевать процесс.
  context.setTimeout = () => 0;
  context.clearTimeout = () => {};

  for (const { compiled } of compiledScripts()) compiled.runInContext(context);

  // Пишем в массивы-шпионы: ни журнал, ни сеть не должны зависеть от сценария.
  context.jEvent = (...args) => { events.push(args); };
  context.jError = (...args) => { errors.push(args); };
  context.showToast = (...args) => { toasts.push(args); };
  context.confirm = (message) => { confirms.push(message); return confirmResult; };

  // Канвас/сайдбар в заглушке не нарисовать — сам перенос и смену режима это не затрагивает.
  context._stRender = () => {};
  context._stRenderSidebar = () => {};
  context._stRenderTemplate = () => {};

  const api = vm.runInContext(`({
    _stTemplateToEditor,
    _stSetMode,
    _stDK,
    _stQrSrc,
    _stPriceTxt,
    _stDiscTxt,
    _stGameUrl,
    _stLogoSize,
    _stLogoPad,
    _stImgTitleTag,
    _stPub,
    STORY_W,
    STORY_H,
    ST_QR_MIN,
    get _stG(){return _stG}, set _stG(v){_stG=v},
    get _stEls(){return _stEls}, set _stEls(v){_stEls=v},
    get _stSel(){return _stSel}, set _stSel(v){_stSel=v},
    get _stMode(){return _stMode}, set _stMode(v){_stMode=v},
    get _stGameCount(){return _stGameCount}, set _stGameCount(v){_stGameCount=v},
    get _stTplId(){return _stTplId}, set _stTplId(v){_stTplId=v},
    get _stBgStyle(){return _stBgStyle}, set _stBgStyle(v){_stBgStyle=v},
    get _stShortDescs(){return _stShortDescs}, set _stShortDescs(v){_stShortDescs=v},
    get _stDescGame(){return _stDescGame}, set _stDescGame(v){_stDescGame=v},
    get _stDescOn(){return _stDescOn}, set _stDescOn(v){_stDescOn=v},
    get _stQrOn(){return _stQrOn}, set _stQrOn(v){_stQrOn=v},
    get _stLogoImg(){return _stLogoImg}, set _stLogoImg(v){_stLogoImg=v},
    get _stLogoUrl(){return _stLogoUrl}, set _stLogoUrl(v){_stLogoUrl=v},
    get _stLogoPos(){return _stLogoPos}, set _stLogoPos(v){_stLogoPos=v}
  })`, context);

  return { api, context, images, events, errors, toasts, confirms };
}

// Подстановка вымышленного состояния сторис перед вызовом переноса.
function setStoryState(story, state = {}) {
  const map = {
    games: '_stG',
    els: '_stEls',
    sel: '_stSel',
    mode: '_stMode',
    gameCount: '_stGameCount',
    tplId: '_stTplId',
    bgStyle: '_stBgStyle',
    shortDescs: '_stShortDescs',
    descGame: '_stDescGame',
    descOn: '_stDescOn',
    qrOn: '_stQrOn',
    logoImg: '_stLogoImg',
    logoUrl: '_stLogoUrl',
    logoPos: '_stLogoPos',
  };
  for (const [key, value] of Object.entries(state)) {
    const target = map[key];
    if (!target) throw new Error(`setStoryState: неизвестное поле ${key}`);
    story.api[target] = value;
  }
}

test('отмена подтверждения не меняет ни раскладку, ни настройки', () => {
  const story = loadStory({ confirmResult: false });
  const game = {
    id: 1,
    title: 'Игра Один',
    plat: 'PS5',
    priceRUB: 1990,
    discount: 25,
    _gameUrl: 'https://poigraem.shop/?game=1',
  };
  const oldEls = [{ type: 'overlay', x: 1, y: 2, w: 3, h: 4, text: 'старое', fontSize: 10, opacity: 1 }];
  setStoryState(story, {
    games: [game],
    els: oldEls,
    sel: 0,
    mode: 'editor',
    gameCount: 1,
    tplId: 'poster',
    bgStyle: 'blur',
    shortDescs: { [story.api._stDK(game)]: 'Короткое описание' },
    descGame: 0,
    descOn: true,
    qrOn: true,
    logoImg: { width: 128, height: 128 },
    logoUrl: 'https://example.test/logo.png',
    logoPos: 'tr',
  });

  const before = {
    els: story.api._stEls,
    games: story.api._stG,
    sel: story.api._stSel,
    mode: story.api._stMode,
    gameCount: story.api._stGameCount,
    tplId: story.api._stTplId,
    bgStyle: story.api._stBgStyle,
    shortDescs: story.api._stShortDescs,
    descGame: story.api._stDescGame,
    descOn: story.api._stDescOn,
    qrOn: story.api._stQrOn,
    logoImg: story.api._stLogoImg,
    logoUrl: story.api._stLogoUrl,
    logoPos: story.api._stLogoPos,
  };

  story.api._stTemplateToEditor();

  assert.equal(story.confirms.length, 1, 'confirm спрашивают ровно один раз');
  assert.match(story.confirms[0], /заменён|заменен/i, 'предупреждает о замене шаблона');
  assert.match(story.confirms[0], /Карточки/, 'называет целевую плоскую раскладку');
  assert.match(story.confirms[0], /Продолжить/, 'спрашивает продолжение');

  assert.equal(story.images.length, 0, 'отмена не должна грузить картинки');
  assert.deepEqual(story.events, [], 'отмена не пишет событий в журнал');
  assert.deepEqual(story.errors, [], 'отмена не пишет ошибок в журнал');
  assert.deepEqual(story.toasts, [], 'отмена не показывает тостов');

  assert.equal(story.api._stEls, before.els, 'прежние элементы остались тем же массивом');
  assert.equal(story.api._stG, before.games, 'слоты остались тем же массивом');
  assert.equal(story.api._stShortDescs, before.shortDescs, 'описания остались тем же объектом');
  assert.equal(story.api._stLogoImg, before.logoImg, 'логотип остался прежним');
  for (const key of ['sel', 'mode', 'gameCount', 'tplId', 'bgStyle', 'descGame', 'descOn', 'qrOn', 'logoUrl', 'logoPos']) {
    assert.equal(story.api[`_st${key[0].toUpperCase()}${key.slice(1)}`], before[key], `${key} не изменился`);
  }
});

test('одна игра: полный набор элементов переносится в редактор', () => {
  const story = loadStory({ confirmResult: true });
  const game = {
    id: 1,
    title: 'Игра Один',
    plat: 'PS5',
    priceRUB: 1990,
    discount: 25,
    _gameUrl: 'https://poigraem.shop/?game=1',
  };
  const oldEls = [{ type: 'overlay', x: 1, y: 2, w: 3, h: 4, text: 'старое', fontSize: 10, opacity: 1 }];
  const logoImg = { width: 128, height: 128 };
  setStoryState(story, {
    games: [game],
    els: oldEls,
    gameCount: 1,
    tplId: 'poster',
    bgStyle: 'blur',
    shortDescs: { [story.api._stDK(game)]: 'Короткое описание' },
    descGame: 0,
    descOn: true,
    qrOn: true,
    logoImg,
    logoUrl: 'https://example.test/logo.png',
    logoPos: 'tr',
  });

  story.api._stTemplateToEditor();

  const W = story.api.STORY_W;
  const H = story.api.STORY_H;
  assert.equal(W, 1080, 'ширина кадра сторис');
  assert.equal(H, 1920, 'высота кадра сторис');

  // Геометрия текущей функции: slotH=1920, cardH=round(1920*0.42),
  // cardY=slotH-cardH, titleH=round(cardH*0.30), qs=min(449, round(1080*0.20)).
  const cardH = 806;
  const cardY = 1114;
  const titleH = 242;
  const qs = 216;
  const pad = 18;

  // Старая раскладка заменена, режим — редактор, выделения нет (осталось -1 по умолчанию).
  assert.notEqual(story.api._stEls, oldEls, 'массив элементов заменён новым');
  assert.equal(story.api._stEls.length, 7, 'пять видов элементов на одну игру');
  assert.ok(!story.api._stEls.includes(oldEls[0]), 'посторонний элемент не переехал');
  assert.equal(story.api._stMode, 'editor');
  assert.equal(story.api._stSel, -1, 'выделение не выставлено');

  // Сам шаблон и слот не разрушаются: тот же объект игры, те же настройки.
  assert.equal(story.api._stG[0], game, '_stG[0] остался тем же объектом');
  assert.equal(story.api._stG.length, 1);
  assert.equal(story.api._stGameCount, 1);
  assert.equal(story.api._stTplId, 'poster');
  assert.equal(story.api._stBgStyle, 'blur');
  assert.equal(story.api._stDescOn, true);
  assert.equal(story.api._stQrOn, true);

  const types = Array.from(story.api._stEls, (el) => el.type);
  assert.deepEqual(
    types,
    ['overlay', 'overlay', 'overlay', 'price', 'sticker', 'qr', 'logo'],
    'порядок и типы элементов как в переносе',
  );
  const [bg, title, desc, price, sticker, qr, logo] = story.api._stEls;

  // Фон-плашка под текстом.
  assert.equal(bg.text, '');
  assert.equal(bg.bgColor, 'rgba(8,8,20,0.92)');
  assert.deepEqual([bg.x, bg.y, bg.w, bg.h], [0, cardY, W, cardH], 'плашка во всю ширину нижней части слота');

  // Заголовок: метка платформы есть (по умолчанию _stPlatOn).
  assert.equal(title.text, 'Игра Один (PS5)');
  assert.equal(title.fontSize, 38);
  assert.deepEqual([title.x, title.y, title.w, title.h], [pad, cardY + 10, 810, titleH], 'заголовок в верхней полосе плашки');

  // Описание: берётся короткий текст по ключу игры.
  assert.equal(desc.text, 'Короткое описание');
  assert.equal(desc.fontSize, 30);
  assert.deepEqual([desc.x, desc.y, desc.w, desc.h], [pad, cardY + 14 + titleH, 810, 432], 'описание между заголовком и ценой');

  // Цена: тот же формат, что в шаблоне, и привязка к адресу игры (_gu).
  assert.equal(price.text, story.api._stPriceTxt(1990));
  assert.equal(price.fontSize, 68);
  assert.equal(price._gu, game._gameUrl, 'цена помнит адрес игры для перецепки каталога');
  assert.deepEqual([price.x, price.y, price.w, price.h], [pad, cardY + cardH - 110, 400, 100], 'цена у нижней кромки плашки');

  // Скидка: стикер только потому, что у игры есть discount.
  assert.equal(sticker.text, '-25%');
  assert.equal(sticker.text, story.api._stDiscTxt(25));
  assert.equal(sticker.shape, 'pill');
  assert.deepEqual([sticker.x, sticker.y, sticker.w, sticker.h], [W - 260, 20, 220, 80], 'стикер в правом верхнем углу слота');

  // QR: отдельный элемент со ссылкой игры, картинка ставится асинхронно.
  const qUrl = game._gameUrl;
  assert.equal(qr.gameUrl, qUrl);
  assert.equal(qr.logoUrl, story.api._stQrSrc(qUrl));
  assert.equal(qr.imgEl, null, 'картинка QR ещё не загружена');
  assert.deepEqual([qr.x, qr.y, qr.w, qr.h], [W - qs - pad - 6, cardY + cardH - qs - 16, qs, qs], 'QR в правом нижнем углу плашки');

  // Логотип: готовый объект переиспользуется, размер 13% меньшей стороны.
  assert.equal(logo.logoUrl, 'https://example.test/logo.png');
  assert.equal(logo.imgEl, logoImg, 'загруженный логотип не грузится заново');
  assert.deepEqual([logo.x, logo.y, logo.w, logo.h], [W - 140 - 32, 32, 140, 140], 'логотип в правом верхнем углу кадра');

  // Ничего не выходит за кадр 1080×1920.
  for (const el of story.api._stEls) {
    assert.ok(el.x >= 0 && el.y >= 0, `${el.type}: левый/верхний край в кадре`);
    assert.ok(el.x + el.w <= W && el.y + el.h <= H, `${el.type}: правый/нижний край в кадре`);
  }

  // Ровно один запрос картинки — QR; логотип уже загружен.
  assert.equal(story.images.length, 1, 'одна загрузка картинки — QR');
  const [qrImg] = story.images;
  assert.equal(qrImg.src, qr.logoUrl);
  assert.equal(qrImg.crossOrigin, 'anonymous', 'crossOrigin обязателен для канваса');

  // Журнал: перенос и смена режима; ошибок и тостов нет.
  assert.deepEqual(
    JSON.parse(JSON.stringify(story.events)),
    [
      ['used', { feature: 'templateToEditor', tpl: 'poster', els: 7, gameCount: 1 }],
      ['used', { feature: 'storyMode', from: 'templates', to: 'editor', els: 7 }],
    ],
    'событие templateToEditor и storyMode',
  );
  assert.deepEqual(story.errors, []);
  assert.deepEqual(story.toasts, []);
});
