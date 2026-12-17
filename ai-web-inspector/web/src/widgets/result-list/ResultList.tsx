import { useState } from 'react';
import { CATEGORIES, RULE_SOURCE_LABEL, type Occurrence, type RuleResult } from '@contract';
import { StatusBadge } from '@/entities/inspection/StatusBadge';
import { cx } from '@/shared/lib/format';
import { CodeBlock } from '@/shared/ui/CodeBlock';

const categoryLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;

interface Props {
  results: RuleResult[];
  /** 스크린샷에서 위치 보기 */
  onLocate: (occurrence: Occurrence, result: RuleResult) => void;
  locatedKey: string | null;
}

export const occurrenceKey = (r: RuleResult, index: number) => `${r.ruleId}#${index}`;

function OccurrenceItem({ o, index, result, onLocate, active }: { o: Occurrence; index: number; result: RuleResult; onLocate: Props['onLocate']; active: boolean }) {
  const canLocate = !!o.rects && Object.keys(o.rects).length > 0;
  return (
    <li className={cx('rounded border px-3 py-2', active ? 'border-blue-600 bg-blue-50' : 'border-slate-200 bg-white')}>
      <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-start">
        <span className="mt-0.5 hidden text-xs font-semibold text-slate-500 tabular-nums sm:inline">{index + 1}</span>
        <div className="min-w-0 flex-1 space-y-1">
          {o.message && <p className="text-sm text-slate-900">{o.message}</p>}
          <dl className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-slate-600">
            {o.line !== undefined && (
              <div className="flex gap-1">
                <dt className="shrink-0 font-semibold whitespace-nowrap">원본 줄</dt>
                <dd className="tabular-nums">
                  {o.line}
                  {o.column !== undefined && `:${o.column}`}
                </dd>
              </div>
            )}
            {o.viewports && o.viewports.length > 0 && (
              <div className="flex gap-1">
                <dt className="shrink-0 font-semibold whitespace-nowrap">해상도</dt>
                <dd>{o.viewports.map((v) => `${v}px`).join(', ')}</dd>
              </div>
            )}
            {o.selector && (
              <div className="flex min-w-0 gap-1">
                <dt className="shrink-0 font-semibold whitespace-nowrap">Selector</dt>
                <dd className="font-mono break-all text-slate-800">{o.selector}</dd>
              </div>
            )}
          </dl>
          {o.url && <p className="font-mono text-xs break-all text-slate-700">{o.url}</p>}
          {o.html && <CodeBlock code={o.html} label="대상 코드" />}
          {(o.before || o.after) && (
            <div className="grid gap-2 md:grid-cols-2">
              {o.before && <CodeBlock code={o.before} label="수정 전" tone="bad" />}
              {o.after && <CodeBlock code={o.after} label="수정 후" tone="good" />}
            </div>
          )}
        </div>
        {canLocate && (
          <button
            type="button"
            onClick={() => onLocate(o, result)}
            aria-pressed={active}
            className="h-8 shrink-0 self-start rounded border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            화면에서 위치 보기
          </button>
        )}
      </div>
    </li>
  );
}

function ResultItem({ result, onLocate, locatedKey }: { result: RuleResult } & Omit<Props, 'results'>) {
  const [open, setOpen] = useState(false);
  const r = result;
  const hasDetail = r.status !== 'pass' && r.status !== 'skipped';
  const panelId = `detail-${r.ruleId.replace(/[^a-z0-9]/gi, '-')}`;
  return (
    <li className="border-b border-slate-200 last:border-b-0">
      <h3 className="m-0">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={panelId}
          className="flex w-full items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-4 text-left hover:bg-slate-50"
        >
          <StatusBadge status={r.status} />
          <span className="hidden w-24 shrink-0 text-xs text-slate-600 sm:block">{categoryLabel(r.category)}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-slate-900">
              {r.name}
              {r.ruleId.startsWith('custom/') && (
                <span className="ml-2 inline-block rounded border border-violet-300 bg-violet-50 px-1.5 text-[11px] font-medium text-violet-800 align-middle">사용자 정의</span>
              )}
            </span>
            <span className="block text-xs text-slate-600 sm:hidden">{categoryLabel(r.category)}</span>
          </span>
          {r.occurrenceCount > 0 && <span className="shrink-0 rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-slate-700">{r.occurrenceCount}건</span>}
          <span aria-hidden="true" className={cx('shrink-0 text-slate-500 transition-transform', open && 'rotate-90')}>
            ▸
          </span>
        </button>
      </h3>
      {open && (
        <div id={panelId} className="space-y-3 bg-slate-50 px-4 pt-2 pb-4">
          <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
            <dt className="font-semibold text-slate-600">규칙 ID</dt>
            <dd className="font-mono text-slate-800">{r.ruleId}</dd>
            <dt className="font-semibold text-slate-600">판정 근거</dt>
            <dd className="text-slate-800">{RULE_SOURCE_LABEL[r.source]}</dd>
            <dt className="font-semibold text-slate-600">설명</dt>
            <dd className="text-slate-800">{r.description}</dd>
            <dt className="font-semibold text-slate-600">발생 원인</dt>
            <dd className="text-slate-900">{r.cause}</dd>
          </dl>

          {hasDetail && r.occurrences.length > 0 && (
            <div>
              <h4 className="mb-1.5 text-xs font-semibold text-slate-700">발견 위치 ({r.occurrenceCount}건{r.occurrenceCount > r.occurrences.length && `, ${r.occurrences.length}건 표시`})</h4>
              <ol className="space-y-2">
                {r.occurrences.map((o, i) => (
                  <OccurrenceItem key={i} o={o} index={i} result={r} onLocate={onLocate} active={locatedKey === occurrenceKey(r, i)} />
                ))}
              </ol>
            </div>
          )}

          <div className="rounded border border-slate-200 bg-white p-3">
            <h4 className="mb-1 text-xs font-semibold text-slate-700">권장 수정 방법</h4>
            <p className="text-sm text-slate-900">{r.guide.summary}</p>
            {(r.guide.before || r.guide.after) && (
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                {r.guide.before && <CodeBlock code={r.guide.before} label="수정 전 (예시)" tone="bad" />}
                {r.guide.after && <CodeBlock code={r.guide.after} label={r.guide.before ? '수정 후 (예시)' : '예시 코드'} tone="good" />}
              </div>
            )}
          </div>

          {r.references.length > 0 && (
            <div className="text-xs">
              <h4 className="mb-1 font-semibold text-slate-700">관련 검수 기준</h4>
              <ul className="list-disc space-y-0.5 pl-5 text-slate-700">
                {r.references.map((ref) => (
                  <li key={ref} className="break-all">
                    {/^https?:\/\//.test(ref) ? (
                      <a href={ref} target="_blank" rel="noopener noreferrer" className="text-blue-800 underline">
                        {ref}
                        <span className="sr-only"> (새 창)</span>
                      </a>
                    ) : (
                      ref
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export function ResultList({ results, onLocate, locatedKey }: Props) {
  if (results.length === 0) {
    return <p className="px-4 py-8 text-center text-sm text-slate-600">조건에 맞는 검수 결과가 없습니다.</p>;
  }
  return (
    <ul>
      {results.map((r) => (
        <ResultItem key={r.ruleId} result={r} onLocate={onLocate} locatedKey={locatedKey} />
      ))}
    </ul>
  );
}
