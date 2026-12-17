import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildArchitecture } from '../src/architecture.js';
import { CATALOG, defaultFurniture } from '../src/furniture.js';
import { isPositionWalkable, findPath, advanceNPC } from '../src/npc.js';
import {
  makeDefaultProject, normalizeProject, defaultFloorFinishes, footprint, intersects, SnapshotHistory,
  MAX_FURNITURE, MAX_NPCS,
} from '../src/project.js';
import {
  SLAB_THICKNESS, FLOOR_BASE, floorTop, ceilingBase, storyPitch, stairLayout, stairWell, stairSurfaceAt,
  surfacesAt, resolveSurface, floorAtHeight, subtractRect, interiorBounds, gableRise, totalHeight, clamp,
} from '../src/building.js';
import {
  WEATHER_MODES, weatherState, solarPosition, windSpeedFromSetting, windPressurePa, beaufort, MAX_WIND_MS, AIR_DENSITY,
} from '../src/weather.js';
import {
  PLANT_SPECIES, PLANT_DEFAULTS, createPlantVisual, updatePlantVisual, stepPlant, waterPlant,
  plantSwayAmplitude, plantSwayAngle, windDragForce, plantLight, normalizePlantTraits, isPlantType,
} from '../src/plants.js';

const sampleHouse = { width: 12, depth: 10, height: 2.8, floors: 2, roofStyle: 'gable' };
const sampleFinishes = defaultFloorFinishes(2);
const sampleArch = () => buildArchitecture({ ...sampleHouse, floorFinishes: sampleFinishes, cutaway: false, activeFloor: 0 });

test('JSON export/import round trip preserves a complete multi-storey usable project', () => {
  const project = makeDefaultProject(defaultFurniture);
  const imported = normalizeProject(JSON.parse(JSON.stringify(project)), CATALOG);
  assert.equal(imported.version, 2);
  assert.deepEqual(imported.house, project.house);
  assert.deepEqual(imported.floorFinishes, project.floorFinishes);
  assert.deepEqual(imported.furniture, project.furniture);
  assert.deepEqual(imported.npcs, project.npcs);
  assert.deepEqual(imported.settings, project.settings);
  assert.ok(imported.furniture.some(item => item.floor === 1));
  assert.ok(imported.npcs.some(npc => npc.floor === 1));
});

test('version 1 projects migrate to multi-storey format without losing furniture', () => {
  const legacy = {
    version: 1, name: 'Nhà cũ', house: { width: 12, depth: 10, height: 2.8 },
    furniture: [{ id: 'old-plant', type: 'plant', name: 'Cây cũ', x: 1, z: 2, rotation: 0, width: 0.65, depth: 0.65, height: 1.45, color: '#6f865c' }],
    npcs: [{ id: 'old-npc', name: 'Minh', x: 0, z: 0, rotation: 0, color: '#d07854', behavior: 'wander', speed: 1.2 }],
    settings: { time: 45, grid: true, cutaway: true, shadows: true, animateNPCs: true, snap: true },
  };
  const migrated = normalizeProject(legacy, CATALOG);
  assert.equal(migrated.version, 2);
  assert.deepEqual(migrated.house, { width: 12, depth: 10, height: 2.8, floors: 1, roofStyle: 'gable' });
  assert.equal(migrated.floorFinishes.length, 1);
  assert.equal(migrated.furniture[0].floor, 0);
  assert.equal(migrated.npcs[0].floor, 0);
  assert.equal(migrated.furniture[0].id, 'old-plant');
  assert.ok(migrated.furniture[0].growth >= 0.12 && migrated.furniture[0].growth <= 1);
  assert.equal(migrated.furniture[0].water, PLANT_DEFAULTS.water);
  assert.equal(migrated.furniture[0].health, 100);
  assert.equal(migrated.settings.cutaway, true);
  assert.equal(migrated.settings.weather, 'clear');
  assert.equal(migrated.settings.growPlants, true);
});

test('import bounds malformed dimensions, floors, finishes and unsupported behavior without mutating source', () => {
  const raw = {
    version: 2, house: { width: 999, depth: -4, height: 50, floors: 99, roofStyle: 'dome' },
    floorFinishes: [{ material: 'lava', color: 'red' }, null, { material: 'marble', color: '#123456' }, { material: 'wood' }],
    furniture: [{ id: 'a', type: 'sofa', x: 999, z: -999, floor: 99, rotation: 1e9, width: 99, depth: 0.01, height: -3, color: 'nope' }],
    npcs: [{ id: 'n', name: '', x: 999, z: -999, floor: -5, rotation: 1e9, color: 'bad', behavior: 'fly', speed: 99 }],
    settings: { time: 999, wind: 999, weather: 'meteor', activeFloor: 50, cutaway: 'yes' },
  };
  const snapshot = JSON.stringify(raw);
  const normalized = normalizeProject(raw, CATALOG);
  assert.equal(JSON.stringify(raw), snapshot);
  assert.deepEqual(normalized.house, { width: 24, depth: 6, height: 4, floors: 3, roofStyle: 'gable' });
  assert.equal(normalized.floorFinishes.length, 3);
  assert.deepEqual(normalized.floorFinishes[0], { material: 'tile', color: '#d8d4c6' });
  assert.deepEqual(normalized.floorFinishes[2], { material: 'marble', color: '#123456' });
  const item = normalized.furniture[0];
  assert.equal(item.floor, 2);
  assert.equal(item.x, 12);
  assert.equal(item.z, -3);
  assert.equal(item.width, 8);
  assert.equal(item.depth, 0.1);
  assert.equal(item.height, 0.01);
  assert.equal(item.color, CATALOG.find(entry => entry.type === 'sofa').color);
  const npc = normalized.npcs[0];
  assert.equal(npc.floor, 0);
  assert.equal(npc.behavior, 'idle');
  assert.equal(npc.speed, 3);
  assert.equal(npc.name, 'NPC');
  assert.equal(normalized.settings.time, 100);
  assert.equal(normalized.settings.wind, 100);
  assert.equal(normalized.settings.weather, 'clear');
  assert.equal(normalized.settings.cutaway, false);
  assert.equal(normalized.settings.activeFloor, 2);
});

test('import repairs duplicate identifiers across furniture and NPCs and validates plant traits', () => {
  const raw = makeDefaultProject(defaultFurniture);
  raw.furniture[0].id = 'dup';
  raw.furniture[1].id = 'dup';
  raw.npcs[0].id = 'dup';
  raw.furniture[2] = { ...raw.furniture[2], type: 'herb', growth: 5, water: -20, health: 999 };
  const normalized = normalizeProject(raw, CATALOG);
  const ids = [...normalized.furniture, ...normalized.npcs].map(entry => entry.id);
  assert.equal(new Set(ids).size, ids.length);
  const herb = normalized.furniture[2];
  assert.equal(herb.growth, 1);
  assert.equal(herb.water, 0);
  assert.equal(herb.health, 100);
});

test('unsupported JSON versions, unknown furniture and oversized scenes fail before use', () => {
  for (const version of [0, 3, 99, undefined]) {
    assert.throws(() => normalizeProject({ version, house: { width: 12, depth: 10, height: 2.8 }, furniture: [], npcs: [] }, CATALOG), /định dạng/);
  }
  assert.throws(() => normalizeProject({ version: 2, house: { width: 12, depth: 10, height: 2.8 }, furniture: [{ type: 'spaceship' }], npcs: [] }, CATALOG), /không được hỗ trợ/);
  const base = makeDefaultProject(defaultFurniture);
  assert.throws(() => normalizeProject({ ...base, furniture: Array.from({ length: MAX_FURNITURE + 1 }, () => ({ ...base.furniture[0] })) }, CATALOG), /Giới hạn/);
  assert.throws(() => normalizeProject({ ...base, npcs: Array.from({ length: MAX_NPCS + 1 }, () => ({ ...base.npcs[0] })) }, CATALOG), /Giới hạn/);
});

test('rotating a rectangular object changes its collision footprint with padding in metres', () => {
  const base = { x: 1, z: -1, width: 2, depth: 1 };
  const plain = footprint({ ...base, rotation: 0 }, 0.1);
  const close = (a, b) => Math.abs(a - b) < 1e-9;
  assert.ok(close(plain.minX, -0.1) && close(plain.maxX, 2.1) && close(plain.minZ, -1.6) && close(plain.maxZ, -0.4));
  const rotated = footprint({ ...base, rotation: Math.PI / 2 }, 0);
  assert.ok(close(rotated.minX, 0.5) && close(rotated.maxX, 1.5));
  assert.ok(close(rotated.minZ, -2) && close(rotated.maxZ, 0));
  assert.equal(intersects({ minX: 0, maxX: 1, minZ: 0, maxZ: 1 }, { minX: 0.5, maxX: 1.5, minZ: 0.5, maxZ: 1.5 }), true);
  assert.equal(intersects({ minX: 0, maxX: 1, minZ: 0, maxZ: 1 }, { minX: 1.01, maxX: 2, minZ: 0, maxZ: 1 }), false);
});

test('undo/redo stores independent snapshots and a new edit discards the abandoned future', () => {
  const history = new SnapshotHistory({ value: 1, nested: { a: 1 } });
  const first = { value: 2, nested: { a: 1 } };
  history.push(first); first.nested.a = 99;
  const undone = history.undo();
  assert.deepEqual(undone, { value: 1, nested: { a: 1 } });
  assert.equal(history.canRedo, true);
  history.push({ value: 3, nested: { a: 3 } });
  assert.equal(history.canRedo, false);
  assert.deepEqual(history.redo(), null);
  assert.deepEqual(history.undo(), { value: 1, nested: { a: 1 } });
});

test('history respects its memory limit and ignores unchanged saves', () => {
  const history = new SnapshotHistory({ value: 0 }, 3);
  history.push({ value: 0 });
  assert.equal(history.canUndo, false);
  for (let value = 1; value <= 5; value++) history.push({ value });
  assert.equal(history.undo().value, 4);
  assert.equal(history.undo().value, 3);
  assert.equal(history.canUndo, false);
});

test('floor elevation math matches clear wall height and slab thickness', () => {
  assert.equal(storyPitch(sampleHouse), 3.0);
  assert.equal(sampleHouse.height + SLAB_THICKNESS, storyPitch(sampleHouse));
  assert.ok(Math.abs(floorTop(sampleHouse, 0) - FLOOR_BASE) < 1e-12);
  assert.ok(Math.abs(floorTop(sampleHouse, 1) - (FLOOR_BASE + 3.0)) < 1e-12);
  assert.ok(Math.abs(floorTop(sampleHouse, 1) - SLAB_THICKNESS - (floorTop(sampleHouse, 0) + sampleHouse.height)) < 1e-12);
  assert.equal(ceilingBase(sampleHouse, 0), floorTop(sampleHouse, 0) + sampleHouse.height);
  assert.ok(totalHeight({ ...sampleHouse, roofStyle: 'gable' }) > totalHeight({ ...sampleHouse, roofStyle: 'flat' }));
  const tall = { width: 10, depth: 10, height: 3.4, floors: 3 };
  assert.equal(floorAtHeight(tall, floorTop(tall, 0) + 0.1), 0);
  assert.equal(floorAtHeight(tall, floorTop(tall, 1) + 0.4), 1);
  assert.equal(floorAtHeight(tall, floorTop(tall, 2) + 0.1), 2);
});

test('staircase geometry satisfies building-code-like rise, run and footprint limits for every house size', () => {
  const houses = [
    { width: 12, depth: 10, height: 2.8, floors: 2 },
    { width: 6, depth: 6, height: 2.2, floors: 2 },
    { width: 24, depth: 24, height: 4, floors: 3 },
    { width: 8, depth: 14, height: 3.5, floors: 3 },
    { width: 6, depth: 24, height: 4, floors: 2 },
    { width: 24, depth: 6, height: 4, floors: 2 },
  ];
  for (const house of houses) {
    const stair = stairLayout(house);
    assert.equal(stair.pitch, storyPitch(house));
    assert.ok(stair.steps >= 12 && stair.steps <= 26, JSON.stringify({ house, stair }));
    assert.ok(stair.rise <= 0.19 + 1e-9, 'rise ' + stair.rise);
    assert.ok(stair.run >= 0.15, 'run ' + stair.run);
    assert.ok(stair.rise / stair.run < 1.25, 'slope ' + stair.rise / stair.run);
    assert.ok(Math.abs(stair.rise * stair.steps - stair.pitch) < 1e-9);
    assert.ok(stair.zBottom <= house.depth / 2 - 0.2 && stair.zBottom >= -house.depth / 2 + 0.2);
    assert.ok(stair.zTop >= -house.depth / 2 + 0.5, `zTop ${stair.zTop} for ${JSON.stringify(house)}`);
    assert.ok(stair.x0 >= -house.width / 2 + 0.1 && stair.x1 <= house.width / 2 - 0.1);
  }
});

test('stair surface is continuous and lets a walker climb from ground to upper floor without teleporting', () => {
  const house = sampleHouse;
  const stair = stairLayout(house);
  const midX = (stair.x0 + stair.x1) / 2;
  let y = floorTop(house, 0);
  let maxDelta = 0;
  const dz = -0.04;
  let z = stair.zBottom + 0.1;
  for (let i = 0; i < 200 && z > stair.zTop - 0.3; i++) {
    z += dz;
    const support = resolveSurface(house, midX, z, y);
    assert.ok(support, `support missing at z=${z.toFixed(2)} y=${y.toFixed(2)}`);
    maxDelta = Math.max(maxDelta, Math.abs(support.y - y));
    assert.ok(support.y >= y - 0.05, 'stairs should ascend while walking toward the top');
    y = support.y;
  }
  assert.ok(Math.abs(y - floorTop(house, 1)) < 1e-3, 'reaches upper floor');
  assert.ok(maxDelta <= 0.3, 'no teleport step');
  // walk back down from the upper floor
  z = stair.zTop - 0.2;
  y = floorTop(house, 1);
  for (let i = 0; i < 200 && z < stair.zBottom + 0.3; i++) {
    z += 0.04;
    const support = resolveSurface(house, midX, z, y);
    assert.ok(support);
    assert.ok(support.y <= y + 1e-6);
    y = support.y;
  }
  assert.ok(Math.abs(y - floorTop(house, 0)) < 0.2);
});

test('floor slabs cannot be crossed away from stairs and stair wells reject a direct drop', () => {
  const house = sampleHouse;
  const stair = stairLayout(house);
  const midX = (stair.x0 + stair.x1) / 2, midZ = (stair.zTop + stair.zBottom) / 2;
  // Standing on the ground floor far away cannot step up onto the upper floor.
  const far = resolveSurface(house, -3, -2, floorTop(house, 0));
  assert.equal(far.floor, 0);
  assert.ok(Math.abs(far.y - floorTop(house, 0)) < 1e-9);
  // On the upper floor the stair well has no slab; only the stair surface far below exists.
  const inHole = surfacesAt(house, midX, midZ);
  assert.equal(inHole.some(surface => surface.type === 'floor' && surface.floor === 1), false);
  assert.ok(inHole.some(surface => surface.type === 'stair'));
  // Stepping sideways into the middle of the well from the upper floor is blocked (drop > 0.5 m).
  assert.equal(resolveSurface(house, midX, midZ, floorTop(house, 1)), null);
  // Directly above the top landing the stair is reachable, and slabs surround the hole.
  assert.equal(stairWell(house, 1).minZ, stair.zTop);
  const pieces = subtractRect({ minX: -6, maxX: 6, minZ: -5, maxZ: 5 }, stairWell(house, 1));
  const area = pieces.reduce((sum, piece) => sum + (piece.maxX - piece.minX) * (piece.maxZ - piece.minZ), 0);
  assert.ok(Math.abs(area - (12 * 10 - stair.width * stair.totalRun)) < 1e-6);
});

test('architecture builds full walls, slabs, ceilings, roof and stair for every visible floor', () => {
  const arch = sampleArch();
  assert.equal(arch.meta.floors, 2);
  assert.equal(arch.meta.visibleFloors, 2);
  assert.equal(arch.meta.hasRoof, true);
  assert.equal(arch.meta.hasCeiling, true);
  assert.equal(arch.collidersByFloor.length, 2);
  assert.equal(arch.playerCollidersByFloor.length, 2);
  assert.equal(arch.trees.length, 3);
  const names = new Set();
  arch.group.traverse(object => { if (object.name) names.add(object.name); });
  for (const name of ['Roof', 'Ceiling', 'Slab_0', 'Slab_1', 'FloorFinish_0', 'FloorFinish_1', 'Stair_0', 'StairGuard_0', 'Walls_0', 'Walls_1', 'Wall_0_back', 'Wall_0_front', 'Wall_1_front', 'Balcony', 'Deck', 'Tree']) {
    assert.ok(names.has(name), 'missing ' + name);
  }
  assert.ok(arch.group.getObjectByName('Roof').getObjectByName('RoofSlope'));
  // walls span the full storey height, not a low cutaway strip
  const wall = arch.group.getObjectByName('Wall_0_back');
  wall.geometry.computeBoundingBox();
  const height = wall.geometry.boundingBox.max.y - wall.geometry.boundingBox.min.y;
  assert.ok(Math.abs(height - sampleHouse.height) < 1e-6, 'wall height ' + height);
  // slabs and upper floor presence
  assert.ok(arch.group.getObjectByName('Slab_1'));
  assert.ok(arch.group.getObjectByName('FloorFinish_1'));
  const bounds = arch.boundsByFloor[1];
  assert.deepEqual(bounds, interiorBounds(sampleHouse));
});

test('cutaway mode keeps full-height side walls, hides front facade and roof, and isolates the active floor', () => {
  const ground = buildArchitecture({ ...sampleHouse, floorFinishes: sampleFinishes, cutaway: true, activeFloor: 0 });
  assert.equal(ground.meta.hasRoof, false);
  assert.equal(ground.meta.hasCeiling, false);
  assert.equal(ground.meta.visibleFloors, 1);
  assert.equal(ground.group.getObjectByName('Roof'), undefined);
  assert.equal(ground.group.getObjectByName('Ceiling'), undefined);
  assert.equal(ground.group.getObjectByName('Slab_1'), undefined);
  assert.equal(ground.group.getObjectByName('Wall_0_front'), undefined);
  assert.ok(ground.group.getObjectByName('Wall_0_back'));
  assert.ok(ground.group.getObjectByName('Wall_0_left'));
  const backWall = ground.group.getObjectByName('Wall_0_back');
  backWall.geometry.computeBoundingBox();
  assert.ok(Math.abs((backWall.geometry.boundingBox.max.y - backWall.geometry.boundingBox.min.y) - sampleHouse.height) < 1e-6);
  const upper = buildArchitecture({ ...sampleHouse, floorFinishes: sampleFinishes, cutaway: true, activeFloor: 1 });
  assert.equal(upper.meta.visibleFloors, 2);
  assert.ok(upper.group.getObjectByName('FloorFinish_1'));
  assert.ok(upper.group.getObjectByName('Walls_1'));
  assert.equal(upper.group.getObjectByName('Wall_1_front'), undefined);
  assert.equal(upper.meta.hasRoof, false);
  assert.ok(upper.group.getObjectByName('Balcony'));
});

test('flat roof style renders parapet and terrace instead of tiled slopes', () => {
  const arch = buildArchitecture({ ...sampleHouse, roofStyle: 'flat', floorFinishes: sampleFinishes, cutaway: false, activeFloor: 0 });
  const roof = arch.group.getObjectByName('Roof');
  assert.ok(roof);
  assert.ok(roof.getObjectByName('Parapet'));
  assert.ok(roof.getObjectByName('TerraceFinish'));
  assert.equal(roof.getObjectByName('RoofSlope'), undefined);
  assert.ok(Math.abs(arch.meta.roofHeight - 0.88) < 1e-9);
  assert.ok(Math.abs(gableRise(sampleHouse) - 2.2) < 1e-9);
});

test('upper floor finish is independent from ground floor and both materials render separately', () => {
  const finishes = [{ material: 'marble', color: '#101010' }, { material: 'wood', color: '#202020' }];
  const arch = buildArchitecture({ ...sampleHouse, floorFinishes: finishes, cutaway: false, activeFloor: 0 });
  const mats0 = [], mats1 = [];
  arch.group.getObjectByName('FloorFinish_0')?.traverse?.(object => { if (object.isMesh) mats0.push(object.material); });
  const floor0Group = arch.group.getObjectByName('Floor_0');
  const floor1Group = arch.group.getObjectByName('Floor_1');
  floor0Group.traverse(object => { if (object.isMesh && object.name.startsWith('FloorFinish')) mats0.push(object.material); });
  floor1Group.traverse(object => { if (object.isMesh && object.name.startsWith('FloorFinish')) mats1.push(object.material); });
  assert.ok(mats0.length > 0 && mats1.length > 0);
  assert.deepEqual(mats0[0].name, 'Finish_marble');
  assert.deepEqual(mats1[0].name, 'Finish_wood');
  assert.notEqual(mats0[0], mats1[0]);
});

test('windows are cut into outer walls but remain solid for collision', () => {
  const arch = sampleArch();
  const backWall = arch.group.getObjectByName('Wall_0_back');
  assert.ok(backWall);
  // Back wall has more than one geometry segment because of the window openings.
  let segments = 0, glassPanes = 0;
  arch.group.getObjectByName('Walls_0').traverse(object => {
    if (object.isMesh && object.name === 'Wall_0_back') segments++;
    if (object.isMesh && object.geometry?.type === 'BoxGeometry' && object.material?.transparent && object.material.opacity < 0.4) glassPanes++;
  });
  assert.ok(segments >= 3, 'segments ' + segments);
  assert.ok(glassPanes >= 4, 'glass panes ' + glassPanes);
  const collider = arch.collidersByFloor[0].find(box => box.minZ < -5 && box.maxZ > -5.1);
  assert.ok(collider);
  assert.ok(isPositionWalkable(0, -4.5, arch.collidersByFloor[0], 0.24, arch.boundsByFloor[0]));
  assert.equal(isPositionWalkable(0, -5, arch.collidersByFloor[0], 0.24, arch.boundsByFloor[0]), false);
});

test('default sample home has connected rooms on both storeys and safe NPC spawns', () => {
  const house = sampleHouse;
  const arch = buildArchitecture({ ...house, floorFinishes: sampleFinishes, cutaway: false, activeFloor: 0 });
  const project = makeDefaultProject(defaultFurniture);
  for (const floor of [0, 1]) {
    const colliders = [
      ...arch.collidersByFloor[floor],
      ...project.furniture.filter(item => item.floor === floor && item.height > 0.12 && item.type !== 'rug').map(item => ({ ...footprint(item), id: item.id })),
    ];
    const bounds = arch.boundsByFloor[floor];
    const points = floor === 0
      ? [{ x: -1.0, z: 2.5 }, { x: -1.0, z: -3.5 }, { x: 2.5, z: -0.8 }, { x: 2.6, z: 2.8 }]
      : [{ x: -2.0, z: 2.7 }, { x: -1.5, z: -2.5 }, { x: 2.5, z: -0.8 }, { x: 2.6, z: 2.8 }];
    for (const point of points) assert.ok(isPositionWalkable(point.x, point.z, colliders, 0.24, bounds), `floor ${floor} point ${point.x},${point.z}`);
    for (let i = 1; i < points.length; i++) {
      const path = findPath(points[0], points[i], colliders, bounds, 0.24, floor + 1);
      assert.ok(path.length > 0, `no route on floor ${floor} to ${points[i].x},${points[i].z}`);
    }
  }
  for (const npc of project.npcs) {
    const floor = npc.floor;
    const colliders = [
      ...arch.collidersByFloor[floor],
      ...project.furniture.filter(item => item.floor === floor && item.height > 0.12 && item.type !== 'rug').map(item => ({ ...footprint(item), id: item.id })),
    ];
    assert.ok(isPositionWalkable(npc.x, npc.z, colliders, 0.25, arch.boundsByFloor[floor]), npc.name + ' unsafe');
  }
});

test('NPC radius clears a one metre door, blocks walls and stays within its floor bounds', () => {
  const bounds = { minX: -4, maxX: 4, minZ: -4, maxZ: 4 };
  const wall = (minX, maxX, minZ, maxZ) => ({ minX, maxX, minZ, maxZ });
  const doorColliders = [wall(-0.09, 0.09, -4, -0.5), wall(-0.09, 0.09, 0.5, 4)];
  assert.equal(isPositionWalkable(0, 0, doorColliders, 0.24, bounds), true);
  assert.equal(isPositionWalkable(0, 2, doorColliders, 0.24, bounds), false);
  assert.equal(isPositionWalkable(4, 0, [], 0.24, bounds), false);
  const narrow = [wall(-0.09, 0.09, -4, -0.22), wall(-0.09, 0.09, 0.22, 4)];
  assert.equal(isPositionWalkable(0, 0, narrow, 0.24, bounds), false);
});

test('pathfinder enters a different room through a doorway without cutting wall corners', () => {
  const bounds = { minX: -3, maxX: 3, minZ: -3, maxZ: 3 };
  const colliders = [{ minX: -0.09, maxX: 0.09, minZ: -3, maxZ: -0.5 }, { minX: -0.09, maxX: 0.09, minZ: 0.5, maxZ: 3 }];
  const path = findPath({ x: -2, z: 0 }, { x: 2, z: 0 }, colliders, bounds, 0.24, 1);
  assert.ok(path.length >= 1);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    for (let t = 0; t <= 1; t += 0.05) {
      assert.ok(isPositionWalkable(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, colliders, 0.24, bounds));
    }
  }
});

test('pathfinder returns no route through a sealed wall or a passage narrower than an NPC', () => {
  const bounds = { minX: -3, maxX: 3, minZ: -3, maxZ: 3 };
  const sealed = [{ minX: -0.09, maxX: 0.09, minZ: -3, maxZ: 3 }];
  assert.deepEqual(findPath({ x: -2, z: 0 }, { x: 2, z: 0 }, sealed, bounds, 0.24, 2), []);
  const narrow = [{ minX: -0.09, maxX: 0.09, minZ: -3, maxZ: -0.2 }, { minX: -0.09, maxX: 0.09, minZ: 0.2, maxZ: 3 }];
  assert.deepEqual(findPath({ x: -2, z: 0 }, { x: 2, z: 0 }, narrow, bounds, 0.24, 3), []);
});

test('follow behavior reaches a player across a wall using its door at a consistent walking speed', () => {
  const bounds = { minX: -3, maxX: 3, minZ: -3, maxZ: 3 };
  const colliders = [{ minX: -0.09, maxX: 0.09, minZ: -3, maxZ: -0.5 }, { minX: -0.09, maxX: 0.09, minZ: 0.5, maxZ: 3 }];
  const npc = { x: -2, z: 0, rotation: 0, behavior: 'follow', speed: 1.5, floor: 0 };
  const player = { x: 2, z: 0 };
  let elapsed = 0, moved = 0;
  let previous = { x: npc.x, z: npc.z };
  for (let i = 0; i < 900 && Math.hypot(npc.x - player.x, npc.z - player.z) > 1.0; i++) {
    const dt = 0.1;
    elapsed += dt;
    const moving = advanceNPC(npc, dt, { bounds, colliders, player, elapsed, worldVersion: 9 });
    if (moving) moved += Math.hypot(npc.x - previous.x, npc.z - previous.z);
    previous = { x: npc.x, z: npc.z };
  }
  assert.ok(Math.hypot(npc.x - player.x, npc.z - player.z) <= 1.05, 'npc did not reach player');
  const travelTime = elapsed;
  assert.ok(moved / Math.max(0.1, travelTime) <= 1.65, 'speed exceeds configured bounds');
  assert.ok(moved > 2.5, 'npc should walk around the wall');
});

test('a follow NPC waits when the player is on another floor and idle NPCs stay still', () => {
  const bounds = { minX: -3, maxX: 3, minZ: -3, maxZ: 3 };
  const follower = { x: 0, z: 0, rotation: 0, behavior: 'follow', speed: 1.5, floor: 0 };
  assert.equal(advanceNPC(follower, 0.1, { bounds, colliders: [], player: null, elapsed: 0.1, worldVersion: 1 }), false);
  assert.equal(follower.x, 0); assert.equal(follower.z, 0);
  const idle = { x: 1, z: 1, rotation: 0, behavior: 'idle', speed: 1.2, floor: 1 };
  assert.equal(advanceNPC(idle, 0.1, { bounds, colliders: [], player: { x: 0, z: 0 }, elapsed: 0.2, worldVersion: 1 }), false);
  assert.equal(idle.x, 1); assert.equal(idle.z, 1);
  assert.equal(idle.floor, 1);
});

test('an NPC embedded by a layout change is recovered onto free floor of its own storey', () => {
  const bounds = { minX: -3, maxX: 3, minZ: -3, maxZ: 3 };
  const colliders = [{ minX: -0.5, maxX: 0.5, minZ: -0.5, maxZ: 0.5 }];
  const npc = { x: 0, z: 0, rotation: 0, behavior: 'idle', speed: 1.2, floor: 1 };
  advanceNPC(npc, 0.1, { bounds, colliders, elapsed: 0.1, worldVersion: 5 });
  assert.ok(isPositionWalkable(npc.x, npc.z, colliders, 0.24, bounds));
  assert.equal(npc.floor, 1);
});

test('stairwell colliders keep NPCs and furniture off the staircase on every floor', () => {
  const arch = sampleArch();
  const stair = stairLayout(sampleHouse);
  const midX = (stair.x0 + stair.x1) / 2, midZ = (stair.zTop + stair.zBottom) / 2;
  assert.equal(isPositionWalkable(midX, midZ, arch.collidersByFloor[0], 0.24, arch.boundsByFloor[0]), false);
  assert.equal(isPositionWalkable(midX, midZ, arch.collidersByFloor[1], 0.24, arch.boundsByFloor[1]), false);
  // player can use the staircase (only guard rails are solid on the upper floor)
  assert.equal(isPositionWalkable(midX, (stair.zTop + stair.zBottom) / 2, arch.playerCollidersByFloor[1], 0.23, arch.boundsByFloor[1]), true);
});

test('weather physics: solar position, irradiance ordering, clouds and rain are physically consistent', () => {
  const noon = solarPosition(0.5);
  assert.equal(noon.hour, 12);
  assert.ok(noon.daylight > 0.999);
  assert.ok(Math.abs(noon.elevationDeg - 68) < 1e-6);
  const midnight = solarPosition(0.02);
  assert.equal(midnight.daylight, 0);
  const morning = solarPosition(0.3), evening = solarPosition(0.7);
  assert.ok(morning.direction.x < 0 && evening.direction.x > 0, 'sun moves east to west');
  assert.ok(morning.direction.y > 0 && evening.direction.y > 0);
  for (const fraction of [0, 0.5, 1]) for (const dir of Object.values(noon.direction)) assert.ok(Number.isFinite(dir));
  const clear = weatherState({ time: 0.5, mode: 'clear', wind: 35 });
  const cloudy = weatherState({ time: 0.5, mode: 'cloudy', wind: 35 });
  const rain = weatherState({ time: 0.5, mode: 'rain', wind: 35 });
  const storm = weatherState({ time: 0.5, mode: 'storm', wind: 35 });
  assert.ok(clear.irradiance > cloudy.irradiance && cloudy.irradiance > rain.irradiance && rain.irradiance > storm.irradiance);
  assert.ok(clear.irradiance <= 1000 && storm.irradiance > 0);
  assert.ok(clear.rainMmH === 0 && cloudy.rainMmH === 0 && rain.rainMmH === 12 && storm.rainMmH === 42);
  assert.ok(clear.cloudCover < cloudy.cloudCover && cloudy.cloudCover < rain.cloudCover && rain.cloudCover < storm.cloudCover);
  assert.ok(storm.cloudCover > 0.9 && storm.rainIntensity === 1);
  assert.equal(weatherState({ time: 0.05, mode: 'clear', wind: 35 }).irradiance, 0);
  assert.ok(clear.temperatureC > storm.temperatureC, 'storm is cooler than clear sky');
  assert.ok(clear.temperatureC > 20 && clear.temperatureC < 35);
  assert.equal(weatherState({ time: 0.5, mode: 'clear', wind: 0 }).windSpeedMs, 0);
  assert.ok(WEATHER_MODES.storm.gustFactor > WEATHER_MODES.clear.gustFactor);
  assert.ok(storm.gustMs > storm.windSpeedMs);
});

test('weather physics: wind scale, Beaufort levels and dynamic pressure follow real formulas', () => {
  assert.equal(windSpeedFromSetting(0), 0);
  assert.equal(windSpeedFromSetting(100), MAX_WIND_MS);
  assert.equal(windSpeedFromSetting(50), MAX_WIND_MS / 2);
  assert.equal(windSpeedFromSetting(999), MAX_WIND_MS);
  assert.ok(Math.abs(windPressurePa(10) - 0.5 * AIR_DENSITY * 100) < 1e-9);
  assert.ok(Math.abs(windPressurePa(20) / windPressurePa(10) - 4) < 1e-9);
  assert.equal(windPressurePa(0), 0);
  assert.equal(beaufort(0).level, 0);
  assert.equal(beaufort(0.2).level, 0);
  assert.equal(beaufort(1.0).level, 1);
  assert.equal(beaufort(5).level, 3);
  assert.equal(beaufort(12).level, 6);
  assert.equal(beaufort(25).level, 10);
  assert.equal(beaufort(50).level, 12);
  const storm = weatherState({ time: 0.5, mode: 'storm', wind: 100 });
  assert.ok(storm.windSpeedMs === MAX_WIND_MS);
  assert.ok(storm.beaufort.level >= 11);
  assert.ok(Math.abs(storm.windPressurePa - 0.5 * AIR_DENSITY * MAX_WIND_MS ** 2) < 1e-6);
});

test('plant physics: growth needs light and water and is bounded logistically', () => {
  const base = { id: 'p', type: 'plant', growth: 0.4, water: 80, health: 100 };
  const sunny = { irradiance: 950, temperatureC: 25, windSpeedMs: 1, rainMmH: 0, indoor: true };
  const dark = { irradiance: 0, temperatureC: 25, windSpeedMs: 1, rainMmH: 0, indoor: true };
  const good = stepPlant(base, 60, sunny);
  const noLight = stepPlant(base, 60, dark);
  assert.ok(good.growth > base.growth);
  assert.ok(good.growth > noLight.growth + 0.05);
  assert.ok(noLight.growth >= base.growth, 'plant stays alive without light');
  const dry = stepPlant({ ...base, water: 5 }, 60, sunny);
  assert.ok(dry.growth < good.growth, 'drought limits growth');
  let plant = { ...base, growth: 0.95, water: 100 };
  for (let i = 0; i < 400; i++) plant = stepPlant(plant, 1, { ...sunny, rainMmH: 5, indoor: false });
  assert.ok(plant.growth <= 1 && plant.growth > 0.99, 'logistic cap ' + plant.growth);
  assert.ok(plantLight(sunny) > plantLight({ ...sunny, irradiance: 200 }));
  assert.ok(plantLight(sunny) > 0.5);
  assert.ok(plantLight({ ...sunny, indoor: false }) > plantLight(sunny));
});

test('plant physics: evapotranspiration, rain refill and drought/wind damage to health', () => {
  const plant = { id: 'p', type: 'herb', growth: 0.5, water: 60, health: 100 };
  const mild = { irradiance: 200, temperatureC: 18, windSpeedMs: 0, rainMmH: 0, indoor: true };
  const harsh = { irradiance: 1000, temperatureC: 34, windSpeedMs: 12, rainMmH: 0, indoor: true };
  const lostMild = plant.water - stepPlant(plant, 30, mild).water;
  const lostHarsh = plant.water - stepPlant(plant, 30, harsh).water;
  assert.ok(lostHarsh > lostMild * 1.5, `harsh ${lostHarsh} mild ${lostMild}`);
  const rained = stepPlant({ ...plant, water: 30 }, 20, { irradiance: 400, temperatureC: 22, windSpeedMs: 3, rainMmH: 20, indoor: false });
  assert.ok(rained.water > 30, 'rain waters outdoor plants');
  const indoorRain = stepPlant({ ...plant, water: 30 }, 20, { irradiance: 400, temperatureC: 22, windSpeedMs: 3, rainMmH: 20, indoor: true });
  assert.ok(indoorRain.water < 30, 'rain does not fall on indoor plants');
  const drought = stepPlant({ ...plant, water: 3, health: 80 }, 60, { irradiance: 800, temperatureC: 25, windSpeedMs: 1, rainMmH: 0, indoor: true });
  assert.ok(drought.health < 80, 'drought damages health');
  assert.ok(drought.water < 3);
  const recovered = stepPlant({ ...plant, water: 70, health: 40 }, 30, { irradiance: 700, temperatureC: 24, windSpeedMs: 1, rainMmH: 0, indoor: true });
  assert.ok(recovered.health > 40, 'watered plant recovers');
  const storm = stepPlant({ ...plant, water: 80, health: 100 }, 30, { irradiance: 300, temperatureC: 20, windSpeedMs: 32, rainMmH: 40, indoor: false });
  assert.ok(storm.health < 100, 'storm wind damages outdoor plant');
  const sheltered = stepPlant({ ...plant, water: 80, health: 100 }, 30, { irradiance: 300, temperatureC: 20, windSpeedMs: 32, rainMmH: 0, indoor: true });
  assert.ok(sheltered.health >= 100, 'indoor plant is sheltered from storm damage');
  const stormGrowth = stepPlant({ ...plant, water: 80, health: 100 }, 60, { irradiance: 900, temperatureC: 24, windSpeedMs: 32, rainMmH: 0, indoor: false }).growth;
  const calmGrowth = stepPlant({ ...plant, water: 80, health: 100 }, 60, { irradiance: 900, temperatureC: 24, windSpeedMs: 2, rainMmH: 0, indoor: false }).growth;
  assert.ok(stormGrowth < calmGrowth, 'wind stress slows growth');
  const watered = waterPlant({ ...plant, water: 70 }, 45);
  assert.equal(watered.water, 100);
  assert.equal(waterPlant({ ...plant, water: 70 }, 100).water, 100);
});

test('plant physics: wind drag is quadratic and sway increases with wind, height and flexibility', () => {
  const area = 1.2, cd = 0.8;
  assert.ok(windDragForce(10, area, cd) > 0);
  assert.ok(Math.abs(windDragForce(20, area, cd) / windDragForce(10, area, cd) - 4) < 1e-9);
  assert.ok(Math.abs(windDragForce(15, area, cd) - 0.5 * AIR_DENSITY * 225 * cd * area) < 1e-9);
  assert.equal(windDragForce(-5), 0);
  const calm = plantSwayAmplitude({ windSpeedMs: 2, height: 2, flexibility: 1, indoor: false });
  const strong = plantSwayAmplitude({ windSpeedMs: 20, height: 2, flexibility: 1, indoor: false });
  const storm = plantSwayAmplitude({ windSpeedMs: 36, height: 2, flexibility: 1, indoor: false });
  assert.ok(calm < strong && strong < storm && storm <= 0.6);
  assert.ok(plantSwayAmplitude({ windSpeedMs: 20, height: 3, flexibility: 1, indoor: false }) > strong);
  assert.ok(plantSwayAmplitude({ windSpeedMs: 20, height: 2, flexibility: 1.4, indoor: false }) > strong);
  assert.ok(plantSwayAmplitude({ windSpeedMs: 20, height: 2, flexibility: 1, indoor: true }) < strong * 0.3);
  const angles = Array.from({ length: 12 }, (_, i) => plantSwayAngle({ windSpeedMs: 15, time: i * 0.35, phase: 0.4, height: 2, flexibility: 1, indoor: false }));
  assert.ok(Math.max(...angles) - Math.min(...angles) > 0.02, 'wind makes plant oscillate');
  assert.ok(Math.abs(plantSwayAngle({ windSpeedMs: 15, time: 0.8, phase: 0.4, height: 2, flexibility: 1, indoor: false }) - plantSwayAngle({ windSpeedMs: 15, time: 0.8, phase: 0.4, height: 2, flexibility: 1, indoor: false })) < 1e-12);
  assert.ok(isPlantType('plant') && isPlantType('monstera') && isPlantType('herb') && !isPlantType('sofa'));
  assert.deepEqual(Object.keys(PLANT_SPECIES).sort(), ['herb', 'monstera', 'plant']);
});

test('plant visuals encode growth scale, health colour and wind sway', () => {
  const small = createPlantVisual({ id: 'a', type: 'plant', width: 0.65, depth: 0.65, height: 1.45, color: '#6f865c', growth: 0.2, water: 70, health: 100 });
  const big = createPlantVisual({ id: 'b', type: 'plant', width: 0.65, depth: 0.65, height: 1.45, color: '#6f865c', growth: 1, water: 70, health: 100 });
  assert.ok(small.userData.plant && big.userData.plant);
  assert.ok(big.userData.plant.grow.scale.x > small.userData.plant.grow.scale.x);
  const item = { type: 'plant', width: 0.65, depth: 0.65, height: 1.45, color: '#6f865c', growth: 0.9, water: 70, health: 100 };
  updatePlantVisual(big, item, { windSpeedMs: 25 }, 1.3, false);
  const bent = big.userData.plant.sway.rotation.z;
  updatePlantVisual(big, item, { windSpeedMs: 0 }, 1.3, false);
  const still = big.userData.plant.sway.rotation.z;
  assert.ok(Math.abs(bent) > Math.abs(still) + 0.02, 'strong wind bends the plant');
  updatePlantVisual(big, { ...item, health: 10 }, { windSpeedMs: 0 }, 1.3, true);
  updatePlantVisual(big, { ...item, health: 100 }, { windSpeedMs: 0 }, 1.3, true);
  const healthy = big.userData.plant.leafMat.color.clone();
  updatePlantVisual(big, { ...item, health: 5 }, { windSpeedMs: 0 }, 1.3, true);
  const dry = big.userData.plant.leafMat.color.clone();
  assert.ok(healthy.getHex() !== dry.getHex(), 'dry plant changes leaf colour');
});

test('normalizePlantTraits clamps values and fills defaults only for plant species', () => {
  const normalized = normalizePlantTraits({ type: 'monstera', growth: 2, water: -5, health: 150 });
  assert.equal(normalized.growth, 1);
  assert.equal(normalized.water, 0);
  assert.equal(normalized.health, 100);
  const filled = normalizePlantTraits({ type: 'herb' });
  assert.equal(filled.growth, PLANT_DEFAULTS.growth);
  assert.equal(filled.water, PLANT_DEFAULTS.water);
  assert.equal(filled.health, PLANT_DEFAULTS.health);
  const sofa = { type: 'sofa' };
  assert.equal(normalizePlantTraits(sofa), sofa);
});
