import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  PROJECT_VERSION, makeDefaultProject, normalizeProject, defaultSite, defaultBuilding, defaultFloor,
  regenerateRooms, insertFloor, duplicateFloor, removeFloor, relinkElevations, clampIndoorItemsToFloor,
  footprint, intersects, SnapshotHistory, MAX_FURNITURE, MAX_NPCS,
} from '../src/project.js';
import { CATALOG, defaultFurniture, createFurniture } from '../src/furniture.js';
import { buildArchitecture } from '../src/architecture.js';
import {
  FLOOR_BASE, DEFAULT_SLAB_THICKNESS, floorBounds, interiorBounds, siteBounds, playerBounds,
  floorArea, ceilingUnderside, clearHeight, nextElevation, totalBuildingHeight, deckRect, siteGroundTop,
  stairLayoutForPair, stairFootprint, stairWellForFloor, stairSurfaceAt, stairArrivalZ, stairGuardZ,
  stairLandingRect, stairRiseRunValid, surfacesAt, resolveSurface, floorAtHeight, subtractRect,
  roofMetrics, structuralLayout, planLayout, wallCollidersForFloor, roofBaseElevation, buildingBounds,
  clamp, STEP_UP, EYE_HEIGHT, MAX_FLOORS,
} from '../src/building.js';
import {
  weatherState, solarPosition, windSpeedFromSetting, windPressurePa, beaufort, windDirectionVector,
  projectedFacadeWidth, windLoadN, SEASONS, WEATHER_MODES, MAX_WIND_MS, AIR_DENSITY,
} from '../src/weather.js';
import {
  PLANT_SPECIES, PLANT_DEFAULTS, isPlantType, isOutdoorPlantType, plantSpecies, normalizePlantTraits,
  plantLight, stepPlant, waterPlant, windDragForce, plantSwayAmplitude, plantSwayAngle,
  createPlantVisual, updatePlantVisual,
} from '../src/plants.js';
import {
  roofRunoffLps, effectiveGutterCapacityLps, createHydroState, stepHydro, drainageReport, soilProfile,
} from '../src/hydro.js';
import {
  validateProject, structuralEstimate, VALIDATION_STATUS, STATUS_LABELS,
} from '../src/validation.js';
import { isPositionWalkable, findPath, advanceNPC, createNPCVisual, updateNPCVisual } from '../src/npc.js';

const site = defaultSite();
const building = defaultBuilding();

function makeFloors(count = 3, overrides = []) {
  const floors = [];
  for (let level = 0; level < count; level++) {
    const override = overrides[level] || {};
    const floor = { ...defaultFloor(level), ...override, level, id: override.id || `floor-${level}` };
    const previous = floors[level - 1];
    if (Number.isFinite(Number(override.elevation))) floor.elevation = Number(override.elevation);
    else floor.elevation = level === 0 ? FLOOR_BASE : previous.elevation + previous.wallHeight + floor.slabThickness;
    floors.push(regenerateRooms(floor));
  }
  return floors;
}

function makeArch(floors = makeFloors(), overrides = {}) {
  return buildArchitecture({ site, building, floors, activeFloor: 0, section: 'none', ...overrides });
}

function wallCollidersWithFurniture(project, floorIndex) {
  return [
    ...wallCollidersForFloor(project.floors[floorIndex]),
    ...project.furniture.filter(item => !item.outdoor && item.floor === floorIndex && item.height > 0.12 && item.type !== 'rug').map(item => ({ ...footprint(item), id: item.id })),
  ];
}

/* ---------------- schema, migration, editors ---------------- */

test('default V2 project is complete: 3 independent floors, site, building systems, landscape and stable JSON round-trip', () => {
  const project = makeDefaultProject(defaultFurniture);
  assert.equal(project.version, PROJECT_VERSION);
  assert.equal(project.floors.length, 3);
  assert.deepEqual(project.floors.map(floor => floor.name), ['Tầng trệt', 'Lầu 1', 'Lầu 2']);
  assert.deepEqual(project.floors.map(floor => floor.elevation), [0.06, 3.06, 6.06]);
  assert.deepEqual(project.floors.map(floor => floor.rooms.length), [4, 4, 1]);
  assert.equal(project.site.width, 30);
  assert.equal(project.site.soilMoisture, 0.28);
  assert.equal(project.building.roof.style, 'gable');
  assert.equal(project.building.roof.gutter.downpipes, 2);
  assert.ok(project.building.structure.liveLoadKPa > 0);
  assert.equal(project.furniture.filter(item => item.outdoor).length, 7);
  assert.ok(project.furniture.some(item => item.type === 'tree' && item.outdoor));
  assert.ok(project.furniture.some(item => item.type === 'grass' && item.outdoor));
  assert.equal(project.npcs.length, 2);
  const normalized = normalizeProject(JSON.parse(JSON.stringify(project)), CATALOG);
  assert.deepEqual(normalized, project);
  const again = normalizeProject(JSON.parse(JSON.stringify(normalized)), CATALOG);
  assert.deepEqual(again, normalized);
});

test('V1 single-storey projects migrate to V2 without losing furniture, NPC identifiers or user settings', () => {
  const legacy = {
    version: 1, name: 'Nhà v1', house: { width: 14, depth: 11, height: 3.1 },
    furniture: [
      { id: 'keep-sofa', type: 'sofa', name: 'Sofa cũ', x: 1.2, z: -2.1, rotation: 0.5, width: 2.2, depth: 0.9, height: 0.85, color: '#aa9988' },
      { id: 'keep-plant', type: 'plant', name: 'Cây cũ', x: -2.4, z: 1.0, rotation: 0, width: 0.65, depth: 0.65, height: 1.45, color: '#6f865c' },
    ],
    npcs: [{ id: 'old-npc', name: 'Cư dân cũ', x: -1.1, z: 0.8, rotation: 0.2, color: '#223344', behavior: 'wander', speed: 1.1 }],
    settings: { time: 55, grid: false, cutaway: true, shadows: true, animateNPCs: true, snap: false },
  };
  const migrated = normalizeProject(legacy, CATALOG);
  assert.equal(migrated.version, 2);
  assert.equal(migrated.floors.length, 1);
  assert.equal(migrated.floors[0].width, 14);
  assert.equal(migrated.floors[0].depth, 11);
  assert.equal(migrated.floors[0].wallHeight, 3.1);
  assert.deepEqual(migrated.furniture.map(item => item.id), ['keep-sofa', 'keep-plant']);
  assert.ok(migrated.furniture.every(item => item.floor === 0 && item.outdoor === false));
  assert.equal(migrated.furniture[1].growth, PLANT_DEFAULTS.growth);
  assert.equal(migrated.furniture[1].water, PLANT_DEFAULTS.water);
  assert.deepEqual(migrated.npcs.map(npc => npc.id), ['old-npc']);
  assert.equal(migrated.npcs[0].floor, 0);
  assert.equal(migrated.settings.section, 'floor');
  assert.equal(migrated.settings.time, 55);
  assert.equal(migrated.settings.grid, false);
  assert.equal(migrated.settings.snap, false);
  assert.equal(migrated.site.soilMoisture, 0.28);
});

test('interim house-based V2 saves migrate to the per-floor schema and preserve the roof style', () => {
  const interim = {
    version: 2, name: 'Bản lưu cũ', house: { width: 10, depth: 9, height: 2.9, floors: 2, roofStyle: 'flat' },
    floorFinishes: [{ material: 'marble', color: '#111111' }, { material: 'wood', color: '#222222' }],
    furniture: [{ id: 'a', type: 'chair', x: 1, z: 1, floor: 1, rotation: 0, width: 0.5, depth: 0.55, height: 0.82, color: '#998877' }],
    npcs: [{ id: 'b', name: 'B', x: 0, z: 0, floor: 1, rotation: 0, color: '#aabbcc', behavior: 'idle', speed: 1 }],
    settings: { time: 30, cutaway: true, wind: 20 },
  };
  const migrated = normalizeProject(interim, CATALOG);
  assert.equal(migrated.floors.length, 2);
  assert.equal(migrated.floors[0].width, 10);
  assert.equal(migrated.floors[1].depth, 9);
  assert.equal(migrated.building.roof.style, 'flat');
  assert.equal(migrated.floors[0].floorFinish.material, 'marble');
  assert.equal(migrated.floors[1].floorFinish.material, 'wood');
  assert.equal(migrated.furniture[0].floor, 1);
  assert.equal(migrated.npcs[0].floor, 1);
  assert.equal(migrated.settings.section, 'floor');
  assert.equal(migrated.settings.wind, 20);
});

test('malformed, unsupported and oversized imports are rejected without mutating their source', () => {
  for (const version of [0, 3, 99, undefined]) {
    assert.throws(() => normalizeProject({ version, floors: [], furniture: [], npcs: [] }, CATALOG), /định dạng/);
  }
  assert.throws(() => normalizeProject({ version: 2, site: defaultSite(), building: defaultBuilding(), floors: [], furniture: [], npcs: [] }, CATALOG), /Số tầng/);
  assert.throws(() => normalizeProject({ version: 2, site: defaultSite(), building: defaultBuilding(), floors: Array.from({ length: MAX_FLOORS + 1 }, (_, level) => defaultFloor(level)), furniture: [], npcs: [] }, CATALOG), /Số tầng/);
  const base = makeDefaultProject(defaultFurniture);
  const unknown = { ...base, furniture: [...base.furniture, { ...base.furniture[0], id: 'unknown', type: 'spaceship' }] };
  assert.throws(() => normalizeProject(unknown, CATALOG), /không được hỗ trợ/);
  assert.throws(() => normalizeProject({ ...base, furniture: Array.from({ length: MAX_FURNITURE + 1 }, () => ({ ...base.furniture[0] })) }, CATALOG), /Giới hạn/);
  assert.throws(() => normalizeProject({ ...base, npcs: Array.from({ length: MAX_NPCS + 1 }, () => ({ ...base.npcs[0] })) }, CATALOG), /Giới hạn/);
});

test('normalization clamps independent floor configs, outdoor positions, gutter settings and plant traits', () => {
  const raw = makeDefaultProject(defaultFurniture);
  raw.floors[0].width = 999; raw.floors[0].depth = 1; raw.floors[1].elevation = 999; raw.floors[2].plan = 'spaceship';
  raw.floors[0].ceiling.material = 'lava'; raw.floors[1].floorFinish.color = 'red';
  raw.furniture[0].floor = 99; raw.furniture.find(i => i.outdoor).x = 999;
  const plant = raw.furniture.find(i => i.type === 'herb'); plant.growth = 4; plant.water = -7; plant.health = 400;
  raw.building.roof.pitchDeg = 99; raw.building.roof.gutter.blockagePercent = 300; raw.building.structure.liveLoadKPa = -3;
  raw.site.soil = 'moon'; raw.site.width = 500;
  const normalized = normalizeProject(raw, CATALOG);
  assert.equal(normalized.floors[0].width, 40);
  assert.equal(normalized.floors[0].depth, 4);
  assert.equal(normalized.floors[1].elevation, 40);
  assert.equal(normalized.floors[2].plan, 'open');
  assert.equal(normalized.floors[0].ceiling.material, 'plaster');
  assert.equal(normalized.floors[1].floorFinish.color, '#c8a678');
  assert.equal(normalized.furniture[0].floor, 2);
  assert.ok(Math.abs(normalized.furniture.find(i => i.outdoor).x) <= normalized.site.width / 2);
  const normalizedPlant = normalized.furniture.find(item => item.type === 'herb');
  assert.equal(normalizedPlant.growth, 1); assert.equal(normalizedPlant.water, 0); assert.equal(normalizedPlant.health, 100);
  assert.equal(normalized.building.roof.pitchDeg, 60);
  assert.equal(normalized.building.roof.gutter.blockagePercent, 95);
  assert.equal(normalized.building.structure.liveLoadKPa, 0.5);
  assert.equal(normalized.site.soil, 'loam');
  assert.equal(normalized.site.width, 80);
});

test('duplicate ids are repaired, landscape flags survive and room layouts regenerate from the floor plan', () => {
  const raw = makeDefaultProject(defaultFurniture);
  raw.furniture[0].id = 'dup'; raw.furniture[1].id = 'dup'; raw.npcs[0].id = 'dup';
  const normalized = normalizeProject(raw, CATALOG);
  const ids = [...normalized.furniture, ...normalized.npcs].map(item => item.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(normalized.furniture.some(item => item.type === 'tree' && item.outdoor));
  assert.equal(normalized.floors[0].rooms.length, 4);
  normalized.floors[0].plan = 'open';
  regenerateRooms(normalized.floors[0]);
  assert.equal(normalized.floors[0].rooms.length, 1);
  normalized.floors[0].plan = 'studio';
  regenerateRooms(normalized.floors[0]);
  assert.equal(normalized.floors[0].rooms.length, 2);
});

test('floor management inserts, duplicates, deletes and relinks storeys while shifting item references', () => {
  const project = makeDefaultProject(defaultFurniture);
  const originalFloorsById = project.floors.map(floor => floor.id);
  const originalItems = project.furniture.filter(item => !item.outdoor).map(item => ({ id: item.id, floor: item.floor }));
  const insertedIndex = insertFloor(project, 1, defaultFloor(3, { id: 'new-floor', name: 'Tầng chèn', width: 12, depth: 10, wallHeight: 2.8 }));
  assert.equal(insertedIndex, 1);
  assert.equal(project.floors.length, 4);
  assert.equal(project.floors[1].id, 'new-floor');
  assert.equal(project.floors[2].level, 2);
  for (const previous of originalItems) {
    const item = project.furniture.find(entry => entry.id === previous.id);
    assert.equal(item.floor, previous.floor + (previous.floor >= 1 ? 1 : 0), previous.id);
  }
  const sourceFloorCount = project.furniture.filter(item => !item.outdoor && item.floor === 2).length;
  const duplicated = duplicateFloor(project, 1);
  assert.equal(duplicated, 2);
  assert.equal(project.floors.length, 5);
  assert.match(project.floors[2].name, /bản sao/);
  assert.equal(project.furniture.filter(item => !item.outdoor && item.floor === 2).length, 0, 'duplicate floor does not copy furniture');
  assert.equal(project.furniture.filter(item => !item.outdoor && item.floor === 3).length, sourceFloorCount);
  const beforeDeleteNpcs = project.npcs.length;
  const npcOnTwo = project.npcs.filter(npc => npc.floor === 2).length;
  assert.equal(removeFloor(project, 2), true);
  assert.equal(project.floors.length, 4);
  assert.equal(project.npcs.length, beforeDeleteNpcs - npcOnTwo);
  assert.equal(project.floors.map(floor => floor.id).filter(id => id === 'new-floor').length, 1);
  assert.equal(originalFloorsById.every(id => project.floors.some(floor => floor.id === id)), true);
  relinkElevations(project);
  for (let i = 1; i < project.floors.length; i++) {
    assert.ok(Math.abs(project.floors[i].elevation - (project.floors[i - 1].elevation + project.floors[i - 1].wallHeight + project.floors[i].slabThickness)) < 1e-9);
  }
  assert.equal(removeFloor({ ...project, floors: [project.floors[0]] }, 0), false);
});

test('clamping after a dimension change preserves the furniture count and moves only invalid items inside', () => {
  const project = makeDefaultProject(defaultFurniture);
  const floorIndex = 1;
  const countBefore = project.furniture.filter(item => !item.outdoor && item.floor === floorIndex).length;
  project.floors[floorIndex].width = 8;
  project.floors[floorIndex].depth = 7;
  clampIndoorItemsToFloor(project, floorIndex);
  assert.equal(project.furniture.filter(item => !item.outdoor && item.floor === floorIndex).length, countBefore);
  const bounds = interiorBounds(project.floors[floorIndex]);
  for (const item of project.furniture.filter(entry => !entry.outdoor && entry.floor === floorIndex)) {
    assert.ok(item.x >= bounds.minX && item.x <= bounds.maxX, `${item.type} x ${item.x}`);
    assert.ok(item.z >= bounds.minZ && item.z <= bounds.maxZ, `${item.type} z ${item.z}`);
  }
});

test('undo/redo stores independent snapshots and ignores no-op saves', () => {
  const history = new SnapshotHistory({ value: 1, nested: { a: 1 } });
  const first = { value: 2, nested: { a: 1 } };
  history.push(first); first.nested.a = 99;
  assert.deepEqual(history.undo(), { value: 1, nested: { a: 1 } });
  history.push({ value: 3, nested: { a: 3 } });
  assert.equal(history.canRedo, false);
  assert.deepEqual(history.undo(), { value: 1, nested: { a: 1 } });
  const limited = new SnapshotHistory({ value: 0 }, 3);
  for (let value = 1; value <= 5; value++) limited.push({ value });
  assert.equal(limited.undo().value, 4);
  assert.equal(limited.undo().value, 3);
  assert.equal(limited.canUndo, false);
});

test('footprints rotate with dimensions and rectangles intersect only with positive overlap', () => {
  const plain = footprint({ x: 1, z: -1, width: 2, depth: 1, rotation: 0 }, 0.1);
  assert.ok(Math.abs(plain.minX + 0.1) < 1e-9 && Math.abs(plain.maxX - 2.1) < 1e-9);
  assert.ok(Math.abs(plain.minZ + 1.6) < 1e-9 && Math.abs(plain.maxZ + 0.4) < 1e-9);
  const rotated = footprint({ x: 1, z: -1, width: 2, depth: 1, rotation: Math.PI / 2 });
  assert.ok(Math.abs(rotated.minX - 0.5) < 1e-9 && Math.abs(rotated.maxZ) < 1e-9);
  assert.equal(intersects({ minX: 0, maxX: 1, minZ: 0, maxZ: 1 }, { minX: 0.5, maxX: 1.5, minZ: 0.5, maxZ: 1.5 }), true);
  assert.equal(intersects({ minX: 0, maxX: 1, minZ: 0, maxZ: 1 }, { minX: 1.01, maxX: 2, minZ: 0, maxZ: 1 }), false);
});

/* ---------------- building geometry ---------------- */

test('floor elevations, clear heights and independent dimensions are physically consistent', () => {
  const floors = makeFloors(3, [{}, { width: 11, depth: 9, wallHeight: 2.9 }, { width: 10, depth: 8, wallHeight: 2.7 }]);
  assert.equal(floors[0].elevation, FLOOR_BASE);
  assert.ok(floorArea(floors[1]) > 0);
  assert.ok(Math.abs(floors[1].elevation - (floors[0].elevation + floors[0].wallHeight + floors[1].slabThickness)) < 1e-9);
  assert.ok(Math.abs(clearHeight(floors, 0) - floors[0].wallHeight) < 1e-9);
  assert.ok(Math.abs(ceilingUnderside(floors, 1) - (floors[1].elevation + floors[1].wallHeight)) < 1e-9);
  assert.ok(Math.abs(nextElevation(floors, 0) - floors[1].elevation) < 1e-9);
  assert.ok(totalBuildingHeight(floors, building.roof) > floors[2].elevation + floors[2].wallHeight);
  assert.ok(floorAtHeight(floors, floors[2].elevation + 0.2) === 2);
  const varied = makeFloors(2, [{}, { elevation: 4.5 }]);
  assert.equal(varied[1].elevation, 4.5);
  assert.ok(clearHeight(varied, 0) > 3.5);
});

test('room, door and window layouts differ per plan and window pattern while staying inside wall bounds', () => {
  const rooms = makeFloors(1, [{}]);
  const layoutRooms = planLayout(rooms[0]);
  assert.equal(layoutRooms.rooms.length, 4);
  assert.ok(layoutRooms.walls.partition);
  assert.ok(layoutRooms.walls.cross);
  const entry = layoutRooms.walls.front.openings.find(opening => opening.type === 'door');
  assert.ok(entry && entry.width >= 0.8 && entry.height >= 2.0);
  const studio = makeFloors(1, [{ plan: 'studio' }]);
  const layoutStudio = planLayout(studio[0]);
  assert.equal(layoutStudio.rooms.length, 2);
  assert.ok(layoutStudio.walls.partition);
  assert.equal(layoutStudio.walls.cross, undefined);
  const open = makeFloors(1, [{ plan: 'open' }]);
  const layoutOpen = planLayout(open[0]);
  assert.equal(layoutOpen.rooms.length, 1);
  assert.equal(layoutOpen.walls.partition, undefined);
  assert.equal(layoutOpen.walls.cross, undefined);
  for (const pattern of ['full', 'large', 'minimal']) {
    const floor = makeFloors(2, [{}, { windowPattern: pattern }])[1];
    const layout = planLayout(floor);
    const windows = Object.values(layout.walls).flatMap(wall => wall.openings.filter(opening => opening.type === 'window'));
    assert.ok(windows.length >= 1, pattern);
    for (const [name, wall] of Object.entries(layout.walls)) {
      const start = wall.axis === 'x' ? floor.width / -2 : floor.depth / -2;
      const end = wall.axis === 'x' ? floor.width / 2 : floor.depth / 2;
      for (const opening of wall.openings) assert.ok(opening.center - opening.width / 2 >= start - 1e-9 && opening.center + opening.width / 2 <= end + 1e-9, `${pattern} ${name}`);
    }
  }
});

test('staircase links every floor pair with valid rise/run, alternating direction, a landing and a slab hole', () => {
  const floors = makeFloors(4, [{}, {}, {}, {}]);
  for (let pair = 0; pair < floors.length - 1; pair++) {
    const stair = stairLayoutForPair(floors, pair);
    assert.ok(stair && stair.valid);
    assert.equal(stair.direction, pair % 2 === 0 ? 'back' : 'front');
    assert.ok(stair.steps >= 10 && stair.steps <= 40);
    assert.ok(stair.rise >= 0.10 && stair.rise <= 0.22);
    assert.ok(stair.run >= 0.20 && stair.width >= 0.90);
    assert.ok(stairRiseRunValid(stair));
    assert.ok(stair.fitsLower && stair.fitsUpper);
    const hole = stairWellForFloor(floors, pair + 1);
    assert.deepEqual(hole, stairFootprint(stair));
    const landing = stairLandingRect(stair);
    assert.ok(landing.maxX - landing.minX >= 0.9 && landing.maxZ - landing.minZ >= 0.9);
    assert.equal(stairArrivalZ(stair), pair % 2 === 0 ? stair.zTop : stair.zBottom);
    assert.notEqual(stairGuardZ(stair), stairArrivalZ(stair));
  }
  const invalid = stairLayoutForPair(makeFloors(2, [{}, { elevation: 0.1 }]), 0);
  assert.equal(invalid.valid, false);
});

test('walking surface ascends each flight continuously and cannot cut through slabs or stair wells', () => {
  const floors = makeFloors(4, [{}, {}, {}, {}]);
  for (let pair = 0; pair < floors.length - 1; pair++) {
    const stair = stairLayoutForPair(floors, pair);
    const midX = (stair.x0 + stair.x1) / 2;
    let y = floors[pair].elevation;
    let z = stair.direction === 'back' ? stair.zBottom - 0.02 : stair.zTop + 0.02;
    const step = stair.direction === 'back' ? -0.05 : 0.05;
    for (let i = 0; i < 220; i++) {
      const support = resolveSurface(floors, site, midX, z, y, STEP_UP, 0.5);
      assert.ok(support, `support at pair ${pair} z=${z}`);
      assert.ok(support.y >= y - 0.05);
      y = support.y;
      z += step;
      if (stair.direction === 'back' && z < stair.zTop - 0.15) break;
      if (stair.direction === 'front' && z > stair.zBottom + 0.15) break;
    }
    assert.ok(Math.abs(y - floors[pair + 1].elevation) < 0.15, `pair ${pair} arrived ${y}`);
  }
  const upper = 1;
  const midHole = stairWellForFloor(floors, upper);
  const x = (midHole.minX + midHole.maxX) / 2, z = (midHole.minZ + midHole.maxZ) / 2;
  assert.equal(surfacesAt(floors, site, x, z).some(surface => surface.type === 'floor' && surface.floor === upper), false);
  assert.ok(surfacesAt(floors, site, x, z).some(surface => surface.type === 'stair'));
  assert.equal(resolveSurface(floors, site, x, z, floors[upper].elevation, STEP_UP, 0.5), null);
});

test('surfaces distinguish site, deck, floors and stairs, and the staircase area is not walkable as a plain floor', () => {
  const floors = makeFloors(2);
  assert.ok(Math.abs(surfacesAt(floors, site, 0, 0).find(surface => surface.type === 'floor' && surface.floor === 0).y - floors[0].elevation) < 1e-9);
  const deck = deckRect(floors[0]);
  assert.ok(surfacesAt(floors, site, deck.centerX, deck.minZ + 0.2).some(surface => surface.type === 'deck'));
  assert.ok(surfacesAt(floors, site, 0, 12).some(surface => surface.type === 'site'));
  const stair = stairLayoutForPair(floors, 0);
  assert.ok(stairSurfaceAt(floors, 0, (stair.x0 + stair.x1) / 2, (stair.zTop + stair.zBottom) / 2) > floors[0].elevation);
  assert.equal(stairSurfaceAt(floors, 0, stair.x0 - 1, stair.zTop), null);
  const pieces = subtractRect({ minX: -6, maxX: 6, minZ: -5, maxZ: 5 }, stairFootprint(stair));
  const area = pieces.reduce((sum, piece) => sum + (piece.maxX - piece.minX) * (piece.maxZ - piece.minZ), 0);
  assert.ok(Math.abs(area - (120 - stair.width * stair.totalRun)) < 1e-6);
});

test('roof metrics handle gable, hip and flat styles with configurable pitch and overhang', () => {
  const floor = makeFloors(1)[0];
  const gable = roofMetrics(floor, { style: 'gable', pitchDeg: 30, overhang: 0.5 });
  const hip = roofMetrics(floor, { style: 'hip', pitchDeg: 35, overhang: 0.5 });
  const flat = roofMetrics(floor, { style: 'flat', pitchDeg: 30, overhang: 0.5 });
  assert.equal(gable.style, 'gable');
  assert.ok(gable.projectedArea > floor.width * floor.depth);
  assert.ok(gable.surfaceArea > gable.projectedArea);
  assert.ok(gable.rise > 0);
  assert.ok(hip.surfaceArea > hip.projectedArea);
  assert.equal(flat.rise, 0.9);
  assert.equal(flat.pitchDeg, 30);
  assert.ok(roofBaseElevation(makeFloors(3)) > makeFloors(3)[2].elevation + 2.8);
  const steeper = roofMetrics(floor, { style: 'gable', pitchDeg: 50, overhang: 0.5 });
  assert.ok(steeper.rise > gable.rise);
});

test('a single-storey architecture contains foundation, slab, full walls, ceiling, roof and gutter systems', () => {
  const floors = makeFloors(1);
  const arch = makeArch(floors, { activeFloor: 0 });
  assert.equal(arch.meta.floors, 1);
  assert.equal(arch.meta.hasRoof, true);
  assert.equal(arch.meta.hasCeilings, true);
  assert.equal(arch.meta.stairCount, 0);
  const names = new Set(); arch.group.traverse(object => { if (object.name) names.add(object.name); });
  for (const name of ['FoundationSlab', 'Footing', 'Slab_0', 'FloorFinish_0', 'Ceiling_0', 'Roof', 'RoofSlope', 'Wall_0_back', 'Wall_0_front', 'Column_0', 'Beam_0', 'Gutter', 'Downpipe', 'Deck']) assert.ok(names.has(name), name);
  const wall = arch.group.getObjectByName('Wall_0_back');
  wall.geometry.computeBoundingBox();
  assert.ok(Math.abs((wall.geometry.boundingBox.max.y - wall.geometry.boundingBox.min.y) - floors[0].wallHeight) < 1e-6);
  const collider = arch.collidersByFloor[0].find(box => box.minZ < -4.9);
  assert.ok(collider);
});

test('three-storey architecture has per-floor slabs, ceilings, finishes, walls and structure plus two stair flights', () => {
  const floors = makeFloors(3, [{ floorFinish: { material: 'tile', color: '#d8d4c6' } }, { floorFinish: { material: 'marble', color: '#abcdef' } }, { floorFinish: { material: 'wood', color: '#c8a678' } }]);
  const arch = makeArch(floors);
  assert.equal(arch.meta.floors, 3);
  assert.equal(arch.meta.visibleFloors, 3);
  assert.equal(arch.meta.stairCount, 2);
  assert.equal(arch.group.getObjectByName('Ceiling_0').name, 'Ceiling_0');
  assert.ok(arch.group.getObjectByName('Ceiling_1'));
  assert.ok(arch.group.getObjectByName('Ceiling_2'));
  assert.ok(arch.group.getObjectByName('FloorFinish_2'));
  assert.ok(arch.group.getObjectByName('Slab_2'));
  assert.ok(arch.group.getObjectByName('Wall_2_right'));
  assert.ok(arch.group.getObjectByName('Column_2'));
  assert.ok(arch.group.getObjectByName('Stair_1'));
  assert.ok(arch.group.getObjectByName('StairGuard_0'));
  assert.ok(arch.group.getObjectByName('StairGuard_1'));
  assert.ok(arch.group.getObjectByName('StairLanding_1'));
  let marble = false;
  arch.group.traverse(object => { if (object.name.startsWith('FloorFinish') && object.material?.name === 'Finish_marble') marble = true; });
  assert.equal(marble, true);
  assert.equal(arch.collidersByFloor.length, 3);
});

test('section, isolate and visibility modes hide the correct geometric layers without shortening walls', () => {
  const floors = makeFloors(3);
  const cut = makeArch(floors, { section: 'floor', activeFloor: 1 });
  assert.equal(cut.meta.visibleFloors, 2);
  assert.equal(cut.meta.hasRoof, false);
  assert.equal(cut.meta.hasCeilings, false);
  assert.equal(cut.group.getObjectByName('Wall_2_back'), undefined);
  assert.equal(cut.group.getObjectByName('Wall_1_front'), undefined);
  assert.ok(cut.group.getObjectByName('Wall_1_back'));
  cut.group.getObjectByName('Wall_1_back').geometry.computeBoundingBox();
  const bbox = cut.group.getObjectByName('Wall_1_back').geometry.boundingBox;
  assert.ok(Math.abs((bbox.max.y - bbox.min.y) - floors[1].wallHeight) < 1e-6);
  const vertical = makeArch(floors, { section: 'vertical' });
  assert.equal(vertical.meta.visibleFloors, 3);
  assert.equal(vertical.meta.hasRoof, false);
  assert.ok(vertical.group.getObjectByName('Slab_2'));
  assert.equal(vertical.group.getObjectByName('Wall_2_front'), undefined);
  const isolated = makeArch(floors, { isolateFloor: true, activeFloor: 2 });
  assert.equal(isolated.meta.visibleFloors, 1);
  assert.ok(isolated.group.getObjectByName('FloorFinish_2'));
  assert.equal(isolated.group.getObjectByName('FloorFinish_0'), undefined);
  assert.equal(isolated.group.getObjectByName('Roof'), undefined);
  const noCeilings = makeArch(floors, { showCeilings: false });
  assert.equal(noCeilings.group.getObjectByName('Ceiling_0'), undefined);
  assert.equal(noCeilings.meta.hasCeilings, false);
  const noRoof = makeArch(floors, { showRoof: false });
  assert.equal(noRoof.group.getObjectByName('Roof'), undefined);
  const noSlabs = makeArch(floors, { showSlabs: false });
  assert.equal(noSlabs.group.getObjectByName('FloorFinish_0'), undefined);
  assert.equal(noSlabs.group.getObjectByName('Slab_0'), undefined);
  const noWalls = makeArch(floors, { showWalls: false });
  assert.equal(noWalls.group.getObjectByName('Walls_0'), undefined);
  const noStructure = makeArch(floors, { showStructure: false });
  assert.equal(noStructure.group.getObjectByName('Structural_0'), undefined);
});

test('hip and flat roofs render their specific components and downpipe count follows the configured gutter system', () => {
  const floors = makeFloors(3);
  const hip = makeArch(floors, {});
  assert.ok(hip.group.getObjectByName('RoofSlope'));
  const hipArch = buildArchitecture({ site, building: { ...building, roof: { ...building.roof, style: 'hip' } }, floors, activeFloor: 0 });
  assert.ok(hipArch.group.getObjectByName('RoofSurface'));
  assert.ok(hipArch.group.getObjectByName('RoofRidge'));
  const flatArch = buildArchitecture({ site, building: { ...building, roof: { ...building.roof, style: 'flat' } }, floors, activeFloor: 0 });
  assert.ok(flatArch.group.getObjectByName('Parapet'));
  assert.ok(flatArch.group.getObjectByName('TerraceFinish'));
  assert.equal(flatArch.group.getObjectByName('RoofSlope'), undefined);
  let downpipes = 0; hipArch.group.traverse(object => { if (object.name === 'Downpipe') downpipes++; });
  assert.equal(downpipes, 2);
  const more = buildArchitecture({ site, building: { ...building, roof: { ...building.roof, gutter: { ...building.roof.gutter, downpipes: 5, blockagePercent: 40 } } }, floors, activeFloor: 0 });
  let morePipes = 0; more.group.traverse(object => { if (object.name === 'Downpipe') morePipes++; });
  assert.equal(morePipes, 5);
});

test('independent floor dimensions update only the edited storey geometry and preserve furniture', () => {
  const project = makeDefaultProject(defaultFurniture);
  const floor1Count = project.furniture.filter(item => !item.outdoor && item.floor === 1).length;
  project.floors[1].width = 10;
  project.floors[1].depth = 9;
  project.floors[1].wallThickness = 0.24;
  project.floors[1].wallHeight = 3.1;
  project.floors[1].floorFinish = { material: 'marble', color: '#dddddd' };
  clampIndoorItemsToFloor(project, 1);
  regenerateRooms(project.floors[1]);
  const arch = buildArchitecture({ site: project.site, building: project.building, floors: project.floors, activeFloor: 1 });
  assert.ok(Math.abs(project.floors[0].width - 12) < 1e-9);
  assert.equal(project.furniture.filter(item => !item.outdoor && item.floor === 1).length, floor1Count);
  assert.ok(arch.group.getObjectByName('Wall_1_back'));
  const wall = arch.group.getObjectByName('Wall_1_back');
  wall.geometry.computeBoundingBox();
  assert.ok(Math.abs((wall.geometry.boundingBox.max.z - wall.geometry.boundingBox.min.z) - 0.24) < 1e-6);
  assert.ok(Math.abs((wall.geometry.boundingBox.max.y - wall.geometry.boundingBox.min.y) - 3.1) < 1e-6);
  let marble = false;
  arch.group.traverse(object => { if (object.name.startsWith('FloorFinish') && object.material?.name === 'Finish_marble') marble = true; });
  assert.equal(marble, true);
});

test('door openings leave a physical passage while windows remain solid collision barriers', () => {
  const floor = makeFloors(1)[0];
  const colliders = wallCollidersForFloor(floor);
  const boundaries = floorBounds(floor);
  // Front entry is open at x=0 near the front wall.
  assert.equal(isPositionWalkable(0, floor.depth / 2 - 0.02, colliders, 0.05, null), true);
  // A window panel is still a solid wall for navigation.
  assert.equal(isPositionWalkable(0, -floor.depth / 2 + 0.02, colliders, 0.05, null), false);
  const arch = makeArch([floor]);
  let glass = 0; arch.group.traverse(object => { if (object.material?.transparent && object.material?.opacity < 0.4) glass++; });
  assert.ok(glass > 0);
});

test('stairwell colliders keep NPCs and furniture out while player colliders allow stair travel', () => {
  const floors = makeFloors(3);
  const arch = makeArch(floors);
  const stair0 = stairLayoutForPair(floors, 0);
  const midX = (stair0.x0 + stair0.x1) / 2;
  const midZ = (stair0.zTop + stair0.zBottom) / 2;
  assert.equal(isPositionWalkable(midX, midZ, arch.collidersByFloor[0], 0.24, arch.boundsByFloor[0]), false);
  assert.equal(isPositionWalkable(midX, midZ, arch.collidersByFloor[1], 0.24, arch.boundsByFloor[1]), false);
  assert.equal(isPositionWalkable(midX, midZ, arch.playerCollidersByFloor[1], 0.23, arch.boundsByFloor[1]), true);
  assert.equal(isPositionWalkable(stair0.x1 + 0.02, midZ, arch.playerCollidersByFloor[0], 0.23, arch.boundsByFloor[0]), false);
});

/* ---------------- weather & hydrology ---------------- */

test('solar model responds to season, orientation, time and sunrise/sunset', () => {
  const summer = solarPosition(0.5, 'summer', 0);
  const winter = solarPosition(0.5, 'winter', 0);
  assert.ok(summer.elevationDeg > winter.elevationDeg);
  assert.ok(summer.dayLengthHours > winter.dayLengthHours);
  assert.equal(solarPosition(0.02, 'summer').daylight, 0);
  assert.ok(solarPosition(0.26, 'summer').sunriseHours > 5.5 && solarPosition(0.26, 'summer').sunriseHours < 6.6);
  const rotated = solarPosition(0.5, 'summer', 90);
  assert.ok(Math.abs(rotated.azimuthDeg - (summer.azimuthDeg - 90)) < 1e-9);
  for (const value of Object.values(summer.direction)) assert.ok(Number.isFinite(value));
  assert.ok(Math.abs(Math.hypot(summer.direction.x, summer.direction.y, summer.direction.z) - 1) < 1e-9);
});

test('weather states are ordered physically for irradiance, clouds, rain, humidity and temperature', () => {
  const clear = weatherState({ time: 0.5, mode: 'clear', wind: 35, windDirectionDeg: 225, season: 'summer' });
  const cloudy = weatherState({ time: 0.5, mode: 'cloudy', wind: 35, season: 'summer' });
  const rain = weatherState({ time: 0.5, mode: 'rain', wind: 35, season: 'summer' });
  const storm = weatherState({ time: 0.5, mode: 'storm', wind: 35, season: 'summer' });
  assert.ok(clear.irradiance > cloudy.irradiance && cloudy.irradiance > rain.irradiance && rain.irradiance > storm.irradiance);
  assert.ok(clear.irradiance <= 1000 && storm.irradiance > 0);
  assert.equal(clear.rainMmH, 0);
  assert.equal(cloudy.rainMmH, 0);
  assert.equal(rain.rainMmH, 12);
  assert.equal(storm.rainMmH, 42);
  assert.ok(clear.cloudCover < cloudy.cloudCover && cloudy.cloudCover < rain.cloudCover && rain.cloudCover < storm.cloudCover);
  assert.equal(storm.rainIntensity, 1);
  assert.ok(storm.humidity > clear.humidity);
  assert.ok(clear.temperatureC > storm.temperatureC);
  assert.equal(weatherState({ time: 0.02, mode: 'clear', wind: 20 }).irradiance, 0);
  assert.equal(weatherState({ time: 0.5, mode: 'clear', wind: 20, season: 'winter' }).temperatureC < clear.temperatureC, true);
});

test('wind speed, Beaufort scale, dynamic pressure, direction vectors and facade loads use documented formulas', () => {
  assert.equal(windSpeedFromSetting(0), 0);
  assert.equal(windSpeedFromSetting(50), MAX_WIND_MS / 2);
  assert.equal(windSpeedFromSetting(100), MAX_WIND_MS);
  assert.equal(windSpeedFromSetting(999), MAX_WIND_MS);
  assert.ok(Math.abs(windPressurePa(10) - 0.5 * AIR_DENSITY * 100) < 1e-9);
  assert.ok(Math.abs(windPressurePa(20) / windPressurePa(10) - 4) < 1e-9);
  assert.equal(beaufort(0).level, 0);
  assert.equal(beaufort(1.0).level, 1);
  assert.equal(beaufort(5).level, 3);
  assert.equal(beaufort(12).level, 6);
  assert.equal(beaufort(25).level, 10);
  assert.equal(beaufort(50).level, 12);
  const north = windDirectionVector(0);
  assert.ok(Math.abs(north.x) < 1e-9 && Math.abs(north.z + 1) < 1e-9);
  const east = windDirectionVector(90);
  assert.ok(Math.abs(east.x - 1) < 1e-9 && Math.abs(east.z) < 1e-9);
  assert.ok(Math.abs(projectedFacadeWidth(12, 10, 0) - 10) < 1e-9);
  assert.ok(Math.abs(projectedFacadeWidth(12, 10, 90) - 12) < 1e-9);
  assert.ok(Math.abs(windLoadN(10, 20) - windPressurePa(10) * 1.3 * 20) < 1e-9);
  const storm = weatherState({ time: 0.5, mode: 'storm', wind: 100, windDirectionDeg: 270 });
  assert.equal(storm.beaufort.level >= 11, true);
  assert.ok(storm.gustMs > storm.windSpeedMs);
  assert.equal(storm.windDirectionName, 'Tây');
});

test('roof runoff, gutter capacity, blockage and drainage step conserve water mass', () => {
  assert.ok(Math.abs(roofRunoffLps(50, 120) - 50 * 120 / 3600) < 1e-12);
  assert.equal(roofRunoffLps(0, 120), 0);
  assert.equal(effectiveGutterCapacityLps({ capacityLps: 4.5, downpipes: 2, blockagePercent: 0 }), 9);
  assert.equal(effectiveGutterCapacityLps({ capacityLps: 4.5, downpipes: 2, blockagePercent: 50 }), 4.5);
  const state = createHydroState({ soilMoisture: 0.28 });
  const params = { rainMmH: 0, roofArea: 120, perviousArea: 400, imperviousArea: 100, soil: 'loam', gutter: { capacityLps: 4.5, downpipes: 2, blockagePercent: 0 } };
  const dry = stepHydro(state, params, 10);
  assert.equal(dry.rates.rainfallLitersPerSecond, 0);
  assert.equal(dry.rates.puddleLiters, 0);
  const wet = stepHydro(state, { ...params, rainMmH: 42 }, 1);
  assert.ok(wet.rates.roofFlowLps > 0);
  assert.ok(Math.abs(wet.massBalance) < 1e-6, 'mass balance ' + wet.massBalance);
  assert.ok(wet.state.soilMoisture >= state.soilMoisture);
  const overflowParams = { ...params, rainMmH: 50, roofArea: 300, siteDrainLps: 0, gutter: { capacityLps: 0.5, downpipes: 1, blockagePercent: 0 } };
  const overflow = stepHydro(state, overflowParams, 1);
  assert.ok(overflow.rates.gutterOverflowLps > 1);
  assert.ok(overflow.rates.puddleLiters > 0);
  assert.ok(Math.abs(overflow.massBalance) < 1e-6);
  const puddle = stepHydro({ ...state, puddleLiters: 100 }, { ...params, rainMmH: 0 }, 20);
  assert.ok(puddle.state.puddleLiters < 100);
  assert.ok(puddle.state.soilMoisture > state.soilMoisture);
  assert.ok(Math.abs(puddle.massBalance) < 1e-6);
  const report = drainageReport(makeDefaultProject(defaultFurniture), weatherState({ time: 0.5, mode: 'storm', wind: 60 }));
  assert.ok(report.roofArea > 0);
  assert.ok(report.designRoofFlowLps > 0);
  assert.equal(report.soil, 'loam');
});

/* ---------------- plants ---------------- */

test('plant growth is logistic, light/water-limited and species-specific including landscape plants', () => {
  const base = { id: 'p', type: 'plant', growth: 0.4, water: 80, health: 100 };
  const sunny = { irradiance: 950, temperatureC: 25, windSpeedMs: 1, rainMmH: 0, indoor: true };
  const dark = { ...sunny, irradiance: 0 };
  const good = stepPlant(base, 60, sunny);
  const noLight = stepPlant(base, 60, dark);
  assert.ok(good.growth > base.growth + 0.05);
  assert.ok(good.growth > noLight.growth + 0.01);
  const dry = stepPlant({ ...base, water: 5 }, 60, sunny);
  assert.ok(dry.growth < good.growth);
  let plant = { ...base, growth: 0.95 };
  for (let i = 0; i < 300; i++) plant = stepPlant(plant, 1, { ...sunny, rainMmH: 5, indoor: false });
  assert.ok(plant.growth <= 1 && plant.growth > 0.99);
  const tree = PLANT_SPECIES.tree;
  assert.ok(tree.outdoor && tree.rootRadius > 1 && tree.canopyRadius > 1);
  assert.ok(PLANT_SPECIES.shrub.outdoor && PLANT_SPECIES.grass.outdoor);
  assert.equal(isOutdoorPlantType('tree'), true);
  assert.equal(isOutdoorPlantType('plant'), false);
  assert.equal(isPlantType('grass'), true);
  assert.ok(plantLight({ irradiance: 1000, indoor: false }) > plantLight({ irradiance: 1000, indoor: true }));
});

test('evapotranspiration, rain refill, drought, storm damage and watering are deterministic', () => {
  const plant = { id: 'p', type: 'herb', growth: 0.5, water: 60, health: 100 };
  const mild = { irradiance: 200, temperatureC: 18, windSpeedMs: 0, rainMmH: 0, indoor: true };
  const harsh = { irradiance: 1000, temperatureC: 34, windSpeedMs: 12, rainMmH: 0, indoor: true };
  assert.ok(plant.water - stepPlant(plant, 30, harsh).water > plant.water - stepPlant(plant, 30, mild).water);
  const rained = stepPlant({ ...plant, water: 30 }, 20, { ...mild, rainMmH: 20, indoor: false });
  assert.ok(rained.water > 30);
  const indoorRain = stepPlant({ ...plant, water: 30 }, 20, { ...mild, rainMmH: 20, indoor: true });
  assert.ok(indoorRain.water < 30);
  const drought = stepPlant({ ...plant, water: 3, health: 80 }, 60, mild);
  assert.ok(drought.water < 3 && drought.health < 80);
  const recovered = stepPlant({ ...plant, health: 40 }, 30, mild);
  assert.ok(recovered.health > 40);
  const storm = stepPlant({ ...plant, water: 80 }, 30, { ...mild, windSpeedMs: 32, rainMmH: 40, indoor: false });
  const sheltered = stepPlant({ ...plant, water: 80 }, 30, { ...mild, windSpeedMs: 32, indoor: true });
  assert.ok(storm.health < 100);
  assert.ok(sheltered.health >= 100);
  assert.deepEqual(stepPlant(plant, 10, mild), stepPlant(plant, 10, mild));
  assert.equal(waterPlant({ ...plant, water: 70 }, 45).water, 100);
  assert.equal(normalizePlantTraits({ type: 'monstera', growth: 2, water: -3, health: 500 }).growth, 1);
});

test('wind drag is quadratic and plant sway responds to wind, height, flexibility, direction and health colour', () => {
  assert.ok(Math.abs(windDragForce(20, 1.2, 0.8) / windDragForce(10, 1.2, 0.8) - 4) < 1e-9);
  assert.equal(windDragForce(-5), 0);
  const calm = plantSwayAmplitude({ windSpeedMs: 2, height: 2, flexibility: 1, indoor: false });
  const strong = plantSwayAmplitude({ windSpeedMs: 20, height: 2, flexibility: 1, indoor: false });
  const storm = plantSwayAmplitude({ windSpeedMs: 36, height: 2, flexibility: 1, indoor: false });
  assert.ok(calm < strong && strong < storm && storm <= 0.6);
  assert.ok(plantSwayAmplitude({ windSpeedMs: 20, height: 3, flexibility: 1, indoor: false }) > strong);
  assert.ok(plantSwayAmplitude({ windSpeedMs: 20, height: 2, flexibility: 1.4, indoor: false }) > strong);
  assert.ok(plantSwayAmplitude({ windSpeedMs: 20, height: 2, flexibility: 1, indoor: true }) < strong * 0.3);
  const angles = Array.from({ length: 12 }, (_, i) => plantSwayAngle({ windSpeedMs: 15, time: i * 0.35, phase: 0.4, height: 2, flexibility: 1, indoor: false }));
  assert.ok(Math.max(...angles) - Math.min(...angles) > 0.02);
  const plant = createPlantVisual({ id: 'tree-1', type: 'tree', width: 3, depth: 3, height: 4.2, color: '#5f7c57', growth: 0.7, water: 60, health: 100 });
  assert.ok(plant.userData.plant);
  const item = { type: 'tree', width: 3, depth: 3, height: 4.2, color: '#5f7c57', growth: 0.7, water: 60, health: 100 };
  updatePlantVisual(plant, item, { windSpeedMs: 25, windDirectionVector: { x: 1, z: 0 } }, 1.3, false);
  const east = plant.userData.plant.sway.rotation.z;
  updatePlantVisual(plant, item, { windSpeedMs: 25, windDirectionVector: { x: 0, z: 1 } }, 1.3, false);
  const south = plant.userData.plant.sway.rotation.x;
  assert.ok(Math.abs(east) > 0.02 && Math.abs(south) > 0.02);
  updatePlantVisual(plant, { ...item, health: 100 }, { windSpeedMs: 0 }, 1.3, true);
  const healthy = plant.userData.plant.leafMat.color.getHex();
  updatePlantVisual(plant, { ...item, health: 5 }, { windSpeedMs: 0 }, 1.3, true);
  assert.notEqual(plant.userData.plant.leafMat.color.getHex(), healthy);
  const small = createPlantVisual({ id: 'tree-2', type: 'tree', width: 3, depth: 3, height: 4.2, color: '#5f7c57', growth: 0.2, water: 60, health: 100 });
  assert.ok(plant.userData.plant.grow.scale.x > small.userData.plant.grow.scale.x);
  const npc = createNPCVisual({ name: 'Test', color: '#ff0000' });
  assert.ok(npc.userData.npc);
  updateNPCVisual(npc, true, 1);
  assert.ok(npc.userData.animation.legs[0].rotation.x !== 0);
});

/* ---------------- validation ---------------- */

test('default project validation produces no FAIL, one NOT_VERIFIABLE engineering disclaimer and all categories', () => {
  const project = makeDefaultProject(defaultFurniture);
  const result = validateProject(project);
  assert.equal(result.summary.FAIL, 0);
  assert.ok(result.summary.PASS > 25);
  assert.equal(result.summary.NOT_VERIFIABLE, 1);
  assert.deepEqual(Object.keys(result.summary), ['PASS', 'WARNING', 'FAIL', 'NOT_VERIFIABLE']);
  assert.deepEqual(Object.keys(STATUS_LABELS), ['PASS', 'WARNING', 'FAIL', 'NOT_VERIFIABLE']);
  assert.ok(result.checks.some(check => check.category === 'geometry'));
  assert.ok(result.checks.some(check => check.category === 'connectivity'));
  assert.ok(result.checks.some(check => check.category === 'structure'));
  assert.ok(result.checks.some(check => check.category === 'environment'));
  assert.ok(result.structure.windForceKN > 0);
  assert.ok(result.drainage.roofArea > 0);
  for (const check of result.checks) {
    assert.ok(check.status in VALIDATION_STATUS);
    assert.ok(typeof check.measured === 'string' && typeof check.expected === 'string' && typeof check.tolerance === 'string' && typeof check.explanation === 'string');
  }
});

test('validation flags low ceilings, blocked gutters, dry plants and invalid floor elevations with measured values', () => {
  const project = makeDefaultProject(defaultFurniture);
  project.floors[1].elevation = project.floors[0].elevation - 2;
  project.building.roof.gutter = { capacityLps: 0.1, downpipes: 1, blockagePercent: 90 };
  const plant = project.furniture.find(item => item.type === 'plant' && !item.outdoor);
  plant.water = 2; plant.health = 20;
  project.floors[0].width = 6; project.floors[0].depth = 6;
  project.furniture.find(item => !item.outdoor && item.floor === 0 && item.type === 'sofa').x = 5.9;
  project.floors[1].plan = 'rooms';
  const result = validateProject(project);
  assert.ok(result.summary.FAIL >= 1);
  assert.ok(result.checks.find(check => check.id === 'floor.clearance.0').status !== 'PASS');
  assert.ok(result.checks.find(check => check.id === 'water.gutter').status === 'FAIL');
  assert.ok(result.checks.find(check => check.id === 'plants.health').status === 'WARNING');
  assert.ok(result.checks.find(check => check.id === 'objects.bounds').status === 'WARNING');
  assert.ok(result.checks.find(check => check.id === 'stair.0.geometry').status !== 'PASS');
});

test('structural estimate scales with live load and wind direction uses projected area', () => {
  const project = makeDefaultProject(defaultFurniture);
  const weather = weatherState({ time: 0.5, mode: 'storm', wind: 60, windDirectionDeg: 90 });
  const base = structuralEstimate(project, weather);
  assert.ok(base.cumulativeWeightKN > 1000);
  assert.ok(base.windForceKN > 0);
  assert.ok(Math.abs(base.windRatio - base.windForceKN / base.cumulativeWeightKN) < 1e-12);
  const heavy = JSON.parse(JSON.stringify(project));
  heavy.building.structure.liveLoadKPa = 5;
  const heavier = structuralEstimate(heavy, weather);
  assert.ok(heavier.cumulativeWeightKN > base.cumulativeWeightKN);
  assert.equal(base.columnChecks.length, project.floors.length - 1);
  const east = structuralEstimate(project, weatherState({ time: 0.5, mode: 'storm', wind: 60, windDirectionDeg: 90 }));
  const north = structuralEstimate(project, weatherState({ time: 0.5, mode: 'storm', wind: 60, windDirectionDeg: 0 }));
  assert.ok(east.facadeWidth > north.facadeWidth);
});

/* ---------------- NPC navigation ---------------- */

test('sample home rooms are connected on all three storeys, NPCs spawn safely and stairs remain blocked for NPCs', () => {
  const project = makeDefaultProject(defaultFurniture);
  const arch = makeArch(project.floors);
  const points = [
    [{ x: -1.0, z: 2.5 }, { x: -1.0, z: -3.5 }, { x: 2.5, z: -0.8 }, { x: 2.6, z: 2.8 }],
    [{ x: -3.0, z: 1.0 }, { x: -1.5, z: -2.5 }, { x: 2.5, z: -0.8 }, { x: 2.6, z: 2.8 }],
    [{ x: -3.0, z: 1.0 }, { x: -3.0, z: -1.5 }],
  ];
  for (let floorIndex = 0; floorIndex < project.floors.length; floorIndex++) {
    const bounds = interiorBounds(project.floors[floorIndex]);
    const colliders = wallCollidersWithFurniture(project, floorIndex);
    for (const point of points[floorIndex]) assert.ok(isPositionWalkable(point.x, point.z, colliders, 0.24, bounds), `floor ${floorIndex} point ${point.x},${point.z}`);
    for (let i = 1; i < points[floorIndex].length; i++) {
      const path = findPath(points[floorIndex][0], points[floorIndex][i], colliders, bounds, 0.24, floorIndex + 1);
      assert.ok(path.length > 0, `floor ${floorIndex} route ${i}`);
    }
  }
  for (const npc of project.npcs) {
    const bounds = interiorBounds(project.floors[npc.floor]);
    const colliders = wallCollidersWithFurniture(project, npc.floor);
    assert.ok(isPositionWalkable(npc.x, npc.z, colliders, 0.25, bounds), npc.name);
  }
  for (let pair = 0; pair < project.floors.length - 1; pair++) {
    const stair = stairLayoutForPair(project.floors, pair);
    const x = (stair.x0 + stair.x1) / 2, z = (stair.zTop + stair.zBottom) / 2;
    assert.equal(isPositionWalkable(x, z, arch.collidersByFloor[pair], 0.24, arch.boundsByFloor[pair]), false);
  }
});

test('NPC radius clears a one metre door, rejects narrow passages and follows a player through a doorway', () => {
  const bounds = { minX: -4, maxX: 4, minZ: -4, maxZ: 4 };
  const wall = (minX, maxX, minZ, maxZ) => ({ minX, maxX, minZ, maxZ });
  const doorColliders = [wall(-0.09, 0.09, -4, -0.5), wall(-0.09, 0.09, 0.5, 4)];
  assert.equal(isPositionWalkable(0, 0, doorColliders, 0.24, bounds), true);
  assert.equal(isPositionWalkable(0, 2, doorColliders, 0.24, bounds), false);
  assert.equal(isPositionWalkable(4, 0, [], 0.24, bounds), false);
  const narrow = [wall(-0.09, 0.09, -4, -0.22), wall(-0.09, 0.09, 0.22, 4)];
  assert.equal(isPositionWalkable(0, 0, narrow, 0.24, bounds), false);
  assert.deepEqual(findPath({ x: -2, z: 0 }, { x: 2, z: 0 }, [{ minX: -0.09, maxX: 0.09, minZ: -4, maxZ: 4 }], bounds, 0.24, 2), []);
  const npc = { x: -2, z: 0, rotation: 0, behavior: 'follow', speed: 1.5, floor: 0 };
  const player = { x: 2, z: 0 };
  let elapsed = 0, moved = 0, previous = { x: npc.x, z: npc.z };
  for (let i = 0; i < 1200 && Math.hypot(npc.x - player.x, npc.z - player.z) > 1.0; i++) {
    const moving = advanceNPC(npc, 0.1, { bounds, colliders: doorColliders, player, elapsed: elapsed += 0.1, worldVersion: 9 });
    if (moving) moved += Math.hypot(npc.x - previous.x, npc.z - previous.z);
    previous = { x: npc.x, z: npc.z };
  }
  assert.ok(Math.hypot(npc.x - player.x, npc.z - player.z) <= 1.05);
  assert.ok(moved > 2.5);
  const follower = { x: 0, z: 0, rotation: 0, behavior: 'follow', speed: 1.5, floor: 0 };
  assert.equal(advanceNPC(follower, 0.1, { bounds, colliders: [], player: null, elapsed: 0.1, worldVersion: 1 }), false);
  const idle = { x: 1, z: 1, rotation: 0, behavior: 'idle', speed: 1.2, floor: 2 };
  assert.equal(advanceNPC(idle, 0.1, { bounds, colliders: [], player: { x: 0, z: 0 }, elapsed: 0.2, worldVersion: 1 }), false);
  assert.equal(idle.floor, 2);
});

test('an NPC embedded by a layout change is recovered onto free floor of its own storey', () => {
  const bounds = { minX: -3, maxX: 3, minZ: -3, maxZ: 3 };
  const colliders = [{ minX: -0.5, maxX: 0.5, minZ: -0.5, maxZ: 0.5 }];
  const npc = { x: 0, z: 0, rotation: 0, behavior: 'idle', speed: 1.2, floor: 2 };
  advanceNPC(npc, 0.1, { bounds, colliders, elapsed: 0.1, worldVersion: 5 });
  assert.ok(isPositionWalkable(npc.x, npc.z, colliders, 0.24, bounds));
  assert.equal(npc.floor, 2);
});
