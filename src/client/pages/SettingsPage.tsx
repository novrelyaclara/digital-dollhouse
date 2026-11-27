import { useState } from 'react';
import { CATEGORIES, CATEGORY_INFO, type Category } from '../../shared/catalog.ts';
import { ErrorNote, Loading } from '../components/ui/common.tsx';
import { del, errorText, patch, post } from '../lib/api.ts';
import { useApp, useData } from '../lib/store.tsx';
import type { Goal, Preferences, Quests } from '../lib/types.ts';

export function SettingsPage() {
  const { me, setMe, reloadMe, toast } = useApp();
  const quests = useData<Quests>('/api/quests');
  const goals = useData<Goal[]>('/api/goals');
  const [name, setName] = useState(me?.displayName ?? '');
  const [goal, setGoal] = useState<{ title: string; category: Category }>({ title: '', category: 'academics' });
  const [pw, setPw] = useState({ current: '', next: '' });
  const [delPw, setDelPw] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!me) return <Loading />;
  const prefs = me.preferences;

  async function savePrefs(p: Partial<Preferences>) {
    try {
      await patch('/api/me/preferences', p);
      await reloadMe();
      toast('Preferences saved', 'success');
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  return (
    <div>
      <div className="page-head"><div><div className="eyebrow">Settings</div><h1>Make it yours</h1></div></div>
      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <div className="stack">
          <section className="card">
            <h3>Profile</h3>
            <form className="row" onSubmit={async (e) => { e.preventDefault(); try { setMe(await patch('/api/me', { displayName: name })); toast('Name updated', 'success'); } catch (err) { toast(errorText(err), 'error'); } }}>
              <input className="input" style={{ flex: 1 }} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-label="Display name" />
              <button className="btn">Save</button>
            </form>
            <p className="faint" style={{ marginTop: 8 }}>{me.email}</p>
          </section>
          <section className="card">
            <h3>Appearance</h3>
            <div className="stack">
              <div className="chips">{(['light', 'dark', 'system'] as const).map((t) => <button key={t} className="chip" aria-pressed={prefs.theme === t} onClick={() => savePrefs({ theme: t })}>{t}</button>)}</div>
              <label className="row"><input type="checkbox" checked={prefs.reducedMotion} onChange={(e) => savePrefs({ reducedMotion: e.target.checked })} /> Reduce motion (also follows your system setting)</label>
            </div>
          </section>
          <section className="card">
            <h3>Time & availability</h3>
            <Availability prefs={prefs} onSave={savePrefs} />
          </section>
          <section className="card">
            <h3>Notifications</h3>
            <label className="row"><input type="checkbox" checked={prefs.notifications.achievements} onChange={(e) => savePrefs({ notifications: { ...prefs.notifications, achievements: e.target.checked } })} /> Celebrate achievements and room upgrades</label>
            <label className="row"><input type="checkbox" checked={prefs.notifications.reminders} onChange={(e) => savePrefs({ notifications: { ...prefs.notifications, reminders: e.target.checked } })} /> Show reminders for today’s activities</label>
          </section>
        </div>
        <div className="stack">
          <section className="card">
            <h3>Quests</h3>
            <p className="faint" style={{ marginBottom: 8 }}>Turn off any quest you don’t want offered.</p>
            {quests.data?.templates.map((t) => (
              <label key={t.id} className="row" style={{ padding: '3px 0' }}>
                <input type="checkbox" checked={t.enabled} onChange={async (e) => quests.setData(await patch<Quests>(`/api/quests/${t.id}`, { enabled: e.target.checked }))} />
                {t.title} <span className="faint">({t.period === 'day' ? 'daily' : 'weekly'})</span>
              </label>
            ))}
          </section>
          <section className="card">
            <h3>Life goals</h3>
            <div className="list">
              {goals.data?.map((g) => (
                <div className="list-item" key={g.id}>
                  <input type="checkbox" checked={g.achieved} aria-label={`Mark ${g.title} achieved`} onChange={async (e) => goals.setData(await patch<Goal[]>(`/api/goals/${g.id}`, { achieved: e.target.checked }))} />
                  <div className="grow"><div className="title" style={{ textDecoration: g.achieved ? 'line-through' : undefined }}>{g.title}</div><div className="faint">{CATEGORY_INFO[g.category].label}</div></div>
                  <button className="btn small ghost" aria-label={`Delete ${g.title}`} onClick={async () => goals.setData(await del<Goal[]>(`/api/goals/${g.id}`))}>🗑</button>
                </div>
              ))}
            </div>
            <form className="row" style={{ marginTop: 10 }} onSubmit={async (e) => { e.preventDefault(); goals.setData(await post<Goal[]>('/api/goals', goal)); setGoal({ ...goal, title: '' }); }}>
              <input className="input" style={{ flex: 1, minWidth: 160 }} placeholder="New goal" value={goal.title} onChange={(e) => setGoal({ ...goal, title: e.target.value })} required maxLength={120} />
              <select className="input" style={{ width: 'auto' }} value={goal.category} onChange={(e) => setGoal({ ...goal, category: e.target.value as Category })}>{CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_INFO[c].label}</option>)}</select>
              <button className="btn">Add</button>
            </form>
          </section>
          <section className="card">
            <h3>Account</h3>
            <form className="stack" onSubmit={async (e) => { e.preventDefault(); try { await post('/api/me/password', pw); setPw({ current: '', next: '' }); toast('Password changed', 'success'); } catch (err) { setError(errorText(err)); } }}>
              <div className="form-grid">
                <input className="input" type="password" placeholder="Current password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required />
                <input className="input" type="password" placeholder="New password (8+)" autoComplete="new-password" minLength={8} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required />
              </div>
              <button className="btn">Change password</button>
            </form>
            <div className="divider" />
            <div className="row">
              <a className="btn" href="/api/me/export" download>⬇ Export my data (JSON)</a>
              <button className="btn" onClick={async () => { await post('/api/auth/logout'); setMe(null); }}>Sign out</button>
            </div>
            <div className="divider" />
            <form className="stack" onSubmit={async (e) => {
              e.preventDefault();
              if (!confirm('Delete your account and everything in it? This cannot be undone.')) return;
              try { await post('/api/me/delete', { password: delPw }); setMe(null); } catch (err) { setError(errorText(err)); }
            }}>
              <strong style={{ color: 'var(--bad)' }}>Delete account</strong>
              <p className="faint">Permanently removes your room, avatar, activities, history and AI conversations.</p>
              <div className="row"><input className="input" style={{ flex: 1 }} type="password" placeholder="Confirm with your password" value={delPw} onChange={(e) => setDelPw(e.target.value)} required /><button className="btn danger">Delete forever</button></div>
            </form>
            <ErrorNote text={error} />
          </section>
        </div>
      </div>
    </div>
  );
}

export function Availability({ prefs, onSave }: { prefs: Preferences; onSave: (p: Partial<Preferences>) => void }) {
  const [av, setAv] = useState(prefs.availability);
  const [budget, setBudget] = useState(prefs.dailyLoadMinutes);
  const [tz, setTz] = useState(prefs.timezone);
  return (
    <div className="stack">
      <div className="form-grid">
        <label className="field">Weekdays from<input className="input" type="time" value={av.weekday.start} onChange={(e) => setAv({ ...av, weekday: { ...av.weekday, start: e.target.value } })} /></label>
        <label className="field">until<input className="input" type="time" value={av.weekday.end} onChange={(e) => setAv({ ...av, weekday: { ...av.weekday, end: e.target.value } })} /></label>
        <label className="field">Weekends from<input className="input" type="time" value={av.weekend.start} onChange={(e) => setAv({ ...av, weekend: { ...av.weekend, start: e.target.value } })} /></label>
        <label className="field">until<input className="input" type="time" value={av.weekend.end} onChange={(e) => setAv({ ...av, weekend: { ...av.weekend, end: e.target.value } })} /></label>
        <label className="field">Daily budget (minutes)<input className="input num" type="number" min={30} max={960} step={15} value={budget} onChange={(e) => setBudget(Number(e.target.value))} /><small>The scheduler never plans beyond this.</small></label>
        <label className="field">Time zone<input className="input" value={tz} onChange={(e) => setTz(e.target.value)} /><small>Detected: {Intl.DateTimeFormat().resolvedOptions().timeZone}</small></label>
      </div>
      <button className="btn" onClick={() => onSave({ availability: av, dailyLoadMinutes: budget, timezone: tz })}>Save availability</button>
    </div>
  );
}
