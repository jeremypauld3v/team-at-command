import type { AgentAvatar, AgentProfile, OfficeTheme } from '../../../shared/types';
import {
  drawIsoBox,
  drawIsoQuad,
  GRID_COLS,
  GRID_ROWS,
  gridToIso,
  ISO_WORLD_W,
  type FacingDir,
  type GridPoint,
} from './isometric';
import { ISO_CEO_ZONE, ISO_CONF_ZONE, ISO_DESKS, type IsoDeskSpot } from './officeMap';

const INK = '#1a120d';

interface ThemePalette {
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
  skyTop: string;
  skyBot: string;
  isNight: boolean;
  isGolden: boolean;
}

const THEME_PALETTES: Record<OfficeTheme, ThemePalette> = {
  daylight: {
    backdropTop: '#231d19',
    backdropBottom: '#13100e',
    slabLeft: '#9f7b58',
    slabRight: '#72543a',
    floorA: '#eddabf',
    floorB: '#e3cca9',
    floorGrid: 'rgba(110, 80, 50, 0.14)',
    wallLeft: '#f7f0e4',
    wallRight: '#e8dcc8',
    wallTop: '#d2c0a8',
    rugWork: '#dfd0b8',
    rugConf: '#cbe0d1',
    rugCeo: '#e0c4b0',
    rugLounge: '#e5d7c1',
    skyTop: '#6ec5e9',
    skyBot: '#d4f1fa',
    isNight: false,
    isGolden: false,
  },
  golden: {
    backdropTop: '#291a14',
    backdropBottom: '#150d0a',
    slabLeft: '#986642',
    slabRight: '#6b4328',
    floorA: '#eecaa0',
    floorB: '#e4b887',
    floorGrid: 'rgba(148, 92, 46, 0.16)',
    wallLeft: '#fae4c8',
    wallRight: '#ebd0ae',
    wallTop: '#d2ab80',
    rugWork: '#e0be96',
    rugConf: '#cdd2b4',
    rugCeo: '#deb192',
    rugLounge: '#e4c39e',
    skyTop: '#e06d53',
    skyBot: '#fcd595',
    isNight: false,
    isGolden: true,
  },
  night: {
    backdropTop: '#111622',
    backdropBottom: '#090c12',
    slabLeft: '#36312d',
    slabRight: '#231f1c',
    floorA: '#3d3732',
    floorB: '#36302b',
    floorGrid: 'rgba(255, 240, 215, 0.06)',
    wallLeft: '#47403a',
    wallRight: '#3a332e',
    wallTop: '#574e46',
    rugWork: '#463e37',
    rugConf: '#2f453f',
    rugCeo: '#4d3933',
    rugLounge: '#453e38',
    skyTop: '#0d1b32',
    skyBot: '#213b5c',
    isNight: true,
    isGolden: false,
  },
};

export function getThemePalette(theme: OfficeTheme): ThemePalette {
  return THEME_PALETTES[theme];
}

export interface DepthDrawable {
  depth: number;
  draw: (ctx: CanvasRenderingContext2D) => void;
}

export function drawIsoStudioFloorAndWalls(
  ctx: CanvasRenderingContext2D,
  _companyName: string,
  theme: OfficeTheme,
  standupActive: boolean,
  time: number,
  completedStages = 0,
  shippedCount = 0
) {
  const pal = THEME_PALETTES[theme];

  // 0. Floating Island Drop Shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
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

  // 1. Floating Diorama Floor Slab
  drawIsoBox(ctx, 0, 0, GRID_COLS, GRID_ROWS, -16, 16, {
    top: pal.floorA,
    left: pal.slabLeft,
    right: pal.slabRight,
    outline: INK,
  });

  // 2. Oak Parquet Checkerboard Floor
  for (let gx = 0; gx < GRID_COLS; gx++) {
    for (let gy = 0; gy < GRID_ROWS; gy++) {
      drawIsoQuad(
        ctx,
        gx,
        gy,
        1,
        1,
        0,
        (gx + gy) % 2 === 0 ? pal.floorA : pal.floorB,
        pal.floorGrid
      );
    }
  }

  // 3. Cutaway Architectural Walls
  const wallH = 72;
  drawIsoBox(ctx, -0.24, 0, 0.24, GRID_ROWS, 0, wallH, {
    top: pal.wallTop,
    left: pal.wallRight,
    right: pal.wallLeft,
    outline: INK,
  });
  drawIsoBox(ctx, 0, -0.24, GRID_COLS, 0.24, 0, wallH, {
    top: pal.wallTop,
    left: pal.wallLeft,
    right: pal.wallRight,
    outline: INK,
  });

  // 4. Living Windows (Sky Gradient + Drifting Clouds / Sunset / Night City Skyline!)
  [1.5, 4.5, 9.6].forEach((wx, idx) => {
    const p0 = gridToIso(wx, 0.02, 16);
    const p1 = gridToIso(wx + 2.0, 0.02, 16);
    const p2 = gridToIso(wx + 2.0, 0.02, 56);
    const p3 = gridToIso(wx, 0.02, 56);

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

    if (!pal.isNight) {
      const drift = ((time * 0.008 + idx * 35) % 82) - 18;
      ctx.fillStyle = pal.isGolden ? 'rgba(255, 220, 170, 0.5)' : 'rgba(255, 255, 255, 0.72)';
      ctx.beginPath();
      ctx.ellipse(p3.x + drift, p3.y + 18, 15, 5.5, 0.3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#0e1726';
      ctx.fillRect(p0.x + 8, p0.y - 24, 14, 30);
      ctx.fillRect(p0.x + 25, p0.y - 16, 17, 28);
      ctx.fillStyle = '#fde047';
      ctx.fillRect(p0.x + 12, p0.y - 18, 3, 3);
      ctx.fillRect(p0.x + 30, p0.y - 10, 3, 3);
    }
    ctx.restore();

    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.closePath();
    ctx.strokeStyle = pal.isNight ? '#5c5248' : '#7d5638';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    if (!pal.isNight) {
      drawIsoQuad(
        ctx,
        wx,
        0.1,
        2.0,
        1.5,
        0.25,
        pal.isGolden ? 'rgba(255, 196, 112, 0.16)' : 'rgba(255, 252, 230, 0.14)'
      );
    }
  });

  // 5. Live Wall Kanban Whiteboard (sticky notes turn emerald as sprint progresses)
  {
    const w0 = gridToIso(0.03, 1.3, 20);
    const w1 = gridToIso(0.03, 4.4, 20);
    const w2 = gridToIso(0.03, 4.4, 52);
    const w3 = gridToIso(0.03, 1.3, 52);
    ctx.beginPath();
    ctx.moveTo(w0.x, w0.y);
    ctx.lineTo(w1.x, w1.y);
    ctx.lineTo(w2.x, w2.y);
    ctx.lineTo(w3.x, w3.y);
    ctx.closePath();
    ctx.fillStyle = '#fdf8ee';
    ctx.fill();
    ctx.strokeStyle = '#6e5642';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    const noteCols = ['#fbbf24', '#2dd4bf', '#f97316', '#34d399', '#a78bfa', '#60a5fa'];
    for (let i = 0; i < 6; i++) {
      const done = i < completedStages;
      const np = gridToIso(0.05, 1.75 + (i % 3) * 0.85, done ? 39 : 27 + Math.floor(i / 3) * 11);
      ctx.fillStyle = done ? '#10b981' : noteCols[i];
      ctx.fillRect(np.x - 4, np.y - 4, 8.5, 6.5);
    }
  }

  // 6. Trophy Wall Shelf
  {
    drawIsoBox(ctx, 0.02, 5.4, 0.35, 2.2, 33, 3, {
      top: '#9a6b47',
      left: '#744c30',
      right: '#5a3a23',
      outline: INK,
    });
    const slots = Math.max(1, Math.min(4, shippedCount + 1));
    for (let i = 0; i < slots; i++) {
      const tp = gridToIso(0.2, 5.75 + i * 0.5, 41);
      ctx.fillStyle = i < shippedCount ? '#fbbf24' : 'rgba(180, 165, 150, 0.4)';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(tp.x, tp.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // 7. Zone Carpets
  drawIsoQuad(ctx, 0.75, 0.85, 6.9, 6.05, 0.4, pal.rugWork, 'rgba(95,75,55,0.22)');
  drawIsoQuad(
    ctx,
    ISO_CONF_ZONE.gx,
    ISO_CONF_ZONE.gy,
    ISO_CONF_ZONE.gw,
    ISO_CONF_ZONE.gh,
    0.4,
    standupActive ? (pal.isNight ? '#234a3e' : '#b4dec2') : pal.rugConf,
    'rgba(40,105,80,0.25)'
  );
  drawIsoQuad(
    ctx,
    ISO_CEO_ZONE.gx,
    ISO_CEO_ZONE.gy,
    ISO_CEO_ZONE.gw,
    ISO_CEO_ZONE.gh,
    0.5,
    pal.rugCeo,
    'rgba(160,82,45,0.32)'
  );
  drawIsoQuad(ctx, 0.75, 8.05, 6.9, 3.25, 0.4, pal.rugLounge, 'rgba(110,90,70,0.2)');

  // 8. Crisp Floor Zone Labels
  ctx.fillStyle = pal.isNight ? 'rgba(245,235,220,0.48)' : 'rgba(85,62,42,0.58)';
  ctx.font = '800 8.5px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  const lblStudio = gridToIso(4.1, 7.15, 1);
  ctx.fillText('BUILD STUDIO FLOOR', lblStudio.x, lblStudio.y);
  const lblConf = gridToIso(11.1, 5.55, 1);
  ctx.fillText(standupActive ? '★ LIVE STANDUP ★' : 'CONFERENCE ROOM', lblConf.x, lblConf.y);
  const lblCeo = gridToIso(11.1, 11.65, 1);
  ctx.fillText('CEO EXECUTIVE SUITE', lblCeo.x, lblCeo.y);
  const lblLounge = gridToIso(4.1, 11.55, 1);
  ctx.fillText('ESPRESSO LOUNGE', lblLounge.x, lblLounge.y);
}

function drawSwivelChair(ctx: CanvasRenderingContext2D, gx: number, gy: number, color: string) {
  const p = gridToIso(gx, gy, 0);
  ctx.fillStyle = 'rgba(15, 10, 8, 0.22)';
  ctx.beginPath();
  ctx.ellipse(p.x, p.y + 1, 8.5, 4.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#252930';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(p.x - 5.5, p.y);
  ctx.lineTo(p.x + 5.5, p.y);
  ctx.moveTo(p.x, p.y - 2.8);
  ctx.lineTo(p.x, p.y + 2.8);
  ctx.stroke();

  drawIsoBox(ctx, gx - 0.28, gy - 0.28, 0.56, 0.56, 5, 4, {
    top: color,
    left: '#2d3540',
    right: '#212730',
    outline: INK,
  });
  drawIsoBox(ctx, gx - 0.28, gy + 0.14, 0.56, 0.14, 9, 12, {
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
  time: number
): DepthDrawable[] {
  const items: DepthDrawable[] = [];
  const isNight = theme === 'night';

  // Glowing Server Rack with blinking status LEDs
  items.push({
    depth: 7.45 + 1.15,
    draw: (ctx) => {
      drawIsoBox(ctx, 7.2, 0.85, 0.65, 0.65, 0, 32, {
        top: '#2f3742',
        left: '#222831',
        right: '#181d24',
        outline: INK,
      });
      for (let i = 0; i < 4; i++) {
        const lp = gridToIso(7.28 + i * 0.12, 1.52, 24 - i * 5);
        const on = Math.floor(time / 260 + i * 3) % 2 === 0;
        ctx.fillStyle = on ? (i % 2 ? '#34d399' : '#2dd4bf') : '#3b4450';
        ctx.fillRect(lp.x, lp.y, 3.2, 2.2);
      }
    },
  });

  // 1. Six Angled Workstations + Ergonomic Swivel Chairs
  for (const desk of ISO_DESKS) {
    const occ = agents.find((a) => a.deskZone === desk.zone);
    const isWorking = occ && (occ.status === 'working' || occ.status === 'thinking');
    items.push({
      depth: desk.gx + desk.gy + 0.9,
      draw: (ctx) => drawIsoWorkstation(ctx, desk, occ ?? null, Boolean(isWorking), isNight, time),
    });
    items.push({
      depth: desk.seat.gx + desk.seat.gy + 0.28,
      draw: (ctx) => drawSwivelChair(ctx, desk.seat.gx, desk.seat.gy, occ ? '#3b4a59' : '#4a433d'),
    });
  }

  // 2. Glass Partition
  items.push({
    depth: 8.6 + 2.8,
    draw: (ctx) => {
      drawIsoBox(ctx, 8.55, 0.8, 0.09, 4.1, 0, 36, {
        top: 'rgba(186, 230, 253, 0.52)',
        left: 'rgba(125, 211, 252, 0.22)',
        right: 'rgba(165, 243, 252, 0.3)',
        outline: 'rgba(56, 189, 248, 0.45)',
      });
    },
  });

  // 3. Conference Table
  items.push({
    depth: 10.9 + 3.1,
    draw: (ctx) => {
      drawIsoQuad(ctx, 9.6, 2.5, 2.7, 1.3, 0.6, 'rgba(18, 12, 8, 0.22)');
      drawIsoBox(ctx, 10.4, 2.85, 1.1, 0.6, 0, 13, {
        top: '#4a3527',
        left: '#3b291d',
        right: '#2e1f16',
        outline: INK,
      });
      drawIsoBox(ctx, 9.5, 2.45, 2.8, 1.35, 13, 4.2, {
        top: '#b67d53',
        left: '#8c5c3b',
        right: '#6d452a',
        outline: INK,
      });
      drawIsoBox(ctx, 9.85, 2.75, 0.42, 0.32, 17.2, 2, {
        top: '#34495e',
        left: '#243342',
        right: '#1c2833',
        outline: INK,
      });
      drawIsoBox(ctx, 10.75, 2.9, 0.46, 0.35, 17.2, 1.5, {
        top: '#fdf7e7',
        left: '#dfd5c0',
        right: '#cfc4ad',
        outline: INK,
      });
      drawIsoBox(ctx, 11.55, 2.75, 0.42, 0.32, 17.2, 2, {
        top: '#34495e',
        left: '#243342',
        right: '#1c2833',
        outline: INK,
      });
    },
  });

  // 4. Mahogany CEO Desk + Banker's Lamp + Glowing Approval Tray
  items.push({
    depth: 11.4 + 9.2,
    draw: (ctx) => {
      drawIsoQuad(ctx, 10.2, 8.75, 2.4, 1.15, 0.6, 'rgba(18, 12, 8, 0.26)');
      drawIsoBox(ctx, 10.25, 8.75, 2.3, 1.05, 0, 16, {
        top: '#87482f',
        left: '#63321f',
        right: '#4a2315',
        outline: INK,
      });
      drawIsoQuad(ctx, 10.75, 8.95, 1.1, 0.65, 16.4, '#24403a', INK);
      drawIsoBox(ctx, 12.15, 8.95, 0.26, 0.26, 16, 10.5, {
        top: '#fde047',
        left: '#f59e0b',
        right: '#b45309',
        outline: INK,
      });
      if (isNight) {
        const lp = gridToIso(12.2, 9.0, 22);
        const grad = ctx.createRadialGradient(lp.x, lp.y, 4, lp.x, lp.y, 64);
        grad.addColorStop(0, 'rgba(253, 224, 71, 0.36)');
        grad.addColorStop(1, 'rgba(253, 224, 71, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(lp.x, lp.y, 64, 0, Math.PI * 2);
        ctx.fill();
      }
      const pulse = pendingApprovals > 0 && Math.floor(time / 320) % 2 === 0;
      drawIsoBox(ctx, 10.35, 8.9, 0.4, 0.42, 16, 4.2, {
        top: pulse ? '#fb923c' : '#f4ece1',
        left: pulse ? '#ea580c' : '#d6c8b6',
        right: pulse ? '#c2410c' : '#bdaea0',
        outline: INK,
      });
      if (pendingApprovals > 0) {
        const badgePt = gridToIso(10.55, 9.1, 31 + Math.sin(time * 0.009) * 2.8);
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

  // 5. Espresso Bar Counter & Animated Steam
  items.push({
    depth: 1.6 + 8.9,
    draw: (ctx) => {
      drawIsoBox(ctx, 1.0, 8.4, 1.75, 0.82, 0, 17, {
        top: '#a8724b',
        left: '#7a5033',
        right: '#5c3a23',
        outline: INK,
      });
      drawIsoBox(ctx, 1.25, 8.52, 0.56, 0.46, 17, 11.5, {
        top: '#495057',
        left: '#343a40',
        right: '#212529',
        outline: INK,
      });
      const sPt = gridToIso(1.5, 8.75, 31);
      const drift = Math.sin(time * 0.005) * 3.2;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
      ctx.beginPath();
      ctx.arc(sPt.x + drift, sPt.y - 3, 2.6, 0, Math.PI * 2);
      ctx.arc(sPt.x - drift * 0.7, sPt.y - 10, 2, 0, Math.PI * 2);
      ctx.fill();
    },
  });

  // 6. Cozy Sage Tufted Sofa + Throw Pillows
  items.push({
    depth: 4.5 + 8.8,
    draw: (ctx) => {
      drawIsoQuad(ctx, 3.6, 8.35, 2.2, 0.95, 0.6, 'rgba(18, 12, 8, 0.2)');
      drawIsoBox(ctx, 3.6, 8.4, 2.1, 0.85, 0, 10, {
        top: '#4f8a75',
        left: '#3c6e5c',
        right: '#2d5547',
        outline: INK,
      });
      drawIsoBox(ctx, 3.6, 8.35, 2.1, 0.25, 10, 10.5, {
        top: '#447966',
        left: '#335f4f',
        right: '#274a3e',
        outline: INK,
      });
      drawIsoBox(ctx, 3.8, 8.62, 0.35, 0.24, 10, 4.5, {
        top: '#fbbf24',
        left: '#d97706',
        right: '#b45309',
        outline: INK,
      });
      drawIsoBox(ctx, 5.15, 8.62, 0.35, 0.24, 10, 4.5, {
        top: '#f97316',
        left: '#c2410c',
        right: '#9a3412',
        outline: INK,
      });
    },
  });

  // 7. Potted Studio Monstera Plants
  const plantSpots: GridPoint[] = [
    { gx: 0.45, gy: 0.45 },
    { gx: 7.75, gy: 0.55 },
    { gx: 13.1, gy: 0.55 },
    { gx: 0.45, gy: 11.1 },
    { gx: 13.1, gy: 11.1 },
  ];
  for (const pl of plantSpots) {
    items.push({
      depth: pl.gx + pl.gy + 0.3,
      draw: (ctx) => drawIsoPlant(ctx, pl.gx, pl.gy, time),
    });
  }

  return items;
}

function drawIsoWorkstation(
  ctx: CanvasRenderingContext2D,
  desk: IsoDeskSpot,
  occupant: AgentProfile | null,
  isWorking: boolean,
  isNight: boolean,
  time: number
) {
  drawIsoQuad(ctx, desk.gx - 0.05, desk.gy + 0.05, 1.52, 0.9, 0.5, 'rgba(18, 12, 8, 0.2)');
  drawIsoBox(ctx, desk.gx, desk.gy, 1.45, 0.78, 0, 14, {
    top: '#bd895e',
    left: '#94633f',
    right: '#734a2d',
    outline: INK,
  });

  // Wide Studio Monitor
  drawIsoBox(ctx, desk.gx + 0.28, desk.gy + 0.1, 0.88, 0.16, 14, 15, {
    top: '#323840',
    left: '#23282e',
    right: '#191d22',
    outline: INK,
  });

  // Animated Scrolling Code Screen!
  const s0 = gridToIso(desk.gx + 0.33, desk.gy + 0.27, 16);
  const s1 = gridToIso(desk.gx + 1.11, desk.gy + 0.27, 16);
  const s2 = gridToIso(desk.gx + 1.11, desk.gy + 0.27, 27);
  const s3 = gridToIso(desk.gx + 0.33, desk.gy + 0.27, 27);
  ctx.beginPath();
  ctx.moveTo(s0.x, s0.y);
  ctx.lineTo(s1.x, s1.y);
  ctx.lineTo(s2.x, s2.y);
  ctx.lineTo(s3.x, s3.y);
  ctx.closePath();
  ctx.fillStyle = isWorking ? '#0f2f33' : occupant ? '#1e353d' : '#1f2429';
  ctx.fill();

  if (isWorking) {
    const phase = Math.floor(time / 180);
    for (let r = 0; r < 3; r++) {
      const t = 0.25 + r * 0.26;
      const lx = s3.x + (s0.x - s3.x) * t + 3.5;
      const ly = s3.y + (s0.y - s3.y) * t;
      const wBar = 9 + ((phase + r * 7) % 13);
      ctx.strokeStyle = r === 0 ? '#5eead4' : r === 1 ? '#fde047' : '#34d399';
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + wBar, ly + wBar * 0.48);
      ctx.stroke();
    }
  }

  // Monitor Glow Halo
  if (isWorking || (isNight && occupant)) {
    const glowPt = gridToIso(desk.gx + 0.72, desk.gy + 0.6, 16);
    const r = isNight ? 38 : 24;
    const grad = ctx.createRadialGradient(glowPt.x, glowPt.y, 2, glowPt.x, glowPt.y, r);
    grad.addColorStop(0, isWorking ? 'rgba(45, 212, 191, 0.32)' : 'rgba(96, 165, 250, 0.18)');
    grad.addColorStop(1, 'rgba(45, 212, 191, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(glowPt.x, glowPt.y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Mechanical Keyboard & Coffee Mug
  drawIsoQuad(ctx, desk.gx + 0.42, desk.gy + 0.45, 0.56, 0.2, 14.3, '#e5e7eb', INK);
  drawIsoBox(ctx, desk.gx + 1.15, desk.gy + 0.42, 0.16, 0.16, 14, 4, {
    top: '#6f4e37',
    left: '#faf6ef',
    right: '#ddd2c4',
    outline: INK,
  });
}

function drawIsoPlant(ctx: CanvasRenderingContext2D, gx: number, gy: number, time: number) {
  const sway = Math.sin(time * 0.0024 + gx * 2) * 1.6;
  drawIsoBox(ctx, gx, gy, 0.48, 0.48, 0, 10, {
    top: '#6e452b',
    left: '#d96b43',
    right: '#ab4c29',
    outline: INK,
  });
  const top = gridToIso(gx + 0.24, gy + 0.24, 16);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.3;
  ctx.fillStyle = '#1f6f50';
  ctx.beginPath();
  ctx.ellipse(top.x - 5.5 + sway, top.y - 3, 7.5, 5, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(top.x + 6 + sway, top.y - 2, 7.5, 5, 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#2d936c';
  ctx.beginPath();
  ctx.ellipse(top.x + sway, top.y - 9.5, 8.5, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#52c494';
  ctx.beginPath();
  ctx.ellipse(top.x + 2 + sway, top.y - 12.5, 5, 3.8, 0, 0, Math.PI * 2);
  ctx.fill();
}

export function drawIsoCharacter(
  ctx: CanvasRenderingContext2D,
  params: {
    id?: string;
    name: string;
    avatar: AgentAvatar;
    gx: number;
    gy: number;
    waypoints?: GridPoint[];
    facing: FacingDir;
    status: AgentProfile['status'];
    targetZone?: string;
    speech?: string;
    carryingItem?: string | null;
    progress?: number;
    jumpProgress?: number;
    isWalking: boolean;
    isSelected: boolean;
    isBoss?: boolean;
    skipOverlay?: boolean;
    time: number;
  }
) {
  const {
    id = 'bot',
    name,
    avatar,
    gx,
    gy,
    waypoints = [],
    facing,
    status,
    targetZone,
    speech,
    carryingItem,
    progress = 0,
    jumpProgress = 0,
    isWalking,
    isSelected,
    isBoss = false,
    time,
  } = params;

  const p = gridToIso(gx, gy, 0);
  const seed = (id.charCodeAt(0) * 173 + id.length * 41) % 3000;

  // Dotted glowing floor path preview when walking
  if (isWalking && waypoints.length > 0) {
    ctx.save();
    ctx.strokeStyle = isBoss ? 'rgba(251, 191, 36, 0.55)' : 'rgba(45, 212, 191, 0.5)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    for (const wp of waypoints) {
      const wpt = gridToIso(wp.gx, wp.gy, 1);
      ctx.lineTo(wpt.x, wpt.y);
    }
    ctx.stroke();
    const end = gridToIso(
      waypoints[waypoints.length - 1].gx,
      waypoints[waypoints.length - 1].gy,
      1
    );
    ctx.setLineDash([]);
    ctx.fillStyle = isBoss ? 'rgba(251, 191, 36, 0.65)' : 'rgba(45, 212, 191, 0.65)';
    ctx.beginPath();
    ctx.ellipse(end.x, end.y, 4.8, 2.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const jumpOffset = jumpProgress > 0 ? Math.sin(jumpProgress * Math.PI) * 15 : 0;
  const walkPhase = time * 0.017 + seed;
  const bob = isWalking
    ? Math.abs(Math.sin(walkPhase)) * -5
    : status === 'working'
      ? Math.sin(time * 0.015 + seed) * -1.4
      : Math.sin(time * 0.004 + seed) * -1.1;
  const squashX = isWalking ? 1 + Math.cos(walkPhase * 2) * 0.06 : 1;
  const squashY = isWalking ? 1 - Math.cos(walkPhase * 2) * 0.06 : 1;
  const stride = isWalking ? Math.sin(walkPhase) * 4.3 : 0;
  const x = p.x;
  const y = p.y;

  // Ground Aura / Selection / Approval Beacon
  if (isSelected || isBoss || status === 'waiting_approval') {
    const pulse = 1 + Math.sin(time * 0.007) * 0.1;
    ctx.save();
    ctx.strokeStyle = status === 'waiting_approval' ? '#f97316' : isBoss ? '#fbbf24' : '#2dd4bf';
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    ctx.ellipse(x, y + 1, 16 * pulse, 8 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle =
      status === 'waiting_approval'
        ? 'rgba(249, 115, 22, 0.16)'
        : isBoss
          ? 'rgba(251, 191, 36, 0.16)'
          : 'rgba(45, 212, 191, 0.16)';
    ctx.fill();
    ctx.restore();
  }

  // Soft 2.5D Contact Shadow
  const shScale = Math.max(0.65, 1 - jumpOffset / 36);
  ctx.fillStyle = 'rgba(16, 11, 8, 0.34)';
  ctx.beginPath();
  ctx.ellipse(x, y + 1, 12.5 * shScale, 6.2 * shScale, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(x, y - jumpOffset);
  ctx.scale(squashX, squashY);
  const by = Math.round(-31 + bob);

  // 1. Articulated Legs + Outlined Sneakers
  const drawLeg = (lx: number, ly: number) => {
    ctx.fillStyle = avatar.pants;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(lx, ly, 5.2, 11, 2.4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#25211e';
    ctx.beginPath();
    ctx.roundRect(lx - 0.8, ly + 8.2, 6.8, 4, 1.8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8f5ef';
    ctx.fillRect(lx, ly + 10.8, 5.2, 1.2);
  };
  drawLeg(-5.8, by + 19 + stride * 0.55);
  drawLeg(0.6, by + 19 - stride * 0.55);

  // 2. Cel-Shaded Outlined Torso + Collar + Highlight
  ctx.fillStyle = avatar.shirt;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.roundRect(-9, by + 6, 18, 14.8, 4.8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.beginPath();
  ctx.roundRect(-7.8, by + 7, 4.2, 12.5, 2.8);
  ctx.fill();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
  ctx.beginPath();
  ctx.roundRect(3, by + 7, 4.8, 12.5, 2.8);
  ctx.fill();
  ctx.fillStyle = avatar.accent;
  ctx.beginPath();
  ctx.roundRect(-1.7, by + 8, 3.4, 10.5, 1.4);
  ctx.fill();
  ctx.fillStyle = '#f8f5ef';
  ctx.beginPath();
  ctx.moveTo(-3.8, by + 6.3);
  ctx.lineTo(0, by + 9.8);
  ctx.lineTo(3.8, by + 6.3);
  ctx.closePath();
  ctx.fill();

  // 3. Articulated Arms + Hands
  const armSwing = isWalking
    ? -stride * 0.85
    : status === 'working'
      ? Math.sin(time * 0.032 + seed) * 2.6
      : 0;
  const drawArm = (ax: number, ay: number, sway: number) => {
    ctx.fillStyle = avatar.shirt;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(ax, ay + sway, 4.3, 10, 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = avatar.skin;
    ctx.beginPath();
    ctx.arc(ax + 2.1, ay + 10.6 + sway, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  };
  drawArm(-12.6, by + 7, armSwing);
  drawArm(8.3, by + 7, -armSwing);

  // 4. Held Handoff Folder OR Lounge Coffee Cup
  if (carryingItem) {
    const lower = carryingItem.toLowerCase();
    const isBug = lower.includes('bug') || lower.includes('fail');
    const isPatch = lower.includes('patch');
    const col = isBug ? '#ef4444' : isPatch ? '#10b981' : '#f59e0b';
    ctx.fillStyle = col;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(9, by + 6.5, 13.5, 10, 2.4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff9ee';
    ctx.fillRect(11.4, by + 9.6, 8.5, 2);
    ctx.fillRect(11.4, by + 13, 5.5, 1.6);
  } else if (!isWalking && status === 'idle' && targetZone === 'lounge' && !isBoss) {
    ctx.fillStyle = '#f7f1e8';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(9, by + 12.8, 5.2, 5.6, 1.4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#6f4e37';
    ctx.fillRect(9.8, by + 13.5, 3.6, 1.6);
  }

  // 5. Big Expressive Chibi Head
  ctx.fillStyle = avatar.skin;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.roundRect(-9, by - 11, 18, 17, 7);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(130, 68, 36, 0.14)';
  ctx.beginPath();
  ctx.roundRect(2.8, by - 8.5, 5.2, 13.2, 3.8);
  ctx.fill();

  // Expressive Blinking Face (front-facing SE/SW)
  if (facing === 'se' || facing === 'sw') {
    const ex = facing === 'se' ? 1.7 : -1.7;
    const blinking = (time + seed) % 3600 < 130;
    ctx.fillStyle = 'rgba(244, 114, 128, 0.34)';
    ctx.beginPath();
    ctx.ellipse(-4.9 + ex, by + 1.4, 2.2, 1.2, 0, 0, Math.PI * 2);
    ctx.ellipse(4.9 + ex, by + 1.4, 2.2, 1.2, 0, 0, Math.PI * 2);
    ctx.fill();

    if (blinking) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-5.2 + ex, by - 2);
      ctx.lineTo(-2.3 + ex, by - 2);
      ctx.moveTo(2.3 + ex, by - 2);
      ctx.lineTo(5.2 + ex, by - 2);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#1b1410';
      ctx.beginPath();
      ctx.ellipse(-3.6 + ex, by - 2.1, 1.75, 2.25, 0, 0, Math.PI * 2);
      ctx.ellipse(3.6 + ex, by - 2.1, 1.75, 2.25, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-4.1 + ex, by - 3, 0.72, 0, Math.PI * 2);
      ctx.arc(3.1 + ex, by - 3, 0.72, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = '#6c3e26';
    ctx.lineWidth = 1.25;
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (status === 'working') {
      ctx.moveTo(-1.7 + ex, by + 2.6);
      ctx.lineTo(1.7 + ex, by + 2.6);
    } else {
      ctx.arc(ex, by + 2, 2.1, 0.15 * Math.PI, 0.85 * Math.PI);
    }
    ctx.stroke();
  }

  // 6. Layered Outlined Hair + Shine Arc
  ctx.fillStyle = avatar.hair;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(-9.7, by - 13.6, 19.4, 7.6, 4.2);
  ctx.fill();
  ctx.stroke();
  if (avatar.hairStyle === 'bun') {
    ctx.beginPath();
    ctx.arc(0, by - 16, 4.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (avatar.hairStyle === 'bob' || avatar.hairStyle === 'curly') {
    ctx.beginPath();
    ctx.roundRect(-10.2, by - 9, 3.4, 11, 1.8);
    ctx.roundRect(6.8, by - 9, 3.4, 11, 1.8);
    ctx.fill();
    ctx.stroke();
  } else if (avatar.hairStyle === 'spiky') {
    ctx.beginPath();
    ctx.moveTo(-6.6, by - 12.5);
    ctx.lineTo(-4.2, by - 17.5);
    ctx.lineTo(-1.4, by - 13);
    ctx.lineTo(1.4, by - 18.5);
    ctx.lineTo(4, by - 13);
    ctx.lineTo(6.6, by - 16.8);
    ctx.lineTo(8, by - 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.beginPath();
  ctx.ellipse(-2.8, by - 10.8, 4.2, 1.2, -0.15, 0, Math.PI * 2);
  ctx.fill();

  // 7. Outlined Accessories
  if (avatar.accessory === 'glasses' && (facing === 'se' || facing === 'sw')) {
    const ex = facing === 'se' ? 1.7 : -1.7;
    ctx.strokeStyle = '#1b1410';
    ctx.lineWidth = 1.3;
    ctx.fillStyle = 'rgba(186, 230, 253, 0.25)';
    ctx.beginPath();
    ctx.roundRect(-6.2 + ex, by - 4.5, 5.2, 4.4, 1.6);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(1 + ex, by - 4.5, 5.2, 4.4, 1.6);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-1 + ex, by - 2.3);
    ctx.lineTo(1 + ex, by - 2.3);
    ctx.stroke();
  } else if (avatar.accessory === 'headphones') {
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, by - 7.2, 10, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
    ctx.fillStyle = '#fbbf24';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.roundRect(-11.2, by - 6.2, 3.4, 7, 1.6);
    ctx.roundRect(7.8, by - 6.2, 3.4, 7, 1.6);
    ctx.fill();
    ctx.stroke();
  } else if (avatar.accessory === 'cap') {
    ctx.fillStyle = avatar.accent;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(-9.2, by - 13.8, 18.4, 4.8, 2.8);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(1.8, by - 10.6, 9.5, 2.6, 1.3);
    ctx.fill();
    ctx.stroke();
  }

  // Boss Animated Golden Crown
  if (isBoss) {
    const cb = Math.sin(time * 0.006) * 1.2;
    ctx.fillStyle = '#fbbf24';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-5.8, by - 14.5 + cb);
    ctx.lineTo(-4.2, by - 20.2 + cb);
    ctx.lineTo(0, by - 17 + cb);
    ctx.lineTo(4.2, by - 20.2 + cb);
    ctx.lineTo(5.8, by - 14.5 + cb);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();

  if (params.skipOverlay) return;
  drawIsoCharacterOverlay(ctx, {
    id,
    name,
    gx,
    gy,
    status,
    speech,
    progress,
    jumpProgress,
    isWalking,
    isSelected,
    isBoss,
    time,
  });
}

export function drawIsoCharacterOverlay(
  ctx: CanvasRenderingContext2D,
  params: {
    id?: string;
    name: string;
    gx: number;
    gy: number;
    status: AgentProfile['status'];
    speech?: string;
    progress?: number;
    jumpProgress?: number;
    isWalking: boolean;
    isSelected: boolean;
    isBoss?: boolean;
    time: number;
  }
) {
  const {
    id = 'bot',
    name,
    gx,
    gy,
    status,
    speech,
    progress = 0,
    jumpProgress = 0,
    isWalking,
    isSelected,
    isBoss = false,
    time,
  } = params;

  const p = gridToIso(gx, gy, 0);
  const seed = (id.charCodeAt(0) * 173 + id.length * 41) % 3000;
  const jumpOffset = jumpProgress > 0 ? Math.sin(jumpProgress * Math.PI) * 15 : 0;
  const walkPhase = time * 0.017 + seed;
  const bob = isWalking
    ? Math.abs(Math.sin(walkPhase)) * -5
    : status === 'working'
      ? Math.sin(time * 0.015 + seed) * -1.4
      : Math.sin(time * 0.004 + seed) * -1.1;
  const by = Math.round(-31 + bob);
  const x = p.x;
  const y = p.y;

  // 8. Floating Emote / Progress Bar
  const headTop = y - jumpOffset + by - 15;
  const floatY = Math.sin(time * 0.008 + seed) * 2.4;
  if (status === 'waiting_approval' || status === 'blocked') {
    ctx.fillStyle = '#f97316';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x - 9.5, headTop - 21 + floatY, 19, 17, 5.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '800 11.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('!', x, headTop - 8.5 + floatY);
  } else if (status === 'working') {
    ctx.fillStyle = '#181310';
    ctx.strokeStyle = '#594a3f';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(x - 21, headTop - 15, 42, 7.5, 3.8);
    ctx.fill();
    ctx.stroke();
    const grad = ctx.createLinearGradient(x - 19, 0, x + 19, 0);
    grad.addColorStop(0, '#14b8a6');
    grad.addColorStop(1, '#34d399');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(x - 19.5, headTop - 13.6, Math.max(5, Math.round((39 * progress) / 100)), 4.7, 2.3);
    ctx.fill();
  } else if (status === 'thinking') {
    const dots = '•'.repeat((Math.floor(time / 280) % 3) + 1);
    ctx.fillStyle = '#fffdf9';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.roundRect(x - 13, headTop - 19 + floatY, 26, 14, 5.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = '800 10.5px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(dots, x, headTop - 8.5 + floatY);
  }

  // Speech Bubble (only active/selected)
  const showBubble =
    speech &&
    (isSelected ||
      status === 'working' ||
      status === 'handoff' ||
      status === 'meeting' ||
      status === 'waiting_approval' ||
      status === 'blocked');
  if (showBubble) {
    const txt = speech.length > 26 ? `${speech.slice(0, 25)}…` : speech;
    ctx.font = '700 10px "Space Grotesk", "Plus Jakarta Sans", sans-serif';
    const tw = Math.min(182, Math.max(76, ctx.measureText(txt).width + 16));
    const rx = Math.max(8, Math.min(ISO_WORLD_W - 8 - tw, x - tw / 2));
    const ry = Math.max(8, headTop - 40);
    ctx.fillStyle = '#fffbf2';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(rx, ry, tw, 21, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1d1612';
    ctx.textAlign = 'center';
    ctx.fillText(txt, rx + tw / 2, ry + 14);
  }

  // Clean Name Pill under feet (always visible on top of desks!)
  ctx.font = '700 9.5px "Space Grotesk", "Plus Jakarta Sans", sans-serif';
  const label = isBoss ? '👑 You (CEO)' : name;
  const nw = ctx.measureText(label).width + 14;
  ctx.fillStyle = isBoss ? '#f59e0b' : isSelected ? '#14b8a6' : 'rgba(24, 19, 16, 0.9)';
  ctx.strokeStyle = isBoss ? '#fef08a' : isSelected ? '#99f6e4' : 'rgba(90, 74, 62, 0.85)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(x - nw / 2, y + 6.5, nw, 15.5, 4.8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = isBoss || isSelected ? '#14100d' : '#f7f1e8';
  ctx.textAlign = 'center';
  ctx.fillText(label, x, y + 17.4);
}
