/** B. 웹 접근성 검수 규칙 (axe-core 어댑터 + 수동 확인 항목) */
import type { Occurrence, Severity } from '../../../../../shared/types.ts';
import type { AxeFinding } from '../../collector/types.ts';
import { defineRule } from '../helpers.ts';
import type { Rule, RuleOutcome } from '../types.ts';

function wcagRefs(tags: string[], helpUrl: string): string[] {
  const refs: string[] = [];
  for (const tag of tags) {
    const m = /^wcag(\d)(\d)(\d+)$/.exec(tag);
    if (m) refs.push(`WCAG ${m[1]}.${m[2]}.${m[3]}`);
  }
  const level = tags.includes('wcag2aa') || tags.includes('wcag21aa') || tags.includes('wcag22aa') ? 'AA' : tags.some((t) => /^wcag2\d?a$/.test(t)) ? 'A' : null;
  if (level) refs.push(`적합성 수준 ${level}`);
  if (tags.includes('best-practice')) refs.push('axe-core 모범 사례 (WCAG 필수 아님)');
  refs.push(helpUrl.replace(/\?.*$/, ''));
  return refs;
}

function severityOf(f: AxeFinding): Severity {
  if (f.tags.includes('best-practice') && !f.tags.some((t) => /^wcag\d/.test(t))) return 'warning';
  return f.impact === 'critical' || f.impact === 'serious' ? 'error' : 'warning';
}

function toOccurrences(f: AxeFinding): Occurrence[] {
  return f.nodes.map((n) => ({ selector: n.target, html: n.html, message: n.summary.replace(/\n\s*/g, ' / ') }));
}

const axe = defineRule(
  {
    ruleId: 'a11y/axe',
    category: 'a11y',
    name: 'axe-core 접근성 검사',
    description:
      'axe-core 로 WCAG 2.0/2.1/2.2 A·AA 및 모범 사례 규칙을 실행합니다. 이미지 alt, 폼 label, 버튼·링크 이름, 명도 대비, ARIA, 페이지 제목, 랜드마크, iframe title, tabindex 등을 포함합니다.',
    severity: 'error',
    enabled: true,
    source: 'axe',
    appliesTo: '렌더링 DOM 전체 (기준 해상도 1280px)',
    exceptions: 'axe-core 가 판정을 보류(incomplete)한 항목은 오류가 아닌 "수동 확인"으로 표시합니다. options.disable 로 개별 axe 규칙을 끌 수 있습니다.',
    guide: { summary: '각 항목의 안내와 axe-core 도움말 링크를 참고해 수정합니다.' },
    references: ['WCAG 2.2', 'KWCAG 2.2', 'https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md'],
  },
  (ctx) => {
    const facts = ctx.snapshot.axe;
    if (!facts) return { status: 'skipped', cause: 'axe-core 를 실행하지 못했습니다.' };
    const disabled = new Set((ctx.options.disable as string[] | undefined) ?? []);
    const outcomes: RuleOutcome[] = [];

    for (const f of facts.violations) {
      if (disabled.has(f.id)) continue;
      outcomes.push({
        occurrences: toOccurrences(f),
        cause: `${f.help} — ${f.nodeCount}개 요소에서 위반이 발견되었습니다.`,
        override: {
          ruleId: `a11y/axe/${f.id}`,
          name: f.help,
          description: f.description,
          severity: severityOf(f),
          guide: { summary: `${f.help}. 요소별 메시지의 조치 사항을 적용하세요.` },
          references: wcagRefs(f.tags, f.helpUrl),
        },
      });
    }
    for (const f of facts.incomplete) {
      if (disabled.has(f.id)) continue;
      outcomes.push({
        status: 'manual',
        occurrences: toOccurrences(f),
        cause: `axe-core 가 자동으로 판정하지 못했습니다 (${f.nodeCount}개 요소). 배경 이미지 위 텍스트 대비처럼 사람이 직접 확인해야 합니다.`,
        override: {
          ruleId: `a11y/axe/${f.id}`,
          name: f.help,
          description: f.description,
          severity: severityOf(f),
          guide: { summary: `${f.help}. 해당 요소를 직접 확인한 뒤 문제가 있으면 수정하세요.` },
          references: wcagRefs(f.tags, f.helpUrl),
        },
      });
    }
    const reported = new Set([...facts.violations, ...facts.incomplete].map((f) => f.id));
    for (const p of facts.passes) {
      if (disabled.has(p.id) || reported.has(p.id)) continue;
      outcomes.push({
        status: 'pass',
        override: {
          ruleId: `a11y/axe/${p.id}`,
          name: p.help,
          description: p.description,
          guide: { summary: p.help },
          references: wcagRefs(p.tags, p.helpUrl),
        },
      });
    }
    return outcomes;
  },
);

const manualKeyboard = defineRule(
  {
    ruleId: 'a11y/manual-keyboard-focus',
    category: 'a11y',
    name: '키보드 사용 및 포커스 (수동 확인)',
    description: '모든 기능을 키보드만으로 사용할 수 있는지, 포커스 이동 순서가 논리적인지, 포커스 표시가 보이는지는 자동으로 판정할 수 없습니다.',
    severity: 'warning',
    enabled: true,
    source: 'dom',
    appliesTo: '페이지의 모든 조작 가능한 요소',
    exceptions: 'tabindex 오용, 포커스 가능한 요소의 aria-hidden 등 자동 판정이 가능한 부분은 axe-core 항목으로 별도 보고됩니다.',
    guide: {
      summary: 'Tab / Shift+Tab / Enter / Space / 방향키로 직접 조작해 확인합니다. outline: none 으로 포커스 표시를 없앴다면 :focus-visible 스타일을 제공합니다.',
      before: 'a:focus { outline: none; }',
      after: 'a:focus-visible { outline: 2px solid #1a56db; outline-offset: 2px; }',
    },
    references: ['WCAG 2.2 2.1.1 Keyboard (A)', 'WCAG 2.2 2.4.3 Focus Order (A)', 'WCAG 2.2 2.4.7 Focus Visible (AA)', 'KWCAG 2.2 6.1.1 ~ 6.1.2'],
  },
  (ctx) => {
    const { links, buttons } = ctx.snapshot.dom;
    const count = links.filter((l) => l.hrefAttr !== null && l.visible).length + buttons.filter((b) => b.visible).length;
    return {
      status: 'manual',
      cause: `화면에 보이는 링크·버튼 약 ${count}개를 포함한 조작 요소의 키보드 접근성과 포커스 표시는 직접 확인이 필요합니다.`,
    };
  },
);

export const a11yRules: Rule[] = [axe, manualKeyboard];
