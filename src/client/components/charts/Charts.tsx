/** Small, dependency-free SVG charts tuned to the app palette. */

export interface Series {
  key: string;
  label: string;
  color: string;
  values: number[];
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

export function StackedBars({ labels, series, height = 200, unit = '' }: { labels: string[]; series: Series[]; height?: number; unit?: string }) {
  const W = 640;
  const H = height;
  const pad = { l: 36, r: 8, t: 10, b: 26 };
  const totals = labels.map((_, i) => series.reduce((s, x) => s + (x.values[i] ?? 0), 0));
  const max = niceMax(Math.max(...totals, 0));
  const bw = (W - pad.l - pad.r) / Math.max(1, labels.length);
  const y = (v: number) => H - pad.b - (v / max) * (H - pad.t - pad.b);
  const every = Math.ceil(labels.length / 10);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Stacked bar chart: ${series.map((s) => s.label).join(', ')}`}>
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line className="grid-line" x1={pad.l} x2={W - pad.r} y1={y(max * f)} y2={y(max * f)} />
          <text x={pad.l - 6} y={y(max * f) + 4} textAnchor="end">{Math.round(max * f)}{unit}</text>
        </g>
      ))}
      {labels.map((lab, i) => {
        let acc = 0;
        return (
          <g key={lab}>
            {series.map((s) => {
              const v = s.values[i] ?? 0;
              if (v <= 0) return null;
              const y0 = y(acc);
              acc += v;
              const y1 = y(acc);
              return (
                <rect key={s.key} x={pad.l + i * bw + bw * 0.18} width={bw * 0.64} y={y1} height={Math.max(0, y0 - y1)} rx={Math.min(5, bw * 0.15)} fill={s.color}>
                  <title>{`${lab} · ${s.label}: ${Math.round(v)}${unit}`}</title>
                </rect>
              );
            })}
            {i % every === 0 && <text x={pad.l + i * bw + bw / 2} y={H - 8} textAnchor="middle">{lab}</text>}
          </g>
        );
      })}
    </svg>
  );
}

export function LineChart({ labels, values, color = '#C97F95', height = 180, asPercent = false }: { labels: string[]; values: (number | null)[]; color?: string; height?: number; asPercent?: boolean }) {
  const W = 640;
  const H = height;
  const pad = { l: 36, r: 10, t: 12, b: 26 };
  const max = asPercent ? 1 : niceMax(Math.max(...values.map((v) => v ?? 0), 0));
  const x = (i: number) => pad.l + (labels.length <= 1 ? (W - pad.l - pad.r) / 2 : (i * (W - pad.l - pad.r)) / (labels.length - 1));
  const y = (v: number) => H - pad.b - (v / max) * (H - pad.t - pad.b);
  const pts = values.map((v, i) => (v === null ? null : [x(i), y(v)] as const));
  const segs: string[] = [];
  let cur = '';
  for (const p of pts) {
    if (!p) { if (cur) segs.push(cur); cur = ''; continue; }
    cur += `${cur ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)} `;
  }
  if (cur) segs.push(cur);
  const every = Math.ceil(labels.length / 10);
  const fmt = (v: number) => (asPercent ? `${Math.round(v * 100)}%` : String(Math.round(v)));
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Line chart">
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line className="grid-line" x1={pad.l} x2={W - pad.r} y1={y(max * f)} y2={y(max * f)} />
          <text x={pad.l - 6} y={y(max * f) + 4} textAnchor="end">{fmt(max * f)}</text>
        </g>
      ))}
      {segs.map((d, i) => <path key={i} d={d} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />)}
      {pts.map((p, i) => p && (
        <circle key={i} cx={p[0]} cy={p[1]} r="4.5" fill="var(--surface)" stroke={color} strokeWidth="2.5">
          <title>{`${labels[i]}: ${fmt(values[i]!)}`}</title>
        </circle>
      ))}
      {labels.map((l, i) => i % every === 0 && <text key={l} x={x(i)} y={H - 8} textAnchor="middle">{l}</text>)}
    </svg>
  );
}

export function Donut({ parts, size = 170, centerLabel }: { parts: { label: string; value: number; color: string }[]; size?: number; centerLabel?: string }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const r = 62;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <svg viewBox="0 0 170 170" width={size} height={size} role="img" aria-label={`Distribution: ${parts.map((p) => `${p.label} ${p.value}`).join(', ')}`}>
      <circle cx="85" cy="85" r={r} fill="none" stroke="var(--surface-2)" strokeWidth="22" />
      {total > 0 && parts.filter((p) => p.value > 0).map((p) => {
        const len = (p.value / total) * c;
        const el = (
          <circle key={p.label} cx="85" cy="85" r={r} fill="none" stroke={p.color} strokeWidth="22" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} transform="rotate(-90 85 85)">
            <title>{`${p.label}: ${p.value}`}</title>
          </circle>
        );
        offset += len;
        return el;
      })}
      <text x="85" y="82" textAnchor="middle" fontSize="24" fontWeight="800" fill="var(--ink)" fontFamily="var(--font-num)">{total}</text>
      <text x="85" y="102" textAnchor="middle" fontSize="11" fill="var(--ink-faint)">{centerLabel}</text>
    </svg>
  );
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return <div className="legend">{items.map((i) => <span key={i.label}><i style={{ background: i.color }} />{i.label}</span>)}</div>;
}
