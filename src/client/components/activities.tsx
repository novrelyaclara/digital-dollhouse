import { useEffect, useRef, useState } from 'react';
import { CATEGORIES, CATEGORY_INFO, XP_CONFIG, type Category } from '../../shared/catalog.ts';
import { errorText, patch, post } from '../lib/api.ts';
import { useApp } from '../lib/store.tsx';
import type { Activity, ActivityInput, CompleteResult } from '../lib/types.ts';
import { DOW, ErrorNote, Modal, todayLocal } from './ui/common.tsx';

/** Completes an activity occurrence, with optional actual duration and "yesterday" backfill. */
export function CompleteButton({ activity, compact = false }: { activity: Activity; compact?: boolean }) {
  const { celebrate, bump, toast } = useApp();
  const [open, setOpen] = useState(false);
  const [minutes, setMinutes] = useState(activity.durationMinutes);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    addEventListener('mousedown', close);
    return () => removeEventListener('mousedown', close);
  }, [open]);

  async function complete(day?: string) {
    setBusy(true);
    try {
      const res = await post<CompleteResult>(`/api/activities/${activity.id}/complete`, { durationMinutes: minutes, ...(day ? { day } : {}) });
      if (res.duplicate) toast('Already completed — no double rewards 😉');
      else celebrate(res.outcome);
      setOpen(false);
      bump();
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  if (activity.completedToday) {
    return <span className="btn small done" aria-label={`${activity.name} completed today`}>✓ Done</span>;
  }
  const studyHint = activity.category === 'academics' && minutes < XP_CONFIG.studyMinMinutes;
  return (
    <div style={{ position: 'relative' }} ref={ref}>
      <button className={`btn ${compact ? 'small' : ''} primary`} onClick={() => setOpen((o) => !o)} aria-expanded={open} disabled={busy}>
        Complete
      </button>
      {open && (
        <div className="popover" role="dialog" aria-label={`Complete ${activity.name}`}>
          <label className="field">
            How long did it take?
            <div className="row">
              <input className="input num" type="number" min={1} max={720} value={minutes} onChange={(e) => setMinutes(Math.max(1, Number(e.target.value) || 1))} style={{ width: 90 }} />
              <span className="muted">min</span>
            </div>
          </label>
          {studyHint && <p className="faint" style={{ marginTop: 6 }}>Focused study needs {XP_CONFIG.studyMinMinutes}+ minutes to grow your bookshelf.</p>}
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn primary small" onClick={() => complete()} disabled={busy}>Done today</button>
            {activity.frequency !== 'once' && (
              <button className="btn small" onClick={() => complete(yesterday())} disabled={busy} title="Forgot to log it yesterday?">Yesterday</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function yesterday(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const blank = (category: Category = 'academics'): ActivityInput => ({
  name: '',
  description: '',
  category,
  frequency: 'daily',
  daysOfWeek: [1, 3, 5],
  durationMinutes: 30,
  target: '',
  priority: 'medium',
  startTime: null,
  startDate: todayLocal(),
  endDate: null,
  dueDate: null,
  notes: '',
});

export function ActivityForm({
  initial,
  defaults,
  onClose,
  onSaved,
}: {
  initial?: Activity;
  defaults?: Partial<ActivityInput>;
  onClose: () => void;
  onSaved?: (a: Activity) => void;
}) {
  const { bump, toast } = useApp();
  const [form, setForm] = useState<ActivityInput>(() => (initial ? { ...initial } : { ...blank(), ...defaults }));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof ActivityInput>(k: K, v: ActivityInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = {
        name: form.name,
        description: form.description,
        category: form.category,
        frequency: form.frequency,
        daysOfWeek: form.frequency === 'weekly' ? form.daysOfWeek : [],
        durationMinutes: Number(form.durationMinutes),
        target: form.target,
        priority: form.priority,
        startTime: form.startTime || null,
        startDate: form.startDate,
        endDate: form.endDate || null,
        dueDate: form.dueDate || null,
        notes: form.notes,
      };
      const saved = initial ? await patch<Activity>(`/api/activities/${initial.id}`, body) : await post<Activity>('/api/activities', body);
      toast(initial ? 'Activity updated' : 'Activity created', 'success');
      bump();
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={initial ? 'Edit activity' : 'New activity'} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <div className="form-grid">
          <label className="field full">
            Name
            <input className="input" required maxLength={80} value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Study calculus" />
          </label>
          <label className="field">
            Category
            <select className="input" value={form.category} onChange={(e) => set('category', e.target.value as Category)}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_INFO[c].emoji} {CATEGORY_INFO[c].label}</option>)}
            </select>
          </label>
          <label className="field">
            Duration (minutes)
            <input className="input num" type="number" min={1} max={720} required value={form.durationMinutes} onChange={(e) => set('durationMinutes', Number(e.target.value))} />
            {form.category === 'academics' && form.durationMinutes < XP_CONFIG.studyMinMinutes && <small>Sessions under {XP_CONFIG.studyMinMinutes} min earn half XP and don’t grow the bookshelf.</small>}
          </label>
          <fieldset className="field full" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend style={{ marginBottom: 5 }}>How often?</legend>
            <div className="chips">
              {(['daily', 'weekly', 'once'] as const).map((f) => (
                <button type="button" key={f} className="chip" aria-pressed={form.frequency === f} onClick={() => set('frequency', f)}>
                  {f === 'daily' ? 'Every day' : f === 'weekly' ? 'Some days' : 'One time'}
                </button>
              ))}
            </div>
            {form.frequency === 'weekly' && (
              <div className="chips" style={{ marginTop: 8 }} aria-label="Days of the week">
                {DOW.map((d, i) => {
                  const on = form.daysOfWeek?.includes(i) ?? false;
                  return (
                    <button type="button" key={d} className="chip" aria-pressed={on} onClick={() => set('daysOfWeek', on ? form.daysOfWeek!.filter((x) => x !== i) : [...(form.daysOfWeek ?? []), i])}>
                      {d}
                    </button>
                  );
                })}
              </div>
            )}
          </fieldset>
          <label className="field">
            {form.frequency === 'once' ? 'Date' : 'Starts on'}
            <input className="input" type="date" value={form.startDate} onChange={(e) => set('startDate', e.target.value)} />
          </label>
          <label className="field">
            Time <small>(optional)</small>
            <input className="input" type="time" value={form.startTime ?? ''} onChange={(e) => set('startTime', e.target.value || null)} />
          </label>
          <label className="field">
            Priority
            <select className="input" value={form.priority} onChange={(e) => set('priority', e.target.value as ActivityInput['priority'])}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </label>
          <label className="field">
            {form.frequency === 'once' ? 'Deadline' : 'Ends on'} <small>(optional)</small>
            <input
              className="input"
              type="date"
              value={(form.frequency === 'once' ? form.dueDate : form.endDate) ?? ''}
              onChange={(e) => (form.frequency === 'once' ? set('dueDate', e.target.value || null) : set('endDate', e.target.value || null))}
            />
          </label>
          <label className="field full">
            Target <small>(optional — e.g. “8,000 steps”, “20 pages”)</small>
            <input className="input" maxLength={120} value={form.target ?? ''} onChange={(e) => set('target', e.target.value)} />
          </label>
          <label className="field full">
            Description <small>(optional)</small>
            <textarea className="input" maxLength={500} value={form.description ?? ''} onChange={(e) => set('description', e.target.value)} rows={2} />
          </label>
        </div>
        <ErrorNote text={error} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy}>{initial ? 'Save changes' : 'Create activity'}</button>
        </div>
      </form>
    </Modal>
  );
}
