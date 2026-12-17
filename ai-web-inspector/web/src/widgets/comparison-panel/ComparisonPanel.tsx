import { useState } from 'react';
import { COMPARISON_CHANGE_LABEL, STATUS_LABEL, type ComparisonChange, type Inspection, type Occurrence, type RuleComparison } from '@contract';
import { useComparison } from '@/entities/inspection/model';
import { cx, formatDateTime, shortUrl } from '@/shared/lib/format';
import { Card } from '@/shared/ui/Card';

const CHANGE_STYLE: Record<ComparisonChange, string> = {
  new: 'border-red-300 bg-red-50 text-red-800',
  worse: 'border-orange-300 bg-orange-50 text-orange-800',
  changed: 'border-slate-300 bg-slate-50 text-slate-700',
  better: 'border-sky-300 bg-sky-50 text-sky-800',
  resolved: 'border-emerald-300 bg-emerald-50 text-emerald-800',
};
const CHANGES: ComparisonChange[] = ['new', 'worse', 'changed', 'better', 'resolved'];

function OccurrenceLine({ o, onLocate }: { o: Occurrence; onLocate?: () => void }) {
  return (
    <li className="break-all">
      {o.message && <span className="text-slate-800">{o.message}</span>}
      {(o.selector || o.url) && <code className="ml-1 text-[11px] text-slate-500">{o.selector ?? shortUrl(o.url!, 80)}</code>}
      {onLocate && (
        <button type="button" onClick={onLocate} className="ml-2 rounded border border-slate-300 bg-white px-1.5 text-[11px] font-medium text-slate-800 hover:bg-slate-50">
          위치 보기
        </button>
      )}
    </li>
  );
}

function RuleRow({ r, onLocate }: { r: RuleComparison; onLocate: (ruleId: string, o: Occurrence) => void }) {
  const [open, setOpen] = useState(false);
  const status = (s: RuleComparison['before'], n: number) => (s ? `${STATUS_LABEL[s]}${n > 0 ? ` ${n}건` : ''}` : '없음');
  const hasDetail = r.added.length > 0 || r.removed.length > 0;
  return (
    <li className="border-b border-slate-200 last:border-b-0">
      <button
        type="button"
        disabled={!hasDetail}
        aria-expanded={hasDetail ? open : undefined}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2 text-left enabled:hover:bg-slate-50"
      >
        <span className={cx('shrink-0 rounded border px-1.5 text-[11px] font-semibold', CHANGE_STYLE[r.change])}>{COMPARISON_CHANGE_LABEL[r.change]}</span>
        <span className="min-w-0 flex-1 text-sm text-slate-900">{r.name}</span>
        <span className="text-xs tabular-nums text-slate-600">
          {status(r.before, r.beforeCount)} → {status(r.after, r.afterCount)}
        </span>
      </button>
      {open && (
        <div className="space-y-2 px-4 pb-3 text-xs">
          {r.added.length > 0 && (
            <div>
              <p className="font-semibold text-red-800">이번에 새로 발견 ({r.added.length}{r.added.length >= 20 ? '+' : ''})</p>
              <ul className="ml-4 list-disc space-y-0.5">{r.added.map((o, i) => <OccurrenceLine key={i} o={o} onLocate={o.rects && Object.keys(o.rects).length > 0 ? () => onLocate(r.ruleId, o) : undefined} />)}</ul>
            </div>
          )}
          {r.removed.length > 0 && (
            <div>
              <p className="font-semibold text-emerald-800">이번에는 발견되지 않음 ({r.removed.length}{r.removed.length >= 20 ? '+' : ''})</p>
              <ul className="ml-4 list-disc space-y-0.5">{r.removed.map((o, i) => <OccurrenceLine key={i} o={o} />)}</ul>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/** baseId 가 null 이면 서버가 이전 검수를 자동으로 고른다. 선택 상태는 보고서와 공유하려고 페이지가 가진다 */
export function ComparisonPanel({
  inspection,
  baseId,
  onBaseChange,
  onLocate,
}: {
  inspection: Inspection;
  baseId: string | null;
  onBaseChange: (id: string | null) => void;
  /** 새로 발견된 항목의 위치를 스크린샷에서 보기 */
  onLocate: (ruleId: string, occurrence: Occurrence) => void;
}) {
  const { data, error } = useComparison(inspection, baseId);

  if (inspection.status !== 'completed') return null;
  if (error) return <Card title="이전 검수와 비교"><p className="px-4 py-3 text-sm text-red-700">{error}</p></Card>;
  if (!data) return null;
  if (!data.base) {
    return (
      <Card title="이전 검수와 비교">
        <p className="px-4 py-3 text-sm text-slate-600">같은 주소로 완료된 이전 검수가 없습니다. 다시 검수하면 무엇이 새로 생기고 해결되었는지 여기에서 비교합니다.</p>
      </Card>
    );
  }
  const count = (c: ComparisonChange) => data.rules.filter((r) => r.change === c).length;
  const delta = data.scoreDelta;
  return (
    <Card
      title="이전 검수와 비교"
      actions={
        <label className="flex items-center gap-2 text-xs text-slate-700">
          비교 대상
          <select
            className="max-w-56 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
            value={data.base.id}
            onChange={(e) => onBaseChange(e.target.value)}
          >
            {data.candidates.map((c) => (
              <option key={c.id} value={c.id}>
                {formatDateTime(c.createdAt)} · {c.summary?.score ?? '-'}점 · {c.profileId}
              </option>
            ))}
          </select>
        </label>
      }
    >
      <div className="space-y-2 px-4 py-3">
        <p className="text-sm text-slate-800">
          점수 {data.base.summary?.score ?? '-'} → {inspection.summary?.score ?? '-'}
          {delta !== null && (
            <span className={cx('ml-1 font-semibold', delta > 0 ? 'text-emerald-700' : delta < 0 ? 'text-red-700' : 'text-slate-600')}>
              ({delta > 0 ? '+' : ''}
              {delta})
            </span>
          )}
          <span className="ml-2 text-xs text-slate-500">변화 없는 항목 {data.unchangedCount}개</span>
        </p>
        <ul className="flex flex-wrap gap-1.5" aria-label="변화 요약">
          {CHANGES.map((c) => (
            <li key={c} className={cx('rounded border px-2 py-0.5 text-xs', CHANGE_STYLE[c])}>
              {COMPARISON_CHANGE_LABEL[c]} <strong className="tabular-nums">{count(c)}</strong>
            </li>
          ))}
        </ul>
        {data.notes.map((n) => (
          <p key={n} className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900">
            {n}
          </p>
        ))}
      </div>
      {data.rules.length > 0 ? (
        <ul className="border-t border-slate-200">{data.rules.map((r) => <RuleRow key={r.ruleId} r={r} onLocate={onLocate} />)}</ul>
      ) : (
        <p className="border-t border-slate-200 px-4 py-3 text-sm text-slate-600">이전 검수와 결과가 같습니다.</p>
      )}
    </Card>
  );
}
