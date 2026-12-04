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
