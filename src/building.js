export const SLAB_THICKNESS = 0.2;
export const WALL_THICKNESS = 0.18;
export const FLOOR_BASE = 0.06;
export const DECK_HEIGHT = 0.04;
export const MAX_FLOORS = 3;
export const STEP_UP = 0.42;
export const STEP_DOWN = 0.5;
export const EYE_HEIGHT = 1.68;

export const FLOOR_FINISHES = [
  { id: 'wood', name: 'Sàn gỗ', color: '#c8a678' },
  { id: 'tile', name: 'Gạch men', color: '#d8d4c6' },
  { id: 'marble', name: 'Đá marble', color: '#e7e5de' },
  { id: 'terrazzo', name: 'Đá mài', color: '#d2cdbf' },
  { id: 'concrete', name: 'Bê tông', color: '#b7b7ae' },
];

export const ROOF_STYLES = [
  { id: 'gable', name: 'Mái dốc ngói' },
  { id: 'flat', name: 'Mái bằng sân thượng' },
];

export const FLOOR_NAMES = ['Tầng trệt', 'Lầu 1', 'Lầu 2'];
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function storyPitch(house) {
  return house.height + SLAB_THICKNESS;
}

/** Finished floor height (top of the walking surface) of a storey. */
export function floorTop(house, floor = 0) {
  return FLOOR_BASE + floor * storyPitch(house);
}

/** Underside of the ceiling slab directly above a storey. */
export function ceilingBase(house, floor = 0) {
  return floorTop(house, floor) + house.height;
}

export function gableRise(house) {
  return clamp(house.depth * 0.22, 1.1, 2.5);
}

export function totalHeight(house) {
  const top = ceilingBase(house, house.floors - 1) + SLAB_THICKNESS;
  return top + (house.roofStyle === 'gable' ? gableRise(house) : 0.95);
}

export function deckRect(house) {
  const sx = house.width / 12;
  const width = Math.min(house.width - 1.2, 7.4 * sx);
  const centerX = -0.4 * sx;
  return { minX: centerX - width / 2, maxX: centerX + width / 2, width, centerX, minZ: house.depth / 2, maxZ: house.depth / 2 + 2.4 };
}

export function interiorBounds(house) {
  const t = WALL_THICKNESS;
  return { minX: -house.width / 2 + t / 2, maxX: house.width / 2 - t / 2, minZ: -house.depth / 2 + t / 2, maxZ: house.depth / 2 - t / 2 };
}

export function playerBounds(house, floor = 0) {
  const bounds = interiorBounds(house);
  if (floor === 0) return { ...bounds, maxZ: house.depth / 2 + 2.4 };
  return bounds;
}

/** Staircase geometry shared by all storeys; vertical pitch is one storey height. */
export function stairLayout(house) {
  const pitch = storyPitch(house);
  const steps = clamp(Math.ceil(pitch / 0.19), 12, 26);
  const maxTotalRun = Math.max(2.4, house.depth - 1.9);
  const run = Math.min(0.28, maxTotalRun / steps);
  const totalRun = run * steps;
  const zBottom = house.depth / 2 - 0.95;
  const zTop = zBottom - totalRun;
  // The staircase runs along the west wall of the living area, clear of the
  // partition doorways on the east side of the living room.
  const stairWidth = 1.02;
  const x0 = -house.width / 2 + 0.3;
  const x1 = x0 + stairWidth;
  return { x0, x1, zBottom, zTop, steps, rise: pitch / steps, run, totalRun, pitch, width: stairWidth };
}

export function inFootprint(house, x, z, margin = 0) {
  return x >= -house.width / 2 + margin && x <= house.width / 2 - margin && z >= -house.depth / 2 + margin && z <= house.depth / 2 - margin;
}

export function inRect(rect, x, z) {
  return x >= rect.minX && x <= rect.maxX && z >= rect.minZ && z <= rect.maxZ;
}

export function stairWell(house, upperFloor) {
  if (upperFloor < 1 || upperFloor >= house.floors) return null;
  const s = stairLayout(house);
  return { minX: s.x0, maxX: s.x1, minZ: s.zTop, maxZ: s.zBottom };
}

export function stairSurfaceAt(house, lowerFloor, x, z) {
  if (lowerFloor < 0 || lowerFloor >= house.floors - 1) return null;
  const s = stairLayout(house);
  if (x < s.x0 || x > s.x1 || z < s.zTop || z > s.zBottom) return null;
  const t = clamp((s.zBottom - z) / s.totalRun, 0, 1);
  return floorTop(house, lowerFloor) + t * s.pitch;
}

export function surfacesAt(house, x, z) {
  const list = [];
  const inside = inFootprint(house, x, z);
  if (inside) list.push({ type: 'floor', floor: 0, y: floorTop(house, 0) });
  for (let f = 1; f < house.floors; f++) {
    if (!inside) continue;
    const hole = stairWell(house, f);
    if (hole && x > hole.minX && x < hole.maxX && z > hole.minZ && z < hole.maxZ) continue;
    list.push({ type: 'floor', floor: f, y: floorTop(house, f) });
  }
  for (let f = 0; f < house.floors - 1; f++) {
    const y = stairSurfaceAt(house, f, x, z);
    if (y !== null) list.push({ type: 'stair', floor: f, targetFloor: f + 1, y });
  }
  const deck = deckRect(house);
  if (!inside && inRect(deck, x, z)) list.push({ type: 'deck', floor: 0, y: DECK_HEIGHT });
  return list;
}

/**
 * Highest supporting surface reachable in one movement step.
 * The support must be no higher than STEP_UP above the feet and no lower than
 * STEP_DOWN below them, which prevents climbing walls, cutting across stair
 * wells or falling through slabs while allowing continuous stair traversal.
 */
export function resolveSurface(house, x, z, fromY, stepUp = STEP_UP, stepDown = STEP_DOWN) {
  if (![x, z, fromY].every(Number.isFinite)) return null;
  const candidates = surfacesAt(house, x, z).filter(surface => surface.y <= fromY + stepUp + 1e-6 && surface.y >= fromY - stepDown - 1e-6);
  if (!candidates.length) return null;
  candidates.sort((a, b) => (b.y - a.y) || (a.type === 'stair' ? -1 : 1));
  return candidates[0];
}

export function floorAtHeight(house, y) {
  let best = 0;
  for (let f = 1; f < house.floors; f++) if (y >= floorTop(house, f) - 0.45) best = f;
  return best;
}

/** Splits a rectangle around an optional rectangular hole into non-overlapping pieces. */
export function subtractRect(rect, hole) {
  if (!hole) return [rect];
  const minX = Math.max(rect.minX, hole.minX);
  const maxX = Math.min(rect.maxX, hole.maxX);
  const minZ = Math.max(rect.minZ, hole.minZ);
  const maxZ = Math.min(rect.maxZ, hole.maxZ);
  if (minX >= maxX || minZ >= maxZ) return [rect];
  const pieces = [];
  if (minZ > rect.minZ) pieces.push({ minX: rect.minX, maxX: rect.maxX, minZ: rect.minZ, maxZ: minZ });
  if (maxZ < rect.maxZ) pieces.push({ minX: rect.minX, maxX: rect.maxX, minZ: maxZ, maxZ: rect.maxZ });
  if (minX > rect.minX) pieces.push({ minX: rect.minX, maxX: minX, minZ, maxZ });
  if (maxX < rect.maxX) pieces.push({ minX: maxX, maxX: rect.maxX, minZ, maxZ });
  return pieces;
}
