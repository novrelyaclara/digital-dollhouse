import { useEffect, useRef, useState } from 'react';
import { Loading } from '../components/ui/common.tsx';
import { errorText, get, post } from '../lib/api.ts';
import { useApp, useData } from '../lib/store.tsx';
import type { ChatMessage, ChatResult, Insights, PendingRecommendation } from '../lib/types.ts';

interface Msg { role: 'user' | 'assistant'; content: string; provider?: string | null }

export function CompanionPage() {
  const { toast, bump } = useApp();
  const insights = useData<Insights>('/api/ai/insights');
  const convs = useData<{ id: string; title: string; created_at: string }[]>('/api/ai/conversations');
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [recs, setRecs] = useState<PendingRecommendation[] | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (insights.data && !recs) setRecs(insights.data.recommendations); }, [insights.data, recs]);
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' }); }, [messages, busy]);

  async function send(text: string) {
    if (!text.trim() || busy) return;
    setMessages((m) => [...m, { role: 'user', content: text }]);
    setInput('');
    setBusy(true);
    try {
      const res = await post<ChatResult>('/api/ai/chat', { message: text, conversationId });
      setConversationId(res.conversationId);
      setMessages((m) => [...m, { role: 'assistant', content: res.reply, provider: res.provider }]);
      setRecs(res.recommendations);
      convs.reload();
    } catch (e) {
      setMessages((m) => [...m, { role: 'assistant', content: `Sorry — ${errorText(e)}` }]);
    } finally {
      setBusy(false);
    }
  }

  async function openConversation(id: string) {
    const msgs = await get<ChatMessage[]>(`/api/ai/conversations/${id}`);
    setConversationId(id);
    setMessages(msgs.map((m) => ({ role: m.role as Msg['role'], content: m.content, provider: m.provider })));
  }

  async function resolve(id: string, accept: boolean) {
    try {
      const res = await post<{ pending: PendingRecommendation[] }>(`/api/ai/recommendations/${id}/${accept ? 'accept' : 'dismiss'}`);
      setRecs(res.pending);
      toast(accept ? 'Done — your activities were updated' : 'Suggestion dismissed', accept ? 'success' : 'info');
      bump();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  async function reflection() {
    setBusy(true);
    try {
      const r = await post<{ text: string }>('/api/ai/weekly-reflection');
      setMessages((m) => [...m, { role: 'assistant', content: r.text, provider: 'deterministic' }]);
    } finally {
      setBusy(false);
    }
  }

  if (!insights.data) return <Loading />;
  const an = insights.data.analysis;
  const pct = (r: number | null) => (r === null ? '—' : `${Math.round(r * 100)}%`);

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="eyebrow">AI companion</div>
          <h1>Let’s make it manageable</h1>
          <p className="muted">Answers are built from your real activity data. Suggestions never change anything until you accept them.</p>
        </div>
        <span className="badge" title="Which engine wrote the replies">{insights.data.provider === 'deterministic' ? '⚙️ Deterministic engine' : `✨ ${insights.data.provider} + deterministic facts`}</span>
      </div>
      <div className="room-layout">
        <div className="card chat">
          <div className="chat-log" ref={logRef} aria-live="polite">
            {messages.length === 0 && (
              <div className="stack">
                <p className="muted">Ask me about your routines, or try one of these:</p>
                <div className="chips">{insights.data.suggestedPrompts.map((p) => <button key={p} className="chip" onClick={() => send(p)}>{p}</button>)}</div>
              </div>
            )}
            {messages.map((m, i) => <div key={i} className={`msg ${m.role}`}>{m.content}</div>)}
            {busy && <div className="msg assistant"><span className="typing" aria-label="Thinking"><i /><i /><i /></span></div>}
          </div>
          <form className="chat-input" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
            <input className="input" value={input} onChange={(e) => setInput(e.target.value)} placeholder="e.g. Why have I been missing my morning routine?" maxLength={1000} aria-label="Message" />
            <button className="btn primary" disabled={busy || !input.trim()}>Send</button>
          </form>
        </div>
        <aside className="stack">
          <div className="card">
            <h3>Last {an.windowDays} days</h3>
            <div className="spread"><span className="muted">Completion</span><strong className="num">{pct(an.overall.rate)}</strong></div>
            <div className="spread"><span className="muted">This week vs last</span><strong className="num">{pct(an.lastWeekRate)} / {pct(an.prevWeekRate)}</strong></div>
            <div className="spread"><span className="muted">Planned per day</span><strong className="num" style={{ color: an.load.overloaded ? 'var(--bad)' : undefined }}>{an.load.avgPlannedMinutes} / {an.load.budget} min</strong></div>
            {an.bestTimeOfDay && <div className="spread"><span className="muted">Best time of day</span><strong>{an.bestTimeOfDay}</strong></div>}
            <button className="btn small" style={{ marginTop: 10 }} onClick={reflection} disabled={busy}>📝 Weekly reflection</button>
          </div>
          <div className="card">
            <div className="card-head"><h3>Suggestions</h3><button className="btn small ghost" onClick={async () => setRecs(await post<PendingRecommendation[]>('/api/ai/recommendations/refresh'))}>Refresh</button></div>
            {!recs || recs.length === 0 ? <p className="muted">No suggestions right now. Things look balanced.</p> : (
              <div className="stack">
                {recs.map((r) => (
                  <div className="rec" key={r.id}>
                    <strong>{r.title}</strong>
                    <p className="muted" style={{ fontSize: '0.86rem' }}>{r.rationale}</p>
                    <div className="row">
                      {r.action.type !== 'none' && <button className="btn small primary" onClick={() => resolve(r.id, true)}>Accept</button>}
                      <button className="btn small ghost" onClick={() => resolve(r.id, false)}>{r.action.type === 'none' ? 'Got it' : 'Dismiss'}</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          {convs.data && convs.data.length > 0 && (
            <div className="card">
              <div className="card-head"><h3>History</h3><button className="btn small ghost" onClick={() => { setConversationId(undefined); setMessages([]); }}>New chat</button></div>
              <div className="list">
                {convs.data.slice(0, 8).map((c) => (
                  <button key={c.id} className="list-item" style={{ font: 'inherit', textAlign: 'left', cursor: 'pointer' }} onClick={() => openConversation(c.id)} aria-current={c.id === conversationId}>
                    <div className="grow"><div className="title">{c.title}</div><div className="faint">{new Date(c.created_at).toLocaleDateString()}</div></div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
