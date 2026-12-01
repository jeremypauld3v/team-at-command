import type { ZoneId } from '../../../shared/types';
import type { GridPoint } from './isometric';

export interface IsoDeskSpot {
  zone: ZoneId;
  gx: number;
  gy: number;
  seat: GridPoint;
  handoff: GridPoint;
}

/**
 * 14 x 12 Isometric Architectural Studio Layout
 * - Top-Left Bay (gx 1..7, gy 1..6): 6 Angled Engineering & Product Desks
 * - Top-Right Glass Room (gx 9..13, gy 1..5): Conference Room
 * - Bottom-Right Elevated Suite (gx 9..13, gy 7..11): CEO Corner Suite (Boss sits here!)
 * - Bottom-Left Lounge (gx 1..7, gy 8..11): Espresso Bar & Cozy Lounge
 */
export const ISO_DESKS: IsoDeskSpot[] = [
  { zone: 'desk-0', gx: 1.4, gy: 1.4, seat: { gx: 2.0, gy: 2.7 }, handoff: { gx: 2.0, gy: 3.45 } },
  { zone: 'desk-1', gx: 3.6, gy: 1.4, seat: { gx: 4.2, gy: 2.7 }, handoff: { gx: 4.2, gy: 3.45 } },
  { zone: 'desk-2', gx: 5.8, gy: 1.4, seat: { gx: 6.4, gy: 2.7 }, handoff: { gx: 6.4, gy: 3.45 } },
  { zone: 'desk-3', gx: 1.4, gy: 4.7, seat: { gx: 2.0, gy: 6.0 }, handoff: { gx: 2.0, gy: 3.85 } },
  { zone: 'desk-4', gx: 3.6, gy: 4.7, seat: { gx: 4.2, gy: 6.0 }, handoff: { gx: 4.2, gy: 3.85 } },
  { zone: 'desk-5', gx: 5.8, gy: 4.7, seat: { gx: 6.4, gy: 6.0 }, handoff: { gx: 6.4, gy: 3.85 } },
];

export const ISO_CONF_SEATS: GridPoint[] = [
  { gx: 9.7, gy: 1.9 },
  { gx: 10.9, gy: 1.9 },
  { gx: 12.1, gy: 1.9 },
  { gx: 9.7, gy: 4.3 },
  { gx: 10.9, gy: 4.3 },
  { gx: 12.1, gy: 4.3 },
];

export const ISO_LOUNGE_SPOTS: GridPoint[] = [
  { gx: 2.1, gy: 9.8 },
  { gx: 3.3, gy: 10.3 },
  { gx: 4.5, gy: 9.7 },
  { gx: 5.6, gy: 10.3 },
  { gx: 6.5, gy: 9.6 },
  { gx: 2.9, gy: 8.9 },
];

export const ISO_CEO_VISITOR_SPOTS: GridPoint[] = [
  { gx: 9.7, gy: 9.3 },
  { gx: 10.2, gy: 10.1 },
  { gx: 9.4, gy: 8.5 },
];

export const BOSS_DESK_SEAT: GridPoint = { gx: 11.7, gy: 8.2 };
export const BOSS_CONF_SEAT: GridPoint = { gx: 12.5, gy: 3.1 };

export const ISO_CONF_ZONE = { gx: 8.8, gy: 0.7, gw: 4.7, gh: 4.6 };
export const ISO_CEO_ZONE = { gx: 8.8, gy: 6.8, gw: 4.7, gh: 4.6 };

const CORRIDOR_GY = 3.7;
const LOWER_CORRIDOR_GY = 7.3;
const HALL_GX = 8.1;

export function getIsoTargetForAgent(
  zone: ZoneId,
  agentIndex: number,
  isHandoff = false
): GridPoint {
  if (zone === 'conference') return ISO_CONF_SEATS[agentIndex % ISO_CONF_SEATS.length];
  if (zone === 'lounge') return ISO_LOUNGE_SPOTS[agentIndex % ISO_LOUNGE_SPOTS.length];
  if (zone === 'ceo-desk') return ISO_CEO_VISITOR_SPOTS[agentIndex % ISO_CEO_VISITOR_SPOTS.length];
  const desk = ISO_DESKS.find((d) => d.zone === zone);
  if (desk) return isHandoff ? desk.handoff : desk.seat;
  return ISO_LOUNGE_SPOTS[agentIndex % ISO_LOUNGE_SPOTS.length];
}

/**
 * Corridor-aware isometric waypoint router so characters glide cleanly through aisles
 * instead of clipping diagonally across desks and walls.
 */
export function buildIsoWaypoints(from: GridPoint, to: GridPoint): GridPoint[] {
  const dist = Math.hypot(to.gx - from.gx, to.gy - from.gy);
  if (dist < 0.05) return [];
  if (dist < 0.25) return [{ gx: to.gx, gy: to.gy }];

  const crossHall =
    (from.gx < HALL_GX && to.gx >= HALL_GX) || (from.gx >= HALL_GX && to.gx < HALL_GX);

  if (crossHall) {
    const laneGy = from.gy > 6.5 && to.gy > 6.5 ? LOWER_CORRIDOR_GY : CORRIDOR_GY;
    return [
      { gx: from.gx, gy: laneGy },
      { gx: HALL_GX, gy: laneGy },
      { gx: HALL_GX, gy: to.gy > 6.5 ? LOWER_CORRIDOR_GY : CORRIDOR_GY },
      { gx: to.gx, gy: to.gy > 6.5 ? LOWER_CORRIDOR_GY : CORRIDOR_GY },
      to,
    ];
  }

  if (Math.abs(from.gx - to.gx) > 1.1 && Math.abs(from.gy - to.gy) > 0.7) {
    const laneGy = from.gy > 6.5 || to.gy > 6.5 ? LOWER_CORRIDOR_GY : CORRIDOR_GY;
    return [
      { gx: from.gx, gy: laneGy },
      { gx: to.gx, gy: laneGy },
      to,
    ];
  }

  return [to];
}
