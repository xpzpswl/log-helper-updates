import { cx } from '@/shared/lib/format';

export function CodeBlock({ code, label, tone = 'neutral' }: { code: string; label?: string; tone?: 'neutral' | 'bad' | 'good' }) {
  return (
    <figure className="m-0 min-w-0">
      {label && (
        <figcaption className={cx('mb-1 text-xs font-semibold', tone === 'bad' ? 'text-red-700' : tone === 'good' ? 'text-green-700' : 'text-slate-600')}>{label}</figcaption>
      )}
      <pre
        tabIndex={0}
        className={cx(
          'max-h-56 overflow-auto rounded border px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap break-all text-slate-800',
          tone === 'bad' ? 'border-red-200 bg-red-50' : tone === 'good' ? 'border-green-200 bg-green-50' : 'border-slate-200 bg-slate-50',
        )}
      >
        {code}
      </pre>
    </figure>
  );
}
