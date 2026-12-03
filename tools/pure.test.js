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
