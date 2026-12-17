/**
 * 선언형 사용자 정의 규칙 (JSON).
 *
 * 코드를 고치지 않고 기업별 규칙을 추가하기 위한 기능이다. 서버 관리자가 둔 JSON 파일만 읽으며
 * (검수 요청으로는 규칙을 받지 않는다), 정해진 검사 유형만 지원하고 임의 코드를 실행하지 않는다.
 *
 * 파일 위치: AWI_CUSTOM_RULES_DIR (기본 server/src/custom-rules/*.json)
 * 형식: { "rules": [ CustomRuleDef, ... ] }  — 자세한 설명은 docs/RULES.md
 */
import fs from 'node:fs';
import path from 'node:path';
import type { CheerioAPI } from 'cheerio';
import { CATEGORIES, type CategoryId, type Occurrence, type Severity } from '../../../../shared/types.ts';
import { config } from '../../config.ts';
import { defineRule, occ, truncate } from './helpers.ts';
import { found, pass, skipped, type Rule } from './types.ts';

export const CUSTOM_CHECK_TYPES = ['forbidden-element', 'required-element', 'required-attribute', 'forbidden-text'] as const;
export type CustomCheckType = (typeof CUSTOM_CHECK_TYPES)[number];

export interface CustomRuleDef {
  /** custom/ 로 시작해야 한다 (기본 규칙과 겹치지 않도록) */
  ruleId: string;
  category: CategoryId;
  name: string;
  description: string;
  severity: Severity;
  enabled?: boolean;
  appliesTo?: string;
  exceptions?: string;
  guide: { summary: string; before?: string; after?: string };
  references?: string[];
  check: {
    type: CustomCheckType;
    /** 검사할 요소의 CSS selector */
    selector: string;
    /** dom: 렌더링 DOM(기본), source: 원본 HTML(줄 번호 표시, 수집 실패 시 렌더링 DOM) */
    target?: 'dom' | 'source';
    /** required-element: 최소 개수 (기본 1) */
    min?: number;
    /** required-attribute: 필요한 속성 이름 */
    attribute?: string;
    /** required-attribute: 속성 값이 맞아야 하는 정규식 / forbidden-text: 금지할 텍스트 정규식 */
    pattern?: string;
    /** 정규식 플래그 (i, m, s, u 만 허용) */
    flags?: string;
    /** 발견 항목마다 표시할 문구 */
    message?: string;
  };
}

const SEVERITIES: Severity[] = ['error', 'warning', 'info'];
const MAX_PATTERN = 200;
/** 정규식을 적용할 텍스트 최대 길이 (처리 시간 제한) */
const MAX_TEXT = 10_000;

export class CustomRuleError extends Error {}

function str(v: unknown, field: string, max = 500): string {
  if (typeof v !== 'string' || !v.trim()) throw new CustomRuleError(`${field} 는 비어 있지 않은 문자열이어야 합니다.`);
  if (v.length > max) throw new CustomRuleError(`${field} 가 너무 깁니다 (최대 ${max}자).`);
  return v;
}

/** JSON 으로 읽은 값을 검증해 CustomRuleDef 로 만든다. 잘못되면 CustomRuleError */
export function validateCustomRule(raw: unknown): CustomRuleDef {
  if (!raw || typeof raw !== 'object') throw new CustomRuleError('규칙은 객체여야 합니다.');
  const r = raw as Record<string, any>;
  const ruleId = str(r.ruleId, 'ruleId', 100);
  if (!/^custom\/[a-z0-9][a-z0-9-]*(\/[a-z0-9-]+)*$/.test(ruleId)) {
    throw new CustomRuleError(`ruleId "${ruleId}" 는 custom/ 로 시작하고 영소문자·숫자·- 만 써야 합니다.`);
  }
  const at = `[${ruleId}] `;
  try {
    if (!CATEGORIES.some((c) => c.id === r.category)) throw new CustomRuleError(`category 는 ${CATEGORIES.map((c) => c.id).join(', ')} 중 하나여야 합니다.`);
    if (!SEVERITIES.includes(r.severity)) throw new CustomRuleError(`severity 는 ${SEVERITIES.join(', ')} 중 하나여야 합니다.`);
    if (r.enabled !== undefined && typeof r.enabled !== 'boolean') throw new CustomRuleError('enabled 는 true/false 여야 합니다.');
    if (!r.guide || typeof r.guide !== 'object') throw new CustomRuleError('guide.summary 는 필수입니다.');
    const c = r.check as Record<string, any> | undefined;
    if (!c || typeof c !== 'object') throw new CustomRuleError('check 는 필수입니다.');
    if (!CUSTOM_CHECK_TYPES.includes(c.type)) throw new CustomRuleError(`check.type 은 ${CUSTOM_CHECK_TYPES.join(', ')} 중 하나여야 합니다.`);
    str(c.selector, 'check.selector', 300);
    if (c.target !== undefined && c.target !== 'dom' && c.target !== 'source') throw new CustomRuleError('check.target 은 dom 또는 source 여야 합니다.');
    if (c.min !== undefined && !(Number.isInteger(c.min) && c.min >= 1 && c.min <= 1000)) throw new CustomRuleError('check.min 은 1~1000 의 정수여야 합니다.');
    if (c.type === 'required-attribute') str(c.attribute, 'check.attribute', 100);
    if (c.type === 'forbidden-text') str(c.pattern, 'check.pattern', MAX_PATTERN);
    if (c.pattern !== undefined) {
      str(c.pattern, 'check.pattern', MAX_PATTERN);
      if (c.flags !== undefined && (typeof c.flags !== 'string' || !/^[imsu]*$/.test(c.flags))) throw new CustomRuleError('check.flags 는 i, m, s, u 만 쓸 수 있습니다.');
      try {
        new RegExp(c.pattern, c.flags ?? '');
      } catch (e) {
        throw new CustomRuleError(`check.pattern 이 올바른 정규식이 아닙니다: ${(e as Error).message}`);
      }
    }
    if (c.message !== undefined) str(c.message, 'check.message', 300);
    return {
      ruleId,
      category: r.category,
      name: str(r.name, 'name', 100),
      description: str(r.description, 'description', 1000),
      severity: r.severity,
      enabled: r.enabled,
      appliesTo: r.appliesTo === undefined ? undefined : str(r.appliesTo, 'appliesTo'),
      exceptions: r.exceptions === undefined ? undefined : str(r.exceptions, 'exceptions'),
      guide: {
        summary: str(r.guide.summary, 'guide.summary', 1000),
        before: r.guide.before === undefined ? undefined : str(r.guide.before, 'guide.before', 2000),
        after: r.guide.after === undefined ? undefined : str(r.guide.after, 'guide.after', 2000),
      },
      references: Array.isArray(r.references) ? r.references.map((x: unknown, i: number) => str(x, `references[${i}]`, 300)) : [],
      check: {
        type: c.type,
        selector: c.selector,
        target: c.target,
        min: c.min,
        attribute: c.attribute,
        pattern: c.pattern,
        flags: c.flags,
        message: c.message,
      },
    };
  } catch (err) {
    if (err instanceof CustomRuleError) throw new CustomRuleError(at + err.message);
    throw err;
  }
}

const CHECK_LABEL: Record<CustomCheckType, (c: CustomRuleDef['check']) => string> = {
  'forbidden-element': (c) => `"${c.selector}" 에 해당하는 요소가 있으면 안 됩니다.`,
  'required-element': (c) => `"${c.selector}" 에 해당하는 요소가 ${c.min ?? 1}개 이상 있어야 합니다.`,
  'required-attribute': (c) =>
    `"${c.selector}" 요소에는 ${c.attribute} 속성이 있어야 합니다${c.pattern ? ` (값 형식: /${c.pattern}/${c.flags ?? ''})` : ''}.`,
  'forbidden-text': (c) => `"${c.selector}" 요소의 텍스트에 /${c.pattern}/${c.flags ?? ''} 가 나오면 안 됩니다.`,
};

/** 검증된 정의로 Rule 을 만든다 */
export function buildCustomRule(def: CustomRuleDef): Rule {
  const c = def.check;
  const regex = c.pattern ? new RegExp(c.pattern, c.flags ?? '') : null;
  return defineRule(
    {
      ruleId: def.ruleId,
      category: def.category,
      name: def.name,
      description: def.description,
      severity: def.severity,
      enabled: def.enabled ?? true,
      source: c.target === 'source' ? 'source' : 'dom',
      appliesTo: def.appliesTo ?? CHECK_LABEL[c.type](c),
      exceptions: def.exceptions,
      guide: def.guide,
      references: def.references ?? [],
      custom: true,
    },
    (ctx) => {
      const $: CheerioAPI = c.target === 'source' && ctx.$raw ? ctx.$raw : ctx.$dom;
      let matched;
      try {
        matched = $(c.selector).toArray();
      } catch (err) {
        return skipped(`selector 를 해석하지 못했습니다: ${String((err as Error).message).slice(0, 200)}`);
      }
      const message = (fallback: string) => c.message ?? fallback;
      const out: Occurrence[] = [];
      switch (c.type) {
        case 'forbidden-element':
          for (const el of matched) out.push(occ($, el as any, { message: message('사용하지 않아야 하는 요소입니다.') }));
          break;
        case 'required-element': {
          const min = c.min ?? 1;
          if (matched.length >= min) return pass(`"${c.selector}" 요소 ${matched.length}개`);
          out.push({ message: message(`"${c.selector}" 요소가 ${matched.length}개입니다 (최소 ${min}개 필요).`) });
          break;
        }
        case 'required-attribute':
          for (const el of matched) {
            const value = $(el).attr(c.attribute!);
            if (value === undefined) out.push(occ($, el as any, { message: message(`${c.attribute} 속성이 없습니다.`) }));
            else if (regex && !regex.test(value.slice(0, MAX_TEXT))) {
              out.push(occ($, el as any, { message: message(`${c.attribute} 속성 값 "${truncate(value, 80)}" 이(가) 정해진 형식과 다릅니다.`) }));
            }
          }
          break;
        case 'forbidden-text':
          for (const el of matched) {
            const text = $(el).text().replace(/\s+/g, ' ').slice(0, MAX_TEXT);
            const m = regex!.exec(text);
            if (m) out.push(occ($, el as any, { message: message(`금지된 표현 "${truncate(m[0], 80)}" 이(가) 있습니다.`) }));
          }
          break;
      }
      if (out.length === 0 && matched.length === 0 && c.type !== 'forbidden-element') {
        return pass(`"${c.selector}" 에 해당하는 요소가 없습니다.`);
      }
      return found(out);
    },
  );
}

export interface CustomRuleLoadResult {
  rules: Rule[];
  errors: string[];
}

/** 디렉터리의 *.json 을 읽는다. 잘못된 규칙은 건너뛰고 errors 에 남긴다 (서버는 계속 동작) */
export function loadCustomRules(dir: string = config.customRulesDir, reservedIds: Set<string> = new Set()): CustomRuleLoadResult {
  const rules: Rule[] = [];
  const errors: string[] = [];
  if (!fs.existsSync(dir)) return { rules, errors };
  const seen = new Set(reservedIds);
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    let data: unknown;
    try {
      data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    } catch (err) {
      errors.push(`${file}: JSON 을 읽지 못했습니다 (${(err as Error).message})`);
      continue;
    }
    const list = (data as { rules?: unknown })?.rules;
    if (!Array.isArray(list)) {
      errors.push(`${file}: 최상위에 "rules" 배열이 있어야 합니다.`);
      continue;
    }
    for (const raw of list) {
      try {
        const def = validateCustomRule(raw);
        if (seen.has(def.ruleId)) throw new CustomRuleError(`[${def.ruleId}] 중복된 ruleId 입니다.`);
        seen.add(def.ruleId);
        rules.push(buildCustomRule(def));
      } catch (err) {
        errors.push(`${file}: ${(err as Error).message}`);
      }
    }
  }
  return { rules, errors };
}
