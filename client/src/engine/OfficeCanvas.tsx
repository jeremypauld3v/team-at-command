import React, { useEffect, useRef, useState } from 'react';
import {
  Briefcase,
  Check,
  ChevronDown,
  Code2,
  Maximize2,
  Megaphone,
  Users,
} from 'lucide-react';
import type {
  AgentAvatar,
  AgentProfile,
  BlueprintId,
  OfficeTheme,
  WeatherMode,
} from '../../../shared/types';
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
  ISO_CHAT_PAIRS,
  ISO_COFFEE_SPOTS,
  ISO_CONF_ZONE,
  ISO_DESKS,
  ISO_GYM_SPOTS,
  ISO_LOUNGE_SPOTS,
  ISO_NAP_SPOTS,
} from './officeMap';
import {
  drawDynamicStudioLighting,
  drawExteriorSkyWeather,
  drawPixelCharacter,
  drawPixelCharacterOverlay,
  drawWeatherAtmosphere,
  type IdlePose,
} from './pixelActors';
import {
  buildIsoFurnitureDrawables,
  drawIsoStudioFloorAndWalls,
  getThemePalette,
  type DepthDrawable,
  type ResolvedWeather,
} from './sprites';

interface OfficeCanvasProps {
  companyName: string;
  blueprintId?: BlueprintId;
  onSwitchBlueprint?: (bp: BlueprintId) => void;
  transitionLabel?: string | null;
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

interface IdleAgentPlan {
  pose: IdlePose;
  spotId: string;
  goal: GridPoint;
  facing: FacingDir;
  until: number;
  partnerId?: string;
  chatLines?: [string, string];
  isInitiator?: boolean;
  startedAt: number;
  soloBubble?: string;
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

const WEATHER_ORDER: WeatherMode[] = ['auto', 'rain', 'storm', 'snow', 'sakura', 'clear'];

const ZERO_TOKEN_BANTER: Array<[string, string]> = [
  ['Kape muna tayo! ☕', 'G! Bagong grind yung beans'],
  ['Solid yung huling ship! 🚀', 'Zero bugs sa QA kanina!'],
  ['Idlip muna ko after nito 😴', 'Bukas pa naman yung Nap Pod!'],
  ['1 set pa tayo sa gym? 💪', 'Haha tara pampagising!'],
  ['Ang linis ng UI layout!', 'Pixel-perfect na yung spacing'],
  ['Ready na ko sa next command!', 'Ako rin, naka-warm up na ⚡'],
  ['Sarap tumambay sa lounge!', 'Cozy vibes habang idle tayo'],
  ['kumusta workout mo? 🏋️', '20 curls! Tanggal antok haha'],
];

const WEATHER_BANTER: Record<ResolvedWeather, Array<[string, string]>> = {
  rain: [
    ['Ang cozy ng ulan sa labas 🌧️', 'Best time mag-espresso ☕'],
    ['Rinig mo yung ulan? Relaxing!', 'Sarap mag-code pag ganito!'],
  ],
  storm: [
    ['Lakas ng kulog sa labas ⛈️', 'Buti warm dito sa studio!'],
    ['Cozy storm night vibes!', 'Timpla pa tayo ng hot brew ☕'],
  ],
  snow: [
    ['Snowing sa labas! ❄️', 'Hot latte weather na talaga!'],
    ['Ang ganda ng snow sa bintana', 'Parang winter retreat studio!'],
  ],
  sakura: [
    ['Daming sakura petals 🌸', 'Spring breeze vibes sa office!'],
    ['Ang ganda ng kulay sa labas 🌸', 'Nakaka-inspire mag-design!'],
  ],
  clear: [
    ['Presko ng hangin sa labas ✨', 'Good energy buong team!'],
  ],
};

function getDefaultZoom(): number {
  if (typeof window !== 'undefined' && window.innerWidth < 640 && window.innerHeight > window.innerWidth) {
    return 1.18;
  }
  return 1;
}

function getAutoThemeFromClock(): OfficeTheme {
  const h = new Date().getHours();
  if (h >= 6 && h < 17) return 'daylight';
  if (h >= 17 && h < 19) return 'golden';
  return 'night';
}

function resolveWeather(mode: WeatherMode, theme: OfficeTheme, tickMin: number): ResolvedWeather {
  if (mode !== 'auto') return mode;
  const slot = tickMin % 5;
  if (theme === 'night') {
    return slot === 0 || slot === 1 ? 'rain' : slot === 2 ? 'clear' : slot === 3 ? 'storm' : 'snow';
  }
  if (theme === 'golden') {
    return slot % 2 === 0 ? 'sakura' : 'rain';
  }
  return slot === 0 ? 'clear' : slot === 1 ? 'rain' : slot === 2 ? 'sakura' : 'clear';
}

function formatWeatherBadge(resolved: ResolvedWeather): string {
  const map: Record<ResolvedWeather, string> = {
    clear: '☀️ Clear',
    rain: '🌧️ Rain',
    storm: '⛈️ Storm',
    snow: '❄️ Snow',
    sakura: '🌸 Sakura',
  };
  return map[resolved];
}

function formatClockOnly(theme: OfficeTheme): string {
  const icon = theme === 'daylight' ? '☀' : theme === 'golden' ? '🌅' : '🌙';
  const time = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const label = theme === 'daylight' ? 'Daylight' : theme === 'golden' ? 'Golden Hour' : 'Night';
  return `${icon} ${time} · ${label}`;
}

const BLUEPRINT_OPTIONS: Array<{
  id: BlueprintId;
  label: string;
  short: string;
  sub: string;
}> = [
  { id: 'software-dev', label: 'Dev Studio', short: 'Dev Studio', sub: '6 Specialists · Full-Stack & QA' },
  { id: 'marketing-agency', label: 'Creative Agency', short: 'Agency', sub: 'Growth, Copy & Brand Studio' },
  { id: 'custom', label: 'Custom Studio', short: 'Custom', sub: 'Build Your Custom Roster' },
];

export const OfficeCanvas: React.FC<OfficeCanvasProps> = ({
  companyName,
  blueprintId = 'software-dev',
  onSwitchBlueprint,
  transitionLabel = null,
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
  const idlePlansRef = useRef<Map<string, IdleAgentPlan>>(new Map());
  const seededRosterKeyRef = useRef<string>('');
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
  const [clockLabel, setClockLabel] = useState<string>(() => formatClockOnly(getAutoThemeFromClock()));
  const [weatherMode, setWeatherMode] = useState<WeatherMode>(() => {
    try {
      const saved = localStorage.getItem('tac_weather_mode') as WeatherMode | null;
      if (saved && WEATHER_ORDER.includes(saved)) return saved;
    } catch {
      // ignore storage errors
    }
    return 'auto';
  });
  const [weatherTick, setWeatherTick] = useState<number>(() => Math.floor(Date.now() / 180000));
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const resolvedWeather = resolveWeather(weatherMode, theme, weatherTick);

  const [zoom, setZoom] = useState(() => getDefaultZoom());
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const zoomRef = useRef(zoom);
  const panRef = useRef({ x: 0, y: 0 });
  zoomRef.current = zoom;
  panRef.current = pan;

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef({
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

  // Sync clock & automatic cozy weather rotation
  useEffect(() => {
    const syncClock = () => {
      const next = getAutoThemeFromClock();
      setTheme(next);
      setClockLabel(formatClockOnly(next));
      setWeatherTick(Math.floor(Date.now() / 180000));
    };
    const timer = window.setInterval(syncClock, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const handleCycleWeather = () => {
    const idx = WEATHER_ORDER.indexOf(weatherMode);
    const next = WEATHER_ORDER[(idx + 1) % WEATHER_ORDER.length];
    setWeatherMode(next);
    try {
      localStorage.setItem('tac_weather_mode', next);
    } catch {
      // ignore
    }
  };

  const propsRef = useRef({
    companyName,
    agents,
    pendingApprovals,
    completedStages,
    shippedCount,
    standupActive,
    selectedAgentId,
    theme,
    resolvedWeather,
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
    resolvedWeather,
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

  // Sync real task waypoints & clear idle plans immediately if an agent starts working
  useEffect(() => {
    const map = actorsRef.current;
    const idleMap = idlePlansRef.current;
    const ids = new Set(agents.map((a) => a.id));
    for (const id of map.keys()) {
      if (!ids.has(id)) {
        map.delete(id);
        idleMap.delete(id);
      }
    }

    // Seed cozy zero-token life right when a studio roster loads so the office feels alive immediately!
    const rosterKey = `${blueprintId}:${agents.map((a) => a.id).join(',')}`;
    const now = performance.now();
    if (seededRosterKeyRef.current !== rosterKey && agents.length > 0 && !standupActive) {
      seededRosterKeyRef.current = rosterKey;
      idleMap.clear();
      const idleAgents = agents.filter((a) => a.status === 'idle' && !a.carryingItem);
      const pairLines = WEATHER_BANTER[resolvedWeather]?.[0] ?? ZERO_TOKEN_BANTER[0];

      if (idleAgents.length >= 2) {
        const pairSpot = ISO_CHAT_PAIRS[0];
        idleMap.set(idleAgents[0].id, {
          pose: 'chat',
          spotId: `${pairSpot.id}-a`,
          goal: pairSpot.a,
          facing: pairSpot.facingA,
          until: now + 11000,
          partnerId: idleAgents[1].id,
          chatLines: pairLines,
          isInitiator: true,
          startedAt: now,
        });
        idleMap.set(idleAgents[1].id, {
          pose: 'chat',
          spotId: `${pairSpot.id}-b`,
          goal: pairSpot.b,
          facing: pairSpot.facingB,
          until: now + 11000,
          partnerId: idleAgents[0].id,
          chatLines: pairLines,
          isInitiator: false,
          startedAt: now,
        });
      }
      if (idleAgents[2]) {
        const cSpot = ISO_COFFEE_SPOTS[0];
        idleMap.set(idleAgents[2].id, {
          pose: 'coffee',
          spotId: cSpot.id,
          goal: cSpot.pos,
          facing: cSpot.facing,
          until: now + 13500,
          startedAt: now,
          soloBubble: 'Fresh espresso ☕',
        });
      }
      if (idleAgents[3]) {
        const nSpot = ISO_NAP_SPOTS[0];
        idleMap.set(idleAgents[3].id, {
          pose: 'sleep',
          spotId: nSpot.id,
          goal: nSpot.pos,
          facing: nSpot.facing,
          until: now + 16000,
          startedAt: now,
        });
      }
      if (idleAgents[4]) {
        const gSpot = ISO_GYM_SPOTS[0];
        idleMap.set(idleAgents[4].id, {
          pose: gSpot.kind as IdlePose,
          spotId: gSpot.id,
          goal: gSpot.pos,
          facing: gSpot.facing,
          until: now + 14500,
          startedAt: now,
        });
      }
      if (idleAgents[5]) {
        const wSpot = ISO_GYM_SPOTS[1];
        idleMap.set(idleAgents[5].id, {
          pose: wSpot.kind as IdlePose,
          spotId: wSpot.id,
          goal: wSpot.pos,
          facing: wSpot.facing,
          until: now + 15000,
          startedAt: now,
          soloBubble: 'Quick set 💪',
        });
      }

      // Snap initial seeded positions cleanly on studio switch so everyone starts in their lively zone!
      agents.forEach((agent, idx) => {
        const plan = idleMap.get(agent.id);
        const startPos = plan ? plan.goal : getIsoTargetForAgent(agent.currentZone, idx, false);
        map.set(agent.id, {
          pos: { ...startPos },
          waypoints: [],
          targetKey: plan ? `idle:${plan.spotId}` : `${agent.targetZone}:false:${startPos.gx},${startPos.gy}`,
          facing: plan ? plan.facing : 'se',
          dustT: 0,
          sparkT: 0,
          jump: 0,
        });
      });
    }

    agents.forEach((agent, idx) => {
      const isIdle = agent.status === 'idle' && !standupActive && !agent.carryingItem;
      if (!isIdle) {
        const oldPlan = idleMap.get(agent.id);
        if (oldPlan) {
          if (oldPlan.partnerId) idleMap.delete(oldPlan.partnerId);
          idleMap.delete(agent.id);
        }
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
      } else if (!map.has(agent.id)) {
        const start = ISO_LOUNGE_SPOTS[idx % ISO_LOUNGE_SPOTS.length];
        map.set(agent.id, {
          pos: { ...start },
          waypoints: [],
          targetKey: `lounge:${idx}`,
          facing: 'se',
          dustT: 0,
          sparkT: 0,
          jump: 0,
        });
      }
    });

    const bossGoal = standupActive ? BOSS_CONF_SEAT : BOSS_DESK_SEAT;
    const bossKey = standupActive ? 'conf' : 'desk';
    if (bossRef.current.targetKey !== bossKey) {
      bossRef.current.waypoints = buildIsoWaypoints(bossRef.current.pos, bossGoal);
      bossRef.current.targetKey = bossKey;
    }
  }, [agents, standupActive, blueprintId, resolvedWeather]);

  // 100% Zero-Token Autonomous Idle Life Director (runs purely client-side every 2.2s)
  useEffect(() => {
    const director = window.setInterval(() => {
      const p = propsRef.current;
      if (p.standupActive) {
        idlePlansRef.current.clear();
        return;
      }

      const now = performance.now();
      const idleMap = idlePlansRef.current;
      const actorMap = actorsRef.current;

      // Expire finished idle plans
      for (const [aid, plan] of idleMap.entries()) {
        if (now >= plan.until) {
          if (plan.partnerId) idleMap.delete(plan.partnerId);
          idleMap.delete(aid);
        }
      }

      const freeIdle = p.agents.filter(
        (a) => a.status === 'idle' && !a.carryingItem && !idleMap.has(a.id)
      );
      if (freeIdle.length === 0) return;

      const usedSpots = new Set<string>();
      for (const pl of idleMap.values()) {
        usedSpots.add(pl.spotId);
      }

      const assignPlan = (agentId: string, plan: IdleAgentPlan) => {
        idleMap.set(agentId, plan);
        usedSpots.add(plan.spotId);
        const ac = actorMap.get(agentId);
        const key = `idle:${plan.spotId}`;
        if (ac && ac.targetKey !== key) {
          ac.waypoints = buildIsoWaypoints(ac.pos, plan.goal);
          ac.targetKey = key;
        }
      };

      let i = 0;
      while (i < freeIdle.length) {
        const agent = freeIdle[i];
        const roll = Math.random();

        // 1. Pair up two free idle teammates for zero-token banter!
        if (roll < 0.36 && i + 1 < freeIdle.length) {
          const openPair = ISO_CHAT_PAIRS.find(
            (cp) => !usedSpots.has(`${cp.id}-a`) && !usedSpots.has(`${cp.id}-b`)
          );
          if (openPair) {
            const partner = freeIdle[i + 1];
            const pool = [
              ...(WEATHER_BANTER[p.resolvedWeather] ?? []),
              ...ZERO_TOKEN_BANTER,
            ];
            const lines = pool[Math.floor(Math.random() * pool.length)];
            const dur = 10500 + Math.random() * 4500;
            assignPlan(agent.id, {
              pose: 'chat',
              spotId: `${openPair.id}-a`,
              goal: openPair.a,
              facing: openPair.facingA,
              until: now + dur,
              partnerId: partner.id,
              chatLines: lines,
              isInitiator: true,
              startedAt: now,
            });
            assignPlan(partner.id, {
              pose: 'chat',
              spotId: `${openPair.id}-b`,
              goal: openPair.b,
              facing: openPair.facingB,
              until: now + dur,
              partnerId: agent.id,
              chatLines: lines,
              isInitiator: false,
              startedAt: now,
            });
            i += 2;
            continue;
          }
        }

        // 2. Solo Cozy Activities: Coffee Bar, Sleeping Pod, or Mini-Gym!
        const candidates = [
          ...ISO_COFFEE_SPOTS.map((s) => ({ ...s, pose: 'coffee' as IdlePose, dur: 12000 })),
          ...ISO_NAP_SPOTS.map((s) => ({ ...s, pose: 'sleep' as IdlePose, dur: 16500 })),
          ...ISO_GYM_SPOTS.map((s) => ({ ...s, pose: s.kind as IdlePose, dur: 14000 })),
        ].filter((s) => !usedSpots.has(s.id));

        if (candidates.length > 0) {
          const pick = candidates[Math.floor(Math.random() * candidates.length)];
          const soloBubbles: Partial<Record<IdlePose, string[]>> = {
            coffee: ['Sarap ng kape ☕', 'Refill muna ☕', 'Hot brew time!'],
            gym_weights: ['1 more set! 💪', 'Light weight baby!', 'Stretch & lift 💪'],
            gym_treadmill: ['Cardio break 🏃', '5k pace!'],
          };
          const bList = soloBubbles[pick.pose];
          const soloBubble =
            bList && Math.random() < 0.55
              ? bList[Math.floor(Math.random() * bList.length)]
              : undefined;
          assignPlan(agent.id, {
            pose: pick.pose,
            spotId: pick.id,
            goal: pick.pos,
            facing: pick.facing,
            until: now + pick.dur + Math.random() * 5000,
            startedAt: now,
            soloBubble,
          });
        }
        i += 1;
      }
    }, 2200);

    return () => window.clearInterval(director);
  }, []);

  // 60fps Depth-Sorted 2.5D Pixel-Art Render Loop + Dynamic Lighting + Cozy Weather
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const spawnDust = (gx: number, gy: number) => {
      const pt = gridToIso(gx, gy, 1);
      particlesRef.current.push({
        kind: 'dust',
        x: pt.x + (Math.random() - 0.5) * 6,
        y: pt.y + (Math.random() - 0.5) * 3,
        vx: (Math.random() - 0.5) * 8,
        vy: -7 - Math.random() * 6,
        g: 0,
        size: 3,
        color: 'rgba(247, 238, 222, 0.5)',
        rot: 0,
        vr: 0,
        life: 0.4,
        maxLife: 0.4,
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
        actor.pos = { gx: 3.3, gy: 10.2 };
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
        actor.dustT = 0.2;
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
          const pal = getThemePalette(p.theme, p.resolvedWeather);

          ctx.save();
          ctx.imageSmoothingEnabled = false;
          ctx.scale(dpr, dpr);

          // Studio vignette sky/atmosphere backdrop
          const bg = ctx.createLinearGradient(0, 0, 0, h);
          bg.addColorStop(0, pal.backdropTop);
          bg.addColorStop(1, pal.backdropBottom);
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, w, h);

          if (pal.isNight && p.resolvedWeather === 'clear') {
            ctx.fillStyle = 'rgba(255, 248, 220, 0.5)';
            for (let i = 0; i < 24; i++) {
              const sx = (i * 97) % w;
              const sy = (i * 53) % (h * 0.55);
              ctx.globalAlpha = (0.4 + 0.6 * Math.abs(Math.sin(now * 0.002 + i))) * 0.6;
              ctx.fillRect(Math.round(sx), Math.round(sy), 2, 2);
            }
            ctx.globalAlpha = 1;
          }

          // Fullscreen exterior lo-fi sky weather BEHIND the studio (never rains on indoor desks!)
          drawExteriorSkyWeather(ctx, w, h, pal.isNight, p.resolvedWeather, now);

          const baseScale = Math.min(w / ISO_WORLD_W, h / ISO_WORLD_H);
          const scale = baseScale * zoom;
          const ox = (w - ISO_WORLD_W * scale) / 2 + pan.x;
          const oy = (h - ISO_WORLD_H * scale) / 2 + pan.y;

          ctx.translate(ox, oy);
          ctx.scale(scale, scale);

          // 1. Floor, Walls, Weather Windows, Kanban Wall, Trophy Shelf & Zone Rugs
          drawIsoStudioFloorAndWalls(
            ctx,
            p.companyName,
            p.theme,
            p.resolvedWeather,
            p.standupActive,
            now,
            p.completedStages,
            p.shippedCount
          );

          // Check if any idle agent is actively running on the treadmill!
          let treadmillActive = false;
          for (const [aid, pl] of idlePlansRef.current.entries()) {
            const ac = actorsRef.current.get(aid);
            if (pl.pose === 'gym_treadmill' && ac && ac.waypoints.length === 0) {
              treadmillActive = true;
              break;
            }
          }

          // 2. Furniture + Nap Pods + Gym + Espresso Bar + Boss + Pixel Agents
          const drawables: DepthDrawable[] = buildIsoFurnitureDrawables(
            p.agents,
            p.pendingApprovals,
            p.theme,
            p.resolvedWeather,
            now,
            treadmillActive
          );
          const overlays: Array<() => void> = [];

          const bossWalking = stepActor(bossRef.current, dt, 3.2);
          const bp = bossRef.current.pos;
          drawables.push({
            depth: bp.gx + bp.gy + 0.16,
            draw: (c) =>
              drawPixelCharacter(c, {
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
            drawPixelCharacterOverlay(ctx, {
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
            const idlePlan = agent.status === 'idle' ? idlePlansRef.current.get(agent.id) : undefined;
            const walking = stepActor(actor, dt, agent.status === 'idle' ? 2.55 : 3.5);

            if (agent.status === 'working') {
              actor.sparkT -= dt;
              if (actor.sparkT <= 0) {
                const desk = ISO_DESKS.find((d) => d.zone === agent.deskZone);
                if (desk) spawnCodeSpark(desk.gx + 0.72, desk.gy + 0.24);
                actor.sparkT = 0.55 + Math.random() * 0.4;
              }
            }

            const arrivedIdlePose: IdlePose =
              !walking && idlePlan ? idlePlan.pose : 'none';
            const facingDir: FacingDir = walking
              ? actor.facing
              : agent.status === 'working'
                ? 'ne'
                : idlePlan
                  ? idlePlan.facing
                  : 'se';

            // Compute zero-token 2-turn banter speech bubble when both chat partners have arrived!
            let idleSpeech = '';
            if (!walking && idlePlan) {
              if (idlePlan.pose === 'chat' && idlePlan.chatLines && idlePlan.partnerId) {
                const partnerActor = actorsRef.current.get(idlePlan.partnerId);
                const bothArrived = !partnerActor || partnerActor.waypoints.length === 0;
                if (bothArrived) {
                  const elapsed = (now - idlePlan.startedAt) % 8400;
                  if (idlePlan.isInitiator && elapsed < 4000) {
                    idleSpeech = idlePlan.chatLines[0];
                  } else if (!idlePlan.isInitiator && elapsed >= 4200 && elapsed < 8200) {
                    idleSpeech = idlePlan.chatLines[1];
                  }
                }
              } else if (idlePlan.soloBubble && (now - idlePlan.startedAt) % 9000 < 3200) {
                idleSpeech = idlePlan.soloBubble;
              }
            }

            const ap = actor.pos;
            const zLift =
              arrivedIdlePose === 'sleep' ? 11 : arrivedIdlePose === 'gym_treadmill' ? 5.5 : 0;
            const depthBoost = arrivedIdlePose === 'sleep' ? 0.95 : 0.2;

            drawables.push({
              depth: ap.gx + ap.gy + depthBoost,
              draw: (c) =>
                drawPixelCharacter(c, {
                  id: agent.id,
                  name: agent.name,
                  avatar: agent.avatar,
                  gx: ap.gx,
                  gy: ap.gy,
                  waypoints: actor.waypoints,
                  facing: facingDir,
                  status: agent.status,
                  idlePose: arrivedIdlePose,
                  speech: agent.speech,
                  idleSpeech,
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
              drawPixelCharacterOverlay(ctx, {
                id: agent.id,
                name: agent.name,
                gx: ap.gx,
                gy: ap.gy,
                zLift,
                status: agent.status,
                idlePose: arrivedIdlePose,
                speech: agent.speech,
                idleSpeech,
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

          // 3. Dynamic Warm Pendant & Zone Lighting Pass!
          drawDynamicStudioLighting(ctx, p.theme, p.resolvedWeather, now);

          // 4. Cozy Weather Atmosphere (Rain, Storm Flash, Snow, Sakura Petals)
          drawWeatherAtmosphere(ctx, p.resolvedWeather, now);

          // 5. Crisp Character Name Tags, Zzz, Progress Bars & Banter Bubbles (above lighting!)
          for (const drawOverlay of overlays) {
            drawOverlay();
          }

          // 6. Particles (Footstep Dust, Code Sparks, Celebration Confetti)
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
              ctx.fillRect(Math.round(pt.x), Math.round(pt.y), pt.size, pt.size);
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

          // 7. Floating Stage/Ship Popups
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
            ctx.font = '800 12px "Plus Jakarta Sans", sans-serif';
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

  const clampZoom = (z: number) => {
    const minZ =
      typeof window !== 'undefined' && window.innerWidth < 640 && window.innerHeight > window.innerWidth
        ? 0.94
        : 0.78;
    return Math.max(minZ, Math.min(3.2, z));
  };

  const beginPinch = () => {
    const pts = Array.from(pointersRef.current.values());
    if (pts.length < 2) return;
    const [a, b] = pts;
    pinchRef.current = {
      active: true,
      startDist: Math.max(12, Math.hypot(b.x - a.x, b.y - a.y)),
      startMidX: (a.x + b.x) / 2,
      startMidY: (a.y + b.y) / 2,
      startZoom: zoomRef.current,
      startPanX: panRef.current.x,
      startPanY: panRef.current.y,
    };
    dragRef.current.active = false;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dropdownOpen) setDropdownOpen(false);
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size >= 2) {
      beginPinch();
      return;
    }

    dragRef.current = {
      active: true,
      moved: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: panRef.current.x,
      origY: panRef.current.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (pinchRef.current.active && pointersRef.current.size >= 2) {
      const [a, b] = Array.from(pointersRef.current.values());
      const dist = Math.max(12, Math.hypot(b.x - a.x, b.y - a.y));
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const nextZoom = clampZoom(pinchRef.current.startZoom * (dist / pinchRef.current.startDist));
      const ratio = nextZoom / pinchRef.current.startZoom;

      const rect = containerRef.current?.getBoundingClientRect();
      const cx = rect ? rect.left + rect.width / 2 : midX;
      const cy = rect ? rect.top + rect.height / 2 : midY;
      const focalDx = pinchRef.current.startMidX - cx;
      const focalDy = pinchRef.current.startMidY - cy;
      const nextPanX =
        midX - pinchRef.current.startMidX + focalDx - (focalDx - pinchRef.current.startPanX) * ratio;
      const nextPanY =
        midY - pinchRef.current.startMidY + focalDy - (focalDy - pinchRef.current.startPanY) * ratio;

      setZoom(Number(nextZoom.toFixed(3)));
      setPan({ x: nextPanX, y: nextPanY });
      return;
    }

    if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 5) dragRef.current.moved = true;
    if (dragRef.current.moved) {
      setPan({ x: dragRef.current.origX + dx, y: dragRef.current.origY + dy });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pinchRef.current.active) {
      if (pointersRef.current.size < 2) {
        pinchRef.current.active = false;
      }
      return;
    }

    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (wasMoved) return;

    const pt = clientToWorld(e.clientX, e.clientY);
    if (!pt) return;

    let closestId: string | null = null;
    let bestDist = 30;
    for (const agent of agents) {
      const actor = actorsRef.current.get(agent.id);
      if (!actor) continue;
      const ap = gridToIso(actor.pos.gx, actor.pos.gy, 0);
      const d = Math.hypot(pt.x - ap.x, pt.y - (ap.y - 20));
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

    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      setZoom(getDefaultZoom());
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

  const defZoom = getDefaultZoom();
  const isCameraMoved =
    Math.abs(zoom - defZoom) > 0.03 || Math.abs(pan.x) > 6 || Math.abs(pan.y) > 6;

  const activeBpMeta =
    BLUEPRINT_OPTIONS.find((b) => b.id === blueprintId) ?? BLUEPRINT_OPTIONS[0];

  return (
    <div
      className={`office-canvas-shell ${transitionLabel ? 'is-transitioning' : ''}`}
      ref={containerRef}
    >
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

      {/* FLOATING TOP-LEFT GLASS HUD: Single Clean Studio Dropdown (with Standup & Clock inside) */}
      <div className="office-hud-left">
        {onSwitchBlueprint ? (
          <div className="office-dropdown-wrap">
            <button
              type="button"
              className="office-dropdown-trigger"
              data-testid="office-switcher-btn"
              aria-expanded={dropdownOpen}
              onClick={() => setDropdownOpen((v) => !v)}
            >
              {blueprintId === 'software-dev' ? (
                <Code2 size={14} />
              ) : blueprintId === 'marketing-agency' ? (
                <Megaphone size={14} />
              ) : (
                <Briefcase size={14} />
              )}
              <span>{activeBpMeta.short}</span>
              <ChevronDown
                size={13}
                style={{
                  opacity: 0.8,
                  transform: dropdownOpen ? 'rotate(180deg)' : 'none',
                  transition: 'transform 150ms ease',
                }}
              />
            </button>

            {dropdownOpen && (
              <div className="office-dropdown-menu" data-testid="office-switcher-menu" role="menu">
                <div className="office-dropdown-meta">{clockLabel}</div>
                {BLUEPRINT_OPTIONS.map((opt) => {
                  const isAct = opt.id === blueprintId;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitem"
                      data-testid={`office-opt-${opt.id}`}
                      className={`office-dropdown-item ${isAct ? 'active' : ''}`}
                      onClick={() => {
                        setDropdownOpen(false);
                        if (opt.id !== blueprintId) {
                          onSwitchBlueprint(opt.id);
                        }
                      }}
                    >
                      <div className="office-opt-icon">
                        {opt.id === 'software-dev' ? (
                          <Code2 size={14} />
                        ) : opt.id === 'marketing-agency' ? (
                          <Megaphone size={14} />
                        ) : (
                          <Briefcase size={14} />
                        )}
                      </div>
                      <div className="office-opt-copy">
                        <strong>{opt.label}</strong>
                        <small>{opt.sub}</small>
                      </div>
                      {isAct && <Check size={14} style={{ color: '#5eead4', flexShrink: 0 }} />}
                    </button>
                  );
                })}

                <div className="office-dropdown-sep" />

                <button
                  type="button"
                  role="menuitem"
                  data-testid="office-standup-item"
                  className={`office-dropdown-item ${standupActive ? 'active' : ''}`}
                  onClick={() => {
                    setDropdownOpen(false);
                    onClickConference();
                  }}
                >
                  <div className="office-opt-icon" style={{ color: '#5eead4' }}>
                    <Users size={14} />
                  </div>
                  <div className="office-opt-copy">
                    <strong>{standupActive ? 'Standup in Progress' : 'Call Team Standup'}</strong>
                    <small>Gather roster in Conference Room</small>
                  </div>
                </button>
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            className="office-hud-pill"
            onClick={onClickConference}
            title="Call Conference Room Standup"
          >
            <Users size={13} />
            <span>Standup</span>
          </button>
        )}
      </div>

      {/* FLOATING TOP-RIGHT GLASS HUD: Compact Weather Pill + Vertically Stacked Camera Reset */}
      <div className="office-hud-right">
        <button
          type="button"
          className="canvas-weather-pill"
          data-testid="weather-toggle-btn"
          onClick={handleCycleWeather}
          title={`Weather: ${weatherMode.toUpperCase()} — Tap to cycle (Auto, Rain, Storm, Snow, Sakura, Clear)`}
        >
          <span>{formatWeatherBadge(resolvedWeather)}</span>
          {weatherMode === 'auto' && <span className="weather-auto-dot" title="Auto weather" />}
        </button>

        {isCameraMoved && (
          <button
            type="button"
            className="hud-btn"
            title="Reset camera view"
            aria-label="Reset camera view"
            onClick={() => {
              setZoom(defZoom);
              setPan({ x: 0, y: 0 });
            }}
          >
            <Maximize2 size={14} />
          </button>
        )}
      </div>

      {/* CINEMATIC OFFICE SWITCH TRANSITION CURTAIN */}
      {transitionLabel && (
        <div className="office-transition-veil" data-testid="office-transition-veil">
          <div className="office-transition-card">
            <span className="office-transition-dot" />
            <strong>{transitionLabel}</strong>
          </div>
        </div>
      )}
    </div>
  );
};
