import type { ReactNode } from 'react';
import type { AvatarConfig } from '../../../shared/catalog.ts';
import { INK, shade } from '../../lib/color.ts';

/**
 * Modular, layered SVG doll. Every slot renders its own group, painted back-to-front:
 * bag(back) → hair(back) → legs → shoes → bottom → top → arms → head → face → hair(front)
 * → headwear → accessory → bag(front). Local coordinate box: 200 × 420.
 */
export function Avatar({ config, size = 260, idle = false, title }: { config: AvatarConfig; size?: number; idle?: boolean; title?: string }) {
  const c = config;
  const stroke = { stroke: INK, strokeWidth: 2.5, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  const skinShade = shade(c.skin, -0.12);
  return (
    <svg viewBox="0 0 200 420" width={size * (200 / 420)} height={size} role="img" aria-label={title ?? 'Your avatar'}>
      <ellipse cx="100" cy="408" rx="62" ry="9" fill="rgba(57,52,58,0.16)" />
      <g className={idle ? 'avatar-idle' : undefined}>
        {c.bag === 'bag_backpack' && <rect x="50" y="190" width="100" height="92" rx="22" fill="#9FB8D6" {...stroke} />}
        <HairBack style={c.hairStyle} color={c.hairColor} stroke={stroke} />
        {/* legs */}
        <rect x="80" y="286" width="17" height="104" rx="8" fill={c.skin} {...stroke} />
        <rect x="103" y="286" width="17" height="104" rx="8" fill={c.skin} {...stroke} />
        <Shoes kind={c.shoes} color={c.shoesColor} stroke={stroke} />
        <Bottom kind={c.bottom} color={c.bottomColor} stroke={stroke} />
        <Top kind={c.top} color={c.topColor} stroke={stroke} skin={c.skin} />
        {/* neck & head */}
        <rect x="91" y="158" width="18" height="24" rx="6" fill={skinShade} {...stroke} />
        <circle cx="41" cy="114" r="11" fill={c.skin} {...stroke} />
        <circle cx="159" cy="114" r="11" fill={c.skin} {...stroke} />
        <circle cx="100" cy="108" r="60" fill={c.skin} {...stroke} />
        {/* face */}
        <path d="M70 99 Q78 93 86 98" fill="none" stroke={shade(c.hairColor, -0.1)} strokeWidth="3" strokeLinecap="round" />
        <path d="M114 98 Q122 93 130 99" fill="none" stroke={shade(c.hairColor, -0.1)} strokeWidth="3" strokeLinecap="round" />
        <Eye cx={78} cy={118} color={c.eyeColor} />
        <Eye cx={122} cy={118} color={c.eyeColor} />
        {c.blush && (
          <>
            <ellipse cx="66" cy="136" rx="10" ry="6" fill="#F08DA5" opacity="0.45" />
            <ellipse cx="134" cy="136" rx="10" ry="6" fill="#F08DA5" opacity="0.45" />
          </>
        )}
        {c.freckles &&
          [[63, 130], [69, 134], [73, 128], [127, 128], [131, 134], [137, 130]].map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" fill={shade(c.skin, -0.4)} />
          ))}
        <path d="M91 140 Q100 149 109 140" fill="none" stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
        <HairFront style={c.hairStyle} color={c.hairColor} stroke={stroke} />
        <Headwear kind={c.headwear} stroke={stroke} />
        <Accessory kind={c.accessory} stroke={stroke} />
        {c.bag === 'bag_tote' && (
          <g>
            <path d="M130 186 Q150 214 158 250" fill="none" stroke="#C9A88E" strokeWidth="5" strokeLinecap="round" />
            <rect x="140" y="246" width="40" height="46" rx="6" fill="#F4E8D4" {...stroke} />
            <path d="M148 262 h24" stroke="#D99BAD" strokeWidth="3" strokeLinecap="round" />
          </g>
        )}
        {c.bag === 'bag_backpack' && (
          <g>
            <path d="M74 182 L70 262" stroke="#7F9CC0" strokeWidth="7" strokeLinecap="round" />
            <path d="M126 182 L130 262" stroke="#7F9CC0" strokeWidth="7" strokeLinecap="round" />
          </g>
        )}
      </g>
    </svg>
  );
}

type Stroke = { stroke: string; strokeWidth: number; strokeLinejoin: 'round'; strokeLinecap: 'round' };

function Eye({ cx, cy, color }: { cx: number; cy: number; color: string }) {
  return (
    <g>
      <ellipse cx={cx} cy={cy} rx="7.5" ry="9.5" fill={color} />
      <circle cx={cx + 2.4} cy={cy - 3.4} r="2.6" fill="#fff" />
      <circle cx={cx - 2.6} cy={cy + 3} r="1.2" fill="#fff" opacity="0.8" />
    </g>
  );
}

function HairBack({ style, color, stroke }: { style: string; color: string; stroke: Stroke }) {
  switch (style) {
    case 'hair_long':
      return <path d="M36 110 Q34 40 100 38 Q166 40 164 110 L172 236 Q140 256 100 248 Q60 256 28 236 Z" fill={color} {...stroke} />;
    case 'hair_buns':
      return (
        <g>
          <circle cx="50" cy="56" r="27" fill={color} {...stroke} />
          <circle cx="150" cy="56" r="27" fill={color} {...stroke} />
          <rect x="38" y="48" width="124" height="98" rx="50" fill={color} {...stroke} />
        </g>
      );
    case 'hair_ponytail':
      return (
        <g>
          <path d="M148 58 Q196 70 186 140 Q180 190 160 214 Q170 160 150 108 Z" fill={color} {...stroke} />
          <rect x="38" y="46" width="124" height="92" rx="50" fill={color} {...stroke} />
        </g>
      );
    case 'hair_curly':
      return (
        <g fill={color} {...stroke}>
          {[[48, 70], [76, 44], [110, 40], [144, 56], [160, 92], [158, 132], [42, 108], [40, 146], [160, 168], [44, 178]].map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r="26" />
          ))}
        </g>
      );
    case 'hair_short':
      return <rect x="40" y="46" width="120" height="76" rx="46" fill={color} {...stroke} />;
    default: // bob
      return <rect x="34" y="44" width="132" height="122" rx="52" fill={color} {...stroke} />;
  }
}

function HairFront({ style, color, stroke }: { style: string; color: string; stroke: Stroke }) {
  const hi = shade(color, 0.25);
  switch (style) {
    case 'hair_long':
      return (
        <g>
          <path d="M40 112 Q40 46 100 44 Q160 46 160 112 Q146 72 112 68 Q96 98 52 102 Z" fill={color} {...stroke} />
          <path d="M70 62 Q88 54 104 56" stroke={hi} strokeWidth="4" fill="none" strokeLinecap="round" />
        </g>
      );
    case 'hair_short':
      return <path d="M40 110 Q42 46 100 44 Q158 46 160 110 Q150 80 130 74 Q118 86 100 80 Q80 88 62 80 Q48 90 40 110 Z" fill={color} {...stroke} />;
    case 'hair_curly':
      return (
        <g fill={color} {...stroke}>
          <circle cx="66" cy="70" r="18" />
          <circle cx="94" cy="62" r="18" />
          <circle cx="124" cy="66" r="18" />
          <circle cx="146" cy="84" r="15" />
        </g>
      );
    case 'hair_buns':
    case 'hair_ponytail':
      return (
        <g>
          <path d="M42 108 Q44 46 100 46 Q156 46 158 108 Q140 80 118 78 Q100 92 76 84 Q56 88 42 108 Z" fill={color} {...stroke} />
          <path d="M74 60 Q90 52 108 54" stroke={hi} strokeWidth="4" fill="none" strokeLinecap="round" />
        </g>
      );
    default: // bob with blunt bangs
      return (
        <g>
          <path d="M40 112 Q42 46 100 44 Q158 46 160 112 Q156 92 146 86 L54 86 Q44 92 40 112 Z" fill={color} {...stroke} />
          <path d="M72 60 Q90 52 110 54" stroke={hi} strokeWidth="4" fill="none" strokeLinecap="round" />
        </g>
      );
  }
}

function Top({ kind, color, stroke, skin }: { kind: string; color: string; stroke: Stroke; skin: string }) {
  const dark = shade(color, -0.18);
  const longSleeve = kind !== 'top_tee';
  const torso = <path d="M64 196 Q64 178 84 175 L116 175 Q136 178 136 196 L142 290 Q100 300 58 290 Z" fill={color} {...stroke} />;
  const arms = (
    <g>
      <path d="M68 188 Q52 230 50 280" fill="none" stroke={INK} strokeWidth="22" strokeLinecap="round" />
      <path d="M132 188 Q148 230 150 280" fill="none" stroke={INK} strokeWidth="22" strokeLinecap="round" />
      <path d="M68 188 Q52 230 50 280" fill="none" stroke={longSleeve ? color : skin} strokeWidth="17" strokeLinecap="round" />
      <path d="M132 188 Q148 230 150 280" fill="none" stroke={longSleeve ? color : skin} strokeWidth="17" strokeLinecap="round" />
      {!longSleeve && (
        <>
          <path d="M68 188 Q63 202 60 214" fill="none" stroke={color} strokeWidth="19" strokeLinecap="round" />
          <path d="M132 188 Q137 202 140 214" fill="none" stroke={color} strokeWidth="19" strokeLinecap="round" />
        </>
      )}
      <circle cx="50" cy="286" r="9" fill={skin} {...stroke} />
      <circle cx="150" cy="286" r="9" fill={skin} {...stroke} />
    </g>
  );
  let detail: ReactNode = null;
  switch (kind) {
    case 'top_sweater':
      detail = (
        <g stroke={dark} strokeWidth="2.5" strokeLinecap="round">
          {[70, 80, 90, 100, 110, 120, 130].map((x) => <path key={x} d={`M${x} 282 v8`} />)}
          <path d="M86 176 Q100 188 114 176" fill="none" />
        </g>
      );
      break;
    case 'top_hoodie':
      detail = (
        <g>
          <path d="M78 178 Q100 206 122 178" fill={dark} {...stroke} />
          <rect x="78" y="244" width="44" height="26" rx="10" fill={dark} {...stroke} />
          <path d="M94 190 v18 M106 190 v18" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
        </g>
      );
      break;
    case 'top_blouse':
      detail = (
        <g>
          <path d="M84 176 Q88 196 100 186 Q112 196 116 176 Z" fill="#FFF8F0" {...stroke} />
          {[208, 228, 248].map((y) => <circle key={y} cx="100" cy={y} r="2.5" fill={dark} />)}
        </g>
      );
      break;
    case 'top_blazer':
      detail = (
        <g>
          <path d="M100 186 L100 292" stroke={INK} strokeWidth="2" />
          <path d="M84 176 L100 230 L116 176" fill="#FFF8F0" {...stroke} />
          <path d="M84 176 L78 214 L96 222 Z M116 176 L122 214 L104 222 Z" fill={dark} {...stroke} />
          <rect x="112" y="236" width="18" height="4" rx="2" fill="#F5E4A7" />
        </g>
      );
      break;
    case 'top_sporty':
      detail = (
        <g>
          <path d="M100 178 V292" stroke={INK} strokeWidth="2" />
          <path d="M64 236 L136 236" stroke="#FFF8F0" strokeWidth="6" />
          <circle cx="100" cy="188" r="3" fill="#F5E4A7" stroke={INK} strokeWidth="1.5" />
        </g>
      );
      break;
    default:
      detail = <path d="M86 176 Q100 190 114 176" fill="none" stroke={dark} strokeWidth="2.5" />;
  }
  return (
    <g>
      {arms}
      {torso}
      {detail}
    </g>
  );
}

function Bottom({ kind, color, stroke }: { kind: string; color: string; stroke: Stroke }) {
  const dark = shade(color, -0.2);
  switch (kind) {
    case 'bottom_jeans':
      return (
        <g>
          <path d="M62 282 L138 282 L132 390 L104 390 L100 316 L96 390 L68 390 Z" fill={color} {...stroke} />
          <path d="M70 300 Q80 306 88 300 M112 300 Q120 306 130 300" fill="none" stroke={dark} strokeWidth="2" />
        </g>
      );
    case 'bottom_shorts':
      return <path d="M62 282 L138 282 L136 326 L104 326 L100 308 L96 326 L64 326 Z" fill={color} {...stroke} />;
    case 'bottom_overalls':
      return (
        <g>
          <path d="M62 282 L138 282 L132 390 L104 390 L100 316 L96 390 L68 390 Z" fill={color} {...stroke} />
          <rect x="76" y="214" width="48" height="72" rx="8" fill={color} {...stroke} />
          <path d="M80 216 L70 182 M120 216 L130 182" stroke={color} strokeWidth="8" strokeLinecap="round" />
          <circle cx="82" cy="222" r="3" fill="#F5E4A7" stroke={INK} strokeWidth="1.5" />
          <circle cx="118" cy="222" r="3" fill="#F5E4A7" stroke={INK} strokeWidth="1.5" />
          <rect x="88" y="236" width="24" height="16" rx="4" fill={dark} />
          <circle cx="94" cy="350" r="3" fill="#D99BAD" />
          <circle cx="124" cy="362" r="2.5" fill="#CFC7EA" />
        </g>
      );
    default: // skirt
      return (
        <g>
          <path d="M64 280 L136 280 L156 338 Q100 352 44 338 Z" fill={color} {...stroke} />
          <path d="M80 286 L72 340 M100 286 L100 344 M120 286 L128 340" stroke={dark} strokeWidth="2" strokeLinecap="round" />
        </g>
      );
  }
}

function Shoes({ kind, color, stroke }: { kind: string; color: string; stroke: Stroke }) {
  switch (kind) {
    case 'shoes_sneakers':
      return (
        <g>
          {[66, 102].map((x) => (
            <g key={x}>
              <path d={`M${x} 384 h26 q12 0 12 14 h-40 z`} fill={color} {...stroke} />
              <path d={`M${x - 2} 398 h42`} stroke="#fff" strokeWidth="4" strokeLinecap="round" />
            </g>
          ))}
        </g>
      );
    case 'shoes_boots':
      return (
        <g>
          {[76, 101].map((x) => (
            <path key={x} d={`M${x + 2} 350 h20 v36 q12 2 12 12 h-34 z`} fill={color} {...stroke} />
          ))}
        </g>
      );
    default: // flats
      return (
        <g>
          {[78, 104].map((x) => (
            <g key={x}>
              <ellipse cx={x + 9} cy="394" rx="16" ry="7" fill={color} {...stroke} />
              <circle cx={x + 9} cy="389" r="2.5" fill="#F3C8D5" />
            </g>
          ))}
        </g>
      );
  }
}

function Headwear({ kind, stroke }: { kind: string; stroke: Stroke }) {
  switch (kind) {
    case 'head_bow':
      return (
        <g transform="translate(138 52) rotate(18)">
          <path d="M0 0 L-24 -14 L-24 14 Z" fill="#D99BAD" {...stroke} />
          <path d="M0 0 L24 -14 L24 14 Z" fill="#D99BAD" {...stroke} />
          <circle r="6" fill="#F3C8D5" {...stroke} />
        </g>
      );
    case 'head_beret':
      return (
        <g transform="rotate(-10 100 50)">
          <ellipse cx="100" cy="52" rx="62" ry="20" fill="#B4506A" {...stroke} />
          <path d="M100 32 v-10" stroke={INK} strokeWidth="4" strokeLinecap="round" />
        </g>
      );
    case 'head_crown':
      return (
        <g>
          <path d="M44 72 Q100 36 156 72" fill="none" stroke="#86A878" strokeWidth="4" />
          {[[48, 68, '#F3C8D5'], [70, 54, '#F5E4A7'], [100, 47, '#D99BAD'], [130, 54, '#CFC7EA'], [152, 68, '#F3C8D5']].map(([x, y, col], i) => (
            <g key={i}>
              <circle cx={x as number} cy={y as number} r="9" fill={col as string} {...stroke} />
              <circle cx={x as number} cy={y as number} r="3" fill="#F5E4A7" />
            </g>
          ))}
        </g>
      );
    case 'head_cap':
      return (
        <g>
          <path d="M42 80 Q60 20 130 26 Q176 34 190 96 L160 76 Q100 50 42 80 Z" fill="#CFC7EA" {...stroke} />
          <circle cx="190" cy="100" r="10" fill="#FFF8F0" {...stroke} />
          <path d="M42 80 Q100 56 160 76" fill="none" stroke="#FFF8F0" strokeWidth="7" strokeLinecap="round" />
        </g>
      );
    default:
      return null;
  }
}

function Accessory({ kind, stroke }: { kind: string; stroke: Stroke }) {
  switch (kind) {
    case 'acc_glasses':
      return (
        <g fill="rgba(255,255,255,0.25)" stroke={INK} strokeWidth="3">
          <circle cx="78" cy="118" r="15" />
          <circle cx="122" cy="118" r="15" />
          <path d="M93 116 Q100 112 107 116" fill="none" />
        </g>
      );
    case 'acc_star':
      return <path d="M58 64 l5 10 11 2 -8 8 2 11 -10 -5 -10 5 2 -11 -8 -8 11 -2 z" fill="#F5E4A7" {...stroke} />;
    case 'acc_scarf':
      return (
        <g>
          <path d="M78 172 Q100 190 122 172 L124 186 Q100 204 76 186 Z" fill="#E79A7E" {...stroke} />
          <path d="M108 188 L118 236 L104 236 L98 192 Z" fill="#E79A7E" {...stroke} />
          <path d="M106 220 h12 M104 228 h14" stroke="#FFF8F0" strokeWidth="2" />
        </g>
      );
    default:
      return null;
  }
}
