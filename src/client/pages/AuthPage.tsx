import { useState } from 'react';
import { DEFAULT_AVATAR } from '../../shared/catalog.ts';
import { Avatar } from '../components/avatar/Avatar.tsx';
import { ErrorNote } from '../components/ui/common.tsx';
import { errorText, post } from '../lib/api.ts';
import { useApp } from '../lib/store.tsx';
import type { Me } from '../lib/types.ts';

export function AuthPage() {
  const { setMe } = useApp();
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [form, setForm] = useState({ email: '', password: '', displayName: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const me =
        mode === 'register'
          ? await post<Me>('/api/auth/register', { ...form, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })
          : await post<Me>('/api/auth/login', { email: form.email, password: form.password });
      setMe(me);
      location.hash = '/room';
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-art">
        <div className="eyebrow" style={{ color: 'var(--cocoa)' }}>A cozy life simulator</div>
        <h1>The Digital<br />Dollhouse</h1>
        <p style={{ maxWidth: 440, fontSize: '1.08rem' }}>Your virtual room reflects the life you’re building. Study and your bookshelf fills. Keep a routine and your plant blooms. Sleep well and your bed gets cosier.</p>
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
          <Avatar config={DEFAULT_AVATAR} size={240} idle />
          <Avatar config={{ ...DEFAULT_AVATAR, hairStyle: 'hair_buns', hairColor: '#2E2421', skin: '#9A6545', top: 'top_hoodie', topColor: '#C6D6BE', bottom: 'bottom_jeans', bottomColor: '#9FB8D6', shoes: 'shoes_sneakers', shoesColor: '#FFF8F0', accessory: 'acc_glasses' }} size={210} idle />
        </div>
      </div>
      <div className="auth-form">
        <div className="card">
          <div className="tabs" role="tablist" style={{ marginBottom: 18 }}>
            <button role="tab" aria-selected={mode === 'register'} onClick={() => setMode('register')}>Create account</button>
            <button role="tab" aria-selected={mode === 'login'} onClick={() => setMode('login')}>Sign in</button>
          </div>
          <form className="stack" onSubmit={submit}>
            {mode === 'register' && (
              <label className="field">Display name<input className="input" name="displayName" autoComplete="nickname" required maxLength={40} value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></label>
            )}
            <label className="field">Email<input className="input" name="email" type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
            <label className="field">
              Password
              <input className="input" name="password" type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} required minLength={mode === 'register' ? 8 : 1} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              {mode === 'register' && <small>At least 8 characters.</small>}
            </label>
            <ErrorNote text={error} />
            <button className="btn primary" disabled={busy} style={{ justifyContent: 'center' }}>{mode === 'register' ? 'Move in →' : 'Welcome back →'}</button>
          </form>
        </div>
      </div>
    </div>
  );
}
