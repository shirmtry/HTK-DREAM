import * as THREE from 'three';
import {
  SLAB_THICKNESS, WALL_THICKNESS, FLOOR_BASE, FLOOR_FINISHES, floorTop, ceilingBase,
  stairLayout, stairWell, gableRise, deckRect, subtractRect, interiorBounds, clamp,
} from './building.js';

const wallMaterial = () => new THREE.MeshStandardMaterial({ color: '#f6f2e9', roughness: 0.9 });
const innerWallMaterial = () => new THREE.MeshStandardMaterial({ color: '#f8f5ee', roughness: 0.9 });
const structureMaterial = () => new THREE.MeshStandardMaterial({ color: '#ebe7dd', roughness: 0.95 });
const frameMaterial = () => new THREE.MeshStandardMaterial({ color: '#faf7f0', roughness: 0.5 });
const timberMaterial = () => new THREE.MeshStandardMaterial({ color: '#b58558', roughness: 0.78 });
const darkMetal = () => new THREE.MeshStandardMaterial({ color: '#5d6058', roughness: 0.35, metalness: 0.55 });
const glassMaterial = () => new THREE.MeshStandardMaterial({ color: '#cfe1e6', roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide });
const copingMaterial = () => new THREE.MeshStandardMaterial({ color: '#e3ded2', roughness: 0.7 });

function hexToRgb(hex) {
  const value = parseInt(String(hex || '#c8a678').replace('#', ''), 16);
  if (!Number.isFinite(value)) return [200, 166, 120];
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function tint(hex, factor) {
  const [r, g, b] = hexToRgb(hex);
  return [clamp(Math.round(r * factor), 0, 255), clamp(Math.round(g * factor), 0, 255), clamp(Math.round(b * factor), 0, 255)];
}

function hash(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function makeTexture(size, painter, repeatX = 1, repeatY = 1) {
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
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export function floorTexture(kind, color, repeatX = 1, repeatY = 1) {
  const size = 128;
  const rgb = hexToRgb(color);
  return makeTexture(size, (x, y) => {
    if (kind === 'tile') {
      if (x % 32 < 2 || y % 32 < 2) return tint(color, 0.76);
      const bevel = (x % 32 === 2 || y % 32 === 2) ? 0.94 : 1;
      return [rgb[0] * bevel, rgb[1] * bevel, rgb[2] * bevel];
    }
    if (kind === 'marble') {
      const vein = Math.sin((x + y * 0.72) * 0.065 + Math.sin(x * 0.035) * 2.1 + Math.sin(y * 0.025) * 1.4);
      const shade = 0.93 + 0.05 * vein + (hash(x, y) - 0.5) * 0.025;
      const cool = vein < -0.86 ? 0.86 : 1;
      return [rgb[0] * shade * cool, rgb[1] * shade * cool, rgb[2] * shade * cool];
    }
    if (kind === 'terrazzo') {
      const cell = hash(Math.floor(x / 4), Math.floor(y / 4));
      const shade = 0.97 + (hash(x, y) - 0.5) * 0.05;
      let factor = [1, 1, 1];
      if (cell > 0.87) factor = [0.78, 0.72, 0.64];
      else if (cell > 0.78) factor = [1.06, 1.03, 0.97];
      return [rgb[0] * shade * factor[0], rgb[1] * shade * factor[1], rgb[2] * shade * factor[2]];
    }
    if (kind === 'concrete') {
      const shade = 0.92 + (hash(Math.floor(x / 3), Math.floor(y / 3)) - 0.5) * 0.09 + (hash(x, y) - 0.5) * 0.04;
      const joint = (x % 64 < 2 || y % 64 < 2) ? 0.86 : 1;
      return [rgb[0] * shade * joint, rgb[1] * shade * joint, rgb[2] * shade * joint];
    }
    const plankRow = Math.floor(y / 16);
    const offset = (plankRow % 2) * 20;
    const seam = (y % 16 < 1 || (x + offset) % 40 < 1) ? 0.7 : 1;
    const grain = 0.92 + 0.07 * Math.sin((x + offset) * 0.22 + y * 0.37 + plankRow * 1.7) + (hash(x, y) - 0.5) * 0.05;
    const tone = 0.96 + ((plankRow * 37) % 7) * 0.012;
    return [rgb[0] * grain * seam * tone, rgb[1] * grain * seam * tone, rgb[2] * grain * seam * tone];
  }, repeatX, repeatY);
}

function roofTexture(repeatX, repeatY) {
  const size = 128;
  return makeTexture(size, (x, y) => {
    const row = Math.floor(y / 16);
    const shift = (row % 2) * 12;
    const col = (x + shift) % 24;
    const curve = 0.78 + 0.24 * Math.abs(Math.sin((col / 24) * Math.PI));
    const seam = (y % 16 < 2 || col < 2) ? 0.72 : 1;
    const variation = 0.94 + ((row * 13 + Math.floor((x + shift) / 24) * 7) % 5) * 0.016;
    return [184 * curve * seam * variation, 90 * curve * seam * variation, 60 * curve * seam * variation];
  }, repeatX, repeatY);
}

function finishMaterial(finish, width, depth) {
  const definition = FLOOR_FINISHES.find(entry => entry.id === finish?.material) || FLOOR_FINISHES[0];
  const color = finish?.color || definition.color;
  const repeatX = width / (definition.id === 'tile' ? 0.8 : definition.id === 'wood' ? 2.2 : 2.2);
  const repeatY = depth / (definition.id === 'tile' ? 0.8 : definition.id === 'wood' ? 2.2 : 2.2);
  return new THREE.MeshStandardMaterial({
    map: floorTexture(definition.id, color, repeatX, repeatY),
    roughness: definition.id === 'marble' ? 0.32 : definition.id === 'tile' ? 0.42 : 0.72,
    metalness: definition.id === 'marble' ? 0.06 : 0,
    name: 'Finish_' + definition.id,
  });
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

function addWindowUnit(parent, { axis, fixed, a, b, y0, y1, frames, glass }) {
  const width = b - a, height = y1 - y0;
  if (width < 0.15 || height < 0.15) return;
  const unit = new THREE.Group();
  const bar = 0.055;
  const addBar = (w, h, d, x, y) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), frames);
    mesh.position.set(x, y, 0);
    unit.add(mesh);
  };
  const pane = new THREE.Mesh(new THREE.BoxGeometry(width - 0.06, height - 0.06, 0.016), glass);
  pane.castShadow = false;
  unit.add(pane);
  addBar(width, bar, WALL_THICKNESS * 0.85, 0, height / 2 - bar / 2);
  addBar(width, bar, WALL_THICKNESS * 0.85, 0, -height / 2 + bar / 2);
  addBar(bar, height, WALL_THICKNESS * 0.85, -width / 2 + bar / 2, 0);
  addBar(bar, height, WALL_THICKNESS * 0.85, width / 2 - bar / 2, 0);
  if (width > 1.25) addBar(bar * 0.75, height - 0.02, WALL_THICKNESS * 0.5, 0, 0);
  addBar(width + 0.12, 0.045, WALL_THICKNESS + 0.12, 0, -height / 2 - 0.022);
  const cy = (y0 + y1) / 2;
  if (axis === 'x') unit.position.set((a + b) / 2, cy, fixed);
  else { unit.rotation.y = Math.PI / 2; unit.position.set(fixed, cy, (a + b) / 2); }
  parent.add(unit);
}

function planLayout(house) {
  const W = house.width, D = house.depth, H = house.height;
  const sx = W / 12, sz = D / 10;
  const partitionX = 1.7 * sx;
  const entryWidth = Math.min(1.6, W * 0.16);
  const winSill = 0.82;
  const winHeight = clamp(H - winSill - 0.22, 0.6, 1.55);
  const highSill = clamp(H * 0.32, 0.75, 1.05);
  const highHeight = clamp(H - highSill - 0.22, 0.6, 1.75);
  const doorHeight = Math.min(2.2, H - 0.2);
  const backWindows = [
    { center: -2.9 * sx, width: Math.min(2.7 * sx, W * 0.3), sill: winSill, height: winHeight, type: 'window' },
    { center: 3.8 * sx, width: Math.min(2.25 * sx, W * 0.26), sill: winSill, height: winHeight, type: 'window' },
  ];
  const rightWindows = [
    { center: -2.45 * sz, width: Math.min(2.15 * sz, D * 0.3), sill: winSill, height: winHeight, type: 'window' },
    { center: 2.5 * sz, width: Math.min(1.5 * sz, D * 0.22), sill: winSill, height: winHeight, type: 'window' },
  ];
  const leftWindows = [
    { center: -2.6 * sz, width: Math.min(1.8 * sz, D * 0.26), sill: winSill, height: winHeight, type: 'window' },
    { center: 1.3 * sz, width: Math.min(2.5 * sz, D * 0.32), sill: winSill, height: winHeight, type: 'window' },
  ];
  const frontGroundWindows = [
    { center: -3.3 * sx, width: Math.min(2.2 * sx, W * 0.22), sill: winSill, height: winHeight, type: 'window' },
    { center: 3.3 * sx, width: Math.min(2.0 * sx, W * 0.2), sill: winSill, height: winHeight, type: 'window' },
  ];
  const frontUpperWindows = [
    { center: -3.4 * sx, width: Math.min(2.1 * sx, W * 0.22), sill: highSill, height: highHeight, type: 'window' },
    { center: 0, width: Math.min(1.7, W * 0.16), sill: 0.28, height: clamp(H - 0.55, 1.2, 2.15), type: 'window' },
    { center: 3.4 * sx, width: Math.min(1.9 * sx, W * 0.2), sill: highSill, height: highHeight, type: 'window' },
  ];
  const doorX = Math.min(W / 2 - 0.9, partitionX + 1.45 * sx);
  const partitionDoors = [
    { center: -1.05 * sz, width: 1.0, sill: 0, height: Math.min(2.1, H - 0.25), type: 'door' },
    { center: 2.0 * sz, width: 1.0, sill: 0, height: Math.min(2.1, H - 0.25), type: 'door' },
  ];
  return {
    W, D, H, sx, sz, partitionX, entryWidth, doorX,
    walls: floor => ({
      back: { axis: 'x', fixed: -D / 2, start: -W / 2, end: W / 2, openings: backWindows },
      left: { axis: 'z', fixed: -W / 2, start: -D / 2, end: D / 2, openings: leftWindows },
      right: { axis: 'z', fixed: W / 2, start: -D / 2, end: D / 2, openings: rightWindows },
      front: {
        axis: 'x', fixed: D / 2, start: -W / 2, end: W / 2,
        openings: floor === 0
          ? [{ center: 0, width: entryWidth, sill: 0, height: doorHeight, type: 'door' }, ...frontGroundWindows]
          : frontUpperWindows,
      },
      partition: { axis: 'z', fixed: partitionX, start: -D / 2, end: D / 2, openings: partitionDoors },
      cross: { axis: 'x', fixed: 0, start: partitionX, end: W / 2, openings: [{ center: doorX, width: 1.0, sill: 0, height: Math.min(2.1, H - 0.25), type: 'door' }] },
    }),
  };
}

function addSegmentCollider(list, axis, fixed, a, b) {
  if (b - a < 0.02) return;
  const half = WALL_THICKNESS / 2;
  if (axis === 'x') list.push({ minX: a, maxX: b, minZ: fixed - half, maxZ: fixed + half });
  else list.push({ minX: fixed - half, maxX: fixed + half, minZ: a, maxZ: b });
}

function wallCollidersForFloor(layout, floor) {
  const result = [];
  const walls = layout.walls(floor);
  for (const spec of Object.values(walls)) {
    const doors = spec.openings.filter(opening => opening.type === 'door').sort((a, b) => a.center - b.center);
    let cursor = spec.start;
    for (const door of doors) {
      const a = clamp(door.center - door.width / 2, spec.start, spec.end);
      const b = clamp(door.center + door.width / 2, spec.start, spec.end);
      addSegmentCollider(result, spec.axis, spec.fixed, cursor, a);
      cursor = b;
    }
    addSegmentCollider(result, spec.axis, spec.fixed, cursor, spec.end);
  }
  return result;
}

function buildWallGeometry(parent, spec, base, height, materials, name) {
  const { axis, fixed, start, end, openings } = spec;
  const y0 = base, y1 = base + height;
  const add = (a, b, bottom, top) => {
    if (b - a < 0.012 || top - bottom < 0.012) return;
    const geometry = axis === 'x'
      ? new THREE.BoxGeometry(b - a, top - bottom, WALL_THICKNESS)
      : new THREE.BoxGeometry(WALL_THICKNESS, top - bottom, b - a);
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
    const oy0 = base + (opening.sill || 0);
    const oy1 = Math.min(y1, oy0 + opening.height);
    if (oy0 > y0 + 0.01) add(a, b, y0, oy0);
    if (oy1 < y1 - 0.01) add(a, b, oy1, y1);
    if (opening.type === 'window') {
      addWindowUnit(parent, { axis, fixed, a, b, y0: oy0, y1: oy1, frames: materials.frames, glass: materials.glass });
    } else {
      const trim = 0.065;
      const addTrim = (ta, tb, ty0, ty1) => {
        const t = WALL_THICKNESS + 0.05;
        const geometry = axis === 'x' ? new THREE.BoxGeometry(tb - ta, ty1 - ty0, t) : new THREE.BoxGeometry(t, ty1 - ty0, tb - ta);
        const mesh = new THREE.Mesh(geometry, materials.timber);
        mesh.position.set(axis === 'x' ? (ta + tb) / 2 : fixed, (ty0 + ty1) / 2, axis === 'x' ? fixed : (ta + tb) / 2);
        mesh.castShadow = true;
        parent.add(mesh);
      };
      addTrim(a - trim, a, oy0, oy1 + trim);
      addTrim(b, b + trim, oy0, oy1 + trim);
      addTrim(a - trim, b + trim, oy1, oy1 + trim);
    }
    cursor = b;
  }
  add(cursor, end, y0, y1);
  if (materials.skirting) add(start, end, y0, y0 + 0.07);
}

function buildStairs(parent, house, floor, { guard = true } = {}) {
  const s = stairLayout(house);
  const base = floorTop(house, floor);
  const group = new THREE.Group();
  group.name = 'Stair_' + floor;
  const treadMat = new THREE.MeshStandardMaterial({ color: '#b88b5d', roughness: 0.7 });
  const riserMat = new THREE.MeshStandardMaterial({ color: '#efece4', roughness: 0.9 });
  const railMat = darkMetal();
  const railGlass = new THREE.MeshStandardMaterial({ color: '#cfe1e6', roughness: 0.1, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide });
  const railWood = new THREE.MeshStandardMaterial({ color: '#a97c52', roughness: 0.65 });
  const inset = 0.05;
  const width = s.width - inset * 2;
  const centerX = (s.x0 + s.x1) / 2;
  for (let i = 0; i < s.steps; i++) {
    const top = base + (i + 1) * s.rise;
    const zCenter = s.zBottom - (i + 0.5) * s.run;
    addBox(group, treadMat, width, 0.055, s.run + 0.025, centerX, top - 0.0275, zCenter);
    addBox(group, riserMat, width - 0.02, Math.max(0.02, s.rise - 0.055), 0.028, centerX, top - s.rise / 2 - 0.014, s.zBottom - (i + 1) * s.run + 0.015, { cast: false });
  }
  const length = Math.hypot(s.totalRun, s.pitch);
  const angle = Math.atan2(s.pitch, s.totalRun);
  const railX = s.x1 - 0.035;
  for (let step = 0; step < s.steps; step += 4) {
    const top = base + (step + 0.5) * s.rise;
    const z = s.zBottom - (step + 0.5) * s.run;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.0, 0.04), railMat);
    post.position.set(railX, top + 0.5, z);
    post.castShadow = true;
    group.add(post);
  }
  const handrail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.055, length), railWood);
  handrail.position.set(railX, base + s.pitch / 2 + 0.98, (s.zBottom + s.zTop) / 2);
  handrail.rotation.x = angle;
  handrail.castShadow = true;
  group.add(handrail);
  const balustrade = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.78, length - 0.3), railGlass);
  balustrade.position.set(railX, base + s.pitch / 2 + 0.5, (s.zBottom + s.zTop) / 2);
  balustrade.rotation.x = angle;
  balustrade.castShadow = false;
  group.add(balustrade);
  parent.add(group);
  if (guard && floor + 1 < house.floors) {
    const topY = floorTop(house, floor + 1);
    const guardGroup = new THREE.Group();
    guardGroup.name = 'StairGuard_' + floor;
    const railH = 0.98;
    const addGuard = (x0, x1, z0, z1) => {
      const w = x1 - x0, d = z1 - z0;
      const glass = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.016, w - 0.02), 0.74, Math.max(0.016, d - 0.02)), railGlass);
      glass.position.set((x0 + x1) / 2, topY + 0.45, (z0 + z1) / 2);
      glass.castShadow = false;
      guardGroup.add(glass);
      const top = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.045, w), 0.05, Math.max(0.045, d)), railWood);
      top.position.set((x0 + x1) / 2, topY + railH - 0.025, (z0 + z1) / 2);
      top.castShadow = true;
      guardGroup.add(top);
    };
    addGuard(s.x1 - 0.03, s.x1 + 0.03, s.zTop, s.zBottom);
    addGuard(s.x0, s.x1, s.zBottom - 0.03, s.zBottom + 0.03);
    for (const z of [s.zTop + 0.04, s.zBottom - 0.04]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.045, railH, 0.045), railMat);
      post.position.set(s.x1, topY + railH / 2, z);
      post.castShadow = true;
      guardGroup.add(post);
    }
    parent.add(guardGroup);
  }
  return group;
}

function buildRoof(parent, house) {
  const group = new THREE.Group();
  group.name = 'Roof';
  const baseY = ceilingBase(house, house.floors - 1) + SLAB_THICKNESS;
  const W = house.width, D = house.depth;
  if (house.roofStyle === 'flat') {
    const parapetH = 0.88, t = 0.16;
    const finish = new THREE.MeshStandardMaterial({ map: floorTexture('tile', '#cfc6b4', W / 0.9, D / 0.9), roughness: 0.6 });
    addBox(group, finish, W - t * 2, 0.035, D - t * 2, 0, baseY + 0.0175, 0, { name: 'TerraceFinish', cast: false });
    addBox(group, wallMaterial(), W, parapetH, t, 0, baseY + parapetH / 2, -D / 2 + t / 2, { name: 'Parapet' });
    addBox(group, wallMaterial(), W, parapetH, t, 0, baseY + parapetH / 2, D / 2 - t / 2, { name: 'Parapet' });
    addBox(group, wallMaterial(), t, parapetH, D - t * 2, -W / 2 + t / 2, baseY + parapetH / 2, 0, { name: 'Parapet' });
    addBox(group, wallMaterial(), t, parapetH, D - t * 2, W / 2 - t / 2, baseY + parapetH / 2, 0, { name: 'Parapet' });
    const coping = copingMaterial();
    addBox(group, coping, W + 0.08, 0.06, t + 0.08, 0, baseY + parapetH + 0.03, -D / 2 + t / 2, { name: 'ParapetCoping' });
    addBox(group, coping, W + 0.08, 0.06, t + 0.08, 0, baseY + parapetH + 0.03, D / 2 - t / 2, { name: 'ParapetCoping' });
    addBox(group, coping, t + 0.08, 0.06, D - t * 2, -W / 2 + t / 2, baseY + parapetH + 0.03, 0, { name: 'ParapetCoping' });
    addBox(group, coping, t + 0.08, 0.06, D - t * 2, W / 2 - t / 2, baseY + parapetH + 0.03, 0, { name: 'ParapetCoping' });
  } else {
    const rise = gableRise(house);
    const overhang = 0.5;
    const halfSpan = D / 2 + overhang;
    const riseOver = rise * halfSpan / (D / 2);
    const slopeLength = Math.hypot(halfSpan, riseOver);
    const angle = Math.atan2(riseOver, halfSpan);
    const ridgeY = baseY + 0.12 + rise;
    const tile = new THREE.MeshStandardMaterial({ map: roofTexture((W + 1) / 1.1, slopeLength / 1.1), roughness: 0.78 });
    const edge = new THREE.MeshStandardMaterial({ color: '#e9e4d8', roughness: 0.8 });
    const roofW = W + 1.0;
    const front = addBox(group, tile, roofW, 0.13, slopeLength, 0, ridgeY - riseOver / 2, halfSpan / 2);
    front.rotation.x = angle; front.name = 'RoofSlope';
    const back = addBox(group, tile, roofW, 0.13, slopeLength, 0, ridgeY - riseOver / 2, -halfSpan / 2);
    back.rotation.x = -angle; back.name = 'RoofSlope';
    const eaveY = ridgeY - riseOver;
    for (const sign of [-1, 1]) addBox(group, edge, roofW, 0.14, 0.09, 0, eaveY - 0.06, sign * halfSpan, { name: 'Fascia' });
    const ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, roofW + 0.06, 12), new THREE.MeshStandardMaterial({ color: '#9c4f36', roughness: 0.7 }));
    ridge.rotation.z = Math.PI / 2;
    ridge.position.set(0, ridgeY + 0.05, 0);
    ridge.castShadow = true; ridge.name = 'RoofRidge';
    group.add(ridge);
    const shape = new THREE.Shape();
    shape.moveTo(-D / 2, 0); shape.lineTo(D / 2, 0); shape.lineTo(0, rise); shape.closePath();
    const gableGeometry = new THREE.ShapeGeometry(shape);
    const gableMat = new THREE.MeshStandardMaterial({ color: '#f1ede3', roughness: 0.9, side: THREE.DoubleSide });
    for (const sign of [-1, 1]) {
      const mesh = new THREE.Mesh(gableGeometry, gableMat);
      mesh.rotation.y = Math.PI / 2;
      mesh.position.set(sign * (W / 2 - WALL_THICKNESS / 2), baseY, 0);
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.name = 'Gable';
      group.add(mesh);
    }
  }
  parent.add(group);
  return group;
}

function buildTree(x, z, scale, phase) {
  const tree = new THREE.Group();
  tree.name = 'Tree';
  tree.position.set(x, -0.232, z);
  const sway = new THREE.Group();
  tree.add(sway);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#8a6a48', roughness: 0.95 });
  const leafMats = [
    new THREE.MeshStandardMaterial({ color: '#63805a', roughness: 0.9, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: '#738f61', roughness: 0.9, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: '#557353', roughness: 0.9, flatShading: true }),
  ];
  const trunkHeight = 2.5 * scale;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.11 * scale, 0.19 * scale, trunkHeight, 9), trunkMat);
  trunk.position.y = trunkHeight / 2;
  trunk.castShadow = true; trunk.receiveShadow = true;
  sway.add(trunk);
  const blobs = [
    [0, trunkHeight + 0.55 * scale, 0, 1.05 * scale],
    [0.62 * scale, trunkHeight + 0.25 * scale, 0.25 * scale, 0.72 * scale],
    [-0.55 * scale, trunkHeight + 0.4 * scale, -0.28 * scale, 0.78 * scale],
    [0.08 * scale, trunkHeight + 1.2 * scale, -0.1 * scale, 0.68 * scale],
  ];
  blobs.forEach(([bx, by, bz, radius], index) => {
    const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(radius, 1), leafMats[index % leafMats.length]);
    blob.position.set(bx, by, bz);
    blob.castShadow = true; blob.receiveShadow = true;
    sway.add(blob);
  });
  tree.userData.tree = { sway, height: 3.6 * scale, phase, flexibility: 0.9 };
  return tree;
}

function buildExterior(parent, house, { balcony }) {
  const group = new THREE.Group();
  group.name = 'Exterior';
  const deck = deckRect(house);
  const D = house.depth, W = house.width;
  const deckMat = new THREE.MeshStandardMaterial({ map: floorTexture('wood', '#c49a6c', deck.width / 2.0, 1.5), roughness: 0.75 });
  addBox(group, deckMat, deck.width, 0.28, 1.65, deck.centerX, -0.10, D / 2 + 0.825, { name: 'Deck' });
  const stepMat = new THREE.MeshStandardMaterial({ color: '#cfc6b6', roughness: 0.85 });
  addBox(group, stepMat, Math.min(2.6, deck.width * 0.6), 0.2, 0.38, 0, -0.13, D / 2 + 1.84, { name: 'Step' });
  addBox(group, stepMat, Math.min(2.9, deck.width * 0.68), 0.16, 0.38, 0, -0.155, D / 2 + 2.2, { name: 'Step' });
  const stone = new THREE.MeshStandardMaterial({ color: '#d4cfc2', roughness: 0.95 });
  for (let i = 0; i < 3; i++) {
    const slab = addBox(group, stone, 1.15 - i * 0.06, 0.05, 0.52, -i * 0.08, -0.225, D / 2 + 2.95 + i * 0.72, { name: 'PathStone' });
    slab.castShadow = false;
  }
  const planterMat = new THREE.MeshStandardMaterial({ color: '#ded8cb', roughness: 0.9 });
  const bushMat = new THREE.MeshStandardMaterial({ color: '#7b916c', roughness: 0.95, flatShading: true });
  for (const sign of [-1, 1]) {
    const px = deck.centerX + sign * (deck.width / 2 + 0.5);
    addBox(group, planterMat, 1.35, 0.34, 0.46, px, -0.06, D / 2 + 1.1, { name: 'Planter' });
    for (let i = 0; i < 3; i++) {
      const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 1), bushMat);
      bush.position.set(px - 0.4 + i * 0.4, 0.2, D / 2 + 1.1 + (i % 2) * 0.04);
      bush.castShadow = true; bush.receiveShadow = true;
      group.add(bush);
    }
  }
  const canopyMat = new THREE.MeshStandardMaterial({ color: '#efeae0', roughness: 0.85 });
  const postMat = timberMaterial();
  const canopyY = Math.min(2.45, FLOOR_BASE + house.height - 0.15);
  addBox(group, canopyMat, 2.7, 0.1, 1.3, 0, canopyY, D / 2 + 0.65, { name: 'PorchCanopy' });
  for (const sign of [-1, 1]) addBox(group, postMat, 0.09, canopyY - 0.04, 0.09, sign * 1.18, (canopyY + 0.04) / 2, D / 2 + 1.16, { name: 'PorchPost' });
  if (balcony && house.floors >= 2) {
    const balconyY = floorTop(house, 1) - 0.04;
    const balconyGroup = new THREE.Group();
    balconyGroup.name = 'Balcony';
    addBox(balconyGroup, structureMaterial(), 4.5, 0.14, 1.25, 0, balconyY - 0.07, D / 2 + 0.625);
    addBox(balconyGroup, deckMat, 4.44, 0.025, 1.19, 0, balconyY + 0.018, D / 2 + 0.625, { cast: false });
    const railGlass = new THREE.MeshStandardMaterial({ color: '#cfe1e6', roughness: 0.1, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
    const railWood = new THREE.MeshStandardMaterial({ color: '#a97c52', roughness: 0.65 });
    const railH = 0.98;
    addBox(balconyGroup, railGlass, 4.5, 0.72, 0.02, 0, balconyY + 0.42, D / 2 + 1.24, { cast: false });
    addBox(balconyGroup, railGlass, 0.02, 0.72, 1.18, -2.24, balconyY + 0.42, D / 2 + 0.64, { cast: false });
    addBox(balconyGroup, railGlass, 0.02, 0.72, 1.18, 2.24, balconyY + 0.42, D / 2 + 0.64, { cast: false });
    addBox(balconyGroup, railWood, 4.56, 0.055, 0.07, 0, balconyY + railH, D / 2 + 1.24);
    addBox(balconyGroup, railWood, 0.07, 0.055, 1.28, -2.24, balconyY + railH, D / 2 + 0.64);
    addBox(balconyGroup, railWood, 0.07, 0.055, 1.28, 2.24, balconyY + railH, D / 2 + 0.64);
    for (const sign of [-1, 1]) addBox(balconyGroup, darkMetal(), 0.055, railH, 0.055, sign * 2.24, balconyY + railH / 2, D / 2 + 1.24);
    group.add(balconyGroup);
  }
  parent.add(group);
  return group;
}

function computeStructure(house) {
  const layout = planLayout(house);
  const collidersByFloor = [];
  const playerCollidersByFloor = [];
  const stairs = stairLayout(house);
  for (let f = 0; f < house.floors; f++) {
    const floorWalls = wallCollidersForFloor(layout, f);
    collidersByFloor.push([...floorWalls]);
    playerCollidersByFloor.push([...floorWalls]);
  }
  for (let f = 0; f < house.floors - 1; f++) {
    const s = stairs;
    const footprint = { minX: s.x0, maxX: s.x1, minZ: s.zTop, maxZ: s.zBottom, stair: true };
    collidersByFloor[f].push({ ...footprint });
    // Glass balustrade on the open side of the staircase also stops the player
    // from stepping through it sideways on the lower storey.
    playerCollidersByFloor[f].push({ minX: s.x1 - 0.04, maxX: s.x1 + 0.06, minZ: s.zTop, maxZ: s.zBottom, stairGuard: true });
    if (f + 1 < house.floors) {
      collidersByFloor[f + 1].push({ ...footprint });
      playerCollidersByFloor[f + 1].push({ minX: s.x1 - 0.04, maxX: s.x1 + 0.06, minZ: s.zTop, maxZ: s.zBottom, stairGuard: true });
      playerCollidersByFloor[f + 1].push({ minX: s.x0, maxX: s.x1, minZ: s.zBottom - 0.04, maxZ: s.zBottom + 0.06, stairGuard: true });
    }
  }
  return { layout, collidersByFloor, playerCollidersByFloor, stairs };
}

/**
 * Builds the complete multi-storey house: slabs, ceilings, full walls with
 * windows/doors, roof, staircase, balconies, deck, yard trees and colliders.
 */
export function buildArchitecture(options = {}) {
  const house = {
    width: clamp(Number(options.width) || 12, 6, 24),
    depth: clamp(Number(options.depth) || 10, 6, 24),
    height: clamp(Number(options.height) || 2.8, 2.2, 4),
    floors: clamp(Math.round(Number(options.floors) || 1), 1, 3),
    roofStyle: options.roofStyle === 'flat' ? 'flat' : 'gable',
  };
  const cutaway = Boolean(options.cutaway);
  const activeFloor = clamp(Math.round(Number(options.activeFloor) || 0), 0, house.floors - 1);
  const finishes = Array.isArray(options.floorFinishes) ? options.floorFinishes : [];
  const structure = computeStructure(house);
  const { layout, collidersByFloor, playerCollidersByFloor, stairs } = structure;
  const group = new THREE.Group();
  group.name = 'House architecture';
  const frames = frameMaterial();
  const glass = glassMaterial();
  const timber = timberMaterial();
  const skirting = new THREE.MeshStandardMaterial({ color: '#ded7c9', roughness: 0.8 });
  const visibleMax = cutaway ? Math.min(house.floors - 1, activeFloor) : house.floors - 1;
  const treeList = [];

  for (let f = 0; f <= visibleMax; f++) {
    const base = floorTop(house, f);
    const finish = finishes[f] || { material: FLOOR_FINISHES[0].id, color: FLOOR_FINISHES[0].color };
    const finishMat = finishMaterial(finish, house.width, house.depth);
    const hole = f >= 1 ? stairWell(house, f) : null;
    const rect = { minX: -house.width / 2, maxX: house.width / 2, minZ: -house.depth / 2, maxZ: house.depth / 2 };
    const pieces = subtractRect(rect, hole);
    const slabGroup = new THREE.Group();
    slabGroup.name = 'Floor_' + f;
    for (const piece of pieces) {
      const finishThickness = 0.03;
      const thickness = f === 0 ? 0.36 : SLAB_THICKNESS;
      const bodyHeight = thickness - finishThickness;
      const width = piece.maxX - piece.minX, depth = piece.maxZ - piece.minZ;
      const cx = (piece.minX + piece.maxX) / 2, cz = (piece.minZ + piece.maxZ) / 2;
      const finishMesh = addBox(slabGroup, finishMat, width, finishThickness, depth, cx, base - finishThickness / 2, cz, { name: 'FloorFinish_' + f, cast: false });
      finishMesh.userData.finish = finish.material;
      addBox(slabGroup, structureMaterial(), width, bodyHeight, depth, cx, base - finishThickness - bodyHeight / 2, cz, { name: 'Slab_' + f });
    }
    group.add(slabGroup);
    if (f === 0) addBox(group, structureMaterial(), house.width + 0.34, 0.2, house.depth + 0.34, 0, -0.19, 0, { name: 'Foundation', cast: false });

    const wallGroup = new THREE.Group();
    wallGroup.name = 'Walls_' + f;
    const walls = layout.walls(f);
    const hideFront = cutaway && f <= activeFloor;
    for (const [key, spec] of Object.entries(walls)) {
      if (key === 'front' && hideFront) continue;
      const outer = ['back', 'left', 'right', 'front'].includes(key);
      buildWallGeometry(wallGroup, spec, base, house.height, {
        wall: outer ? wallMaterial() : innerWallMaterial(), frames, glass, timber, skirting,
      }, 'Wall_' + f + '_' + key);
    }
    group.add(wallGroup);
  }

  if (!cutaway) {
    const last = house.floors - 1;
    addBox(group, structureMaterial(), house.width, SLAB_THICKNESS, house.depth, 0, ceilingBase(house, last) + SLAB_THICKNESS / 2, 0, { name: 'Ceiling' });
    buildRoof(group, house);
  }

  for (let f = 0; f < house.floors - 1; f++) {
    if (cutaway && f > activeFloor) continue;
    buildStairs(group, house, f, { guard: !cutaway || f + 1 <= activeFloor });
  }

  buildExterior(group, house, { balcony: !cutaway || activeFloor >= 1 });

  const treeScales = [1.0, 0.88, 0.78];
  const treePositions = [
    [-house.width / 2 - 2.4, -house.depth / 2 + 2.0],
    [house.width / 2 + 2.6, -house.depth / 2 + 1.6],
    [-house.width / 2 - 2.7, house.depth / 2 + 2.3],
  ];
  treePositions.forEach(([x, z], index) => {
    const tree = buildTree(x, z, treeScales[index], index * 2.1 + 0.6);
    group.add(tree);
    treeList.push(tree);
  });

  const boundsByFloor = Array.from({ length: house.floors }, () => interiorBounds(house));
  const floorTops = Array.from({ length: house.floors }, (_, f) => floorTop(house, f));

  return {
    group,
    collidersByFloor,
    playerCollidersByFloor,
    boundsByFloor,
    floorTops,
    stairs,
    trees: treeList,
    meta: {
      width: house.width, depth: house.depth, height: house.height, floors: house.floors,
      roofStyle: house.roofStyle, floorTops, stair: stairs, cutaway, activeFloor,
      visibleFloors: visibleMax + 1, hasRoof: !cutaway, hasCeiling: !cutaway,
      roofHeight: house.roofStyle === 'gable' ? gableRise(house) : 0.88,
      totalHeight: ceilingBase(house, house.floors - 1) + SLAB_THICKNESS + (house.roofStyle === 'gable' ? gableRise(house) : 0.88),
    },
  };
}
