import { DEFAULT_AVATAR, STAT_LABELS, type AvatarConfig } from '../../shared/catalog.ts';
import { Avatar } from '../components/avatar/Avatar.tsx';
import { Decor } from '../components/room/furniture.tsx';
import { Bar, Loading } from '../components/ui/common.tsx';
import { errorText, post } from '../lib/api.ts';
import { useApp, useData } from '../lib/store.tsx';
import type { Collections } from '../lib/types.ts';

export function CollectionsPage() {
  const { toast } = useApp();
  const col = useData<Collections>('/api/collections');
  if (!col.data) return <Loading />;
  const { achievements, items } = col.data;
  const unlockable = items.filter((i) => !i.default);
  const got = achievements.filter((a) => a.unlockedAt).length;

  async function claim(id: string) {
    try {
      col.setData(await post<Collections>(`/api/collections/${id}/claim`));
      toast('Added to your collection 💝', 'success');
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  return (
    <div>
      <div className="page-head">
        <div><div className="eyebrow">Collections</div><h1>Trophies & treasures</h1><p className="muted">{got} of {achievements.length} achievements · {unlockable.filter((i) => i.owned).length} of {unlockable.length} items unlocked</p></div>
      </div>
      <div className="stack" style={{ gap: 18 }}>
        <section>
          <h2 style={{ marginBottom: 10 }}>Achievements</h2>
          <div className="grid grid-3">
            {achievements.map((a) => (
              <div key={a.id} className={`ach ${a.unlockedAt ? '' : 'locked'}`}>
                <div className="icon" aria-hidden="true">{a.icon}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <strong>{a.name}</strong>
                  <div className="faint">{a.description}</div>
                  {a.unlockedAt ? <div className="faint">Unlocked {new Date(a.unlockedAt).toLocaleDateString()}</div> : (
                    <div style={{ marginTop: 4 }}><Bar value={a.current / a.threshold} /><div className="faint num">{Math.round(a.current)} / {a.threshold} {STAT_LABELS[a.stat]}</div></div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
        <section>
          <h2 style={{ marginBottom: 10 }}>Unlockable items</h2>
          <div className="item-grid">
            {unlockable.map((i) => (
              <div key={i.id} className="item-card" style={{ cursor: 'default', opacity: i.owned ? 1 : 0.65 }}>
                {!i.owned && <span className="lock">🔒</span>}
                {i.isNew && <span className="badge accent" style={{ position: 'absolute', top: 6, left: 6 }}>New</span>}
                <div style={{ height: 120, display: 'grid', placeItems: 'center', filter: i.owned ? undefined : 'grayscale(0.8)' }}>
                  {i.kind === 'decor' ? (
                    <svg viewBox={`-10 -20 ${(i.w ?? 60) + 20} ${(i.h ?? 60) + 30}`} width="100" height="110"><Decor id={i.id} w={i.w ?? 60} h={i.h ?? 60} /></svg>
                  ) : (
                    <Avatar size={118} config={{ ...DEFAULT_AVATAR, [i.slot!]: i.id } as AvatarConfig} />
                  )}
                </div>
                <span className="name">{i.name}</span>
                <span className="faint" style={{ fontSize: '0.72rem' }}>{i.description}</span>
                {i.isNew && <button className="btn small primary" onClick={() => claim(i.id)}>Claim</button>}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
