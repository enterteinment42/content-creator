'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const pure = require('./pure-load');

test('чистые функции загружаются из HTML без браузера', () => {
  for (const name of [
    '_cleanConsoleTitle', '_cleanEditionTitle', '_displayTitle',
    '_hdPlain', '_hdAccept', '_lowMatchOk',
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
