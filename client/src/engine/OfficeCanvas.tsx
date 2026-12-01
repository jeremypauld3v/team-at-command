import React, { useEffect, useRef, useState } from 'react';
import { Maximize2 } from 'lucide-react';
import type { AgentAvatar, AgentProfile, OfficeTheme } from '../../../shared/types';
import {
  getFacingFromDelta,
  GRID_COLS,
  GRID_ROWS,
  gridToIso,
  ISO_WORLD_H,
  ISO_WORLD_W,
  isoToGrid,
  type FacingDir,
  type GridPoint,
} from './isometric';
import {
  BOSS_CONF_SEAT,
  BOSS_DESK_SEAT,
  buildIsoWaypoints,
  getIsoTargetForAgent,
  ISO_CEO_ZONE,
  ISO_CONF_ZONE,
  ISO_DESKS,
} from './officeMap';
import {
  buildIsoFurnitureDrawables,
  drawIsoCharacter,
  drawIsoCharacterOverlay,
  drawIsoStudioFloorAndWalls,
  getThemePalette,
  type DepthDrawable,
} from './sprites';

interface OfficeCanvasProps {
  companyName: string;
  agents: AgentProfile[];
  pendingApprovals: number;
  completedStages?: number;
  shippedCount?: number;
  standupActive: boolean;
  selectedAgentId: string | null;
  onSelectAgent: (agentId: string) => void;
  onClickConference: () => void;
  onClickCeoDesk?: () => void;
}

interface SimActor {
  pos: GridPoint;
  waypoints: GridPoint[];
  targetKey: string;
  facing: FacingDir;
  dustT: number;
  sparkT: number;
  jump: number;
}

interface Particle {
  kind: 'dust' | 'code' | 'confetti';
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  size: number;
  color: string;
  sym?: string;
  rot: number;
  vr: number;
  life: number;
  maxLife: number;
}

interface Floater {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
}

const BOSS_AVATAR: AgentAvatar = {
  skin: '#f2c79d',
  hair: '#1d1612',
  shirt: '#27201b',
  pants: '#181a1f',
  accent: '#fbbf24',
  hairStyle: 'short',
  accessory: 'none',
};

function getAutoThemeFromClock(): OfficeTheme {
  const h = new Date().getHours();
  if (h >= 6 && h < 17) return 'daylight';
  if (h >= 17 && h < 19) return 'golden';
  return 'night';
}

function formatClockBadge(theme: OfficeTheme): string {
  const icon = theme === 'daylight' ? '☀' : theme === 'golden' ? '🌅' : '🌙';
  const time = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `${icon} ${time}`;
}

export const OfficeCanvas: React.FC<OfficeCanvasProps> = ({
  companyName,
  agents,
  pendingApprovals,
  completedStages = 0,
  shippedCount = 0,
  standupActive,
  selectedAgentId,
  onSelectAgent,
  onClickConference,
  onClickCeoDesk,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const actorsRef = useRef<Map<string, SimActor>>(new Map());
  const bossRef = useRef<SimActor>({
    pos: { ...BOSS_DESK_SEAT },
    waypoints: [],
    targetKey: 'desk',
    facing: 'sw',
    dustT: 0,
    sparkT: 0,
    jump: 0,
  });
  const particlesRef = useRef<Particle[]>([]);
  const floatersRef = useRef<Floater[]>([]);
  const prevCompletedRef = useRef(completedStages);
  const prevShippedRef = useRef(shippedCount);

  const [theme, setTheme] = useState<OfficeTheme>(() => getAutoThemeFromClock());
  const [clockLabel, setClockLabel] = useState<string>(() =>
    formatClockBadge(getAutoThemeFromClock())
  );
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  zoomRef.current = zoom;
  panRef.current = pan;

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    active: boolean;
    startDist: number;
    startMidX: number;
    startMidY: number;
    startZoom: number;
    startPanX: number;
    startPanY: number;
  }>({
    active: false,
    startDist: 0,
    startMidX: 0,
    startMidY: 0,
    startZoom: 1,
    startPanX: 0,
    startPanY: 0,
  });
  const lastTapRef = useRef(0);
  const dragRef = useRef({
    active: false,
    moved: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  // Automatically sync office lighting to local clock (Daylight / Golden Hour / Night)
  useEffect(() => {
    const syncClock = () => {
      const next = getAutoThemeFromClock();
      setTheme(next);
      setClockLabel(formatClockBadge(next));
    };
    const timer = window.setInterval(syncClock, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const propsRef = useRef({
    companyName,
    agents,
    pendingApprovals,
    completedStages,
    shippedCount,
    standupActive,
    selectedAgentId,
    theme,
  });
  propsRef.current = {
    companyName,
    agents,
    pendingApprovals,
    completedStages,
    shippedCount,
    standupActive,
    selectedAgentId,
    theme,
  };

  const spawnConfetti = (gx: number, gy: number, count = 24) => {
    const p = gridToIso(gx, gy, 34);
    const cols = ['#fbbf24', '#34d399', '#2dd4bf', '#f97316', '#f472b6', '#ffffff'];
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 28 + Math.random() * 64;
      particlesRef.current.push({
        kind: 'confetti',
        x: p.x,
        y: p.y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 46,
        g: 120,
        size: 3 + Math.random() * 2.5,
        color: cols[i % cols.length],
        rot: Math.random() * 6,
        vr: (Math.random() - 0.5) * 10,
        life: 1.1 + Math.random() * 0.5,
        maxLife: 1.6,
      });
    }
  };

  const spawnFloat = (gx: number, gy: number, text: string, color = '#34d399') => {
    const p = gridToIso(gx, gy, 44);
    floatersRef.current.push({ x: p.x, y: p.y, vy: -25, text, color, life: 1.5 });
  };

  // Trigger subtle celebration confetti when stages or projects complete
  useEffect(() => {
    if (completedStages > prevCompletedRef.current) {
      const active = agents.find((a) => a.status !== 'idle') ?? agents[0];
      const ac = active ? actorsRef.current.get(active.id) : null;
      if (ac) {
        ac.jump = 1;
        spawnFloat(ac.pos.gx, ac.pos.gy, '✓ Stage Done', '#34d399');
        spawnConfetti(ac.pos.gx, ac.pos.gy, 16);
      }
    }
    prevCompletedRef.current = completedStages;
  }, [completedStages, agents]);

  useEffect(() => {
    if (shippedCount > prevShippedRef.current) {
      bossRef.current.jump = 1;
      spawnConfetti(BOSS_DESK_SEAT.gx, BOSS_DESK_SEAT.gy, 34);
      spawnFloat(BOSS_DESK_SEAT.gx, BOSS_DESK_SEAT.gy, '✓ Project Shipped!', '#34d399');
    }
    prevShippedRef.current = shippedCount;
  }, [shippedCount]);

  // Sync isometric waypoints for AI agents + Boss Avatar
  useEffect(() => {
    const map = actorsRef.current;
    const ids = new Set(agents.map((a) => a.id));
    for (const id of map.keys()) {
      if (!ids.has(id)) map.delete(id);
    }

    agents.forEach((agent, idx) => {
      const isHandoff = agent.status === 'handoff';
      const goal = getIsoTargetForAgent(agent.targetZone, idx, isHandoff);
      const key = `${agent.targetZone}:${isHandoff}:${goal.gx},${goal.gy}`;
      const existing = map.get(agent.id);
      if (!existing) {
        const start = getIsoTargetForAgent(agent.currentZone, idx, false);
        map.set(agent.id, {
          pos: { ...start },
          waypoints: buildIsoWaypoints(start, goal),
          targetKey: key,
          facing: 'se',
          dustT: 0,
          sparkT: 0,
          jump: 0,
        });
      } else if (existing.targetKey !== key) {
        existing.waypoints = buildIsoWaypoints(existing.pos, goal);
        existing.targetKey = key;
      }
    });

    const bossGoal = standupActive ? BOSS_CONF_SEAT : BOSS_DESK_SEAT;
    const bossKey = standupActive ? 'conf' : 'desk';
    if (bossRef.current.targetKey !== bossKey) {
      bossRef.current.waypoints = buildIsoWaypoints(bossRef.current.pos, bossGoal);
      bossRef.current.targetKey = bossKey;
    }
  }, [agents, standupActive]);

  // 60fps Depth-Sorted Cel-Shaded 2.5D Isometric Render Loop + Particle Engine
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const spawnDust = (gx: number, gy: number) => {
      const pt = gridToIso(gx, gy, 1);
      particlesRef.current.push({
        kind: 'dust',
        x: pt.x + (Math.random() - 0.5) * 8,
        y: pt.y + (Math.random() - 0.5) * 4,
        vx: (Math.random() - 0.5) * 10,
        vy: -8 - Math.random() * 8,
        g: 0,
        size: 2.6 + Math.random() * 2,
        color: 'rgba(247, 238, 222, 0.55)',
        rot: 0,
        vr: 0,
        life: 0.44,
        maxLife: 0.44,
      });
    };

    const spawnCodeSpark = (gx: number, gy: number) => {
      const pt = gridToIso(gx, gy, 24);
      const syms = ['</>', '{}', '=>', '01', '✓'];
      particlesRef.current.push({
        kind: 'code',
        x: pt.x + (Math.random() - 0.5) * 14,
        y: pt.y,
        vx: (Math.random() - 0.5) * 8,
        vy: -18 - Math.random() * 12,
        g: 0,
        size: 9.5,
        sym: syms[Math.floor(Math.random() * syms.length)],
        color: Math.random() > 0.5 ? '#5eead4' : '#fde047',
        rot: 0,
        vr: 0,
        life: 0.85,
        maxLife: 0.85,
      });
    };

    const stepActor = (actor: SimActor, dt: number, speed: number): boolean => {
      if (actor.jump > 0) actor.jump = Math.max(0, actor.jump - dt * 2.2);
      if (!Number.isFinite(actor.pos.gx) || !Number.isFinite(actor.pos.gy)) {
        actor.pos = { gx: 3.3, gy: 9.8 };
        actor.waypoints = [];
      }
      if (!actor.waypoints.length) return false;
      const next = actor.waypoints[0];
      const dx = next.gx - actor.pos.gx;
      const dy = next.gy - actor.pos.gy;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.001 || dist <= speed * dt) {
        actor.pos.gx = Math.max(0.65, Math.min(GRID_COLS - 0.65, next.gx));
        actor.pos.gy = Math.max(0.65, Math.min(GRID_ROWS - 0.65, next.gy));
        actor.waypoints.shift();
        return actor.waypoints.length > 0;
      }
      actor.dustT -= dt;
      if (actor.dustT <= 0) {
        spawnDust(actor.pos.gx, actor.pos.gy);
        actor.dustT = 0.17;
      }
      actor.pos.gx = Math.max(
        0.65,
        Math.min(GRID_COLS - 0.65, actor.pos.gx + (dx / dist) * speed * dt)
      );
      actor.pos.gy = Math.max(
        0.65,
        Math.min(GRID_ROWS - 0.65, actor.pos.gy + (dy / dist) * speed * dt)
      );
      actor.facing = getFacingFromDelta(dx, dy);
      return true;
    };

    const render = (now: number) => {
      const dt = Math.max(0.001, Math.min(0.05, (now - lastTime) / 1000));
      lastTime = now;

      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (canvas && container) {
        const dpr = Math.min(3, window.devicePixelRatio || 1);
        const w = Math.max(200, container.clientWidth);
        const h = Math.max(110, container.clientHeight);
        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          const p = propsRef.current;
          const pal = getThemePalette(p.theme);

          ctx.save();
          ctx.scale(dpr, dpr);

          // Studio vignette backdrop
          const bg = ctx.createLinearGradient(0, 0, 0, h);
          bg.addColorStop(0, pal.backdropTop);
          bg.addColorStop(1, pal.backdropBottom);
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, w, h);

          // Subtle twinkling stars at night
          if (pal.isNight) {
            ctx.fillStyle = 'rgba(255, 248, 220, 0.45)';
            for (let i = 0; i < 22; i++) {
              const sx = (i * 97) % w;
              const sy = (i * 53) % (h * 0.55);
              ctx.globalAlpha = (0.4 + 0.6 * Math.abs(Math.sin(now * 0.002 + i))) * 0.55;
              ctx.fillRect(sx, sy, 2, 2);
            }
            ctx.globalAlpha = 1;
          }

          const baseScale = Math.min(w / ISO_WORLD_W, h / ISO_WORLD_H);
          const scale = baseScale * zoom;
          const ox = (w - ISO_WORLD_W * scale) / 2 + pan.x;
          const oy = (h - ISO_WORLD_H * scale) / 2 + pan.y;

          ctx.translate(ox, oy);
          ctx.scale(scale, scale);

          // 1. Floor, Walls, Living Windows, Kanban Wall & Trophy Shelf
          drawIsoStudioFloorAndWalls(
            ctx,
            p.companyName,
            p.theme,
            p.standupActive,
            now,
            p.completedStages,
            p.shippedCount
          );

          // 2. Collect Furniture + Chairs + Server Rack + Boss + AI Agents
          const drawables: DepthDrawable[] = buildIsoFurnitureDrawables(
            p.agents,
            p.pendingApprovals,
            p.theme,
            now
          );
          const overlays: Array<() => void> = [];

          const bossWalking = stepActor(bossRef.current, dt, 3.2);
          const bp = bossRef.current.pos;
          drawables.push({
            depth: bp.gx + bp.gy + 0.16,
            draw: (c) =>
              drawIsoCharacter(c, {
                id: 'boss',
                name: 'You',
                avatar: BOSS_AVATAR,
                gx: bp.gx,
                gy: bp.gy,
                waypoints: bossRef.current.waypoints,
                facing: bossWalking ? bossRef.current.facing : 'sw',
                status: p.standupActive ? 'meeting' : 'idle',
                jumpProgress: bossRef.current.jump,
                isWalking: bossWalking,
                isSelected: false,
                isBoss: true,
                skipOverlay: true,
                time: now,
              }),
          });
          overlays.push(() =>
            drawIsoCharacterOverlay(ctx, {
              id: 'boss',
              name: 'You',
              gx: bp.gx,
              gy: bp.gy,
              status: p.standupActive ? 'meeting' : 'idle',
              jumpProgress: bossRef.current.jump,
              isWalking: bossWalking,
              isSelected: false,
              isBoss: true,
              time: now,
            })
          );

          for (const agent of p.agents) {
            const actor = actorsRef.current.get(agent.id);
            if (!actor) continue;
            const walking = stepActor(actor, dt, 3.4);
            if (agent.status === 'working') {
              actor.sparkT -= dt;
              if (actor.sparkT <= 0) {
                const desk = ISO_DESKS.find((d) => d.zone === agent.deskZone);
                if (desk) spawnCodeSpark(desk.gx + 0.72, desk.gy + 0.24);
                actor.sparkT = 0.55 + Math.random() * 0.4;
              }
            }
            const ap = actor.pos;
            drawables.push({
              depth: ap.gx + ap.gy + 0.16,
              draw: (c) =>
                drawIsoCharacter(c, {
                  id: agent.id,
                  name: agent.name,
                  avatar: agent.avatar,
                  gx: ap.gx,
                  gy: ap.gy,
                  waypoints: actor.waypoints,
                  facing: walking ? actor.facing : agent.status === 'working' ? 'ne' : 'se',
                  status: agent.status,
                  targetZone: agent.targetZone,
                  speech: agent.speech,
                  carryingItem: agent.carryingItem,
                  progress: agent.progress,
                  jumpProgress: actor.jump,
                  isWalking: walking,
                  isSelected: agent.id === p.selectedAgentId,
                  skipOverlay: true,
                  time: now,
                }),
            });
            overlays.push(() =>
              drawIsoCharacterOverlay(ctx, {
                id: agent.id,
                name: agent.name,
                gx: ap.gx,
                gy: ap.gy,
                status: agent.status,
                speech: agent.speech,
                progress: agent.progress,
                jumpProgress: actor.jump,
                isWalking: walking,
                isSelected: agent.id === p.selectedAgentId,
                time: now,
              })
            );
          }

          drawables.sort((a, b) => a.depth - b.depth);
          for (const item of drawables) {
            item.draw(ctx);
          }

          // 2.5 Character Name Pills, Progress Bars & Speech Bubbles (always above desks!)
          for (const drawOverlay of overlays) {
            drawOverlay();
          }

          // 3. Particles (Dust, Code Sparks, Confetti)
          const pts = particlesRef.current;
          for (let i = pts.length - 1; i >= 0; i--) {
            const pt = pts[i];
            pt.life -= dt;
            if (pt.life <= 0) {
              pts.splice(i, 1);
              continue;
            }
            pt.x += pt.vx * dt;
            pt.y += pt.vy * dt;
            pt.vy += pt.g * dt;
            const alpha = Math.min(1, pt.life / pt.maxLife);
            ctx.save();
            ctx.globalAlpha = alpha;
            if (pt.kind === 'dust') {
              ctx.fillStyle = pt.color;
              ctx.beginPath();
              ctx.arc(pt.x, pt.y, pt.size * (1.2 - alpha * 0.4), 0, Math.PI * 2);
              ctx.fill();
            } else if (pt.kind === 'code') {
              ctx.fillStyle = pt.color;
              ctx.font = '800 9.5px "JetBrains Mono", monospace';
              ctx.textAlign = 'center';
              ctx.fillText(pt.sym ?? '</>', pt.x, pt.y);
            } else {
              ctx.translate(pt.x, pt.y);
              pt.rot += pt.vr * dt;
              ctx.rotate(pt.rot);
              ctx.fillStyle = pt.color;
              ctx.fillRect(-pt.size / 2, -pt.size / 2, pt.size, pt.size * 0.65);
            }
            ctx.restore();
          }

          // 4. Floating Status Popups
          const fls = floatersRef.current;
          for (let i = fls.length - 1; i >= 0; i--) {
            const fl = fls[i];
            fl.life -= dt;
            if (fl.life <= 0) {
              fls.splice(i, 1);
              continue;
            }
            fl.y += fl.vy * dt;
            ctx.save();
            ctx.globalAlpha = Math.min(1, fl.life * 1.4);
            ctx.font = '800 12px "Space Grotesk", "Plus Jakarta Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.strokeStyle = '#14100d';
            ctx.lineWidth = 3.5;
            ctx.strokeText(fl.text, fl.x, fl.y);
            ctx.fillStyle = fl.color;
            ctx.fillText(fl.text, fl.x, fl.y);
            ctx.restore();
          }

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [zoom, pan]);

  const clientToWorld = (clientX: number, clientY: number) => {
    const container = containerRef.current;
    if (!container) return null;
    const rect = container.getBoundingClientRect();
    const baseScale = Math.min(rect.width / ISO_WORLD_W, rect.height / ISO_WORLD_H);
    const scale = baseScale * zoom;
    const ox = (rect.width - ISO_WORLD_W * scale) / 2 + pan.x;
    const oy = (rect.height - ISO_WORLD_H * scale) / 2 + pan.y;
    return {
      x: (clientX - rect.left - ox) / scale,
      y: (clientY - rect.top - oy) / scale,
    };
  };

  const clampZoom = (z: number) => Math.max(0.65, Math.min(2.4, z));

  const beginPinchIfTwo = () => {
    const pts = Array.from(pointersRef.current.values());
    if (pts.length !== 2) return;
    const dist = Math.max(12, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
    pinchRef.current = {
      active: true,
      startDist: dist,
      startMidX: (pts[0].x + pts[1].x) / 2,
      startMidY: (pts[0].y + pts[1].y) / 2,
      startZoom: zoomRef.current,
      startPanX: panRef.current.x,
      startPanY: panRef.current.y,
    };
    dragRef.current.active = false;
    dragRef.current.moved = true;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic events
    }
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      beginPinchIfTwo();
      return;
    }

    if (pointersRef.current.size === 1) {
      pinchRef.current.active = false;
      dragRef.current = {
        active: true,
        moved: false,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        origX: panRef.current.x,
        origY: panRef.current.y,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchRef.current.active) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.max(12, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const nextZoom = clampZoom(pinchRef.current.startZoom * (dist / pinchRef.current.startDist));
      const ratio = nextZoom / pinchRef.current.startZoom;
      const rect = containerRef.current?.getBoundingClientRect();
      const cx = rect ? rect.left + rect.width / 2 : midX;
      const cy = rect ? rect.top + rect.height / 2 : midY;
      const nextPanX = midX - cx - (pinchRef.current.startMidX - cx - pinchRef.current.startPanX) * ratio;
      const nextPanY = midY - cy - (pinchRef.current.startMidY - cy - pinchRef.current.startPanY) * ratio;
      setZoom(Number(nextZoom.toFixed(3)));
      setPan({ x: nextPanX, y: nextPanY });
      return;
    }

    if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 5) {
      dragRef.current.moved = true;
      setPan({ x: dragRef.current.origX + dx, y: dragRef.current.origY + dy });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(e.pointerId);

    if (pinchRef.current.active) {
      if (pointersRef.current.size < 2) {
        pinchRef.current.active = false;
      }
      if (pointersRef.current.size === 1) {
        const [remId, remPt] = Array.from(pointersRef.current.entries())[0];
        dragRef.current = {
          active: true,
          moved: true,
          pointerId: remId,
          startX: remPt.x,
          startY: remPt.y,
          origX: panRef.current.x,
          origY: panRef.current.y,
        };
      }
      return;
    }

    const wasTap = dragRef.current.active && !dragRef.current.moved && dragRef.current.pointerId === e.pointerId;
    dragRef.current.active = false;
    if (!wasTap) return;

    const pt = clientToWorld(e.clientX, e.clientY);
    if (!pt) return;

    let closestId: string | null = null;
    let bestDist = 34;
    for (const agent of agents) {
      const actor = actorsRef.current.get(agent.id);
      if (!actor) continue;
      const sp = gridToIso(actor.pos.gx, actor.pos.gy, 18);
      const d = Math.hypot(pt.x - sp.x, pt.y - sp.y);
      if (d < bestDist) {
        bestDist = d;
        closestId = agent.id;
      }
    }
    if (closestId) {
      onSelectAgent(closestId);
      return;
    }

    const gp = isoToGrid(pt.x, pt.y);
    if (
      gp.gx >= ISO_CONF_ZONE.gx &&
      gp.gx <= ISO_CONF_ZONE.gx + ISO_CONF_ZONE.gw &&
      gp.gy >= ISO_CONF_ZONE.gy &&
      gp.gy <= ISO_CONF_ZONE.gy + ISO_CONF_ZONE.gh
    ) {
      onClickConference();
      return;
    }
    if (
      onClickCeoDesk &&
      gp.gx >= ISO_CEO_ZONE.gx &&
      gp.gx <= ISO_CEO_ZONE.gx + ISO_CEO_ZONE.gw &&
      gp.gy >= ISO_CEO_ZONE.gy &&
      gp.gy <= ISO_CEO_ZONE.gy + ISO_CEO_ZONE.gh
    ) {
      onClickCeoDesk();
      return;
    }

    // Double-tap empty office floor to smoothly reset zoom & pan
    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      lastTapRef.current = 0;
    } else {
      lastTapRef.current = now;
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    const prevZoom = zoomRef.current;
    const nextZoom = clampZoom(prevZoom * factor);
    const ratio = nextZoom / prevZoom;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const nextPanX = e.clientX - cx - (e.clientX - cx - panRef.current.x) * ratio;
    const nextPanY = e.clientY - cy - (e.clientY - cy - panRef.current.y) * ratio;
    setZoom(Number(nextZoom.toFixed(3)));
    setPan({ x: nextPanX, y: nextPanY });
  };

  const isCameraMoved =
    Math.abs(zoom - 1) > 0.03 || Math.abs(pan.x) > 6 || Math.abs(pan.y) > 6;

  return (
    <div className="office-canvas-shell" ref={containerRef}>
      <canvas
        ref={canvasRef}
        className="office-canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={(e) => {
          pointersRef.current.delete(e.pointerId);
          if (pointersRef.current.size < 2) pinchRef.current.active = false;
          dragRef.current.active = false;
        }}
        onWheel={handleWheel}
      />
      <div className="canvas-clock-pill" title="Office lighting updates automatically with your local time">
        {clockLabel}
      </div>
      {isCameraMoved && (
        <div className="canvas-hud">
          <button
            type="button"
            className="hud-btn"
            title="Reset camera view"
            aria-label="Reset camera view"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
          >
            <Maximize2 size={14} />
          </button>
        </div>
      )}
    </div>
  );
};
