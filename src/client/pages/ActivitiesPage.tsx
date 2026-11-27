import { useState } from 'react';
import { CATEGORIES, CATEGORY_INFO, type Category } from '../../shared/catalog.ts';
import { ActivityForm, CompleteButton } from '../components/activities.tsx';
import { CategoryIcon, Empty, Loading, Modal, describeSchedule } from '../components/ui/common.tsx';
import { del, errorText } from '../lib/api.ts';
import { useApp, useData } from '../lib/store.tsx';
import type { Activity } from '../lib/types.ts';
import { isDueToday } from './RoomPage.tsx';

export function ActivitiesPage() {
  const { toast, bump } = useApp();
  const acts = useData<Activity[]>('/api/activities');
  const [editing, setEditing] = useState<Activity | 'new' | null>(null);
  const [filter, setFilter] = useState<Category | 'all'>('all');
  const [history, setHistory] = useState<Activity | null>(null);

  if (!acts.data) return <Loading />;
  const list = acts.data.filter((a) => filter === 'all' || a.category === filter);
  const today = list.filter((a) => isDueToday(a) || a.completedToday);
  const other = list.filter((a) => !today.includes(a));
  const usedCats = CATEGORIES.filter((c) => acts.data!.some((a) => a.category === c));

  async function remove(a: Activity) {
    if (!confirm(`Delete “${a.name}”? Its history stays in your stats, but it will leave your schedule.`)) return;
    try {
      await del(`/api/activities/${a.id}`);
      toast('Activity deleted');
      bump();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  const row = (a: Activity) => (
    <article className="activity" key={a.id} data-testid={`activity-${a.name}`}>
      <CategoryIcon category={a.category} size={42} />
      <div style={{ minWidth: 0 }}>
        <div className="row" style={{ gap: 8 }}>
          <h3 style={{ fontFamily: 'var(--font-ui)', fontWeight: 800 }}>{a.name}</h3>
          {a.priority === 'high' && <span className="badge accent">High priority</span>}
          {a.streak.current > 1 && <span className="badge warn">🔥 {a.streak.current}-day streak</span>}
        </div>
        <div className="meta">
          <span>{CATEGORY_INFO[a.category].label}</span>
          <span>{describeSchedule(a)}</span>
          <span>{a.durationMinutes} min</span>
          {a.target && <span>🎯 {a.target}</span>}
          {a.dueDate && <span>📅 due {a.dueDate}</span>}
          <span>{a.totalCompletions} completed · best streak {a.streak.longest}</span>
        </div>
      </div>
      <div className="actions">
        {(isDueToday(a) || a.completedToday) && <CompleteButton activity={a} />}
        <button className="btn small ghost" onClick={() => setHistory(a)}>History</button>
        <button className="btn small ghost" onClick={() => setEditing(a)}>Edit</button>
        <button className="btn small ghost" onClick={() => remove(a)} aria-label={`Delete ${a.name}`}>🗑</button>
      </div>
    </article>
  );

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="eyebrow">My activities</div>
          <h1>The life you’re building</h1>
          <p className="muted">Every completion is recorded as an event that your room reacts to.</p>
        </div>
        <button className="btn primary" onClick={() => setEditing('new')}>+ New activity</button>
      </div>
      {acts.data.length === 0 ? (
        <div className="card">
          <Empty art="📝" title="No activities yet">
            <p className="muted">Start with something small you can do most days — a 25-minute study block, a short walk, 20 pages of reading.</p>
            <button className="btn primary" onClick={() => setEditing('new')}>Create your first activity</button>
          </Empty>
        </div>
      ) : (
        <div className="stack">
          {usedCats.length > 1 && (
            <div className="chips">
              <button className="chip" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All</button>
              {usedCats.map((c) => <button key={c} className="chip" aria-pressed={filter === c} onClick={() => setFilter(c)}>{CATEGORY_INFO[c].emoji} {CATEGORY_INFO[c].label}</button>)}
            </div>
          )}
          <h2>Today</h2>
          {today.length ? today.map(row) : <p className="muted">Nothing scheduled today.</p>}
          {other.length > 0 && <h2 style={{ marginTop: 12 }}>Other days</h2>}
          {other.map(row)}
        </div>
      )}
      {editing && <ActivityForm initial={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {history && <HistoryModal activity={history} onClose={() => setHistory(null)} />}
    </div>
  );
}

function HistoryModal({ activity, onClose }: { activity: Activity; onClose: () => void }) {
  const h = useData<{ id: string; day: string; durationMinutes: number; notes: string }[]>(`/api/activities/${activity.id}/history`);
  return (
    <Modal title={`History · ${activity.name}`} onClose={onClose}>
      {!h.data ? <p>Loading…</p> : h.data.length === 0 ? <p className="muted">No completions yet.</p> : (
        <div className="list">
          {h.data.map((c) => (
            <div className="spread list-item" key={c.id}><span>{new Date(`${c.day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span><span className="num">{c.durationMinutes} min</span></div>
          ))}
        </div>
      )}
    </Modal>
  );
}
