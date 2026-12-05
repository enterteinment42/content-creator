'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const pure = require('./pure-load');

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
