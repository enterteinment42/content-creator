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
  _hdDoublePackMatches: typeof _hdDoublePackMatches === 'function' ? _hdDoublePackMatches : undefined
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
        this.width = this.naturalWidth = width;
        this.height = this.naturalHeight = height;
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
      toDataURL() {
        return 'data:image/jpeg;base64,';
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
  Object.assign(context, {
    localStorage: storage,
    Image: images.Image,
    document,
    fetch: network.fetch,
    location,
    URL,
    URLSearchParams,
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

test('Коллаж: по умолчанию Battlefield 6 GOTY принимает HD базовой игры', () => {
  const title = pure._displayTitle('Battlefield 6 Game of the Year Edition');
  const queries = Array.from(pure._hdQueries(title));
  assert.deepEqual(queries, [
    'Battlefield 6 Game of the Year Edition',
    'Battlefield 6',
  ]);

  // Журнал 02.12 фиксирует конечный запрос и вердикт. Ответ без обложки на первый запрос — допущение.
  const [firstQuery, fallbackQuery] = queries;
  assert.equal(pure._hdAcceptCandidate(title, firstQuery, { cover: null }), false);
  assert.equal(pure._hdAcceptCandidate(title, fallbackQuery, {
    cover,
    confidence: 'high',
    matched: 'Battlefield 6',
  }), true);
});

test('FORK-1: Battlefield 6 GOTY сверяет издание и игру на обеих попытках', () => {
  const title = pure._displayTitle('Battlefield 6 Game of the Year Edition');
  for (const query of pure._hdQueries(title)) {
    for (const matched of [undefined, 'Battlefield 6', 'Battlefield 6 Deluxe Edition', 'Battlefield 5 GOTY']) {
      assert.equal(pure._hdAcceptCandidate(title, query, { cover, confidence: 'high', matched }, true), false,
        `${query} → ${matched}`);
    }
    for (const matched of ['Battlefield 6: GOTY Edition', 'Battlefield 6 (G.O.T.Y.)']) {
      assert.equal(pure._hdAcceptCandidate(title, query, { cover, confidence: 'high', matched }, true), true,
        `${query} → ${matched}`);
    }
  }
});

for (const edition of ['Ultimate', 'Deluxe', 'Complete']) {
  test(`FORK-1: ${edition} Edition требует совпадения издания`, () => {
    const title = `Game X ${edition} Edition`;
    const [query] = pure._hdQueries(title);
    assert.equal(pure._hdAcceptCandidate(title, query, { cover, confidence: 'high', matched: 'Game X' }, true), false);
    const matched = `Game X: ${edition} Edition`;
    assert.equal(pure._hdAcceptCandidate(title, query, { cover, confidence: 'low', matched }, true), true);
    assert.equal(pure._hdAcceptCandidate(title, query, { confidence: 'high', matched }, true), false);
  });
}

test('FORK-1: обычный Battlefield 6 сохраняет прежнюю проверку HD', () => {
  const title = 'Battlefield 6';
  assert.equal(pure._hdAcceptCandidate(title, title, { cover, confidence: 'high', matched: title }, true), true);
});

test('FORK-1: учитывает издание в начале названия', () => {
  const title = 'Deluxe Edition - Game X';
  const [query] = pure._hdQueries(title);
  assert.equal(pure._hdAcceptCandidate(title, query, { cover, confidence: 'high', matched: 'Game X' }, true), false);
  assert.equal(pure._hdAcceptCandidate(title, query, { cover, confidence: 'high', matched: 'Game X: Deluxe Edition' }, true), true);
});

test('FORK-1: отдельная проверка издания не применяется к сборникам', () => {
  const title = 'Game X + Game Y Ultimate Edition';
  const [, query] = pure._hdQueries(title);
  const response = { cover, confidence: 'high', matched: 'Game X + Game Y' };
  assert.equal(pure._hdAcceptCandidate(title, query, response, true), true);
});

for (const edition of ['Ultimate', 'Complete']) {
  test(`Сторис: Far Cry 5 + Far Cry New Dawn ${edition} Edition отклоняет HD Double Pack`, () => {
    const title = pure._displayTitle(`Far Cry 5 + Far Cry New Dawn ${edition} Edition`);
    const queries = Array.from(pure._hdQueries(title));
    assert.deepEqual(queries, [
      `Far Cry 5 Far Cry New Dawn ${edition} Edition`,
      'Far Cry 5 Far Cry New Dawn',
    ]);

    // Как и в сценарии Battlefield, ответ на первый запрос в журнале не зафиксирован.
    const [firstQuery, fallbackQuery] = queries;
    assert.equal(pure._hdAcceptCandidate(title, firstQuery, { cover: null }), false);
    assert.equal(pure._hdAcceptCandidate(title, fallbackQuery, {
      cover,
      confidence: 'low',
      matched: 'Far Cry 5 + Far Cry: New Dawn Double Pack',
    }), false);
  });

  test(`FORK-2: Far Cry ${edition} Edition принимает HD совпавшего Double Pack`, () => {
    const title = pure._displayTitle(`Far Cry 5 + Far Cry New Dawn ${edition} Edition`);
    const response = { cover, confidence: 'low', matched: 'Far Cry 5 + Far Cry: New Dawn Double Pack' };
    for (const query of pure._hdQueries(title)) {
      assert.equal(pure._hdAcceptCandidate(title, query, response, false, true), true, query);
    }
  });
}

test('FORK-2: сверяет полные названия обеих игр и их порядок', () => {
  const title = 'Far Cry 5+Far Cry New Dawn: Ultimate Edition';
  const [, query] = pure._hdQueries(title);
  const matched = 'far cry 5 + Far Cry: New Dawn Double Pack';
  const response = { cover, confidence: 'low', matched };
  assert.equal(pure._hdAcceptCandidate(title, query, response, false, true), true);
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
    assert.equal(pure._hdAcceptCandidate(title, query, { ...response, matched: other }, false, true), false, other);
  }
  assert.equal(pure._hdAcceptCandidate(
    'Far Cry 5 Far Cry New Dawn', query, response, false, true,
  ), false);
  assert.equal(pure._hdAcceptCandidate(
    'Far Cry 5 + Far Cry New Dawn Collector Edition', query, response, false, true,
  ), false);
  assert.equal(pure._hdAcceptCandidate(title, query, { ...response, cover: null }, false, true), false);
  assert.equal(pure._hdAcceptCandidate(title, query, { ...response, matched: null }, false, true), false);
  assert.equal(pure._hdAcceptCandidate(title, query, { ...response, confidence: 'medium' }, false, true), false);
});

test('FORK-1 и FORK-2 управляют приёмом HD независимо', () => {
  const editionTitle = 'Battlefield 6 Game of the Year Edition';
  const [, editionQuery] = pure._hdQueries(editionTitle);
  const editionResponse = { cover, confidence: 'high', matched: 'Battlefield 6' };
  const bundleTitle = 'Far Cry 5 + Far Cry New Dawn Ultimate Edition';
  const [, bundleQuery] = pure._hdQueries(bundleTitle);
  const bundleResponse = { cover, confidence: 'low', matched: 'Far Cry 5 + Far Cry: New Dawn Double Pack' };

  for (const requireMatchingEdition of [false, true]) {
    for (const allowMatchingDoublePack of [false, true]) {
      const settings = [requireMatchingEdition, allowMatchingDoublePack];
      assert.equal(pure._hdAcceptCandidate(editionTitle, editionQuery, editionResponse, ...settings), !requireMatchingEdition);
      assert.equal(pure._hdAcceptCandidate(bundleTitle, bundleQuery, bundleResponse, ...settings), allowMatchingDoublePack);
    }
  }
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
