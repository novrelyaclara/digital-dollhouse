import { useEffect, useState } from 'react';
import { AVATAR_SLOTS, CLOTHING_COLORS, EYE_COLORS, HAIR_COLORS, ITEMS, SKIN_TONES, type AvatarConfig, type AvatarSlot } from '../../shared/catalog.ts';
import { Avatar } from '../components/avatar/Avatar.tsx';
import { Loading } from '../components/ui/common.tsx';
import { del, errorText, post, put } from '../lib/api.ts';
import { useApp, useData } from '../lib/store.tsx';
import type { AvatarData } from '../lib/types.ts';

type Tab = 'body' | AvatarSlot;

export function AvatarEditor({ value, onChange, owned }: { value: AvatarConfig; onChange: (c: AvatarConfig) => void; owned: Set<string> }) {
  const [tab, setTab] = useState<Tab>('body');
  const set = <K extends keyof AvatarConfig>(k: K, v: AvatarConfig[K]) => onChange({ ...value, [k]: v });
  const slot = AVATAR_SLOTS.find((s) => s.slot === tab);
  return (
    <div className="stack">
      <div className="tabs" role="tablist" aria-label="Customise">
        <button role="tab" aria-selected={tab === 'body'} onClick={() => setTab('body')}>Body & face</button>
        {AVATAR_SLOTS.map((s) => <button key={s.slot} role="tab" aria-selected={tab === s.slot} onClick={() => setTab(s.slot)}>{s.label}</button>)}
      </div>
      {tab === 'body' ? (
        <div className="stack">
          <Swatches label="Skin tone" colors={SKIN_TONES} value={value.skin} onPick={(c) => set('skin', c)} />
          <Swatches label="Hair colour" colors={HAIR_COLORS} value={value.hairColor} onPick={(c) => set('hairColor', c)} />
          <Swatches label="Eye colour" colors={EYE_COLORS} value={value.eyeColor} onPick={(c) => set('eyeColor', c)} />
          <div>
            <div className="eyebrow" style={{ marginBottom: 6 }}>Face details</div>
            <div className="chips">
              <button className="chip" aria-pressed={value.blush} onClick={() => set('blush', !value.blush)}>Rosy cheeks</button>
              <button className="chip" aria-pressed={value.freckles} onClick={() => set('freckles', !value.freckles)}>Freckles</button>
            </div>
          </div>
        </div>
      ) : (
        <div className="stack">
          <div className="item-grid">
            {ITEMS.filter((i) => i.kind === 'avatar' && i.slot === tab).map((i) => {
              const has = owned.has(i.id);
              const preview = { ...value, [tab]: i.id } as AvatarConfig;
              return (
                <button key={i.id} className="item-card" aria-pressed={value[tab as AvatarSlot] === i.id} disabled={!has} onClick={() => set(tab as AvatarSlot, i.id)} title={has ? i.name : `Locked — ${i.description}`}>
                  {!has && <span className="lock" aria-label="Locked">🔒</span>}
                  <Avatar config={preview} size={110} title={i.name} />
                  <span className="name">{i.name}</span>
                  {!has && <span className="faint" style={{ fontSize: '0.7rem' }}>{i.description}</span>}
                </button>
              );
            })}
          </div>
          {slot?.colorField && <Swatches label={`${slot.label} colour`} colors={CLOTHING_COLORS} value={value[slot.colorField] as string} onPick={(c) => set(slot.colorField!, c as never)} />}
        </div>
      )}
    </div>
  );
}

function Swatches({ label, colors, value, onPick }: { label: string; colors: string[]; value: string; onPick: (c: string) => void }) {
  return (
    <div>
      <div className="eyebrow" style={{ marginBottom: 6 }}>{label}</div>
      <div className="swatches">{colors.map((c) => <button key={c} className="swatch" style={{ background: c }} aria-pressed={value === c} aria-label={`${label} ${c}`} onClick={() => onPick(c)} />)}</div>
    </div>
  );
}

export function WardrobePage() {
  const { toast, bump } = useApp();
  const data = useData<AvatarData>('/api/avatar');
  const [draft, setDraft] = useState<AvatarConfig | null>(null);
  const [presetName, setPresetName] = useState('');
  useEffect(() => {
    if (data.data && !draft) setDraft(data.data.config);
  }, [data.data, draft]);
  if (!data.data || !draft) return <Loading />;
  const owned = new Set(data.data.owned);
  const dirty = JSON.stringify(draft) !== JSON.stringify(data.data.config);

  async function save() {
    try {
      data.setData(await put<AvatarData>('/api/avatar', draft));
      toast('Outfit saved ✨', 'success');
      bump();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }
  async function savePreset() {
    try {
      data.setData(await post<AvatarData>('/api/avatar/presets', { name: presetName, config: draft }));
      setPresetName('');
      toast('Outfit added to your collection', 'success');
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  return (
    <div>
      <div className="page-head">
        <div><div className="eyebrow">Wardrobe</div><h1>Dress your doll</h1><p className="muted">Changes are a preview until you save. Locked items unlock through achievements.</p></div>
        <div className="row">
          {dirty && <button className="btn ghost" onClick={() => setDraft(data.data!.config)}>Undo changes</button>}
          <button className="btn primary" onClick={save} disabled={!dirty}>Save outfit</button>
        </div>
      </div>
      <div className="wardrobe">
        <div className="stack">
          <div className="avatar-stage">
            <Avatar config={draft} size={380} idle />
            {dirty && <span className="badge accent">Preview</span>}
          </div>
          <div className="card">
            <h3>Saved outfits</h3>
            <form className="row" onSubmit={(e) => { e.preventDefault(); void savePreset(); }}>
              <input className="input" style={{ flex: 1 }} placeholder="Outfit name" value={presetName} onChange={(e) => setPresetName(e.target.value)} maxLength={30} required />
              <button className="btn small">Save</button>
            </form>
            <div className="list" style={{ marginTop: 10 }}>
              {data.data.presets.map((p) => (
                <div className="list-item" key={p.id}>
                  <Avatar config={p.config} size={56} />
                  <div className="grow"><div className="title">{p.name}</div></div>
                  <button className="btn small" onClick={() => setDraft(p.config)}>Try on</button>
                  <button className="btn small ghost" aria-label={`Delete ${p.name}`} onClick={async () => data.setData(await del<AvatarData>(`/api/avatar/presets/${p.id}`))}>🗑</button>
                </div>
              ))}
              {data.data.presets.length === 0 && <p className="faint">Save combinations you love to switch between them quickly.</p>}
            </div>
          </div>
        </div>
        <div className="card"><AvatarEditor value={draft} onChange={setDraft} owned={owned} /></div>
      </div>
    </div>
  );
}
