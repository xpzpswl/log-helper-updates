import { useCallback, useMemo, useState } from 'react';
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
import { Card } from '@/shared/ui/Card';

export function InspectorPage() {
  const { meta, error: metaError } = useMeta();
  const history = useHistory();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { inspection, error } = useInspection(selectedId, history.refresh);
  const [preset, setPreset] = useState<{ url: string; categories: CategoryId[]; profileId: string; nonce: number } | null>(null);
  const [highlight, setHighlight] = useState<Highlight | null>(null);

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

  const cancel = useCallback(() => {
    if (inspection) void inspectionApi.cancel(inspection.id).finally(history.refresh);
  }, [inspection, history]);

  const rerun = (item: InspectionListItem) => {
    setPreset({ url: item.url, categories: item.categories, profileId: item.profileId, nonce: Date.now() });
    void start({ url: item.url, categories: item.categories, profileId: item.profileId }).catch((e: Error) => alert(e.message));
  };

  const remove = async (item: InspectionListItem) => {
    if (!confirm(`이 검수 기록을 삭제할까요?\n${item.url}`)) return;
    try {
      await inspectionApi.remove(item.id);
      if (selectedId === item.id) setSelectedId(null);
      history.refresh();
    } catch (e) {
      alert((e as Error).message);
    }
  };

  const locate = (o: Occurrence, r: RuleResult) => {
    const index = r.occurrences.indexOf(o);
    setHighlight({ key: occurrenceKey(r, index), label: `${r.name} — ${o.selector ?? o.message ?? ''}`, status: r.status, rects: o.rects ?? {} });
    document.getElementById('screenshots')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-300 bg-white">
        <div className="mx-auto flex h-12 max-w-[1600px] items-center gap-3 px-4">
          <h1 className="text-base font-bold text-slate-900">AI Web Inspector</h1>
          <span className="text-xs text-slate-600">URL 기반 웹사이트 자동 검수</span>
        </div>
      </header>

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
          {meta && <InspectionForm meta={meta} current={inspection} preset={preset} onStart={start} onCancel={cancel} />}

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
              <SummaryPanel inspection={inspection} onPickStatus={filter.setOnlyStatus} />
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
