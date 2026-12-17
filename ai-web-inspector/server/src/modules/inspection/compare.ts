/**
 * 두 검수 결과 비교 (같은 주소의 이전 검수 대비 무엇이 새로 생기고 해결되었는지).
 * 순수 함수로 두어 테스트하기 쉽게 한다.
 */
import type {
  ComparisonChange,
  ComparisonResponse,
  Inspection,
  InspectionListItem,
  Occurrence,
  ResultStatus,
  RuleComparison,
  RuleResult,
} from '../../../../shared/types.ts';

const MAX_LISTED = 20;
const AXE_PREFIX = 'a11y/axe/';
const RANK: Record<ResultStatus, number> = { error: 3, warning: 2, manual: 1, info: 1, pass: 0, skipped: 0 };
const isProblem = (s: ResultStatus | null) => s !== null && RANK[s] > 0;
const ORDER: ComparisonChange[] = ['new', 'worse', 'changed', 'better', 'resolved'];

/**
 * 같은 문제인지 판단하는 키. 위치(selector)나 주소가 있으면 그것으로 판단하고(메시지 속 수치·기준값이 바뀌어도 같은 항목),
 * 규칙이 고정 식별자(key)를 준 항목은 그것으로, 위치 정보가 없는 나머지 항목만 메시지로 비교한다.
 */
const occKey = (o: Occurrence) =>
  o.key ? `key|${o.key}` : o.selector || o.url ? `${o.selector ?? ''}|${o.url ?? ''}` : `msg|${o.message ?? ''}`;

function diffOccurrences(before: Occurrence[], after: Occurrence[]) {
  const b = new Set(before.map(occKey));
  const a = new Set(after.map(occKey));
  return { added: after.filter((o) => !b.has(occKey(o))), removed: before.filter((o) => !a.has(occKey(o))) };
}

export function listItem(i: Inspection): InspectionListItem {
  const { page: _p, results: _r, screenshots: _s, notices: _n, ...item } = i;
  return item;
}

export function compareInspections(base: Inspection, target: Inspection, candidates: InspectionListItem[] = []): ComparisonResponse {
  const notes: string[] = [];
  if (base.profileId !== target.profileId) notes.push(`검수 프로필이 다릅니다 (이전: ${base.profileId}, 이번: ${target.profileId}). 규칙 설정 차이로 생긴 변화가 섞여 있을 수 있습니다.`);
  const shared = target.categories.filter((c) => base.categories.includes(c));
  if (shared.length !== target.categories.length || shared.length !== base.categories.length) {
    notes.push('두 검수의 검수 항목(카테고리)이 달라 공통 항목만 비교했습니다.');
  }
  const inShared = (r: RuleResult) => shared.includes(r.category);
  const before = new Map((base.results ?? []).filter(inShared).map((r) => [r.ruleId, r]));
  const after = new Map((target.results ?? []).filter(inShared).map((r) => [r.ruleId, r]));

  const rules: RuleComparison[] = [];
  let unchangedCount = 0;
  let oneSided = 0;
  for (const ruleId of new Set([...after.keys(), ...before.keys()])) {
    const b = before.get(ruleId) ?? null;
    const a = after.get(ruleId) ?? null;
    // 한쪽에서만 실행된 규칙(프로필에서 끔 등)은 비교할 수 없다.
    // 단, axe-core 결과는 해당 요소가 있을 때만 항목이 생기므로 없는 쪽을 '문제 없음'으로 본다.
    if ((!a || !b) && !ruleId.startsWith(AXE_PREFIX)) {
      oneSided++;
      continue;
    }
    const bs = b?.status ?? null;
    const as = a?.status ?? null;
    const { added, removed } = diffOccurrences(b?.occurrences ?? [], a?.occurrences ?? []);
    let change: ComparisonChange | null = null;
    if (!isProblem(bs) && isProblem(as)) change = 'new';
    else if (isProblem(bs) && !isProblem(as)) change = 'resolved';
    else if (isProblem(bs) && isProblem(as)) {
      if (RANK[as!] > RANK[bs!]) change = 'worse';
      else if (RANK[as!] < RANK[bs!]) change = 'better';
      else if (added.length > 0 || removed.length > 0 || a!.occurrenceCount !== b!.occurrenceCount) {
        change = a!.occurrenceCount > b!.occurrenceCount ? 'worse' : a!.occurrenceCount < b!.occurrenceCount ? 'better' : 'changed';
      }
    }
    if (!change) {
      unchangedCount++;
      continue;
    }
    const ref = (a ?? b)!;
    rules.push({
      ruleId,
      name: ref.name,
      category: ref.category,
      before: bs,
      after: as,
      beforeCount: b?.occurrenceCount ?? 0,
      afterCount: a?.occurrenceCount ?? 0,
      change,
      added: added.slice(0, MAX_LISTED),
      removed: removed.slice(0, MAX_LISTED),
    });
  }
  if (oneSided > 0) notes.push(`한쪽 검수에서만 실행된 규칙 ${oneSided}개(프로필에서 켜거나 끈 규칙 등)는 비교에서 제외했습니다.`);
  rules.sort((x, y) => ORDER.indexOf(x.change) - ORDER.indexOf(y.change) || RANK[y.after ?? 'pass'] - RANK[x.after ?? 'pass']);

  const scoreDelta = base.summary?.score != null && target.summary?.score != null ? target.summary.score - base.summary.score : null;
  return { target: listItem(target), base: listItem(base), candidates, notes, scoreDelta, rules, unchangedCount };
}
