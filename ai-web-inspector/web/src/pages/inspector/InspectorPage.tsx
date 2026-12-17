import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CategoryId, InspectionListItem, Occurrence, RuleResult } from '@contract';
import { inspectionApi } from '@/entities/inspection/api';
import { isActive, useHistory, useInspection, useMeta } from '@/entities/inspection/model';
import { RunStatus } from '@/entities/inspection/StatusBadge';
import { ResultFilter } from '@/features/result-filter/ResultFilter';
import { useResultFilter } from '@/features/result-filter/model';
import { InspectionForm } from '@/features/start-inspection/InspectionForm';
import { HistoryPanel } from '@/widgets/history-panel/HistoryPanel';
import { occurrenceKey, ResultList } from '@/widgets/result-list/ResultList';
import { ScreenshotViewer, type Highlight } from '@/widgets/screenshot-viewer/ScreenshotViewer';
import { SummaryPanel } from '@/widgets/summary-panel/SummaryPanel';
import { ComparisonPanel } from '@/widgets/comparison-panel/ComparisonPanel';
import { DEMO } from '@/shared/config';
import { Card } from '@/shared/ui/Card';

export function InspectorPage() {
  const { meta, error: metaError } = useMeta();
  const history = useHistory();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { inspection, error } = useInspection(selectedId, history.refresh);
  const [preset, setPreset] = useState<{ url: string; categories: CategoryId[]; profileId: string; nonce: number } | null>(null);
  const [highlight, setHighlight] = useState<Highlight | null>(null);
  /** 비교 대상으로 고른 이전 검수 (null 이면 서버가 자동 선택). 보고서 다운로드에도 쓴다 */
  const [compareBaseId, setCompareBaseId] = useState<string | null>(null);
  useEffect(() => setCompareBaseId(null), [selectedId]);
  const [notice, setNotice] = useState<string | null>(null);

  // 데모: 처음 열면 가장 최근 검수 결과를 바로 보여 준다
  useEffect(() => {
    if (DEMO && selectedId === null && history.items.length > 0) setSelectedId(history.items[0].id);
  }, [history.items]); // eslint-disable-line react-hooks/exhaustive-deps

  const results = useMemo(() => inspection?.results ?? [], [inspection?.results]);
  const filter = useResultFilter(results);

  const start = useCallback(
    async (input: { url: string; categories: CategoryId[]; profileId: string }) => {
      const created = await inspectionApi.start(input);
      setHighlight(null);
      setSelectedId(created.id);
      history.refresh();
    },
    [history],
  );

  const startBatch = useCallback(
    async (input: { urls: string[]; categories: CategoryId[]; profileId: string }) => {
      const { items } = await inspectionApi.startBatch(input);
      const accepted = items.filter((i) => i.id);
      const rejected = items.filter((i) => i.error);
      if (accepted[0]) {
        setHighlight(null);
        setSelectedId(accepted[0].id!);
      }
      history.refresh();
      setNotice(
        `${accepted.length}개 URL 검수를 접수했습니다. 진행 상황은 검수 이력에서 확인하세요.` +
          (rejected.length > 0 ? ` 접수하지 못한 URL ${rejected.length}개: ${rejected.map((r) => `${r.url} (${r.error})`).join(', ')}` : ''),
      );
    },
    [history],
  );

  const cancel = useCallback(() => {
    if (inspection) void inspectionApi.cancel(inspection.id).finally(history.refresh);
  }, [inspection, history]);

  const rerun = (item: InspectionListItem) => {
    setPreset({ url: item.url, categories: item.categories, profileId: item.profileId, nonce: Date.now() });
    void start({ url: item.url, categories: item.categories, profileId: item.profileId }).catch((e: Error) => setNotice(e.message));
  };

  const remove = async (item: InspectionListItem) => {
    if (DEMO) return setNotice('읽기 전용 데모에서는 기록을 삭제할 수 없습니다.');
    if (!confirm(`이 검수 기록을 삭제할까요?\n${item.url}`)) return;
    try {
      await inspectionApi.remove(item.id);
      if (selectedId === item.id) setSelectedId(null);
      history.refresh();
    } catch (e) {
      setNotice((e as Error).message);
    }
  };

  const locate = (o: Occurrence, r: RuleResult) => {
    const index = r.occurrences.indexOf(o);
    setHighlight({ key: occurrenceKey(r, index), label: `${r.name} — ${o.selector ?? o.message ?? ''}`, status: r.status, rects: o.rects ?? {} });
    document.getElementById('screenshots')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  /** 비교 화면의 '새로 발견' 항목 → 이번 검수 결과의 같은 항목으로 하이라이트 */
  const locateFromComparison = (ruleId: string, o: Occurrence) => {
    const r = results.find((x) => x.ruleId === ruleId);
    const match = r?.occurrences.find((x) => x.selector === o.selector && x.url === o.url);
    if (r && match) return locate(match, r);
    if (r) {
      setHighlight({ key: `cmp:${ruleId}:${o.selector ?? ''}`, label: `${r.name} — ${o.selector ?? o.message ?? ''}`, status: r.status, rects: o.rects ?? {} });
      document.getElementById('screenshots')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-300 bg-white">
        <div className="mx-auto flex h-12 max-w-[1600px] items-center gap-3 px-4">
          <h1 className="text-base font-bold text-slate-900">AI Web Inspector</h1>
          <span className="text-xs text-slate-600">URL 기반 웹사이트 자동 검수</span>
        </div>
      </header>
      {DEMO && (
        <p className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-xs text-amber-900">
          읽기 전용 데모입니다. 동봉된 테스트 페이지를 실제로 검수한 결과를 보여 주며, 새 검수는 PC에서 프로그램을 실행해야 합니다.
        </p>
      )}

      <div className="mx-auto grid max-w-[1600px] gap-4 p-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="order-2 lg:order-1 lg:sticky lg:top-4 lg:self-start">
          <HistoryPanel items={history.items} selectedId={selectedId} onSelect={(id) => { setHighlight(null); setSelectedId(id); }} onRerun={rerun} onDelete={remove} />
        </aside>

        <main className="order-1 min-w-0 space-y-4 lg:order-2">
          {metaError && (
            <p role="alert" className="rounded border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
              {metaError}
            </p>
          )}
          {meta && <InspectionForm meta={meta} current={inspection} preset={preset} onStart={start} onStartBatch={startBatch} onCancel={cancel} />}

          {meta && meta.customRuleErrors?.length > 0 && (
            <details className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <summary className="cursor-pointer font-semibold">사용자 정의 규칙 {meta.customRuleErrors.length}건을 불러오지 못했습니다 (나머지 규칙으로 검수합니다)</summary>
              <ul className="mt-1 ml-4 list-disc text-xs">
                {meta.customRuleErrors.map((e) => (
                  <li key={e} className="break-all">{e}</li>
                ))}
              </ul>
              <p className="mt-1 text-xs">규칙 파일을 고친 뒤 서버를 다시 시작하세요. 형식은 docs/RULES.md 의 "선언형 사용자 정의 규칙"을 참고하세요.</p>
            </details>
          )}
          {notice && (
            <p role="alert" className="flex items-start gap-3 rounded border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <span className="flex-1">{notice}</span>
              <button type="button" onClick={() => setNotice(null)} className="font-semibold underline">
                닫기
              </button>
            </p>
          )}
          {error && (
            <p role="alert" className="rounded border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </p>
          )}

          {!selectedId && (
            <Card>
              <div className="px-4 py-10 text-center text-sm text-slate-600">
                <p>검수할 URL을 입력하고 검수 시작 버튼을 누르세요.</p>
                <p className="mt-1">왼쪽 검수 이력에서 이전 결과를 다시 볼 수 있습니다.</p>
              </div>
            </Card>
          )}

          {inspection && (inspection.status === 'failed' || inspection.status === 'cancelled') && (
            <Card>
              <div className="flex flex-wrap items-center gap-3 px-4 py-4 text-sm">
                <RunStatus status={inspection.status} />
                <span className="break-all text-slate-900">{inspection.url}</span>
                <p className="w-full text-slate-800">{inspection.error}</p>
              </div>
            </Card>
          )}

          {inspection && isActive(inspection.status) && (
            <Card>
              <p className="px-4 py-6 text-center text-sm text-slate-700" aria-live="polite">
                {inspection.url} 검수 중… ({inspection.progress.step})
              </p>
            </Card>
          )}

          {inspection?.status === 'completed' && meta && (
            <>
              <SummaryPanel inspection={inspection} onPickStatus={filter.setOnlyStatus} compareBaseId={compareBaseId} />
              <ComparisonPanel inspection={inspection} baseId={compareBaseId} onBaseChange={setCompareBaseId} onLocate={locateFromComparison} />
              <Card title="상세 검수 결과">
                <ResultFilter
                  results={results}
                  categories={meta.categories.filter((c) => inspection.categories.includes(c.id))}
                  state={filter.state}
                  onToggleCategory={filter.toggleCategory}
                  onClearCategories={filter.clearCategories}
                  onToggleStatus={filter.toggleStatus}
                  onQuery={filter.setQuery}
                />
                <p className="px-4 pt-2 text-xs text-slate-600" aria-live="polite">
                  {filter.filtered.length}개 항목 표시 · 같은 규칙에 해당하는 요소는 하나로 묶어 표시합니다.
                </p>
                <ResultList results={filter.filtered} onLocate={locate} locatedKey={highlight?.key ?? null} />
              </Card>
              <div id="screenshots" className="scroll-mt-4">
                <ScreenshotViewer inspection={inspection} viewports={meta.viewports} highlight={highlight} onClearHighlight={() => setHighlight(null)} />
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
