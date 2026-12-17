import { STATUS_LABEL, type InspectionStatus, type ResultStatus } from '@contract';
import { cx } from '@/shared/lib/format';

export const STATUS_STYLE: Record<ResultStatus, { badge: string; dot: string; text: string; box: string }> = {
  error: { badge: 'bg-red-700 text-white', dot: 'bg-red-700', text: 'text-red-700', box: 'border-red-600 bg-red-600/15' },
  warning: { badge: 'bg-amber-700 text-white', dot: 'bg-amber-600', text: 'text-amber-800', box: 'border-amber-600 bg-amber-500/15' },
  info: { badge: 'bg-blue-700 text-white', dot: 'bg-blue-700', text: 'text-blue-700', box: 'border-blue-600 bg-blue-500/15' },
  manual: { badge: 'bg-violet-700 text-white', dot: 'bg-violet-700', text: 'text-violet-700', box: 'border-violet-600 bg-violet-500/15' },
  pass: { badge: 'bg-green-700 text-white', dot: 'bg-green-700', text: 'text-green-700', box: 'border-green-600 bg-green-500/15' },
  skipped: { badge: 'bg-slate-500 text-white', dot: 'bg-slate-400', text: 'text-slate-600', box: 'border-slate-500 bg-slate-500/15' },
};

export function StatusBadge({ status, className }: { status: ResultStatus; className?: string }) {
  return (
    <span className={cx('inline-flex h-5 min-w-14 shrink-0 items-center justify-center rounded px-1.5 text-xs font-semibold', STATUS_STYLE[status].badge, className)}>
      {STATUS_LABEL[status]}
    </span>
  );
}

const RUN_LABEL: Record<InspectionStatus, string> = { queued: '대기', running: '진행 중', completed: '완료', failed: '실패', cancelled: '중지됨' };
const RUN_STYLE: Record<InspectionStatus, string> = {
  queued: 'text-slate-600',
  running: 'text-blue-700',
  completed: 'text-green-700',
  failed: 'text-red-700',
  cancelled: 'text-slate-600',
};

export function RunStatus({ status }: { status: InspectionStatus }) {
  return <span className={cx('text-xs font-semibold', RUN_STYLE[status])}>{RUN_LABEL[status]}</span>;
}
