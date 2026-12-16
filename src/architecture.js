import * as THREE from 'three';

const WALL_THICKNESS = 0.18;
const material = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.82, ...extra });

function box(group, w, h, d, x, y, z, mat) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function floorTexture(kind) {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      if (kind === 'tile') {
        const seam = x < 2 || y < 2;
        const noise = Math.sin(x * 19 + y * 13) * 2;
        data[i] = seam ? 182 : 202 + noise;
        data[i + 1] = seam ? 188 : 213 + noise;
        data[i + 2] = seam ? 177 : 201 + noise;
      } else {
        const board = Math.floor(x / 32);
        const offset = board % 2 ? 64 : 0;
        const seam = x % 32 === 0 || (y + offset) % 128 === 0;
        const grain = Math.sin(y * 0.15 + Math.sin(x * 0.8) * 0.5) * 3 + Math.sin(x * 2.8 + y * 0.07) * 2;
        const shade = board * 3 + grain;
        data[i] = seam ? 156 : 207 + shade;
        data[i + 1] = seam ? 130 : 177 + shade;
        data[i + 2] = seam ? 100 : 139 + shade;
      }
      data[i + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** All dimensions are metres, and the architectural origin is the centre of the house. */
export function buildArchitecture({ width = 12, depth = 10, height = 2.8, cutaway = true } = {}) {
  const group = new THREE.Group();
  group.name = 'House architecture';
  const colliders = [];
  const sx = width / 12;
  const sz = depth / 10;
  const left = -width / 2;
  const right = width / 2;
  const back = -depth / 2;
  const front = depth / 2;
  const partition = 1.7 * sx;
  const t = WALL_THICKNESS;
  const plaster = material('#ede9df');
  const endCap = material('#faf8f2');
  const foundation = material('#c6c0b4');
  const timber = material('#aa7953');
  const blackMetal = material('#3f453e', { metalness: 0.35, roughness: 0.45 });
  const windowGlass = material('#c7e6e0', { transparent: true, opacity: 0.19, roughness: 0.08, metalness: 0.05, depthWrite: false });
  const woodMap = floorTexture('wood');
  woodMap.repeat.set(width / 1.5, depth / 3);
  const oak = material('#ffffff', { map: woodMap, roughness: 0.66 });
  const tiles = floorTexture('tile');
  tiles.repeat.set(Math.max(1, (right - partition) / 0.6), depth / 1.2);
  const tileMat = material('#ffffff', { map: tiles });

  box(group, width + 0.36, 0.24, depth + 0.36, 0, -0.19, 0, foundation);
  box(group, width, 0.08, depth, 0, -0.035, 0, oak);
  box(group, right - partition - t / 2, 0.012, front - t / 2, (right + partition) / 2, 0.012, front / 2, tileMat);

  function wall(axis, fixed, start, end, wallHeight = height, bottom = 0, collision = true) {
    if (end - start < 0.001 || wallHeight <= 0) return;
    const horizontal = axis === 'x';
    const mesh = box(group, horizontal ? end - start : t, wallHeight, horizontal ? t : end - start, horizontal ? (start + end) / 2 : fixed, bottom + wallHeight / 2, horizontal ? fixed : (start + end) / 2, plaster);
    if (collision) colliders.push(horizontal
      ? { minX: start, maxX: end, minZ: fixed - t / 2, maxZ: fixed + t / 2 }
      : { minX: fixed - t / 2, maxX: fixed + t / 2, minZ: start, maxZ: end });
    if (bottom === 0) {
      box(group, horizontal ? end - start : t + 0.018, 0.075, horizontal ? t + 0.018 : end - start, horizontal ? (start + end) / 2 : fixed, 0.04, horizontal ? fixed : (start + end) / 2, endCap);
    }
    if (wallHeight < height && bottom === 0) {
      box(group, horizontal ? end - start + 0.025 : t + 0.025, 0.035, horizontal ? t + 0.025 : end - start + 0.025, horizontal ? (start + end) / 2 : fixed, wallHeight + 0.017, horizontal ? fixed : (start + end) / 2, endCap);
    }
    return mesh;
  }

  function windowWall(axis, fixed, start, end, openings) {
    let cursor = start;
    const sill = Math.min(0.82, height * 0.3);
    const openingHeight = Math.min(1.48, height - sill - 0.22);
    for (const opening of openings) {
      const a = opening.center - opening.width / 2;
      const b = opening.center + opening.width / 2;
      wall(axis, fixed, cursor, a);
      wall(axis, fixed, a, b, sill);
      wall(axis, fixed, a, b, height - sill - openingHeight, sill + openingHeight, false);
      const horizontal = axis === 'x';
      const point = (along, y) => horizontal ? [along, y, fixed] : [fixed, y, along];
      const mid = (a + b) / 2;
      const glass = box(group, horizontal ? opening.width : 0.025, openingHeight, horizontal ? 0.025 : opening.width, ...point(mid, sill + openingHeight / 2), windowGlass);
      glass.castShadow = false;
      for (const along of [a, mid, b]) {
        box(group, horizontal ? 0.045 : 0.075, openingHeight + 0.08, horizontal ? 0.075 : 0.045, ...point(along, sill + openingHeight / 2), blackMetal);
      }
      for (const y of [sill, sill + openingHeight]) {
        box(group, horizontal ? opening.width + 0.08 : 0.075, 0.045, horizontal ? 0.075 : opening.width + 0.08, ...point(mid, y), blackMetal);
      }
      box(group, horizontal ? opening.width + 0.16 : 0.28, 0.045, horizontal ? 0.28 : opening.width + 0.16, ...point(mid, sill - 0.015), endCap);
      cursor = b;
    }
    wall(axis, fixed, cursor, end);
  }

  windowWall('x', back, left, right, [{ center: -2.9 * sx, width: 2.7 * sx }, { center: 3.8 * sx, width: 2.25 * sx }]);
  windowWall('z', right, back, front, [{ center: -2.45 * sz, width: 2.15 * sz }, { center: 2.5 * sz, width: 1.5 * sz }]);
  if (cutaway) wall('z', left, back, front, 0.65);
  else windowWall('z', left, back, front, [{ center: -2.6 * sz, width: 1.8 * sz }, { center: 1.3 * sz, width: 2.5 * sz }]);
  const entryHalf = Math.min(0.8, width * 0.1);
  wall('x', front, left, -entryHalf, cutaway ? 0.48 : height);
  wall('x', front, entryHalf, right, cutaway ? 0.48 : height);
  if (!cutaway) wall('x', front, -entryHalf, entryHalf, Math.max(0.1, height - 2.2), 2.2, false);
  box(group, entryHalf * 2 + 0.05, 0.035, 0.38, 0, 0.025, front, timber);

  // Two full door passages connect the open living area to the east rooms.
  const doors = [{ center: -1.05 * sz, size: 1.05 }, { center: 2.0 * sz, size: 1.0 }];
  let cursor = back;
  for (const door of doors) {
    const a = door.center - door.size / 2;
    const b = door.center + door.size / 2;
    wall('z', partition, cursor, a, cutaway ? 0.9 : height);
    if (!cutaway) wall('z', partition, a, b, Math.max(0.1, height - 2.15), 2.15, false);
    cursor = b;
  }
  wall('z', partition, cursor, front, cutaway ? 0.9 : height);
  const eastDoor = Math.min(right - 0.9, 4 * sx);
  wall('x', 0, partition, eastDoor - 0.48, cutaway ? 0.75 : height);
  wall('x', 0, eastDoor + 0.48, right, cutaway ? 0.75 : height);
  if (!cutaway) wall('x', 0, eastDoor - 0.48, eastDoor + 0.48, Math.max(0.1, height - 2.15), 2.15, false);

  // Entry deck and planting are deliberately outside the navigable rooms.
  const deckWidth = Math.min(width - 0.7, 6.4 * sx);
  box(group, deckWidth, 0.12, 1.65, -0.4 * sx, -0.12, front + 0.91, material('#b19c7b'));
  for (let i = 0; i < 13; i++) {
    box(group, deckWidth, 0.008, 0.008, -0.4 * sx, -0.054, front + 0.14 + i * 0.125, material('#958365'));
  }
  box(group, 1.9, 0.08, 0.45, 0, -0.19, front + 1.96, foundation);
  for (let i = 0; i < 3; i++) box(group, 1.15, 0.04, 0.5, 0, -0.245, front + 2.6 + i * 0.8, material('#d4cdbf'));
  const planterMat = material('#b6b0a2');
  const soilMat = material('#504b36');
  const leafMat = material('#75896b');
  for (const [x, z, length] of [[left + 1.3 * sx, front + 0.8, 1.6 * sx], [right - 1.2 * sx, front + 0.75, 1.5 * sx]]) {
    box(group, length, 0.34, 0.65, x, -0.04, z, planterMat);
    box(group, length - 0.1, 0.015, 0.55, x, 0.135, z, soilMat);
    for (let n = 0; n < 5; n++) {
      const shrub = new THREE.Mesh(new THREE.IcosahedronGeometry(0.25 + n % 2 * 0.08, 1), leafMat);
      shrub.scale.set(1, 1.2, 0.9);
      shrub.position.set(x - length * 0.34 + n * length * 0.17, 0.36, z);
      shrub.castShadow = true;
      shrub.receiveShadow = true;
      group.add(shrub);
    }
  }

  const rooms = [
    { name: 'Phòng khách', x: (left + partition) / 2, z: front * 0.42, width: partition - left, depth: front },
    { name: 'Bếp & ăn', x: (left + partition) / 2, z: back * 0.5, width: partition - left, depth: -back },
    { name: 'Phòng ngủ', x: (partition + right) / 2, z: back * 0.5, width: right - partition, depth: -back },
    { name: 'Phòng tắm', x: (partition + right) / 2, z: front * 0.5, width: right - partition, depth: front },
  ];
  return { group, colliders, rooms, bounds: { minX: left + t / 2, maxX: right - t / 2, minZ: back + t / 2, maxZ: front - t / 2 } };
}
