export interface GridPoint {
  gx: number;
  gy: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
}

export type FacingDir = 'se' | 'sw' | 'ne' | 'nw';

export const ISO_WORLD_W = 860;
export const ISO_WORLD_H = 548;

export const TILE_W = 52;
export const TILE_H = 26;
export const ORIGIN_X = 398;
export const ORIGIN_Y = 98;

export const GRID_COLS = 16;
export const GRID_ROWS = 14;

export function gridToIso(gx: number, gy: number, gz = 0): ScreenPoint {
  return {
    x: ORIGIN_X + (gx - gy) * (TILE_W / 2),
    y: ORIGIN_Y + (gx + gy) * (TILE_H / 2) - gz,
  };
}

export function isoToGrid(sx: number, sy: number): GridPoint {
  const dx = sx - ORIGIN_X;
  const dy = sy - ORIGIN_Y;
  const gx = (dx / (TILE_W / 2) + dy / (TILE_H / 2)) / 2;
  const gy = (dy / (TILE_H / 2) - dx / (TILE_W / 2)) / 2;
  return { gx, gy };
}

export function drawIsoQuad(
  ctx: CanvasRenderingContext2D,
  gx: number,
  gy: number,
  gw: number,
  gh: number,
  gz: number,
  fill: string,
  stroke?: string
) {
  const p0 = gridToIso(gx, gy, gz);
  const p1 = gridToIso(gx + gw, gy, gz);
  const p2 = gridToIso(gx + gw, gy + gh, gz);
  const p3 = gridToIso(gx, gy + gh, gz);

  ctx.beginPath();
  ctx.moveTo(Math.round(p0.x), Math.round(p0.y));
  ctx.lineTo(Math.round(p1.x), Math.round(p1.y));
  ctx.lineTo(Math.round(p2.x), Math.round(p2.y));
  ctx.lineTo(Math.round(p3.x), Math.round(p3.y));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

/**
 * Draws a crisp 2.5D extruded pixel-art isometric box (top, SW left, SE right faces + pixel highlight edge).
 */
export function drawIsoBox(
  ctx: CanvasRenderingContext2D,
  gx: number,
  gy: number,
  gw: number,
  gh: number,
  zBase: number,
  height: number,
  colors: { top: string; left: string; right: string; outline?: string; highlight?: string }
) {
  const b0 = gridToIso(gx, gy, zBase);
  const b1 = gridToIso(gx + gw, gy, zBase);
  const b2 = gridToIso(gx + gw, gy + gh, zBase);
  const b3 = gridToIso(gx, gy + gh, zBase);

  const t0 = { x: Math.round(b0.x), y: Math.round(b0.y - height) };
  const t1 = { x: Math.round(b1.x), y: Math.round(b1.y - height) };
  const t2 = { x: Math.round(b2.x), y: Math.round(b2.y - height) };
  const t3 = { x: Math.round(b3.x), y: Math.round(b3.y - height) };
  const edge = colors.outline ?? 'rgba(24, 16, 11, 0.55)';

  // Left-front face (gy + gh edge, facing SW)
  ctx.beginPath();
  ctx.moveTo(t3.x, t3.y);
  ctx.lineTo(t2.x, t2.y);
  ctx.lineTo(Math.round(b2.x), Math.round(b2.y));
  ctx.lineTo(Math.round(b3.x), Math.round(b3.y));
  ctx.closePath();
  ctx.fillStyle = colors.left;
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Right-front face (gx + gw edge, facing SE)
  ctx.beginPath();
  ctx.moveTo(t1.x, t1.y);
  ctx.lineTo(t2.x, t2.y);
  ctx.lineTo(Math.round(b2.x), Math.round(b2.y));
  ctx.lineTo(Math.round(b1.x), Math.round(b1.y));
  ctx.closePath();
  ctx.fillStyle = colors.right;
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Top face
  ctx.beginPath();
  ctx.moveTo(t0.x, t0.y);
  ctx.lineTo(t1.x, t1.y);
  ctx.lineTo(t2.x, t2.y);
  ctx.lineTo(t3.x, t3.y);
  ctx.closePath();
  ctx.fillStyle = colors.top;
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Crisp pixel specular bevel along front ridge
  ctx.strokeStyle = colors.highlight ?? 'rgba(255, 248, 235, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(t3.x, t3.y);
  ctx.lineTo(t2.x, t2.y);
  ctx.lineTo(t1.x, t1.y);
  ctx.stroke();
}

export function getFacingFromDelta(dx: number, dy: number): FacingDir {
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? 'se' : 'nw';
  }
  return dy >= 0 ? 'sw' : 'ne';
}
