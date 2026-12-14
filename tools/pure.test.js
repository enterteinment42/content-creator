'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');

// tools/pure-load.js исполняет скрипты HTML в своём VM-контексте, но отдаёт наружу
// фиксированный список функций. Перехватываем контекст на время загрузки, чтобы
// получить остальные ссылки и подменить браузерные API в тестах.
const originalRunInContext = vm.runInContext;
let capturedContext = null;
vm.runInContext = function (code, context, options) {
  if (!capturedContext && context && typeof context === 'object' && vm.isContext(context)) {
    capturedContext = context;
  }
  return originalRunInContext.call(this, code, context, options);
};
let pure;
try {
  pure = require('./pure-load');
} finally {
  vm.runInContext = originalRunInContext;
}

const context = capturedContext;

function evaluate(code) {
  return vm.runInContext(code, context);
}

const internals = evaluate(`({
  _gameKey: typeof _gameKey === 'function' ? _gameKey : undefined,
  _normKey: typeof _normKey === 'function' ? _normKey : undefined,
  _descKey: typeof _descKey === 'function' ? _descKey : undefined,
  _platTag: typeof _platTag === 'function' ? _platTag : undefined,
  _gameMatchKey: typeof _gameMatchKey === 'function' ? _gameMatchKey : undefined,
  _ccGameKey: typeof _ccGameKey === 'function' ? _ccGameKey : undefined,
  _hdEdition: typeof _hdEdition === 'function' ? _hdEdition : undefined,
  _hdDoublePackMatches: typeof _hdDoublePackMatches === 'function' ? _hdDoublePackMatches : undefined,
  _hdSourceInfo: typeof _hdSourceInfo === 'function' ? _hdSourceInfo : undefined,
  _hdSourceAt: typeof _hdSourceAt === 'function' ? _hdSourceAt : undefined,
  _hdIgdbAtSize: typeof _hdIgdbAtSize === 'function' ? _hdIgdbAtSize : undefined,
  _hdPsAtWidth: typeof _hdPsAtWidth === 'function' ? _hdPsAtWidth : undefined,
  _hdLoadImage: typeof _hdLoadImage === 'function' ? _hdLoadImage : undefined,
  _hdPixels: typeof _hdPixels === 'function' ? _hdPixels : undefined,
  _hdFingerprint: typeof _hdFingerprint === 'function' ? _hdFingerprint : undefined,
  _hdFingerprintImg: typeof _hdFingerprintImg === 'function' ? _hdFingerprintImg : undefined,
  _hdAspectOk: typeof _hdAspectOk === 'function' ? _hdAspectOk : undefined,
  _hdFpInformative: typeof _hdFpInformative === 'function' ? _hdFpInformative : undefined,
  _hdCompareFp: typeof _hdCompareFp === 'function' ? _hdCompareFp : undefined,
  _hdFpSame: typeof _hdFpSame === 'function' ? _hdFpSame : undefined,
  _hdSourceCover: typeof _hdSourceCover === 'function' ? _hdSourceCover : undefined,
  _hdCoverUrl: typeof _hdCoverUrl === 'function' ? _hdCoverUrl : undefined,
  _hdCoverSearch: typeof _hdCoverSearch === 'function' ? _hdCoverSearch : undefined,
  _hdPickCover: typeof _hdPickCover === 'function' ? _hdPickCover : undefined,
  _collageUpgradeSlot: typeof _collageUpgradeSlot === 'function' ? _collageUpgradeSlot : undefined,
  _stUpgradeSlotHD: typeof _stUpgradeSlotHD === 'function' ? _stUpgradeSlotHD : undefined,
  downloadStoryBatch: typeof downloadStoryBatch === 'function' ? downloadStoryBatch : undefined,
  _pickerApply: typeof _pickerApply === 'function' ? _pickerApply : undefined,
  _pickerFromFile: typeof _pickerFromFile === 'function' ? _pickerFromFile : undefined,
  _pickerResetChoice: typeof _pickerResetChoice === 'function' ? _pickerResetChoice : undefined,
  _pickerSyncReset: typeof _pickerSyncReset === 'function' ? _pickerSyncReset : undefined,
  _pickerChoiceKey: typeof _pickerChoiceKey === 'function' ? _pickerChoiceKey : undefined,
  _coverRestoreAuto: typeof _coverRestoreAuto === 'function' ? _coverRestoreAuto : undefined,
  _coverChoiceSaveFromSlot: typeof _coverChoiceSaveFromSlot === 'function' ? _coverChoiceSaveFromSlot : undefined,
  _covInitSlot: typeof _covInitSlot === 'function' ? _covInitSlot : undefined,
  _covAwaitIcon: typeof _covAwaitIcon === 'function' ? _covAwaitIcon : undefined,
  _covIconDone: typeof _covIconDone === 'function' ? _covIconDone : undefined,
  _covBump: typeof _covBump === 'function' ? _covBump : undefined,
  _covFind: typeof _covFind === 'function' ? _covFind : undefined,
  _covStill: typeof _covStill === 'function' ? _covStill : undefined,
  _coverMeta: typeof _coverMeta === 'function' ? _coverMeta : undefined,
  loadImgEl: typeof loadImgEl === 'function' ? loadImgEl : undefined,
  handleCDrop: typeof handleCDrop === 'function' ? handleCDrop : undefined,
  _coverChoiceKey: typeof _coverChoiceKey === 'function' ? _coverChoiceKey : undefined,
  _coverChoiceGet: typeof _coverChoiceGet === 'function' ? _coverChoiceGet : undefined,
  _coverChoiceHas: typeof _coverChoiceHas === 'function' ? _coverChoiceHas : undefined,
  _coverChoiceSet: typeof _coverChoiceSet === 'function' ? _coverChoiceSet : undefined,
  _coverChoiceClear: typeof _coverChoiceClear === 'function' ? _coverChoiceClear : undefined,
  COVER_CHOICE_PREFIX: typeof COVER_CHOICE_PREFIX === 'string' ? COVER_CHOICE_PREFIX : undefined,
  COVER_CHOICE_MAX: typeof COVER_CHOICE_MAX === 'number' ? COVER_CHOICE_MAX : undefined,
  _HD_FP: typeof _HD_FP === 'object' ? _HD_FP : undefined,
  _safeImgUrl: typeof _safeImgUrl === 'function' ? _safeImgUrl : undefined,
  API: typeof API === 'string' ? API : undefined
})`);

const vmTypedArrays = evaluate('({ Uint8ClampedArray, Uint8Array, Float32Array })');

function withGames(list, fn) {
  const scope = evaluate('(() => { const previous = games; return { set(value) { games = value; }, restore() { games = previous; } }; })()');
  scope.set(list);
  try {
    return fn();
  } finally {
    scope.restore();
  }
}

function createStorage(initial = {}, { failWrites = false, quota = null } = {}) {
  const data = new Map(Object.entries(initial).map(([key, value]) => [String(key), String(value)]));
  const size = () => [...data].reduce((total, [key, value]) => total + key.length + value.length, 0);
  return {
    getItem(key) {
      const value = data.get(String(key));
      return value === undefined ? null : value;
    },
    setItem(key, value) {
      if (failWrites) throw new Error('QuotaExceededError: storage disabled');
      const k = String(key);
      const v = String(value);
      const previous = data.get(k);
      const next = size() - (previous === undefined ? 0 : k.length + previous.length) + k.length + v.length;
      if (quota != null && next > quota) throw new Error('QuotaExceededError: quota exceeded');
      data.set(k, v);
    },
    removeItem(key) {
      data.delete(String(key));
    },
    clear() {
      data.clear();
    },
    key(index) {
      return [...data.keys()][index] ?? null;
    },
    get length() {
      return data.size;
    },
    dump() {
      return Object.fromEntries(data);
    },
  };
}

function createImages({ load = () => 'load', width = 300, height = 400 } = {}) {
  const requests = [];
  const size = (value, src, img) => (typeof value === 'function' ? value(src, img) : value);
  class MockImage {
    constructor() {
      this.crossOrigin = '';
      this.onload = null;
      this.onerror = null;
      this.width = 0;
      this.height = 0;
      this.naturalWidth = 0;
      this.naturalHeight = 0;
      requests.push(this);
    }
    set src(value) {
      this._src = String(value);
      const outcome = load(this._src, this);
      queueMicrotask(() => {
        if (outcome === 'error') {
          if (this.onerror) this.onerror(new Error(`image error: ${this._src}`));
          return;
        }
        if (outcome === 'never') return;
        if (outcome === 'manual') return;
        this.width = this.naturalWidth = size(width, this._src, this);
        this.height = this.naturalHeight = size(height, this._src, this);
        if (this.onload) this.onload();
      });
    }
    get src() {
      return this._src;
    }
  }
  return { Image: MockImage, requests };
}

function createCanvases({ pixels = null } = {}) {
  const created = [];
  function createCanvas() {
    const canvas = {
      width: 0,
      height: 0,
      _drawn: [],
      getContext(type) {
        if (type !== '2d') return null;
        return {
          drawImage(img, ...args) {
            canvas._drawn.push({ img, args });
          },
          getImageData(x, y, w, h) {
            const data = pixels ? pixels(canvas, x, y, w, h) : new vmTypedArrays.Uint8ClampedArray(w * h * 4);
            return { data, width: w, height: h };
          },
          clearRect() {},
          fillRect() {},
          save() {},
          restore() {},
          scale() {},
          translate() {},
          putImageData() {},
          createImageData(w, h) {
            return { data: new vmTypedArrays.Uint8ClampedArray(w * h * 4), width: w, height: h };
          },
        };
      },
      toDataURL(type) {
        return `data:${type || 'image/png'};base64,`;
      },
    };
    created.push(canvas);
    return canvas;
  }
  return { createCanvas, created };
}

function createDocument(canvases) {
  const elements = new Map();
  return {
    addEventListener() {},
    createElement(tag) {
      if (tag === 'canvas') return canvases.createCanvas();
      return { style: {}, appendChild() {}, setAttribute() {}, remove() {} };
    },
    getElementById(id) {
      return elements.get(id) || null;
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
    body: { appendChild() {} },
    fonts: { ready: Promise.resolve() },
    _elements: elements,
  };
}

function createNetwork(handler = () => ({ status: 200, json: async () => ({}) })) {
  const calls = [];
  function fetchImpl(url, options = {}) {
    const call = { url: String(url), options, at: calls.length };
    calls.push(call);
    return Promise.resolve().then(() => handler(call));
  }
  return { fetch: fetchImpl, calls };
}

function installBrowser(options = {}) {
  const storage = options.storage || createStorage(options.storageData, options.storageOptions);
  const images = options.images || createImages(options.imageOptions);
  const canvases = options.canvases || createCanvases(options.canvasOptions);
  const document = options.document || createDocument(canvases);
  const network = options.network || createNetwork(options.fetchHandler);
  const location = options.location || { href: 'https://example.test/content-creator.html', hostname: 'example.test' };
  // Журнал (jEvent) взводит таймер отложенной отправки на минуту. В тестах он не должен
  // держать процесс: длинные таймеры (журнал, 60 с) снимаем с учёта event loop. Короткие
  // таймауты загрузки картинок остаются обычными — на них тесты и ждут.
  const testSetTimeout = (fn, ms, ...args) => {
    const timer = setTimeout(fn, ms, ...args);
    if (ms >= 10000 && timer && typeof timer.unref === 'function') timer.unref();
    return timer;
  };
  Object.assign(context, {
    localStorage: storage,
    Image: images.Image,
    document,
    fetch: network.fetch,
    location,
    URL,
    URLSearchParams,
    setTimeout: testSetTimeout,
    clearTimeout,
  });
  return { storage, images, canvases, document, network, location };
}

test('чистые функции загружаются из HTML без браузера', () => {
  for (const name of [
    '_cleanConsoleTitle', '_cleanEditionTitle', '_displayTitle',
    '_hdPlain', '_hdAccept', '_lowMatchOk', '_hdQueries', '_hdAcceptCandidate',
  ]) {
    assert.equal(typeof pure[name], 'function', name);
  }
  assert.equal(pure._displayTitle('NBA 2K26 for PS5'), 'NBA 2K26');
});

const titleCases = {
  _displayTitle: [
    ['NBA 2K26 for', 'NBA 2K26'],
    ['Game for PS5', 'Game'],
    ['Far Cry 6 PS4 & PS5', 'Far Cry 6'],
    ['Wolfenstein® II: The New Colossus™ (CUSA07378)', 'Wolfenstein II: The New Colossus'],
    ['Hogwarts Legacy Deluxe Edition [PS4 & PS5]', 'Hogwarts Legacy Deluxe Edition'],
    ['Call of Duty: Modern Warfare III Cross-Gen Bundle (PlayStation®5)', 'Call of Duty: Modern Warfare III Cross-Gen Bundle'],
  ],
  _cleanConsoleTitle: [
    ['Far Cry 6 PS4 & PS5', 'Far Cry 6'],
    ['Wolfenstein® II: The New Colossus™ (CUSA07378)', 'Wolfenstein II: The New Colossus'],
    ['Hogwarts Legacy Deluxe Edition for PS5', 'Hogwarts Legacy Deluxe Edition'],
    ["Tony Hawk's Pro Skater 1 - 4 - Standard Edition Bundle", "Tony Hawk's Pro Skater 1-4 - Standard Edition Bundle"],
  ],
  _cleanEditionTitle: [
    // Сессия 66: код региона уходит, номер игры остаётся.
    ['Call of Duty: Modern Warfare III - Cross-Gen Bundle', 'Call of Duty: Modern Warfare III'],
    ['GTA VI Ultimate', 'GTA VI'],
    ['FINAL FANTASY XVI', 'FINAL FANTASY XVI'],
    ['Dying Light: The Beast RL', 'Dying Light: The Beast'],
  ],
  _hdPlain: [
    ['Pokémon Legends: Arceus', 'Pokemon Legends: Arceus'],
    ['SOULCALIBUR Ⅵ', 'SOULCALIBUR VI'],
    ['Gran Turismo™7', 'Gran Turismo 7'],
  ],
};

for (const [name, cases] of Object.entries(titleCases)) {
  for (const [title, expected] of cases) {
    test(`${name}(${title}) → ${expected}`, () => {
      assert.equal(pure[name](title), expected);
    });
  }
}

// Сессии 72–74 и примеры из tools/stand.js.
const lowMatchCases = [
  ['Persona 3 Reload', 'Persona 3 Reload: Persona 4 Golden Persona Set', false],
  ['Ratchet and Clank', 'Ratchet & Clank: Rift Apart', false],
  ['Mass Effect', 'Mass Effect: Legendary Edition', true],
  ['Ghost of Tsushima', "Ghost of Tsushima: Director's Cut", true],
  ['Pokémon Legends: Arceus', 'Pokemon Legends: Arceus', true],
  ['UFC 6', 'EA Sports UFC 6', true],
  ['Batman: Arkham Knight', 'Batman: Arkham Knight - Batman: Noel Skin', false],
  ['Game X', 'Game X Add-On: Y', false],
  ['Fallout 4', 'Fallout 4: Season Pass', false],
  ['DOOM Soundtrack', 'DOOM Soundtrack Vol. 1', true],
  ['Starter Pack', 'Starter Pack', true],
  ['Game X', 'Game X Pack', false],
];

const cover = 'https://example.test/t_cover_big/cover.jpg';

for (const [query, matched, expected] of lowMatchCases) {
  test(`_lowMatchOk: ${query} → ${matched}`, () => {
    assert.equal(pure._lowMatchOk(query, matched), expected);
  });
}

const hdAcceptCases = [
  ...lowMatchCases.map(([query, matched, expected]) => [query, 'low', matched, expected]),
  ['Poppy Playtime: Chapter 1', 'low', 'Poppy Playtime', true],
  ['Poppy Playtime: Chapter 2', 'low', 'Poppy Playtime', false],
  ['Final Fantasy VII', 'medium', 'Final Fantasy VII Remake', false],
  ['Mass Effect', 'medium', 'Mass Effect Trilogy', false],
  ['Mass Effect', 'medium', 'Mass Effect Legendary Edition', true],
  ['Batman: Arkham Knight', 'medium', 'Batman: Arkham Knight - Batman: Noel Skin', false],
  ['Call of Duty Vanguard Cross-Gen Bundle', 'medium', 'Call of Duty Vanguard Cross-Gen Bundle Pack', false],
  ['SOULCALIBUR Ⅵ', 'medium', 'SoulCalibur VI', true],
  ["Marvel's Spider-Man", 'high', "Marvel's Spider-Man", true],
];

for (const [query, confidence, matched, expected] of hdAcceptCases) {
  test(`_hdAccept (${confidence}): ${query} → ${matched}`, () => {
    assert.equal(pure._hdAccept(query, { cover, confidence, matched }), expected);
  });
}

test('_hdAccept отклоняет ответ без обложки даже при высокой уверенности', () => {
  assert.equal(pure._hdAccept('Mass Effect', { confidence: 'high', matched: 'Mass Effect' }), false);
});

test('_hdQueries: пустое название не даёт запросов', () => {
  for (const title of ['', '   ', null]) {
    assert.deepEqual(Array.from(pure._hdQueries(title)), []);
  }
});

test('_hdQueries: совпадающие запросы отправляются один раз', () => {
  assert.deepEqual(Array.from(pure._hdQueries('Battlefield 6')), ['Battlefield 6']);
});

test('Ч7: Battlefield 6 GOTY не берёт базовую обложку при high на обеих попытках', () => {
  const title = pure._displayTitle('Battlefield 6 Game of the Year Edition');
  const queries = Array.from(pure._hdQueries(title));
  assert.deepEqual(queries, [
    'Battlefield 6 Game of the Year Edition',
    'Battlefield 6',
  ]);

  for (const query of queries) {
    assert.equal(pure._hdAcceptCandidate(title, query, {
      cover,
      confidence: 'high',
      matched: 'Battlefield 6',
    }), false, query);
  }
  // Базовая _hdAccept осталась прежней: запрет даёт именно проверка издания.
  assert.equal(pure._hdAccept('Battlefield 6', { cover, confidence: 'high', matched: 'Battlefield 6' }), true);
});

test('N-77: Battlefield 6 GOTY сверяет издание и игру на обеих попытках', () => {
  const title = pure._displayTitle('Battlefield 6 Game of the Year Edition');
  for (const query of pure._hdQueries(title)) {
    for (const matched of [undefined, 'Battlefield 6', 'Battlefield 6 Deluxe Edition', 'Battlefield 5 GOTY']) {
      assert.equal(pure._hdAcceptCandidate(title, query, { cover, confidence: 'high', matched }), false,
        `${query} → ${matched}`);
    }
    for (const matched of ['Battlefield 6: GOTY Edition', 'Battlefield 6 (G.O.T.Y.)']) {
      assert.equal(pure._hdAcceptCandidate(title, query, { cover, confidence: 'high', matched }), true,
        `${query} → ${matched}`);
    }
  }
});

for (const edition of ['Ultimate', 'Deluxe', 'Complete']) {
  test(`N-77: ${edition} Edition требует совпадения издания`, () => {
    const title = `Game X ${edition} Edition`;
    const [query] = pure._hdQueries(title);
    assert.equal(pure._hdAcceptCandidate(title, query, { cover, confidence: 'high', matched: 'Game X' }), false);
    const matched = `Game X: ${edition} Edition`;
    assert.equal(pure._hdAcceptCandidate(title, query, { cover, confidence: 'low', matched }), true);
    assert.equal(pure._hdAcceptCandidate(title, query, { confidence: 'high', matched }), false);
  });
}

test('N-77: обычный Battlefield 6 сохраняет прежнюю проверку HD', () => {
  const title = 'Battlefield 6';
  assert.equal(pure._hdAcceptCandidate(title, title, { cover, confidence: 'high', matched: title }), true);
});

test('N-77: учитывает издание в начале названия', () => {
  const title = 'Deluxe Edition - Game X';
  const [query] = pure._hdQueries(title);
  assert.equal(pure._hdAcceptCandidate(title, query, { cover, confidence: 'high', matched: 'Game X' }), false);
  assert.equal(pure._hdAcceptCandidate(title, query, { cover, confidence: 'high', matched: 'Game X: Deluxe Edition' }), true);
});

test('N-77: отдельная проверка издания не применяется к сборникам', () => {
  const title = 'Game X + Game Y Ultimate Edition';
  const [, query] = pure._hdQueries(title);
  const response = { cover, confidence: 'high', matched: 'Game X + Game Y' };
  assert.equal(pure._hdAcceptCandidate(title, query, response), true);
});

for (const edition of ['Ultimate', 'Complete']) {
  test(`Ч7: Far Cry 5 + Far Cry New Dawn ${edition} Edition принимает HD совпавшего Double Pack при low`, () => {
    const title = pure._displayTitle(`Far Cry 5 + Far Cry New Dawn ${edition} Edition`);
    const queries = Array.from(pure._hdQueries(title));
    assert.deepEqual(queries, [
      `Far Cry 5 Far Cry New Dawn ${edition} Edition`,
      'Far Cry 5 Far Cry New Dawn',
    ]);

    const [firstQuery, fallbackQuery] = queries;
    assert.equal(pure._hdAcceptCandidate(title, firstQuery, { cover: null }), false);
    const response = { cover, confidence: 'low', matched: 'Far Cry 5 + Far Cry: New Dawn Double Pack' };
    assert.equal(pure._hdAcceptCandidate(title, fallbackQuery, response), true);
  });
}

test('N-77: сверяет полные названия обеих игр и их порядок', () => {
  const title = 'Far Cry 5+Far Cry New Dawn: Ultimate Edition';
  const [, query] = pure._hdQueries(title);
  const matched = 'far cry 5 + Far Cry: New Dawn Double Pack';
  const response = { cover, confidence: 'low', matched };
  assert.equal(pure._hdAcceptCandidate(title, query, response), true);
  for (const other of [
    'Far Cry 5 + Far Cry 6 Double Pack',
    'Far Cry: New Dawn + Far Cry 5 Double Pack',
    'Far Cry 5 Far Cry + New Dawn Double Pack',
    'Far Cry 5 Far Cry: New Dawn Double Pack',
    'Far Cry 5 + Far Cry: New Dawn + Far Cry 6 Double Pack',
    'Far Cry 5 + Far Cry: New Dawn DLC Double Pack',
    'Far Cry 5 + Far Cry: New Dawn Double Pack DLC',
    'Far Cry 5 + Far Cry: New Dawn Triple Pack',
    'Far Cry 5 + Far Cry: New Dawn Double Pack Double Pack',
  ]) {
    assert.equal(pure._hdAcceptCandidate(title, query, { ...response, matched: other }), false, other);
  }
  assert.equal(pure._hdAcceptCandidate(
    'Far Cry 5 Far Cry New Dawn', query, response,
  ), false);
  assert.equal(pure._hdAcceptCandidate(
    'Far Cry 5 + Far Cry New Dawn Collector Edition', query, response,
  ), false);
  assert.equal(pure._hdAcceptCandidate(title, query, { ...response, cover: null }), false);
  assert.equal(pure._hdAcceptCandidate(title, query, { ...response, matched: null }), false);
  assert.equal(pure._hdAcceptCandidate(title, query, { ...response, confidence: 'medium' }), false);
});

test('Ч7: проверки издания и Double Pack включены всегда', () => {
  const editionTitle = 'Battlefield 6 Game of the Year Edition';
  const [, editionQuery] = pure._hdQueries(editionTitle);
  assert.equal(pure._hdAcceptCandidate(editionTitle, editionQuery, {
    cover, confidence: 'high', matched: 'Battlefield 6',
  }), false);

  const bundleTitle = 'Far Cry 5 + Far Cry New Dawn Ultimate Edition';
  const [, bundleQuery] = pure._hdQueries(bundleTitle);
  assert.equal(pure._hdAcceptCandidate(bundleTitle, bundleQuery, {
    cover, confidence: 'low', matched: 'Far Cry 5 + Far Cry: New Dawn Double Pack',
  }), true);
  assert.equal(pure._hdAcceptCandidate(bundleTitle, bundleQuery, {
    cover, confidence: 'low', matched: 'Far Cry 5 + Far Cry 6 Double Pack',
  }), false, 'чужой сборник отклонён');
});

test('каркас: дополнительные функции доступны из контекста pure-load', () => {
  for (const name of [
    '_gameKey', '_normKey', '_descKey', '_platTag', '_gameMatchKey', '_ccGameKey',
    '_hdEdition', '_hdDoublePackMatches',
  ]) {
    assert.equal(typeof internals[name], 'function', name);
  }
});

test('_gameMatchKey: новый id не меняет ключ', () => {
  const before = { id: 101, title: 'Battlefield 6', _platform: 'PS5' };
  const after = { id: 909, title: 'Battlefield 6', _platform: 'PS5' };
  assert.equal(internals._gameMatchKey(before), internals._gameMatchKey(after));
  assert.equal(internals._gameMatchKey(before), 'battlefield 6|PS5');
});

test('_gameMatchKey: готовый ключ магазина важнее названия и id', () => {
  const before = { id: 1, title: 'Старое название', key: 'shop-key', _platform: 'PS5' };
  const after = { id: 2, title: 'Новое название', key: 'shop-key', _platform: 'PS5' };
  assert.equal(internals._gameMatchKey(before), 'shop-key|PS5');
  assert.equal(internals._gameMatchKey(before), internals._gameMatchKey(after));
});

test('_gameMatchKey: PS4 и PS4/PS5 — разные ключи', () => {
  const ps4 = { id: 1, title: 'Game', _platform: 'PS4' };
  const ps5 = { id: 1, title: 'Game', _platform: 'PS4/PS5' };
  const noPlatform = { id: 1, title: 'Game' };
  assert.notEqual(internals._gameMatchKey(ps4), internals._gameMatchKey(ps5));
  assert.notEqual(internals._gameMatchKey(ps4), internals._gameMatchKey(noPlatform));
  assert.equal(internals._gameMatchKey(ps4), 'game|PS4');
  assert.equal(internals._gameMatchKey(ps5), 'game|PS4/PS5');
});

test('_platTag: метка только у двойника с другой платформой', () => {
  const ps4 = { id: 1, title: 'Game', _platform: 'PS4' };
  const ps5 = { id: 2, title: 'Game', _platform: 'PS4/PS5' };
  withGames([ps4, ps5], () => {
    assert.equal(internals._platTag(ps4), 'PS4');
    assert.equal(internals._platTag(ps5), 'PS4/PS5');
  });
  withGames([ps4], () => {
    assert.equal(internals._platTag(ps4), '');
  });
});

test('_custom — свой товар каталога, _replaced — замена слота', () => {
  const custom = { id: null, title: 'Свой товар', _custom: true, _cid: 5 };
  const game = { id: 1, title: 'Battlefield 6', _platform: 'PS5' };
  const replacedGame = { ...game, _replaced: true };
  assert.equal(internals._ccGameKey(custom), 't:Свой товар');
  assert.equal(internals._ccGameKey(game), 'g:battlefield 6|PS5');
  assert.equal(internals._ccGameKey(replacedGame), internals._ccGameKey(game));
  assert.equal(internals._gameMatchKey(replacedGame), internals._gameMatchKey(game));
  assert.equal(internals._ccGameKey({ id: null, title: 'Свой товар', _custom: true }), 't:Свой товар');
});

const hdQueryTable = [
  ['Battlefield 6 Game of the Year Edition', ['Battlefield 6 Game of the Year Edition', 'Battlefield 6']],
  ['Far Cry 6 PS4 & PS5', ['Far Cry 6']],
  ['Hogwarts Legacy Deluxe Edition for PS5', ['Hogwarts Legacy Deluxe Edition', 'Hogwarts Legacy']],
  ['Wolfenstein® II: The New Colossus™ (CUSA07378)', ['Wolfenstein II: The New Colossus']],
  ['Far Cry 5 + Far Cry New Dawn Ultimate Edition', ['Far Cry 5 Far Cry New Dawn Ultimate Edition', 'Far Cry 5 Far Cry New Dawn']],
  ['Call of Duty: Modern Warfare III - Cross-Gen Bundle', ['Call of Duty: Modern Warfare III - Cross-Gen Bundle', 'Call of Duty: Modern Warfare III']],
  ['NBA 2K26 for PS5', ['NBA 2K26']],
];

for (const [title, expected] of hdQueryTable) {
  test(`_hdQueries зафиксирован: ${title}`, () => {
    assert.deepEqual(Array.from(pure._hdQueries(title)), expected);
  });
}

test('_hdAccept зафиксирован до включения проверок N-77', () => {
  assert.equal(pure._hdAccept('Game', { cover, confidence: 'high', matched: 'Game' }), true);
  assert.equal(pure._hdAccept('Game', { cover, confidence: 'high', matched: null }), true);
  assert.equal(pure._hdAccept('Mass Effect', { cover, confidence: 'medium', matched: 'Mass Effect: Legendary Edition' }), true);
  assert.equal(pure._hdAccept('Final Fantasy VII', { cover, confidence: 'medium', matched: 'Final Fantasy VII Remake' }), false);
  assert.equal(pure._hdAccept('Game', { cover, confidence: 'medium', matched: 'Game Extra Words' }), false);
  assert.equal(pure._hdAccept('Game', { cover, confidence: 'low', matched: 'Game' }), true);
  assert.equal(pure._hdAccept('Poppy Playtime: Chapter 1', { cover, confidence: 'low', matched: 'Poppy Playtime' }), true);
  assert.equal(pure._hdAccept('Poppy Playtime: Chapter 2', { cover, confidence: 'low', matched: 'Poppy Playtime' }), false);
  assert.equal(pure._hdAccept('Game', { cover, confidence: 'high', matched: 'Game' }, true), true);
});

test('каркас: Image, fetch, canvas и localStorage подменяются без сети', async () => {
  const storage = createStorage({ cc_seed: 'seed' });
  installBrowser({ storage });
  assert.equal(storage.getItem('cc_seed'), 'seed');
  evaluate(`localStorage.setItem('cc_test', 'value')`);
  assert.equal(storage.getItem('cc_test'), 'value');

  const full = createStorage({}, { quota: 4 });
  installBrowser({ storage: full });
  assert.throws(() => evaluate(`localStorage.setItem('k', 'too long')`), /QuotaExceededError/);
  assert.equal(full.length, 0);

  const noWrite = createStorage({}, { failWrites: true });
  installBrowser({ storage: noWrite });
  assert.throws(() => evaluate(`localStorage.setItem('k', 'v')`), /QuotaExceededError/);

  const browser = installBrowser({
    imageOptions: { load: (src) => (src.includes('broken') ? 'error' : 'load'), width: 320, height: 480 },
    fetchHandler: (call) => ({ status: 200, json: async () => ({ url: call.url }) }),
    storageData: { cc_seed: 'seed' },
  });

  const loaded = await evaluate(`new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ src: img.src, width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve({ error: img.src });
    img.src = 'https://example.test/ok.jpg';
  })`);
  assert.equal(loaded.src, 'https://example.test/ok.jpg');
  assert.equal(loaded.width, 320);
  assert.equal(loaded.height, 480);

  const failed = await evaluate(`new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ unexpected: 'load' });
    img.onerror = () => resolve({ error: img.src });
    img.src = 'https://example.test/broken.jpg';
  })`);
  assert.equal(failed.error, 'https://example.test/broken.jpg');
  assert.equal(browser.images.requests.length, 2);

  const response = await evaluate(`(async () => {
    const r = await fetch('https://api.test/igdb/cover?name=Game');
    return { status: r.status, body: await r.json() };
  })()`);
  assert.equal(response.status, 200);
  assert.equal(response.body.url, 'https://api.test/igdb/cover?name=Game');
  assert.deepEqual(browser.network.calls.map((call) => call.url), ['https://api.test/igdb/cover?name=Game']);

  const canvas = evaluate(`(() => {
    const c = document.createElement('canvas');
    c.width = 2;
    c.height = 2;
    const ctx = c.getContext('2d');
    ctx.drawImage({}, 0, 0, 2, 2);
    const data = ctx.getImageData(0, 0, 2, 2);
    return { width: data.width, height: data.height, length: data.data.length, drawn: c._drawn.length };
  })()`);
  assert.equal(canvas.width, 2);
  assert.equal(canvas.height, 2);
  assert.equal(canvas.length, 16);
  assert.equal(canvas.drawn, 1);
});

// ── Ч2: HD-обложка из исходника магазина (_coverSrc) ─────────
// Калибровка порога — разовая, на sharp (jpg/avif/webp/png в разных размерах). Тесты здесь
// не зависят от sharp: пиксели 16×16 рисуются вручную.

const IGDB_SRC = 'https://images.igdb.com/igdb/image/upload/t_cover_big/co9abc.jpg';
const PS_SRC = 'https://image.api.playstation.com/vulcan/ap/rnd/202406/12/AbC123.png?w=488&fmt=png';
const ICON = 'https://api.poigraem.shop/image/covers/bf6.jpg';
const proxied = (raw) => `${internals.API}/igdb/img?url=${encodeURIComponent(raw)}`;

function makePixels({ plate = [15, 15, 15], badge = null, noise = 0, bg = 0, flat = false } = {}) {
  const w = 16, h = 16;
  const d = new vmTypedArrays.Uint8ClampedArray(w * h * 4);
  const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    let r = 20 + x * 4, g = 40 + y * 3 + bg, b = 96;
    if (x >= 9 && y < 7) { r = 214; g = 120; b = 44; }
    if (y >= 12) { [r, g, b] = plate.map((v) => v + bg); }
    if (badge && x < 4 && y < 2) { [r, g, b] = badge; }
    const n = noise ? (((x * 7 + y * 13) % 5) - 2) * noise : 0;
    if (flat) { r = g = b = 128; }
    d[i] = clamp(r + n); d[i + 1] = clamp(g + n); d[i + 2] = clamp(b + n); d[i + 3] = 255;
  }
  return d;
}

const fpOf = (pixels) => internals._hdFingerprint(pixels, 16, 16);

function sourceBrowser({ patterns = {}, load, width = 300, height = 400, pixelFn, storageData, storage, fetchHandler } = {}) {
  const bySrc = new Map(Object.entries(patterns));
  const canvases = createCanvases({
    pixels: pixelFn || ((canvas, x, y, w, h) => {
      const img = canvas._drawn[0] && canvas._drawn[0].img;
      const pattern = bySrc.get(img && img._src) || makePixels();
      const pixels = new vmTypedArrays.Uint8ClampedArray(w * h * 4);
      for (let row = 0; row < h; row++) {
        for (let col = 0; col < w; col++) {
          const src = (Math.floor(row * 16 / h) * 16 + Math.floor(col * 16 / w)) * 4;
          pixels.set(pattern.subarray(src, src + 4), (row * w + col) * 4);
        }
      }
      return pixels;
    }),
  });
  return installBrowser({ canvases, storageData, storage, fetchHandler, imageOptions: { load, width, height } });
}

test('Ч2: отпечаток принимает ту же обложку в лёгкой копии', () => {
  const m = internals._hdCompareFp(fpOf(makePixels()), fpOf(makePixels({ noise: 1 })));
  assert.equal(internals._hdFpSame(m), true, JSON.stringify(m));
});

test('Ч2: сравнение усредняет пиксели без уменьшения картинки браузером', async () => {
  const cmp = proxied(IGDB_SRC);
  const b = sourceBrowser({
    width: (src) => src === ICON ? 264 : 370,
    height: (src) => src === ICON ? 352 : 493,
    pixelFn(canvas, x, y, w, h) {
      const { img, args } = canvas._drawn[0];
      assert.deepEqual(args, [0, 0, img.naturalWidth, img.naturalHeight]);
      const pixels = new vmTypedArrays.Uint8ClampedArray(w * h * 4);
      for (let row = 0; row < h; row++) {
        for (let col = 0; col < w; col++) {
          const i = (row * w + col) * 4;
          const detail = img.src === ICON ? (col % 2 ? 22 : -22) : 0;
          pixels.set([35 + Math.floor(col * 150 / w) + detail,
            50 + Math.floor(row * 120 / h), 80, 255], i);
        }
      }
      return pixels;
    },
  });
  const res = await internals._hdSourceCover(ICON, IGDB_SRC);
  assert.equal(res.reason, 'source');
  assert.equal(b.images.requests[1].src, cmp);
});

test('Ч2: отпечаток отклоняет другую плашку издания и значок', () => {
  const base = fpOf(makePixels());
  assert.equal(internals._hdFpSame(internals._hdCompareFp(base, fpOf(makePixels({ plate: [201, 162, 39] })))), false);
  assert.equal(internals._hdFpSame(internals._hdCompareFp(base, fpOf(makePixels({ badge: [201, 162, 39] })))), false);
});

test('Ч2: отпечаток отклоняет другую обложку', () => {
  const base = fpOf(makePixels());
  assert.equal(internals._hdFpSame(internals._hdCompareFp(base, fpOf(makePixels({ bg: 90 })))), false);
});

test('Ч2: однотонная картинка малоинформативна', () => {
  assert.equal(internals._hdFpInformative(fpOf(makePixels({ flat: true }))), false);
  assert.equal(internals._hdFpInformative(fpOf(makePixels())), true);
});

test('Ч2: разрешённые хосты узнаются по hostname', () => {
  assert.equal(internals._hdSourceInfo(IGDB_SRC).kind, 'igdb');
  assert.equal(internals._hdSourceInfo(PS_SRC).kind, 'ps');
  for (const url of [
    'https://cdn.images.igdb.com/igdb/image/upload/t_cover_big/x.jpg',
    'https://images.igdb.com.evil.test/x.jpg',
    'https://api.poigraem.shop/image/covers/1.jpg',
    'data:image/jpeg;base64,AAAA',
    '', null, undefined, 'not a url',
  ]) {
    assert.equal(internals._hdSourceInfo(url), null, String(url));
  }
});

test('Ч2: IGDB — тот же id при запросе t_1080p', () => {
  assert.equal(internals._hdSourceAt(IGDB_SRC, 't_1080p'),
    'https://images.igdb.com/igdb/image/upload/t_1080p/co9abc.jpg');
  assert.equal(internals._hdIgdbAtSize('https://images.igdb.com/igdb/image/upload/co9abc.jpg', 't_1080p'), null);
});

test('Ч2: PS Store — w=300 для сравнения, w=1080 для HD, прочие параметры на месте', () => {
  const cmp = new URL(internals._hdPsAtWidth(PS_SRC, 300));
  assert.equal(cmp.hostname, 'image.api.playstation.com');
  assert.equal(cmp.pathname, '/vulcan/ap/rnd/202406/12/AbC123.png');
  assert.equal(cmp.searchParams.get('w'), '300');
  assert.equal(cmp.searchParams.get('fmt'), 'png');
  const hd = new URL(internals._hdPsAtWidth(PS_SRC, 1080));
  assert.equal(hd.searchParams.get('w'), '1080');
  assert.equal(hd.searchParams.get('fmt'), 'png');
});

test('Ч2: IGDB — совпало, HD берётся исходником t_1080p через прокси', async () => {
  const cmpRaw = IGDB_SRC;
  const fullRaw = internals._hdSourceAt(IGDB_SRC, 't_1080p');
  const b = sourceBrowser({ patterns: {
    [ICON]: makePixels(),
    [proxied(cmpRaw)]: makePixels({ noise: 1 }),
    [proxied(fullRaw)]: makePixels(),
  } });
  const res = await internals._hdSourceCover(ICON, IGDB_SRC);
  assert.equal(res.reason, 'source');
  assert.equal(res.kind, 'igdb');
  assert.equal(res.url, proxied(fullRaw));
  assert.ok(res.img);
  assert.deepEqual(b.images.requests.map((r) => r.src), [ICON, proxied(cmpRaw), proxied(fullRaw)]);
});

test('Ч2: PS Store — совпало, HD берётся w=1080, сравнение w=300', async () => {
  const cmpRaw = internals._hdSourceAt(PS_SRC, 300);
  const fullRaw = internals._hdSourceAt(PS_SRC, 1080);
  const b = sourceBrowser({ patterns: {
    [ICON]: makePixels(),
    [proxied(cmpRaw)]: makePixels({ noise: 1 }),
    [proxied(fullRaw)]: makePixels(),
  } });
  const res = await internals._hdSourceCover(ICON, PS_SRC);
  assert.equal(res.reason, 'source');
  assert.equal(res.kind, 'ps');
  assert.equal(res.url, proxied(fullRaw));
  assert.equal(new URL(res.url).searchParams.get('url') && new URL(new URL(res.url).searchParams.get('url')).searchParams.get('w'), '1080');
  assert.deepEqual(b.images.requests.map((r) => r.src), [ICON, proxied(cmpRaw), proxied(fullRaw)]);
});

test('Ч2: близкая другая обложка остаётся icon, крупный исходник не грузится', async () => {
  const cmpRaw = IGDB_SRC;
  const b = sourceBrowser({ patterns: {
    [ICON]: makePixels(),
    [proxied(cmpRaw)]: makePixels({ plate: [201, 162, 39] }),
  } });
  const res = await internals._hdSourceCover(ICON, IGDB_SRC);
  assert.equal(res.reason, 'mismatch');
  assert.equal(res.url, null);
  assert.equal(b.images.requests.length, 2);
});

test('Ч2: неизвестный источник и отсутствие icon — без загрузок и без HD', async () => {
  let b = sourceBrowser();
  let res = await internals._hdSourceCover(ICON, 'https://api.poigraem.shop/image/covers/other.jpg');
  assert.equal(res.reason, 'source-unknown');
  assert.equal(b.images.requests.length, 0);

  b = sourceBrowser();
  res = await internals._hdSourceCover(null, IGDB_SRC);
  assert.equal(res.reason, 'no-icon');
  assert.equal(b.images.requests.length, 0);
});

test('Ч2: ошибка загрузки icon (CORS/битый) оставляет icon', async () => {
  const b = sourceBrowser({ load: (src) => (src === ICON ? 'error' : 'load') });
  const res = await internals._hdSourceCover(ICON, IGDB_SRC);
  assert.equal(res.reason, 'icon-load');
  assert.equal(res.url, null);
  assert.equal(b.images.requests.length, 1);
});

test('Ч2: ошибка загрузки уменьшенного исходника оставляет icon', async () => {
  const cmpUrl = proxied(IGDB_SRC);
  const b = sourceBrowser({ load: (src) => (src === cmpUrl ? 'error' : 'load') });
  const res = await internals._hdSourceCover(ICON, IGDB_SRC);
  assert.equal(res.reason, 'compare-load');
  assert.equal(b.images.requests.length, 2);
});

test('Ч2: ошибка загрузки самого HD оставляет icon', async () => {
  const cmpRaw = IGDB_SRC;
  const fullUrl = proxied(internals._hdSourceAt(IGDB_SRC, 't_1080p'));
  const b = sourceBrowser({
    patterns: { [ICON]: makePixels(), [proxied(cmpRaw)]: makePixels({ noise: 1 }) },
    load: (src) => (src === fullUrl ? 'error' : 'load'),
  });
  const res = await internals._hdSourceCover(ICON, IGDB_SRC);
  assert.equal(res.reason, 'hd-load');
  assert.equal(res.url, null);
  assert.equal(b.images.requests.length, 3);
});

test('Ч2: несовместимые пропорции оставляют icon', async () => {
  const cmpRaw = IGDB_SRC;
  const cmpUrl = proxied(cmpRaw);
  const b = sourceBrowser({
    patterns: { [ICON]: makePixels(), [cmpUrl]: makePixels({ noise: 1 }) },
    width: (src) => (src === cmpUrl ? 400 : 300),
    height: 400,
  });
  const res = await internals._hdSourceCover(ICON, IGDB_SRC);
  assert.equal(res.reason, 'aspect');
  assert.equal(b.images.requests.length, 2);
});

test('Ч2: малоинформативный (однотонный) исходник оставляет icon', async () => {
  const cmpRaw = IGDB_SRC;
  const b = sourceBrowser({ patterns: {
    [ICON]: makePixels({ flat: true }),
    [proxied(cmpRaw)]: makePixels({ flat: true }),
  } });
  const res = await internals._hdSourceCover(ICON, IGDB_SRC);
  assert.equal(res.reason, 'flat');
  assert.equal(b.images.requests.length, 2);
});

test('Ч2: ошибка декодирования пикселей оставляет icon', async () => {
  const cmpUrl = proxied(IGDB_SRC);
  const b = sourceBrowser({
    patterns: { [ICON]: makePixels(), [cmpUrl]: makePixels({ noise: 1 }) },
    pixelFn: (canvas) => {
      const img = canvas._drawn[0] && canvas._drawn[0].img;
      if (img && img._src === cmpUrl) throw new Error('decode');
      return makePixels();
    },
  });
  const res = await internals._hdSourceCover(ICON, IGDB_SRC);
  assert.equal(res.reason, 'decode');
  assert.equal(b.images.requests.length, 2);
});

test('Ч2: таймаут загрузки оставляет icon', async () => {
  const b = sourceBrowser({ load: () => 'never' });
  const res = await internals._hdSourceCover(ICON, IGDB_SRC, 5);
  assert.equal(res.reason, 'icon-load');
  assert.equal(b.images.requests.length, 1);
});

test('Ч2: icon может быть data:, сравнение идёт по нему', async () => {
  const icon = 'data:image/jpeg;base64,AAAA';
  const cmpRaw = IGDB_SRC;
  const fullRaw = internals._hdSourceAt(IGDB_SRC, 't_1080p');
  const b = sourceBrowser({ patterns: {
    [icon]: makePixels(),
    [proxied(cmpRaw)]: makePixels({ noise: 1 }),
    [proxied(fullRaw)]: makePixels(),
  } });
  const res = await internals._hdSourceCover(icon, IGDB_SRC);
  assert.equal(res.reason, 'source');
  assert.equal(b.images.requests[0].src, icon);
});

test('Ч2: уже загруженный icon из превью не качается второй раз', async () => {
  const cmpRaw = IGDB_SRC;
  const fullRaw = internals._hdSourceAt(IGDB_SRC, 't_1080p');
  const b = sourceBrowser({ patterns: {
    [proxied(cmpRaw)]: makePixels({ noise: 1 }),
    [proxied(fullRaw)]: makePixels(),
  } });
  const iconImg = await new Promise((resolve) => {
    const img = new b.images.Image();
    img.onload = () => resolve(img);
    img.src = ICON;
  });
  const res = await internals._hdSourceCover(ICON, IGDB_SRC, 8000, iconImg);
  assert.equal(res.reason, 'source');
  assert.equal(b.images.requests.filter((r) => r.src === ICON).length, 1);
  assert.deepEqual(b.images.requests.map((r) => r.src), [ICON, proxied(cmpRaw), proxied(fullRaw)]);
});

// ── Ч3: общий автоподбор обложки (_hdPickCover) ──────────────
// Порядок веток: свой товар/ручная замена → _coverSrc (без поиска IGDB) → поиск IGDB
// (с проверками N-77) → icon/featuredImg. Число поисковых вызовов важно: при _coverSrc
// поиск не должен запускаться даже на сбоях.

const HD_FROM_COVER = proxied(cover.replace(/\/t_[a-z0-9_]+\//, '/t_1080p/'));

test('Ч3: свой товар и ручная замена слота пропускают автоапгрейд', async () => {
  const b = sourceBrowser({ patterns: { [ICON]: makePixels() } });
  let searchCalls = 0;
  const search = async () => { searchCalls++; return null; };

  const custom = await internals._hdPickCover(
    { title: 'Свой товар', icon: ICON, _coverSrc: IGDB_SRC, _custom: true }, { search });
  assert.equal(custom.reason, 'custom');
  assert.equal(custom.source, 'custom');
  assert.equal(custom.url, ICON);
  assert.equal(b.images.requests.length, 0);
  assert.equal(searchCalls, 0);

  const replaced = await internals._hdPickCover(
    { title: 'Game', icon: ICON, _coverSrc: IGDB_SRC, _replaced: true },
    { currentUrl: 'data:image/jpeg;base64,ZZZ', search });
  assert.equal(replaced.reason, 'replaced');
  assert.equal(replaced.source, 'replaced');
  assert.equal(replaced.url, 'data:image/jpeg;base64,ZZZ');
  assert.equal(b.images.requests.length, 0);
  assert.equal(searchCalls, 0);
});

test('Ч3: _coverSrc — HD исходника без поиска IGDB', async () => {
  const cmpRaw = IGDB_SRC;
  const fullRaw = internals._hdSourceAt(IGDB_SRC, 't_1080p');
  const b = sourceBrowser({ patterns: {
    [ICON]: makePixels(),
    [proxied(cmpRaw)]: makePixels({ noise: 1 }),
    [proxied(fullRaw)]: makePixels(),
  } });
  let searchCalls = 0;
  const res = await internals._hdPickCover(
    { title: 'Game', icon: ICON, _coverSrc: IGDB_SRC },
    { search: async () => { searchCalls++; throw new Error('search must not run'); } });
  assert.equal(res.reason, 'source');
  assert.equal(res.source, 'source');
  assert.equal(res.kind, 'igdb');
  assert.equal(res.url, proxied(fullRaw));
  assert.ok(res.img);
  assert.deepEqual(Array.from(res.tries), []);
  assert.equal(searchCalls, 0);
  assert.deepEqual(b.images.requests.map((r) => r.src), [ICON, proxied(cmpRaw), proxied(fullRaw)]);
});

test('Ч3: _coverSrc — расхождение отпечатка оставляет icon и не ищет IGDB', async () => {
  const cmpRaw = IGDB_SRC;
  const b = sourceBrowser({ patterns: {
    [ICON]: makePixels(),
    [proxied(cmpRaw)]: makePixels({ plate: [201, 162, 39] }),
  } });
  let searchCalls = 0;
  const res = await internals._hdPickCover(
    { title: 'Game', icon: ICON, _coverSrc: IGDB_SRC },
    { search: async () => { searchCalls++; return null; } });
  assert.equal(res.reason, 'mismatch');
  assert.equal(res.source, 'icon');
  assert.equal(res.url, ICON);
  assert.equal(searchCalls, 0);
  assert.equal(b.images.requests.length, 2);
});

test('Ч3: устаревший исходник заменяется на PS Store только по совпадению картинки', async () => {
  const other = PS_SRC.replace('AbC123', 'other');
  const cmp = proxied(internals._hdSourceAt(PS_SRC, 300));
  const full = proxied(internals._hdSourceAt(PS_SRC, 1080));
  const wrongCmp = proxied(internals._hdSourceAt(other, 300));
  const patterns = {
    [proxied(IGDB_SRC)]: makePixels({ plate: [201, 162, 39] }),
    [wrongCmp]: makePixels({ plate: [160, 180, 50] }),
    [cmp]: makePixels({ noise: 1 }),
  };
  const b = sourceBrowser({
    patterns,
    fetchHandler: () => ({ ok: true, json: async () => ({ candidates: [
      { name: 'Game: Deluxe Edition', coverUrl: other },
      { name: 'Game: Deluxe Edition', coverUrl: PS_SRC }
    ] }) }),
    width: (src) => src === full ? 810 : 264,
    height: (src) => src === full ? 1080 : 352,
  });
  const res = await internals._hdPickCover({ title: 'Game: Deluxe Edition', icon: ICON, _coverSrc: IGDB_SRC });
  assert.equal(res.reason, 'ps-store-search');
  assert.equal(res.url, full);
  assert.equal(res.coverSrc, PS_SRC);
  assert.equal(b.network.calls.length, 1);
  assert.match(b.network.calls[0].url, /price-lookup\/api\/cover/);
  assert.ok(b.images.requests.every(r => r.src !== proxied(internals._hdSourceAt(other, 1080))));
});

test('Ч3: устаревший исходник сборника не блокирует совпадающий Double Pack', async () => {
  const doublePack = 'https://images.igdb.com/igdb/image/upload/t_cover_big/co6qsa.jpg';
  const b = sourceBrowser({ patterns: {
    [proxied(IGDB_SRC)]: makePixels({ plate: [200, 145, 45] }),
    [proxied(doublePack)]: makePixels({ noise: 1 }),
  } });
  const res = await internals._hdPickCover({
    title: 'Far Cry® 5 + Far Cry® New Dawn Complete Edition', icon: ICON, _coverSrc: IGDB_SRC,
  }, {
    search: async () => ({
      confidence: 'low', matched: 'Far Cry 5 + Far Cry: New Dawn Double Pack', cover: doublePack,
    }),
  });
  assert.equal(res.reason, 'igdb-double-pack');
  assert.equal(res.url, proxied(internals._hdSourceAt(doublePack, 't_1080p')));
  assert.equal(b.network.calls.length, 0);
});

test('Ч3: другой арт PS Store подходит только точному изданию и без ручного замка', async () => {
  const full = proxied(internals._hdSourceAt(PS_SRC, 1080));
  const patterns = {
    [proxied(IGDB_SRC)]: makePixels({ plate: [200, 145, 45] }),
    [proxied(internals._hdSourceAt(PS_SRC, 300))]: makePixels({ bg: 90 }),
  };
  let name = 'Game: Complete Edition';
  sourceBrowser({
    patterns,
    fetchHandler: () => ({ ok: true, json: async () => ({ candidates: [{ name, coverUrl: PS_SRC }] }) }),
    width: (src) => src === full ? 1024 : 264,
    height: (src) => src === full ? 1024 : 352,
  });
  const g = { title: name, icon: ICON, _coverSrc: IGDB_SRC };
  assert.equal((await internals._hdPickCover(g)).url, full);
  assert.equal((await internals._hdPickCover({ ...g, _manualIcon: true })).url, ICON);
  name = 'Game: Ultimate Edition';
  assert.equal((await internals._hdPickCover(g)).url, ICON);
});

test('Ч3: официальный арт PS Store не уменьшает исходную обложку', async () => {
  const cmp = proxied(internals._hdSourceAt(PS_SRC, 300));
  sourceBrowser({
    patterns: {
      [proxied(IGDB_SRC)]: makePixels({ plate: [200, 145, 45] }),
      [cmp]: makePixels({ bg: 90 }),
    },
    fetchHandler: () => ({ ok: true, json: async () => ({ candidates: [
      { name: 'Game: Complete Edition', coverUrl: PS_SRC },
    ] }) }),
    width: (src) => src === ICON ? 1024 : src === cmp ? 370 : 764,
    height: (src) => src === ICON ? 1024 : src === cmp ? 370 : 764,
  });
  const res = await internals._hdPickCover({ title: 'Game: Complete Edition', icon: ICON, _coverSrc: IGDB_SRC });
  assert.equal(res.source, 'icon');
  assert.equal(res.url, ICON);
});

test('Ч3: неизвестный источник _coverSrc оставляет icon без загрузок и поиска', async () => {
  const b = sourceBrowser();
  let searchCalls = 0;
  const res = await internals._hdPickCover(
    { title: 'Game', icon: ICON, _coverSrc: 'https://api.poigraem.shop/image/covers/x.jpg' },
    { search: async () => { searchCalls++; return null; } });
  assert.equal(res.reason, 'source-unknown');
  assert.equal(res.url, ICON);
  assert.equal(searchCalls, 0);
  assert.equal(b.images.requests.length, 0);
});

test('Ч3: ошибка HD из _coverSrc оставляет icon без поиска', async () => {
  const cmpRaw = IGDB_SRC;
  const fullRaw = internals._hdSourceAt(IGDB_SRC, 't_1080p');
  const fullUrl = proxied(fullRaw);
  const b = sourceBrowser({
    patterns: { [ICON]: makePixels(), [proxied(cmpRaw)]: makePixels({ noise: 1 }) },
    load: (src) => (src === fullUrl ? 'error' : 'load'),
  });
  let searchCalls = 0;
  const res = await internals._hdPickCover(
    { title: 'Game', icon: ICON, _coverSrc: IGDB_SRC },
    { search: async () => { searchCalls++; return null; } });
  assert.equal(res.reason, 'hd-load');
  assert.equal(res.source, 'icon');
  assert.equal(res.url, ICON);
  assert.equal(searchCalls, 0);
  assert.equal(b.images.requests.length, 3);
});

test('Ч3: без _coverSrc — поиск IGDB с проверкой издания N-77', async () => {
  const title = 'Battlefield 6 Game of the Year Edition';
  const b = sourceBrowser();
  const calls = [];
  const search = async (q) => {
    calls.push(q);
    if (q === 'Battlefield 6 Game of the Year Edition') {
      return { cover, confidence: 'high', matched: 'Battlefield 6' };
    }
    return { cover, confidence: 'high', matched: 'Battlefield 6: GOTY Edition' };
  };
  const res = await internals._hdPickCover({ title, icon: ICON }, { search });
  assert.equal(res.reason, 'search');
  assert.equal(res.source, 'search');
  assert.equal(res.url, HD_FROM_COVER);
  assert.ok(res.img);
  assert.deepEqual(calls, ['Battlefield 6 Game of the Year Edition', 'Battlefield 6']);
  const tries = Array.from(res.tries);
  assert.equal(tries.length, 2);
  assert.equal(tries[0].matched, 'Battlefield 6');
  assert.equal(tries[1].matched, 'Battlefield 6: GOTY Edition');
  assert.equal(b.network.calls.length, 0);
});

test('Ч3: без _coverSrc — Double Pack N-77 принимается', async () => {
  const title = 'Far Cry 5 + Far Cry New Dawn Ultimate Edition';
  sourceBrowser();
  const calls = [];
  const res = await internals._hdPickCover({ title, icon: ICON }, {
    search: async (q) => {
      calls.push(q);
      return { cover, confidence: 'low', matched: 'Far Cry 5 + Far Cry: New Dawn Double Pack' };
    },
  });
  assert.equal(res.reason, 'search');
  assert.equal(res.url, HD_FROM_COVER);
  assert.deepEqual(calls, ['Far Cry 5 Far Cry New Dawn Ultimate Edition']);
});

test('Ч3: поиск промахнулся — остаётся icon, featuredImg только без icon', async () => {
  sourceBrowser();
  const search = async () => null;
  const featured = 'https://api.poigraem.shop/image/covers/f.jpg';

  const withIcon = await internals._hdPickCover({ title: 'Game', icon: ICON, featuredImg: featured }, { search });
  assert.equal(withIcon.reason, 'search-miss');
  assert.equal(withIcon.url, ICON);

  const withoutIcon = await internals._hdPickCover({ title: 'Game', featuredImg: featured }, { search });
  assert.equal(withoutIcon.reason, 'search-miss');
  assert.equal(withoutIcon.url, featured);
});

test('Ч3: HD из поиска не доехал — фолбэк на icon', async () => {
  const b = sourceBrowser({ load: (src) => (src === HD_FROM_COVER ? 'error' : 'load') });
  const res = await internals._hdPickCover({ title: 'Game', icon: ICON }, {
    search: async () => ({ cover, confidence: 'high', matched: 'Game' }),
  });
  assert.equal(res.reason, 'hd-load');
  assert.equal(res.source, 'icon');
  assert.equal(res.url, ICON);
  assert.equal(Array.from(res.tries).length, 1);
  assert.equal(b.images.requests.length, 1);
  assert.equal(b.images.requests[0].src, HD_FROM_COVER);
});

test('Ч3: уже загруженный icon из превью не качается второй раз', async () => {
  const cmpRaw = IGDB_SRC;
  const fullRaw = internals._hdSourceAt(IGDB_SRC, 't_1080p');
  const b = sourceBrowser({ patterns: {
    [proxied(cmpRaw)]: makePixels({ noise: 1 }),
    [proxied(fullRaw)]: makePixels(),
  } });
  const iconImg = await new Promise((resolve) => {
    const img = new b.images.Image();
    img.onload = () => resolve(img);
    img.src = ICON;
  });
  const res = await internals._hdPickCover(
    { title: 'Game', icon: ICON, _coverSrc: IGDB_SRC }, { iconImg });
  assert.equal(res.reason, 'source');
  assert.equal(b.images.requests.filter((r) => r.src === ICON).length, 1);
  assert.deepEqual(b.images.requests.map((r) => r.src), [ICON, proxied(cmpRaw), proxied(fullRaw)]);
});

test('Ч7: _hdCoverUrl тоже использует включённые проверки N-77', async () => {
  const title = 'Battlefield 6 Game of the Year Edition';
  installBrowser({ fetchHandler: () => ({
    status: 200,
    json: async () => ({ cover, confidence: 'high', matched: 'Battlefield 6' }),
  }) });
  const url = await internals._hdCoverUrl(title);
  assert.equal(url, null);
});


// ── Ч4: хранилище ручного выбора обложки ────────────────────
// Сохранённый выбор игры (ключ _gameMatchKey) идёт выше автоподбора; HTTP(S) хранится ровно
// как URL пикера, data: ужимается в JPEG; неудачная запись/чтение не затирают прежнюю запись.

function captureToasts() {
  evaluate(`globalThis.__toastLog=[]; globalThis.showToast=function(m){ globalThis.__toastLog.push(String(m)); };`);
  return {
    all: () => Array.from(evaluate('globalThis.__toastLog')),
    last: () => evaluate('globalThis.__toastLog.length ? globalThis.__toastLog[globalThis.__toastLog.length-1] : ""'),
  };
}

const BF6 = { id: 1, title: 'Battlefield 6', _platform: 'PS5' };
const choiceStoreKey = (g) => internals.COVER_CHOICE_PREFIX + internals._gameMatchKey(g);

test('Ч4: сохранённая обложка завершает выбор без автоподбора', async () => {
  const SAVED = 'https://api.poigraem.shop/image/covers/manual-bf6.jpg';
  const b = installBrowser({
    storageData: { [choiceStoreKey(BF6)]: JSON.stringify({ url: SAVED, ts: 1 }) },
    imageOptions: { load: (src) => (src === SAVED ? 'load' : 'error') },
  });
  let searchCalls = 0;
  const res = await internals._hdPickCover(
    { ...BF6, icon: ICON, _coverSrc: IGDB_SRC },
    { search: async () => { searchCalls++; return null; } });
  assert.equal(res.reason, 'saved');
  assert.equal(res.source, 'saved');
  assert.equal(res.url, SAVED);
  assert.ok(res.img);
  assert.equal(res.savedKey, internals._gameMatchKey(BF6));
  assert.equal(searchCalls, 0);
  assert.equal(b.network.calls.length, 0);
  assert.equal(b.images.requests.length, 1);
  assert.equal(b.images.requests[0].src, SAVED);
});

test('Ч4: HTTP(S) хранится ровно в виде URL пикера', async () => {
  installBrowser({});
  const url = 'https://images.igdb.com/igdb/image/upload/t_1080p/co1.jpg';
  const saved = await internals._coverChoiceSet(BF6, url);
  assert.equal(saved.ok, true);
  assert.equal(saved.url, url);
  assert.equal(internals._coverChoiceGet(BF6).url, url);
  const raw = JSON.parse(evaluate(`localStorage.getItem(${JSON.stringify(choiceStoreKey(BF6))})`));
  assert.equal(raw.url, url);
});

const opaquePixels = (canvas, x, y, w, h) => new vmTypedArrays.Uint8ClampedArray(w * h * 4).fill(255);

test('Ч4: прозрачный PNG хранится как PNG, а не чёрный JPEG (ревью 07.12)', async () => {
  const canvases = createCanvases(); // пиксели по умолчанию нулевые: альфа 0
  installBrowser({ canvases, imageOptions: { load: () => 'load', width: 400, height: 600 } });
  const g = { id: 2, title: 'Alpha', _platform: 'PS5' };
  const saved = await internals._coverChoiceSet(g, 'data:image/png;base64,AAAA');
  assert.equal(saved.ok, true);
  assert.ok(String(saved.url).startsWith('data:image/png'), saved.url);
});

test('Ч4: единичные сглаженные пиксели не делают фото PNG (порог доли прозрачности)', async () => {
  const edge = (canvas, x, y, w, h) => {
    const d = new vmTypedArrays.Uint8ClampedArray(w * h * 4).fill(255);
    d[3] = 0; // один прозрачный пиксель из тысяч
    return d;
  };
  const canvases = createCanvases({ pixels: edge });
  installBrowser({ canvases, imageOptions: { load: () => 'load', width: 400, height: 600 } });
  const saved = await internals._coverChoiceSet({ id: 3, title: 'Edge', _platform: 'PS5' }, 'data:image/png;base64,AAAA');
  assert.equal(saved.ok, true);
  assert.ok(String(saved.url).startsWith('data:image/jpeg'), saved.url);
});

test('Ч4: data: ужимается в JPEG до 1080px без апскейла', async () => {
  const canvases = createCanvases({ pixels: opaquePixels });
  installBrowser({ canvases, imageOptions: { load: () => 'load', width: 2000, height: 3000 } });
  const g = { id: 1, title: 'Game', _platform: 'PS5' };
  const big = await internals._coverChoiceSet(g, 'data:image/png;base64,AAAA');
  assert.equal(big.ok, true);
  assert.ok(String(big.url).startsWith('data:image/jpeg'));
  assert.equal(canvases.created[0].width, 720);
  assert.equal(canvases.created[0].height, 1080);
  assert.equal(internals._coverChoiceGet(g).url, big.url);

  const small = createCanvases();
  installBrowser({ canvases: small, imageOptions: { load: () => 'load', width: 800, height: 600 } });
  await internals._coverChoiceSet(g, 'data:image/png;base64,BBBB');
  assert.equal(small.created[0].width, 800);
  assert.equal(small.created[0].height, 600);
});

test('Ч4: новый id берёт ту же запись, другая платформа — нет', async () => {
  const SAVED = 'https://api.poigraem.shop/image/covers/x.jpg';
  installBrowser({});
  await internals._coverChoiceSet(BF6, SAVED);
  assert.equal(internals._coverChoiceGet({ id: 909, title: 'Battlefield 6', _platform: 'PS5' }).url, SAVED);
  assert.equal(internals._coverChoiceGet({ id: 909, title: 'Battlefield 6', _platform: 'PS4' }), null);
  assert.equal(internals._coverChoiceGet({ id: 909, title: 'Battlefield 6' }), null);
});

test('Ч4: сброс удаляет запись только одной игры', async () => {
  installBrowser({});
  const farCry = { id: 2, title: 'Far Cry 5', _platform: 'PS5' };
  await internals._coverChoiceSet(BF6, 'https://api.poigraem.shop/a.jpg');
  await internals._coverChoiceSet(farCry, 'https://api.poigraem.shop/b.jpg');
  assert.equal(internals._coverChoiceClear(BF6), true);
  assert.equal(internals._coverChoiceGet(BF6), null);
  assert.equal(internals._coverChoiceGet(farCry).url, 'https://api.poigraem.shop/b.jpg');
});

test('Ч4: свой товар в хранилище не пишется', async () => {
  installBrowser({});
  const custom = { id: null, title: 'Свой товар', _custom: true };
  const res = await internals._coverChoiceSet(custom, 'https://api.poigraem.shop/c.jpg');
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'key');
  assert.equal(internals._coverChoiceGet(custom), null);
});

test('Ч4: отказ хранилища не затирает прежнюю запись и говорит тостом', async () => {
  const storage = createStorage(
    { [choiceStoreKey(BF6)]: JSON.stringify({ url: 'https://api.poigraem.shop/old.jpg', ts: 1 }) },
    { failWrites: true },
  );
  installBrowser({ storage });
  const toasts = captureToasts();
  const res = await internals._coverChoiceSet(BF6, 'https://api.poigraem.shop/new.jpg');
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'storage');
  assert.equal(internals._coverChoiceGet(BF6).url, 'https://api.poigraem.shop/old.jpg');
  assert.equal(toasts.all().length, 1);
  assert.match(toasts.last(), /сохранить/i);
});

test('Ч4: битая сохранённая ссылка — тост, автоподбор и запись сохранена', async () => {
  const BAD = 'https://api.poigraem.shop/image/covers/gone.jpg';
  const cmpRaw = IGDB_SRC;
  const fullRaw = internals._hdSourceAt(IGDB_SRC, 't_1080p');
  const g = { ...BF6, icon: ICON, _coverSrc: IGDB_SRC };
  sourceBrowser({
    patterns: {
      [ICON]: makePixels(),
      [proxied(cmpRaw)]: makePixels({ noise: 1 }),
      [proxied(fullRaw)]: makePixels(),
    },
    load: (src) => (src === BAD ? 'error' : 'load'),
    storageData: { [choiceStoreKey(BF6)]: JSON.stringify({ url: BAD, ts: 1 }) },
  });
  const toasts = captureToasts();
  const res = await internals._hdPickCover(g, {});
  assert.equal(res.reason, 'source');
  assert.equal(res.source, 'source');
  assert.equal(res.savedFailed, true);
  assert.equal(internals._coverChoiceGet(BF6).url, BAD);
  assert.equal(toasts.all().length, 1);
  assert.match(toasts.last(), /Battlefield 6/);
});

test('Ч4: запись переживает повторное чтение и «перезагрузку»', async () => {
  const storage = createStorage();
  installBrowser({ storage });
  await internals._coverChoiceSet(BF6, 'https://api.poigraem.shop/keep.jpg');
  assert.equal(internals._coverChoiceGet(BF6).url, 'https://api.poigraem.shop/keep.jpg');
  installBrowser({ storage });
  assert.equal(internals._coverChoiceGet(BF6).url, 'https://api.poigraem.shop/keep.jpg');
  assert.equal(internals._coverChoiceHas(BF6), true);
});

test('Ч4: saved:false (аудит) не читает ручной выбор', async () => {
  const SAVED = 'https://api.poigraem.shop/image/covers/saved.jpg';
  installBrowser({
    storageData: { [choiceStoreKey(BF6)]: JSON.stringify({ url: SAVED, ts: 1 }) },
    fetchHandler: () => ({ status: 200, json: async () => ({ cover, confidence: 'high', matched: 'Battlefield 6' }) }),
  });
  const res = await internals._hdPickCover({ ...BF6, icon: ICON }, { saved: false });
  assert.equal(res.reason, 'search');
  assert.notEqual(res.url, SAVED);
});


// ── Ч5: подключение общего выбора в коллаж и сторис ─────────
// Слот несёт исходные данные обложки и устойчивый ключ, а не индекс/подпись в кадре.
// Поздний ответ HD привязан к слоту (_uid) и версии (_ver): перестановка находит ту же
// игру, а ручная замена/очистка/переоткрытие отменяет устаревший ответ.

const STORY_KEY = internals._gameMatchKey(BF6);

function storySlot(over = {}) {
  return {
    id: BF6.id,
    _gameUrl: 'https://poigraem.shop/?game=1',
    _mk: STORY_KEY,
    title: 'Battlefield 6',
    plat: '',
    priceRUB: 4990,
    discount: 0,
    description: '',
    imgUrl: ICON,
    imgEl: null,
    transform: { ox: 0, oy: 0, scale: 1 },
    bg: 'image',
    bgColor: '#1a1a2e',
    custom: false,
    _cover: { icon: ICON, featured: '', coverSrc: '', title: 'Battlefield 6', matchKey: STORY_KEY, platform: 'PS5', key: '' },
    ...over,
  };
}

function collageSlot(over = {}) {
  const slot = storySlot(over);
  slot.img = slot.imgUrl;
  delete slot.imgUrl;
  delete slot.bg;
  delete slot.bgColor;
  delete slot.description;
  delete slot._mk;
  delete slot._gameUrl;
  return slot;
}

function setStorySlots(list) {
  evaluate(`_stG = ${JSON.stringify(list)}; _stG.forEach(g => { _covInitSlot(g); _covIconDone(g); });`);
}

function setCollageSlots(list) {
  evaluate(`collageCovers = ${JSON.stringify(list)}; collageCovers.forEach(c => { _covInitSlot(c); _covIconDone(c); });`);
}

function stubUi() {
  evaluate(`globalThis.__uiOriginals = { renderCollageSlots, previewCollage, _stRedrawCurrent, _stBuildGameList, _closePicker };
    renderCollageSlots = () => { globalThis.__renderCount = (globalThis.__renderCount || 0) + 1; };
    previewCollage = () => {};
    _stRedrawCurrent = () => {};
    _stBuildGameList = () => {};
    _closePicker = () => {};`);
}

function restoreUi() {
  evaluate(`Object.assign(globalThis, globalThis.__uiOriginals); delete globalThis.__uiOriginals;`);
}

async function waitFor(predicate, timeout = 300) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeout) throw new Error('waitFor timeout');
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

test('Ч5: сторис начинает с сохранённого выбора, без поиска IGDB', async () => {
  const SAVED = 'https://api.poigraem.shop/image/covers/saved-bf6.jpg';
  const b = installBrowser({
    storageData: { [choiceStoreKey(BF6)]: JSON.stringify({ url: SAVED, ts: 1 }) },
    imageOptions: { load: (src) => (src === SAVED ? 'load' : 'error') },
  });
  stubUi();
  try {
    setStorySlots([storySlot()]);
    await internals._stUpgradeSlotHD(0);
    assert.equal(evaluate('_stG[0].imgUrl'), SAVED);
    assert.ok(evaluate('!!_stG[0].imgEl'));
    assert.equal(b.network.calls.length, 0);
    assert.equal(b.images.requests.length, 1);
    assert.equal(b.images.requests[0].src, SAVED);
  } finally {
    restoreUi();
  }
});

test('Ч5: сторис сравнивает icon с точным IGDB-адресом магазина перед загрузкой HD', async () => {
  const cmpRaw = IGDB_SRC;
  const fullRaw = internals._hdSourceAt(IGDB_SRC, 't_1080p');
  const b = sourceBrowser({ patterns: {
    [ICON]: makePixels(),
    [proxied(cmpRaw)]: makePixels({ noise: 1 }),
    [proxied(internals._hdSourceAt(IGDB_SRC, 't_cover_small'))]: makePixels({ plate: [201, 162, 39] }),
    [proxied(fullRaw)]: makePixels(),
  } });
  stubUi();
  try {
    setStorySlots([storySlot({ _cover: { ...storySlot()._cover, coverSrc: IGDB_SRC } })]);
    await internals._stUpgradeSlotHD(0);
    assert.equal(evaluate('_stG[0].imgUrl'), proxied(fullRaw));
    assert.ok(evaluate('!!_stG[0].imgEl'));
    assert.deepEqual(b.images.requests.map((r) => r.src), [ICON, proxied(cmpRaw), proxied(fullRaw)]);
  } finally {
    restoreUi();
  }
});

test('Сторис: устаревший источник NFS Deluxe заменяется только той же обложкой PS Store', async () => {
  const oldSrc = 'https://images.igdb.com/igdb/image/upload/t_cover_big/coamhs.jpg';
  const psSrc = 'https://image.api.playstation.com/cdn/EP0006/CUSA01866_00/HGC5Mv190QypRgFuPeUpRLhqsLwW08YF.png';
  const psCompare = proxied(psSrc + '?w=300');
  const psHd = proxied(psSrc + '?w=1080');
  const title = 'Need for Speed™ Deluxe Edition';
  for (const [psPattern, expectedUrl] of [
    [makePixels({ noise: 1 }), psHd],
    [makePixels({ plate: [201, 162, 39] }), ICON],
  ]) {
    const b = sourceBrowser({ patterns: {
      [ICON]: makePixels(),
      [proxied(oldSrc)]: makePixels({ plate: [201, 162, 39] }),
      [psCompare]: psPattern,
      [psHd]: makePixels(),
    }, load: (url) => url === proxied(oldSrc) && expectedUrl === psHd ? 'error' : 'load' });
    stubUi();
    try {
      setStorySlots([storySlot({ title, _cover: { ...storySlot()._cover, title, coverSrc: oldSrc } })]);
      await internals._stUpgradeSlotHD(0);
      assert.equal(evaluate('_stG[0].imgUrl'), expectedUrl);
      const expected = expectedUrl === psHd
        ? [ICON, psCompare, psHd]
        : [ICON, psCompare, ICON, proxied(oldSrc)];
      assert.deepEqual(b.images.requests.map(r => r.src), expected);
    } finally {
      restoreUi();
    }
  }
});

test('Ч5: перестановка сторис не отдаёт поздний HD чужому слоту, ключ не меняется', async () => {
  const SECOND_ICON = 'https://api.poigraem.shop/image/covers/far-cry.jpg';
  const b = installBrowser({ imageOptions: { load: () => 'load' } });
  stubUi();
  evaluate(`globalThis.__pickOriginal = _hdPickCover; globalThis.__pickCalls = [];
    _hdPickCover = function(g, o) { globalThis.__pickCalls.push(o && o.title); return new Promise(res => { globalThis.__pickResolve = res; }); };`);
  try {
    const first = storySlot();
    const second = storySlot({ id: 2, title: 'Far Cry 5', imgUrl: SECOND_ICON,
      _cover: { icon: SECOND_ICON, featured: '', coverSrc: '', title: 'Far Cry 5', matchKey: 'far cry 5|PS5', platform: 'PS5', key: '' } });
    setStorySlots([first, second]);
    const pending = internals._stUpgradeSlotHD(0);
    await waitFor(() => evaluate('globalThis.__pickCalls.length') > 0);
    assert.equal(evaluate("globalThis.__pickCalls[0]"), 'Battlefield 6');

    evaluate('[_stG[0], _stG[1]] = [_stG[1], _stG[0]]');
    assert.equal(evaluate('_stG[1]._cover.matchKey'), STORY_KEY);
    assert.equal(evaluate('_stG[0]._cover.matchKey'), 'far cry 5|PS5');

    evaluate("globalThis.__pickResolve({ url: 'https://cdn.test/hd-bf6.jpg', img: {}, source: 'search', reason: 'search' })");
    await pending;

    assert.equal(evaluate('_stG[1].imgUrl'), 'https://cdn.test/hd-bf6.jpg');
    assert.equal(evaluate('_stG[0].imgUrl'), SECOND_ICON);
    assert.equal(b.network.calls.length, 0);
  } finally {
    evaluate('_hdPickCover = globalThis.__pickOriginal; delete globalThis.__pickOriginal; delete globalThis.__pickResolve;');
    restoreUi();
  }
});

test('Ч5: ручная замена во время HD побеждает поздний ответ', async () => {
  const MANUAL = 'https://api.poigraem.shop/image/covers/manual.jpg';
  installBrowser({ imageOptions: { load: () => 'load' } });
  stubUi();
  evaluate(`globalThis.__pickOriginal = _hdPickCover;
    _hdPickCover = function() { return new Promise(res => { globalThis.__pickResolve = res; }); };`);
  try {
    setStorySlots([storySlot()]);
    const pending = internals._stUpgradeSlotHD(0);
    await waitFor(() => typeof evaluate('globalThis.__pickResolve') === 'function');

    evaluate(`_pickerTarget = 'story'; _pickerSlot = 0; _pickerTitle = 'Battlefield 6'; _pickerSource = 'store';
      _pickerApply(${JSON.stringify(MANUAL)});`);
    assert.equal(evaluate('_stG[0].imgUrl'), MANUAL);
    assert.equal(evaluate('_stG[0]._replaced'), true);

    const before = evaluate('_stG[0]._ver');
    evaluate("globalThis.__pickResolve({ url: 'https://cdn.test/hd-old.jpg', img: {}, source: 'search', reason: 'search' })");
    await pending;

    assert.equal(evaluate('_stG[0].imgUrl'), MANUAL);
    assert.equal(evaluate('_stG[0]._ver'), before);
  } finally {
    evaluate('_hdPickCover = globalThis.__pickOriginal; delete globalThis.__pickOriginal; delete globalThis.__pickResolve;');
    restoreUi();
  }
});

test('Ч5: ручной замок из обновлённого каталога отменяет ожидающий HD', async () => {
  installBrowser();
  stubUi();
  evaluate(`globalThis.__pickOriginal = _hdPickCover;
    _hdPickCover = function() { return new Promise(res => { globalThis.__pickResolve = res; }); };`);
  try {
    setStorySlots([storySlot()]);
    const pending = internals._stUpgradeSlotHD(0);
    await waitFor(() => typeof evaluate('globalThis.__pickResolve') === 'function');
    await withGames([{ ...BF6, icon: ICON, _manualIcon: true }], () => evaluate('_stRelinkSlots()'));
    assert.equal(evaluate('_stG[0]._cover.manualIcon'), true);
    evaluate("__pickResolve({ url: 'https://cdn.test/hd-old.jpg', img: {} })");
    await pending;
    assert.equal(evaluate('_stG[0].imgUrl'), ICON);
  } finally {
    evaluate('_hdPickCover = globalThis.__pickOriginal; delete globalThis.__pickOriginal; delete globalThis.__pickResolve;');
    restoreUi();
  }
});

test('Ч5: закрытие/переоткрытие окна отменяет поздний ответ', async () => {
  installBrowser({ imageOptions: { load: () => 'load' } });
  stubUi();
  evaluate(`globalThis.__pickOriginal = _hdPickCover;
    _hdPickCover = function() { return new Promise(res => { globalThis.__pickResolve = res; }); };`);
  try {
    setStorySlots([storySlot()]);
    const pending = internals._stUpgradeSlotHD(0);
    await waitFor(() => typeof evaluate('globalThis.__pickResolve') === 'function');
    evaluate('_stG = []');
    evaluate("globalThis.__pickResolve({ url: 'https://cdn.test/hd-old.jpg', img: {}, source: 'search', reason: 'search' })");
    await pending;
    assert.equal(evaluate('_stG.length'), 0);
  } finally {
    evaluate('_hdPickCover = globalThis.__pickOriginal; delete globalThis.__pickOriginal; delete globalThis.__pickResolve;');
    restoreUi();
  }
});

test('Ч5: коллаж начинает с сохранённого выбора', async () => {
  const SAVED = 'https://api.poigraem.shop/image/covers/collage-saved.jpg';
  const b = installBrowser({
    storageData: { [choiceStoreKey(BF6)]: JSON.stringify({ url: SAVED, ts: 1 }) },
    imageOptions: { load: (src) => (src === SAVED ? 'load' : 'error') },
  });
  stubUi();
  try {
    setCollageSlots([collageSlot()]);
    await evaluate('_collageUpgradeSlot(collageCovers[0])');
    assert.equal(evaluate('collageCovers[0].img'), SAVED);
    assert.ok(evaluate('!!collageCovers[0].imgEl'));
    assert.equal(b.network.calls.length, 0);
    assert.equal(b.images.requests.length, 1);
  } finally {
    restoreUi();
  }
});

test('Ч5: очистка/замена слота коллажа отменяет поздний ответ', async () => {
  installBrowser({ imageOptions: { load: () => 'load' } });
  stubUi();
  evaluate(`globalThis.__pickOriginal = _hdPickCover;
    _hdPickCover = function() { return new Promise(res => { globalThis.__pickResolve = res; }); };`);
  try {
    setCollageSlots([collageSlot()]);
    const pending = evaluate('_collageUpgradeSlot(collageCovers[0])');
    await waitFor(() => typeof evaluate('globalThis.__pickResolve') === 'function');
    evaluate('_covBump(collageCovers[0]); collageCovers[0].img = null; collageCovers[0].imgEl = null;');
    evaluate("globalThis.__pickResolve({ url: 'https://cdn.test/hd-old.jpg', img: {}, source: 'search', reason: 'search' })");
    await pending;
    assert.equal(evaluate('collageCovers[0].img'), null);
    assert.equal(evaluate('collageCovers[0].imgEl'), null);
  } finally {
    evaluate('_hdPickCover = globalThis.__pickOriginal; delete globalThis.__pickOriginal; delete globalThis.__pickResolve;');
    restoreUi();
  }
});

test('Ч5: поздний onload обычной картинки не трогает слот с той же ссылкой после замены', async () => {
  const b = installBrowser({ imageOptions: { load: () => 'manual' } });
  stubUi();
  try {
    setCollageSlots([collageSlot()]);
    evaluate(`globalThis.__imgCb = 0; loadImgEl(0, ${JSON.stringify(ICON)}, () => { globalThis.__imgCb++; });`);
    assert.equal(b.images.requests.length, 1);
    const request = b.images.requests[0];

    evaluate('_covBump(collageCovers[0]); collageCovers[0].imgEl = null;');
    request.width = request.naturalWidth = 300;
    request.height = request.naturalHeight = 400;
    if (request.onload) request.onload();

    assert.equal(evaluate('collageCovers[0].imgEl'), null);
    assert.equal(evaluate('globalThis.__imgCb'), 1);
  } finally {
    restoreUi();
  }
});

test('Ч5: файл пикера применяется к исходной игре после перестановки, но не после замены', async () => {
  installBrowser({ imageOptions: { load: () => 'load' } });
  stubUi();
  try {
    setStorySlots([storySlot(), storySlot({ id: 2, title: 'Far Cry 5', imgUrl: 'https://api.poigraem.shop/image/covers/fc.jpg',
      _cover: { icon: 'https://api.poigraem.shop/image/covers/fc.jpg', featured: '', coverSrc: '', title: 'Far Cry 5', matchKey: 'far cry 5|PS5', platform: 'PS5', key: '' } })]);

    const MANUAL = 'https://api.poigraem.shop/image/covers/file-a.jpg';
    evaluate(`globalThis.__anchor = { target: 'story', slotObj: _stG[0], ver: _stG[0]._ver || 0, title: _stG[0].title };
      [_stG[0], _stG[1]] = [_stG[1], _stG[0]];
      _pickerTarget = 'story'; _pickerSlot = 0;
      _pickerApply(${JSON.stringify(MANUAL)}, globalThis.__anchor);`);
    assert.equal(evaluate('_stG[1].imgUrl'), MANUAL);
    assert.equal(evaluate('_stG[0]._replaced'), undefined);

    const ANOTHER = 'https://api.poigraem.shop/image/covers/file-b.jpg';
    evaluate(`_pickerApply(${JSON.stringify(ANOTHER)}, globalThis.__anchor);`);
    assert.equal(evaluate('_stG[1].imgUrl'), MANUAL);

    const KEPT = 'https://api.poigraem.shop/image/covers/file-c.jpg';
    evaluate(`globalThis.__anchor2 = { target: 'story', slotObj: _stG[1], ver: _stG[1]._ver || 0, title: _stG[1].title };
      _covBump(_stG[1]);
      _pickerApply(${JSON.stringify(KEPT)}, globalThis.__anchor2);`);
    assert.equal(evaluate('_stG[1].imgUrl'), MANUAL);
  } finally {
    restoreUi();
  }
});

// ── Ч7: пакет сторис и включение проверок N-77 ──────────────
// Пакет читает сохранённый выбор по тому же ключу, что коллаж и сторис, и продолжает
// обработку следующих игр после сбоя (битая сохранённая ссылка → тост → автоподбор).

function stubBatchUi() {
  evaluate(`globalThis.__batchUi = {
      createElement: document.createElement, render: _stRenderTemplate,
      qrEnsure: _stQrEnsure, qrMissing: _stQrMissing, redraw: _stRedrawCurrent, toast: showToast
    };
    globalThis.__batchSeen = []; globalThis.__batchClicks = 0; globalThis.__batchToasts = [];
    _stMode = 'templates';
    document.createElement = function(tag) {
      if (tag === 'a') return { click() { globalThis.__batchClicks += 1; } };
      return globalThis.__batchUi.createElement.call(document, tag);
    };
    _stRenderTemplate = function() {
      globalThis.__batchSeen.push(_stG.map((e) => ({ title: e.title, imgUrl: e.imgUrl })));
    };
    _stQrEnsure = async function() {};
    _stQrMissing = function() { return 0; };
    _stRedrawCurrent = function() {};
    showToast = function(m) { globalThis.__batchToasts.push(String(m)); };`);
}

function restoreBatchUi() {
  evaluate(`document.createElement = globalThis.__batchUi.createElement;
    _stRenderTemplate = globalThis.__batchUi.render; _stQrEnsure = globalThis.__batchUi.qrEnsure;
    _stQrMissing = globalThis.__batchUi.qrMissing; _stRedrawCurrent = globalThis.__batchUi.redraw;
    showToast = globalThis.__batchUi.toast; delete globalThis.__batchUi;`);
}

test('Скачивание сторис ждёт HD слота, вынесенного на первое место во время подготовки', async () => {
  const b = installBrowser();
  b.document._elements.set('story-modal', { classList: { contains: () => true } });
  stubUi();
  stubBatchUi();
  evaluate(`globalThis.__pickOriginal = _hdPickCover; globalThis.__pendingCovers = {};
    _stGameCount = 1;
    _hdPickCover = (g, o) => new Promise(resolve => { __pendingCovers[o.title] = resolve; });`);
  try {
    setStorySlots([storySlot(), storySlot({ title: 'Far Cry 5', _cover: { icon: ICON, title: 'Far Cry 5' } })]);
    const exportPending = evaluate('downloadStory()');
    await waitFor(() => evaluate('Boolean(__pendingCovers["Battlefield 6"])'));
    evaluate(`[_stG[0], _stG[1]] = [_stG[1], _stG[0]];
      __pendingCovers["Battlefield 6"]({ url: 'https://cdn.test/hd-bf6.jpg', img: {} });`);
    await waitFor(() => evaluate('Boolean(__pendingCovers["Far Cry 5"])'));
    assert.equal(evaluate('__batchClicks'), 0);
    const hd = 'https://cdn.test/hd-fc5.jpg';
    evaluate(`__pendingCovers["Far Cry 5"]({ url: ${JSON.stringify(hd)},
      img: { src: ${JSON.stringify(hd)}, naturalWidth: 810, naturalHeight: 1080 } });`);
    await exportPending;
    assert.equal(evaluate('__batchClicks'), 1);
    assert.equal(evaluate('__batchSeen[0][0].imgUrl'), hd);
  } finally {
    evaluate('_hdPickCover = globalThis.__pickOriginal; delete globalThis.__pickOriginal; delete globalThis.__pendingCovers;');
    restoreBatchUi();
    restoreUi();
  }
});

test('Ч7: пакет сторис читает сохранённую ссылку и продолжает после сбоя', async () => {
  const BAD = 'https://api.poigraem.shop/image/covers/broken-bf6.jpg';
  const FC_SAVED = 'https://api.poigraem.shop/image/covers/saved-fc.jpg';
  const FC_ICON = 'https://api.poigraem.shop/image/covers/fc.jpg';
  const fc = { id: 2, title: 'Far Cry 5', _platform: 'PS5' };
  const b = installBrowser({
    storageData: {
      [choiceStoreKey(BF6)]: JSON.stringify({ url: BAD, ts: 1 }),
      [choiceStoreKey(fc)]: JSON.stringify({ url: FC_SAVED, ts: 1 }),
    },
    imageOptions: { load: (src) => (src === BAD ? 'error' : 'load') },
  });
  stubBatchUi();
  const batchGames = [
    { id: 1, title: 'Battlefield 6', _platform: 'PS5', _sel: true, priceRUB: 4990, icon: ICON,
      _coverSrc: 'https://api.poigraem.shop/image/covers/unknown.jpg', _custom: false },
    { id: 2, title: 'Far Cry 5', _platform: 'PS5', _sel: true, priceRUB: 3990, icon: FC_ICON,
      _coverSrc: '', _custom: false },
  ];
  evaluate(`globalThis.__oldGames = games; games = ${JSON.stringify(batchGames)};`);
  try {
    await internals.downloadStoryBatch();
    const seen = evaluate('globalThis.__batchSeen');
    assert.equal(seen.length, 2, 'обе игры прошли рендер');
    assert.equal(seen[0][0].imgUrl, ICON, 'битая сохранённая — автоподбор icon');
    assert.equal(seen[1][0].imgUrl, FC_SAVED, 'вторая игра взяла сохранённую ссылку');
    assert.equal(evaluate('globalThis.__batchClicks'), 2);
    assert.equal(b.network.calls.length, 0, 'IGDB не дёргался');
    assert.ok(evaluate('globalThis.__batchToasts.some((m) => /Сохранённая обложка/.test(m))'),
      'о битой сохранённой ссылке сказано тостом');
    assert.ok(b.images.requests.some((r) => r.src === FC_SAVED));
  } finally {
    evaluate('games = globalThis.__oldGames; delete globalThis.__oldGames;');
    restoreBatchUi();
  }
});


// ── Ч6: запоминание и сброс из пикера ───────────────────────
// Выбор из пикера сохраняется в Ч4 после успешной загрузки; последняя замена побеждает,
// сброс во время незавершённого JPEG-кодирования отменяет запись, а отказ хранилища
// оставляет выбранную картинку в текущем слоте.

test('Ч6: две быстрые замены — в хранилище остаётся последняя', async () => {
  const b = installBrowser({ imageOptions: { load: () => 'manual' } });
  stubUi();
  try {
    setStorySlots([storySlot()]);
    evaluate(`_pickerTarget = 'story'; _pickerSlot = 0; _pickerSlotObj = _stG[0]; _pickerSource = 'store'; _pickerTitle = 'Battlefield 6';`);
    const A = 'https://api.poigraem.shop/image/covers/pick-a.jpg';
    const B = 'https://api.poigraem.shop/image/covers/pick-b.jpg';
    evaluate(`_pickerApply(${JSON.stringify(A)});`);
    const reqA = b.images.requests[b.images.requests.length - 1];
    evaluate(`_pickerApply(${JSON.stringify(B)});`);
    const reqB = b.images.requests[b.images.requests.length - 1];
    assert.notEqual(reqA, reqB);

    reqB.width = reqB.naturalWidth = 300; reqB.height = reqB.naturalHeight = 400;
    reqB.onload();
    reqA.width = reqA.naturalWidth = 300; reqA.height = reqA.naturalHeight = 400;
    reqA.onload();

    await waitFor(() => internals._coverChoiceGet(BF6) != null);
    assert.equal(internals._coverChoiceGet(BF6).url, B);
    assert.equal(evaluate('_stG[0].imgUrl'), B);
  } finally {
    restoreUi();
  }
});

test('Ч6: сброс во время незавершённого сохранения отменяет запись', async () => {
  let dataLoads = 0;
  const b = installBrowser({
    canvases: createCanvases(),
    imageOptions: {
      load: (src) => {
        if (String(src).startsWith('data:')) { dataLoads++; return dataLoads === 1 ? 'load' : 'manual'; }
        return 'load';
      },
      width: 2000,
      height: 3000,
    },
  });
  stubUi();
  evaluate(`globalThis.__stLoadImgs = _stLoadImgs; globalThis.__stUp = _stUpgradeSlotHD;
    _stLoadImgs = () => {}; _stUpgradeSlotHD = () => {};`);
  try {
    setStorySlots([storySlot()]);
    evaluate(`_pickerTarget = 'story'; _pickerSlot = 0; _pickerSlotObj = _stG[0]; _pickerSource = 'file'; _pickerTitle = 'Battlefield 6';`);
    evaluate(`_pickerApply('data:image/png;base64,AAAA');`);
    await waitFor(() => b.images.requests.length >= 2);

    evaluate('_pickerResetChoice();');
    const decode = b.images.requests[1];
    decode.width = decode.naturalWidth = 2000;
    decode.height = decode.naturalHeight = 3000;
    decode.onload();
    await new Promise((resolve) => setTimeout(resolve, 10));

    assert.equal(internals._coverChoiceGet(BF6), null);
  } finally {
    evaluate('_stLoadImgs = globalThis.__stLoadImgs; _stUpgradeSlotHD = globalThis.__stUp; delete globalThis.__stLoadImgs; delete globalThis.__stUp;');
    restoreUi();
  }
});

test('Ч6: отказ записи — тост, выбранная обложка остаётся в слоте', async () => {
  const storage = createStorage({}, { failWrites: true });
  installBrowser({ storage, imageOptions: { load: () => 'load' } });
  stubUi();
  const toasts = captureToasts();
  try {
    setStorySlots([storySlot()]);
    evaluate(`_pickerTarget = 'story'; _pickerSlot = 0; _pickerSlotObj = _stG[0]; _pickerSource = 'igdb'; _pickerTitle = 'Battlefield 6';`);
    const URL_ = 'https://images.igdb.com/igdb/image/upload/t_1080p/co1.jpg';
    evaluate(`_pickerApply(${JSON.stringify(URL_)});`);
    await waitFor(() => toasts.all().length > 0);

    assert.equal(evaluate('_stG[0].imgUrl'), URL_);
    assert.equal(evaluate('_stG[0]._replaced'), true);
    assert.match(toasts.last(), /сохранить/i);
    assert.equal(internals._coverChoiceGet(BF6), null);
  } finally {
    restoreUi();
  }
});

test('Ч6: сброс убирает запись только этой игры и снимает ручную защиту', async () => {
  const SAVED = 'https://api.poigraem.shop/image/covers/bf6-saved.jpg';
  const OTHER = 'https://api.poigraem.shop/image/covers/fc-saved.jpg';
  const farCry = { id: 2, title: 'Far Cry 5', _platform: 'PS5' };
  installBrowser({
    storageData: {
      [choiceStoreKey(BF6)]: JSON.stringify({ url: SAVED, ts: 1 }),
      [choiceStoreKey(farCry)]: JSON.stringify({ url: OTHER, ts: 1 }),
    },
    imageOptions: { load: () => 'load' },
  });
  stubUi();
  evaluate(`globalThis.__stLoadImgs = _stLoadImgs; globalThis.__stUp = _stUpgradeSlotHD; globalThis.__stUpCalls = 0;
    _stLoadImgs = () => {}; _stUpgradeSlotHD = () => { globalThis.__stUpCalls++; };`);
  try {
    setStorySlots([storySlot({ _replaced: true })]);
    evaluate(`_pickerTarget = 'story'; _pickerSlot = 0; _pickerSlotObj = _stG[0];`);
    evaluate('_pickerResetChoice();');

    assert.equal(internals._coverChoiceGet(BF6), null);
    assert.equal(internals._coverChoiceGet(farCry).url, OTHER);
    assert.equal(evaluate('_stG[0]._replaced'), false);
    assert.equal(evaluate('globalThis.__stUpCalls'), 1);
  } finally {
    evaluate('_stLoadImgs = globalThis.__stLoadImgs; _stUpgradeSlotHD = globalThis.__stUp; delete globalThis.__stLoadImgs; delete globalThis.__stUp; delete globalThis.__stUpCalls;');
    restoreUi();
  }
});


test('N-189: перетаскивание во время кодирования отменяет позднюю запись', async () => {
  let dataLoads = 0;
  const b = installBrowser({
    canvases: createCanvases({ pixels: opaquePixels }),
    imageOptions: {
      load: (src) => {
        if (String(src).startsWith('data:')) { dataLoads++; return dataLoads === 1 ? 'load' : 'manual'; }
        return 'load';
      },
      width: 2000,
      height: 3000,
    },
  });
  stubUi();
  try {
    setCollageSlots([collageSlot()]);
    evaluate(`_pickerTarget = 'collage'; _pickerSlot = 0; _pickerSlotObj = collageCovers[0]; _pickerSource = 'file'; _pickerTitle = 'Battlefield 6';`);
    evaluate(`_pickerApply('data:image/png;base64,AAAA');`);
    await waitFor(() => b.images.requests.length >= 2);
    const decode = b.images.requests[b.images.requests.length - 1];

    // Разовая правка перетаскиванием (N-107): картинка в слоте новая, в хранилище её не пишут.
    const DRAG = 'data:image/png;base64,DRAG';
    evaluate(`_covBump(collageCovers[0]); collageCovers[0].img = ${JSON.stringify(DRAG)}; collageCovers[0].imgEl = {};`);
    decode.width = decode.naturalWidth = 2000;
    decode.height = decode.naturalHeight = 3000;
    decode.onload();
    await new Promise((resolve) => setTimeout(resolve, 10));

    assert.equal(internals._coverChoiceGet(BF6), null, 'позднее кодирование не пишет старую обложку');
    assert.equal(evaluate('collageCovers[0].img'), DRAG);
  } finally {
    restoreUi();
  }
});

test('N-189: отказ хранилища после кодирования оставляет обложку в слоте и говорит тостом', async () => {
  let dataLoads = 0;
  const storage = createStorage({}, { failWrites: true });
  const b = installBrowser({
    storage,
    canvases: createCanvases({ pixels: opaquePixels }),
    imageOptions: {
      load: (src) => {
        if (String(src).startsWith('data:')) { dataLoads++; return dataLoads === 1 ? 'load' : 'manual'; }
        return 'load';
      },
      width: 2000,
      height: 3000,
    },
  });
  stubUi();
  const toasts = captureToasts();
  const PICKED = 'data:image/png;base64,AAAA';
  try {
    setStorySlots([storySlot()]);
    evaluate(`_pickerTarget = 'story'; _pickerSlot = 0; _pickerSlotObj = _stG[0]; _pickerSource = 'file'; _pickerTitle = 'Battlefield 6';`);
    evaluate(`_pickerApply(${JSON.stringify(PICKED)});`);
    await waitFor(() => b.images.requests.length >= 2);
    const decode = b.images.requests[b.images.requests.length - 1];
    decode.width = decode.naturalWidth = 2000;
    decode.height = decode.naturalHeight = 3000;
    decode.onload();
    await waitFor(() => toasts.all().length > 0);

    assert.equal(evaluate('_stG[0].imgUrl'), PICKED, 'текущее состояние слота не откатилось');
    assert.equal(evaluate('_stG[0]._replaced'), true);
    assert.match(toasts.last(), /сохранить/i);
    assert.equal(internals._coverChoiceGet(BF6), null);
  } finally {
    restoreUi();
  }
});


// ── Ч8: аудит каталога на общем выборе ─────────────────────
// tools/catalog-audit.js не держит второй алгоритм: он вызывает _hdPickCover с saved:false
// (ручной выбор браузера владельца не читается) и своим retry-обработчиком IGDB.
// Здесь проверяем ту же композицию без сети на подставных IGDB/PS Store и битом выборе.

test('Ч8: аудит берёт HD исходника IGDB и не читает сохранённый выбор браузера', async () => {
  const cmpRaw = IGDB_SRC;
  const fullRaw = internals._hdSourceAt(IGDB_SRC, 't_1080p');
  const SAVED = 'https://api.poigraem.shop/image/covers/bf6-saved.jpg';
  const b = sourceBrowser({
    patterns: {
      [ICON]: makePixels(),
      [proxied(cmpRaw)]: makePixels({ noise: 1 }),
      [proxied(fullRaw)]: makePixels(),
    },
    storageData: { [choiceStoreKey(BF6)]: JSON.stringify({ url: SAVED, ts: 1 }) },
  });
  let searchCalls = 0;
  const res = await internals._hdPickCover(
    { id: 1, title: 'Battlefield 6', _platform: 'PS5', icon: ICON, _coverSrc: IGDB_SRC },
    { saved: false, search: async () => { searchCalls++; return null; } });

  assert.equal(res.source, 'source');
  assert.equal(res.kind, 'igdb');
  assert.equal(res.url, proxied(fullRaw));
  assert.equal(searchCalls, 0, 'исходник есть — IGDB не дёргается');
  assert.ok(!b.images.requests.some((r) => r.src === SAVED), 'сохранённую обложку владельца не грузили');
});

test('Ч8: аудит берёт HD исходника PS Store без поиска', async () => {
  const cmpRaw = internals._hdSourceAt(PS_SRC, 300);
  const fullRaw = internals._hdSourceAt(PS_SRC, 1080);
  sourceBrowser({ patterns: {
    [ICON]: makePixels(),
    [proxied(cmpRaw)]: makePixels({ noise: 1 }),
    [proxied(fullRaw)]: makePixels(),
  } });
  let searchCalls = 0;
  const res = await internals._hdPickCover(
    { id: 1, title: 'Battlefield 6', _platform: 'PS5', icon: ICON, _coverSrc: PS_SRC },
    { saved: false, search: async () => { searchCalls++; return null; } });

  assert.equal(res.source, 'source');
  assert.equal(res.kind, 'ps');
  assert.equal(res.url, proxied(fullRaw));
  assert.equal(searchCalls, 0);
});

test('Ч8: устаревший _coverSrc (обложку меняли в админке) — icon без поиска', async () => {
  const cmpRaw = IGDB_SRC;
  sourceBrowser({ patterns: {
    [ICON]: makePixels(),
    [proxied(cmpRaw)]: makePixels({ plate: [201, 162, 39] }),
  } });
  let searchCalls = 0;
  const res = await internals._hdPickCover(
    { id: 1, title: 'Game', icon: ICON, _coverSrc: IGDB_SRC },
    { saved: false, search: async () => { searchCalls++; return null; } });

  assert.equal(res.source, 'icon');
  assert.equal(res.reason, 'mismatch');
  assert.equal(res.url, ICON);
  assert.equal(searchCalls, 0, 'расхождение отпечатка — не повод искать IGDB');
});

test('Ч8: без _coverSrc IGDB-поиск соблюдает издание и Double Pack', async () => {
  sourceBrowser();
  // BF6 GOTY: высокое совпадение с базовой игрой (без издания) на обеих попытках — не принято.
  const bf6Calls = [];
  const bf6 = await internals._hdPickCover(
    { id: 1, title: 'Battlefield 6 Game of the Year Edition', icon: ICON },
    { saved: false, search: async (q) => { bf6Calls.push(q); return { cover, confidence: 'high', matched: 'Battlefield 6' }; } });
  assert.equal(bf6.source, 'icon');
  assert.equal(bf6.reason, 'search-miss');
  assert.deepEqual(bf6Calls, ['Battlefield 6 Game of the Year Edition', 'Battlefield 6']);
  assert.equal(bf6.tries.length, 2);

  // Far Cry: распознанный Double Pack принимается, хотя matched — low и со словом Pack.
  const fcCalls = [];
  const fc = await internals._hdPickCover(
    { id: 2, title: 'Far Cry 5 + Far Cry New Dawn Ultimate Edition', icon: ICON },
    { saved: false, search: async (q) => { fcCalls.push(q); return { cover, confidence: 'low', matched: 'Far Cry 5 + Far Cry: New Dawn Double Pack' }; } });
  assert.equal(fc.source, 'search');
  assert.equal(fc.url, HD_FROM_COVER);
  assert.deepEqual(fcCalls, ['Far Cry 5 Far Cry New Dawn Ultimate Edition']);
  // Аудит не помечает такой результат как DLC из-за слова Pack (guard в catalog-audit.js).
  assert.equal(internals._hdDoublePackMatches('Far Cry 5 + Far Cry New Dawn Ultimate Edition',
    'Far Cry 5 + Far Cry: New Dawn Double Pack'), true);
});

test('Ч8: свой товар аудитом не ищется', async () => {
  sourceBrowser();
  let searchCalls = 0;
  const res = await internals._hdPickCover(
    { id: null, title: 'Свой товар', icon: 'data:image/jpeg;base64,AAAA', _custom: true },
    { saved: false, search: async () => { searchCalls++; return null; } });
  assert.equal(res.source, 'custom');
  assert.equal(searchCalls, 0);
});

test('Ч8: пакет после смены порядка игр берёт сохранённый выбор по ключу, а не по позиции', async () => {
  const BF_SAVED = 'https://api.poigraem.shop/image/covers/bf6-saved.jpg';
  const FC_SAVED = 'https://api.poigraem.shop/image/covers/fc-saved.jpg';
  const fc = { id: 2, title: 'Far Cry 5', _platform: 'PS5' };
  installBrowser({
    storageData: {
      [choiceStoreKey(BF6)]: JSON.stringify({ url: BF_SAVED, ts: 1 }),
      [choiceStoreKey(fc)]: JSON.stringify({ url: FC_SAVED, ts: 1 }),
    },
    imageOptions: { load: () => 'load' },
  });
  stubBatchUi();
  const bf6 = { id: 1, title: 'Battlefield 6', _platform: 'PS5', _sel: true, priceRUB: 4990, icon: ICON, _coverSrc: '', _custom: false };
  const fcGame = { id: 2, title: 'Far Cry 5', _platform: 'PS5', _sel: true, priceRUB: 3990, icon: 'https://api.poigraem.shop/image/covers/fc.jpg', _coverSrc: '', _custom: false };
  // Порядок в каталоге намеренно обратный: пакет обязан взять выбор по ключу игры, а не по индексу.
  evaluate(`globalThis.__oldGames = games; games = ${JSON.stringify([fcGame, bf6])};`);
  try {
    await internals.downloadStoryBatch();
    const seen = evaluate('globalThis.__batchSeen');
    assert.equal(seen.length, 2);
    assert.equal(seen[0][0].title, 'Far Cry 5');
    assert.equal(seen[0][0].imgUrl, FC_SAVED);
    assert.equal(seen[1][0].title, 'Battlefield 6');
    assert.equal(seen[1][0].imgUrl, BF_SAVED);
  } finally {
    evaluate('games = globalThis.__oldGames; delete globalThis.__oldGames;');
    restoreBatchUi();
  }
});
