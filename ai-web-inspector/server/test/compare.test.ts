import test from 'node:test';
import assert from 'node:assert/strict';
import type { Inspection, ResultStatus, RuleResult } from '../../shared/types.ts';
import { compareInspections } from '../src/modules/inspection/compare.ts';

const rule = (ruleId: string, status: ResultStatus, selectors: string[] = []): RuleResult => ({
  ruleId,
  category: 'html',
  name: ruleId,
  description: '',
  severity: 'error',
  status,
  source: 'dom',
  cause: '',
  guide: { summary: '' },
  references: [],
  occurrences: selectors.map((selector) => ({ selector, message: '문제' })),
  occurrenceCount: selectors.length,
});

const insp = (id: string, results: RuleResult[], score: number, extra: Partial<Inspection> = {}): Inspection => ({
  id,
  url: 'https://x.test/',
  profileId: 'general',
  categories: ['html'],
  status: 'completed',
  progress: { percent: 100, step: '완료' },
  createdAt: id,
  summary: { score, total: results.length, error: 0, warning: 0, info: 0, pass: 0, manual: 0, skipped: 0, durationMs: 0 },
  results,
  ...extra,
});

test('새 문제·해결·악화·개선·위치 변경을 구분한다', () => {
  const base = insp('1', [
    rule('a', 'pass'),
    rule('b', 'error', ['#x']),
    rule('c', 'warning', ['#y']),
    rule('d', 'error', ['#p', '#q']),
    rule('e', 'error', ['#m']),
    rule('f', 'pass'),
  ], 50);
  const target = insp('2', [
    rule('a', 'error', ['#new']),
    rule('b', 'pass'),
    rule('c', 'error', ['#y']),
    rule('d', 'error', ['#p']),
    rule('e', 'error', ['#n']),
    rule('f', 'pass'),
  ], 60);
  const r = compareInspections(base, target);
  const by = Object.fromEntries(r.rules.map((x) => [x.ruleId, x]));
  assert.equal(by.a.change, 'new');
  assert.deepEqual(by.a.added.map((o) => o.selector), ['#new']);
  assert.equal(by.b.change, 'resolved');
  assert.deepEqual(by.b.removed.map((o) => o.selector), ['#x']);
  assert.equal(by.c.change, 'worse');
  assert.equal(by.d.change, 'better');
  assert.equal(by.e.change, 'changed');
  assert.equal(r.unchangedCount, 1);
  assert.equal(r.scoreDelta, 10);
  assert.deepEqual(r.rules.map((x) => x.change), ['new', 'worse', 'changed', 'better', 'resolved']);
});

test('프로필·검수 항목이 다르면 알리고 공통 항목만 비교한다', () => {
  const base = insp('1', [rule('a', 'error', ['#a']), { ...rule('s', 'error', ['#s']), category: 'seo' }], 0, { profileId: 'finance', categories: ['html', 'seo'] });
  const target = insp('2', [rule('a', 'error', ['#a'])], 0);
  const r = compareInspections(base, target);
  assert.equal(r.notes.length, 2);
  assert.equal(r.rules.length, 0, 'seo 는 이번 검수에 없으므로 해결로 보지 않는다');
});

test('한쪽에서만 실행된 규칙은 제외하고, axe 세부 항목은 없는 쪽을 문제 없음으로 본다', () => {
  const base = insp('1', [rule('a', 'pass'), rule('off-later', 'error', ['#o'])], 0);
  const target = insp('2', [rule('a', 'pass'), rule('custom/x', 'error', ['#c']), { ...rule('a11y/axe/label', 'error', ['#i']), category: 'html' }], 0);
  const r = compareInspections(base, target);
  assert.deepEqual(r.rules.map((x) => `${x.change}:${x.ruleId}`), ['new:a11y/axe/label']);
  assert.ok(r.notes.some((n) => /2개/.test(n)));
});

test('고정 식별자(key)가 있으면 메시지 속 수치가 달라도 같은 항목으로 본다', () => {
  const withMsg = (msg: string) => ({ ...rule('p', 'warning'), occurrences: [{ key: 'perf:cls', message: msg }], occurrenceCount: 1 });
  const r = compareInspections(insp('1', [withMsg('CLS 0.248 — 개선 필요')], 0), insp('2', [withMsg('CLS 0.255 — 나쁨')], 0));
  assert.deepEqual(r.rules, []);
});
