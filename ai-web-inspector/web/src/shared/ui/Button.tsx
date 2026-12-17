import type { ButtonHTMLAttributes } from 'react';
import { cx } from '@/shared/lib/format';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

const styles: Record<Variant, string> = {
  primary: 'bg-blue-800 text-white border-blue-800 hover:bg-blue-900 disabled:bg-slate-300 disabled:border-slate-300 disabled:text-slate-600',
  secondary: 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50 disabled:text-slate-400',
  danger: 'bg-white text-red-700 border-red-300 hover:bg-red-50 disabled:text-slate-400 disabled:border-slate-300',
  ghost: 'bg-transparent text-slate-700 border-transparent hover:bg-slate-100',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' }) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded border font-medium whitespace-nowrap disabled:cursor-not-allowed',
        size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-9 px-4 text-sm',
        styles[variant],
        className,
      )}
    />
  );
}
