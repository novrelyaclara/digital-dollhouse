import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ROOM_HEIGHT, ROOM_WIDTH, WALL_BOTTOM, validatePlacement, type AvatarConfig } from '../../../shared/catalog.ts';
import { INK, shade } from '../../lib/color.ts';
import type { RoomObjectState, RoomState } from '../../lib/types.ts';
import { Avatar } from '../avatar/Avatar.tsx';
import { Bed, Bookshelf, CalendarObj, Decor, Desk, FitnessCorner, PetCorner, Plant, TrophyShelf, WallArt, WindowObj, Wardrobe, skyFor } from './furniture.tsx';

interface Props {
  room: RoomState;
  avatar: AvatarConfig;
  selected: string | null;
  onSelect: (key: string | null) => void;
  editing: boolean;
  onMove: (key: string, x: number, y: number) => Promise<boolean>;
  upcoming: number;
  recentUpgrades: string[];
  now?: Date;
}

const AVATAR_POS = { x: 445, y: 372, scale: 0.55 };

/**
 * The interactive dollhouse. Each object is its own focusable SVG group with a stable
 * id, so it can be selected, dragged (in edit mode, with live collision feedback),
 * or moved with the keyboard.
 */
export function Room({ room, avatar, selected, onSelect, editing, onMove, upcoming, recentUpgrades, now = new Date() }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ key: string; dx: number; dy: number; x: number; y: number; moved: boolean } | null>(null);
  const sky = skyFor(now.getHours());
  const { appearance: ap } = room;

  const objects = useMemo(() => {
    const list = room.objects.filter((o) => o.key !== 'rug');
    // Painter's order: wall items first, then floor items from back (higher base) to front.
    return [...list].sort((a, b) => (a.zone === b.zone ? a.y + a.h - (b.y + b.h) : a.zone === 'wall' ? -1 : 1));
  }, [room.objects]);
  const rug = room.objects.find((o) => o.key === 'rug');
  const rects = room.objects.map((o) => ({ key: o.key, zone: o.zone, x: o.x, y: o.y, w: o.w, h: o.h }));

  function toSvg(e: { clientX: number; clientY: number }) {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    return pt.matrixTransform(svg.getScreenCTM()!.inverse());
  }

  function down(e: PointerEvent, o: RoomObjectState) {
    if (!editing || !o.movable) return;
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const p = toSvg(e);
    setDrag({ key: o.key, dx: p.x - o.x, dy: p.y - o.y, x: o.x, y: o.y, moved: false });
    onSelect(o.key);
  }
  function move(e: PointerEvent) {
    if (!drag) return;
    const p = toSvg(e);
    const x = Math.round((p.x - drag.dx) / 5) * 5;
    const y = Math.round((p.y - drag.dy) / 5) * 5;
    if (x !== drag.x || y !== drag.y) setDrag({ ...drag, x, y, moved: true });
  }
  async function up() {
    if (!drag) return;
    const d = drag;
    const o = room.objects.find((r) => r.key === d.key)!;
    const invalid = validatePlacement({ key: o.key, zone: o.zone, x: d.x, y: d.y, w: o.w, h: o.h }, rects);
    if (d.moved && !invalid) await onMove(o.key, d.x, d.y);
    setDrag(null);
  }

  function keyDown(e: KeyboardEvent, o: RoomObjectState) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect(o.key);
      return;
    }
    if (!editing || !o.movable) return;
    const step = e.shiftKey ? 40 : 10;
    const delta: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const dlt = delta[e.key];
    if (!dlt) return;
    e.preventDefault();
    const x = o.x + dlt[0];
    const y = o.y + dlt[1];
    if (!validatePlacement({ key: o.key, zone: o.zone, x, y, w: o.w, h: o.h }, rects)) void onMove(o.key, x, y);
  }

  const wallpaperId = `wp-${ap.wallpaper}`;
  const floorId = `fl-${ap.flooring}`;
  const wallShade = shade(ap.wallColor, -0.05);
  const floorShade = shade(ap.floorColor, -0.12);

  return (
    <svg
      ref={svgRef}
      className={`room-svg ${editing ? 'editing' : ''}`}
      viewBox={`-40 -130 ${ROOM_WIDTH + 80} ${ROOM_HEIGHT + 175}`}
      role="application"
      aria-label="Your bedroom. Use Tab to move between objects and Enter to open one."
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => setDrag(null)}
    >
      <defs>
        <pattern id="wp-stripes" width="44" height="44" patternUnits="userSpaceOnUse">
          <rect width="44" height="44" fill={ap.wallColor} />
          <rect width="18" height="44" fill={wallShade} />
        </pattern>
        <pattern id="wp-dots" width="46" height="46" patternUnits="userSpaceOnUse">
          <rect width="46" height="46" fill={ap.wallColor} />
          <circle cx="11" cy="11" r="4" fill={shade(ap.wallColor, -0.08)} />
          <circle cx="34" cy="34" r="4" fill={shade(ap.wallColor, -0.08)} />
        </pattern>
        <pattern id="wp-flowers" width="70" height="70" patternUnits="userSpaceOnUse">
          <rect width="70" height="70" fill={ap.wallColor} />
          {[[18, 18], [52, 52]].map(([cx, cy]) => (
            <g key={cx} transform={`translate(${cx} ${cy})`} fill={shade(ap.wallColor, -0.1)}>
              {[0, 72, 144, 216, 288].map((r) => <ellipse key={r} rx="3.5" ry="6" transform={`rotate(${r}) translate(0 -5)`} />)}
              <circle r="2.5" fill={shade(ap.wallColor, 0.5)} />
            </g>
          ))}
        </pattern>
        <pattern id="wp-plain" width="10" height="10" patternUnits="userSpaceOnUse">
          <rect width="10" height="10" fill={ap.wallColor} />
        </pattern>
        <pattern id="fl-wood" width="160" height="44" patternUnits="userSpaceOnUse">
          <rect width="160" height="44" fill={ap.floorColor} />
          <path d="M0 22 H160 M0 44 H160" stroke={floorShade} strokeWidth="2" />
          <path d="M60 0 V22 M130 22 V44" stroke={floorShade} strokeWidth="2" />
          <path d="M8 10 h30 M90 32 h24" stroke={shade(ap.floorColor, 0.12)} strokeWidth="2" strokeLinecap="round" />
        </pattern>
        <pattern id="fl-tile" width="56" height="56" patternUnits="userSpaceOnUse">
          <rect width="56" height="56" fill={ap.floorColor} />
          <rect x="2" y="2" width="52" height="52" rx="4" fill={shade(ap.floorColor, 0.08)} stroke={floorShade} strokeWidth="1.5" />
        </pattern>
        <pattern id="fl-carpet" width="18" height="18" patternUnits="userSpaceOnUse">
          <rect width="18" height="18" fill={ap.floorColor} />
          <circle cx="4" cy="5" r="1.4" fill={floorShade} />
          <circle cx="13" cy="12" r="1.4" fill={shade(ap.floorColor, 0.12)} />
        </pattern>
        <linearGradient id="wall-light" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.25" />
          <stop offset="1" stopColor="#000" stopOpacity="0.05" />
        </linearGradient>
        <radialGradient id="lamp-glow">
          <stop offset="0" stopColor="#FFE9A0" stopOpacity="0.55" />
          <stop offset="1" stopColor="#FFE9A0" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Dollhouse shell: roof and walls */}
      <path d={`M-30 6 L${ROOM_WIDTH / 2} -122 L${ROOM_WIDTH + 30} 6 Z`} fill="#D99BAD" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <path d={`M10 -6 L${ROOM_WIDTH / 2} -104 L${ROOM_WIDTH - 10} -6 Z`} fill="#F3C8D5" />
      <circle cx={ROOM_WIDTH / 2} cy="-52" r="24" fill="#FFF8F0" stroke={INK} strokeWidth="3" />
      <path d={`M${ROOM_WIDTH / 2} -76 V-28 M${ROOM_WIDTH / 2 - 24} -52 H${ROOM_WIDTH / 2 + 24}`} stroke={INK} strokeWidth="2.5" />
      <rect x="-22" y="0" width={ROOM_WIDTH + 44} height={ROOM_HEIGHT + 22} rx="14" fill="#FFF8F0" stroke={INK} strokeWidth="4" />

      <g>
        <rect x="0" y="0" width={ROOM_WIDTH} height={WALL_BOTTOM} fill={`url(#${wallpaperId})`} />
        <rect x="0" y="0" width={ROOM_WIDTH} height={WALL_BOTTOM} fill="url(#wall-light)" />
        <rect x="0" y={WALL_BOTTOM} width={ROOM_WIDTH} height={ROOM_HEIGHT - WALL_BOTTOM} fill={`url(#${floorId})`} />
        <rect x="0" y={WALL_BOTTOM - 14} width={ROOM_WIDTH} height="16" fill={shade(ap.wallColor, -0.12)} stroke={INK} strokeWidth="2" />
        <path d={`M0 ${WALL_BOTTOM + 2} H${ROOM_WIDTH}`} stroke="rgba(57,52,58,0.18)" strokeWidth="8" />
        {rug && (
          <g>
            <ellipse cx="500" cy="545" rx="210" ry="52" fill={rug.color ?? ap.rugColor} stroke={INK} strokeWidth="2.5" />
            <ellipse cx="500" cy="545" rx="176" ry="38" fill="none" stroke={shade(rug.color ?? ap.rugColor, 0.35)} strokeWidth="5" strokeDasharray="3 10" strokeLinecap="round" />
          </g>
        )}
      </g>

      {objects.map((o) => {
        const pos = drag?.key === o.key ? { x: drag.x, y: drag.y } : { x: o.x, y: o.y };
        const invalid = drag?.key === o.key && drag.moved && !!validatePlacement({ key: o.key, zone: o.zone, x: pos.x, y: pos.y, w: o.w, h: o.h }, rects);
        const upgraded = recentUpgrades.includes(o.key);
        const classes = ['obj', o.movable ? 'movable' : '', selected === o.key ? 'selected' : '', drag?.key === o.key ? 'dragging' : '', invalid ? 'invalid' : '', upgraded ? 'upgraded' : ''].join(' ');
        return (
          <g
            key={o.key}
            id={`room-obj-${o.key}`}
            data-testid={`room-obj-${o.key}`}
            data-level={o.level}
            className={classes}
            transform={`translate(${pos.x} ${pos.y})`}
            tabIndex={0}
            role="button"
            aria-label={`${o.label}${o.progress ? `, level ${o.level}: ${o.progress.name}` : ''}`}
            aria-pressed={selected === o.key}
            onPointerDown={(e) => down(e, o)}
            onClick={() => !editing && onSelect(o.key)}
            onKeyDown={(e) => keyDown(e, o)}
          >
            <g className="obj-inner" transform={o.flipped ? `translate(${o.w} 0) scale(-1 1)` : undefined}>
              <ObjectArt o={o} sky={sky} now={now} upcoming={upcoming} />
            </g>
            <rect className="hit" x="-6" y="-6" width={o.w + 12} height={o.h + 12} />
            <rect className="outline" x="-6" y="-6" width={o.w + 12} height={o.h + 12} rx="14" />
            {upgraded && (
              <g className="sparkle">
                {[[0.2, 0.1], [0.8, 0.2], [0.5, -0.05], [0.1, 0.6], [0.9, 0.7]].map(([fx, fy], i) => (
                  <path key={i} transform={`translate(${o.w * fx!} ${o.h * fy!})`} d="M0 -10 L3 -3 10 0 3 3 0 10 -3 3 -10 0 -3 -3 Z" fill="#F5E4A7" stroke={INK} strokeWidth="1.5" />
                ))}
              </g>
            )}
          </g>
        );
      })}

      <g
        className="obj"
        transform={`translate(${AVATAR_POS.x} ${AVATAR_POS.y}) scale(${AVATAR_POS.scale})`}
        tabIndex={0}
        role="button"
        aria-label="Your avatar — open the wardrobe"
        onClick={() => !editing && onSelect('avatar')}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect('avatar')}
        style={{ pointerEvents: editing ? 'none' : undefined }}
      >
        <Avatar config={avatar} size={420} idle />
      </g>

      {sky === 'night' && (
        <g pointerEvents="none">
          <rect x="0" y="0" width={ROOM_WIDTH} height={ROOM_HEIGHT} fill="#1E2240" opacity="0.22" />
          {room.objects.find((o) => o.key === 'desk' && o.level >= 2) && (() => {
            const d = room.objects.find((o) => o.key === 'desk')!;
            return <circle cx={d.x + 60} cy={d.y + 40} r="120" fill="url(#lamp-glow)" />;
          })()}
        </g>
      )}
      {sky === 'dawn' && <rect x="0" y="0" width={ROOM_WIDTH} height={ROOM_HEIGHT} fill="#FFB98A" opacity="0.08" pointerEvents="none" />}
      {sky === 'dusk' && <rect x="0" y="0" width={ROOM_WIDTH} height={ROOM_HEIGHT} fill="#B27FD0" opacity="0.08" pointerEvents="none" />}
    </svg>
  );
}

function ObjectArt({ o, sky, now, upcoming }: { o: RoomObjectState; sky: ReturnType<typeof skyFor>; now: Date; upcoming: number }) {
  const color = o.color ?? '#D99BAD';
  const p = { w: o.w, h: o.h, level: o.level, color };
  if (o.kind === 'decor') return <Decor id={o.key} w={o.w} h={o.h} />;
  switch (o.key) {
    case 'bookshelf': return <Bookshelf {...p} />;
    case 'desk': return <Desk {...p} />;
    case 'bed': return <Bed {...p} />;
    case 'wardrobe': return <Wardrobe {...p} />;
    case 'plant': return <Plant {...p} />;
    case 'fitness_corner': return <FitnessCorner {...p} />;
    case 'pet_corner': return <PetCorner {...p} />;
    case 'wall_art': return <WallArt {...p} />;
    case 'trophy_shelf': return <TrophyShelf {...p} />;
    case 'calendar': return <CalendarObj w={o.w} h={o.h} color={color} today={now} upcoming={upcoming} />;
    case 'window': return <WindowObj w={o.w} h={o.h} color={color} sky={sky} />;
    default: return <rect width={o.w} height={o.h} rx="10" fill={color} />;
  }
}
