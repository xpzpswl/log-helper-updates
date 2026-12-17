import { useMemo, useState } from 'react';
import type { CategoryId, ResultStatus, RuleResult } from '@contract';

export const STATUS_ORDER: ResultStatus[] = ['error', 'warning', 'manual', 'info', 'pass', 'skipped'];
/** 기본으로 보여 줄 등급 (통과·해당 없음은 숨김) */
const DEFAULT_STATUSES: ResultStatus[] = ['error', 'warning', 'manual', 'info'];

export interface ResultFilterState {
  categories: Set<CategoryId>;
  statuses: Set<ResultStatus>;
  query: string;
}

export function useResultFilter(results: RuleResult[]) {
  const [categories, setCategories] = useState<Set<CategoryId>>(new Set());
  const [statuses, setStatuses] = useState<Set<ResultStatus>>(new Set(DEFAULT_STATUSES));
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return results
      .filter((r) => (categories.size === 0 || categories.has(r.category)) && statuses.has(r.status))
      .filter(
        (r) =>
          !q ||
          r.name.toLowerCase().includes(q) ||
          r.ruleId.toLowerCase().includes(q) ||
          r.occurrences.some((o) => `${o.message ?? ''} ${o.selector ?? ''} ${o.url ?? ''} ${o.html ?? ''}`.toLowerCase().includes(q)),
      )
      .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status));
  }, [results, categories, statuses, query]);

  const toggle = <T,>(set: Set<T>, value: T): Set<T> => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    return next;
  };

  return {
    state: { categories, statuses, query } satisfies ResultFilterState,
    filtered,
    toggleCategory: (id: CategoryId) => setCategories((s) => toggle(s, id)),
    clearCategories: () => setCategories(new Set()),
    toggleStatus: (s: ResultStatus) => setStatuses((prev) => toggle(prev, s)),
    setOnlyStatus: (s: ResultStatus) => setStatuses(new Set([s])),
    setQuery,
  };
}
