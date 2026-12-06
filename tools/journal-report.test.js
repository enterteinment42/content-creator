'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const report = path.join(__dirname, 'journal-report.js');

test('CLI сохраняет метрики, сортирует период и снимает дубли eid', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'journal-report-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, '2026-09.jsonl');
  const events = [
    { eid: 'published', ts: '2026-09-20T12:30:00Z', event: 'published', kind: 'story', device: 'phone', chainId: 'chain-1', decisionMin: 7, titles: ['Игра'] },
    { eid: 'used', ts: '2026-09-01T08:15:00Z', event: 'used', feature: 'openStory', device: 'desktop', chainId: 'chain-1' },
    { eid: 'published', ts: '2026-09-25T13:00:00Z', event: 'published', kind: 'collage', device: 'phone', chainId: 'chain-2', decisionMin: 99 },
    { eid: 'error', ts: '2026-09-10T09:00:00Z', event: 'error', stage: 'export', message: 'ошибка', device: 'phone' },
  ];
  fs.writeFileSync(file, events.map(e => JSON.stringify(e)).join('\n') + '\n');

  const result = spawnSync(process.execPath, [report, file], { encoding: 'utf8' });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.ok(result.stdout.startsWith('(снято дублей по eid: 1)\nЖурнал: ' + file + '\n'));
  assert.match(result.stdout, /Событий: 3 · период 2026-09-01T08:15 … 2026-09-20T12:30/);
  assert.match(result.stdout, /Устройства: phone 2, desktop 1/);
  assert.match(result.stdout, /Цепочек \(работ над артефактом\): 1/);
  assert.match(result.stdout, /=== ЧЕМ ПОЛЬЗУЮСЬ =+\n\s+1  openStory/);
  assert.match(result.stdout, /=== ЧТО ДОХОДИТ ДО РЕЗУЛЬТАТА =+\n\s+1  story/);
  assert.match(result.stdout, /Время от открытия до результата: медиана 7 мин, максимум 7 мин/);
  assert.match(result.stdout, /Ошибок: 1\n\s+1  export\n  последняя «export»: ошибка/);
});

test('CLI пропускает повреждённые строки и снимает дубли среди них', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'journal-report-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'damaged.jsonl');
  const event = { eid: 'same', ts: '2026-09-01T08:15:00Z', event: 'used', feature: 'openStory', device: 'phone', chainId: 'chain-1' };
  fs.writeFileSync(file, ['null', JSON.stringify(event), '42', '{broken', '[]', JSON.stringify(event), '"text"'].join('\n') + '\n');

  const result = spawnSync(process.execPath, [report, file], { encoding: 'utf8' });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.equal((result.stdout.match(/\(снято дублей по eid: 1\)/g) || []).length, 1);
  assert.match(result.stdout, /Событий: 1 · период 2026-09-01T08:15 … 2026-09-01T08:15/);
  assert.match(result.stdout, /Устройства: phone 1/);
  assert.match(result.stdout, /Цепочек \(работ над артефактом\): 1/);
  assert.match(result.stdout, /=== ЧЕМ ПОЛЬЗУЮСЬ =+\n\s+1  openStory/);
});

test('CLI читает два месяца каталога вместе или по фильтру месяца', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'journal-report-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const september = [
    { eid: 'shared', ts: '2026-09-20T12:00:00Z', event: 'published', kind: 'story', device: 'phone', chainId: 'sep', decisionMin: 7 },
    { eid: 'sep-only', ts: '2026-09-01T08:00:00Z', event: 'used', feature: 'openStory', device: 'desktop', chainId: 'sep' },
  ];
  const october = [
    { eid: 'shared', ts: '2026-10-02T10:00:00Z', event: 'published', kind: 'collage', device: 'desktop', chainId: 'oct', decisionMin: 12 },
    { eid: 'oct-only', ts: '2026-10-15T18:00:00Z', event: 'used', feature: 'openCollage', device: 'phone', chainId: 'oct' },
  ];
  for (const [month, events] of [['2026-09', september], ['2026-10', october]]) {
    fs.writeFileSync(path.join(dir, month + '.jsonl'), events.map(e => JSON.stringify(e)).join('\n') + '\n');
  }

  function run(month) {
    const result = spawnSync(process.execPath, [report, dir, ...(month ? [month] : [])], { encoding: 'utf8' });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, new RegExp('Журнал: ' + dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\n'));
    return result.stdout;
  }

  const all = run();
  assert.equal((all.match(/\(снято дублей по eid: 1\)/g) || []).length, 1);
  assert.match(all, /Событий: 3 · период 2026-09-01T08:00 … 2026-10-15T18:00/);
  assert.match(all, /Устройства: phone 2, desktop 1/);
  assert.match(all, /Цепочек \(работ над артефактом\): 2/);
  assert.match(all, /=== ЧЕМ ПОЛЬЗУЮСЬ =+\n\s+1  openStory\n\s+1  openCollage/);
  assert.match(all, /=== ЧТО ДОХОДИТ ДО РЕЗУЛЬТАТА =+\n\s+1  story/);
  assert.match(all, /Время от открытия до результата: медиана 7 мин, максимум 7 мин/);

  const sep = run('2026-09');
  assert.doesNotMatch(sep, /снято дублей по eid/);
  assert.match(sep, /Событий: 2 · период 2026-09-01T08:00 … 2026-09-20T12:00/);
  assert.match(sep, /Устройства: desktop 1, phone 1/);
  assert.match(sep, /=== ЧЕМ ПОЛЬЗУЮСЬ =+\n\s+1  openStory/);
  assert.match(sep, /=== ЧТО ДОХОДИТ ДО РЕЗУЛЬТАТА =+\n\s+1  story/);
  assert.match(sep, /Время от открытия до результата: медиана 7 мин, максимум 7 мин/);

  const oct = run('2026-10');
  assert.doesNotMatch(oct, /снято дублей по eid/);
  assert.match(oct, /Событий: 2 · период 2026-10-02T10:00 … 2026-10-15T18:00/);
  assert.match(oct, /Устройства: desktop 1, phone 1/);
  assert.match(oct, /=== ЧЕМ ПОЛЬЗУЮСЬ =+\n\s+1  openCollage/);
  assert.match(oct, /=== ЧТО ДОХОДИТ ДО РЕЗУЛЬТАТА =+\n\s+1  collage/);
  assert.match(oct, /Время от открытия до результата: медиана 12 мин, максимум 12 мин/);
});

test('CLI читает отдельный файл целиком даже с фильтром другого месяца', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'journal-report-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, '2026-09.jsonl');
  const events = [
    { eid: 'used', ts: '2026-09-01T08:00:00Z', event: 'used', feature: 'openStory', device: 'phone', chainId: 'one' },
    { eid: 'published', ts: '2026-10-02T10:00:00Z', event: 'published', kind: 'story', device: 'desktop', chainId: 'one', decisionMin: 7 },
    { eid: 'used', ts: '2026-10-03T10:00:00Z', event: 'used', feature: 'openCollage', device: 'desktop' },
  ];
  fs.writeFileSync(file, events.map(e => JSON.stringify(e)).join('\n') + '\n');

  const result = spawnSync(process.execPath, [report, file, '2026-11'], { encoding: 'utf8' });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.ok(result.stdout.startsWith('(снято дублей по eid: 1)\nЖурнал: ' + file + '\n'));
  assert.match(result.stdout, /Событий: 2 · период 2026-09-01T08:00 … 2026-10-02T10:00/);
  assert.match(result.stdout, /Устройства: phone 1, desktop 1/);
  assert.match(result.stdout, /Цепочек \(работ над артефактом\): 1/);
  assert.match(result.stdout, /=== ЧЕМ ПОЛЬЗУЮСЬ =+\n\s+1  openStory/);
  assert.doesNotMatch(result.stdout, /\n\s+1  openCollage/);
  assert.match(result.stdout, /=== ЧТО ДОХОДИТ ДО РЕЗУЛЬТАТА =+\n\s+1  story/);
  assert.match(result.stdout, /Время от открытия до результата: медиана 7 мин, максимум 7 мин/);
});

test('CLI выдаёт пустой отчёт для журнала только с некорректными строками', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'journal-report-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'invalid.jsonl');
  fs.writeFileSync(file, 'null\n42\n"text"\nfalse\n[]\n{broken\n\n');

  const result = spawnSync(process.execPath, [report, file], { encoding: 'utf8' });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout, 'Журнал пуст: ' + file + '\n');
});

test('CLI пропускает события без строковой даты ts', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'journal-report-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'no-ts.jsonl');
  const ok = { eid: 'ok', ts: '2026-09-01T08:15:00Z', event: 'used', feature: 'openStory', device: 'phone' };
  const lines = [{ eid: 'a', event: 'used', feature: 'x' }, { eid: 'b', ts: 123, event: 'used' }, { eid: 'c', ts: null }, ok];
  fs.writeFileSync(file, lines.map(e => JSON.stringify(e)).join('\n') + '\n');

  const result = spawnSync(process.execPath, [report, file], { encoding: 'utf8' });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.match(result.stdout, /Событий: 1 · период 2026-09-01T08:15 … 2026-09-01T08:15/);
});
