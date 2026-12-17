/**
 * 규칙 실행 엔진.
 * 수집 결과(PageSnapshot)에 대해 선택된 카테고리·프로필의 규칙을 실행하고 RuleResult 목록을 만든다.
 * 규칙 하나가 예외를 던져도 다른 규칙은 계속 실행된다.
 */
import * as cheerio from 'cheerio';
import type { CategoryId, Rect, ResultStatus, RuleResult, Summary } from '../../../../shared/types.ts';
import type { PageSnapshot } from '../collector/types.ts';
import { resolveProfile } from './profiles.ts';
import { allRules } from './registry.ts';
import type { RuleContext, RuleOutcome } from './types.ts';

const MAX_OCCURRENCES = 50;

const DEFAULT_CAUSE: Record<ResultStatus, string> = {
  error: '문제가 발견되었습니다.',
  warning: '주의가 필요한 항목이 발견되었습니다.',
  info: '권장사항이 있습니다.',
  pass: '문제가 발견되지 않았습니다.',
  manual: '자동으로 판정할 수 없어 직접 확인이 필요합니다.',
  skipped: '적용 대상이 아닙니다.',
};

export async function runRules(snapshot: PageSnapshot, categories: Set<CategoryId>, profileId: string): Promise<RuleResult[]> {
  const settings = resolveProfile(profileId);
  const $raw = snapshot.rawHtml !== null ? cheerio.load(snapshot.rawHtml, { sourceCodeLocationInfo: true }) : null;
  const $dom = cheerio.load(snapshot.renderedHtml);
  let finalUrl: URL;
  try {
    finalUrl = new URL(snapshot.page.finalUrl);
  } catch {
    finalUrl = new URL(snapshot.page.requestedUrl);
  }

  const results: RuleResult[] = [];
  for (const rule of allRules) {
    const { meta } = rule;
    if (!categories.has(meta.category)) continue;
    const setting = settings.get(meta.ruleId);
    if (!(setting?.enabled ?? meta.enabled)) continue;
    const baseSeverity = setting?.severity ?? meta.severity;
    const ctx: RuleContext = { snapshot, $raw, $dom, finalUrl, options: setting?.options ?? {} };

    let outcomes: RuleOutcome[];
    try {
      const out = await rule.check(ctx);
      outcomes = Array.isArray(out) ? out : [out];
    } catch (err) {
      console.error(`[rule:${meta.ruleId}]`, err);
      outcomes = [{ status: 'skipped', cause: `규칙 실행 중 오류가 발생해 판정하지 못했습니다: ${String((err as Error).message).slice(0, 200)}` }];
    }

    for (const outcome of outcomes) {
      const o = outcome.override ?? {};
      // 프로필이 심각도를 지정했으면 규칙 내부의 조정보다 우선한다
      const severity = setting?.severity ?? o.severity ?? baseSeverity;
      const all = outcome.occurrences ?? [];
      const status: ResultStatus = outcome.status ?? (all.length > 0 ? severity : 'pass');
      results.push({
        ruleId: o.ruleId ?? meta.ruleId,
        category: meta.category,
        name: o.name ?? meta.name,
        description: o.description ?? meta.description,
        severity,
        status,
        source: meta.source,
        cause: outcome.cause ?? DEFAULT_CAUSE[status],
        guide: o.guide ?? meta.guide,
        references: o.references ?? meta.references,
        occurrences: all.slice(0, MAX_OCCURRENCES),
        occurrenceCount: all.length,
      });
    }
  }

  if ($raw) attachSourceLines(results, $raw);
  return results;
}

/** 렌더링 DOM 기준 selector 가 원본 HTML 에서도 하나로 특정되면 원본 줄 번호를 붙인다 */
function attachSourceLines(results: RuleResult[], $raw: cheerio.CheerioAPI): void {
  const cache = new Map<string, { line?: number; column?: number }>();
  for (const result of results) {
    for (const o of result.occurrences) {
      if (o.line !== undefined || !o.selector) continue;
      let loc = cache.get(o.selector);
      if (!loc) {
        loc = {};
        try {
          const hit = $raw(o.selector);
          const src = hit.length === 1 ? (hit.get(0) as any)?.sourceCodeLocation : null;
          if (src) loc = { line: src.startLine, column: src.startCol };
        } catch {
          /* cheerio 가 해석하지 못하는 selector */
        }
        cache.set(o.selector, loc);
      }
      if (loc.line !== undefined) Object.assign(o, loc);
    }
  }
}

/** 하이라이트 좌표가 필요한 selector 목록 */
/** 하이라이트 좌표를 구해야 하는 selector (해상도별 검사 결과는 이미 해상도별 좌표가 있으므로 제외) */
export function selectorsToLocate(results: RuleResult[]): string[] {
  const set = new Set<string>();
  for (const r of results) {
    if (r.status === 'pass' || r.status === 'skipped') continue;
    for (const o of r.occurrences) {
      if (o.selector && !o.viewports?.length) set.add(o.selector);
    }
  }
  return Array.from(set);
}

/** 해상도별로 구한 좌표를 결과에 넣는다. 규칙이 이미 기록한 좌표는 덮어쓰지 않는다. */
export function applyLocatedRects(results: RuleResult[], byViewport: Record<string, Record<string, Rect>>): void {
  for (const r of results) {
    for (const o of r.occurrences) {
      if (!o.selector || o.viewports?.length) continue;
      for (const [width, rects] of Object.entries(byViewport)) {
        const rect = rects[o.selector];
        if (rect && !o.rects?.[width]) o.rects = { ...(o.rects ?? {}), [width]: rect };
      }
    }
  }
}

/**
 * 종합 점수 = 판정된 항목(통과·주의·오류) 중 통과 비율.
 * 통과 1점, 주의 0.5점, 오류 0점. 권장/수동 확인/해당 없음은 점수에서 제외한다.
 */
export function summarize(results: RuleResult[], durationMs: number): Summary {
  const count = (s: ResultStatus) => results.filter((r) => r.status === s).length;
  const error = count('error');
  const warning = count('warning');
  const passCount = count('pass');
  const judged = error + warning + passCount;
  return {
    score: judged > 0 ? Math.round(((passCount + warning * 0.5) / judged) * 100) : null,
    total: results.length,
    error,
    warning,
    info: count('info'),
    pass: passCount,
    manual: count('manual'),
    skipped: count('skipped'),
    durationMs,
  };
}
