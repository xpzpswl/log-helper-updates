import { useEffect, useState, type FormEvent } from 'react';
import type { CategoryId, Inspection, MetaResponse } from '@contract';
import { isActive } from '@/entities/inspection/model';
import { Button } from '@/shared/ui/Button';
import { Card } from '@/shared/ui/Card';

interface Props {
  meta: MetaResponse;
  current: Inspection | null;
  /** 이력에서 "재검수"를 눌렀을 때 채워 넣을 값 */
  preset: { url: string; categories: CategoryId[]; profileId: string; nonce: number } | null;
  onStart: (input: { url: string; categories: CategoryId[]; profileId: string }) => Promise<void>;
  onStartBatch: (input: { urls: string[]; categories: CategoryId[]; profileId: string }) => Promise<void>;
  onCancel: () => void;
}

/** 서버 대기열 한도와 같게 맞춘다 (서버가 최종 검증) */
const MAX_BATCH = 10;

export function InspectionForm({ meta, current, preset, onStart, onStartBatch, onCancel }: Props) {
  const [url, setUrl] = useState('');
  const [multi, setMulti] = useState(false);
  const [urlList, setUrlList] = useState('');
  const [categories, setCategories] = useState<CategoryId[]>(meta.categories.map((c) => c.id));
  const [profileId, setProfileId] = useState(meta.profiles.some((p) => p.id === 'general') ? 'general' : (meta.profiles[0]?.id ?? 'general'));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!preset) return;
    setMulti(false);
    setUrl(preset.url);
    setCategories(preset.categories);
    setProfileId(preset.profileId);
  }, [preset]);

  const running = current !== null && isActive(current.status);
  const allChecked = categories.length === meta.categories.length;

  const toggle = (id: CategoryId) => setCategories((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const urls = [...new Set(urlList.split(/\s*\n\s*/).map((u) => u.trim()).filter(Boolean))];
    if (multi ? urls.length === 0 : !url.trim()) return setError('검수할 URL을 입력해 주세요.');
    if (multi && urls.length > MAX_BATCH) return setError(`한 번에 최대 ${MAX_BATCH}개까지 검수할 수 있습니다 (지금 ${urls.length}개).`);
    if (categories.length === 0) return setError('검수 항목을 하나 이상 선택해 주세요.');
    setSubmitting(true);
    try {
      if (multi) await onStartBatch({ urls, categories, profileId });
      else await onStart({ url: url.trim(), categories, profileId });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card>
      <form onSubmit={submit} className="space-y-4 p-4" noValidate>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-64 flex-1">
            <div className="mb-1 flex items-center justify-between gap-2">
              <label htmlFor="target-url" className="block text-xs font-semibold text-slate-700">
                {multi ? `검수 대상 URL (한 줄에 하나, 최대 ${MAX_BATCH}개)` : '검수 대상 URL'}
              </label>
              <label className="flex items-center gap-1 text-xs text-slate-700">
                <input type="checkbox" className="size-3.5" checked={multi} onChange={(e) => setMulti(e.target.checked)} />
                여러 URL
              </label>
            </div>
            {multi ? (
              <textarea
                id="target-url"
                rows={4}
                spellCheck={false}
                value={urlList}
                onChange={(e) => setUrlList(e.target.value)}
                placeholder={'https://example.com\nhttps://example.com/about'}
                aria-describedby={error ? 'form-error' : undefined}
                aria-invalid={error ? true : undefined}
                className="w-full rounded border border-slate-400 bg-white px-3 py-2 font-mono text-sm placeholder:text-slate-500"
              />
            ) : (
              <input
                id="target-url"
                type="text"
                inputMode="url"
                autoComplete="url"
                spellCheck={false}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com 또는 view-source:https://example.com"
                aria-describedby={error ? 'form-error' : undefined}
                aria-invalid={error ? true : undefined}
                className="h-9 w-full rounded border border-slate-400 bg-white px-3 text-sm placeholder:text-slate-500"
              />
            )}
          </div>
          <div>
            <label htmlFor="profile" className="mb-1 block text-xs font-semibold text-slate-700">
              검수 프로필
            </label>
            <select id="profile" value={profileId} onChange={(e) => setProfileId(e.target.value)} className="h-9 rounded border border-slate-400 bg-white px-2 text-sm">
              {meta.profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <Button type="submit" variant="primary" disabled={submitting || running}>
              검수 시작
            </Button>
            <Button variant="danger" disabled={!running} onClick={onCancel}>
              검수 중지
            </Button>
          </div>
        </div>

        <fieldset>
          <legend className="mb-1.5 text-xs font-semibold text-slate-700">검수 항목</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <label className="flex items-center gap-1.5 text-sm font-medium">
              <input type="checkbox" className="size-4" checked={allChecked} onChange={() => setCategories(allChecked ? [] : meta.categories.map((c) => c.id))} />
              전체
            </label>
            {meta.categories.map((c) => (
              <label key={c.id} className="flex items-center gap-1.5 text-sm" title={c.description}>
                <input type="checkbox" className="size-4" checked={categories.includes(c.id)} onChange={() => toggle(c.id)} />
                {c.label}
              </label>
            ))}
          </div>
        </fieldset>

        {error && (
          <p id="form-error" role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </p>
        )}

        {current && running && (
          <div>
            <div className="mb-1 flex justify-between text-xs text-slate-700">
              <span aria-live="polite">{current.progress.step || '준비 중'}</span>
              <span>{current.progress.percent}%</span>
            </div>
            <div
              role="progressbar"
              aria-label="검수 진행률"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={current.progress.percent}
              className="h-2 overflow-hidden rounded bg-slate-200"
            >
              <div className="h-full bg-blue-800 transition-[width] duration-300" style={{ width: `${current.progress.percent}%` }} />
            </div>
          </div>
        )}
      </form>
    </Card>
  );
}
