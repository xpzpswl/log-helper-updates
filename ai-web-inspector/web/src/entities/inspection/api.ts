import type { ComparisonResponse, Inspection, InspectionListItem, MetaResponse, StartBatchRequest, StartBatchResponse, StartInspectionRequest } from '@contract';
import { api, ApiError } from '@/shared/api/client';
import { DEMO } from '@/shared/config';

async function demoJson<T>(path: string): Promise<T> {
  const res = await fetch(`demo/${path}`);
  if (!res.ok) throw new ApiError('데모 데이터를 불러오지 못했습니다.', res.status);
  return (await res.json()) as T;
}

const demoOnly = () => Promise.reject(new ApiError('읽기 전용 데모에서는 새 검수·중지·삭제를 할 수 없습니다. PC에서 프로그램을 실행해 주세요.', 0));

export const inspectionApi = DEMO
  ? {
      meta: () => demoJson<MetaResponse>('meta.json'),
      list: () => demoJson<InspectionListItem[]>('inspections.json'),
      get: (id: string) => demoJson<Inspection>(`inspections/${encodeURIComponent(id)}.json`),
      // 데모에는 미리 저장한 자동 비교 결과만 있다 (없으면 null → 화면에서 비교 영역을 숨긴다)
      compare: (id: string, baseId?: string): Promise<ComparisonResponse | null> =>
        demoJson<ComparisonResponse>(`compare/${encodeURIComponent(id)}.json`).then(
          (c) => (baseId && c.base?.id !== baseId ? null : c),
          () => null,
        ),
      start: (_body: StartInspectionRequest): Promise<Inspection> => demoOnly(),
      startBatch: (_body: StartBatchRequest): Promise<StartBatchResponse> => demoOnly(),
      cancel: (_id: string): Promise<{ cancelled: boolean }> => demoOnly(),
      remove: (_id: string): Promise<void> => demoOnly(),
      screenshotUrl: (id: string, width: number) => `demo/shots/${encodeURIComponent(id)}/${width}.jpg`,
      reportUrl: (id: string, format: 'json' | 'csv' | 'html', _download = true, _baseId?: string | null) => `demo/reports/${encodeURIComponent(id)}.${format}`,
    }
  : {
      meta: () => api<MetaResponse>('/meta'),
      list: () => api<InspectionListItem[]>('/inspections'),
      get: (id: string) => api<Inspection>(`/inspections/${id}`),
      compare: (id: string, baseId?: string): Promise<ComparisonResponse | null> =>
        api<ComparisonResponse>(`/inspections/${id}/compare${baseId ? `?base=${encodeURIComponent(baseId)}` : ''}`),
      start: (body: StartInspectionRequest) => api<Inspection>('/inspections', { method: 'POST', body: JSON.stringify(body) }),
      startBatch: (body: StartBatchRequest) => api<StartBatchResponse>('/inspections/batch', { method: 'POST', body: JSON.stringify(body) }),
      cancel: (id: string) => api<{ cancelled: boolean }>(`/inspections/${id}/cancel`, { method: 'POST' }),
      remove: (id: string) => api<void>(`/inspections/${id}`, { method: 'DELETE' }),
      screenshotUrl: (id: string, width: number) => `/api/inspections/${id}/screenshots/${width}`,
      reportUrl: (id: string, format: 'json' | 'csv' | 'html', download = true, baseId?: string | null) => {
        const q = new URLSearchParams();
        if (!download) q.set('download', '0');
        if (baseId) q.set('base', baseId);
        const qs = q.toString();
        return `/api/inspections/${id}/report.${format}${qs ? `?${qs}` : ''}`;
      },
    };
