import { useEffect, useState } from 'react';
import { Loading } from './components/ui/common.tsx';
import { post } from './lib/api.ts';
import { useApp, useData, useHashRoute } from './lib/store.tsx';
import type { Notification } from './lib/types.ts';
import { ActivitiesPage } from './pages/ActivitiesPage.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { CalendarPage } from './pages/CalendarPage.tsx';
import { CollectionsPage } from './pages/CollectionsPage.tsx';
import { CompanionPage } from './pages/CompanionPage.tsx';
import { OnboardingPage } from './pages/OnboardingPage.tsx';
import { ProgressPage } from './pages/ProgressPage.tsx';
import { RoomPage } from './pages/RoomPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { WardrobePage } from './pages/WardrobePage.tsx';

const NAV = [
  { id: 'room', label: 'My Room', icon: '🏠', el: RoomPage },
  { id: 'activities', label: 'My Activities', icon: '📝', el: ActivitiesPage },
  { id: 'calendar', label: 'Calendar', icon: '📅', el: CalendarPage },
  { id: 'progress', label: 'Progress', icon: '📈', el: ProgressPage },
  { id: 'wardrobe', label: 'Wardrobe', icon: '👗', el: WardrobePage },
  { id: 'collections', label: 'Collections', icon: '🏆', el: CollectionsPage },
  { id: 'companion', label: 'AI Companion', icon: '💬', el: CompanionPage },
  { id: 'settings', label: 'Settings', icon: '⚙️', el: SettingsPage },
] as const;

export function App() {
  const { me, loading } = useApp();
  const [route] = useHashRoute();
  if (loading) return <Loading label="Unlocking the front door…" />;
  if (!me) return <AuthPage />;
  if (!me.onboarded) return <OnboardingPage />;
  const page = NAV.find((n) => n.id === route) ?? NAV[0];
  const Page = page.el;
  return (
    <div className="shell">
      <aside className="sidebar">
        <a className="brand" href="#/room" aria-label="The Digital Dollhouse home">
          <img className="brand-mark" src="/favicon.svg" alt="" />
          <span className="brand-name">Digital Dollhouse<small>Hi, {me.displayName}</small></span>
        </a>
        <nav className="nav" aria-label="Main">
          {NAV.map((n) => (
            <a key={n.id} href={`#/${n.id}`} aria-current={page.id === n.id ? 'page' : undefined}>
              <span className="icon" aria-hidden="true">{n.icon}</span>{n.label}
            </a>
          ))}
        </nav>
        <div className="sidebar-foot"><Notifications /></div>
      </aside>
      <main className="main" id="main">
        <Page />
      </main>
      <nav className="mobile-nav" aria-label="Main">
        {NAV.map((n) => (
          <a key={n.id} href={`#/${n.id}`} aria-current={page.id === n.id ? 'page' : undefined}>
            <span className="icon" aria-hidden="true">{n.icon}</span>{n.label.replace('My ', '').replace('AI ', '')}
          </a>
        ))}
      </nav>
      <Toasts />
      <Celebrations />
    </div>
  );
}

function Notifications() {
  const n = useData<Notification[]>('/api/notifications');
  const [open, setOpen] = useState(false);
  const unread = n.data?.filter((x) => !x.read).length ?? 0;
  return (
    <div style={{ position: 'relative' }}>
      <button className="btn ghost" style={{ width: '100%' }} onClick={async () => { setOpen(!open); if (!open && unread) { await post('/api/notifications/read'); n.reload(); } }} aria-expanded={open}>
        🔔 Notifications {unread > 0 && <span className="badge accent">{unread}</span>}
      </button>
      {open && (
        <div className="popover" style={{ bottom: 'calc(100% + 6px)', top: 'auto', left: 0, width: 280, maxHeight: 360, overflow: 'auto' }}>
          {(n.data ?? []).length === 0 ? <p className="muted">Nothing yet.</p> : (
            <div className="list">
              {n.data!.slice(0, 15).map((x) => (
                <div key={x.id}><strong style={{ fontSize: '0.86rem' }}>{x.title}</strong><div className="faint">{x.body}</div></div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Toasts() {
  const { toasts } = useApp();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>)}
    </div>
  );
}

const CONFETTI = ['#F3C8D5', '#D99BAD', '#CFC7EA', '#C6D6BE', '#F5E4A7'];

function Celebrations() {
  const { celebrations, dismissCelebration, reducedMotion, me } = useApp();
  const c = celebrations[0];
  useEffect(() => {
    if (!c) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && dismissCelebration(c.id);
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [c, dismissCelebration]);
  if (!c || me?.preferences.notifications.achievements === false) return null;
  return (
    <div className="backdrop" onClick={() => dismissCelebration(c.id)}>
      <div className="modal celebrate" role="alertdialog" aria-label={c.title} style={{ width: 'min(420px, 100%)' }} onClick={(e) => e.stopPropagation()}>
        {!reducedMotion && (
          <div className="confetti" aria-hidden="true">
            {Array.from({ length: 28 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, background: CONFETTI[i % 5], animationDelay: `${(i % 7) * 0.12}s` }} />)}
          </div>
        )}
        <div className="big" aria-hidden="true">{c.icon}</div>
        <h2 style={{ margin: '8px 0' }}>{c.title}</h2>
        <p className="muted">{c.body}</p>
        <button className="btn primary" style={{ marginTop: 16 }} onClick={() => dismissCelebration(c.id)} autoFocus>Lovely!</button>
      </div>
    </div>
  );
}
