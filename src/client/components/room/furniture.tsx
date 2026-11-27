import type { ReactNode } from 'react';
import { INK, seeded, shade } from '../../lib/color.ts';

/**
 * Original illustrated furniture, drawn in each object's local coordinate box (0..w, 0..h).
 * Every piece shares one style: 2.5px cocoa outline, rounded joins, a soft lit edge and
 * a floor shadow. Visual detail is a pure function of the object's progression level.
 */

const S = { stroke: INK, strokeWidth: 2.5, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
const BOOK_COLORS = ['#D99BAD', '#CFC7EA', '#C6D6BE', '#F5E4A7', '#9FB8D6', '#E79A7E', '#B4506A', '#86A878', '#F3C8D5'];

function FloorShadow({ w, h, inset = 6 }: { w: number; h: number; inset?: number }) {
  return <ellipse cx={w / 2} cy={h - 2} rx={w / 2 - inset} ry="9" fill="rgba(57,52,58,0.14)" />;
}

export function Bookshelf({ w, h, level, color }: { w: number; h: number; level: number; color: string }) {
  const shelves = [64, 128, 192, 256];
  const perShelf = [0, 3, 6, 8, 9][level - 1]!;
  const shelvesUsed = [0, 1, 2, 4, 4][level - 1]!;
  const books: ReactNode[] = [];
  let k = 0;
  for (let s = 0; s < shelvesUsed; s++) {
    let x = 14;
    const base = shelves[s]! - 3;
    const count = level === 3 && s === 1 ? 3 : perShelf;
    for (let b = 0; b < count && x < w - 20; b++, k++) {
      const bw = 9 + Math.round(seeded(k) * 6);
      const bh = 34 + Math.round(seeded(k + 50) * 18);
      const lean = level >= 2 && b === count - 1 && s % 2 === 0;
      books.push(
        <g key={k} transform={lean ? `rotate(14 ${x} ${base})` : undefined}>
          <rect x={x} y={base - bh} width={bw} height={bh} rx="2" fill={BOOK_COLORS[k % BOOK_COLORS.length]} {...S} strokeWidth={2} />
          <path d={`M${x + 2} ${base - bh + 8} h${bw - 4}`} stroke="rgba(255,255,255,0.7)" strokeWidth="2" />
        </g>,
      );
      x += bw + 2;
    }
  }
  return (
    <g>
      <FloorShadow w={w} h={h} />
      {level >= 5 && (
        <g>
          <circle cx={w - 34} cy={-16} r="16" fill="#9FB8D6" {...S} />
          <path d={`M${w - 50} -16 h32 M${w - 34} -32 q10 16 0 32`} stroke={INK} strokeWidth="2" fill="none" />
          <path d={`M${w - 34} 0 v6 M${w - 46} 8 h24`} {...S} />
          <path d={`M22 0 q6 -24 18 -30 q-2 14 -6 30`} fill="#86A878" {...S} />
        </g>
      )}
      <rect x="2" y="2" width={w - 4} height={h - 10} rx="10" fill={color} {...S} />
      <rect x="10" y="10" width={w - 20} height={h - 26} rx="5" fill={shade(color, -0.28)} />
      {shelves.map((y) => (
        <rect key={y} x="8" y={y} width={w - 16} height="9" rx="3" fill={shade(color, 0.12)} {...S} strokeWidth={2} />
      ))}
      {books}
      {level === 1 && <text x={w / 2} y={100} textAnchor="middle" fontSize="12" fill={shade(color, 0.5)} fontWeight="700">empty</text>}
      {level >= 4 && <rect x={w - 46} y={shelves[3]! - 26} width="30" height="22" rx="4" fill="#FFF8F0" {...S} strokeWidth={2} />}
      <path d={`M8 6 h${w - 16}`} stroke={shade(color, 0.35)} strokeWidth="3" strokeLinecap="round" />
    </g>
  );
}

export function Desk({ w, h, level, color }: { w: number; h: number; level: number; color: string }) {
  const top = 86;
  return (
    <g>
      <FloorShadow w={w} h={h} />
      {/* chair */}
      <g transform={`translate(${w / 2 - 34} ${top - 6})`}>
        <rect x="6" y="0" width="56" height="58" rx="18" fill="#CFC7EA" {...S} />
        <rect x="2" y="60" width="64" height="14" rx="7" fill={shade('#CFC7EA', -0.1)} {...S} />
        <path d="M14 74 L10 104 M54 74 L58 104" {...S} strokeWidth={4} />
      </g>
      <rect x="4" y={top} width={w - 8} height="16" rx="6" fill={color} {...S} />
      <path d={`M10 ${top + 3} h${w - 20}`} stroke={shade(color, 0.3)} strokeWidth="3" strokeLinecap="round" />
      <rect x="14" y={top + 16} width="12" height={h - top - 24} rx="4" fill={shade(color, -0.12)} {...S} />
      <rect x={w - 70} y={top + 16} width="58" height="46" rx="6" fill={shade(color, -0.06)} {...S} />
      <circle cx={w - 41} cy={top + 39} r="3.5" fill="#F5E4A7" stroke={INK} strokeWidth="1.5" />
      <rect x={w - 26} y={top + 62} width="12" height={h - top - 70} rx="4" fill={shade(color, -0.12)} {...S} />
      {level >= 2 && (
        <g>
          {/* lamp */}
          <path d={`M24 ${top} h26`} {...S} strokeWidth={4} />
          <path d={`M37 ${top} V${top - 40} L54 ${top - 56}`} fill="none" {...S} strokeWidth={4} />
          <path d={`M44 ${top - 70} L72 ${top - 52} L58 ${top - 40} Z`} fill="#F5E4A7" {...S} />
          {/* notebook */}
          <rect x={w / 2 - 22} y={top - 6} width="44" height="7" rx="2" fill="#F3C8D5" {...S} strokeWidth={2} />
        </g>
      )}
      {level >= 3 && (
        <g>
          <rect x={w - 64} y={top - 28} width="20" height="28" rx="4" fill="#C6D6BE" {...S} />
          <path d={`M${w - 60} ${top - 28} l-4 -16 M${w - 54} ${top - 28} l2 -18 M${w - 48} ${top - 28} l6 -14`} stroke={INK} strokeWidth="3" strokeLinecap="round" />
          <rect x={w - 40} y={top - 10} width="32" height="9" rx="2" fill="#9FB8D6" {...S} strokeWidth={2} />
          <rect x={w - 38} y={top - 19} width="28" height="9" rx="2" fill="#E79A7E" {...S} strokeWidth={2} />
        </g>
      )}
      {level >= 4 && (
        <g>
          {/* laptop */}
          <rect x={w / 2 - 34} y={top - 50} width="68" height="42" rx="5" fill="#39343A" {...S} />
          <rect x={w / 2 - 28} y={top - 45} width="56" height="31" rx="3" fill="#CFC7EA" />
          <path d={`M${w / 2 - 20} ${top - 36} h26 M${w / 2 - 20} ${top - 28} h36 M${w / 2 - 20} ${top - 20} h18`} stroke="#fff" strokeWidth="3" strokeLinecap="round" />
          <path d={`M${w / 2 - 42} ${top - 6} h84`} {...S} strokeWidth={5} />
        </g>
      )}
      {level >= 5 && (
        <g>
          <path d={`M${w - 100} ${top} q-4 -18 4 -30 q10 12 6 30`} fill="#86A878" {...S} />
          <rect x={w - 104} y={top - 8} width="16" height="8" rx="2" fill="#E7B9A0" {...S} strokeWidth={2} />
          <path d={`M${w - 140} ${top - 4} l6 -18 l6 18 z`} fill="#F5E4A7" {...S} />
        </g>
      )}
    </g>
  );
}

export function Bed({ w, h, level, color }: { w: number; h: number; level: number; color: string }) {
  const frame = '#A07B6C';
  const mattressY = 74;
  return (
    <g>
      <FloorShadow w={w} h={h} />
      {level >= 4 && (
        <g>
          <path d={`M10 ${mattressY} V-40 M${w - 10} ${mattressY + 20} V-40`} {...S} strokeWidth={6} stroke={frame} />
          <path d={`M4 -44 H${w - 4}`} {...S} strokeWidth={8} stroke={frame} />
          <path d={`M14 -40 Q40 20 22 ${mattressY - 10} M${w - 14} -40 Q${w - 40} 20 ${w - 22} ${mattressY}`} fill="none" stroke="#FFF8F0" strokeWidth="10" strokeLinecap="round" opacity="0.9" />
          {level >= 5 &&
            Array.from({ length: 9 }, (_, i) => (
              <circle key={i} className="twinkle" style={{ animationDelay: `${i * 0.25}s` }} cx={20 + i * ((w - 40) / 8)} cy={-36 + Math.sin(i) * 4} r="4" fill="#F5E4A7" />
            ))}
        </g>
      )}
      {/* headboard */}
      <rect x="4" y="10" width="62" height={h - 24} rx="22" fill={frame} {...S} />
      <rect x="14" y="22" width="42" height={h - 60} rx="16" fill={shade(frame, 0.2)} />
      {/* base */}
      <rect x="30" y={mattressY + 40} width={w - 34} height="40" rx="10" fill={frame} {...S} />
      <path d={`M40 ${h - 12} v10 M${w - 16} ${h - 12} v10`} {...S} strokeWidth={6} stroke={frame} />
      {/* mattress & blanket */}
      <rect x="40" y={mattressY} width={w - 46} height="44" rx="14" fill="#FFF8F0" {...S} />
      <path d={`M100 ${mattressY - 6} Q${w - 40} ${mattressY - 14} ${w - 6} ${mattressY + 10} L${w - 6} ${mattressY + 52} Q${w / 2} ${mattressY + 62} 96 ${mattressY + 52} Z`} fill={color} {...S} />
      {level >= 3 &&
        [0, 1, 2, 3].map((i) => (
          <g key={i} opacity="0.6">
            <rect x={116 + i * 42} y={mattressY + 6} width="22" height="22" rx="4" fill={i % 2 ? '#FFF8F0' : shade(color, -0.15)} />
          </g>
        ))}
      <path d={`M100 ${mattressY + 4} Q${w / 2 + 30} ${mattressY - 4} ${w - 10} ${mattressY + 16}`} stroke={shade(color, 0.35)} strokeWidth="4" fill="none" strokeLinecap="round" />
      {/* pillows */}
      <rect x="46" y={mattressY - 18} width="58" height="30" rx="14" fill="#FFF8F0" {...S} />
      {level >= 2 && <rect x="58" y={mattressY - 30} width="54" height="28" rx="13" fill="#CFC7EA" {...S} />}
      {level >= 5 && (
        <g transform={`translate(${w - 70} ${mattressY - 30})`}>
          <circle cx="14" cy="16" r="14" fill="#F5E4A7" {...S} />
          <circle cx="4" cy="4" r="6" fill="#F5E4A7" {...S} />
          <circle cx="24" cy="4" r="6" fill="#F5E4A7" {...S} />
          <circle cx="10" cy="14" r="1.8" fill={INK} />
          <circle cx="18" cy="14" r="1.8" fill={INK} />
        </g>
      )}
    </g>
  );
}

export function Wardrobe({ w, h, color }: { w: number; h: number; color: string }) {
  return (
    <g>
      <FloorShadow w={w} h={h} />
      <path d={`M10 14 Q${w / 2} -10 ${w - 10} 14 Z`} fill={shade(color, -0.1)} {...S} />
      <rect x="4" y="12" width={w - 8} height={h - 26} rx="12" fill={color} {...S} />
      <path d={`M${w / 2} 20 V${h - 22}`} stroke={INK} strokeWidth="2.5" />
      {[[12, w / 2 - 6], [w / 2 + 6, w - 12]].map(([x1, x2], i) => (
        <rect key={i} x={x1} y="26" width={(x2 as number) - (x1 as number)} height={h - 110} rx="8" fill={shade(color, 0.15)} stroke={shade(color, -0.2)} strokeWidth="2" />
      ))}
      <circle cx={w / 2 - 12} cy={h / 2 - 10} r="4.5" fill="#F5E4A7" stroke={INK} strokeWidth="1.5" />
      <circle cx={w / 2 + 12} cy={h / 2 - 10} r="4.5" fill="#F5E4A7" stroke={INK} strokeWidth="1.5" />
      <rect x="12" y={h - 74} width={w - 24} height="40" rx="8" fill={shade(color, -0.06)} {...S} strokeWidth={2} />
      <circle cx={w / 2} cy={h - 54} r="4" fill="#F5E4A7" stroke={INK} strokeWidth="1.5" />
      <path d={`M18 ${h - 14} v12 M${w - 18} ${h - 14} v12`} {...S} strokeWidth={5} />
      <path d={`M14 20 h${w - 28}`} stroke={shade(color, 0.4)} strokeWidth="3" strokeLinecap="round" />
    </g>
  );
}

export function Plant({ w, h, level, color }: { w: number; h: number; level: number; color: string }) {
  const potTop = h - 52;
  const leaf = (x: number, y: number, rot: number, size: number, key: number, fill = '#86A878') => (
    <path key={key} transform={`translate(${x} ${y}) rotate(${rot})`} d={`M0 0 Q${size * 0.55} ${-size * 0.45} ${size} 0 Q${size * 0.55} ${size * 0.45} 0 0 Z`} fill={fill} {...S} strokeWidth={2} />
  );
  const stemTop = [potTop - 10, potTop - 22, potTop - 48, potTop - 74, potTop - 86][level - 1]!;
  const leaves: ReactNode[] = [];
  const pairs = [1, 2, 3, 5, 6][level - 1]!;
  for (let i = 0; i < pairs; i++) {
    const y = potTop - 6 - ((potTop - stemTop) * (i + 1)) / (pairs + 0.6);
    const size = 14 + level * 3 + (i % 2) * 3;
    leaves.push(leaf(w / 2, y, -30 - i * 4, size, i * 2, i % 2 ? '#9CBF8E' : '#86A878'));
    leaves.push(leaf(w / 2, y + 6, 210 + i * 4, size, i * 2 + 1, i % 2 ? '#86A878' : '#9CBF8E'));
  }
  return (
    <g>
      <FloorShadow w={w} h={h} inset={14} />
      <path d={`M${w / 2} ${potTop} V${stemTop}`} stroke="#6E8F61" strokeWidth="4" strokeLinecap="round" />
      {leaves}
      {level >= 5 &&
        [[-14, 6], [12, -8], [0, -22]].map(([dx, dy], i) => (
          <g key={i} transform={`translate(${w / 2 + dx!} ${stemTop + dy!})`}>
            {[0, 72, 144, 216, 288].map((r) => (
              <ellipse key={r} rx="5" ry="8" transform={`rotate(${r}) translate(0 -7)`} fill="#F3C8D5" stroke={INK} strokeWidth="1.5" />
            ))}
            <circle r="4" fill="#F5E4A7" stroke={INK} strokeWidth="1.5" />
          </g>
        ))}
      <path d={`M10 ${potTop} H${w - 10} L${w - 18} ${h - 8} H18 Z`} fill={color} {...S} />
      <rect x="6" y={potTop - 6} width={w - 12} height="12" rx="5" fill={shade(color, -0.1)} {...S} />
      <path d={`M24 ${potTop + 18} h${w - 48}`} stroke={shade(color, 0.3)} strokeWidth="3" strokeLinecap="round" />
    </g>
  );
}

export function FitnessCorner({ w, h, level, color }: { w: number; h: number; level: number; color: string }) {
  return (
    <g>
      {level === 1 && (
        <g>
          <rect x="6" y="20" width={w - 12} height={h - 30} rx="14" fill="none" stroke={shade(color, -0.3)} strokeWidth="2.5" strokeDasharray="8 7" />
          <text x={w / 2} y={h / 2 + 8} textAnchor="middle" fontSize="12" fontWeight="700" fill={shade(color, -0.45)}>space to move</text>
        </g>
      )}
      {level >= 2 && (
        <g>
          <path d={`M10 ${h - 20} L30 ${h - 46} H${w - 10} L${w - 26} ${h - 20} Z`} fill={color} {...S} />
          <path d={`M30 ${h - 34} H${w - 18}`} stroke={shade(color, 0.35)} strokeWidth="3" strokeLinecap="round" />
          <ellipse cx="22" cy={h - 22} rx="10" ry="14" fill={shade(color, -0.12)} {...S} />
        </g>
      )}
      {level >= 3 && (
        <g transform={`translate(${w - 66} ${h - 26})`}>
          {[0, 30].map((x) => (
            <g key={x} transform={`translate(${x} 0)`}>
              <rect x="0" y="-6" width="6" height="18" rx="2" fill="#39343A" {...S} strokeWidth={1.5} />
              <rect x="16" y="-6" width="6" height="18" rx="2" fill="#39343A" {...S} strokeWidth={1.5} />
              <path d="M6 3 H16" stroke={INK} strokeWidth="4" />
            </g>
          ))}
        </g>
      )}
      {level >= 4 && (
        <g>
          <path d={`M44 ${h - 54} q0 -14 12 -14 q12 0 12 14`} fill="none" {...S} strokeWidth={4} />
          <circle cx="56" cy={h - 40} r="14" fill="#9FB8D6" {...S} />
          <rect x={w - 30} y={h - 76} width="14" height="30" rx="5" fill="#BFDCD6" {...S} />
          <rect x={w - 28} y={h - 82} width="10" height="7" rx="2" fill="#39343A" />
        </g>
      )}
      {level >= 5 && (
        <g>
          <path d={`M84 ${h - 52} q20 -30 40 0`} fill="none" stroke="#E79A7E" strokeWidth="4" strokeLinecap="round" />
          <circle cx="104" cy={h - 88} r="11" fill="#F5E4A7" {...S} />
          <path d="M98 -2 l6 10 6 -10" fill="none" stroke="#D99BAD" strokeWidth="5" transform={`translate(0 ${h - 110})`} />
        </g>
      )}
    </g>
  );
}

export function PetCorner({ w, h, level, color }: { w: number; h: number; level: number; color: string }) {
  const awake = level >= 2;
  return (
    <g>
      <FloorShadow w={w} h={h} inset={10} />
      <ellipse cx={w / 2} cy={h - 22} rx={w / 2 - 6} ry="20" fill={color} {...S} />
      <ellipse cx={w / 2} cy={h - 26} rx={w / 2 - 22} ry="11" fill={shade(color, 0.3)} />
      {/* cat */}
      <g transform={`translate(${w / 2 - 30} ${awake ? h - 86 : h - 60})`}>
        {awake ? (
          <g>
            <path className="tail-wag" d="M50 52 q22 -2 18 -26" fill="none" stroke={INK} strokeWidth="9" strokeLinecap="round" />
            <path className="tail-wag" d="M50 52 q22 -2 18 -26" fill="none" stroke="#E8D6B5" strokeWidth="5" strokeLinecap="round" />
            <ellipse cx="30" cy="48" rx="24" ry="18" fill="#E8D6B5" {...S} />
            <circle cx="30" cy="20" r="17" fill="#E8D6B5" {...S} />
            <path d="M16 10 l-2 -14 12 8 M44 10 l2 -14 -12 8" fill="#E8D6B5" {...S} />
            <circle cx="24" cy="20" r="2.4" fill={INK} />
            <circle cx="36" cy="20" r="2.4" fill={INK} />
            <path d="M27 27 q3 3 6 0" fill="none" stroke={INK} strokeWidth="2" />
            <ellipse cx="18" cy="26" rx="4" ry="2.5" fill="#F08DA5" opacity="0.5" />
            <ellipse cx="42" cy="26" rx="4" ry="2.5" fill="#F08DA5" opacity="0.5" />
          </g>
        ) : (
          <g>
            <ellipse cx="30" cy="24" rx="30" ry="16" fill="#E8D6B5" {...S} />
            <circle cx="12" cy="18" r="13" fill="#E8D6B5" {...S} />
            <path d="M4 8 l-2 -10 9 6 M18 6 l4 -10 3 10" fill="#E8D6B5" {...S} />
            <path d="M6 18 q3 2 6 0 M14 18 q3 2 6 0" fill="none" stroke={INK} strokeWidth="1.8" />
            <text x="40" y="0" fontSize="13" fontWeight="800" fill={shade(color, -0.5)}>z z</text>
          </g>
        )}
      </g>
      {level >= 3 && <circle cx={w - 16} cy={h - 18} r="8" fill="#D99BAD" {...S} strokeWidth={2} />}
      {level >= 4 && <path d="M0 0 c-6 -8 -16 0 0 10 c16 -10 6 -18 0 -10 z" transform={`translate(${w / 2 + 26} ${h - 92})`} fill="#E79A7E" {...S} strokeWidth={1.5} />}
      {level >= 5 && (
        <g>
          <path d="M0 0 c-5 -7 -13 0 0 8 c13 -8 5 -15 0 -8 z" transform={`translate(${w / 2 - 30} ${h - 100})`} fill="#F3C8D5" {...S} strokeWidth={1.5} />
          <ellipse cx="14" cy={h - 14} rx="12" ry="6" fill="#CFC7EA" {...S} strokeWidth={2} />
        </g>
      )}
    </g>
  );
}

export function WallArt({ w, h, level, color }: { w: number; h: number; level: number; color: string }) {
  const frame = (x: number, y: number, fw: number, fh: number, key: number, inner: ReactNode, gold = false) => (
    <g key={key} transform={`translate(${x} ${y})`}>
      <rect width={fw} height={fh} rx="5" fill={gold ? '#E1BC5A' : color} {...S} />
      <rect x="6" y="6" width={fw - 12} height={fh - 12} rx="3" fill="#FFF8F0" />
      {inner}
    </g>
  );
  const sketch = <path d="M14 46 q10 -22 22 -6 t22 -10" fill="none" stroke="#D99BAD" strokeWidth="3" strokeLinecap="round" />;
  const sun = (
    <g>
      <circle cx="24" cy="22" r="8" fill="#F5E4A7" stroke={INK} strokeWidth="1.5" />
      <path d="M8 44 l14 -14 10 10 8 -6 10 10z" fill="#C6D6BE" stroke={INK} strokeWidth="1.5" />
    </g>
  );
  const portrait = (
    <g>
      <circle cx="20" cy="22" r="8" fill="#F2CDB0" stroke={INK} strokeWidth="1.5" />
      <path d="M8 44 q12 -16 24 0z" fill="#CFC7EA" stroke={INK} strokeWidth="1.5" />
    </g>
  );
  switch (level) {
    case 1:
      return frame(10, 10, w - 20, h - 20, 0, <text x={(w - 20) / 2} y={(h - 20) / 2 + 4} textAnchor="middle" fontSize="11" fill="#C9B7AA" fontWeight="700">blank canvas</text>);
    case 2:
      return frame(10, 10, w - 20, h - 20, 0, sketch);
    case 3:
      return <g>{frame(0, 6, 76, 64, 0, sun)}{frame(84, 20, 46, 60, 1, portrait)}</g>;
    case 4:
      return <g>{frame(0, 0, 70, 56, 0, sun)}{frame(78, 8, 52, 64, 1, portrait)}{frame(18, 62, 52, 38, 2, sketch)}</g>;
    default:
      return (
        <g>
          {frame(-6, -10, 86, 70, 0, sun, true)}
          {frame(86, 0, 52, 66, 1, portrait)}
          {frame(14, 66, 56, 40, 2, sketch)}
          {frame(78, 72, 44, 34, 3, <circle cx="22" cy="17" r="8" fill="#D99BAD" />)}
        </g>
      );
  }
}

export function TrophyShelf({ w, h, level, color }: { w: number; h: number; level: number; color: string }) {
  const n = [0, 1, 3, 5, 7][level - 1]!;
  const trophies = Array.from({ length: n }, (_, i) => {
    const x = 14 + i * ((w - 28) / Math.max(1, 7));
    const tall = i % 3 === 0;
    const fill = i % 3 === 1 ? '#CFD6DE' : i % 3 === 2 ? '#E7B9A0' : '#E1BC5A';
    return (
      <g key={i} transform={`translate(${x} ${h - 26})`}>
        <path d={`M2 ${tall ? -34 : -26} h16 q0 16 -8 18 q-8 -2 -8 -18z`} fill={fill} {...S} strokeWidth={2} />
        <rect x="6" y="-8" width="8" height="8" fill={fill} stroke={INK} strokeWidth="1.5" />
      </g>
    );
  });
  return (
    <g>
      {trophies}
      {level === 1 && <text x={w / 2} y={h - 36} textAnchor="middle" fontSize="11" fontWeight="700" fill={shade(color, 0.3)}>your trophies go here</text>}
      <rect x="0" y={h - 26} width={w} height="12" rx="4" fill={color} {...S} />
      <path d={`M20 ${h - 14} l10 12 M${w - 20} ${h - 14} l-10 12`} {...S} strokeWidth={4} />
    </g>
  );
}

export function CalendarObj({ w, h, color, today, upcoming }: { w: number; h: number; color: string; today: Date; upcoming: number }) {
  const month = today.toLocaleString('en', { month: 'short' }).toUpperCase();
  return (
    <g>
      <rect x="2" y="10" width={w - 4} height={h - 12} rx="8" fill="#FFF8F0" {...S} />
      <path d={`M2 18 q0 -8 8 -8 h${w - 20} q8 0 8 8 v18 h-${w - 4} z`} fill={color} {...S} />
      <text x={w / 2} y="31" textAnchor="middle" fontSize="12" fontWeight="800" fill={INK}>{month}</text>
      <text x={w / 2} y={h - 30} textAnchor="middle" fontSize="34" fontWeight="800" fill={INK} fontFamily="var(--font-display)">{today.getDate()}</text>
      {Array.from({ length: Math.min(upcoming, 5) }, (_, i) => (
        <circle key={i} cx={w / 2 - 16 + i * 8} cy={h - 14} r="3" fill="#D99BAD" />
      ))}
      <path d={`M${w / 2 - 18} 4 v12 M${w / 2 + 18} 4 v12`} {...S} strokeWidth={4} />
    </g>
  );
}

export type Sky = 'dawn' | 'day' | 'dusk' | 'night';
export function skyFor(hour: number): Sky {
  if (hour >= 5 && hour < 8) return 'dawn';
  if (hour >= 8 && hour < 17) return 'day';
  if (hour >= 17 && hour < 20) return 'dusk';
  return 'night';
}
const SKY: Record<Sky, [string, string]> = {
  dawn: ['#F7C9B8', '#FBE7C8'],
  day: ['#A9D2EE', '#DDF0FA'],
  dusk: ['#B9A3D8', '#F3B7B8'],
  night: ['#263055', '#46507A'],
};

export function WindowObj({ w, h, color, sky }: { w: number; h: number; color: string; sky: Sky }) {
  const [a, b] = SKY[sky];
  const id = `sky-${sky}`;
  return (
    <g>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={a} />
          <stop offset="1" stopColor={b} />
        </linearGradient>
        <clipPath id="win-clip">
          <rect x="14" y="14" width={w - 28} height={h - 40} rx="60" />
        </clipPath>
      </defs>
      <rect x="4" y="4" width={w - 8} height={h - 20} rx="70" fill={color} {...S} />
      <g clipPath="url(#win-clip)">
        <rect x="0" y="0" width={w} height={h} fill={`url(#${id})`} />
        {sky === 'night' ? (
          <g>
            <circle cx={w - 50} cy="54" r="16" fill="#FFF4C8" />
            <circle cx={w - 43} cy="48" r="14" fill="#263055" />
            {[[40, 40], [70, 80], [110, 120], [50, 130], [100, 46]].map(([x, y], i) => (
              <circle key={i} className="twinkle" style={{ animationDelay: `${i * 0.5}s` }} cx={x} cy={y} r="2.2" fill="#FFF8F0" />
            ))}
          </g>
        ) : (
          <g>
            <circle cx={sky === 'day' ? w - 52 : 50} cy={sky === 'day' ? 50 : 116} r="18" fill={sky === 'day' ? '#FFE9A0' : '#FFD2A6'} />
            <g className="cloud-drift" fill="#fff" opacity="0.9">
              <ellipse cx="54" cy="70" rx="22" ry="10" />
              <ellipse cx="70" cy="64" rx="14" ry="10" />
              <ellipse cx="112" cy="104" rx="18" ry="8" />
            </g>
          </g>
        )}
        <path d={`M0 ${h - 50} q40 -24 80 -6 t90 -6 v60 h-170 z`} fill={sky === 'night' ? '#2F3B5E' : '#B7CDA8'} />
      </g>
      <path d={`M${w / 2} 14 V${h - 26} M14 ${h / 2 - 4} H${w - 14}`} stroke={color} strokeWidth="7" />
      <path d={`M${w / 2} 14 V${h - 26} M14 ${h / 2 - 4} H${w - 14}`} stroke={INK} strokeWidth="1.5" opacity="0.4" />
      <rect x="-6" y={h - 24} width={w + 12} height="14" rx="6" fill={shade(color, -0.08)} {...S} />
      {/* curtains */}
      <path d={`M-14 0 Q6 ${h / 2} -10 ${h - 20} L-26 ${h - 20} L-26 0 Z`} fill="#F3C8D5" {...S} />
      <path d={`M${w + 14} 0 Q${w - 6} ${h / 2} ${w + 10} ${h - 20} L${w + 26} ${h - 20} L${w + 26} 0 Z`} fill="#F3C8D5" {...S} />
      <path d={`M-30 -4 H${w + 30}`} {...S} strokeWidth={5} />
    </g>
  );
}

export function Decor({ id, w, h }: { id: string; w: number; h: number }) {
  switch (id) {
    case 'decor_poster':
      return (
        <g>
          <rect x="2" y="2" width={w - 4} height={h - 4} rx="4" fill="#FBE7C8" {...S} />
          <circle cx={w / 2} cy={h / 2 + 8} r="18" fill="#F7B48E" />
          <path d={`M8 ${h / 2 + 14} H${w - 8}`} stroke="#E79A7E" strokeWidth="4" />
          {[0, 1, 2].map((i) => <path key={i} d={`M${12 + i * 4} ${h / 2 + 24 + i * 7} H${w - 12 - i * 4}`} stroke="#F3C8D5" strokeWidth="3" strokeLinecap="round" />)}
          <circle cx={w / 2} cy="8" r="3" fill="#D99BAD" stroke={INK} strokeWidth="1.5" />
        </g>
      );
    case 'decor_globe':
      return (
        <g>
          <FloorShadow w={w} h={h} inset={10} />
          <circle cx={w / 2} cy={h / 2 - 6} r={w / 2 - 8} fill="#9FB8D6" {...S} />
          <path d={`M${w / 2 - 10} ${h / 2 - 20} q12 4 6 14 q-10 4 -2 12`} fill="#C6D6BE" stroke={INK} strokeWidth="1.5" />
          <path d={`M${w / 2} ${h / 2 + 18} v10 M${w / 2 - 14} ${h - 6} h28`} {...S} strokeWidth={4} />
        </g>
      );
    case 'decor_moonlamp':
      return (
        <g>
          <FloorShadow w={w} h={h} inset={8} />
          <circle cx={w / 2} cy={w / 2} r={w / 2 + 10} fill="#FFF4C8" opacity="0.25" />
          <circle cx={w / 2} cy={w / 2} r={w / 2 - 4} fill="#FFF4C8" {...S} />
          <circle cx={w / 2 - 6} cy={w / 2 - 4} r="4" fill="#F0E2A8" />
          <circle cx={w / 2 + 7} cy={w / 2 + 6} r="3" fill="#F0E2A8" />
          <path d={`M${w / 2} ${w - 4} V${h - 8} M${w / 2 - 14} ${h - 6} h28`} {...S} strokeWidth={4} />
        </g>
      );
    case 'decor_easel':
      return (
        <g>
          <FloorShadow w={w} h={h} inset={8} />
          <path d={`M${w / 2} 8 L10 ${h - 4} M${w / 2} 8 L${w - 10} ${h - 4} M${w / 2} 30 V${h - 10}`} {...S} strokeWidth={5} stroke="#A07B6C" />
          <rect x="6" y="24" width={w - 12} height="62" rx="4" fill="#FFF8F0" {...S} />
          <circle cx="28" cy="48" r="10" fill="#F3C8D5" />
          <path d="M16 74 q16 -20 30 -6 t22 -8" fill="none" stroke="#86A878" strokeWidth="4" strokeLinecap="round" />
          <rect x="2" y="86" width={w - 4} height="7" rx="3" fill="#A07B6C" {...S} strokeWidth={2} />
        </g>
      );
    case 'decor_cactus':
      return (
        <g>
          <FloorShadow w={w} h={h} inset={8} />
          <rect x={w / 2 - 9} y="6" width="18" height="36" rx="9" fill="#86A878" {...S} />
          <path d={`M${w / 2 - 9} 26 q-10 0 -10 -10`} fill="none" stroke="#86A878" strokeWidth="7" strokeLinecap="round" />
          <circle cx={w / 2} cy="6" r="4" fill="#F3C8D5" stroke={INK} strokeWidth="1.5" />
          <path d={`M6 40 H${w - 6} L${w - 10} ${h - 4} H10 Z`} fill="#E7B9A0" {...S} />
        </g>
      );
    case 'decor_garland':
      return (
        <g>
          <path d={`M0 6 Q${w / 2} 44 ${w} 6`} fill="none" stroke={INK} strokeWidth="2" />
          {Array.from({ length: 11 }, (_, i) => {
            const t = i / 10;
            const x = t * w;
            const y = 6 + 4 * 38 * t * (1 - t);
            return <circle key={i} className="twinkle" style={{ animationDelay: `${i * 0.2}s` }} cx={x} cy={y + 4} r="5" fill={['#F5E4A7', '#F3C8D5', '#CFC7EA'][i % 3]} stroke={INK} strokeWidth="1.2" />;
          })}
        </g>
      );
    case 'decor_dumbbells':
      return (
        <g>
          <FloorShadow w={w} h={h} inset={6} />
          <rect x="4" y={h - 22} width={w - 8} height="12" rx="4" fill="#A07B6C" {...S} />
          {[0, 1].map((i) => (
            <g key={i} transform={`translate(10 ${h - 40 - i * 18})`}>
              <rect x="0" y="-6" width="10" height="16" rx="3" fill={i ? '#D99BAD' : '#9FB8D6'} {...S} strokeWidth={2} />
              <rect x={w - 30} y="-6" width="10" height="16" rx="3" fill={i ? '#D99BAD' : '#9FB8D6'} {...S} strokeWidth={2} />
              <path d={`M10 2 H${w - 30}`} stroke={INK} strokeWidth="4" />
            </g>
          ))}
        </g>
      );
    default:
      return <rect width={w} height={h} rx="8" fill="#F3C8D5" {...S} />;
  }
}
