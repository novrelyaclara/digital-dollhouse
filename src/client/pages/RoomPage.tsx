import { useState } from 'react';
import {
  CATEGORY_INFO,
  CLOTHING_COLORS,
  FLOORINGS,
  ROOM_OBJECT_MAP,
  ROOM_THEMES,
  STAT_LABELS,
  WALLPAPERS,
  type Category,
} from '../../shared/catalog.ts';
import { Avatar } from '../components/avatar/Avatar.tsx';
import { Room } from '../components/room/Room.tsx';
import { ActivityForm, CompleteButton } from '../components/activities.tsx';
import { Bar, CategoryIcon, Empty, ErrorNote, LevelDots, Loading, Modal, describeSchedule, todayLocal } from '../components/ui/common.tsx';
import { del, errorText, patch, post } from '../lib/api.ts';
import { useApp, useData } from '../lib/store.tsx';
import type { Activity, AvatarData, CalendarData, Collections, JournalEntry, ProgressSummary, Quests, RoomObjectState, RoomState, SleepLog } from '../lib/types.ts';

export function RoomPage() {
  const { toast, recentUpgrades, bump } = useApp();
  const room = useData<RoomState>('/api/room');
  const avatar = useData<AvatarData>('/api/avatar');
  const acts = useData<Activity[]>('/api/activities');
  const progress = useData<ProgressSummary>('/api/progress');
  const quests = useData<Quests>('/api/quests');
  const cal = useData<CalendarData>('/api/calendar');
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [modal, setModal] = useState<'decorate' | 'layouts' | 'decor' | null>(null);

  if (room.error) return <ErrorNote text={room.error} />;
  if (!room.data || !avatar.data) return <Loading label="Opening your room…" />;
  const r = room.data;
  const today = todayLocal();
  const upcoming = cal.data?.occurrences.filter((o) => o.day >= today && !o.completed && !o.isDeadline).length ?? 0;

  async function onMove(key: string, x: number, y: number) {
    try {
      room.setData(await patch<RoomState>(`/api/room/objects/${key}`, { x, y }));
      return true;
    } catch (e) {
      toast(errorText(e), 'error');
      return false;
    }
  }

  const sel = r.objects.find((o) => o.key === selected) ?? null;
  const p = progress.data;

  return (
    <div>
      <div className="room-toolbar">
        {p && (
          <div className="hud" aria-label={`Level ${p.level}, ${p.totalXp} XP`}>
            <div className="lvl num">{p.level}</div>
            <div style={{ minWidth: 160 }}>
              <div className="spread faint"><span>Level {p.level}</span><span className="num">{p.totalXp - p.currentLevelXp} / {p.nextLevelXp - p.currentLevelXp} XP</span></div>
              <Bar value={(p.totalXp - p.currentLevelXp) / (p.nextLevelXp - p.currentLevelXp)} />
            </div>
          </div>
        )}
        <div className="row">
          <button className={`btn ${editing ? 'primary' : ''}`} onClick={() => { setEditing((e) => !e); setSelected(null); }} aria-pressed={editing}>
            {editing ? '✓ Done arranging' : '✥ Arrange'}
          </button>
          <button className="btn" onClick={() => setModal('decorate')}>🎨 Decorate</button>
          <button className="btn" onClick={() => setModal('decor')}>🪴 Add decor</button>
          <button className="btn" onClick={() => setModal('layouts')}>🗂 Layouts</button>
        </div>
      </div>
      <div className="room-layout">
        <div className="room-stage card" style={{ padding: 10 }}>
          {editing && <div className="edit-banner">Drag furniture to move it · arrow keys work too</div>}
          <Room
            room={r}
            avatar={avatar.data.config}
            selected={selected}
            onSelect={setSelected}
            editing={editing}
            onMove={onMove}
            upcoming={upcoming}
            recentUpgrades={recentUpgrades}
          />
        </div>
        <aside className="panel">
          {selected === 'avatar' ? (
            <AvatarPanel data={avatar.data} onClose={() => setSelected(null)} />
          ) : sel ? (
            <ObjectPanel
              key={sel.key}
              obj={sel}
              activities={acts.data ?? []}
              cal={cal.data}
              onClose={() => setSelected(null)}
              onRoom={(s) => room.setData(s)}
            />
          ) : (
            <TodayPanel activities={acts.data ?? []} quests={quests.data} />
          )}
        </aside>
      </div>
      {modal === 'decorate' && <DecorateModal room={r} onRoom={(s) => room.setData(s)} onClose={() => setModal(null)} />}
      {modal === 'layouts' && <LayoutsModal room={r} onRoom={(s) => { room.setData(s); bump(); }} onClose={() => setModal(null)} />}
      {modal === 'decor' && <DecorModal room={r} onRoom={(s) => room.setData(s)} onClose={() => setModal(null)} />}
    </div>
  );
}

function TodayPanel({ activities, quests }: { activities: Activity[]; quests: Quests | null }) {
  const [creating, setCreating] = useState(false);
  const todays = activities.filter((a) => a.completedToday || isDueToday(a));
  return (
    <div className="stack">
      <div className="card">
        <div className="card-head">
          <h2>Today</h2>
          <button className="btn small" onClick={() => setCreating(true)}>+ Activity</button>
        </div>
        {activities.length === 0 ? (
          <Empty art="🌱" title="Your room is waiting">
            <p className="muted">Create your first activity. Completing it is what makes your room grow.</p>
            <button className="btn primary" onClick={() => setCreating(true)}>Create an activity</button>
          </Empty>
        ) : todays.length === 0 ? (
          <p className="muted">Nothing scheduled today. Enjoy the breather ☁️</p>
        ) : (
          <div className="list">
            {todays.map((a) => (
              <div className="list-item" key={a.id}>
                <CategoryIcon category={a.category} />
                <div className="grow">
                  <div className="title">{a.name}</div>
                  <div className="faint">{a.durationMinutes} min{a.streak.current > 1 ? ` · 🔥 ${a.streak.current}` : ''}</div>
                </div>
                <CompleteButton activity={a} compact />
              </div>
            ))}
          </div>
        )}
        <p className="faint" style={{ marginTop: 12 }}>Tip: click any object in your room to see what grows it.</p>
      </div>
      {quests && quests.active.length > 0 && (
        <div className="card">
          <h3>Quests</h3>
          <div className="list">
            {quests.active.map((q) => (
              <div key={q.id} className="stack" style={{ gap: 4 }}>
                <div className="spread">
                  <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>{q.completed ? '✅ ' : ''}{q.title}</span>
                  <span className="faint num">{Math.round(q.progress)}/{q.target}{q.measure === 'minutes' ? ' min' : ''}</span>
                </div>
                <Bar value={q.progress / q.target} tone="sage" />
              </div>
            ))}
          </div>
        </div>
      )}
      {creating && <ActivityForm onClose={() => setCreating(false)} />}
    </div>
  );
}

export function isDueToday(a: Activity): boolean {
  const today = todayLocal();
  if (today < a.startDate || (a.endDate && today > a.endDate)) return false;
  if (a.frequency === 'daily') return true;
  if (a.frequency === 'weekly') return a.daysOfWeek.includes(new Date().getDay());
  return a.startDate <= today && a.totalCompletions === 0;
}

function ObjectPanel({ obj, activities, cal, onClose, onRoom }: { obj: RoomObjectState; activities: Activity[]; cal: CalendarData | null; onClose: () => void; onRoom: (r: RoomState) => void }) {
  const { toast } = useApp();
  const def = ROOM_OBJECT_MAP[obj.key];
  const cats = def?.categories ?? [];
  const related = activities.filter((a) => cats.includes(a.category));
  const pr = obj.progress;

  async function setColor(color: string) {
    try {
      onRoom(await patch<RoomState>(`/api/room/objects/${obj.key}`, { color }));
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }
  async function flip() {
    try {
      onRoom(await patch<RoomState>(`/api/room/objects/${obj.key}`, { flipped: !obj.flipped }));
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }
  async function removeDecor() {
    try {
      onRoom(await del<RoomState>(`/api/room/decor/${obj.key}`));
      onClose();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  return (
    <div className="stack">
      <div className="card" data-testid="object-panel">
        <div className="card-head">
          <div>
            <div className="eyebrow">{obj.kind === 'decor' ? 'Decoration' : 'Furniture'}</div>
            <h2>{obj.label}</h2>
          </div>
          <button className="btn ghost icon-only" onClick={onClose} aria-label="Close panel">✕</button>
        </div>
        {def && <p className="muted">{def.description}</p>}
        {pr && (
          <div style={{ marginTop: 12 }}>
            <div className="obj-level">
              <LevelDots level={obj.level} />
              <strong data-testid="object-level-name">Level {obj.level} · {pr.name}</strong>
            </div>
            {pr.nextLevel ? (
              <>
                <Bar value={pr.progress} />
                <p className="faint" style={{ marginTop: 6 }}>
                  Next: <strong>{pr.nextName}</strong> — needs {fmt(pr.scoreNeeded!)} (you have {fmt(pr.score)})
                  {pr.gateStat && pr.gateNeeded ? ` and ${pr.gateNeeded} ${STAT_LABELS[pr.gateStat]} (you have ${pr.gateValue})` : ''}.
                </p>
              </>
            ) : (
              <p className="faint">Fully grown. Beautiful work. ✨</p>
            )}
          </div>
        )}
        {(def?.colorable || obj.kind === 'decor') && (
          <>
            <div className="divider" />
            {def?.colorable && (
              <>
                <div className="eyebrow" style={{ marginBottom: 6 }}>Colour</div>
                <div className="swatches">
                  {CLOTHING_COLORS.map((c) => (
                    <button key={c} className="swatch" style={{ background: c }} aria-pressed={obj.color === c} aria-label={`Colour ${c}`} onClick={() => setColor(c)} />
                  ))}
                </div>
              </>
            )}
            <div className="row" style={{ marginTop: 10 }}>
              {obj.movable && <button className="btn small" onClick={flip}>⇋ Flip</button>}
              {obj.kind === 'decor' && <button className="btn small danger" onClick={removeDecor}>Remove from room</button>}
            </div>
          </>
        )}
      </div>
      <ObjectActions obj={obj} related={related} cats={cats} cal={cal} />
    </div>
  );
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function ObjectActions({ obj, related, cats, cal }: { obj: RoomObjectState; related: Activity[]; cats: Category[]; cal: CalendarData | null }) {
  const [creating, setCreating] = useState(false);
  switch (obj.key) {
    case 'bed':
      return <SleepCard />;
    case 'desk':
      return (
        <>
          <RelatedActivities related={related} cats={cats} onCreate={() => setCreating(true)} />
          <JournalCard />
          {creating && <ActivityForm defaults={{ category: cats[0] ?? 'academics', name: 'Focused study', durationMinutes: 45 }} onClose={() => setCreating(false)} />}
        </>
      );
    case 'calendar': {
      const today = todayLocal();
      const next = (cal?.occurrences ?? []).filter((o) => o.day >= today && !o.completed).slice(0, 6);
      return (
        <div className="card">
          <h3>Coming up</h3>
          {next.length === 0 ? <p className="muted">Nothing scheduled.</p> : (
            <div className="list">
              {next.map((o, i) => (
                <div className="list-item" key={i}>
                  <CategoryIcon category={o.category} size={28} />
                  <div className="grow"><div className="title">{o.name}</div><div className="faint">{o.day === today ? 'Today' : o.day}{o.startTime ? ` · ${o.startTime}` : ''}</div></div>
                </div>
              ))}
            </div>
          )}
          <a className="btn small" href="#/calendar" style={{ marginTop: 10 }}>Open calendar</a>
        </div>
      );
    }
    case 'wardrobe':
      return <div className="card"><p className="muted">Your outfits live here.</p><a className="btn primary" href="#/wardrobe" style={{ marginTop: 10 }}>Open wardrobe</a></div>;
    case 'trophy_shelf':
      return <TrophyCard />;
    case 'window':
      return <div className="card"><p className="muted">It’s {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} where you are. The sky and the room’s lighting follow your local time.</p></div>;
    case 'pet_corner':
      return <div className="card"><p className="muted">Your cat gets happier with every day you complete at least one activity. No guilt if you miss a day — it never gets sad, it just waits for you.</p></div>;
    case 'plant':
      return (
        <div className="card">
          <p className="muted">Grows from <strong>recurring</strong> routines — every day you complete one counts, and your best streak unlocks the bigger stages.</p>
          {related.length > 0 && <div className="divider" />}
          <RelatedList related={related} />
        </div>
      );
    default:
      if (cats.length === 0) return null;
      return (
        <>
          <RelatedActivities related={related} cats={cats} onCreate={() => setCreating(true)} />
          {creating && <ActivityForm defaults={{ category: cats[0]! }} onClose={() => setCreating(false)} />}
        </>
      );
  }
}

function RelatedList({ related }: { related: Activity[] }) {
  return (
    <div className="list">
      {related.map((a) => (
        <div className="list-item" key={a.id}>
          <CategoryIcon category={a.category} size={28} />
          <div className="grow"><div className="title">{a.name}</div><div className="faint">{describeSchedule(a)} · {a.durationMinutes} min</div></div>
          {isDueToday(a) || a.completedToday ? <CompleteButton activity={a} compact /> : <span className="faint">not today</span>}
        </div>
      ))}
    </div>
  );
}

function RelatedActivities({ related, cats, onCreate }: { related: Activity[]; cats: Category[]; onCreate: () => void }) {
  return (
    <div className="card">
      <div className="card-head">
        <h3>{cats.map((c) => CATEGORY_INFO[c].label).join(' & ')}</h3>
        <button className="btn small" onClick={onCreate}>+ Add</button>
      </div>
      {related.length === 0 ? <p className="muted">No {cats.map((c) => CATEGORY_INFO[c].label.toLowerCase()).join(' or ')} activities yet — add one to start growing this.</p> : <RelatedList related={related} />}
    </div>
  );
}

function SleepCard() {
  const { celebrate, bump, toast } = useApp();
  const logs = useData<SleepLog[]>('/api/sleep');
  const yesterday = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const [night, setNight] = useState(yesterday);
  const [hours, setHours] = useState(7.5);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await post<{ outcome: Parameters<typeof celebrate>[0] }>('/api/sleep', { night, hours });
      celebrate(res.outcome);
      toast('Sleep logged 🌙', 'success');
      bump();
    } catch (err) {
      setError(errorText(err));
    }
  }
  return (
    <div className="card">
      <h3>Log your sleep</h3>
      <form onSubmit={submit} className="stack">
        <div className="form-grid">
          <label className="field">Night of<input className="input" type="date" value={night} max={todayLocal()} onChange={(e) => setNight(e.target.value)} /></label>
          <label className="field">Hours<input className="input num" type="number" step="0.25" min={0} max={16} value={hours} onChange={(e) => setHours(Number(e.target.value))} /></label>
        </div>
        <p className="faint">7–9.5 hours counts as a good night and makes your bed cosier.</p>
        <ErrorNote text={error} />
        <button className="btn primary">Log sleep</button>
      </form>
      {logs.data && logs.data.length > 0 && (
        <>
          <div className="divider" />
          <div className="list">
            {logs.data.slice(0, 5).map((l) => (
              <div className="spread" key={l.id}><span className="faint">{l.night}</span><span className="num">{l.hours} h {l.hours >= 7 && l.hours <= 9.5 ? '✓' : ''}</span></div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function JournalCard() {
  const { celebrate, bump, toast } = useApp();
  const entries = useData<JournalEntry[]>('/api/journal');
  const [body, setBody] = useState('');
  const [mood, setMood] = useState<number | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await post<{ outcome: Parameters<typeof celebrate>[0] }>('/api/journal', { body, mood });
      celebrate(res.outcome);
      setBody('');
      setMood(null);
      toast('Reflection saved 📓', 'success');
      bump();
    } catch (err) {
      toast(errorText(err), 'error');
    }
  }
  return (
    <div className="card">
      <h3>Journal</h3>
      <form onSubmit={submit} className="stack">
        <div className="chips" aria-label="Mood">
          {['😞', '😕', '😐', '🙂', '😄'].map((m, i) => (
            <button type="button" key={m} className="chip" aria-pressed={mood === i + 1} onClick={() => setMood(mood === i + 1 ? null : i + 1)} aria-label={`Mood ${i + 1} of 5`}>{m}</button>
          ))}
        </div>
        <textarea className="input" placeholder="How did today go?" value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} rows={3} />
        <button className="btn primary" disabled={!body.trim()}>Save reflection</button>
      </form>
      {entries.data && entries.data.length > 0 && (
        <>
          <div className="divider" />
          <div className="list">
            {entries.data.slice(0, 3).map((j) => (
              <div key={j.id}><div className="faint">{j.day}{j.mood ? ` · ${['😞', '😕', '😐', '🙂', '😄'][j.mood - 1]}` : ''}</div><p style={{ fontSize: '0.9rem' }}>{j.body}</p></div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function TrophyCard() {
  const col = useData<Collections>('/api/collections');
  const got = col.data?.achievements.filter((a) => a.unlockedAt) ?? [];
  return (
    <div className="card">
      <h3>Achievements</h3>
      {got.length === 0 ? <p className="muted">Complete your first activity to earn your first trophy.</p> : (
        <div className="list">{got.slice(0, 6).map((a) => <div className="row" key={a.id}><span style={{ fontSize: '1.3rem' }}>{a.icon}</span><strong>{a.name}</strong></div>)}</div>
      )}
      <a className="btn small" href="#/collections" style={{ marginTop: 10 }}>All collections</a>
    </div>
  );
}

function AvatarPanel({ data, onClose }: { data: AvatarData; onClose: () => void }) {
  return (
    <div className="card" style={{ textAlign: 'center' }}>
      <div className="card-head"><h2>You</h2><button className="btn ghost icon-only" onClick={onClose} aria-label="Close panel">✕</button></div>
      <div style={{ display: 'grid', placeItems: 'center' }}><Avatar config={data.config} size={260} idle /></div>
      <a className="btn primary" href="#/wardrobe" style={{ marginTop: 12 }}>Change outfit</a>
    </div>
  );
}

function DecorateModal({ room, onRoom, onClose }: { room: RoomState; onRoom: (r: RoomState) => void; onClose: () => void }) {
  const { toast } = useApp();
  const ap = room.appearance;
  async function update(p: Record<string, string>) {
    try {
      onRoom(await patch<RoomState>('/api/room/appearance', p));
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }
  const wallColors = ['#F8E1E6', '#E6E0F5', '#E3EDDD', '#FBF1CF', '#FFF8F0', '#E4EEF6', '#F4E3D7', '#3F3A4B'];
  const floorColors = ['#C9A27E', '#D8C8B8', '#E8DCCB', '#B98F6C', '#A07B6C', '#E9E2F2', '#C6D6BE', '#8E7468'];
  return (
    <Modal title="Decorate your room" onClose={onClose}>
      <div className="stack">
        <div>
          <div className="eyebrow" style={{ marginBottom: 6 }}>Theme</div>
          <div className="chips">{ROOM_THEMES.map((t) => <button key={t.id} className="chip" aria-pressed={ap.themeId === t.id} onClick={() => update({ themeId: t.id })}>{t.name}</button>)}</div>
        </div>
        <div>
          <div className="eyebrow" style={{ marginBottom: 6 }}>Wallpaper</div>
          <div className="chips">{WALLPAPERS.map((w) => <button key={w} className="chip" aria-pressed={ap.wallpaper === w} onClick={() => update({ wallpaper: w })}>{w}</button>)}</div>
          <div className="swatches" style={{ marginTop: 8 }}>{wallColors.map((c) => <button key={c} className="swatch" style={{ background: c }} aria-pressed={ap.wallColor === c} aria-label={`Wall colour ${c}`} onClick={() => update({ wallColor: c })} />)}</div>
        </div>
        <div>
          <div className="eyebrow" style={{ marginBottom: 6 }}>Flooring</div>
          <div className="chips">{FLOORINGS.map((f) => <button key={f} className="chip" aria-pressed={ap.flooring === f} onClick={() => update({ flooring: f })}>{f}</button>)}</div>
          <div className="swatches" style={{ marginTop: 8 }}>{floorColors.map((c) => <button key={c} className="swatch" style={{ background: c }} aria-pressed={ap.floorColor === c} aria-label={`Floor colour ${c}`} onClick={() => update({ floorColor: c })} />)}</div>
        </div>
        <div>
          <div className="eyebrow" style={{ marginBottom: 6 }}>Rug</div>
          <div className="swatches">{CLOTHING_COLORS.map((c) => <button key={c} className="swatch" style={{ background: c }} aria-pressed={ap.rugColor === c} aria-label={`Rug colour ${c}`} onClick={async () => { await update({ rugColor: c }); await patch<RoomState>('/api/room/objects/rug', { color: c }).then(onRoom).catch(() => {}); }} />)}</div>
        </div>
      </div>
    </Modal>
  );
}

function DecorModal({ room, onRoom, onClose }: { room: RoomState; onRoom: (r: RoomState) => void; onClose: () => void }) {
  const { toast } = useApp();
  async function place(itemId: string) {
    try {
      onRoom(await post<RoomState>('/api/room/decor', { itemId }));
      toast('Placed! Use Arrange to move it.', 'success');
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }
  return (
    <Modal title="Your decorations" onClose={onClose}>
      {room.availableDecor.length === 0 ? (
        <Empty art="🎁" title="No decorations yet">
          <p className="muted">Decorations are rewards for achievements — your first one arrives with your first completed activity.</p>
        </Empty>
      ) : (
        <div className="list">
          {room.availableDecor.map((d) => (
            <div className="list-item" key={d.id}>
              <div className="grow"><div className="title">{d.name}</div></div>
              {d.placed ? <span className="badge good">In your room</span> : <button className="btn small primary" onClick={() => place(d.id)}>Place</button>}
            </div>
          ))}
        </div>
      )}
      <a className="btn small" href="#/collections" style={{ marginTop: 14 }} onClick={onClose}>See what you can unlock</a>
    </Modal>
  );
}

function LayoutsModal({ room, onRoom, onClose }: { room: RoomState; onRoom: (r: RoomState) => void; onClose: () => void }) {
  const { toast } = useApp();
  const [name, setName] = useState('');
  const run = async (fn: () => Promise<RoomState>, msg: string) => {
    try {
      onRoom(await fn());
      toast(msg, 'success');
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };
  return (
    <Modal title="Room layouts" onClose={onClose}>
      <form className="row" onSubmit={(e) => { e.preventDefault(); void run(() => post('/api/room/layouts', { name }), 'Layout saved'); setName(''); }}>
        <input className="input" style={{ flex: 1 }} placeholder="Name this layout (e.g. Exam season)" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required />
        <button className="btn primary">Save current</button>
      </form>
      <div className="divider" />
      {room.layouts.length === 0 ? <p className="muted">No saved layouts yet.</p> : (
        <div className="list">
          {room.layouts.map((l) => (
            <div className="list-item" key={l.id}>
              <div className="grow"><div className="title">{l.name}</div><div className="faint">{new Date(l.createdAt).toLocaleString()}</div></div>
              <button className="btn small" onClick={() => run(() => post(`/api/room/layouts/${l.id}/restore`), `Restored “${l.name}”`)}>Restore</button>
              <button className="btn small ghost" onClick={() => run(() => del(`/api/room/layouts/${l.id}`), 'Layout deleted')} aria-label={`Delete ${l.name}`}>🗑</button>
            </div>
          ))}
        </div>
      )}
      <div className="divider" />
      <button className="btn danger" onClick={() => confirm('Move all furniture back to the starting layout and take decorations down? Your progress is not affected.') && run(() => post('/api/room/reset'), 'Room reset')}>
        Reset to default layout
      </button>
    </Modal>
  );
}
