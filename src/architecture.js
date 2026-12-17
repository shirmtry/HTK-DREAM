import * as THREE from 'three';
import {
  FLOOR_FINISHES, DEFAULT_WALL_THICKNESS, floorBounds, interiorBounds, deckRect, siteGroundTop,
  subtractRect, stairLayoutForPair, stairFootprint, stairWellForFloor, stairGuardZ, stairArrivalZ, stairLandingRect,
  planLayout, wallCollidersForFloor, structuralLayout, roofMetrics, roofBaseElevation, buildingBounds, stairHoleArea,
  clamp,
} from './building.js';

const WALL_T = DEFAULT_WALL_THICKNESS;
const materialCache = new Map();
const textureCache = new Map();
const shared = {
  glass: new THREE.MeshStandardMaterial({ color: '#cfe1e6', roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide }),
  railGlass: new THREE.MeshStandardMaterial({ color: '#cfe1e6', roughness: 0.1, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }),
  darkMetal: new THREE.MeshStandardMaterial({ color: '#5d6058', roughness: 0.35, metalness: 0.55 }),
  timber: new THREE.MeshStandardMaterial({ color: '#a97c52', roughness: 0.68 }),
  tread: new THREE.MeshStandardMaterial({ color: '#b88b5d', roughness: 0.7 }),
  riser: new THREE.MeshStandardMaterial({ color: '#efece4', roughness: 0.9 }),
  plaster: new THREE.MeshStandardMaterial({ color: '#ebe7dd', roughness: 0.95 }),
  frame: new THREE.MeshStandardMaterial({ color: '#faf7f0', roughness: 0.5 }),
  skirting: new THREE.MeshStandardMaterial({ color: '#ded7c9', roughness: 0.8 }),
  concrete: new THREE.MeshStandardMaterial({ color: '#c9c5ba', roughness: 0.9 }),
  footing: new THREE.MeshStandardMaterial({ color: '#bdb7a9', roughness: 0.95 }),
  stone: new THREE.MeshStandardMaterial({ color: '#d4cfc2', roughness: 0.95 }),
  deck: new THREE.MeshStandardMaterial({ color: '#c49a6c', roughness: 0.78 }),
  planter: new THREE.MeshStandardMaterial({ color: '#ded8cb', roughness: 0.9 }),
  bush: new THREE.MeshStandardMaterial({ color: '#7b916c', roughness: 0.95, flatShading: true }),
  gutter: new THREE.MeshStandardMaterial({ color: '#7c827d', roughness: 0.4, metalness: 0.55 }),
  edge: new THREE.MeshStandardMaterial({ color: '#e9e4d8', roughness: 0.8 }),
  ridge: new THREE.MeshStandardMaterial({ color: '#8e4731', roughness: 0.7 }),
};

function cachedMaterial(key, factory) {
  if (!materialCache.has(key)) materialCache.set(key, factory());
  return materialCache.get(key);
}

function hash(x, y) {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

function parseColor(hex) {
  const value = parseInt(String(hex || '#ffffff').replace('#', ''), 16);
  return Number.isFinite(value) ? [(value >> 16) & 255, (value >> 8) & 255, value & 255] : [255, 255, 255];
}

function dataTexture(key, size, painter, repeatX = 1, repeatY = 1) {
  if (textureCache.has(key)) return textureCache.get(key);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [r, g, b] = painter(x, y);
    const index = (y * size + x) * 4;
    data[index] = clamp(Math.round(r), 0, 255);
    data[index + 1] = clamp(Math.round(g), 0, 255);
    data[index + 2] = clamp(Math.round(b), 0, 255);
    data[index + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  textureCache.set(key, texture);
  return texture;
}

export function floorTexture(kind, color, repeatX = 1, repeatY = 1) {
  const rgb = parseColor(color);
  const key = `floor:${kind}:${color}:${repeatX.toFixed(2)}:${repeatY.toFixed(2)}`;
  return dataTexture(key, 128, (x, y) => {
    if (kind === 'tile') {
      if (x % 32 < 2 || y % 32 < 2) return [rgb[0] * 0.76, rgb[1] * 0.76, rgb[2] * 0.76];
      const bevel = x % 32 === 2 || y % 32 === 2 ? 0.94 : 1;
      return [rgb[0] * bevel, rgb[1] * bevel, rgb[2] * bevel];
    }
    if (kind === 'marble') {
      const vein = Math.sin((x + y * 0.72) * 0.065 + Math.sin(x * 0.035) * 2.1 + Math.sin(y * 0.025) * 1.4);
      const shade = 0.93 + 0.05 * vein + (hash(x, y) - 0.5) * 0.025;
      return [rgb[0] * shade, rgb[1] * shade, rgb[2] * shade];
    }
    if (kind === 'terrazzo') {
      const cell = hash(Math.floor(x / 4), Math.floor(y / 4));
      const shade = 0.97 + (hash(x, y) - 0.5) * 0.05;
      const factor = cell > 0.87 ? [0.78, 0.72, 0.64] : cell > 0.78 ? [1.06, 1.03, 0.97] : [1, 1, 1];
      return [rgb[0] * shade * factor[0], rgb[1] * shade * factor[1], rgb[2] * shade * factor[2]];
    }
    if (kind === 'concrete') {
      const shade = 0.92 + (hash(Math.floor(x / 3), Math.floor(y / 3)) - 0.5) * 0.09;
      const joint = x % 64 < 2 || y % 64 < 2 ? 0.86 : 1;
      return [rgb[0] * shade * joint, rgb[1] * shade * joint, rgb[2] * shade * joint];
    }
    const row = Math.floor(y / 16);
    const offset = (row % 2) * 20;
    const seam = y % 16 < 1 || (x + offset) % 40 < 1 ? 0.72 : 1;
    const grain = 0.92 + 0.07 * Math.sin((x + offset) * 0.22 + y * 0.37 + row * 1.7) + (hash(x, y) - 0.5) * 0.05;
    return [rgb[0] * grain * seam, rgb[1] * grain * seam, rgb[2] * grain * seam];
  }, repeatX, repeatY);
}

function roofTexture(color, repeatX = 1, repeatY = 1) {
  const rgb = parseColor(color);
  const key = `roof:${color}:${repeatX.toFixed(1)}:${repeatY.toFixed(1)}`;
  return dataTexture(key, 128, (x, y) => {
    const row = Math.floor(y / 16);
    const shift = (row % 2) * 12;
    const col = (x + shift) % 24;
    const curve = 0.78 + 0.24 * Math.abs(Math.sin((col / 24) * Math.PI));
    const seam = y % 16 < 2 || col < 2 ? 0.72 : 1;
    const variation = 0.94 + ((row * 13 + Math.floor((x + shift) / 24) * 7) % 5) * 0.016;
    return [rgb[0] * curve * seam * variation, rgb[1] * curve * seam * variation, rgb[2] * curve * seam * variation];
  }, repeatX, repeatY);
}

function finishMaterial(finish, width, depth) {
  const definition = FLOOR_FINISHES.find(entry => entry.id === finish?.material) || FLOOR_FINISHES[0];
  const color = finish?.color || definition.color;
  return cachedMaterial(`finish:${definition.id}:${color}:${width.toFixed(1)}:${depth.toFixed(1)}`, () => new THREE.MeshStandardMaterial({
    map: floorTexture(definition.id, color, width / (definition.id === 'tile' ? 0.8 : 2.2), depth / (definition.id === 'tile' ? 0.8 : 2.2)),
    roughness: definition.id === 'marble' ? 0.32 : definition.id === 'tile' ? 0.42 : 0.72,
    metalness: definition.id === 'marble' ? 0.06 : 0,
    name: 'Finish_' + definition.id,
  }));
}

function wallMaterial(color) {
  return cachedMaterial('wall:' + color, () => new THREE.MeshStandardMaterial({ color, roughness: 0.9, name: 'WallFinish' }));
}
function ceilingMaterial(color) {
  return cachedMaterial('ceiling:' + color, () => new THREE.MeshStandardMaterial({ color, roughness: 0.92, name: 'CeilingFinish' }));
}

function addBox(parent, material, width, height, depth, x, y, z, options = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = options.cast !== false;
  mesh.receiveShadow = options.receive !== false;
  if (options.name) mesh.name = options.name;
  parent.add(mesh);
  return mesh;
}

function addWindowUnit(parent, { axis, fixed, a, b, y0, y1, thickness, frames, glass }) {
  const width = b - a, height = y1 - y0;
  if (width < 0.15 || height < 0.15) return;
  const unit = new THREE.Group();
  unit.name = 'Window';
  const bar = 0.055;
  const addBar = (w, h, d, x, y) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), frames);
    mesh.position.set(x, y, 0);
    unit.add(mesh);
  };
  const pane = new THREE.Mesh(new THREE.BoxGeometry(width - 0.06, height - 0.06, 0.016), glass);
  pane.castShadow = false;
  unit.add(pane);
  addBar(width, bar, thickness * 0.85, 0, height / 2 - bar / 2);
  addBar(width, bar, thickness * 0.85, 0, -height / 2 + bar / 2);
  addBar(bar, height, thickness * 0.85, -width / 2 + bar / 2, 0);
  addBar(bar, height, thickness * 0.85, width / 2 - bar / 2, 0);
  if (width > 1.25) addBar(bar * 0.75, height - 0.02, thickness * 0.5, 0, 0);
  addBar(width + 0.12, 0.045, thickness + 0.12, 0, -height / 2 - 0.022);
  const cy = (y0 + y1) / 2;
  if (axis === 'x') unit.position.set((a + b) / 2, cy, fixed);
  else { unit.rotation.y = Math.PI / 2; unit.position.set(fixed, cy, (a + b) / 2); }
  parent.add(unit);
}

function buildWallGeometry(parent, spec, floor, materials, name) {
  const base = floor.elevation;
  const height = floor.wallHeight;
  const thickness = floor.wallThickness;
  const { axis, fixed, start, end, openings } = spec;
  const y0 = base, y1 = base + height;
  const add = (a, b, bottom, top) => {
    if (b - a < 0.012 || top - bottom < 0.012) return;
    const geometry = axis === 'x' ? new THREE.BoxGeometry(b - a, top - bottom, thickness) : new THREE.BoxGeometry(thickness, top - bottom, b - a);
    const mesh = new THREE.Mesh(geometry, materials.wall);
    mesh.position.set(axis === 'x' ? (a + b) / 2 : fixed, (bottom + top) / 2, axis === 'x' ? fixed : (a + b) / 2);
    mesh.castShadow = true; mesh.receiveShadow = true;
    if (name) mesh.name = name;
    parent.add(mesh);
  };
  const sorted = [...openings].sort((a, b) => a.center - b.center);
  let cursor = start;
  for (const opening of sorted) {
    const a = clamp(opening.center - opening.width / 2, start, end);
    const b = clamp(opening.center + opening.width / 2, start, end);
    add(cursor, a, y0, y1);
    const openingBottom = base + (opening.sill || 0);
    const openingTop = Math.min(y1, openingBottom + opening.height);
    if (openingBottom > y0 + 0.01) add(a, b, y0, openingBottom);
    if (openingTop < y1 - 0.01) add(a, b, openingTop, y1);
    if (opening.type === 'window') addWindowUnit(parent, { axis, fixed, a, b, y0: openingBottom, y1: openingTop, thickness, frames: materials.frames, glass: shared.glass });
    else {
      const trim = 0.065;
      const addTrim = (ta, tb, ty0, ty1) => {
        const t = thickness + 0.05;
        const geometry = axis === 'x' ? new THREE.BoxGeometry(tb - ta, ty1 - ty0, t) : new THREE.BoxGeometry(t, ty1 - ty0, tb - ta);
        const mesh = new THREE.Mesh(geometry, materials.timber);
        mesh.position.set(axis === 'x' ? (ta + tb) / 2 : fixed, (ty0 + ty1) / 2, axis === 'x' ? fixed : (ta + tb) / 2);
        mesh.castShadow = true;
        parent.add(mesh);
      };
      addTrim(a - trim, a, openingBottom, openingTop + trim);
      addTrim(b, b + trim, openingBottom, openingTop + trim);
      addTrim(a - trim, b + trim, openingTop, openingTop + trim);
    }
    cursor = b;
  }
  add(cursor, end, y0, y1);
  add(start, end, y0, y0 + 0.07);
}

function addSlabPieces(parent, floor, finishMat, hole, options = {}) {
  const rect = floorBounds(floor);
  const pieces = subtractRect(rect, hole);
  for (const piece of pieces) {
    const width = piece.maxX - piece.minX, depth = piece.maxZ - piece.minZ;
    if (width < 0.02 || depth < 0.02) continue;
    const cx = (piece.minX + piece.maxX) / 2, cz = (piece.minZ + piece.maxZ) / 2;
    const thickness = floor.slabThickness;
    const finishThickness = Math.min(0.03, thickness * 0.2);
    addBox(parent, finishMat, width, finishThickness, depth, cx, floor.elevation - finishThickness / 2, cz, { name: 'FloorFinish_' + floor.level, cast: false });
    addBox(parent, shared.plaster, width, thickness - finishThickness, depth, cx, floor.elevation - finishThickness - (thickness - finishThickness) / 2, cz, { name: 'Slab_' + floor.level });
  }
}

function addCeiling(parent, floor, stairsByPair) {
  if (!floor.ceiling.enabled) return;
  const outgoing = stairsByPair[floor.level];
  const hole = outgoing ? stairFootprint(outgoing) : null;
  const rect = floorBounds(floor);
  const y = floor.elevation + floor.wallHeight;
  const thickness = floor.ceiling.thickness;
  const mat = ceilingMaterial(floor.ceiling.color);
  const pieces = subtractRect(rect, hole);
  for (const piece of pieces) {
    const width = piece.maxX - piece.minX, depth = piece.maxZ - piece.minZ;
    if (width < 0.02 || depth < 0.02) continue;
    addBox(parent, mat, width, thickness, depth, (piece.minX + piece.maxX) / 2, y - thickness / 2, (piece.minZ + piece.maxZ) / 2, { name: 'Ceiling_' + floor.level, cast: false });
  }
}

function addBalcony(parent, floor) {
  const depth = 1.25;
  const width = Math.min(4.5, floor.width * 0.38);
  const baseY = floor.elevation - 0.04;
  const group = new THREE.Group();
  group.name = 'Balcony_' + floor.level;
  addBox(group, shared.plaster, width, 0.14, depth, 0, baseY - 0.07, floor.depth / 2 + depth / 2, { name: 'BalconySlab' });
  addBox(group, shared.deck, width - 0.06, 0.025, depth - 0.06, 0, baseY + 0.018, floor.depth / 2 + depth / 2, { cast: false });
  const railH = 0.98;
  addBox(group, shared.railGlass, width, 0.72, 0.02, 0, baseY + 0.42, floor.depth / 2 + depth - 0.01, { cast: false });
  addBox(group, shared.railGlass, 0.02, 0.72, depth - 0.08, -width / 2 + 0.01, baseY + 0.42, floor.depth / 2 + depth / 2, { cast: false });
  addBox(group, shared.railGlass, 0.02, 0.72, depth - 0.08, width / 2 - 0.01, baseY + 0.42, floor.depth / 2 + depth / 2, { cast: false });
  addBox(group, shared.timber, width + 0.06, 0.055, 0.07, 0, baseY + railH, floor.depth / 2 + depth - 0.01);
  addBox(group, shared.timber, 0.07, 0.055, depth, -width / 2, baseY + railH, floor.depth / 2 + depth / 2);
  addBox(group, shared.timber, 0.07, 0.055, depth, width / 2, baseY + railH, floor.depth / 2 + depth / 2);
  parent.add(group);
}

function addStairs(parent, floors, pairIndex, showUpperGuard) {
  const stair = stairLayoutForPair(floors, pairIndex);
  if (!stair || !stair.valid) return null;
  const lower = floors[pairIndex];
  const upper = floors[pairIndex + 1];
  const base = lower.elevation;
  const group = new THREE.Group();
  group.name = 'Stair_' + pairIndex;
  const width = stair.width - 0.1;
  const centerX = (stair.x0 + stair.x1) / 2;
  for (let i = 0; i < stair.steps; i++) {
    const top = base + (i + 1) * stair.rise;
    const zCenter = stair.direction === 'back'
      ? stair.zBottom - (i + 0.5) * stair.run
      : stair.zTop + (i + 0.5) * stair.run;
    addBox(group, shared.tread, width, 0.055, stair.run + 0.025, centerX, top - 0.0275, zCenter);
    const riserZ = stair.direction === 'back' ? stair.zBottom - (i + 1) * stair.run + 0.015 : stair.zTop + i * stair.run + 0.005;
    addBox(group, shared.riser, width - 0.02, Math.max(0.02, stair.rise - 0.055), 0.028, centerX, top - stair.rise / 2 - 0.014, riserZ, { cast: false });
  }
  const length = Math.hypot(stair.totalRun, stair.pitch);
  const angle = Math.atan2(stair.pitch, stair.totalRun);
  const railX = stair.x1 - 0.035;
  for (let step = 0; step < stair.steps; step += 4) {
    const top = base + (step + 0.5) * stair.rise;
    const z = stair.direction === 'back' ? stair.zBottom - (step + 0.5) * stair.run : stair.zTop + (step + 0.5) * stair.run;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.0, 0.04), shared.darkMetal);
    post.position.set(railX, top + 0.5, z);
    post.castShadow = true;
    group.add(post);
  }
  const handrail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.055, length), shared.timber);
  handrail.position.set(railX, base + stair.pitch / 2 + 0.98, (stair.zBottom + stair.zTop) / 2);
  handrail.rotation.x = stair.direction === 'back' ? angle : -angle;
  handrail.castShadow = true;
  group.add(handrail);
  const balustrade = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.78, length - 0.3), shared.railGlass);
  balustrade.position.set(railX, base + stair.pitch / 2 + 0.5, (stair.zBottom + stair.zTop) / 2);
  balustrade.rotation.x = stair.direction === 'back' ? angle : -angle;
  balustrade.castShadow = false;
  group.add(balustrade);
  parent.add(group);

  // top landing physical finish on the upper storey
  const landing = stairLandingRect(stair);
  if (showUpperGuard) {
    addBox(parent, shared.deck, landing.maxX - landing.minX, 0.018, landing.maxZ - landing.minZ, (landing.minX + landing.maxX) / 2, upper.elevation + 0.01, (landing.minZ + landing.maxZ) / 2, { name: 'StairLanding_' + pairIndex, cast: false });
    const guard = new THREE.Group();
    guard.name = 'StairGuard_' + pairIndex;
    const topY = upper.elevation;
    const railH = 0.98;
    const addGuard = (x0, x1, z0, z1) => {
      const w = x1 - x0, d = z1 - z0;
      addBox(guard, shared.railGlass, Math.max(0.018, w - 0.02), 0.72, Math.max(0.018, d - 0.02), (x0 + x1) / 2, topY + 0.44, (z0 + z1) / 2, { cast: false });
      addBox(guard, shared.timber, Math.max(0.05, w), 0.05, Math.max(0.05, d), (x0 + x1) / 2, topY + railH - 0.025, (z0 + z1) / 2);
    };
    addGuard(stair.x1 - 0.03, stair.x1 + 0.03, stair.zTop, stair.zBottom);
    if (pairIndex % 2 === 1) addGuard(stair.x0 - 0.03, stair.x0 + 0.03, stair.zTop, stair.zBottom);
    const zGuard = stairGuardZ(stair);
    addGuard(stair.x0, stair.x1, zGuard - 0.03, zGuard + 0.03);
    for (const z of [stair.zTop + 0.05, stair.zBottom - 0.05]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.045, railH, 0.045), shared.darkMetal);
      post.position.set(stair.x1, topY + railH / 2, z);
      post.castShadow = true;
      guard.add(post);
    }
    parent.add(guard);
  }
  return stair;
}

function hipRoof(parent, floor, roof, roofMat, baseY) {
  const metrics = roofMetrics(floor, roof);
  const A = metrics.projectedWidth / 2, B = metrics.projectedDepth / 2;
  const eaveY = baseY + 0.12;
  const ridgeY = baseY + 0.12 + metrics.rise;
  const alongX = floor.width >= floor.depth;
  const ridgeHalf = alongX ? Math.max(0, (metrics.projectedWidth - metrics.projectedDepth) / 2) : Math.max(0, (metrics.projectedDepth - metrics.projectedWidth) / 2);
  const vertices = [];
  const uvs = [];
  const ridgeA = alongX ? { x: -ridgeHalf, z: 0 } : { x: 0, z: -ridgeHalf };
  const ridgeB = alongX ? { x: ridgeHalf, z: 0 } : { x: 0, z: ridgeHalf };
  const corner = (sx, sz) => ({ x: sx * A, z: sz * B });
  const quad = (p0, p1, p2, p3) => {
    vertices.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z, p0.x, p0.y, p0.z, p2.x, p2.y, p2.z, p3.x, p3.y, p3.z);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  };
  const y = (point) => point.y;
  const eave = (sx, sz) => ({ ...corner(sx, sz), y: eaveY });
  const ridgePoint = (point) => ({ x: point.x, z: point.z, y: ridgeY });
  const front = quad(eave(-1, 1), eave(1, 1), ridgePoint(ridgeB), ridgePoint(ridgeA));
  const back = quad(eave(1, -1), eave(-1, -1), ridgePoint(ridgeA), ridgePoint(ridgeB));
  if (alongX) {
    const left = [{ ...eave(-1, -1), y: eaveY }, { ...eave(-1, 1), y: eaveY }, ridgePoint(ridgeA)];
    const right = [{ ...eave(1, 1), y: eaveY }, { ...eave(1, -1), y: eaveY }, ridgePoint(ridgeB)];
    for (const triangle of [left, right]) {
      vertices.push(triangle[0].x, triangle[0].y, triangle[0].z, triangle[1].x, triangle[1].y, triangle[1].z, triangle[2].x, triangle[2].y, triangle[2].z);
      uvs.push(0, 0, 1, 0, 0.5, 1);
    }
  } else {
    const low = quad(eave(-1, -1), eave(-1, 1), ridgePoint(ridgeA), ridgePoint(ridgeB));
    const high = quad(eave(1, 1), eave(1, -1), ridgePoint(ridgeB), ridgePoint(ridgeA));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, roofMat);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = 'RoofSurface';
  parent.add(mesh);
  const ridgeLength = alongX ? Math.max(0.1, 2 * ridgeHalf) : Math.max(0.1, 2 * ridgeHalf);
  const ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, ridgeLength + 0.3, 12), shared.ridge);
  ridge.rotation.z = alongX ? Math.PI / 2 : 0;
  ridge.rotation.x = alongX ? 0 : Math.PI / 2;
  ridge.position.set(alongX ? 0 : 0, ridgeY + 0.05, 0);
  ridge.castShadow = true; ridge.name = 'RoofRidge';
  parent.add(ridge);
  for (const sz of [-1, 1]) addBox(parent, shared.edge, A * 2, 0.14, 0.09, 0, eaveY - 0.06, sz * B, { name: 'Fascia' });
  for (const sx of [-1, 1]) addBox(parent, shared.edge, 0.09, 0.14, B * 2, sx * A, eaveY - 0.06, 0, { name: 'Fascia' });
}

function gableRoof(parent, floor, roof, roofMat, baseY) {
  const metrics = roofMetrics(floor, roof);
  const rise = metrics.rise;
  const halfSpan = metrics.projectedDepth / 2;
  const slopeLength = Math.hypot(halfSpan, rise);
  const angle = Math.atan2(rise, halfSpan);
  const eaveY = baseY + 0.12;
  const ridgeY = eaveY + rise;
  const roofWidth = metrics.projectedWidth;
  const front = addBox(parent, roofMat, roofWidth, 0.13, slopeLength, 0, ridgeY - rise / 2, halfSpan / 2);
  front.rotation.x = angle; front.name = 'RoofSlope';
  const back = addBox(parent, roofMat, roofWidth, 0.13, slopeLength, 0, ridgeY - rise / 2, -halfSpan / 2);
  back.rotation.x = -angle; back.name = 'RoofSlope';
  for (const sign of [-1, 1]) addBox(parent, shared.edge, roofWidth, 0.14, 0.09, 0, eaveY - 0.06, sign * halfSpan, { name: 'Fascia' });
  const ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, roofWidth + 0.06, 12), shared.ridge);
  ridge.rotation.z = Math.PI / 2;
  ridge.position.set(0, ridgeY + 0.05, 0);
  ridge.castShadow = true; ridge.name = 'RoofRidge';
  parent.add(ridge);
  const shape = new THREE.Shape();
  const D = floor.depth;
  shape.moveTo(-D / 2, 0);
  shape.lineTo(D / 2, 0);
  shape.lineTo(0, rise);
  shape.closePath();
  const geometry = new THREE.ShapeGeometry(shape);
  const mat = new THREE.MeshStandardMaterial({ color: '#f1ede3', roughness: 0.9, side: THREE.DoubleSide });
  for (const sign of [-1, 1]) {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.rotation.y = Math.PI / 2;
    mesh.position.set(sign * (floor.width / 2 - floor.wallThickness / 2), baseY + 0.02, 0);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = 'Gable';
    parent.add(mesh);
  }
}

function flatRoof(parent, floor, roof, roofMat, baseY) {
  const t = 0.16, parapetH = 0.9;
  const finish = cachedMaterial('terrace:' + roof.color, () => new THREE.MeshStandardMaterial({ map: floorTexture('tile', roof.color, floor.width / 0.9, floor.depth / 0.9), roughness: 0.6 }));
  addBox(parent, finish, floor.width, 0.035, floor.depth, 0, baseY + 0.14, 0, { name: 'TerraceFinish', cast: false });
  addBox(parent, wallMaterial('#efece4'), floor.width, parapetH, t, 0, baseY + parapetH / 2, -floor.depth / 2 + t / 2, { name: 'Parapet' });
  addBox(parent, wallMaterial('#efece4'), floor.width, parapetH, t, 0, baseY + parapetH / 2, floor.depth / 2 - t / 2, { name: 'Parapet' });
  addBox(parent, wallMaterial('#efece4'), t, parapetH, floor.depth, -floor.width / 2 + t / 2, baseY + parapetH / 2, 0, { name: 'Parapet' });
  addBox(parent, wallMaterial('#efece4'), t, parapetH, floor.depth, floor.width / 2 - t / 2, baseY + parapetH / 2, 0, { name: 'Parapet' });
}

function buildRoof(parent, floors, building) {
  const top = floors.at(-1);
  const roof = building.roof;
  if (!top) return;
  const baseY = roofBaseElevation(floors);
  const metrics = roofMetrics(top, roof);
  const roofMat = cachedMaterial('roof:' + roof.style + ':' + roof.color, () => new THREE.MeshStandardMaterial({
    map: roofTexture(roof.color, 3, 3),
    roughness: 0.78, side: THREE.DoubleSide,
  }));
  const group = new THREE.Group();
  group.name = 'Roof';
  if (roof.style === 'hip') hipRoof(group, top, roof, roofMat, baseY);
  else if (roof.style === 'flat') flatRoof(group, top, roof, roofMat, baseY);
  else gableRoof(group, top, roof, roofMat, baseY);
  // rainwater gutters and downpipes
  const gutter = roof.gutter;
  const eaveY = baseY + 0.04;
  const A = metrics.projectedWidth / 2, B = metrics.projectedDepth / 2;
  if (roof.style !== 'flat') {
    addBox(group, shared.gutter, A * 2, 0.08, 0.1, 0, eaveY, B + 0.02, { name: 'Gutter' });
    addBox(group, shared.gutter, A * 2, 0.08, 0.1, 0, eaveY, -B - 0.02, { name: 'Gutter' });
  } else {
    for (const sz of [-1, 1]) addBox(group, shared.gutter, floor_width(top) + 0.16, 0.08, 0.1, 0, eaveY, sz * (top.depth / 2 + 0.03), { name: 'Gutter' });
  }
  const pipeCount = clamp(Math.round(gutter.downpipes), 0, 8);
  const pipePositions = [
    [-A + 0.12, B], [A - 0.12, B], [-A + 0.12, -B], [A - 0.12, -B],
    [-A / 2, B], [A / 2, B], [-A / 2, -B], [A / 2, -B],
  ];
  const topY = eaveY;
  const bottomY = floors[0].elevation + 0.02;
  for (let i = 0; i < pipeCount; i++) {
    const [x, z] = pipePositions[i];
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, Math.max(0.2, topY - bottomY), 8), shared.gutter);
    pipe.position.set(x, (topY + bottomY) / 2, z);
    pipe.castShadow = true; pipe.name = 'Downpipe';
    group.add(pipe);
  }
  parent.add(group);
}

function floor_width(floor) { return floor.width; }

function addFoundation(parent, site, floors, building) {
  const floor0 = floors[0];
  if (!floor0) return;
  const foundation = building.foundation;
  const top = floor0.elevation - floor0.slabThickness;
  const bottom = Math.min(site.groundElevation - 0.15, top - foundation.slabThickness);
  const group = new THREE.Group();
  group.name = 'Foundation';
  addBox(group, shared.concrete, floor0.width + 0.5, top - bottom, floor0.depth + 0.5, 0, (top + bottom) / 2, 0, { name: 'FoundationSlab' });
  const columns = structuralLayout(floor0).columns;
  const footingTop = top;
  const footingBottom = Math.min(site.groundElevation - 0.2, top - foundation.footingDepth);
  for (const column of columns) {
    addBox(group, shared.footing, foundation.footingWidth, Math.max(0.2, footingTop - footingBottom), foundation.footingWidth, column.x, (footingTop + footingBottom) / 2, column.z, { name: 'Footing' });
  }
  parent.add(group);
}

function addStructure(parent, floor, structureConfig = {}) {
  const layout = structuralLayout(floor);
  const size = Number(structureConfig.columnSize) || 0.3;
  const group = new THREE.Group();
  group.name = 'Structure_' + floor.level;
  for (const column of layout.columns) {
    addBox(group, shared.concrete, size, floor.wallHeight, size, column.x, floor.elevation + floor.wallHeight / 2, column.z, { name: 'Column_' + floor.level });
  }
  const beamDepth = Number(structureConfig.beamDepth) || 0.34;
  const y = floor.elevation + floor.wallHeight - beamDepth / 2;
  const W = floor.width, D = floor.depth;
  addBox(group, shared.concrete, W, beamDepth, 0.2, 0, y, -D / 2 + 0.25, { name: 'Beam_' + floor.level });
  addBox(group, shared.concrete, W, beamDepth, 0.2, 0, y, D / 2 - 0.25, { name: 'Beam_' + floor.level });
  addBox(group, shared.concrete, 0.2, beamDepth, D, -W / 2 + 0.25, y, 0, { name: 'Beam_' + floor.level });
  addBox(group, shared.concrete, 0.2, beamDepth, D, W / 2 - 0.25, y, 0, { name: 'Beam_' + floor.level });
  parent.add(group);
}

function addExterior(parent, site, floors) {
  const floor0 = floors[0];
  if (!floor0) return;
  const group = new THREE.Group();
  group.name = 'Exterior';
  const deck = deckRect(floor0);
  addBox(group, shared.deck, deck.width, 0.28, 1.65, deck.centerX, floor0.elevation - 0.16, floor0.depth / 2 + 0.825, { name: 'Deck' });
  const stepMat = cachedMaterial('step', () => new THREE.MeshStandardMaterial({ color: '#cfc6b6', roughness: 0.85 }));
  addBox(group, stepMat, Math.min(2.6, deck.width * 0.6), 0.2, 0.38, 0, floor0.elevation - 0.2, floor0.depth / 2 + 1.84, { name: 'Step' });
  addBox(group, stepMat, Math.min(2.9, deck.width * 0.68), 0.16, 0.38, 0, floor0.elevation - 0.28, floor0.depth / 2 + 2.2, { name: 'Step' });
  for (let i = 0; i < 3; i++) {
    addBox(group, shared.stone, 1.15 - i * 0.06, 0.05, 0.52, -i * 0.08, siteGroundTop(site) + 0.005, floor0.depth / 2 + 2.95 + i * 0.72, { name: 'PathStone', cast: false });
  }
  for (const sign of [-1, 1]) {
    const px = deck.centerX + sign * (deck.width / 2 + 0.5);
    addBox(group, shared.planter, 1.35, 0.34, 0.46, px, siteGroundTop(site) + 0.1, floor0.depth / 2 + 1.1, { name: 'Planter' });
    for (let i = 0; i < 3; i++) {
      const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 1), shared.bush);
      bush.position.set(px - 0.4 + i * 0.4, siteGroundTop(site) + 0.3, floor0.depth / 2 + 1.1 + (i % 2) * 0.04);
      bush.castShadow = true; bush.receiveShadow = true;
      group.add(bush);
    }
  }
  const canopyY = Math.min(2.5, floor0.elevation + floor0.wallHeight - 0.2);
  addBox(group, wallMaterial('#efeae0'), 2.7, 0.1, 1.3, 0, canopyY, floor0.depth / 2 + 0.65, { name: 'PorchCanopy' });
  for (const sign of [-1, 1]) addBox(group, shared.timber, 0.09, canopyY - 0.04, 0.09, sign * 1.18, (canopyY + 0.04) / 2, floor0.depth / 2 + 1.16, { name: 'PorchPost' });
  parent.add(group);
}

export function buildArchitecture(options = {}) {
  const site = options.site || { width: 30, depth: 26, groundElevation: -0.24, soil: 'loam' };
  const building = options.building || { roof: { style: 'gable', pitchDeg: 30, overhang: 0.55, color: '#ad5b3e', gutter: { downpipes: 0 } }, foundation: {}, structure: {} };
  const floors = options.floors || [];
  const activeFloor = clamp(Math.round(Number(options.activeFloor) || 0), 0, Math.max(0, floors.length - 1));
  const section = ['none', 'floor', 'vertical'].includes(options.section) ? options.section : 'none';
  const isolateFloor = Boolean(options.isolateFloor);
  const showRoof = options.showRoof !== false;
  const showCeilings = options.showCeilings !== false;
  const showSlabs = options.showSlabs !== false;
  const showWalls = options.showWalls !== false;
  const showStructure = options.showStructure !== false;
  const group = new THREE.Group();
  group.name = 'House architecture';
  const collidersByFloor = [];
  const playerCollidersByFloor = [];
  const stairsByPair = {};
  for (let f = 0; f < floors.length; f++) {
    collidersByFloor[f] = wallCollidersForFloor(floors[f]);
    playerCollidersByFloor[f] = [...collidersByFloor[f]];
  }
  for (let f = 0; f < floors.length - 1; f++) {
    const stair = stairLayoutForPair(floors, f);
    stairsByPair[f] = stair;
    if (!stair) continue;
    const footprint = stairFootprint(stair);
    collidersByFloor[f].push({ ...footprint, stair: true });
    playerCollidersByFloor[f].push({ minX: stair.x1 - 0.04, maxX: stair.x1 + 0.06, minZ: stair.zTop, maxZ: stair.zBottom, stairGuard: true });
    if (f + 1 < floors.length) {
      collidersByFloor[f + 1].push({ ...footprint, stair: true });
      playerCollidersByFloor[f + 1].push({ minX: stair.x1 - 0.04, maxX: stair.x1 + 0.06, minZ: stair.zTop, maxZ: stair.zBottom, stairGuard: true });
      const guardZ = stairGuardZ(stair);
      playerCollidersByFloor[f + 1].push({ minX: stair.x0, maxX: stair.x1, minZ: guardZ - 0.04, maxZ: guardZ + 0.06, stairGuard: true });
    }
  }
  const visibleFloor = f => {
    if (isolateFloor) return f === activeFloor;
    if (section === 'floor') return f <= activeFloor;
    return true;
  };
  if (!isolateFloor) addExterior(group, site, floors);
  addFoundation(group, site, floors, building);
  for (let f = 0; f < floors.length; f++) {
    if (!visibleFloor(f)) continue;
    const floor = floors[f];
    const layout = planLayout(floor);
    const finishMat = finishMaterial(floor.floorFinish, floor.width, floor.depth);
    const hole = f > 0 ? stairWellForFloor(floors, f) : null;
    if (showSlabs) addSlabPieces(group, floor, finishMat, hole);
    if (showCeilings && section === 'none' && !isolateFloor) addCeiling(group, floor, stairsByPair);
    if (showWalls) {
      const wallGroup = new THREE.Group();
      wallGroup.name = 'Walls_' + f;
      const hideFront = section !== 'none' || isolateFloor;
      const wallMat = wallMaterial(floor.wallColor);
      for (const [key, spec] of Object.entries(layout.walls)) {
        if (key === 'front' && hideFront) continue;
        buildWallGeometry(wallGroup, spec, floor, { wall: wallMat, frames: shared.frame, timber: shared.timber }, 'Wall_' + f + '_' + key);
      }
      group.add(wallGroup);
    }
    if (showStructure) {
      const structural = new THREE.Group();
      structural.name = 'Structural_' + f;
      addStructure(structural, floor, building.structure);
      group.add(structural);
    }
    if (floor.balcony && section !== 'none') addBalcony(group, floor);
    else if (floor.balcony && section === 'none') addBalcony(group, floor);
  }
  for (let f = 0; f < floors.length - 1; f++) {
    const stair = stairsByPair[f];
    if (!stair) continue;
    const show = !isolateFloor && (visibleFloor(f + 1) || (section === 'floor' && f === activeFloor));
    if (show) addStairs(group, floors, f, visibleFloor(f + 1));
  }
  if (section === 'none' && !isolateFloor && showRoof) buildRoof(group, floors, building);
  const boundsByFloor = floors.map(floor => interiorBounds(floor));
  return {
    group,
    collidersByFloor,
    playerCollidersByFloor,
    boundsByFloor,
    stairsByPair,
    trees: [],
    meta: {
      floors: floors.length,
      activeFloor,
      section,
      isolateFloor,
      visibleFloors: floors.filter((_, f) => visibleFloor(f)).length,
      hasRoof: section === 'none' && !isolateFloor && showRoof,
      hasCeilings: showCeilings && section === 'none' && !isolateFloor,
      hasSlabs: showSlabs,
      floorTops: floors.map(floor => floor.elevation),
      clearHeights: floors.map((floor, f) => (floors[f + 1] ? floors[f + 1].elevation - floors[f + 1].slabThickness : floor.elevation + floor.wallHeight) - floor.elevation),
      stairCount: Object.keys(stairsByPair).length,
      roof: floors.at(-1) ? roofMetrics(floors.at(-1), building.roof) : null,
      totalProjectedRoofArea: floors.at(-1) ? roofMetrics(floors.at(-1), building.roof).projectedArea : 0,
      stairHoleArea: Object.values(stairsByPair).reduce((sum, stair) => sum + (stair?.valid ? stairHoleArea(stair) : 0), 0),
      structure: { columnSize: building.structure?.columnSize || 0.24, beamDepth: building.structure?.beamDepth || 0.32, liveLoadKPa: building.structure?.liveLoadKPa || 2 },
      buildingBounds: buildingBounds(floors),
    },
  };
}
