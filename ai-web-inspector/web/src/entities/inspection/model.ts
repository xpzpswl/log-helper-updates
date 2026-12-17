import { useCallback, useEffect, useRef, useState } from 'react';
import type { ComparisonResponse, Inspection, InspectionListItem, MetaResponse } from '@contract';
import { inspectionApi } from './api';

export const isActive = (status: Inspection['status']) => status === 'queued' || status === 'running';

export function useMeta() {
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    inspectionApi.meta().then(setMeta, (e: Error) => setError(e.message));
  }, []);
  return { meta, error };
}

export function useHistory() {
  const [items, setItems] = useState<InspectionListItem[]>([]);
  const refresh = useCallback(() => {
    inspectionApi.list().then(setItems, () => undefined);
  }, []);
  useEffect(refresh, [refresh]);
  // 여러 URL 검수처럼 선택하지 않은 검수가 진행 중이면 목록을 주기적으로 갱신한다
  const anyActive = items.some((i) => isActive(i.status));
  useEffect(() => {
    if (!anyActive) return;
    const t = setInterval(refresh, 2000);
    return () => clearInterval(t);
  }, [anyActive, refresh]);
  return { items, refresh };
}

/** 선택한 검수를 불러오고, 진행 중이면 끝날 때까지 주기적으로 갱신한다 */
export function useInspection(id: string | null, onFinished: () => void) {
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const finishedRef = useRef(onFinished);
  finishedRef.current = onFinished;

  useEffect(() => {
    setInspection(null);
    setError(null);
    if (!id) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const data = await inspectionApi.get(id);
        if (stopped) return;
        setInspection(data);
        if (isActive(data.status)) timer = setTimeout(tick, 700);
        else finishedRef.current();
      } catch (e) {
        if (!stopped) setError((e as Error).message);
      }
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [id]);

  return { inspection, error };
}

/** 완료된 검수를 같은 주소의 이전 검수와 비교한다 (baseId 를 주면 그 검수와 비교) */
export function useComparison(inspection: Inspection | null, baseId: string | null) {
  const [data, setData] = useState<ComparisonResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const id = inspection?.status === 'completed' ? inspection.id : null;
  useEffect(() => {
    setData(null);
    setError(null);
    if (!id) return;
    let stopped = false;
    inspectionApi.compare(id, baseId ?? undefined).then(
      (d) => !stopped && setData(d),
      (e: Error) => !stopped && setError(e.message),
    );
    return () => {
      stopped = true;
    };
  }, [id, baseId]);
  return { data, error };
}
