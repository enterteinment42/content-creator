'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const filename = path.join(__dirname, '..', 'content-creator.html');
const html = fs.readFileSync(filename, 'utf8');
const scriptTag = /(<script(?=[\s/>])((?:[^'"<>]|"[^"]*"|'[^']*')*)>)([\s\S]*?)<\/script\s*>/gi;
const attribute = /([^\s=/'"<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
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

// Проверяем исходники выше. В исполняемой копии пропускаем только запуск интерфейса.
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

const context = vm.createContext();
vm.runInContext(`
  globalThis.window = globalThis;
  globalThis.addEventListener = () => {};
  globalThis.document = { addEventListener() {} };
  globalThis.localStorage = { getItem() { return null; } };
`, context);
for (const { compiled } of scripts) compiled.runInContext(context);

module.exports = vm.runInContext(`({
  _cleanConsoleTitle,
  _cleanEditionTitle,
  _displayTitle,
  _hdPlain,
  _hdAccept,
  _lowMatchOk,
  _hdQueries,
  _hdAcceptCandidate
})`, context);
