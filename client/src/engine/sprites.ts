import type { AgentProfile, OfficeTheme } from '../../../shared/types';
import {
  drawIsoBox,
  drawIsoQuad,
  GRID_COLS,
  GRID_ROWS,
  gridToIso,
  type GridPoint,
} from './isometric';
import {
  ISO_CEO_ZONE,
  ISO_CONF_ZONE,
  ISO_DESKS,
  ISO_GYM_ZONE,
  ISO_LOUNGE_ZONE,
  ISO_NAP_ZONE,
  type IsoDeskSpot,
} from './officeMap';

export type ResolvedWeather = 'clear' | 'rain' | 'storm' | 'snow' | 'sakura';

const INK = '#18110c';

export interface ThemePalette {
  backdropTop: string;
  backdropBottom: string;
  slabLeft: string;
  slabRight: string;
  floorA: string;
  floorB: string;
  floorGrid: string;
  wallLeft: string;
  wallRight: string;
  wallTop: string;
  rugWork: string;
  rugConf: string;
  rugCeo: string;
  rugLounge: string;
  rugNap: string;
  rugGym: string;
  skyTop: string;
  skyBot: string;
  isNight: boolean;
  isGolden: boolean;
  isDimCozy: boolean;
}

const BASE_PALETTES: Record<OfficeTheme, Omit<ThemePalette, 'isDimCozy'>> = {
  daylight: {
    backdropTop: '#211b17',
    backdropBottom: '#120e0c',
    slabLeft: '#9c7856',
    slabRight: '#6e5037',
    floorA: '#ebd7bb',
    floorB: '#dfc6a3',
    floorGrid: 'rgba(104, 74, 45, 0.14)',
    wallLeft: '#f5ede0',
    wallRight: '#e5d8c3',
    wallTop: '#cebba2',
    rugWork: '#dccbb2',
    rugConf: '#c5dcd0',
    rugCeo: '#dec1ad',
    rugLounge: '#e3d3bc',
    rugNap: '#d5cbe2',
    rugGym: '#495059',
    skyTop: '#5eb8e5',
    skyBot: '#d3effa',
    isNight: false,
    isGolden: false,
  },
  golden: {
    backdropTop: '#261712',
    backdropBottom: '#130b08',
    slabLeft: '#94623e',
    slabRight: '#663f25',
    floorA: '#ebc59b',
    floorB: '#dfa26f',
    floorGrid: 'rgba(140, 86, 40, 0.17)',
    wallLeft: '#f8e1c4',
    wallRight: '#e8cba8',
    wallTop: '#cfa77c',
    rugWork: '#ddba92',
    rugConf: '#c9cfb0',
    rugCeo: '#dba98b',
    rugLounge: '#e1be98',
    rugNap: '#d4b8cc',
    rugGym: '#4d4648',
    skyTop: '#de674c',
    skyBot: '#fbd28e',
    isNight: false,
    isGolden: true,
  },
  night: {
    backdropTop: '#0f141f',
    backdropBottom: '#080b11',
    slabLeft: '#38322d',
    slabRight: '#24201c',
    floorA: '#433b35',
    floorB: '#3a332d',
    floorGrid: 'rgba(255, 238, 210, 0.06)',
    wallLeft: '#4c443d',
    wallRight: '#3e3731',
    wallTop: '#5d534a',
    rugWork: '#4a4139',
    rugConf: '#2e4640',
    rugCeo: '#513b34',
    rugLounge: '#49413a',
    rugNap: '#3d374c',
    rugGym: '#2b3038',
    skyTop: '#0b1629',
    skyBot: '#1d3554',
    isNight: true,
    isGolden: false,
  },
};

export function getThemePalette(
  theme: OfficeTheme,
  weather: ResolvedWeather = 'clear'
): ThemePalette {
  const base = BASE_PALETTES[theme];
  if (weather === 'rain' || weather === 'storm') {
    const storm = weather === 'storm';
    return {
      ...base,
      backdropTop: storm ? '#0d121c' : '#131924',
      backdropBottom: '#080b11',
      floorA: base.isNight ? '#3d3631' : '#cbb89f',
      floorB: base.isNight ? '#352f2a' : '#bfa98e',
      wallLeft: base.isNight ? '#463f39' : '#dfd5c7',
      wallRight: base.isNight ? '#39322d' : '#cfc2b1',
      rugWork: base.isNight ? '#453d36' : '#c7b69f',
      rugLounge: base.isNight ? '#453e37' : '#ccbc9f',
      rugNap: base.isNight ? '#3a3448' : '#bfb4cf',
      skyTop: storm ? '#1b2436' : '#334760',
      skyBot: storm ? '#36455c' : '#647d96',
      isDimCozy: true,
    };
  }
  if (weather === 'snow') {
    return {
      ...base,
      skyTop: base.isNight ? '#152238' : '#8ab4d0',
      skyBot: base.isNight ? '#2c415e' : '#eef6fb',
      isDimCozy: base.isNight,
    };
  }
  if (weather === 'sakura') {
    return {
      ...base,
      skyTop: base.isNight ? '#1d1830' : '#7ec4e6',
      skyBot: base.isNight ? '#3a2948' : '#fde2eb',
      isDimCozy: base.isNight || base.isGolden,
    };
  }
  return {
    ...base,
    isDimCozy: base.isNight || base.isGolden,
  };
}

export interface DepthDrawable {
  depth: number;
  draw: (ctx: CanvasRenderingContext2D) => void;
}

export function drawIsoStudioFloorAndWalls(
  ctx: CanvasRenderingContext2D,
  _companyName: string,
  theme: OfficeTheme,
  weather: ResolvedWeather,
  standupActive: boolean,
  time: number,
  completedStages = 0,
  shippedCount = 0
) {
  const pal = getThemePalette(theme, weather);

  // 0. Floating Diorama Drop Shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.46)';
  const sh0 = gridToIso(0, 0, -24);
  const sh1 = gridToIso(GRID_COLS, 0, -24);
  const sh2 = gridToIso(GRID_COLS, GRID_ROWS, -24);
  const sh3 = gridToIso(0, GRID_ROWS, -24);
  ctx.beginPath();
  ctx.moveTo(sh0.x, sh0.y);
  ctx.lineTo(sh1.x, sh1.y);
  ctx.lineTo(sh2.x, sh2.y);
  ctx.lineTo(sh3.x, sh3.y);
  ctx.closePath();
  ctx.fill();

  // 1. Floating Architectural Slab
  drawIsoBox(ctx, 0, 0, GRID_COLS, GRID_ROWS, -15, 15, {
    top: pal.floorA,
    left: pal.slabLeft,
    right: pal.slabRight,
    outline: INK,
  });

  // 2. Oak Parquet Checkerboard Floor + Subtle Wood Plank Pixel Grain
  for (let gx = 0; gx < GRID_COLS; gx++) {
    for (let gy = 0; gy < GRID_ROWS; gy++) {
      const isEven = (gx + gy) % 2 === 0;
      drawIsoQuad(ctx, gx, gy, 1, 1, 0, isEven ? pal.floorA : pal.floorB, pal.floorGrid);
    }
  }

  // 3. Cutaway Architectural Walls + Baseboard Trim
  const wallH = 74;
  drawIsoBox(ctx, -0.26, 0, 0.26, GRID_ROWS, 0, wallH, {
    top: pal.wallTop,
    left: pal.wallRight,
    right: pal.wallLeft,
    outline: INK,
  });
  drawIsoBox(ctx, 0, -0.26, GRID_COLS, 0.26, 0, wallH, {
    top: pal.wallTop,
    left: pal.wallLeft,
    right: pal.wallRight,
    outline: INK,
  });
  // Warm walnut baseboard trim along interior wall bottoms
  drawIsoQuad(ctx, 0, 0.01, GRID_COLS, 0.08, 3, '#6e4d34');
  drawIsoQuad(ctx, 0.01, 0, 0.08, GRID_ROWS, 3, '#5d402b');

  // 4. Four Panoramic Living Windows (Sky + Clouds/City + Weather Streaks + Sunbeams!)
  [1.4, 4.7, 10.1, 13.0].forEach((wx, idx) => {
    const p0 = gridToIso(wx, 0.02, 16);
    const p1 = gridToIso(wx + 2.1, 0.02, 16);
    const p2 = gridToIso(wx + 2.1, 0.02, 58);
    const p3 = gridToIso(wx, 0.02, 58);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.closePath();
    const sg = ctx.createLinearGradient(p3.x, p3.y, p1.x, p1.y);
    sg.addColorStop(0, pal.skyTop);
    sg.addColorStop(1, pal.skyBot);
    ctx.fillStyle = sg;
    ctx.fill();
    ctx.clip();

    if (pal.isNight) {
      // Pixel night skyline + warm lit windows
      ctx.fillStyle = '#0d1524';
      ctx.fillRect(Math.round(p0.x + 6), Math.round(p0.y - 26), 14, 34);
      ctx.fillRect(Math.round(p0.x + 22), Math.round(p0.y - 18), 16, 30);
      ctx.fillRect(Math.round(p0.x + 40), Math.round(p0.y - 22), 12, 32);
      ctx.fillStyle = '#fde047';
      for (let w = 0; w < 5; w++) {
        const blink = Math.floor(time / 1400 + idx * 3 + w) % 5 !== 0;
        if (blink) {
          ctx.fillRect(Math.round(p0.x + 9 + w * 8), Math.round(p0.y - 18 + (w % 2) * 5), 3, 3);
        }
      }
    } else {
      // Pixel stepped clouds
      const drift = ((time * 0.007 + idx * 32) % 86) - 18;
      ctx.fillStyle =
        weather === 'rain' || weather === 'storm'
          ? 'rgba(185, 202, 222, 0.45)'
          : pal.isGolden
            ? 'rgba(255, 224, 178, 0.62)'
            : 'rgba(255, 255, 255, 0.78)';
      const cx = Math.round(p3.x + drift);
      const cy = Math.round(p3.y + 15);
      ctx.fillRect(cx - 10, cy, 22, 5);
      ctx.fillRect(cx - 6, cy - 4, 14, 4);
    }

    // Weather inside panoramic window glass (full bounding box + glass droplets!)
    const winMinX = Math.min(p0.x, p3.x) - 4;
    const winSpanX = Math.max(40, Math.max(p1.x, p2.x) - winMinX + 8);
    const winMinY = Math.min(p2.y, p3.y) - 4;
    const winSpanY = Math.max(48, Math.max(p0.y, p1.y) - winMinY + 8);

    if (weather === 'rain' || weather === 'storm') {
      const isStorm = weather === 'storm';
      // Fast diagonal rain outside the window
      ctx.strokeStyle = isStorm ? 'rgba(224, 242, 254, 0.75)' : 'rgba(186, 230, 253, 0.65)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      for (let r = 0; r < (isStorm ? 16 : 11); r++) {
        const rx = winMinX + (((r * 17.3 + idx * 13 - time * 0.09) % winSpanX + winSpanX) % winSpanX);
        const ry = winMinY + ((r * 23.1 + time * (isStorm ? 0.34 : 0.25)) % winSpanY);
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 3.5, ry + 11);
      }
      ctx.stroke();

      // Cozy condensation water beads slowly trickling down the window glass
      ctx.fillStyle = 'rgba(224, 242, 254, 0.85)';
      for (let b = 0; b < 5; b++) {
        const bx = winMinX + 8 + ((b * 13 + idx * 7) % (winSpanX - 14));
        const by = winMinY + ((b * 19 + time * 0.022 + idx * 11) % winSpanY);
        ctx.fillRect(Math.round(bx), Math.round(by), 2, 3);
        ctx.fillStyle = 'rgba(186, 230, 253, 0.35)';
        ctx.fillRect(Math.round(bx), Math.round(by - 5), 1, 5);
        ctx.fillStyle = 'rgba(224, 242, 254, 0.85)';
      }

      if (isStorm) {
        const cycle = time % 9800;
        if (cycle < 110 || (cycle > 175 && cycle < 255)) {
          ctx.fillStyle = 'rgba(224, 242, 254, 0.35)';
          ctx.fillRect(winMinX, winMinY, winSpanX, winSpanY);
        }
      }
    } else if (weather === 'snow') {
      ctx.fillStyle = '#ffffff';
      for (let s = 0; s < 9; s++) {
        const sx = winMinX + (((s * 14 + Math.sin(time * 0.002 + s) * 6 + idx * 11) % winSpanX + winSpanX) % winSpanX);
        const sy = winMinY + ((s * 17 + time * 0.035) % winSpanY);
        ctx.fillRect(Math.round(sx), Math.round(sy), s % 2 === 0 ? 3 : 2, s % 2 === 0 ? 3 : 2);
      }
    } else if (weather === 'sakura') {
      for (let s = 0; s < 8; s++) {
        const sx = winMinX + (((s * 15 + time * 0.028 + idx * 9) % winSpanX + winSpanX) % winSpanX);
        const sy = winMinY + ((s * 17 + time * 0.032) % winSpanY);
        ctx.fillStyle = s % 2 === 0 ? '#f472b6' : '#fbcfe8';
        ctx.fillRect(Math.round(sx), Math.round(sy), 3, 2);
      }
    }
    ctx.restore();

    // Window Mullion Frame
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.closePath();
    ctx.strokeStyle = pal.isNight ? '#5c5248' : '#734f34';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    // Center vertical mullion
    const midBot = gridToIso(wx + 1.05, 0.02, 16);
    const midTop = gridToIso(wx + 1.05, 0.02, 58);
    ctx.beginPath();
    ctx.moveTo(midBot.x, midBot.y);
    ctx.lineTo(midTop.x, midTop.y);
    ctx.stroke();

    // Cozy angled floor sunbeams in clear daytime / golden hour
    if (!pal.isNight && (weather === 'clear' || weather === 'sakura')) {
      drawIsoQuad(
        ctx,
        wx,
        0.12,
        2.1,
        2.1,
        0.2,
        pal.isGolden ? 'rgba(255, 194, 108, 0.16)' : 'rgba(255, 252, 228, 0.12)'
      );
    }
  });

  // 5. Left Wall: Live Sprint Kanban Whiteboard + Shipped Trophy Shelf + Lounge Neon Sign
  {
    const w0 = gridToIso(0.04, 1.2, 20);
    const w1 = gridToIso(0.04, 4.3, 20);
    const w2 = gridToIso(0.04, 4.3, 52);
    const w3 = gridToIso(0.04, 1.2, 52);
    ctx.beginPath();
    ctx.moveTo(w0.x, w0.y);
    ctx.lineTo(w1.x, w1.y);
    ctx.lineTo(w2.x, w2.y);
    ctx.lineTo(w3.x, w3.y);
    ctx.closePath();
    ctx.fillStyle = '#fcf6eb';
    ctx.fill();
    ctx.strokeStyle = '#684f3c';
    ctx.lineWidth = 2;
    ctx.stroke();

    const noteCols = ['#fbbf24', '#2dd4bf', '#fb923c', '#34d399', '#a78bfa', '#60a5fa'];
    for (let i = 0; i < 6; i++) {
      const done = i < completedStages;
      const np = gridToIso(0.06, 1.65 + (i % 3) * 0.85, done ? 40 : 27 + Math.floor(i / 3) * 11);
      ctx.fillStyle = done ? '#10b981' : noteCols[i];
      ctx.fillRect(Math.round(np.x - 4), Math.round(np.y - 4), 8, 6);
    }

    // Trophy Shelf
    drawIsoBox(ctx, 0.03, 5.1, 0.34, 2.1, 34, 3, {
      top: '#9a6b47',
      left: '#744c30',
      right: '#5a3a23',
      outline: INK,
    });
    const slots = Math.max(1, Math.min(4, shippedCount + 1));
    for (let i = 0; i < slots; i++) {
      const tp = gridToIso(0.2, 5.42 + i * 0.48, 41);
      ctx.fillStyle = i < shippedCount ? '#fbbf24' : 'rgba(180, 165, 150, 0.42)';
      ctx.fillRect(Math.round(tp.x - 3), Math.round(tp.y - 5), 6, 6);
      ctx.fillStyle = '#78350f';
      ctx.fillRect(Math.round(tp.x - 4), Math.round(tp.y + 1), 8, 2);
    }

    // Cozy Espresso Wall Menu Board (left wall by Espresso Bar)
    const m0 = gridToIso(0.04, 8.6, 28);
    const m1 = gridToIso(0.04, 10.6, 28);
    const m2 = gridToIso(0.04, 10.6, 50);
    const m3 = gridToIso(0.04, 8.6, 50);
    ctx.beginPath();
    ctx.moveTo(m0.x, m0.y);
    ctx.lineTo(m1.x, m1.y);
    ctx.lineTo(m2.x, m2.y);
    ctx.lineTo(m3.x, m3.y);
    ctx.closePath();
    ctx.fillStyle = '#231c18';
    ctx.fill();
    ctx.strokeStyle = '#9a6b47';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    const cupIcon = gridToIso(0.06, 9.6, 39);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(Math.round(cupIcon.x - 4), Math.round(cupIcon.y - 3), 8, 6);
  }

  // 6. Six Distinct Cozy Zone Rugs / Flooring
  // Build Studio Rug
  drawIsoQuad(ctx, 0.75, 0.85, 7.1, 5.9, 0.35, pal.rugWork, 'rgba(95,75,55,0.22)');
  // Conference Room Rug
  drawIsoQuad(
    ctx,
    ISO_CONF_ZONE.gx,
    ISO_CONF_ZONE.gy,
    ISO_CONF_ZONE.gw,
    ISO_CONF_ZONE.gh,
    0.35,
    standupActive ? (pal.isNight ? '#214d40' : '#b2dfc0') : pal.rugConf,
    'rgba(40,105,80,0.25)'
  );
  // Espresso & Social Lounge Rug
  drawIsoQuad(
    ctx,
    ISO_LOUNGE_ZONE.gx,
    ISO_LOUNGE_ZONE.gy,
    ISO_LOUNGE_ZONE.gw,
    ISO_LOUNGE_ZONE.gh,
    0.35,
    pal.rugLounge,
    'rgba(110,90,70,0.22)'
  );
  // Cozy Sleeping Area Plush Rug
  drawIsoQuad(
    ctx,
    ISO_NAP_ZONE.gx,
    ISO_NAP_ZONE.gy,
    ISO_NAP_ZONE.gw,
    ISO_NAP_ZONE.gh,
    0.4,
    pal.rugNap,
    'rgba(124, 98, 168, 0.28)'
  );
  // Studio Mini-Gym Rubberized Mat (with crisp court border)
  drawIsoQuad(
    ctx,
    ISO_GYM_ZONE.gx,
    ISO_GYM_ZONE.gy,
    ISO_GYM_ZONE.gw,
    ISO_GYM_ZONE.gh,
    0.4,
    pal.rugGym,
    'rgba(56, 189, 248, 0.28)'
  );
  // CEO Executive Suite Rug
  drawIsoQuad(
    ctx,
    ISO_CEO_ZONE.gx,
    ISO_CEO_ZONE.gy,
    ISO_CEO_ZONE.gw,
    ISO_CEO_ZONE.gh,
    0.45,
    pal.rugCeo,
    'rgba(160,82,45,0.32)'
  );

  // 7. Crisp Pixel Zone Labels
  ctx.fillStyle = pal.isDimCozy ? 'rgba(245, 235, 220, 0.52)' : 'rgba(78, 56, 38, 0.62)';
  ctx.font = '800 8px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  const lblStudio = gridToIso(4.3, 6.95, 1);
  ctx.fillText('BUILD STUDIO', lblStudio.x, lblStudio.y);
  const lblConf = gridToIso(12.3, 5.5, 1);
  ctx.fillText(standupActive ? '★ LIVE STANDUP ★' : 'CONFERENCE ROOM', lblConf.x, lblConf.y);
  const lblLounge = gridToIso(3.1, 13.45, 1);
  ctx.fillText('ESPRESSO & LOUNGE', lblLounge.x, lblLounge.y);
  const lblNap = gridToIso(7.75, 13.45, 1);
  ctx.fillText('SLEEPING AREA', lblNap.x, lblNap.y);
  const lblGym = gridToIso(12.7, 9.6, 1);
  ctx.fillText('STUDIO GYM', lblGym.x, lblGym.y);
  const lblCeo = gridToIso(12.7, 13.55, 1);
  ctx.fillText('CEO SUITE', lblCeo.x, lblCeo.y);
}

function drawSwivelChair(ctx: CanvasRenderingContext2D, gx: number, gy: number, color: string) {
  const p = gridToIso(gx, gy, 0);
  ctx.fillStyle = 'rgba(15, 10, 8, 0.25)';
  ctx.beginPath();
  ctx.ellipse(p.x, p.y + 1, 8, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#23272e';
  ctx.fillRect(Math.round(p.x - 5), Math.round(p.y - 1), 10, 2);
  ctx.fillRect(Math.round(p.x - 1), Math.round(p.y - 3), 2, 6);

  drawIsoBox(ctx, gx - 0.27, gy - 0.27, 0.54, 0.54, 5, 4, {
    top: color,
    left: '#2d3540',
    right: '#212730',
    outline: INK,
  });
  drawIsoBox(ctx, gx - 0.27, gy + 0.13, 0.54, 0.14, 9, 11, {
    top: color,
    left: '#2d3540',
    right: '#212730',
    outline: INK,
  });
}

export function buildIsoFurnitureDrawables(
  agents: AgentProfile[],
  pendingApprovals: number,
  theme: OfficeTheme,
  weather: ResolvedWeather,
  time: number,
  treadmillActive = false
): DepthDrawable[] {
  const items: DepthDrawable[] = [];
  const pal = getThemePalette(theme, weather);

  // 1. Server Rack with Pixel Status LEDs
  items.push({
    depth: 7.5 + 1.1,
    draw: (ctx) => {
      drawIsoBox(ctx, 7.35, 0.85, 0.65, 0.65, 0, 33, {
        top: '#323a46',
        left: '#232933',
        right: '#171c24',
        outline: INK,
      });
      for (let i = 0; i < 5; i++) {
        const lp = gridToIso(7.42 + (i % 2) * 0.18, 1.52, 27 - i * 4.5);
        const on = Math.floor(time / 220 + i * 3) % 2 === 0;
        ctx.fillStyle = on ? (i % 2 ? '#34d399' : '#38bdf8') : '#3b4450';
        ctx.fillRect(Math.round(lp.x), Math.round(lp.y), 3, 2);
      }
    },
  });

  // 2. Six Pixel-Craft Dual-Monitor Workstations + Swivel Chairs
  for (const desk of ISO_DESKS) {
    const occ = agents.find((a) => a.deskZone === desk.zone);
    const isWorking = occ && (occ.status === 'working' || occ.status === 'thinking');
    items.push({
      depth: desk.gx + desk.gy + 0.88,
      draw: (ctx) =>
        drawIsoWorkstation(ctx, desk, occ ?? null, Boolean(isWorking), pal.isDimCozy, time),
    });
    items.push({
      depth: desk.seat.gx + desk.seat.gy + 0.26,
      draw: (ctx) => drawSwivelChair(ctx, desk.seat.gx, desk.seat.gy, occ ? '#3b4e5e' : '#4a433d'),
    });
  }

  // 3. Glass War Room Partition + Conference Table
  items.push({
    depth: 9.2 + 2.6,
    draw: (ctx) => {
      drawIsoBox(ctx, 9.2, 0.8, 0.09, 4.3, 0, 36, {
        top: 'rgba(186, 230, 253, 0.5)',
        left: 'rgba(125, 211, 252, 0.22)',
        right: 'rgba(165, 243, 252, 0.3)',
        outline: 'rgba(56, 189, 248, 0.45)',
      });
    },
  });

  items.push({
    depth: 11.8 + 3.05,
    draw: (ctx) => {
      drawIsoQuad(ctx, 10.2, 2.4, 3.3, 1.35, 0.5, 'rgba(18, 12, 8, 0.24)');
      drawIsoBox(ctx, 11.1, 2.8, 1.4, 0.6, 0, 13, {
        top: '#4a3527',
        left: '#3b291d',
        right: '#2e1f16',
        outline: INK,
      });
      drawIsoBox(ctx, 10.15, 2.4, 3.35, 1.35, 13, 4.2, {
        top: '#b98055',
        left: '#8e5d3b',
        right: '#6e462b',
        outline: INK,
      });
      // Pixel Laptops & Holo-Pad on Conference Table
      [10.55, 12.55].forEach((lx) => {
        drawIsoBox(ctx, lx, 2.75, 0.45, 0.34, 17.2, 2, {
          top: '#38bdf8',
          left: '#1e293b',
          right: '#0f172a',
          outline: INK,
        });
      });
      drawIsoBox(ctx, 11.55, 2.85, 0.52, 0.38, 17.2, 1.5, {
        top: '#fef3c7',
        left: '#d6c7b2',
        right: '#bfb09c',
        outline: INK,
      });
    },
  });

  // 4. Artisan Espresso Bar + Grinder + Pastry Dome + Bar Stools
  items.push({
    depth: 1.8 + 8.9,
    draw: (ctx) => {
      // Walnut & Brass Bar Counter
      drawIsoBox(ctx, 0.95, 8.35, 2.15, 0.86, 0, 17, {
        top: '#b0784f',
        left: '#7e5234',
        right: '#5e3b24',
        outline: INK,
      });
      // Dual-Group Copper/Steel Pixel Espresso Machine
      drawIsoBox(ctx, 1.15, 8.48, 0.68, 0.48, 17, 12, {
        top: '#cbd5e1',
        left: '#475569',
        right: '#334155',
        outline: INK,
      });
      drawIsoBox(ctx, 1.25, 8.82, 0.48, 0.16, 21, 3, {
        top: '#f59e0b',
        left: '#d97706',
        right: '#92400e',
        outline: INK,
      });
      // Bean Grinder
      drawIsoBox(ctx, 1.98, 8.5, 0.28, 0.28, 17, 13, {
        top: '#94a3b8',
        left: '#334155',
        right: '#1e293b',
        outline: INK,
      });
      // Pastry Display Tray
      drawIsoBox(ctx, 2.42, 8.52, 0.48, 0.38, 17, 5, {
        top: 'rgba(254, 243, 199, 0.72)',
        left: 'rgba(253, 224, 71, 0.35)',
        right: 'rgba(217, 119, 6, 0.35)',
        outline: '#92400e',
      });
      // Rising Pixel Steam Squares
      const sPt = gridToIso(1.5, 8.75, 31);
      for (let s = 0; s < 3; s++) {
        const lift = ((time * 0.014 + s * 7) % 16);
        const sway = Math.round(Math.sin(time * 0.005 + s * 2) * 3);
        ctx.fillStyle = `rgba(255, 250, 240, ${(0.65 - lift / 24).toFixed(2)})`;
        ctx.fillRect(Math.round(sPt.x + sway), Math.round(sPt.y - lift), 3, 3);
      }
    },
  });

  // High Bar Stools in front of Espresso Counter
  [1.45, 2.35].forEach((sx) => {
    items.push({
      depth: sx + 9.55,
      draw: (ctx) => {
        drawIsoBox(ctx, sx, 9.42, 0.36, 0.36, 0, 11, {
          top: '#d97706',
          left: '#92400e',
          right: '#451a03',
          outline: INK,
        });
      },
    });
  });

  // 5. Cozy Tufted Sage Sofa + Coffee Table
  items.push({
    depth: 4.3 + 9.2,
    draw: (ctx) => {
      drawIsoBox(ctx, 3.45, 8.45, 1.85, 0.85, 0, 10, {
        top: '#4f8a75',
        left: '#3c6e5c',
        right: '#2d5547',
        outline: INK,
      });
      drawIsoBox(ctx, 3.45, 8.4, 1.85, 0.24, 10, 10, {
        top: '#447966',
        left: '#335f4f',
        right: '#274a3e',
        outline: INK,
      });
      drawIsoBox(ctx, 3.62, 8.66, 0.34, 0.24, 10, 4.5, {
        top: '#fbbf24',
        left: '#d97706',
        right: '#b45309',
        outline: INK,
      });
      drawIsoBox(ctx, 4.78, 8.66, 0.34, 0.24, 10, 4.5, {
        top: '#fb923c',
        left: '#ea580c',
        right: '#9a3412',
        outline: INK,
      });
      // Low Coffee Table
      drawIsoBox(ctx, 3.75, 10.15, 1.15, 0.65, 0, 7, {
        top: '#a47148',
        left: '#7f5539',
        right: '#583924',
        outline: INK,
      });
    },
  });

  // 6. COZY SLEEPING AREA (Privacy Partition with Fairy Lights + 2 Capsule Nap Daybeds!)
  items.push({
    depth: 5.9 + 10.6,
    draw: (ctx) => {
      // Cozy Wood & Frosted Acoustic Privacy Screen
      drawIsoBox(ctx, 5.82, 8.35, 0.12, 4.35, 0, 30, {
        top: '#8c6244',
        left: '#6e4b33',
        right: '#543825',
        outline: INK,
      });
      // Warm Glowing Pixel Fairy String Lights along top of Nap Screen!
      for (let f = 0; f < 6; f++) {
        const fp = gridToIso(5.96, 8.65 + f * 0.72, 27 - (f % 2) * 2);
        const twinkle = 0.65 + Math.sin(time * 0.005 + f * 1.4) * 0.3;
        ctx.fillStyle = `rgba(253, 224, 71, ${twinkle.toFixed(2)})`;
        ctx.fillRect(Math.round(fp.x - 1.5), Math.round(fp.y - 1.5), 3.5, 3.5);
      }
    },
  });

  // Two Cozy Capsule Nap Pods / Daybeds
  [
    { gy: 8.85, blanketTop: '#7c6bb0', blanketSide: '#5b4b8a' },
    { gy: 10.95, blanketTop: '#4c8b79', blanketSide: '#366859' },
  ].forEach((pod, idx) => {
    items.push({
      depth: 6.9 + pod.gy + 0.6,
      draw: (ctx) => {
        // Pod Walnut Frame
        drawIsoBox(ctx, 6.25, pod.gy, 1.95, 1.15, 0, 7.5, {
          top: '#8f6343',
          left: '#6b472e',
          right: '#4f3320',
          outline: INK,
        });
        // Cozy Acoustic Headboard Hood
        drawIsoBox(ctx, 6.25, pod.gy, 0.52, 1.15, 7.5, 14, {
          top: '#524763',
          left: '#3f364d',
          right: '#2f283b',
          outline: INK,
        });
        // Cream Plush Mattress
        drawIsoBox(ctx, 6.45, pod.gy + 0.08, 1.68, 0.98, 7.5, 3.5, {
          top: '#f7f1e5',
          left: '#e2d7c5',
          right: '#cbbda8',
          outline: INK,
        });
        // Soft Pillow
        drawIsoBox(ctx, 6.55, pod.gy + 0.2, 0.42, 0.72, 11, 3, {
          top: '#ffffff',
          left: '#e5e7eb',
          right: '#cbd5e1',
          outline: INK,
        });
        // Duvet Blanket
        drawIsoBox(ctx, 7.05, pod.gy + 0.09, 1.06, 0.96, 11, 2.2, {
          top: pod.blanketTop,
          left: pod.blanketSide,
          right: pod.blanketSide,
          outline: INK,
        });
        // Warm Bedside Nightstand Lamp between pods
        if (idx === 0) {
          drawIsoBox(ctx, 6.3, 10.22, 0.46, 0.46, 0, 10, {
            top: '#8c5e3c',
            left: '#69442a',
            right: '#4d301c',
            outline: INK,
          });
          drawIsoBox(ctx, 6.4, 10.32, 0.26, 0.26, 10, 8, {
            top: '#fef08a',
            left: '#fbbf24',
            right: '#d97706',
            outline: INK,
          });
        }
      },
    });
  });

  // 7. STUDIO MINI-GYM (Pixel Treadmill + Dumbbell Rack + Kettlebells + Hydration Cooler!)
  items.push({
    depth: 11.2 + 7.1,
    draw: (ctx) => {
      // Pixel Treadmill Deck
      drawIsoBox(ctx, 10.75, 6.55, 1.55, 0.85, 0, 5, {
        top: '#334155',
        left: '#1e293b',
        right: '#0f172a',
        outline: INK,
      });
      // Running Belt + Animated Slats when active!
      drawIsoQuad(ctx, 10.9, 6.65, 1.25, 0.65, 5.2, '#111827', INK);
      const beltShift = treadmillActive ? ((time * 0.012) % 0.35) : 0;
      for (let b = 0; b < 3; b++) {
        const bx = 11.02 + ((b * 0.36 + beltShift) % 1.08);
        drawIsoQuad(ctx, bx, 6.7, 0.08, 0.54, 5.4, '#374151');
      }
      // Front Console Uprights & LED Dashboard
      drawIsoBox(ctx, 10.78, 6.58, 0.18, 0.8, 5, 18, {
        top: '#64748b',
        left: '#475569',
        right: '#334155',
        outline: INK,
      });
      drawIsoBox(ctx, 10.72, 6.62, 0.36, 0.72, 22, 4, {
        top: treadmillActive ? '#22d3ee' : '#38bdf8',
        left: '#1e293b',
        right: '#0f172a',
        outline: INK,
      });
    },
  });

  // Dumbbell Weight Rack + Workout Bench + Kettlebells
  items.push({
    depth: 13.4 + 6.7,
    draw: (ctx) => {
      // 2-Tier Iron Dumbbell Rack
      drawIsoBox(ctx, 12.85, 6.2, 1.55, 0.48, 0, 14, {
        top: '#475569',
        left: '#334155',
        right: '#1e293b',
        outline: INK,
      });
      // Pixel Dumbbells on Rack
      for (let d = 0; d < 4; d++) {
        drawIsoBox(ctx, 12.98 + d * 0.34, 6.28, 0.22, 0.3, 14, 3.2, {
          top: d % 2 === 0 ? '#94a3b8' : '#38bdf8',
          left: '#1e293b',
          right: '#0f172a',
          outline: INK,
        });
      }
      // Padded Gym Bench
      drawIsoBox(ctx, 12.75, 7.85, 1.15, 0.48, 0, 8, {
        top: '#dc2626',
        left: '#991b1b',
        right: '#450a0a',
        outline: INK,
      });
      // Chilled Water Dispenser
      drawIsoBox(ctx, 14.6, 6.25, 0.42, 0.42, 0, 15, {
        top: '#f8fafc',
        left: '#cbd5e1',
        right: '#94a3b8',
        outline: INK,
      });
      drawIsoBox(ctx, 14.66, 6.31, 0.3, 0.3, 15, 9, {
        top: 'rgba(125, 211, 252, 0.85)',
        left: 'rgba(56, 189, 248, 0.65)',
        right: 'rgba(14, 165, 233, 0.7)',
        outline: '#0284c7',
      });
    },
  });

  // 8. Mahogany CEO Desk + Banker's Lamp + Glowing Approval Tray
  items.push({
    depth: 12.8 + 11.5,
    draw: (ctx) => {
      drawIsoQuad(ctx, 11.6, 11.2, 2.4, 1.15, 0.5, 'rgba(18, 12, 8, 0.28)');
      drawIsoBox(ctx, 11.65, 11.2, 2.3, 1.05, 0, 16, {
        top: '#87482f',
        left: '#63321f',
        right: '#4a2315',
        outline: INK,
      });
      drawIsoQuad(ctx, 12.15, 11.4, 1.1, 0.65, 16.4, '#24403a', INK);
      // Classic Banker's Lamp
      drawIsoBox(ctx, 13.52, 11.4, 0.28, 0.28, 16, 10.5, {
        top: '#fde047',
        left: '#10b981',
        right: '#047857',
        outline: INK,
      });
      const pulse = pendingApprovals > 0 && Math.floor(time / 320) % 2 === 0;
      drawIsoBox(ctx, 11.78, 11.35, 0.42, 0.42, 16, 4.2, {
        top: pulse ? '#fb923c' : '#f4ece1',
        left: pulse ? '#ea580c' : '#d6c8b6',
        right: pulse ? '#c2410c' : '#bdaea0',
        outline: INK,
      });
      if (pendingApprovals > 0) {
        const badgePt = gridToIso(11.98, 11.55, 31 + Math.sin(time * 0.009) * 2.8);
        ctx.fillStyle = '#ef4444';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(badgePt.x, badgePt.y, 10.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = '800 10.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(String(pendingApprovals), badgePt.x, badgePt.y + 3.8);
      }
    },
  });

  // 9. Potted Pixel Monstera & Bamboo Plants
  const plantSpots: GridPoint[] = [
    { gx: 0.42, gy: 0.42 },
    { gx: 8.35, gy: 0.5 },
    { gx: 15.15, gy: 0.5 },
    { gx: 0.42, gy: 13.1 },
    { gx: 9.65, gy: 13.0 },
    { gx: 15.15, gy: 13.1 },
  ];
  for (const pl of plantSpots) {
    items.push({
      depth: pl.gx + pl.gy + 0.3,
      draw: (ctx) => drawIsoPixelPlant(ctx, pl.gx, pl.gy, time),
    });
  }

  return items;
}

function drawIsoWorkstation(
  ctx: CanvasRenderingContext2D,
  desk: IsoDeskSpot,
  occupant: AgentProfile | null,
  isWorking: boolean,
  isDimCozy: boolean,
  time: number
) {
  drawIsoQuad(ctx, desk.gx - 0.04, desk.gy + 0.04, 1.5, 0.88, 0.4, 'rgba(18, 12, 8, 0.22)');
  drawIsoBox(ctx, desk.gx, desk.gy, 1.44, 0.78, 0, 14, {
    top: '#bf8b60',
    left: '#94633f',
    right: '#734a2d',
    outline: INK,
  });

  // Dual Pixel Studio Monitors
  drawIsoBox(ctx, desk.gx + 0.22, desk.gy + 0.1, 0.98, 0.15, 14, 15, {
    top: '#334155',
    left: '#1e293b',
    right: '#0f172a',
    outline: INK,
  });

  const s0 = gridToIso(desk.gx + 0.27, desk.gy + 0.26, 16);
  const s1 = gridToIso(desk.gx + 1.15, desk.gy + 0.26, 16);
  const s2 = gridToIso(desk.gx + 1.15, desk.gy + 0.26, 27);
  const s3 = gridToIso(desk.gx + 0.27, desk.gy + 0.26, 27);
  ctx.beginPath();
  ctx.moveTo(s0.x, s0.y);
  ctx.lineTo(s1.x, s1.y);
  ctx.lineTo(s2.x, s2.y);
  ctx.lineTo(s3.x, s3.y);
  ctx.closePath();
  ctx.fillStyle = isWorking ? '#0c2d33' : occupant ? '#172d38' : '#1b2026';
  ctx.fill();

  if (isWorking) {
    const phase = Math.floor(time / 150);
    for (let r = 0; r < 3; r++) {
      const t = 0.24 + r * 0.25;
      const lx = s3.x + (s0.x - s3.x) * t + 3;
      const ly = s3.y + (s0.y - s3.y) * t;
      const wBar = 8 + ((phase + r * 7) % 14);
      ctx.strokeStyle = r === 0 ? '#5eead4' : r === 1 ? '#fde047' : '#34d399';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + wBar, ly + wBar * 0.48);
      ctx.stroke();
    }
  }

  // Screen Spill Glow
  if (isWorking || (isDimCozy && occupant)) {
    const glowPt = gridToIso(desk.gx + 0.72, desk.gy + 0.58, 16);
    const r = isDimCozy ? 42 : 26;
    const grad = ctx.createRadialGradient(glowPt.x, glowPt.y, 2, glowPt.x, glowPt.y, r);
    grad.addColorStop(0, isWorking ? 'rgba(45, 212, 191, 0.34)' : 'rgba(96, 165, 250, 0.18)');
    grad.addColorStop(1, 'rgba(45, 212, 191, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(glowPt.x, glowPt.y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Mechanical Pixel Keyboard + Warm Desk Lamp + Mug
  drawIsoQuad(ctx, desk.gx + 0.4, desk.gy + 0.45, 0.56, 0.2, 14.3, '#e5e7eb', INK);
  drawIsoBox(ctx, desk.gx + 1.15, desk.gy + 0.42, 0.16, 0.16, 14, 4, {
    top: '#6f4e37',
    left: '#faf6ef',
    right: '#ddd2c4',
    outline: INK,
  });
}

function drawIsoPixelPlant(ctx: CanvasRenderingContext2D, gx: number, gy: number, time: number) {
  const sway = Math.round(Math.sin(time * 0.0024 + gx * 2) * 1.5);
  drawIsoBox(ctx, gx, gy, 0.46, 0.46, 0, 10, {
    top: '#6e452b',
    left: '#d96b43',
    right: '#ab4c29',
    outline: INK,
  });
  const top = gridToIso(gx + 0.23, gy + 0.23, 15);
  const tx = Math.round(top.x) + sway;
  const ty = Math.round(top.y);
  // Crisp pixel foliage clusters
  ctx.fillStyle = INK;
  ctx.fillRect(tx - 10, ty - 10, 20, 12);
  ctx.fillRect(tx - 7, ty - 15, 14, 6);
  ctx.fillStyle = '#1f6f50';
  ctx.fillRect(tx - 9, ty - 9, 18, 10);
  ctx.fillStyle = '#2d936c';
  ctx.fillRect(tx - 6, ty - 14, 12, 8);
  ctx.fillStyle = '#52c494';
  ctx.fillRect(tx - 4, ty - 13, 7, 4);
}
