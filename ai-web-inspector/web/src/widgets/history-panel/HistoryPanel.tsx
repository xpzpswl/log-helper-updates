import type { InspectionListItem } from '@contract';
import { RunStatus } from '@/entities/inspection/StatusBadge';
import { cx, formatDateTime, shortUrl } from '@/shared/lib/format';
import { Button } from '@/shared/ui/Button';
import { Card } from '@/shared/ui/Card';

interface Props {
  items: InspectionListItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onRerun: (item: InspectionListItem) => void;
  onDelete: (item: InspectionListItem) => void;
}

export function HistoryPanel({ items, selectedId, onSelect, onRerun, onDelete }: Props) {
  return (
    <Card title={`검수 이력 (${items.length})`} className="flex max-h-[calc(100vh-5.5rem)] flex-col">
      {items.length === 0 ? (
        <p className="px-4 py-6 text-sm text-slate-600">아직 검수 이력이 없습니다.</p>
      ) : (
        <ul className="min-h-0 flex-1 divide-y divide-slate-200 overflow-y-auto">
          {items.map((item) => {
            const s = item.summary;
            const selected = item.id === selectedId;
            return (
              <li key={item.id} className={cx('px-3 py-2.5', selected && 'bg-blue-50')}>
                <button type="button" onClick={() => onSelect(item.id)} aria-current={selected ? 'true' : undefined} className="block w-full rounded text-left">
                  <span className="block truncate text-sm font-medium text-slate-900" title={item.url}>
                    {shortUrl(item.url, 40)}
                  </span>
                  <span className="mt-0.5 flex items-center gap-2 text-xs text-slate-600">
                    <RunStatus status={item.status} />
                    <span>{formatDateTime(item.createdAt)}</span>
                  </span>
                  {s && (
                    <span className="mt-1 flex gap-2 text-xs tabular-nums text-slate-700">
                      <span className="font-semibold">{s.score ?? '-'}점</span>
                      <span className="text-red-700">오류 {s.error}</span>
                      <span className="text-amber-800">주의 {s.warning}</span>
                      <span className="text-violet-700">수동 {s.manual}</span>
                    </span>
                  )}
                  {item.status === 'failed' && item.error && <span className="mt-1 line-clamp-2 block text-xs text-red-700">{item.error}</span>}
                </button>
                <div className="mt-1.5 flex gap-1.5">
                  <Button size="sm" onClick={() => onRerun(item)} aria-label={`${shortUrl(item.url, 40)} 재검수`}>
                    재검수
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => onDelete(item)} aria-label={`${shortUrl(item.url, 40)} 기록 삭제`}>
                    삭제
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
