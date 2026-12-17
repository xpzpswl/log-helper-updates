import { inspectionApi } from '@/entities/inspection/api';
import { DEMO } from '@/shared/config';

const link = 'inline-flex h-7 items-center rounded border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 hover:bg-slate-50';

/** baseId: 비교 화면에서 고른 비교 대상 (보고서의 '이전 검수와 비교'에 사용, 없으면 서버가 자동 선택) */
export function ExportButtons({ id, baseId }: { id: string; baseId?: string | null }) {
  if (DEMO) {
    // 데모 화면에서는 파일 다운로드가 막혀 있어 인쇄용 보고서 보기만 제공한다
    return (
      <a className={link} href={inspectionApi.reportUrl(id, 'html')} target="_blank" rel="noopener noreferrer">
        보고서 보기<span className="sr-only"> (새 창)</span>
      </a>
    );
  }
  return (
    <div className="flex flex-wrap gap-1.5" aria-label="보고서 다운로드">
      <a className={link} href={inspectionApi.reportUrl(id, 'json', true, baseId)} download>
        JSON
      </a>
      <a className={link} href={inspectionApi.reportUrl(id, 'csv')} download>
        CSV
      </a>
      <a className={link} href={inspectionApi.reportUrl(id, 'html', true, baseId)} download>
        HTML 보고서
      </a>
      <a className={link} href={inspectionApi.reportUrl(id, 'html', false, baseId)} target="_blank" rel="noopener noreferrer">
        인쇄용 보기<span className="sr-only"> (새 창)</span>
      </a>
    </div>
  );
}
