import type { Inspection, ResultStatus } from '@contract';
import { STATUS_STYLE } from '@/entities/inspection/StatusBadge';
import { ExportButtons } from '@/features/export-report/ExportButtons';
import { cx, formatDateTime, formatDuration } from '@/shared/lib/format';
import { Card } from '@/shared/ui/Card';

function Stat({ label, value, status, onClick }: { label: string; value: string | number; status?: ResultStatus; onClick?: () => void }) {
  const body = (
    <>
      <span className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
        {status && <span className={cx('size-2 rounded-full', STATUS_STYLE[status].dot)} aria-hidden="true" />}
        {label}
      </span>
      <span className={cx('mt-1 block text-2xl font-semibold tabular-nums', status ? STATUS_STYLE[status].text : 'text-slate-900')}>{value}</span>
    </>
  );
  const cls = 'min-w-0 rounded border border-slate-200 bg-white px-3 py-2.5 text-left';
  return onClick ? (
    <button type="button" onClick={onClick} className={cx(cls, 'hover:border-slate-400')} title={`${label} 항목만 보기`}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function SummaryPanel({
  inspection,
  onPickStatus,
  compareBaseId = null,
}: {
  inspection: Inspection;
  onPickStatus: (s: ResultStatus) => void;
  /** 비교 화면에서 고른 비교 대상 (보고서에 반영) */
  compareBaseId?: string | null;
}) {
  const s = inspection.summary;
  const page = inspection.page;
  if (!s || !page) return null;
  const scoreTone = s.score === null ? 'text-slate-600' : s.score >= 90 ? 'text-green-700' : s.score >= 70 ? 'text-amber-800' : 'text-red-700';

  return (
    <Card title="검수 요약" actions={<ExportButtons id={inspection.id} baseId={compareBaseId} />}>
      <div className="flex flex-col gap-3 p-4 sm:flex-row">
        <div className="flex shrink-0 flex-row items-baseline justify-center gap-2 rounded border border-slate-200 px-3 py-3 sm:w-36 sm:flex-col sm:items-center">
          <span className="text-xs font-medium text-slate-600">종합 검수 점수</span>
          <span className={cx('text-4xl font-semibold tabular-nums', scoreTone)}>{s.score ?? '-'}</span>
          <span className="text-xs text-slate-600">/ 100</span>
        </div>
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 min-[480px]:grid-cols-3 xl:grid-cols-7">
          <Stat label="전체 항목" value={s.total} />
          <Stat label="오류" value={s.error} status="error" onClick={() => onPickStatus('error')} />
          <Stat label="주의" value={s.warning} status="warning" onClick={() => onPickStatus('warning')} />
          <Stat label="통과" value={s.pass} status="pass" onClick={() => onPickStatus('pass')} />
          <Stat label="수동 확인" value={s.manual} status="manual" onClick={() => onPickStatus('manual')} />
          <Stat label="권장" value={s.info} status="info" onClick={() => onPickStatus('info')} />
          <Stat label="소요 시간" value={formatDuration(s.durationMs)} />
        </div>
      </div>

      <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 sm:grid-cols-[7rem_minmax(0,1fr)] gap-y-1 border-t border-slate-200 px-4 py-3 text-xs">
        <dt className="font-semibold text-slate-600">최종 URL</dt>
        <dd className="break-all text-slate-900">
          {page.finalUrl} <span className="text-slate-600">(HTTP {page.httpStatus ?? '-'})</span>
        </dd>
        <dt className="font-semibold text-slate-600">페이지 제목</dt>
        <dd className="text-slate-900">{page.title || <span className="text-red-700">(제목 없음)</span>}</dd>
        <dt className="font-semibold text-slate-600">검수 정보</dt>
        <dd className="text-slate-900">
          {formatDateTime(inspection.createdAt)} · 프로필 {inspection.profileId} · 로딩 {formatDuration(page.loadMs)}
          {page.loadTimedOut && ' (타임아웃)'} · 요청 {page.requestCount}건 · 원본 HTML {(page.rawHtmlBytes / 1024).toFixed(1)}KB
          {page.redirects.length > 0 && ` · 리다이렉트 ${page.redirects.length}회`}
        </dd>
        {page.performance && (
          <>
            <dt className="font-semibold text-slate-600">로딩 성능</dt>
            <dd className="text-slate-900">
              {[
                page.performance.lcp !== null && `LCP ${formatDuration(page.performance.lcp)}`,
                page.performance.cls !== null && `CLS ${page.performance.cls.toFixed(3)}`,
                page.performance.fcp !== null && `FCP ${formatDuration(page.performance.fcp)}`,
                page.performance.ttfb !== null && `TTFB ${formatDuration(page.performance.ttfb)}`,
                `전송량 ${Math.round(page.performance.transferBytes / 1024).toLocaleString()}KB`,
              ]
                .filter(Boolean)
                .join(' · ')}
              <span className="block text-slate-500">검수 서버에서 한 번 측정한 값이라 실제 사용자 환경과 다를 수 있습니다.</span>
            </dd>
          </>
        )}
      </dl>
      <p className="border-t border-slate-200 px-4 py-2 text-xs text-slate-600">
        점수 = 판정된 항목(통과·주의·오류) 중 통과 비율 (주의는 0.5점). 권장·수동 확인·해당 없음 항목은 점수에 포함하지 않습니다.
      </p>
      {(inspection.notices ?? []).length > 0 && (
        <ul className="border-t border-slate-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          {inspection.notices!.map((n) => (
            <li key={n}>※ {n}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}
