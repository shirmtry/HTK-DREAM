import { clamp, FLOOR_BASE, DEFAULT_SLAB_THICKNESS, DEFAULT_WALL_THICKNESS, DEFAULT_WALL_HEIGHT, MAX_FLOORS, FLOOR_NAMES, floorName, planLayout, interiorBounds, siteBounds, SOIL_TYPES } from './building.js';
import { isPlantType, normalizePlantTraits } from './plants.js';
import { WEATHER_MODES, SEASONS } from './weather.js';

export const PROJECT_VERSION = 2;
export const STORAGE_KEY = 'htk-dream.v2';
export const LEGACY_STORAGE_KEYS = ['htk-dream.v1', 'nest-home-studio.v1'];
export const MAX_FURNITURE = 250;
export const MAX_NPCS = 30;
export const uid = (prefix = 'item') => `${prefix}-${crypto.randomUUID()}`;
const finite = (v, fallback, min, max) => Number.isFinite(Number(v)) ? clamp(Number(v), min, max) : fallback;
const color = (v, fallback) => /^#[0-9a-f]{6}$/i.test(v || '') ? v : fallback;
const label = (v, fallback) => typeof v === 'string' && v.trim() ? v.trim().slice(0, 64) : fallback;
const oneOf = (v, list, fallback) => Array.isArray(list) ? (list.some(entry => entry.id === v || entry === v) ? v : fallback) : (list && typeof list === 'object' && Object.prototype.hasOwnProperty.call(list, v) ? v : fallback);

export function defaultSite() {
  return { name: 'Khu đất', width: 30, depth: 26, groundElevation: -0.24, orientation: 0, soil: 'loam', soilMoisture: 0.28 };
}

export function defaultBuilding() {
  return {
    name: 'HTK DREAM',
    roof: {
      style: 'gable', pitchDeg: 30, overhang: 0.55, material: 'terracotta', color: '#ad5b3e',
      gutter: { capacityLps: 4.5, downpipes: 2, blockagePercent: 0 },
    },
    foundation: { slabThickness: 0.35, footingWidth: 0.6, footingDepth: 0.6, material: 'concrete', color: '#d8d3c7' },
    structure: { material: 'concrete', liveLoadKPa: 2.0, columnSize: 0.3, beamDepth: 0.34 },
  };
}

export function defaultFloor(level = 0, overrides = {}) {
  return {
    id: overrides.id || `floor-${level}`,
    name: overrides.name || floorName(level),
    level,
    elevation: overrides.elevation,
    width: 12,
    depth: 10,
    slabThickness: level === 0 ? 0.3 : DEFAULT_SLAB_THICKNESS,
    wallHeight: DEFAULT_WALL_HEIGHT,
    wallThickness: DEFAULT_WALL_THICKNESS,
    wallColor: '#f5f1e8',
    plan: level === 2 ? 'open' : 'rooms',
    windowPattern: level === 1 ? 'large' : 'full',
    balcony: level === 1,
    floorFinish: { material: level === 0 ? 'tile' : 'wood', color: level === 0 ? '#d8d4c6' : '#c8a678' },
    ceiling: { enabled: true, material: 'plaster', color: '#f8f5ee', thickness: 0.06 },
    ...overrides,
  };
}

export function defaultFloors() {
  const floors = [];
  for (let level = 0; level < 3; level++) {
    const floor = defaultFloor(level);
    const previous = floors[level - 1];
    floor.level = level;
    floor.elevation = level === 0 ? FLOOR_BASE : previous.elevation + previous.wallHeight + floor.slabThickness;
    floors.push(floor);
  }
  return floors;
}

export function makeDefaultProject(defaultFurniture) {
  const site = defaultSite();
  const building = defaultBuilding();
  const floors = defaultFloors();
  floors.forEach(regenerateRooms);
  const furniture = defaultFurniture(floors);
  const npcs = [
    { id: uid('npc'), name: 'Minh', x: -0.7, z: 1.4, floor: 0, rotation: -0.4, color: '#d07854', behavior: 'wander', speed: 1.2 },
    { id: uid('npc'), name: 'Lan', x: -2.6, z: 1.0, floor: 1, rotation: 0.6, color: '#5f8a86', behavior: 'wander', speed: 1.05 },
  ];
  return {
    version: PROJECT_VERSION,
    site,
    building,
    floors,
    furniture,
    npcs,
    settings: {
      time: 45, season: 'summer', weather: 'clear', wind: 35, windDirectionDeg: 225,
      grid: true, section: 'none', isolateFloor: false, showRoof: true, showCeilings: true, showSlabs: true,
      showWalls: true, showStructure: true,
      shadows: true, animateNPCs: true, snap: true, growPlants: true, activeFloor: 0,
    },
  };
}

export function regenerateRooms(floor) {
  floor.rooms = planLayout(floor).rooms.map(room => ({
    name: room.name,
    function: room.function,
    minX: round3(room.minX), maxX: round3(room.maxX), minZ: round3(room.minZ), maxZ: round3(room.maxZ),
  }));
  return floor;
}
function round3(value) { return Math.round(value * 1000) / 1000; }

function normalizeFloor(raw, index, floors, forcedLevel = null) {
  const defaults = defaultFloor(index);
  const source = raw || {};
  const level = forcedLevel === null ? clamp(Math.round(finite(source.level, index, 0, MAX_FLOORS - 1)), 0, MAX_FLOORS - 1) : forcedLevel;
  const previous = floors[index - 1];
  const fallbackElevation = previous ? previous.elevation + previous.wallHeight + (Number(source.slabThickness) || DEFAULT_SLAB_THICKNESS) : FLOOR_BASE;
  const floor = {
    id: typeof source.id === 'string' && source.id.length < 100 ? source.id : uid('floor'),
    name: label(source.name, floorName(level)),
    level,
    elevation: finite(source.elevation, fallbackElevation, -2, 40),
    width: finite(source.width, defaults.width, 4, 40),
    depth: finite(source.depth, defaults.depth, 4, 40),
    slabThickness: finite(source.slabThickness, defaults.slabThickness, 0.1, 0.6),
    wallHeight: finite(source.wallHeight, defaults.wallHeight, 2.2, 5),
    wallThickness: finite(source.wallThickness, defaults.wallThickness, 0.08, 0.4),
    wallColor: color(source.wallColor, '#f5f1e8'),
    plan: oneOf(source.plan, ['rooms', 'studio', 'open'], defaults.plan),
    windowPattern: oneOf(source.windowPattern, ['full', 'large', 'minimal'], defaults.windowPattern),
    balcony: Boolean(source.balcony),
    floorFinish: {
      material: oneOf(source.floorFinish?.material, ['wood', 'tile', 'marble', 'terrazzo', 'concrete'], defaults.floorFinish.material),
      color: color(source.floorFinish?.color, defaults.floorFinish.color),
    },
    ceiling: {
      enabled: source.ceiling?.enabled !== false,
      material: oneOf(source.ceiling?.material, ['plaster', 'wood', 'concrete'], 'plaster'),
      color: color(source.ceiling?.color, '#f8f5ee'),
      thickness: finite(source.ceiling?.thickness, 0.06, 0.02, 0.2),
    },
  };
  return regenerateRooms(floor);
}

function normalizeLegacyV1(raw, catalog) {
  const width = finite(raw.house?.width, 12, 6, 24);
  const depth = finite(raw.house?.depth, 10, 6, 24);
  const height = finite(raw.house?.height, 2.8, 2.2, 4);
  const s = raw.settings || {};
  const floor = normalizeFloor({
    width, depth, wallHeight: height, elevation: FLOOR_BASE, plan: 'rooms', windowPattern: 'full',
    floorFinish: { material: 'wood', color: '#c8a678' }, ceiling: { enabled: true },
  }, 0, [], 0);
  floor.name = 'Tầng trệt';
  const rawFurniture = Array.isArray(raw.furniture) ? raw.furniture : [];
  const rawNpcs = Array.isArray(raw.npcs) ? raw.npcs : [];
  const project = {
    version: PROJECT_VERSION,
    site: defaultSite(),
    building: defaultBuilding(),
    floors: [floor],
    furniture: rawFurniture.map(item => ({ ...item, floor: 0 })),
    npcs: rawNpcs.map(npc => ({ ...npc, floor: 0 })),
    settings: {
      time: s.time, weather: 'clear', wind: 35, windDirectionDeg: 225, season: 'summer',
      grid: s.grid !== false, section: s.cutaway === true ? 'floor' : 'none', isolateFloor: false,
      showRoof: true, showCeilings: true, showSlabs: true, showWalls: true, showStructure: true,
      shadows: s.shadows !== false, animateNPCs: s.animateNPCs !== false, snap: s.snap !== false, growPlants: true, activeFloor: 0,
    },
    name: raw.name,
  };
  return normalizeProject(project, catalog, true);
}

function normalizeInterimV2(raw, catalog) {
  const count = clamp(Math.round(finite(raw.house?.floors, 2, 1, MAX_FLOORS)), 1, MAX_FLOORS);
  const floors = [];
  for (let level = 0; level < count; level++) {
    const finish = raw.floorFinishes?.[level];
    const previous = floors[level - 1];
    const floor = normalizeFloor({
      width: raw.house.width, depth: raw.house.depth, wallHeight: raw.house.height,
      elevation: level === 0 ? FLOOR_BASE : previous.elevation + previous.wallHeight + DEFAULT_SLAB_THICKNESS,
      plan: level === 2 ? 'open' : 'rooms', windowPattern: level === 1 ? 'large' : 'full', balcony: level === 1,
      floorFinish: finish || undefined,
    }, level, floors, level);
    floors.push(floor);
  }
  const building = defaultBuilding();
  if (raw.house?.roofStyle === 'flat') { building.roof.style = 'flat'; building.roof.pitchDeg = 15; }
  else if (raw.house?.roofStyle === 'hip') building.roof.style = 'hip';
  return normalizeProject({
    version: PROJECT_VERSION,
    site: defaultSite(),
    building,
    floors,
    furniture: raw.furniture || [],
    npcs: raw.npcs || [],
    settings: { ...raw.settings, season: raw.settings?.season || 'summer', windDirectionDeg: raw.settings?.windDirectionDeg ?? 225, section: raw.settings?.cutaway === true ? 'floor' : 'none' },
    name: raw.name,
  }, catalog, true);
}

export function normalizeProject(raw, catalog, skipLegacyCheck = false) {
  if (raw && raw.version === 1 && !skipLegacyCheck) return normalizeLegacyV1(raw, catalog);
  if (raw && raw.version === 2 && raw.house && !Array.isArray(raw.floors) && !skipLegacyCheck) return normalizeInterimV2(raw, catalog);
  if (!raw || raw.version !== PROJECT_VERSION || !Array.isArray(raw.floors) || !Array.isArray(raw.furniture) || !Array.isArray(raw.npcs)) {
    throw new Error('Tệp không đúng định dạng HTK DREAM phiên bản 2.');
  }
  if (!raw.floors.length || raw.floors.length > MAX_FLOORS) throw new Error(`Số tầng phải từ 1 đến ${MAX_FLOORS}.`);
  if (raw.furniture.length > MAX_FURNITURE || raw.npcs.length > MAX_NPCS) throw new Error('Giới hạn 250 đồ vật và 30 NPC trong một bản thiết kế.');
  const site = {
    name: label(raw.site?.name, 'Khu đất'),
    width: finite(raw.site?.width, 30, 8, 80),
    depth: finite(raw.site?.depth, 26, 8, 80),
    groundElevation: finite(raw.site?.groundElevation, -0.24, -2, 1),
    orientation: finite(raw.site?.orientation, 0, 0, 359),
    soil: oneOf(raw.site?.soil, SOIL_TYPES, 'loam'),
    soilMoisture: finite(raw.site?.soilMoisture, 0.28, 0, 1),
  };
  const floors = [];
  const floorIds = new Set();
  for (let index = 0; index < raw.floors.length; index++) {
    const source = raw.floors[index] || {};
    let floor = normalizeFloor(source, index, floors, index);
    if (floorIds.has(floor.id)) floor = { ...floor, id: uid('floor') };
    floorIds.add(floor.id);
    floors.push(floor);
  }
  floors.forEach(floor => { floor.level = floors.indexOf(floor); });
  const buildingSource = raw.building || {};
  const roofSource = buildingSource.roof || {};
  const gutter = roofSource.gutter || {};
  const building = {
    name: label(buildingSource.name, 'HTK DREAM'),
    roof: {
      style: oneOf(roofSource.style, ['gable', 'hip', 'flat'], 'gable'),
      pitchDeg: finite(roofSource.pitchDeg, 30, 5, 60),
      overhang: finite(roofSource.overhang, 0.55, 0, 2),
      material: oneOf(roofSource.material, ['terracotta', 'concrete', 'metal'], 'terracotta'),
      color: color(roofSource.color, '#ad5b3e'),
      gutter: {
        capacityLps: finite(gutter.capacityLps, 4.5, 0, 50),
        downpipes: clamp(Math.round(finite(gutter.downpipes, 2, 0, 8)), 0, 8),
        blockagePercent: finite(gutter.blockagePercent, 0, 0, 95),
      },
    },
    foundation: {
      slabThickness: finite(buildingSource.foundation?.slabThickness, 0.35, 0.15, 0.8),
      footingWidth: finite(buildingSource.foundation?.footingWidth, 0.6, 0.3, 1.5),
      footingDepth: finite(buildingSource.foundation?.footingDepth, 0.6, 0.3, 1.5),
      material: oneOf(buildingSource.foundation?.material, ['concrete', 'brick'], 'concrete'),
      color: color(buildingSource.foundation?.color, '#d8d3c7'),
    },
    structure: {
      material: oneOf(buildingSource.structure?.material, ['concrete', 'steel', 'wood'], 'concrete'),
      liveLoadKPa: finite(buildingSource.structure?.liveLoadKPa, 2.0, 0.5, 10),
      columnSize: finite(buildingSource.structure?.columnSize, 0.24, 0.18, 0.8),
      beamDepth: finite(buildingSource.structure?.beamDepth, 0.32, 0.2, 0.9),
    },
  };
  const ids = new Set();
  const freshID = (v, prefix) => {
    const id = typeof v === 'string' && v.length < 100 && !ids.has(v) ? v : uid(prefix);
    ids.add(id);
    return id;
  };
  const siteRect = siteBounds(site);
  const furniture = raw.furniture.map(item => {
    const entry = catalog.find(candidate => candidate.type === item?.type);
    if (!entry) throw new Error('Tệp chứa đồ vật không được hỗ trợ.');
    const outdoor = Boolean(entry.outdoor);
    let normalized = {
      id: freshID(item.id, 'item'), type: entry.type,
      name: label(item.name, entry.name),
      x: finite(item.x, 0, siteRect.minX + 0.1, siteRect.maxX - 0.1),
      z: finite(item.z, 0, siteRect.minZ + 0.1, siteRect.maxZ - 0.1),
      floor: clamp(Math.round(finite(item.floor, 0, 0, floors.length - 1)), 0, floors.length - 1),
      rotation: finite(item.rotation, 0, -Math.PI * 100, Math.PI * 100),
      width: finite(item.width, entry.width, 0.1, 12),
      depth: finite(item.depth, entry.depth, 0.1, 12),
      height: finite(item.height, entry.height, 0.01, 12),
      color: color(item.color, entry.color),
      outdoor,
    };
    if (isPlantType(entry.type) || entry.plant) {
      normalized = normalizePlantTraits({ ...normalized, growth: item.growth, water: item.water, health: item.health });
    } else if ('plant' in normalized) delete normalized.plant;
    return normalized;
  });
  const npcs = raw.npcs.map(npc => {
    const floor = clamp(Math.round(finite(npc?.floor, 0, 0, floors.length - 1)), 0, floors.length - 1);
    const bounds = interiorBounds(floors[floor]);
    return {
      id: freshID(npc?.id, 'npc'),
      name: label(npc?.name, 'NPC'),
      x: finite(npc?.x, 0, bounds.minX + 0.1, bounds.maxX - 0.1),
      z: finite(npc?.z, 0, bounds.minZ + 0.1, bounds.maxZ - 0.1),
      floor,
      rotation: finite(npc?.rotation, 0, -Math.PI * 100, Math.PI * 100),
      color: color(npc?.color, '#d07854'),
      behavior: ['idle', 'wander', 'follow'].includes(npc?.behavior) ? npc.behavior : 'idle',
      speed: finite(npc?.speed, 1.2, 0.3, 3),
    };
  });
  const s = raw.settings || {};
  return {
    version: PROJECT_VERSION,
    site,
    building,
    floors,
    furniture,
    npcs,
    settings: {
      time: finite(s.time, 45, 0, 100),
      season: oneOf(s.season, SEASONS, 'summer'),
      weather: oneOf(s.weather, WEATHER_MODES, 'clear'),
      wind: finite(s.wind, 35, 0, 100),
      windDirectionDeg: finite(s.windDirectionDeg, 225, 0, 359),
      grid: s.grid !== false,
      section: oneOf(s.section, ['none', 'floor', 'vertical'], 'none'),
      isolateFloor: s.isolateFloor === true,
      showRoof: s.showRoof !== false,
      showCeilings: s.showCeilings !== false,
      showSlabs: s.showSlabs !== false,
      showWalls: s.showWalls !== false,
      showStructure: s.showStructure !== false,
      shadows: s.shadows !== false,
      animateNPCs: s.animateNPCs !== false,
      snap: s.snap !== false,
      growPlants: s.growPlants !== false,
      activeFloor: clamp(Math.round(finite(s.activeFloor, 0, 0, floors.length - 1)), 0, floors.length - 1),
    },
  };
}

export function equipmentBounds(item, floor) {
  const bounds = floorBounds(floor);
  return {
    minX: Math.max(bounds.minX, item.x - item.width / 2),
    maxX: Math.min(bounds.maxX, item.x + item.width / 2),
    minZ: Math.max(bounds.minZ, item.z - item.depth / 2),
    maxZ: Math.min(bounds.maxZ, item.z + item.depth / 2),
  };
}

export function clampIndoorItemsToFloor(project, floorIndex) {
  const floor = project.floors[floorIndex];
  if (!floor) return 0;
  const bounds = interiorBounds(floor);
  let moved = 0;
  for (const item of project.furniture) {
    if (item.outdoor || item.floor !== floorIndex) continue;
    const halfW = item.width / 2;
    const halfD = item.depth / 2;
    const minX = bounds.minX + halfW;
    const maxX = bounds.maxX - halfW;
    const minZ = bounds.minZ + halfD;
    const maxZ = bounds.maxZ - halfD;
    const nextX = clamp(item.x, Math.min(minX, maxX), Math.max(minX, maxX));
    const nextZ = clamp(item.z, Math.min(minZ, maxZ), Math.max(minZ, maxZ));
    if (Math.abs(nextX - item.x) > 1e-6 || Math.abs(nextZ - item.z) > 1e-6) { item.x = nextX; item.z = nextZ; moved++; }
  }
  for (const npc of project.npcs) {
    if (npc.floor !== floorIndex) continue;
    const nextX = clamp(npc.x, bounds.minX + 0.25, bounds.maxX - 0.25);
    const nextZ = clamp(npc.z, bounds.minZ + 0.25, bounds.maxZ - 0.25);
    if (Math.abs(nextX - npc.x) > 1e-6 || Math.abs(nextZ - npc.z) > 1e-6) { npc.x = nextX; npc.z = nextZ; moved++; }
  }
  return moved;
}

export function insertFloor(project, index, floor = defaultFloor(index)) {
  const at = clamp(Math.round(index), 0, project.floors.length);
  const next = normalizeFloor(floor, at, project.floors.slice(0, at), at);
  const ids = new Set(project.floors.map(entry => entry.id));
  if (ids.has(next.id)) next.id = uid('floor');
  project.floors.splice(at, 0, regenerateRooms(next));
  for (const item of project.furniture) if (!item.outdoor && item.floor >= at) item.floor++;
  for (const npc of project.npcs) if (npc.floor >= at) npc.floor++;
  project.floors.forEach((entry, i) => { entry.level = i; if (!entry.name || /^Tầng|^Lầu/.test(entry.name)) entry.name = floorName(i); });
  project.settings.activeFloor = at;
  return at;
}

export function duplicateFloor(project, index) {
  const source = project.floors[index];
  if (!source) return null;
  const copy = JSON.parse(JSON.stringify(source));
  copy.id = uid('floor');
  copy.name = (source.name || floorName(index)) + ' (bản sao)';
  const at = index + 1;
  project.floors.splice(at, 0, copy);
  for (const item of project.furniture) if (!item.outdoor && item.floor >= at) item.floor++;
  for (const npc of project.npcs) if (npc.floor >= at) npc.floor++;
  project.floors.forEach((entry, i) => { entry.level = i; });
  project.settings.activeFloor = at;
  return at;
}

export function removeFloor(project, index) {
  if (project.floors.length <= 1 || !project.floors[index]) return false;
  project.floors.splice(index, 1);
  project.furniture = project.furniture.filter(item => item.outdoor || item.floor !== index);
  project.npcs = project.npcs.filter(npc => npc.floor !== index);
  for (const item of project.furniture) if (!item.outdoor && item.floor > index) item.floor--;
  for (const npc of project.npcs) if (npc.floor > index) npc.floor--;
  project.floors.forEach((entry, i) => { entry.level = i; });
  project.settings.activeFloor = clamp(project.settings.activeFloor, 0, project.floors.length - 1);
  return true;
}

export function relinkElevations(project) {
  const floors = project.floors;
  if (!floors.length) return;
  floors[0].elevation = FLOOR_BASE;
  for (let i = 1; i < floors.length; i++) {
    floors[i].elevation = Math.round((floors[i - 1].elevation + floors[i - 1].wallHeight + floors[i].slabThickness) * 1000) / 1000;
  }
  project.settings.activeFloor = clamp(project.settings.activeFloor, 0, floors.length - 1);
}

export function footprint(item, padding = 0) {
  const c = Math.abs(Math.cos(item.rotation || 0)), s = Math.abs(Math.sin(item.rotation || 0));
  const hw = (c * item.width + s * item.depth) / 2 + padding;
  const hd = (s * item.width + c * item.depth) / 2 + padding;
  return { minX: item.x - hw, maxX: item.x + hw, minZ: item.z - hd, maxZ: item.z + hd };
}

export function intersects(a, b, epsilon = 0.015) {
  return a.minX < b.maxX - epsilon && a.maxX > b.minX + epsilon && a.minZ < b.maxZ - epsilon && a.maxZ > b.minZ + epsilon;
}

export class SnapshotHistory {
  constructor(initial, limit = 50) { this.limit = limit; this.entries = [JSON.stringify(initial)]; this.index = 0; }
  push(project) {
    const value = JSON.stringify(project);
    if (value === this.entries[this.index]) return;
    this.entries.splice(this.index + 1); this.entries.push(value);
    if (this.entries.length > this.limit) this.entries.shift();
    this.index = this.entries.length - 1;
  }
  undo() { if (!this.canUndo) return null; return JSON.parse(this.entries[--this.index]); }
  redo() { if (!this.canRedo) return null; return JSON.parse(this.entries[++this.index]); }
  get canUndo() { return this.index > 0; }
  get canRedo() { return this.index < this.entries.length - 1; }
}
