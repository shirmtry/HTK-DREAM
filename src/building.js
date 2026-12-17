export const FLOOR_BASE = 0.06;
export const DEFAULT_SLAB_THICKNESS = 0.2;
export const DEFAULT_WALL_THICKNESS = 0.18;
export const DEFAULT_WALL_HEIGHT = 2.8;
export const MAX_FLOORS = 6;
export const STEP_UP = 0.42;
export const STEP_DOWN = 0.5;
export const EYE_HEIGHT = 1.68;
export const STAIR_WIDTH = 1.02;
export const STAIR_LANDING_DEPTH = 0.9;
export const DECK_DEPTH = 1.65;
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const FLOOR_FINISHES = [
  { id: 'wood', name: 'Sàn gỗ', color: '#c8a678' },
  { id: 'tile', name: 'Gạch men', color: '#d8d4c6' },
  { id: 'marble', name: 'Đá marble', color: '#e7e5de' },
  { id: 'terrazzo', name: 'Đá mài', color: '#d2cdbf' },
  { id: 'concrete', name: 'Bê tông', color: '#b7b7ae' },
];
export const CEILING_MATERIALS = [
  { id: 'plaster', name: 'Thạch cao', color: '#f8f5ee' },
  { id: 'wood', name: 'Gỗ thanh', color: '#d6bc99' },
  { id: 'concrete', name: 'Bê tông trần', color: '#d8d4c9' },
];
export const ROOF_STYLES = [
  { id: 'gable', name: 'Mái dốc 2 mái' },
  { id: 'hip', name: 'Mái hông (hip)' },
  { id: 'flat', name: 'Mái bằng sân thượng' },
];
export const PLAN_TEMPLATES = [
  { id: 'rooms', name: '2 phòng ngủ + khách/bếp' },
  { id: 'studio', name: 'Studio 1 phòng ngủ' },
  { id: 'open', name: 'Không gian mở' },
];
export const WINDOW_PATTERNS = [
  { id: 'full', name: 'Nhiều cửa sổ' },
  { id: 'large', name: 'Cửa lớn' },
  { id: 'minimal', name: 'Tối giản' },
];
export const SOIL_TYPES = [
  { id: 'loam', name: 'Đất thịt (loam)', infiltrationMmH: 25, fieldCapacity: 0.36 },
  { id: 'clay', name: 'Đất sét', infiltrationMmH: 8, fieldCapacity: 0.42 },
  { id: 'sand', name: 'Đất cát', infiltrationMmH: 45, fieldCapacity: 0.22 },
];
export const FLOOR_NAMES = ['Tầng trệt', 'Lầu 1', 'Lầu 2', 'Lầu 3', 'Lầu 4', 'Lầu 5'];
export const MATERIAL_DENSITY = { concrete: 2400, brick: 1800, wood: 650, steel: 7850 };

export function floorName(level) {
  return FLOOR_NAMES[level] || ('Tầng ' + (level + 1));
}

export function floorBounds(floor) {
  return { minX: -floor.width / 2, maxX: floor.width / 2, minZ: -floor.depth / 2, maxZ: floor.depth / 2 };
}

export function interiorBounds(floor) {
  const t = (floor.wallThickness || DEFAULT_WALL_THICKNESS) / 2;
  return { minX: -floor.width / 2 + t, maxX: floor.width / 2 - t, minZ: -floor.depth / 2 + t, maxZ: floor.depth / 2 - t };
}

export function siteBounds(site) {
  return { minX: -site.width / 2, maxX: site.width / 2, minZ: -site.depth / 2, maxZ: site.depth / 2 };
}

export function playerBounds(floors, site, floorIndex = 0) {
  if (floorIndex === 0) return siteBounds(site);
  return interiorBounds(floors[floorIndex]);
}

export function floorArea(floor) { return floor.width * floor.depth; }

export function floorElevation(floors, index) {
  return floors[index]?.elevation ?? FLOOR_BASE;
}

export function ceilingUnderside(floors, index) {
  const floor = floors[index];
  if (!floor) return FLOOR_BASE;
  if (index + 1 < floors.length) return floors[index + 1].elevation - floors[index + 1].slabThickness;
  return floor.elevation + floor.wallHeight;
}

export function clearHeight(floors, index) {
  const floor = floors[index];
  return ceilingUnderside(floors, index) - (floor?.elevation ?? FLOOR_BASE);
}

export function nextElevation(floors, index) {
  const floor = floors[index];
  if (!floor) return FLOOR_BASE;
  return floor.elevation + floor.wallHeight + (floors[index + 1]?.slabThickness ?? DEFAULT_SLAB_THICKNESS);
}

export function totalBuildingHeight(floors, roof) {
  if (!floors.length) return 0;
  const top = floors.at(-1);
  const roofRise = roofMetrics(top, roof || {}).rise;
  return top.elevation + top.wallHeight + 0.2 + roofRise;
}

export function deckRect(floor0) {
  const width = Math.min(floor0.width - 1.2, 7.4 * (floor0.width / 12));
  const centerX = -0.4 * (floor0.width / 12);
  return {
    minX: centerX - width / 2, maxX: centerX + width / 2, width, centerX,
    minZ: floor0.depth / 2, maxZ: floor0.depth / 2 + 2.4,
  };
}

export function siteGroundTop(site) { return site.groundElevation + 0.012; }

/**
 * A staircase links two adjacent floors. The flight alternates direction on
 * every storey so stacked flights form a switchback stair shaft: even pairs
 * climb from the front edge toward the back, odd pairs climb back toward the
 * front. The footprint is the intersection of both floor footprints.
 */
export function stairLayoutForPair(floors, lowerIndex) {
  const lower = floors[lowerIndex];
  const upper = floors[lowerIndex + 1];
  if (!lower || !upper) return null;
  const cheapestWidth = Math.min(lower.width, upper.width);
  const cheapestDepth = Math.min(lower.depth, upper.depth);
  const pitch = upper.elevation - lower.elevation;
  if (!(pitch > 0.2)) {
    return { lowerIndex, upperIndex: lowerIndex + 1, pitch, valid: false, steps: 0, rise: 0, run: 0, totalRun: 0, x0: -cheapestWidth / 2 + 0.3, x1: -cheapestWidth / 2 + 1.32, zTop: 0, zBottom: 0, width: STAIR_WIDTH, direction: lowerIndex % 2 === 0 ? 'back' : 'front', landingDepth: STAIR_LANDING_DEPTH, minWidth: cheapestWidth, minDepth: cheapestDepth, validReason: 'High độ tầng không hợp lệ.' };
  }
  const steps = clamp(Math.ceil(pitch / 0.19), 10, 40);
  const availableRun = Math.max(2.2, cheapestDepth - 1.9);
  const run = Math.min(0.28, availableRun / steps);
  const totalRun = run * steps;
  const zBottom = cheapestDepth / 2 - 0.95;
  const zTop = zBottom - totalRun;
  const side = lowerIndex % 2 === 0 ? 0 : 1;
  const x0 = -cheapestWidth / 2 + 0.3 + side * (STAIR_WIDTH + 0.12);
  return {
    lowerIndex, upperIndex: lowerIndex + 1, pitch, valid: true, steps, rise: pitch / steps, run, totalRun,
    x0, x1: x0 + STAIR_WIDTH, zTop, zBottom, width: STAIR_WIDTH,
    direction: lowerIndex % 2 === 0 ? 'back' : 'front',
    landingDepth: STAIR_LANDING_DEPTH,
    minWidth: cheapestWidth, minDepth: cheapestDepth,
    risePerStep: pitch / steps,
    fitsLower: x0 >= -lower.width / 2 && x0 + STAIR_WIDTH <= lower.width / 2 && zTop >= -lower.depth / 2 && zBottom <= lower.depth / 2,
    fitsUpper: x0 >= -upper.width / 2 && x0 + STAIR_WIDTH <= upper.width / 2 && zTop >= -upper.depth / 2 && zBottom <= upper.depth / 2,
  };
}

export function stairFootprint(stair) {
  return { minX: stair.x0, maxX: stair.x1, minZ: stair.zTop, maxZ: stair.zBottom };
}

export function stairWellForFloor(floors, upperIndex) {
  if (upperIndex < 1) return null;
  const stair = stairLayoutForPair(floors, upperIndex - 1);
  if (!stair) return null;
  return stairFootprint(stair);
}

export function stairSurfaceAt(floors, pairIndex, x, z) {
  const stair = stairLayoutForPair(floors, pairIndex);
  if (!stair || !stair.valid) return null;
  if (x < stair.x0 || x > stair.x1 || z < stair.zTop || z > stair.zBottom) return null;
  const t = stair.direction === 'back'
    ? (stair.zBottom - z) / stair.totalRun
    : (z - stair.zTop) / stair.totalRun;
  return floors[pairIndex].elevation + clamp(t, 0, 1) * stair.pitch;
}

export function stairArrivalZ(stair) {
  return stair.direction === 'back' ? stair.zTop : stair.zBottom;
}

export function stairGuardZ(stair) {
  return stair.direction === 'back' ? stair.zBottom : stair.zTop;
}

export function stairLandingRect(stair) {
  const z0 = stair.direction === 'back' ? stair.zTop - stair.landingDepth : stair.zBottom;
  return { minX: stair.x0, maxX: stair.x1, minZ: z0, maxZ: z0 + stair.landingDepth };
}

export function stairRiseRunValid(stair) {
  return stair.valid && stair.rise >= 0.10 && stair.rise <= 0.22 && stair.run >= 0.20 && stair.width >= 0.9;
}

export function surfacesAt(floors, site, x, z) {
  const list = [];
  for (let f = 0; f < floors.length; f++) {
    const floor = floors[f];
    const bounds = floorBounds(floor);
    if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ) continue;
    if (f > 0) {
      const hole = stairWellForFloor(floors, f);
      if (hole && x > hole.minX && x < hole.maxX && z > hole.minZ && z < hole.maxZ) continue;
    }
    list.push({ type: 'floor', floor: f, y: floor.elevation });
  }
  for (let f = 0; f < floors.length - 1; f++) {
    const y = stairSurfaceAt(floors, f, x, z);
    if (y !== null) list.push({ type: 'stair', floor: f, targetFloor: f + 1, y });
  }
  if (floors[0]) {
    const deck = deckRect(floors[0]);
    if (x >= deck.minX && x <= deck.maxX && z >= deck.minZ && z <= deck.maxZ) list.push({ type: 'deck', floor: 0, y: floors[0].elevation - 0.02 });
  }
  const siteRect = siteBounds(site);
  if (x >= siteRect.minX && x <= siteRect.maxX && z >= siteRect.minZ && z <= siteRect.maxZ) list.push({ type: 'site', floor: 0, y: siteGroundTop(site) });
  return list;
}

export function resolveSurface(floors, site, x, z, fromY, stepUp = STEP_UP, stepDown = STEP_DOWN) {
  if (![x, z, fromY].every(Number.isFinite)) return null;
  const candidates = surfacesAt(floors, site, x, z)
    .filter(surface => surface.y <= fromY + stepUp + 1e-6 && surface.y >= fromY - stepDown - 1e-6);
  if (!candidates.length) return null;
  candidates.sort((a, b) => (b.y - a.y) || (a.type === 'stair' ? -1 : 1));
  return candidates[0];
}

export function floorAtHeight(floors, y) {
  let best = 0;
  for (let f = 1; f < floors.length; f++) if (y >= floors[f].elevation - 0.45) best = f;
  return best;
}

export function inFootprint(floor, x, z, margin = 0) {
  return x >= -floor.width / 2 + margin && x <= floor.width / 2 - margin && z >= -floor.depth / 2 + margin && z <= floor.depth / 2 - margin;
}

export function inRect(rect, x, z) {
  return x >= rect.minX && x <= rect.maxX && z >= rect.minZ && z <= rect.maxZ;
}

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

export function roofMetrics(floor, roof = {}) {
  const style = ['gable', 'hip', 'flat'].includes(roof.style) ? roof.style : 'gable';
  const overhang = clamp(Number(roof.overhang) || 0, 0, 2);
  const pitchDeg = clamp(Number(roof.pitchDeg) || 30, 5, 60);
  const pitchRad = pitchDeg * Math.PI / 180;
  const projectedWidth = floor.width + overhang * 2;
  const projectedDepth = floor.depth + overhang * 2;
  const projectedArea = projectedWidth * projectedDepth;
  const rise = style === 'flat' ? 0.9 : Math.tan(pitchRad) * Math.min(floor.width, floor.depth) / 2;
  const surfaceArea = style === 'flat' ? projectedArea : projectedArea / Math.cos(pitchRad);
  return { style, pitchDeg, pitchRad, overhang, projectedWidth, projectedDepth, projectedArea, surfaceArea, collectionArea: projectedArea, rise };
}

export function structuralLayout(floor) {
  const W = floor.width, D = floor.depth;
  const sx = W / 12, sz = D / 10;
  const wallHeight = floor.wallHeight;
  const wallThickness = floor.wallThickness;
  const partitionX = 1.7 * sx;
  const doorX = Math.min(W / 2 - 0.9, partitionX + 1.45 * sx);
  const columnInset = 0.42;
  const columns = [];
  const xCount = clamp(Math.ceil(W / 3.2), 2, 8);
  const xs = Array.from({ length: xCount + 1 }, (_, i) => -W / 2 + columnInset + (W - columnInset * 2) * i / xCount);
  for (const x of xs) {
    columns.push({ x, z: -D / 2 + columnInset }, { x, z: D / 2 - columnInset });
  }
  if (floor.plan !== 'open') {
    columns.push({ x: partitionX, z: -D / 2 + columnInset }, { x: partitionX, z: 0 }, { x: partitionX, z: D / 2 - columnInset });
  }
  columns.push({ x: 0, z: 0 });
  return {
    W, D, sx, sz, partitionX, doorX, wallHeight, wallThickness,
    columns,
    center: { x: 0, z: 0 },
  };
}

function openWindow(center, width, sill, height, type = 'window') {
  return { center, width, sill, height, type };
}

function windowSet(floor, wall) {
  const W = floor.width, D = floor.depth, H = floor.wallHeight;
  const sx = W / 12, sz = D / 10;
  const pattern = floor.windowPattern || 'full';
  const sill = clamp(H * 0.3, 0.75, 1.0);
  const height = clamp(H - sill - 0.25, 0.6, 1.7);
  const wideSill = clamp(H * 0.36, 0.85, 1.1);
  const wideHeight = clamp(H - wideSill - 0.22, 0.6, 1.55);
  if (wall === 'back') {
    if (pattern === 'full') return [openWindow(-2.9 * sx, Math.min(2.7 * sx, W * 0.3), sill, height), openWindow(3.8 * sx, Math.min(2.25 * sx, W * 0.26), sill, height)];
    if (pattern === 'large') return [openWindow(0.4 * sx, Math.min(5 * sx, W * 0.46), wideSill, wideHeight)];
    return [openWindow(0, Math.min(1.4, W * 0.18), sill + 0.1, Math.min(1.2, height))];
  }
  if (wall === 'left') {
    if (pattern === 'full') return [openWindow(-2.6 * sz, Math.min(1.8 * sz, D * 0.26), sill, height), openWindow(1.3 * sz, Math.min(2.5 * sz, D * 0.32), sill, height)];
    if (pattern === 'large') return [openWindow(0.8 * sz, Math.min(3.4 * sz, D * 0.42), wideSill, wideHeight)];
    return [openWindow(-1.2 * sz, Math.min(1.1, D * 0.2), sill + 0.1, Math.min(1.2, height))];
  }
  if (wall === 'right') {
    if (pattern === 'full') return [openWindow(-2.45 * sz, Math.min(2.15 * sz, D * 0.3), sill, height), openWindow(2.5 * sz, Math.min(1.5 * sz, D * 0.22), sill, height)];
    if (pattern === 'large') return [openWindow(-0.4 * sz, Math.min(3.1 * sz, D * 0.4), wideSill, wideHeight)];
    return [openWindow(1.4 * sz, Math.min(1.0, D * 0.2), sill + 0.1, Math.min(1.2, height))];
  }
  // front
  if (floor.level === 0) {
    const entry = openWindow(0, Math.min(1.6, W * 0.16), 0, Math.min(2.2, H - 0.2), 'door');
    if (pattern === 'full') return [entry, openWindow(-3.3 * sx, Math.min(2.2 * sx, W * 0.22), sill, height), openWindow(3.3 * sx, Math.min(2 * sx, W * 0.2), sill, height)];
    if (pattern === 'large') return [entry, openWindow(-2.8 * sx, Math.min(3.2 * sx, W * 0.28), wideSill, wideHeight)];
    return [entry];
  }
  const centerWidth = floor.balcony ? Math.min(1.9, W * 0.18) : Math.min(1.7, W * 0.16);
  const centerSill = floor.balcony ? 0.15 : clamp(H * 0.3, 0.75, 1.0);
  const centerHeight = floor.balcony ? clamp(H - 0.55, 1.3, 2.15) : clamp(H * 0.48, 1.0, 1.6);
  if (pattern === 'full') return [openWindow(-3.4 * sx, Math.min(2.1 * sx, W * 0.22), wideSill, wideHeight), openWindow(0, centerWidth, centerSill, centerHeight), openWindow(3.4 * sx, Math.min(1.9 * sx, W * 0.2), wideSill, wideHeight)];
  if (pattern === 'large') return [openWindow(0, centerWidth + 1.4, centerSill, centerHeight), openWindow(-3.6 * sx, Math.min(2.2 * sx, W * 0.2), wideSill, wideHeight)];
  return [openWindow(0, centerWidth, centerSill, centerHeight)];
}

export function planLayout(floor) {
  const layout = structuralLayout(floor);
  const { W, D, partitionX, doorX } = layout;
  const doorHeight = Math.min(2.1, floor.wallHeight - 0.25);
  const walls = {
    back: { axis: 'x', fixed: -D / 2, start: -W / 2, end: W / 2, openings: windowSet(floor, 'back') },
    left: { axis: 'z', fixed: -W / 2, start: -D / 2, end: D / 2, openings: windowSet(floor, 'left') },
    right: { axis: 'z', fixed: W / 2, start: -D / 2, end: D / 2, openings: windowSet(floor, 'right') },
    front: { axis: 'x', fixed: D / 2, start: -W / 2, end: W / 2, openings: windowSet(floor, 'front') },
  };
  if (floor.plan === 'rooms') {
    walls.partition = {
      axis: 'z', fixed: partitionX, start: -D / 2, end: D / 2,
      openings: [
        { center: -1.05 * (D / 10), width: 1.0, sill: 0, height: doorHeight, type: 'door' },
        { center: 2.0 * (D / 10), width: 1.0, sill: 0, height: doorHeight, type: 'door' },
      ],
    };
    walls.cross = { axis: 'x', fixed: 0, start: partitionX, end: W / 2, openings: [{ center: doorX, width: 1.0, sill: 0, height: doorHeight, type: 'door' }] };
  } else if (floor.plan === 'studio') {
    walls.partition = {
      axis: 'z', fixed: partitionX, start: -D / 2, end: D / 2,
      openings: [{ center: 2.0 * (D / 10), width: 1.0, sill: 0, height: doorHeight, type: 'door' }],
    };
  }
  const rooms = [];
  if (floor.plan === 'rooms') {
    rooms.push(
      { name: 'Phòng khách', function: 'living', minX: -W / 2, maxX: partitionX, minZ: 0, maxZ: D / 2 },
      { name: 'Bếp & ăn', function: 'kitchen', minX: -W / 2, maxX: partitionX, minZ: -D / 2, maxZ: 0 },
      { name: 'Phòng ngủ', function: 'bedroom', minX: partitionX, maxX: W / 2, minZ: -D / 2, maxZ: 0 },
      { name: 'Phòng tắm', function: 'bathroom', minX: partitionX, maxX: W / 2, minZ: 0, maxZ: D / 2 },
    );
  } else if (floor.plan === 'studio') {
    rooms.push(
      { name: 'Không gian sinh hoạt', function: 'living', minX: -W / 2, maxX: partitionX, minZ: -D / 2, maxZ: D / 2 },
      { name: 'Phòng ngủ studio', function: 'bedroom', minX: partitionX, maxX: W / 2, minZ: -D / 2, maxZ: D / 2 },
    );
  } else {
    rooms.push({ name: 'Không gian mở', function: 'open', minX: -W / 2, maxX: W / 2, minZ: -D / 2, maxZ: D / 2 });
  }
  return { ...layout, walls, rooms };
}

export function wallCollidersForFloor(floor) {
  const result = [];
  const layout = planLayout(floor);
  for (const spec of Object.values(layout.walls)) {
    const doors = spec.openings.filter(opening => opening.type === 'door').sort((a, b) => a.center - b.center);
    let cursor = spec.start;
    for (const door of doors) {
      const a = clamp(door.center - door.width / 2, spec.start, spec.end);
      const b = clamp(door.center + door.width / 2, spec.start, spec.end);
      addSegment(result, spec.axis, spec.fixed, cursor, a, floor.wallThickness);
      cursor = b;
    }
    addSegment(result, spec.axis, spec.fixed, cursor, spec.end, floor.wallThickness);
  }
  return result;
}

function addSegment(list, axis, fixed, a, b, thickness) {
  if (b - a < 0.02) return;
  const half = thickness / 2;
  if (axis === 'x') list.push({ minX: a, maxX: b, minZ: fixed - half, maxZ: fixed + half });
  else list.push({ minX: fixed - half, maxX: fixed + half, minZ: a, maxZ: b });
}

export function stairOpenEnvelope(stair) {
  return { minX: stair.x0 - 0.06, maxX: stair.x1 + 0.08, minZ: stair.zTop, maxZ: stair.zBottom };
}

export function buildingBounds(floors) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const floor of floors) {
    minX = Math.min(minX, -floor.width / 2);
    maxX = Math.max(maxX, floor.width / 2);
    minZ = Math.min(minZ, -floor.depth / 2);
    maxZ = Math.max(maxZ, floor.depth / 2);
  }
  return { minX, maxX, minZ, maxZ };
}

export function roofBaseElevation(floors) {
  const top = floors.at(-1);
  return top ? top.elevation + top.wallHeight + 0.2 : 0;
}

export function stairHoleArea(stair) {
  return stair.width * stair.totalRun;
}

export function cardinalDirection(degrees) {
  const value = ((Number(degrees) || 0) % 360 + 360) % 360;
  const names = ['Bắc', 'Đông Bắc', 'Đông', 'Đông Nam', 'Nam', 'Tây Nam', 'Tây', 'Tây Bắc'];
  return names[Math.round(value / 45) % 8];
}
