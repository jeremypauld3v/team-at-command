import type { ZoneId } from '../../../shared/types';
import type { FacingDir, GridPoint } from './isometric';

export interface IsoDeskSpot {
  zone: ZoneId;
  gx: number;
  gy: number;
  seat: GridPoint;
  handoff: GridPoint;
}

export interface IdleActivitySpot {
  id: string;
  kind: 'coffee' | 'sleep' | 'gym_treadmill' | 'gym_weights' | 'lounge';
  pos: GridPoint;
  facing: FacingDir;
}

export interface IdleChatPairSpot {
  id: string;
  a: GridPoint;
  b: GridPoint;
  facingA: FacingDir;
  facingB: FacingDir;
}

/**
 * 16 x 14 Cozy Pixel-Art Architectural Studio Layout
 * - Build Studio Floor (gx 0.8..7.8, gy 0.8..6.6): 6 Dual-Monitor Workstations
 * - Glass Conference War Room (gx 9.5..15.1, gy 0.8..5.3): Standup & Planning Room
 * - Artisan Espresso & Lounge (gx 0.8..5.4, gy 8.2..13.2): Coffee Bar, Stools & Sofa
 * - Cozy Sleeping Area / Nap Nook (gx 5.8..9.7, gy 8.3..13.2): Warm Capsule Nap Pods
 * - Studio Mini-Gym (gx 10.3..15.2, gy 6.0..9.4): Pixel Treadmill & Dumbbell Mat
 * - CEO Executive Suite (gx 10.3..15.2, gy 9.9..13.3): Mahogany Desk & Approval Tray
 */
export const ISO_DESKS: IsoDeskSpot[] = [
  { zone: 'desk-0', gx: 1.3, gy: 1.3, seat: { gx: 1.95, gy: 2.55 }, handoff: { gx: 1.95, gy: 3.35 } },
  { zone: 'desk-1', gx: 3.6, gy: 1.3, seat: { gx: 4.25, gy: 2.55 }, handoff: { gx: 4.25, gy: 3.35 } },
  { zone: 'desk-2', gx: 5.9, gy: 1.3, seat: { gx: 6.55, gy: 2.55 }, handoff: { gx: 6.55, gy: 3.35 } },
  { zone: 'desk-3', gx: 1.3, gy: 4.55, seat: { gx: 1.95, gy: 5.8 }, handoff: { gx: 1.95, gy: 3.8 } },
  { zone: 'desk-4', gx: 3.6, gy: 4.55, seat: { gx: 4.25, gy: 5.8 }, handoff: { gx: 4.25, gy: 3.8 } },
  { zone: 'desk-5', gx: 5.9, gy: 4.55, seat: { gx: 6.55, gy: 5.8 }, handoff: { gx: 6.55, gy: 3.8 } },
];

export const ISO_CONF_SEATS: GridPoint[] = [
  { gx: 10.4, gy: 1.85 },
  { gx: 11.8, gy: 1.85 },
  { gx: 13.2, gy: 1.85 },
  { gx: 10.4, gy: 4.25 },
  { gx: 11.8, gy: 4.25 },
  { gx: 13.2, gy: 4.25 },
];

export const ISO_LOUNGE_SPOTS: GridPoint[] = [
  { gx: 2.0, gy: 10.2 },
  { gx: 3.4, gy: 10.6 },
  { gx: 4.6, gy: 10.1 },
  { gx: 2.6, gy: 12.0 },
  { gx: 4.1, gy: 12.1 },
  { gx: 1.7, gy: 11.2 },
];

export const ISO_COFFEE_SPOTS: IdleActivitySpot[] = [
  { id: 'coffee-bar-1', kind: 'coffee', pos: { gx: 1.75, gy: 9.75 }, facing: 'nw' },
  { id: 'coffee-bar-2', kind: 'coffee', pos: { gx: 2.75, gy: 9.85 }, facing: 'se' },
  { id: 'coffee-sofa', kind: 'coffee', pos: { gx: 4.15, gy: 9.95 }, facing: 'sw' },
];

export const ISO_NAP_SPOTS: IdleActivitySpot[] = [
  { id: 'nap-pod-1', kind: 'sleep', pos: { gx: 7.25, gy: 9.55 }, facing: 'sw' },
  { id: 'nap-pod-2', kind: 'sleep', pos: { gx: 7.25, gy: 11.65 }, facing: 'sw' },
];

export const ISO_GYM_SPOTS: IdleActivitySpot[] = [
  { id: 'gym-treadmill-1', kind: 'gym_treadmill', pos: { gx: 11.45, gy: 7.25 }, facing: 'nw' },
  { id: 'gym-weights-1', kind: 'gym_weights', pos: { gx: 13.35, gy: 7.45 }, facing: 'sw' },
  { id: 'gym-weights-2', kind: 'gym_weights', pos: { gx: 14.35, gy: 8.35 }, facing: 'se' },
];

export const ISO_CHAT_PAIRS: IdleChatPairSpot[] = [
  {
    id: 'chat-lounge',
    a: { gx: 2.35, gy: 11.55 },
    b: { gx: 3.45, gy: 11.55 },
    facingA: 'se',
    facingB: 'nw',
  },
  {
    id: 'chat-hall',
    a: { gx: 4.45, gy: 11.95 },
    b: { gx: 4.45, gy: 12.85 },
    facingA: 'sw',
    facingB: 'ne',
  },
  {
    id: 'chat-break',
    a: { gx: 8.45, gy: 6.95 },
    b: { gx: 9.45, gy: 6.95 },
    facingA: 'se',
    facingB: 'nw',
  },
];

export const ISO_CEO_VISITOR_SPOTS: GridPoint[] = [
  { gx: 11.0, gy: 11.3 },
  { gx: 11.5, gy: 12.2 },
  { gx: 10.8, gy: 10.5 },
];

export const BOSS_DESK_SEAT: GridPoint = { gx: 13.55, gy: 10.95 };
export const BOSS_CONF_SEAT: GridPoint = { gx: 14.15, gy: 3.05 };

export const ISO_CONF_ZONE = { gx: 9.4, gy: 0.75, gw: 5.8, gh: 4.55 };
export const ISO_GYM_ZONE = { gx: 10.2, gy: 5.95, gw: 5.0, gh: 3.45 };
export const ISO_CEO_ZONE = { gx: 10.2, gy: 9.85, gw: 5.0, gh: 3.45 };
export const ISO_NAP_ZONE = { gx: 5.85, gy: 8.2, gw: 3.85, gh: 5.0 };
export const ISO_LOUNGE_ZONE = { gx: 0.75, gy: 8.2, gw: 4.75, gh: 5.0 };

const CORRIDOR_GY = 3.55;
const LOWER_CORRIDOR_GY = 7.45;
const HALL_GX = 8.65;

export function getIsoTargetForAgent(
  zone: ZoneId,
  agentIndex: number,
  isHandoff = false
): GridPoint {
  if (zone === 'conference') return ISO_CONF_SEATS[agentIndex % ISO_CONF_SEATS.length];
  if (zone === 'lounge') return ISO_LOUNGE_SPOTS[agentIndex % ISO_LOUNGE_SPOTS.length];
  if (zone === 'sleep') return ISO_NAP_SPOTS[agentIndex % ISO_NAP_SPOTS.length].pos;
  if (zone === 'gym') return ISO_GYM_SPOTS[agentIndex % ISO_GYM_SPOTS.length].pos;
  if (zone === 'ceo-desk') return ISO_CEO_VISITOR_SPOTS[agentIndex % ISO_CEO_VISITOR_SPOTS.length];
  const desk = ISO_DESKS.find((d) => d.zone === zone);
  if (desk) return isHandoff ? desk.handoff : desk.seat;
  return ISO_LOUNGE_SPOTS[agentIndex % ISO_LOUNGE_SPOTS.length];
}

/**
 * Corridor-aware isometric waypoint router so characters glide cleanly through aisles
 * across Build Studio, Conference Room, Espresso Lounge, Nap Nook, Mini-Gym, and CEO Suite.
 */
export function buildIsoWaypoints(from: GridPoint, to: GridPoint): GridPoint[] {
  const dist = Math.hypot(to.gx - from.gx, to.gy - from.gy);
  if (dist < 0.05) return [];
  if (dist < 0.35) return [{ gx: to.gx, gy: to.gy }];

  const crossHall =
    (from.gx < HALL_GX && to.gx >= HALL_GX) || (from.gx >= HALL_GX && to.gx < HALL_GX);

  if (crossHall) {
    const startLane = from.gy > 6.4 ? LOWER_CORRIDOR_GY : CORRIDOR_GY;
    const endLane = to.gy > 5.7 ? LOWER_CORRIDOR_GY : CORRIDOR_GY;
    return [
      { gx: from.gx, gy: startLane },
      { gx: HALL_GX, gy: startLane },
      { gx: HALL_GX, gy: endLane },
      { gx: to.gx, gy: endLane },
      to,
    ];
  }

  if (Math.abs(from.gx - to.gx) > 1.2 && Math.abs(from.gy - to.gy) > 0.85) {
    const laneGy = from.gy > 6.3 || to.gy > 6.3 ? LOWER_CORRIDOR_GY : CORRIDOR_GY;
    return [
      { gx: from.gx, gy: laneGy },
      { gx: to.gx, gy: laneGy },
      to,
    ];
  }

  return [to];
}
