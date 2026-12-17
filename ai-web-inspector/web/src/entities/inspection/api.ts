import type { Inspection, InspectionListItem, MetaResponse, StartInspectionRequest } from '@contract';
import { api } from '@/shared/api/client';

export const inspectionApi = {
  meta: () => api<MetaResponse>('/meta'),
  list: () => api<InspectionListItem[]>('/inspections'),
  get: (id: string) => api<Inspection>(`/inspections/${id}`),
  start: (body: StartInspectionRequest) => api<Inspection>('/inspections', { method: 'POST', body: JSON.stringify(body) }),
  cancel: (id: string) => api<{ cancelled: boolean }>(`/inspections/${id}/cancel`, { method: 'POST' }),
  remove: (id: string) => api<void>(`/inspections/${id}`, { method: 'DELETE' }),
  screenshotUrl: (id: string, width: number) => `/api/inspections/${id}/screenshots/${width}`,
  reportUrl: (id: string, format: 'json' | 'csv' | 'html', download = true) => `/api/inspections/${id}/report.${format}${download ? '' : '?download=0'}`,
};
