import { useEffect, useRef, useState } from 'react';
import type { Inspection, Rect, ResultStatus, ViewportInfo } from '@contract';
import { inspectionApi } from '@/entities/inspection/api';
import { STATUS_STYLE } from '@/entities/inspection/StatusBadge';
import { cx } from '@/shared/lib/format';
import { Card } from '@/shared/ui/Card';

export interface Highlight {
  key: string;
  label: string;
  status: ResultStatus;
  rects: Record<string, Rect>;
}

interface Props {
  inspection: Inspection;
  viewports: ViewportInfo[];
  highlight: Highlight | null;
  onClearHighlight: () => void;
}

const ZOOMS = [0.25, 0.5, 0.75, 1];

export function ScreenshotViewer({ inspection, viewports, highlight, onClearHighlight }: Props) {
  const shots = inspection.screenshots ?? [];
  const [width, setWidth] = useState<number>(shots.find((s) => s.viewport === 1280)?.viewport ?? shots[0]?.viewport ?? 1280);
  const [fit, setFit] = useState(true);
  const [zoom, setZoom] = useState(0.5);
  const [enlarged, setEnlarged] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLDivElement>(null);
  const [frameWidth, setFrameWidth] = useState(600);

  // 하이라이트 대상이 현재 해상도에 없으면 좌표가 있는 해상도로 전환
  useEffect(() => {
    if (!highlight) return;
    const available = Object.keys(highlight.rects).map(Number);
    if (available.length && !available.includes(width)) {
      const next = available.find((w) => shots.some((s) => s.viewport === w));
      if (next) setWidth(next);
    }
  }, [highlight]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setFrameWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [enlarged]);

  useEffect(() => {
    markRef.current?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
  }, [highlight, width, fit, zoom, enlarged]);

  if (shots.length === 0) return null;
  const shot = shots.find((s) => s.viewport === width) ?? shots[0];
  const scale = fit ? Math.min(1, (frameWidth - 2) / shot.width) : zoom;
  const rect = highlight?.rects[String(shot.viewport)];
  const vpInfo = (w: number) => viewports.find((v) => v.width === w);

  const groups: { kind: ViewportInfo['kind']; label: string }[] = [
    { kind: 'mobile', label: '모바일' },
    { kind: 'tablet', label: '태블릿' },
    { kind: 'desktop', label: 'PC' },
  ];

  const body = (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2">
        {groups.map((g) => {
          const items = shots.filter((s) => vpInfo(s.viewport)?.kind === g.kind);
          if (items.length === 0) return null;
          return (
            <div key={g.kind} className="flex items-center gap-1" role="group" aria-label={`${g.label} 해상도`}>
              <span className="text-xs font-semibold text-slate-600">{g.label}</span>
              {items.map((s) => (
                <button
                  key={s.viewport}
                  type="button"
                  aria-pressed={s.viewport === shot.viewport}
                  onClick={() => setWidth(s.viewport)}
                  className={cx(
                    'h-7 rounded border px-2 text-xs font-medium tabular-nums',
                    s.viewport === shot.viewport ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
                  )}
                >
                  {s.viewport}
                </button>
              ))}
            </div>
          );
        })}
        <div className="ml-auto flex items-center gap-1" role="group" aria-label="확대 배율">
          <button
            type="button"
            aria-pressed={fit}
            onClick={() => setFit(true)}
            className={cx('h-7 rounded border px-2 text-xs', fit ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-300 bg-white text-slate-700')}
          >
            맞춤
          </button>
          {ZOOMS.map((z) => (
            <button
              key={z}
              type="button"
              aria-pressed={!fit && zoom === z}
              onClick={() => {
                setFit(false);
                setZoom(z);
              }}
              className={cx('h-7 rounded border px-2 text-xs tabular-nums', !fit && zoom === z ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-300 bg-white text-slate-700')}
            >
              {z * 100}%
            </button>
          ))}
        </div>
      </div>

      {highlight && (
        <div className="flex items-center gap-2 border-b border-slate-200 bg-blue-50 px-4 py-1.5 text-xs text-blue-900">
          <span className={cx('size-2 rounded-full', STATUS_STYLE[highlight.status].dot)} aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">
            하이라이트: {highlight.label}
            {!rect && ` — ${shot.viewport}px 화면에서는 위치 정보가 없습니다.`}
          </span>
          <button type="button" onClick={onClearHighlight} className="font-semibold underline">
            해제
          </button>
        </div>
      )}

      <div ref={frameRef} className={cx('overflow-auto bg-slate-200 p-px', enlarged ? 'h-[calc(100vh-9rem)]' : 'max-h-[min(560px,75vh)]')} tabIndex={0} aria-label="스크린샷 영역 (스크롤 가능)">
        <div className="relative mx-auto origin-top-left" style={{ width: shot.width * scale, height: shot.height * scale }}>
          <img
            src={inspectionApi.screenshotUrl(inspection.id, shot.viewport)}
            alt={`${shot.viewport}px 해상도에서 캡처한 페이지 화면`}
            width={shot.width * scale}
            height={shot.height * scale}
            className="block max-w-none bg-white"
          />
          {rect && (
            <div
              ref={markRef}
              className={cx('pointer-events-none absolute border-2', STATUS_STYLE[highlight!.status].box)}
              style={(() => {
                // 화면 밖으로 넘친 요소는 스크린샷 범위 안으로 잘라서 표시한다
                const x1 = Math.max(0, rect.x) * scale - 3;
                const y1 = Math.max(0, rect.y) * scale - 3;
                const x2 = Math.min(shot.width, rect.x + Math.max(rect.width, 2)) * scale + 3;
                const y2 = Math.min(shot.height, rect.y + Math.max(rect.height, 2)) * scale + 3;
                return { left: x1, top: y1, width: Math.max(x2 - x1, 8), height: Math.max(y2 - y1, 8) };
              })()}
            />
          )}
        </div>
      </div>
      <p className="px-4 py-2 text-xs text-slate-600">
        {shot.viewport}×{shot.height}px 전체 페이지{shot.truncated && ' (페이지가 길어 아래쪽 일부는 잘렸습니다)'} · 배율 {Math.round(scale * 100)}%
      </p>
    </>
  );

  const toggle = (
    <button type="button" onClick={() => setEnlarged((v) => !v)} className="h-7 rounded border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 hover:bg-slate-50">
      {enlarged ? '닫기' : '크게 보기'}
    </button>
  );

  if (enlarged) {
    return (
      <div role="dialog" aria-modal="true" aria-label="스크린샷 크게 보기" className="fixed inset-0 z-50 flex flex-col bg-slate-900/60 p-4" onKeyDown={(e) => e.key === 'Escape' && setEnlarged(false)}>
        <Card title="해상도별 스크린샷" actions={toggle} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {body}
        </Card>
      </div>
    );
  }
  return (
    <Card title="해상도별 스크린샷" actions={toggle}>
      {body}
    </Card>
  );
}
