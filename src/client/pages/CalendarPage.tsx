import { useMemo, useState } from 'react';
import { CATEGORY_INFO } from '../../shared/catalog.ts';
import { addDays, dayOfWeek, startOfIsoWeek, timeToMinutes } from '../../shared/dates.ts';
import { ActivityForm } from '../components/activities.tsx';
import { DOW, ErrorNote, Loading, Modal, todayLocal } from '../components/ui/common.tsx';
import { errorText, patch, post } from '../lib/api.ts';
import { useApp, useData } from '../lib/store.tsx';
import type { Activity, CalendarData, Occurrence, SlotSuggestion } from '../lib/types.ts';

type View = 'day' | 'week' | 'month';

export function CalendarPage() {
  const [view, setView] = useState<View>('week');
  const [anchor, setAnchor] = useState(todayLocal());
  const [finder, setFinder] = useState(false);
  const [open, setOpen] = useState<Occurrence | null>(null);
  const range = useMemo(() => {
    if (view === 'day') return { from: anchor, to: anchor };
    if (view === 'week') { const s = startOfIsoWeek(anchor); return { from: s, to: addDays(s, 6) }; }
    const first = `${anchor.slice(0, 7)}-01`;
    const gridStart = startOfIsoWeek(first);
    return { from: gridStart, to: addDays(gridStart, 41) };
  }, [view, anchor]);
  const cal = useData<CalendarData>(`/api/calendar?from=${range.from}&to=${range.to}`);
  const acts = useData<Activity[]>('/api/activities');

  const step = (n: number) => setAnchor(view === 'day' ? addDays(anchor, n) : view === 'week' ? addDays(anchor, 7 * n) : shiftMonth(anchor, n));
  const title = view === 'month'
    ? new Date(`${anchor}T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    : view === 'week' ? `Week of ${new Date(`${range.from}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
    : new Date(`${anchor}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="eyebrow">Calendar</div>
          <h1>{title}</h1>
        </div>
        <div className="row">
          <div className="tabs" role="tablist">
            {(['day', 'week', 'month'] as View[]).map((v) => <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}>{v[0]!.toUpperCase() + v.slice(1)}</button>)}
          </div>
          <button className="btn icon-only" onClick={() => step(-1)} aria-label="Previous">‹</button>
          <button className="btn small" onClick={() => setAnchor(todayLocal())}>Today</button>
          <button className="btn icon-only" onClick={() => step(1)} aria-label="Next">›</button>
          <button className="btn primary" onClick={() => setFinder(true)}>✨ Find a time</button>
        </div>
      </div>
      {!cal.data ? <Loading /> : (
        <div className="stack">
          {cal.data.conflicts.length > 0 && (
            <div className="card tight" style={{ borderColor: 'var(--bad)' }} role="alert">
              <strong>⚠️ {cal.data.conflicts.length} time conflict{cal.data.conflicts.length > 1 ? 's' : ''}</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {cal.data.conflicts.slice(0, 4).map((c, i) => <li key={i} className="muted">{c.day}: “{c.a.name}” ({c.a.start}–{c.a.end}) overlaps “{c.b.name}” ({c.b.start}–{c.b.end})</li>)}
              </ul>
            </div>
          )}
          {view === 'month' && <MonthView data={cal.data} anchor={anchor} onPick={(d) => { setAnchor(d); setView('day'); }} />}
          {view === 'week' && <WeekView data={cal.data} from={range.from} onOpen={setOpen} />}
          {view === 'day' && <DayView data={cal.data} day={anchor} onOpen={setOpen} />}
        </div>
      )}
      {finder && <SlotFinder onClose={() => setFinder(false)} />}
      {open && acts.data && <RescheduleModal occ={open} activity={acts.data.find((a) => a.id === open.activityId)} onClose={() => setOpen(null)} />}
    </div>
  );
}

function shiftMonth(day: string, n: number): string {
  const [y, m] = day.split('-').map(Number);
  const d = new Date(Date.UTC(y!, m! - 1 + n, 1));
  return d.toISOString().slice(0, 10);
}

function conflictIds(data: CalendarData): Set<string> {
  const s = new Set<string>();
  for (const c of data.conflicts) { s.add(`${c.day}:${c.a.id}`); s.add(`${c.day}:${c.b.id}`); }
  return s;
}

function MonthView({ data, anchor, onPick }: { data: CalendarData; anchor: string; onPick: (d: string) => void }) {
  const month = anchor.slice(0, 7);
  const days = Array.from({ length: 42 }, (_, i) => addDays(data.from, i));
  return (
    <div className="card">
      <div className="cal-month">
        {[1, 2, 3, 4, 5, 6, 0].map((d) => <div key={d} className="dow">{DOW[d]}</div>)}
        {days.map((d) => {
          const items = data.occurrences.filter((o) => o.day === d);
          const over = (data.dailyLoad[d] ?? 0) > data.dailyBudget;
          return (
            <button key={d} className={`cal-cell ${d.slice(0, 7) !== month ? 'out' : ''} ${d === data.today ? 'today' : ''}`} onClick={() => onPick(d)} aria-label={`${d}: ${items.length} items`}>
              <span className="spread"><span className="d">{Number(d.slice(8))}</span>{over && <span title="Over your daily budget">⚠️</span>}</span>
              {items.slice(0, 3).map((o, i) => <span key={i} className={`cal-pill ${o.completed ? 'done' : ''}`} style={{ background: CATEGORY_INFO[o.category].color }}>{o.isDeadline ? '⏰ ' : ''}{o.name}</span>)}
              {items.length > 3 && <span className="faint">+{items.length - 3} more</span>}
              <span className="dots">{items.slice(0, 6).map((o, i) => <i key={i} style={{ background: CATEGORY_INFO[o.category].color }} />)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const START_H = 6;
const END_H = 23;
const PX_PER_MIN = 0.8;

function WeekView({ data, from, onOpen }: { data: CalendarData; from: string; onOpen: (o: Occurrence) => void }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const conflicts = conflictIds(data);
  const height = (END_H - START_H) * 60 * PX_PER_MIN;
  return (
    <div className="cal-week">
      <div className="head" />
      {days.map((d) => (
        <div key={d} className={`head ${d === data.today ? 'today' : ''}`}>
          {DOW[dayOfWeek(d)]} <span className="num">{Number(d.slice(8))}</span>
          <div className="faint num">{data.dailyLoad[d] ?? 0}/{data.dailyBudget}m</div>
        </div>
      ))}
      <div className="cal-untimed faint" style={{ fontSize: '0.66rem' }}>any time</div>
      {days.map((d) => (
        <div key={d} className="cal-untimed" style={{ borderLeft: '1px solid var(--line)' }}>
          {data.occurrences.filter((o) => o.day === d && !o.startTime).map((o, i) => (
            <button key={i} className={`cal-pill ${o.completed ? 'done' : ''}`} style={{ background: CATEGORY_INFO[o.category].color, border: 0, cursor: 'pointer', textAlign: 'left' }} onClick={() => onOpen(o)}>{o.isDeadline ? '⏰ ' : ''}{o.name}</button>
          ))}
        </div>
      ))}
      <div className="hours" style={{ height }}>
        {Array.from({ length: END_H - START_H }, (_, i) => <div key={i} className="hour" style={{ top: i * 60 * PX_PER_MIN }}>{START_H + i}:00</div>)}
      </div>
      {days.map((d) => (
        <div key={d} className="col" style={{ height }}>
          {Array.from({ length: END_H - START_H }, (_, i) => <div key={i} className="hour" style={{ top: i * 60 * PX_PER_MIN }} />)}
          {data.occurrences.filter((o) => o.day === d && o.startTime).map((o, i) => {
            const top = Math.max(0, (timeToMinutes(o.startTime!) - START_H * 60) * PX_PER_MIN);
            return (
              <button key={i} className={`cal-block ${o.completed ? 'done' : ''} ${conflicts.has(`${d}:${o.activityId}`) ? 'conflict' : ''}`}
                style={{ top, height: Math.max(22, o.durationMinutes * PX_PER_MIN), background: CATEGORY_INFO[o.category].color }} onClick={() => onOpen(o)}>
                {o.completed ? '✓ ' : ''}{o.startTime} {o.name}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function DayView({ data, day, onOpen }: { data: CalendarData; day: string; onOpen: (o: Occurrence) => void }) {
  const items = data.occurrences.filter((o) => o.day === day);
  const load = data.dailyLoad[day] ?? 0;
  return (
    <div className="card">
      <div className="spread" style={{ marginBottom: 12 }}>
        <span className="muted">Planned load</span>
        <span className="num" style={{ color: load > data.dailyBudget ? 'var(--bad)' : undefined }}>{load} / {data.dailyBudget} min</span>
      </div>
      {items.length === 0 ? <p className="muted">Nothing planned — a rest day is a valid plan.</p> : (
        <div className="list">
          {items.map((o, i) => (
            <button key={i} className="list-item" style={{ font: 'inherit', textAlign: 'left', cursor: 'pointer' }} onClick={() => onOpen(o)}>
              <span className="cat-dot" style={{ background: CATEGORY_INFO[o.category].color }}>{CATEGORY_INFO[o.category].emoji}</span>
              <div className="grow"><div className="title">{o.isDeadline ? '⏰ ' : ''}{o.name}</div><div className="faint">{o.startTime ?? 'Any time'}{o.durationMinutes ? ` · ${o.durationMinutes} min` : ''} · {o.priority} priority</div></div>
              {o.completed ? <span className="badge good">Done</span> : <span className="badge">Planned</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function RescheduleModal({ occ, activity, onClose }: { occ: Occurrence; activity: Activity | undefined; onClose: () => void }) {
  const { bump, toast } = useApp();
  const [time, setTime] = useState(occ.startTime ?? '');
  const [date, setDate] = useState(activity?.startDate ?? occ.day);
  const [error, setError] = useState<string | null>(null);
  if (!activity) return null;
  async function save() {
    setError(null);
    try {
      await patch(`/api/activities/${activity!.id}`, { startTime: time || null, ...(activity!.frequency === 'once' ? { startDate: date } : {}) });
      toast('Rescheduled', 'success');
      bump();
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <Modal title={occ.name} onClose={onClose}>
      <div className="stack">
        <p className="muted">{activity.frequency === 'once' ? 'Move this one-time activity to another day or time.' : 'Change the time for every occurrence of this routine.'}</p>
        <div className="form-grid">
          {activity.frequency === 'once' && <label className="field">Date<input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>}
          <label className="field">Time<input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
        </div>
        <ErrorNote text={error} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={save}>Save</button>
        </div>
      </div>
    </Modal>
  );
}

function SlotFinder({ onClose }: { onClose: () => void }) {
  const [duration, setDuration] = useState(45);
  const [preferred, setPreferred] = useState<'any' | 'morning' | 'afternoon' | 'evening'>('any');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [slots, setSlots] = useState<SlotSuggestion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [create, setCreate] = useState<SlotSuggestion | null>(null);
  async function find() {
    setError(null);
    try {
      setSlots(await post<SlotSuggestion[]>('/api/calendar/suggest', { durationMinutes: duration, preferred, priority, days: 7 }));
    } catch (e) {
      setError(errorText(e));
    }
  }
  if (create) return <ActivityForm defaults={{ frequency: 'once', startDate: create.day, startTime: create.startTime, durationMinutes: duration, priority }} onClose={onClose} />;
  return (
    <Modal title="Find a realistic time" onClose={onClose}>
      <div className="stack">
        <p className="muted">I look at your availability, what’s already planned, a 15-minute buffer between things, and your daily budget — and never suggest a day that would go over it.</p>
        <div className="form-grid">
          <label className="field">Duration (min)<input className="input num" type="number" min={5} max={480} value={duration} onChange={(e) => setDuration(Number(e.target.value))} /></label>
          <label className="field">Priority<select className="input" value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High (sooner is better)</option></select></label>
          <div className="field full">Preferred time
            <div className="chips">{(['any', 'morning', 'afternoon', 'evening'] as const).map((p) => <button key={p} type="button" className="chip" aria-pressed={preferred === p} onClick={() => setPreferred(p)}>{p}</button>)}</div>
          </div>
        </div>
        <button className="btn primary" onClick={find}>Suggest times</button>
        <ErrorNote text={error} />
        {slots && (slots.length === 0 ? <p className="muted">No day in the next week has room without going over your budget. Consider a shorter session, or raise your daily budget in Settings.</p> : (
          <div className="list">
            {slots.map((s) => (
              <div className="list-item" key={s.day + s.startTime}>
                <div className="grow">
                  <div className="title">{new Date(`${s.day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })} · {s.startTime}–{s.endTime}</div>
                  <div className="faint">{s.reason}</div>
                </div>
                <button className="btn small primary" onClick={() => setCreate(s)}>Schedule</button>
              </div>
            ))}
          </div>
        ))}
      </div>
    </Modal>
  );
}
