import { useState } from 'react';
import { CATEGORIES, CATEGORY_INFO, PROGRESSIONS, ROOM_OBJECT_MAP, STAT_LABELS, XP_CONFIG, XP_TRACKS, TRACK_INFO, describeProgress } from '../../shared/catalog.ts';
import { addDays } from '../../shared/dates.ts';
import { Donut, Legend, LineChart, StackedBars } from '../components/charts/Charts.tsx';
import { Bar, Empty, LevelDots, Loading, todayLocal } from '../components/ui/common.tsx';
import { useData } from '../lib/store.tsx';
import type { AnalyticsData, DomainEventRow, ProgressSummary } from '../lib/types.ts';

type Preset = '7d' | '30d' | '12w' | '6m' | 'custom';

export function ProgressPage() {
  const today = todayLocal();
  const [preset, setPreset] = useState<Preset>('7d');
  const [custom, setCustom] = useState({ from: addDays(today, -13), to: today });
  const q = (() => {
    switch (preset) {
      case '7d': return { from: addDays(today, -6), to: today, g: 'day' };
      case '30d': return { from: addDays(today, -29), to: today, g: 'day' };
      case '12w': return { from: addDays(today, -83), to: today, g: 'week' };
      case '6m': return { from: `${addDays(today, -170).slice(0, 7)}-01`, to: today, g: 'month' };
      default: return { from: custom.from, to: custom.to, g: 'day' };
    }
  })();
  const an = useData<AnalyticsData>(`/api/analytics?from=${q.from}&to=${q.to}&granularity=${q.g}`);
  const prog = useData<ProgressSummary>('/api/progress');
  const events = useData<DomainEventRow[]>('/api/events?limit=40');

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="eyebrow">Progress</div>
          <h1>How your life is growing</h1>
          <p className="muted">Every number here is computed from your recorded activity.</p>
        </div>
        <div className="row">
          <div className="tabs" role="tablist" aria-label="Date range">
            {([['7d', 'Daily · 7d'], ['30d', '30 days'], ['12w', 'Weekly'], ['6m', 'Monthly'], ['custom', 'Custom']] as [Preset, string][]).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={preset === k} onClick={() => setPreset(k)}>{l}</button>
            ))}
          </div>
          {preset === 'custom' && (
            <>
              <input className="input" style={{ width: 'auto' }} type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value })} aria-label="From" />
              <input className="input" style={{ width: 'auto' }} type="date" value={custom.to} min={custom.from} onChange={(e) => setCustom({ ...custom, to: e.target.value })} aria-label="To" />
            </>
          )}
        </div>
      </div>
      {!an.data || !prog.data ? <Loading /> : <Body an={an.data} prog={prog.data} events={events.data ?? []} />}
    </div>
  );
}

function label(key: string, g: string): string {
  if (g === 'day') return new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (g === 'month') return new Date(`${key}-15T12:00:00`).toLocaleDateString(undefined, { month: 'short' });
  return key.slice(5);
}

function Body({ an, prog, events }: { an: AnalyticsData; prog: ProgressSummary; events: DomainEventRow[] }) {
  const labels = an.buckets.map((b) => label(b.key, an.granularity));
  const cats = CATEGORIES.filter((c) => an.minutesByCategory[c] > 0);
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="grid grid-4">
        <Tile label="Completion rate" value={an.completionRate === null ? '—' : `${Math.round(an.completionRate * 100)}%`} sub={`${an.totals.completedScheduled} of ${an.totals.scheduled} scheduled`} />
        <Tile label="Activities completed" value={String(an.totals.completions)} sub={`${an.totals.minutes} minutes in total`} />
        <Tile label="Study · exercise · reading" value={`${Math.round(an.totals.studyMinutes / 6) / 10}h`} sub={`${an.totals.fitnessMinutes} min exercise · ${an.totals.readingMinutes} min reading`} />
        <Tile label="XP earned" value={String(an.totals.xp)} sub={an.totals.avgSleepHours ? `avg sleep ${an.totals.avgSleepHours.toFixed(1)} h` : 'no sleep logged'} />
      </div>

      {an.empty ? (
        <div className="card"><Empty art="📈" title="Your charts will appear here">
          <p className="muted">Complete a few activities and this page fills with real trends — completion rate, time by category, XP and streaks.</p>
          <a className="btn primary" href="#/activities">Go to activities</a>
        </Empty></div>
      ) : (
        <>
          <div className="grid grid-2">
            <div className="card">
              <h3>Completion rate</h3>
              <LineChart labels={labels} values={an.buckets.map((b) => b.rate)} asPercent />
            </div>
            <div className="card">
              <div className="card-head"><h3>Focused time</h3><Legend items={[{ label: 'Study', color: CATEGORY_INFO.academics.color }, { label: 'Exercise', color: CATEGORY_INFO.fitness.color }, { label: 'Reading', color: CATEGORY_INFO.reading.color }]} /></div>
              <StackedBars labels={labels} unit="m" series={[
                { key: 's', label: 'Study', color: '#B3A8DE', values: an.buckets.map((b) => b.studyMinutes) },
                { key: 'f', label: 'Exercise', color: '#A9C29D', values: an.buckets.map((b) => b.fitnessMinutes) },
                { key: 'r', label: 'Reading', color: '#EBD37C', values: an.buckets.map((b) => b.readingMinutes) },
              ]} />
            </div>
          </div>
          <div className="grid grid-2">
            <div className="card">
              <div className="card-head"><h3>XP by track</h3><Legend items={XP_TRACKS.map((t) => ({ label: TRACK_INFO[t].label, color: TRACK_INFO[t].color }))} /></div>
              <StackedBars labels={labels} series={XP_TRACKS.map((t) => ({ key: t, label: TRACK_INFO[t].label, color: TRACK_INFO[t].color, values: an.buckets.map((b) => b.xp[t]) }))} />
            </div>
            <div className="card">
              <h3>Time by category</h3>
              <div className="row" style={{ gap: 20, alignItems: 'center' }}>
                <Donut centerLabel="minutes" parts={cats.map((c) => ({ label: CATEGORY_INFO[c].label, value: an.minutesByCategory[c], color: CATEGORY_INFO[c].color }))} />
                <div className="stack" style={{ gap: 6, flex: 1 }}>
                  {cats.map((c) => (
                    <div className="spread" key={c}><span><span className="cat-dot" style={{ display: 'inline-grid', width: 22, height: 22, background: CATEGORY_INFO[c].color, marginRight: 6, fontSize: '0.75rem' }}>{CATEGORY_INFO[c].emoji}</span>{CATEGORY_INFO[c].label}</span><span className="num">{an.minutesByCategory[c]} min</span></div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      <div className="grid grid-2">
        <div className="card">
          <h3>Levels</h3>
          <div className="stack">
            <div>
              <div className="spread"><strong>Overall · level {prog.level}</strong><span className="num faint">{prog.totalXp} XP · next at {prog.nextLevelXp}</span></div>
              <Bar value={(prog.totalXp - prog.currentLevelXp) / (prog.nextLevelXp - prog.currentLevelXp)} />
            </div>
            {prog.tracks.map((t) => (
              <div key={t.track} className="spread">
                <span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: t.color, marginRight: 8 }} />{t.label}</span>
                <span className="num faint">lvl {t.level} · {t.xp} XP{prog.todayXp[t.track] ? ` · today ${prog.todayXp[t.track]}/${XP_CONFIG.dailyTrackCap}` : ''}</span>
              </div>
            ))}
          </div>
          <p className="faint" style={{ marginTop: 10 }}>
            How XP works: {XP_CONFIG.perMinute} XP per minute ({XP_CONFIG.minPerCompletion}–{XP_CONFIG.maxPerCompletion} per completion), +{XP_CONFIG.consistencyBonus} for keeping a routine plus {XP_CONFIG.streakBonusPerDay}/streak day (max {XP_CONFIG.streakBonusCap}), capped at {XP_CONFIG.dailyTrackCap} XP per track per day. Each occurrence can only be completed once.
          </p>
        </div>
        <div className="card">
          <h3>Streaks</h3>
          {an.streaks.length === 0 ? <p className="muted">Recurring activities build streaks. Complete one on consecutive scheduled days.</p> : (
            <div className="list">
              {an.streaks.map((s) => (
                <div className="list-item" key={s.name}>
                  <span className="cat-dot" style={{ background: CATEGORY_INFO[s.category].color }}>{CATEGORY_INFO[s.category].emoji}</span>
                  <div className="grow"><div className="title">{s.name}</div></div>
                  <span className="badge warn">🔥 {s.current}</span><span className="faint">best {s.longest}</span>
                </div>
              ))}
            </div>
          )}
          {an.goals.total > 0 && <p className="faint" style={{ marginTop: 10 }}>Goals achieved: {an.goals.achieved} of {an.goals.total}</p>}
        </div>
      </div>

      <div className="card">
        <h3>Room progression rules</h3>
        <p className="muted" style={{ marginBottom: 10 }}>Your room only changes when these thresholds are met — nothing is random.</p>
        <div className="grid grid-2">
          {PROGRESSIONS.map((p) => {
            const d = describeProgress(p, prog.stats);
            return (
              <div key={p.objectKey} className="list-item" style={{ alignItems: 'flex-start' }}>
                <div className="grow">
                  <div className="spread"><strong>{ROOM_OBJECT_MAP[p.objectKey]?.label}</strong><LevelDots level={d.level} /></div>
                  <div className="faint">{d.name} · measured in {p.unit}</div>
                  <div className="faint num">levels at {p.thresholds.join(' / ')}{p.gate ? ` · plus ${p.gate.min.join(' / ')} ${STAT_LABELS[p.gate.stat]}` : ''}</div>
                  <div style={{ marginTop: 6 }}><Bar value={d.progress} /></div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-2">
        <div className="card">
          <h3>Recent XP</h3>
          {prog.recentXp.length === 0 ? <p className="muted">No XP yet.</p> : (
            <div className="list">
              {prog.recentXp.slice(0, 8).map((x, i) => (
                <div className="spread" key={i}><span style={{ fontSize: '0.88rem' }}>{x.reason}</span><span className="num" style={{ color: TRACK_INFO[x.track as keyof typeof TRACK_INFO]?.color }}>+{x.amount}{x.amount < x.requested ? ` (cap)` : ''}</span></div>
              ))}
            </div>
          )}
        </div>
        <div className="card">
          <h3>Under the hood · event log</h3>
          <p className="faint" style={{ marginBottom: 8 }}>Each completion is persisted as a domain event; rules derive new events from it.</p>
          <div className="event-log" data-testid="event-log">
            {events.map((e) => (
              <div key={e.id} className={e.causedBy ? 'child' : ''}><span className="t">{e.causedBy ? '↳ ' : ''}{e.type}</span><span className="faint">{new Date(e.createdAt).toLocaleTimeString()}</span></div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="card stat-tile">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      <div className="faint">{sub}</div>
    </div>
  );
}
