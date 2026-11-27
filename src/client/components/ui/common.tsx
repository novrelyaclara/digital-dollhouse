import { useEffect, useRef, type ReactNode } from 'react';
import { CATEGORY_INFO, type Category } from '../../../shared/catalog.ts';

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('input, select, textarea, button:not(.close)')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('keydown', onKey);
      prev?.focus();
    };
  }, [onClose]);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} ref={ref} style={wide ? { width: 'min(820px, 100%)' } : undefined}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="btn ghost icon-only close" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function CategoryIcon({ category, size = 32 }: { category: Category; size?: number }) {
  const info = CATEGORY_INFO[category];
  return (
    <span className="cat-dot" style={{ background: info.color, width: size, height: size }} aria-hidden="true">
      {info.emoji}
    </span>
  );
}

export function LevelDots({ level, max = 5 }: { level: number; max?: number }) {
  return (
    <span className="level-dots" aria-label={`Level ${level} of ${max}`}>
      {Array.from({ length: max }, (_, i) => <i key={i} className={i < level ? 'on' : ''} />)}
    </span>
  );
}

export function Bar({ value, tone }: { value: number; tone?: 'sage' }) {
  return (
    <div className={`bar ${tone ?? ''}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
      <span style={{ width: `${Math.max(2, Math.min(100, value * 100))}%` }} />
    </div>
  );
}

export function Empty({ art, title, children }: { art: string; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="art" aria-hidden="true">{art}</div>
      <h3>{title}</h3>
      {children}
    </div>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return <div className="loading-screen" role="status">{label}</div>;
}

export function ErrorNote({ text }: { text: string | null }) {
  if (!text) return null;
  return <p className="error-text" role="alert">{text}</p>;
}

export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function describeSchedule(a: { frequency: string; daysOfWeek: number[]; startTime: string | null; startDate: string }): string {
  const when = a.startTime ? ` at ${a.startTime}` : '';
  if (a.frequency === 'daily') return `Every day${when}`;
  if (a.frequency === 'weekly') return `${a.daysOfWeek.map((d) => DOW[d]).join(', ')}${when}`;
  return `Once on ${a.startDate}${when}`;
}

export function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
