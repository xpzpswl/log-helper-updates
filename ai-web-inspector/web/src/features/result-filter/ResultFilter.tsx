import { STATUS_LABEL, type CategoryId, type CategoryInfo, type ResultStatus, type RuleResult } from '@contract';
import { STATUS_STYLE } from '@/entities/inspection/StatusBadge';
import { cx } from '@/shared/lib/format';
import { STATUS_ORDER, type ResultFilterState } from './model';

interface Props {
  results: RuleResult[];
  categories: CategoryInfo[];
  state: ResultFilterState;
  onToggleCategory: (id: CategoryId) => void;
  onClearCategories: () => void;
  onToggleStatus: (s: ResultStatus) => void;
  onQuery: (q: string) => void;
}

const chip = 'inline-flex h-7 items-center gap-1.5 rounded border px-2.5 text-xs font-medium';
const on = 'border-slate-800 bg-slate-800 text-white';
const off = 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50';

export function ResultFilter({ results, categories, state, onToggleCategory, onClearCategories, onToggleStatus, onQuery }: Props) {
  const issueCount = (id: CategoryId) => results.filter((r) => r.category === id && ['error', 'warning', 'manual', 'info'].includes(r.status)).length;
  const statusCount = (s: ResultStatus) => results.filter((r) => r.status === s && (state.categories.size === 0 || state.categories.has(r.category))).length;

  return (
    <div className="space-y-2 border-b border-slate-200 px-4 py-3">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="카테고리 필터">
        <span className="w-14 text-xs font-semibold text-slate-600">카테고리</span>
        <button type="button" aria-pressed={state.categories.size === 0} onClick={onClearCategories} className={cx(chip, state.categories.size === 0 ? on : off)}>
          전체
        </button>
        {categories.map((c) => (
          <button key={c.id} type="button" aria-pressed={state.categories.has(c.id)} onClick={() => onToggleCategory(c.id)} className={cx(chip, state.categories.has(c.id) ? on : off)}>
            {c.label}
            <span className="tabular-nums opacity-80">{issueCount(c.id)}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="등급 필터">
        <span className="w-14 text-xs font-semibold text-slate-600">등급</span>
        {STATUS_ORDER.map((s) => (
          <button key={s} type="button" aria-pressed={state.statuses.has(s)} onClick={() => onToggleStatus(s)} className={cx(chip, state.statuses.has(s) ? on : off)}>
            <span className={cx('size-2 rounded-full', STATUS_STYLE[s].dot)} aria-hidden="true" />
            {STATUS_LABEL[s]}
            <span className="tabular-nums opacity-80">{statusCount(s)}</span>
          </button>
        ))}
        <label className="ml-auto flex items-center gap-2 text-xs font-semibold text-slate-600">
          검색
          <input
            type="search"
            value={state.query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder="제목, selector, URL"
            className="h-7 w-52 rounded border border-slate-400 bg-white px-2 text-xs font-normal placeholder:text-slate-500"
          />
        </label>
      </div>
    </div>
  );
}
