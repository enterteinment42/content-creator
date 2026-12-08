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

test('две игры: у первой описание и скидка, у второй только цена', () => {
  const story = loadStory({ confirmResult: true });
  const game1 = {
    id: 1,
    title: 'Игра Один',
    plat: 'PS5',
    priceRUB: 1990,
    discount: 25,
    _gameUrl: 'https://poigraem.shop/?game=1',
  };
  const game2 = {
    id: 2,
    title: 'Игра Два',
    plat: 'PS4',
    priceRUB: 2490,
    _gameUrl: 'https://poigraem.shop/?game=2',
  };
  const logoImg = { width: 128, height: 128 };
  setStoryState(story, {
    games: [game1, game2],
    els: [],
    gameCount: 2,
    tplId: 'hero',
    bgStyle: 'image',
    shortDescs: { [story.api._stDK(game1)]: 'Описание первой игры' },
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
  // slotH=960, qs=min(round(960*0.30*0.78), round(1080*0.20)) = 216.
  const slotH = 960;
  const qs = 216;
  const pad = 18;
  const titleH1 = 121; // круг(403*0.30), где 403 = круг(960*0.42) — плашка с описанием
  const cardH1 = 403;
  const cardY1 = slotH - cardH1;
  const cardH2 = 288; // круг(960*0.30) — плашка без описания
  const cardY2 = slotH + slotH - cardH2;
  const textW = W - pad * 2 - (qs + pad);

  assert.equal(story.api._stEls.length, 11, '6 элементов первой игры + 4 второй + логотип');
  assert.equal(story.api._stMode, 'editor');
  assert.deepEqual(story.api._stG, [game1, game2], 'слоты не тронуты');

  const [bg1, title1, desc1, price1, sticker1, qr1, bg2, title2, price2, qr2, logo] = story.api._stEls;

  // Первая игра: плашка, заголовок, описание, цена, стикер, QR.
  assert.deepEqual(
    Array.from([bg1, title1, desc1, price1, sticker1, qr1], (el) => el.type),
    ['overlay', 'overlay', 'overlay', 'price', 'sticker', 'qr'],
  );
  assert.deepEqual([bg1.y, bg1.h], [cardY1, cardH1], 'фон-плашка первой игры');
  assert.equal(title1.text, 'Игра Один (PS5)');
  assert.deepEqual([title1.y, title1.w, title1.h], [cardY1 + 10, textW, titleH1]);
  assert.equal(desc1.text, 'Описание первой игры');
  assert.deepEqual([desc1.y, desc1.h], [cardY1 + 14 + titleH1, Math.max(40, cardH1 - (titleH1 + 14) - 118)]);
  assert.equal(price1.text, story.api._stPriceTxt(1990));
  assert.equal(price1._gu, game1._gameUrl);
  assert.equal(sticker1.text, '-25%');
  assert.deepEqual([sticker1.y], [20], 'стикер первой игры под верхним краем её слота');
  assert.deepEqual([qr1.x, qr1.y, qr1.w, qr1.h], [W - qs - pad - 6, cardY1 + cardH1 - qs - 16, qs, qs]);

  // Вторая игра: плашка, заголовок, цена, QR — без описания и без стикера.
  assert.deepEqual(
    Array.from([bg2, title2, price2, qr2], (el) => el.type),
    ['overlay', 'overlay', 'price', 'qr'],
  );
  assert.deepEqual([bg2.y, bg2.h], [cardY2, cardH2], 'фон-плашка второй игры прижата к её слоту');
  assert.equal(title2.text, 'Игра Два (PS4)');
  assert.equal(price2.text, story.api._stPriceTxt(2490));
  assert.equal(price2._gu, game2._gameUrl);
  assert.deepEqual([qr2.x, qr2.y, qr2.w, qr2.h], [W - qs - pad - 6, cardY2 + cardH2 - qs - 16, qs, qs]);

  // Один логотип на всю раскладку.
  assert.equal(logo.type, 'logo');
  assert.equal(logo.imgEl, logoImg);
  assert.deepEqual([logo.x, logo.y, logo.w, logo.h], [W - 140 - 32, 32, 140, 140]);

  // Ничего не выходит за кадр.
  for (const el of story.api._stEls) {
    assert.ok(el.x >= 0 && el.y >= 0, `${el.type}: левый/верхний край в кадре`);
    assert.ok(el.x + el.w <= W && el.y + el.h <= H, `${el.type}: правый/нижний край в кадре`);
  }

  // Две загрузки картинки — по одному QR на игру; логотип уже загружен.
  assert.equal(story.images.length, 2, 'по одному QR на игру');
  assert.deepEqual(
    story.images.map((img) => img.src),
    [qr1.logoUrl, qr2.logoUrl],
  );
  for (const img of story.images) assert.equal(img.crossOrigin, 'anonymous');

  assert.deepEqual(
    JSON.parse(JSON.stringify(story.events)),
    [
      ['used', { feature: 'templateToEditor', tpl: 'hero', els: 11, gameCount: 2 }],
      ['used', { feature: 'storyMode', from: 'templates', to: 'editor', els: 11 }],
    ],
  );
  assert.deepEqual(story.errors, []);
  assert.deepEqual(story.toasts, []);
});

test('три игры: разные цены, одна скидка, одно описание', () => {
  const story = loadStory({ confirmResult: true });
  const game1 = {
    id: 1,
    title: 'Игра Один',
    plat: 'PS5',
    priceRUB: 1990,
    _gameUrl: 'https://poigraem.shop/?game=1',
  };
  const game2 = {
    id: 2,
    title: 'Игра Два',
    plat: 'PS4',
    priceRUB: 2490,
    discount: 30,
    _gameUrl: 'https://poigraem.shop/?game=2',
  };
  const game3 = {
    id: 3,
    title: 'Игра Три',
    plat: 'PS5',
    priceRUB: 3990,
    _gameUrl: 'https://poigraem.shop/?game=3',
  };
  const logoImg = { width: 128, height: 128 };
  setStoryState(story, {
    games: [game1, game2, game3],
    els: [],
    gameCount: 3,
    tplId: 'neon',
    bgStyle: 'glow',
    shortDescs: { [story.api._stDK(game1)]: 'Описание единственной игры' },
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
  // slotH=640, qs=min(round(640*0.30*0.78), 216) = 150.
  const slotH = 640;
  const qs = 150;
  const pad = 18;
  const cardH1 = 269; // круг(640*0.42) — с описанием
  const cardY1 = slotH - cardH1;
  const cardH23 = 192; // круг(640*0.30) — без описания
  const cardY2 = slotH + slotH - cardH23;
  const cardY3 = slotH + slotH + slotH - cardH23;
  const titleH1 = Math.round(cardH1 * 0.30);
  const titleH23 = Math.round(cardH23 * 0.30);
  const textW = W - pad * 2 - (qs + pad);

  assert.equal(story.api._stEls.length, 15, '5+5+4 элемента игр + логотип');
  assert.deepEqual(story.api._stG, [game1, game2, game3]);

  const [
    bg1, title1, desc1, price1, qr1,
    bg2, title2, price2, sticker2, qr2,
    bg3, title3, price3, qr3,
    logo,
  ] = story.api._stEls;

  // Три пары «плашка + заголовок».
  assert.deepEqual(
    Array.from([bg1, bg2, bg3], (el) => el.type),
    ['overlay', 'overlay', 'overlay'],
  );
  assert.deepEqual(
    Array.from([title1, title2, title3], (el) => el.type),
    ['overlay', 'overlay', 'overlay'],
  );

  // Плашки прижаты к своим слотам.
  assert.deepEqual([bg1.y, bg1.h], [cardY1, cardH1]);
  assert.deepEqual([bg2.y, bg2.h], [cardY2, cardH23]);
  assert.deepEqual([bg3.y, bg3.h], [cardY3, cardH23]);

  // Заголовки: метка платформы у каждой игры.
  assert.equal(title1.text, 'Игра Один (PS5)');
  assert.equal(title2.text, 'Игра Два (PS4)');
  assert.equal(title3.text, 'Игра Три (PS5)');
  assert.deepEqual([title1.y, title1.h], [cardY1 + 10, titleH1]);
  assert.deepEqual([title2.y, title2.h], [cardY2 + 10, titleH23]);
  assert.deepEqual([title3.y, title3.h], [cardY3 + 10, titleH23]);
  for (const t of [title1, title2, title3]) assert.equal(t.w, textW);

  // Описание только у первой игры, скидка только у второй.
  assert.equal(desc1.text, 'Описание единственной игры');
  assert.equal(story.api._stEls.filter((el) => el.type === 'overlay' && el.fontSize === 30).length, 1);
  assert.equal(sticker2.text, '-30%');
  assert.deepEqual([sticker2.y], [slotH + 20], 'стикер второй игры под верхним краем её слота');
  assert.equal(story.api._stEls.filter((el) => el.type === 'sticker').length, 1);

  // Три цены, каждая со своим адресом.
  assert.deepEqual(
    [price1.text, price2.text, price3.text],
    [story.api._stPriceTxt(1990), story.api._stPriceTxt(2490), story.api._stPriceTxt(3990)],
  );
  assert.deepEqual([price1._gu, price2._gu, price3._gu], [game1._gameUrl, game2._gameUrl, game3._gameUrl]);

  // Три QR по 150.
  assert.deepEqual(Array.from([qr1, qr2, qr3], (el) => el.type), ['qr', 'qr', 'qr']);
  for (const q of [qr1, qr2, qr3]) assert.deepEqual([q.w, q.h], [qs, qs]);
  assert.deepEqual([qr1.y], [cardY1 + cardH1 - qs - 16]);
  assert.deepEqual([qr2.y], [cardY2 + cardH23 - qs - 16]);
  assert.deepEqual([qr3.y], [cardY3 + cardH23 - qs - 16]);

  // Один логотип.
  assert.equal(logo.type, 'logo');
  assert.equal(story.api._stEls.filter((el) => el.type === 'logo').length, 1);

  // Ничего не выходит за кадр.
  for (const el of story.api._stEls) {
    assert.ok(el.x >= 0 && el.y >= 0, `${el.type}: левый/верхний край в кадре`);
    assert.ok(el.x + el.w <= W && el.y + el.h <= H, `${el.type}: правый/нижний край в кадре`);
  }

  // Три загрузки — по одной на QR.
  assert.equal(story.images.length, 3, 'по одному QR на игру');
  assert.deepEqual(
    story.images.map((img) => img.src),
    [qr1.logoUrl, qr2.logoUrl, qr3.logoUrl],
  );

  assert.deepEqual(
    JSON.parse(JSON.stringify(story.events)),
    [
      ['used', { feature: 'templateToEditor', tpl: 'neon', els: 15, gameCount: 3 }],
      ['used', { feature: 'storyMode', from: 'templates', to: 'editor', els: 15 }],
    ],
  );
  assert.deepEqual(story.errors, []);
  assert.deepEqual(story.toasts, []);
});

// Текущее поведение, а не желаемое: перенос кладёт описание у КАЖДОЙ игры, у которой есть
// короткий текст, и не сверяется с _stDescGame (шаблон показывает описание только у выбранной
// игры). Если короткие тексты есть у двух игр, а _stDescGame указывает на одну, в редакторе
// окажется два описания. Это расхождение с шаблоном — кандидат в новую карточку, подробно
// описано в docs/story-template-transfer-acceptance-2026-12.md (Ч6). Код не меняем.
test('расхождение: описание переносится у каждой игры с коротким текстом, а не только у _stDescGame', () => {
  const story = loadStory({ confirmResult: true });
  const game1 = {
    id: 1,
    title: 'Игра Один',
    plat: 'PS5',
    priceRUB: 1990,
    _gameUrl: 'https://poigraem.shop/?game=1',
  };
  const game2 = {
    id: 2,
    title: 'Игра Два',
    plat: 'PS4',
    priceRUB: 2490,
    _gameUrl: 'https://poigraem.shop/?game=2',
  };
  setStoryState(story, {
    games: [game1, game2],
    els: [],
    gameCount: 2,
    tplId: 'poster',
    bgStyle: 'blur',
    shortDescs: {
      [story.api._stDK(game1)]: 'Текст первой',
      [story.api._stDK(game2)]: 'Текст второй',
    },
    descGame: 1,
    descOn: true,
    qrOn: true,
    logoImg: null,
    logoUrl: '',
    logoPos: 'none',
  });

  story.api._stTemplateToEditor();

  const descEls = story.api._stEls.filter((el) => el.type === 'overlay' && el.fontSize === 30);
  assert.equal(descEls.length, 2, 'описание создано у обеих игр, хотя выбран только один слот');
  assert.deepEqual(
    Array.from(descEls, (el) => el.text),
    ['Текст первой', 'Текст второй'],
  );
  assert.equal(story.api._stDescGame, 1, '_stDescGame не изменён');
});

// Ч4: перенос не должен трогать сам шаблон. Фон и обложки живут в слотах (_stG[i].imgUrl/imgEl/bg/
// bgColor/transform) и рисуются _stDrawBg; в элементах редактора их нет. «Исходная раскладка» — не
// снимок: шаблон каждый раз пересчитывается из состояния слотов и настроек.
test('шаблон не разрушается: фон и обложки остаются в слотах, раскладка пересчитывается из состояния', () => {
  const story = loadStory({ confirmResult: true });
  const imgEl1 = { width: 640, height: 360 };
  const imgEl2 = { width: 320, height: 320 };
  const transform1 = { ox: 12, oy: -8, scale: 1.25 };
  const transform2 = { ox: -20, oy: 6, scale: 0.85 };
  const slot1 = {
    id: 1,
    title: 'Игра Один',
    plat: 'PS5',
    priceRUB: 1990,
    _gameUrl: 'https://poigraem.shop/?game=1',
    imgUrl: 'https://example.test/cover-1.jpg',
    imgEl: imgEl1,
    bg: 'image',
    bgColor: '#102030',
    transform: transform1,
  };
  const slot2 = {
    id: 2,
    title: 'Игра Два',
    plat: 'PS4',
    priceRUB: 2490,
    _gameUrl: 'https://poigraem.shop/?game=2',
    imgUrl: 'https://example.test/cover-2.jpg',
    imgEl: imgEl2,
    bg: 'custom',
    bgColor: '#405060',
    transform: transform2,
  };
  const logoImg = { width: 128, height: 128 };
  setStoryState(story, {
    games: [slot1, slot2],
    els: [],
    sel: 0,
    mode: 'templates',
    gameCount: 2,
    tplId: 'hero',
    bgStyle: 'glow',
    shortDescs: {},
    descGame: 0,
    descOn: true,
    qrOn: true,
    logoImg,
    logoUrl: 'https://example.test/logo.png',
    logoPos: 'tr',
  });
  const before = {
    games: story.api._stG,
    gameCount: story.api._stGameCount,
    tplId: story.api._stTplId,
    bgStyle: story.api._stBgStyle,
    descOn: story.api._stDescOn,
    qrOn: story.api._stQrOn,
    logoUrl: story.api._stLogoUrl,
    logoPos: story.api._stLogoPos,
  };

  story.api._stTemplateToEditor();

  // Слоты — те же объекты, их картинки и трансформации — те же вложенные объекты.
  assert.equal(story.api._stG, before.games, 'массив слотов остался тем же');
  assert.equal(story.api._stG.length, 2, 'оба слота на месте');
  assert.equal(story.api._stG[0], slot1, 'первый слот — тот же объект');
  assert.equal(story.api._stG[1], slot2, 'второй слот — тот же объект');
  assert.equal(slot1.imgEl, imgEl1, 'обложка первого слота не пересоздана');
  assert.equal(slot2.imgEl, imgEl2, 'обложка второго слота не пересоздана');
  assert.equal(slot1.transform, transform1, 'трансформация первого слота не пересоздана');
  assert.equal(slot2.transform, transform2, 'трансформация второго слота не пересоздана');
  assert.equal(slot1.imgUrl, 'https://example.test/cover-1.jpg', 'адрес обложки первого слота не изменён');
  assert.equal(slot2.imgUrl, 'https://example.test/cover-2.jpg', 'адрес обложки второго слота не изменён');
  assert.equal(slot1.bg, 'image', 'режим фона первого слота не изменён');
  assert.equal(slot2.bg, 'custom', 'режим фона второго слота не изменён');
  assert.equal(slot1.bgColor, '#102030', 'цвет фона первого слота не изменён');
  assert.equal(slot2.bgColor, '#405060', 'цвет фона второго слота не изменён');
  assert.deepEqual(slot1.transform, { ox: 12, oy: -8, scale: 1.25 }, 'содержимое трансформации не изменено');
  assert.deepEqual(slot2.transform, { ox: -20, oy: 6, scale: 0.85 }, 'содержимое второй трансформации не изменено');

  // Настройки шаблона и шапки не тронуты.
  assert.equal(story.api._stGameCount, before.gameCount);
  assert.equal(story.api._stTplId, before.tplId);
  assert.equal(story.api._stBgStyle, before.bgStyle);
  assert.equal(story.api._stDescOn, before.descOn);
  assert.equal(story.api._stQrOn, before.qrOn);
  assert.equal(story.api._stLogoUrl, before.logoUrl);
  assert.equal(story.api._stLogoPos, before.logoPos);

  // Фон и обложки не превращаются в элементы редактора: они остаются в слотах.
  const types = new Set(Array.from(story.api._stEls, (el) => el.type));
  for (const forbidden of ['image', 'cover', 'bg']) {
    assert.ok(!types.has(forbidden), `элемента «${forbidden}» в редакторе нет — фон и обложка живут в слотах`);
  }
  assert.deepEqual(
    Array.from(types).sort(),
    ['logo', 'overlay', 'price', 'qr'],
    'в элементах только текст, цена, QR и логотип',
  );

  // «Шаблоны» ←→ «Редактор»: элементы не очищаются, слоты и настройки прежние, режим меняется.
  const elsAfterTransfer = story.api._stEls;
  story.api._stSetMode('templates');
  assert.equal(story.api._stMode, 'templates', 'вернулись в шаблоны');
  assert.equal(story.api._stEls, elsAfterTransfer, 'возврат в шаблоны не очищает раскладку редактора');
  assert.equal(story.api._stG, before.games, 'слоты те же после возврата в шаблоны');
  assert.equal(story.api._stTplId, before.tplId, 'шаблон тот же после возврата');
  assert.equal(story.api._stBgStyle, before.bgStyle, 'фон шаблона тот же после возврата');

  story.api._stSetMode('editor');
  assert.equal(story.api._stMode, 'editor', 'вернулись в редактор');
  assert.equal(story.api._stEls, elsAfterTransfer, 'возврат в редактор не пересоздаёт раскладку');
  assert.equal(story.api._stG, before.games, 'слоты те же после возврата в редактор');

  // Раскладка не хранится снимком: второй перенос берёт НОВОЕ состояние слота (изменили цену и
  // название), а не прежнюю картинку. Значит шаблон каждый раз пересчитывается из состояния.
  slot1.title = 'Игра Один (обновлено)';
  slot1.priceRUB = 990;
  story.api._stTemplateToEditor();
  assert.notEqual(story.api._stEls, elsAfterTransfer, 'повторный перенос заменяет массив элементов');
  const refreshedTitles = Array.from(story.api._stEls, (el) => el.text);
  assert.ok(refreshedTitles.includes('Игра Один (обновлено) (PS5)'), 'новое название слота попало в раскладку');
  assert.ok(refreshedTitles.includes(story.api._stPriceTxt(990)), 'новая цена слота попала в раскладку');
});

// Ч4/FORK-1: любой выбранный шаблон даёт один и тот же плоский набор «Карточки». Это факт для
// развилки о видимом формате после переноса, а не желаемое поведение — код не меняем.
test('«Постер» и «Неон» дают одинаковый плоский набор элементов', () => {
  const makeStory = (tplId, bgStyle) => {
    const story = loadStory({ confirmResult: true });
    const game1 = {
      id: 1,
      title: 'Игра Один',
      plat: 'PS5',
      priceRUB: 1990,
      discount: 25,
      _gameUrl: 'https://poigraem.shop/?game=1',
    };
    const game2 = {
      id: 2,
      title: 'Игра Два',
      plat: 'PS4',
      priceRUB: 2490,
      _gameUrl: 'https://poigraem.shop/?game=2',
    };
    setStoryState(story, {
      games: [game1, game2],
      els: [],
      gameCount: 2,
      tplId,
      bgStyle,
      shortDescs: { [story.api._stDK(game1)]: 'Описание первой' },
      descGame: 0,
      descOn: true,
      qrOn: true,
      logoImg: { width: 128, height: 128 },
      logoUrl: 'https://example.test/logo.png',
      logoPos: 'tr',
    });
    story.api._stTemplateToEditor();
    return story;
  };

  const poster = makeStory('poster', 'blur');
  const neon = makeStory('neon', 'glow');

  assert.equal(poster.api._stEls.length, neon.api._stEls.length, 'одинаковое число элементов');
  assert.deepEqual(
    JSON.parse(JSON.stringify(poster.api._stEls)),
    JSON.parse(JSON.stringify(neon.api._stEls)),
    'элементы совпадают: композиция выбранного шаблона не переносится, оба дают «Карточки»',
  );
  // Журнал различает только исходный шаблон — набор элементов от него не зависит.
  assert.equal(poster.events[0][1].tpl, 'poster');
  assert.equal(neon.events[0][1].tpl, 'neon');
  assert.equal(poster.events[0][1].els, neon.events[0][1].els);
});

// Ч5: краевые случаи. Каждый сценарий фиксирует ТЕКУЩЕЕ поведение переноса, а не желаемое:
// выключенный QR/логотип, игра без адреса, отсутствие скидки и т. п. не должны создавать элементы
// и не должны дёргать сеть (Image) лишний раз. Боевой HTML не меняем.

test('край: выключенный QR не создаёт элемент и не грузит картинку', () => {
  const story = loadStory({ confirmResult: true });
  const game = {
    id: 1,
    title: 'Игра Один',
    plat: 'PS5',
    priceRUB: 1990,
    discount: 25,
    _gameUrl: 'https://poigraem.shop/?game=1',
  };
  setStoryState(story, {
    games: [game],
    els: [],
    gameCount: 1,
    tplId: 'poster',
    bgStyle: 'blur',
    shortDescs: { [story.api._stDK(game)]: 'Короткое описание' },
    descGame: 0,
    descOn: true,
    qrOn: false,
    logoImg: null,
    logoUrl: '',
    logoPos: 'none',
  });

  story.api._stTemplateToEditor();

  const types = Array.from(story.api._stEls, (el) => el.type);
  assert.ok(!types.includes('qr'), 'при _stQrOn=false элемента qr нет');
  assert.deepEqual(types, ['overlay', 'overlay', 'overlay', 'price', 'sticker'], 'остаются плашка, заголовок, описание, цена, скидка');
  assert.equal(story.images.length, 0, 'QR выключен — картинка не запрашивается');
  assert.deepEqual(story.errors, [], 'ошибок нет');
});

test('край: игра без _gameUrl и без id не даёт QR и не грузит картинку', () => {
  const story = loadStory({ confirmResult: true });
  const game = {
    title: 'Игра Без Адреса',
    plat: 'PS5',
    priceRUB: 1990,
  };
  setStoryState(story, {
    games: [game],
    els: [],
    gameCount: 1,
    tplId: 'poster',
    bgStyle: 'blur',
    shortDescs: {},
    descOn: false,
    qrOn: true,
    logoImg: null,
    logoUrl: '',
    logoPos: 'none',
  });

  story.api._stTemplateToEditor();

  const types = Array.from(story.api._stEls, (el) => el.type);
  assert.ok(!types.includes('qr'), 'нет адреса игры — нет QR');
  assert.deepEqual(types, ['overlay', 'overlay', 'price'], 'плашка, заголовок и цена без адреса');
  assert.equal(story.images.length, 0, 'без адреса картинка QR не заказывается');
  const price = story.api._stEls.find((el) => el.type === 'price');
  assert.equal(price._gu, '', 'цена без адреса игры (_gu пустой)');
});

test('край: _stDescOn=false — описания нет, даже если короткий текст задан', () => {
  const story = loadStory({ confirmResult: true });
  const game = {
    id: 1,
    title: 'Игра Один',
    plat: 'PS5',
    priceRUB: 1990,
    discount: 25,
    _gameUrl: 'https://poigraem.shop/?game=1',
  };
  setStoryState(story, {
    games: [game],
    els: [],
    gameCount: 1,
    tplId: 'poster',
    bgStyle: 'blur',
    shortDescs: { [story.api._stDK(game)]: 'Короткое описание' },
    descGame: 0,
    descOn: false,
    qrOn: true,
    logoImg: null,
    logoUrl: '',
    logoPos: 'none',
  });

  story.api._stTemplateToEditor();

  assert.equal(
    story.api._stEls.filter((el) => el.type === 'overlay' && el.fontSize === 30).length,
    0,
    'при _stDescOn=false описания нет',
  );
  const types = Array.from(story.api._stEls, (el) => el.type);
  assert.deepEqual(types, ['overlay', 'overlay', 'price', 'sticker', 'qr'], 'плашка, заголовок, цена, скидка, QR');
});

test('край: игра без discount не даёт стикер скидки', () => {
  const story = loadStory({ confirmResult: true });
  const game = {
    id: 1,
    title: 'Игра Один',
    plat: 'PS5',
    priceRUB: 1990,
    _gameUrl: 'https://poigraem.shop/?game=1',
  };
  setStoryState(story, {
    games: [game],
    els: [],
    gameCount: 1,
    tplId: 'poster',
    bgStyle: 'blur',
    shortDescs: { [story.api._stDK(game)]: 'Короткое описание' },
    descGame: 0,
    descOn: true,
    qrOn: true,
    logoImg: null,
    logoUrl: '',
    logoPos: 'none',
  });

  story.api._stTemplateToEditor();

  assert.equal(story.api._stEls.filter((el) => el.type === 'sticker').length, 0, 'без discount стикера нет');
  assert.deepEqual(
    Array.from(story.api._stEls, (el) => el.type),
    ['overlay', 'overlay', 'overlay', 'price', 'qr'],
    'плашка, заголовок, описание, цена, QR',
  );
});

test('край: _stLogoPos=none — логотипа в элементах нет', () => {
  const story = loadStory({ confirmResult: true });
  const game = {
    id: 1,
    title: 'Игра Один',
    plat: 'PS5',
    priceRUB: 1990,
    discount: 25,
    _gameUrl: 'https://poigraem.shop/?game=1',
  };
  const logoImg = { width: 128, height: 128 };
  setStoryState(story, {
    games: [game],
    els: [],
    gameCount: 1,
    tplId: 'poster',
    bgStyle: 'blur',
    shortDescs: {},
    descOn: false,
    qrOn: true,
    logoImg,
    logoUrl: 'https://example.test/logo.png',
    logoPos: 'none',
  });

  story.api._stTemplateToEditor();

  assert.equal(story.api._stEls.filter((el) => el.type === 'logo').length, 0, 'при _stLogoPos=none логотипа нет');
  // Логотип уже загружен и повторно не запрашивается; единственная загрузка — QR.
  assert.equal(story.images.length, 1, 'картинка только на QR');
});

// Гонка с асинхронной загрузкой логотипа: перенос смотрит на _stLogoImg, а не на _stLogoUrl.
// Если открыть сторис и сразу нажать «Доработать», картинка логотипа ещё не пришла — элемента нет,
// хотя URL и позиция заданы. Это текущее поведение; кандидат в новую карточку, код не меняем.
test('край: логотип ещё не загружен (_stLogoImg=null) — элемента logo нет, хотя URL задан', () => {
  const story = loadStory({ confirmResult: true });
  const game = {
    id: 1,
    title: 'Игра Один',
    plat: 'PS5',
    priceRUB: 1990,
    _gameUrl: 'https://poigraem.shop/?game=1',
  };
  setStoryState(story, {
    games: [game],
    els: [],
    gameCount: 1,
    tplId: 'poster',
    bgStyle: 'blur',
    shortDescs: {},
    descOn: false,
    qrOn: false,
    logoImg: null,
    logoUrl: 'https://example.test/logo.png',
    logoPos: 'tr',
  });

  story.api._stTemplateToEditor();

  assert.equal(
    story.api._stEls.filter((el) => el.type === 'logo').length,
    0,
    'при _stLogoImg=null элемента logo нет — гонка с асинхронной загрузкой',
  );
  assert.equal(story.images.length, 0, 'логотип по URL перенос не догружает');
});

test('край: _stGameCount=3 при двух слотах — обрабатываются две игры, журнал пишет 3', () => {
  const story = loadStory({ confirmResult: true });
  const game1 = { id: 1, title: 'Игра Один', plat: 'PS5', priceRUB: 1990, _gameUrl: 'https://poigraem.shop/?game=1' };
  const game2 = { id: 2, title: 'Игра Два', plat: 'PS4', priceRUB: 2490, _gameUrl: 'https://poigraem.shop/?game=2' };
  setStoryState(story, {
    games: [game1, game2],
    els: [],
    gameCount: 3,
    tplId: 'poster',
    bgStyle: 'blur',
    shortDescs: {},
    descOn: false,
    qrOn: false,
    logoImg: null,
    logoUrl: '',
    logoPos: 'none',
  });

  story.api._stTemplateToEditor();

  // По три элемента на игру (плашка, заголовок, цена), третьей игры нет.
  assert.equal(story.api._stEls.length, 6, 'обработаны только две игры из двух слотов');
  const prices = story.api._stEls.filter((el) => el.type === 'price');
  assert.deepEqual(
    Array.from(prices, (el) => el._gu),
    [game1._gameUrl, game2._gameUrl],
    'цены двух слотов, третьей нет',
  );
  assert.equal(story.api._stGameCount, 3, 'запрошенное число игр не изменилось');
  // Текущее расхождение журнала: событие пишет _stGameCount (3), а не фактическое n (2).
  assert.deepEqual(
    JSON.parse(JSON.stringify(story.events[0])),
    ['used', { feature: 'templateToEditor', tpl: 'poster', els: 6, gameCount: 3 }],
    'журнал завышает число игр до запрошенного, а не фактического',
  );
});

test('край: сбой загрузки QR — элемент остаётся, картинки нет, журнал и тост пишут ошибку', () => {
  const story = loadStory({ confirmResult: true });
  const game = {
    id: 1,
    title: 'Игра Один',
    plat: 'PS5',
    priceRUB: 1990,
    _gameUrl: 'https://poigraem.shop/?game=1',
  };
  setStoryState(story, {
    games: [game],
    els: [],
    gameCount: 1,
    tplId: 'poster',
    bgStyle: 'blur',
    shortDescs: {},
    descOn: false,
    qrOn: true,
    logoImg: null,
    logoUrl: '',
    logoPos: 'none',
  });

  story.api._stTemplateToEditor();

  assert.equal(story.images.length, 1, 'QR заказал одну картинку');
  const qr = story.api._stEls.find((el) => el.type === 'qr');
  assert.ok(qr, 'элемент qr создан до загрузки картинки');
  assert.equal(qr.imgEl, null, 'картинка ещё не пришла');
  assert.deepEqual([story.errors.length, story.toasts.length], [0, 0], 'до сбоя журнал и тосты пусты');

  // Подменяем загрузку: картинка отвалилась.
  story.images[0].fail();

  assert.ok(story.api._stEls.includes(qr), 'элемент qr остаётся в раскладке после сбоя');
  assert.equal(qr.imgEl, null, 'imgEl остаётся пустым');
  assert.equal(story.errors.length, 1, 'журнал получил одну ошибку загрузки');
  const [kind, message, detail] = story.errors[0];
  assert.equal(kind, 'img_load');
  assert.match(message, /story_el_img/, 'этап ошибки — story_el_img');
  assert.equal(detail.stage, 'story_el_img');
  assert.equal(detail.elType, 'qr', 'ошибка помечена типом элемента qr');
  assert.equal(detail.proxied, true, 'адрес QR идёт через прокси /igdb/img');
  assert.equal(story.toasts.length, 1, 'человеку показан один тост');
  assert.match(story.toasts[0][0], /QR/, 'тост говорит про QR');
  assert.equal(story.images.length, 1, 'повторной загрузки на ту же ошибку нет');
});
