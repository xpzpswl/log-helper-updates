import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as cheerio from 'cheerio';
import { buildCustomRule, loadCustomRules, validateCustomRule, CustomRuleError } from '../src/modules/rules/customRules.ts';
import type { RuleContext, RuleOutcome } from '../src/modules/rules/types.ts';
import { config } from '../src/config.ts';

const HTML = `<!doctype html><html><body>
<p>업계 최초 서비스를 소개합니다.</p>
<p>평범한 문장</p>
<a href="tel:(02) 123-4567">전화</a><a href="tel:02-123-4567">전화2</a>
<marquee>옛 태그</marquee>
<footer><a href="/terms">이용약관</a></footer>
</body></html>`;

const ctx = (html = HTML): RuleContext =>
  ({ snapshot: {} as any, $raw: cheerio.load(html, { sourceCodeLocationInfo: true }), $dom: cheerio.load(html), finalUrl: new URL('https://x.test/'), options: {} }) as RuleContext;

const base = { category: 'html', name: '테스트', description: '설명', severity: 'warning', guide: { summary: '고치세요' } };
const run = async (check: object, html?: string) => (await buildCustomRule(validateCustomRule({ ...base, ruleId: 'custom/t', check })).check(ctx(html))) as RuleOutcome;

test('forbidden-element: 금지 요소를 찾는다', async () => {
  const r = await run({ type: 'forbidden-element', selector: 'marquee' });
  assert.equal(r.occurrences?.length, 1);
  assert.match(r.occurrences![0].html!, /marquee/);
});

test('required-element: 없으면 1건, 있으면 통과', async () => {
  const missing = await run({ type: 'required-element', selector: "a:contains('개인정보처리방침')", message: '없음' });
  assert.equal(missing.occurrences?.[0].message, '없음');
  const ok = await run({ type: 'required-element', selector: "a:contains('이용약관')" });
  assert.equal(ok.status, 'pass');
});

test('required-attribute: 속성 값 형식 검사', async () => {
  const r = await run({ type: 'required-attribute', selector: "a[href^='tel:']", attribute: 'href', pattern: '^tel:\\+?[0-9-]+$' });
  assert.equal(r.occurrences?.length, 1);
  assert.match(r.occurrences![0].message!, /\(02\) 123-4567/);
});

test('forbidden-text: 금지 표현과 원본 줄 번호', async () => {
  const r = await run({ type: 'forbidden-text', selector: 'p', pattern: '업계\\s*최초', target: 'source' });
  assert.equal(r.occurrences?.length, 1);
  assert.equal(r.occurrences![0].line, 2);
  assert.match(r.occurrences![0].message!, /업계 최초/);
});

test('검증: 잘못된 정의는 이유와 함께 거절', () => {
  const bad = (patch: object, re: RegExp) => assert.throws(() => validateCustomRule({ ...base, ruleId: 'custom/t', check: { type: 'forbidden-element', selector: 'p' }, ...patch }), (e: Error) => e instanceof CustomRuleError && re.test(e.message));
  bad({ ruleId: 'html/doctype' }, /custom\//);
  bad({ category: 'nope' }, /category/);
  bad({ severity: 'fatal' }, /severity/);
  bad({ check: { type: 'eval', selector: 'p' } }, /check\.type/);
  bad({ check: { type: 'forbidden-text', selector: 'p', pattern: '(' } }, /정규식/);
  bad({ check: { type: 'forbidden-text', selector: 'p', pattern: 'a', flags: 'g' } }, /flags/);
  bad({ check: { type: 'required-attribute', selector: 'a' } }, /attribute/);
});

test('파일 불러오기: 잘못된 규칙·중복·기본 규칙 ID 충돌은 건너뛰고 오류를 남긴다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awi-custom-'));
  try {
    const ok = { ...base, ruleId: 'custom/a', check: { type: 'forbidden-element', selector: 'blink' } };
    fs.writeFileSync(path.join(dir, '1.json'), JSON.stringify({ rules: [ok, ok, { ...ok, ruleId: 'custom/b', severity: 'x' }] }));
    fs.writeFileSync(path.join(dir, '2.json'), '{ broken');
    fs.writeFileSync(path.join(dir, '3.json'), JSON.stringify({ rules: [{ ...ok, ruleId: 'custom/c' }] }));
    const { rules, errors } = loadCustomRules(dir, new Set(['custom/c']));
    assert.deepEqual(rules.map((r) => r.meta.ruleId), ['custom/a']);
    assert.equal(rules[0].meta.custom, true);
    assert.equal(errors.length, 4, errors.join('\n'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('예시 규칙 파일은 오류 없이 불러와지고 기본으로 꺼져 있다', () => {
  const { rules, errors } = loadCustomRules(config.customRulesDir);
  assert.deepEqual(errors, []);
  assert.ok(rules.length >= 3);
  assert.ok(rules.every((r) => r.meta.enabled === false));
});
