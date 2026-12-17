/**
 * 규칙 레지스트리.
 * 새 규칙은 definitions/ 아래에 Rule 객체로 만들고 이 목록에 추가하면 된다.
 * (엔진, API, UI 는 수정할 필요가 없다)
 */
import { a11yRules } from './definitions/a11y.ts';
import { htmlRules } from './definitions/html.ts';
import { resourceRules } from './definitions/resource.ts';
import { responsiveRules } from './definitions/responsive.ts';
import { scriptRules } from './definitions/script.ts';
import { seoRules } from './definitions/seo.ts';
import type { Rule } from './types.ts';

export const allRules: Rule[] = [...htmlRules, ...a11yRules, ...resourceRules, ...responsiveRules, ...scriptRules, ...seoRules];

const ids = new Set<string>();
for (const rule of allRules) {
  if (ids.has(rule.meta.ruleId)) throw new Error(`중복된 ruleId: ${rule.meta.ruleId}`);
  ids.add(rule.meta.ruleId);
}
