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
