import { useEffect, useState } from 'react';
import { CATEGORIES, CATEGORY_INFO, DEFAULT_AVATAR, ROOM_THEMES, type AvatarConfig, type Category } from '../../shared/catalog.ts';
import { Avatar } from '../components/avatar/Avatar.tsx';
import { ErrorNote, todayLocal } from '../components/ui/common.tsx';
import { errorText, get, patch, post, put } from '../lib/api.ts';
import { useApp } from '../lib/store.tsx';
import type { AvatarData, Me } from '../lib/types.ts';
import { AvatarEditor } from './WardrobePage.tsx';

const GOAL_IDEAS: { title: string; category: Category }[] = [
  { title: 'Study more consistently', category: 'academics' },
  { title: 'Exercise three times a week', category: 'fitness' },
  { title: 'Read more books', category: 'reading' },
  { title: 'Sleep on a regular schedule', category: 'sleep' },
  { title: 'Make more art or music', category: 'creativity' },
  { title: 'Learn a new skill', category: 'growth' },
  { title: 'Keep my space tidy', category: 'household' },
  { title: 'See friends more often', category: 'social' },
];

const STARTERS: Record<Category, { name: string; durationMinutes: number; frequency: 'daily' | 'weekly'; daysOfWeek?: number[] }> = {
  academics: { name: 'Focused study session', durationMinutes: 30, frequency: 'weekly', daysOfWeek: [1, 2, 3, 4, 5] },
  work: { name: 'Deep work block', durationMinutes: 60, frequency: 'weekly', daysOfWeek: [1, 2, 3, 4, 5] },
  fitness: { name: 'Move for 30 minutes', durationMinutes: 30, frequency: 'weekly', daysOfWeek: [1, 3, 5] },
  wellness: { name: 'Stretch', durationMinutes: 10, frequency: 'daily' },
  reading: { name: 'Read 20 pages', durationMinutes: 20, frequency: 'daily' },
  creativity: { name: 'Sketch or play music', durationMinutes: 20, frequency: 'weekly', daysOfWeek: [2, 4, 6] },
  social: { name: 'Message a friend', durationMinutes: 10, frequency: 'weekly', daysOfWeek: [0, 3] },
  growth: { name: 'Learn something new', durationMinutes: 20, frequency: 'weekly', daysOfWeek: [2, 4] },
  sleep: { name: 'Wind down for bed', durationMinutes: 15, frequency: 'daily' },
  household: { name: 'Ten-minute tidy', durationMinutes: 10, frequency: 'daily' },
};

const STEPS = ['Name', 'Avatar', 'Room', 'Goals', 'Categories', 'Availability', 'Habits'];

export function OnboardingPage() {
  const { me, setMe, toast } = useApp();
  const [step, setStep] = useState(0);
  const [name, setName] = useState(me?.displayName ?? '');
  const [avatar, setAvatar] = useState<AvatarConfig>(DEFAULT_AVATAR);
  const [owned, setOwned] = useState<Set<string>>(new Set());
  const [theme, setTheme] = useState('cottage');
  const [goals, setGoals] = useState<{ title: string; category: Category }[]>([]);
  const [cats, setCats] = useState<Category[]>(['academics', 'fitness', 'reading']);
  const [av, setAv] = useState({ weekday: { start: '08:00', end: '22:00' }, weekend: { start: '09:00', end: '22:00' } });
  const [habits, setHabits] = useState<Category[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void get<AvatarData>('/api/avatar').then((d) => {
      setOwned(new Set(d.owned));
      setAvatar(d.config);
    });
  }, []);

  async function finish(skipAll = false) {
    setBusy(true);
    setError(null);
    try {
      if (!skipAll) {
        if (name && name !== me?.displayName) await patch('/api/me', { displayName: name });
        await put('/api/avatar', avatar);
        await patch('/api/room/appearance', { themeId: theme });
        await patch('/api/me/preferences', { availability: av });
        for (const c of habits) {
          const s = STARTERS[c];
          await post('/api/activities', { name: s.name, category: c, frequency: s.frequency, daysOfWeek: s.daysOfWeek ?? [], durationMinutes: s.durationMinutes, startDate: todayLocal() });
        }
      }
      const updated = await post<Me>('/api/me/onboarding', { goals: skipAll ? [] : goals });
      setMe(updated);
      toast('Welcome home 🏡', 'success');
      location.hash = '/room';
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const next = () => (step === STEPS.length - 1 ? finish() : setStep(step + 1));
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <div style={{ maxWidth: 880, margin: '0 auto', padding: '28px 16px' }}>
      <div className="spread" style={{ marginBottom: 12 }}>
        <div><div className="eyebrow">Moving in · step {step + 1} of {STEPS.length}</div><h1>{['What should we call you?', 'Make your doll', 'Pick your room', 'What are you working towards?', 'Which parts of life matter to you?', 'When are you usually free?', 'Start with a few small habits'][step]}</h1></div>
        <button className="btn ghost" onClick={() => finish(true)} disabled={busy}>Skip setup</button>
      </div>
      <div className="steps" aria-hidden="true">{STEPS.map((s, i) => <i key={s} className={i <= step ? 'on' : ''} />)}</div>
      <div className="card" style={{ minHeight: 320 }}>
        {step === 0 && (
          <label className="field" style={{ maxWidth: 420 }}>Display name<input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus /></label>
        )}
        {step === 1 && (
          <div className="wardrobe">
            <div className="avatar-stage" style={{ position: 'static' }}><Avatar config={avatar} size={320} idle /></div>
            <AvatarEditor value={avatar} onChange={setAvatar} owned={owned} />
          </div>
        )}
        {step === 2 && (
          <div className="grid grid-2">
            {ROOM_THEMES.map((t) => (
              <button key={t.id} className="item-card" aria-pressed={theme === t.id} onClick={() => setTheme(t.id)} style={{ padding: 14 }}>
                <svg viewBox="0 0 200 110" width="100%" aria-hidden="true">
                  <rect width="200" height="70" fill={t.wallColor} />
                  <rect y="70" width="200" height="40" fill={t.floorColor} />
                  <ellipse cx="100" cy="92" rx="60" ry="10" fill={t.rugColor} />
                  <rect x="80" y="14" width="40" height="40" rx="16" fill="#A9D2EE" stroke="#5B4740" strokeWidth="2" />
                </svg>
                <span className="name">{t.name}</span>
              </button>
            ))}
          </div>
        )}
        {step === 3 && (
          <div className="stack">
            <p className="muted">Pick any that fit. Your companion uses these to suggest realistic next steps.</p>
            <div className="chips">{GOAL_IDEAS.map((g) => <button key={g.title} className="chip" aria-pressed={goals.some((x) => x.title === g.title)} onClick={() => setGoals(goals.some((x) => x.title === g.title) ? goals.filter((x) => x.title !== g.title) : [...goals, g])}>{CATEGORY_INFO[g.category].emoji} {g.title}</button>)}</div>
          </div>
        )}
        {step === 4 && (
          <div className="chips">{CATEGORIES.map((c) => <button key={c} className="chip" aria-pressed={cats.includes(c)} onClick={() => setCats(toggle(cats, c))}>{CATEGORY_INFO[c].emoji} {CATEGORY_INFO[c].label}</button>)}</div>
        )}
        {step === 5 && (
          <div className="form-grid" style={{ maxWidth: 520 }}>
            <label className="field">Weekdays from<input className="input" type="time" value={av.weekday.start} onChange={(e) => setAv({ ...av, weekday: { ...av.weekday, start: e.target.value } })} /></label>
            <label className="field">until<input className="input" type="time" value={av.weekday.end} onChange={(e) => setAv({ ...av, weekday: { ...av.weekday, end: e.target.value } })} /></label>
            <label className="field">Weekends from<input className="input" type="time" value={av.weekend.start} onChange={(e) => setAv({ ...av, weekend: { ...av.weekend, start: e.target.value } })} /></label>
            <label className="field">until<input className="input" type="time" value={av.weekend.end} onChange={(e) => setAv({ ...av, weekend: { ...av.weekend, end: e.target.value } })} /></label>
          </div>
        )}
        {step === 6 && (
          <div className="stack">
            <p className="muted">Small and regular beats big and rare. You can edit these any time.</p>
            <div className="list">
              {cats.map((c) => (
                <label key={c} className="list-item" style={{ cursor: 'pointer' }}>
                  <input type="checkbox" checked={habits.includes(c)} onChange={() => setHabits(toggle(habits, c))} />
                  <span className="cat-dot" style={{ background: CATEGORY_INFO[c].color }}>{CATEGORY_INFO[c].emoji}</span>
                  <div className="grow"><div className="title">{STARTERS[c].name}</div><div className="faint">{STARTERS[c].durationMinutes} min · {STARTERS[c].frequency === 'daily' ? 'every day' : `${STARTERS[c].daysOfWeek!.length}× a week`}</div></div>
                </label>
              ))}
              {cats.length === 0 && <p className="muted">Go back and pick a category or two, or finish and add activities later.</p>}
            </div>
          </div>
        )}
        <ErrorNote text={error} />
      </div>
      <div className="spread" style={{ marginTop: 16 }}>
        <button className="btn ghost" onClick={() => setStep(Math.max(0, step - 1))} disabled={step === 0}>← Back</button>
        <div className="row">
          {step > 0 && step < STEPS.length - 1 && <button className="btn ghost" onClick={() => setStep(step + 1)}>Skip this step</button>}
          <button className="btn primary" onClick={next} disabled={busy}>{step === STEPS.length - 1 ? 'Move in 🏡' : 'Continue →'}</button>
        </div>
      </div>
    </div>
  );
}
