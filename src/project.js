import { clamp, FLOOR_FINISHES, MAX_FLOORS } from './building.js';
import { isPlantType, normalizePlantTraits } from './plants.js';
import { WEATHER_MODES } from './weather.js';

export const STORAGE_KEY = 'htk-dream.v2';
export const LEGACY_STORAGE_KEYS = ['htk-dream.v1', 'nest-home-studio.v1'];
export const PROJECT_VERSION = 2;
export const MAX_FURNITURE = 250;
export const MAX_NPCS = 30;
export const uid = (prefix = 'item') => `${prefix}-${crypto.randomUUID()}`;
const finite = (v, fallback, min, max) => Number.isFinite(Number(v)) ? clamp(Number(v), min, max) : fallback;
const color = (v, fallback) => /^#[0-9a-f]{6}$/i.test(v || '') ? v : fallback;
const label = (v, fallback) => typeof v === 'string' && v.trim() ? v.trim().slice(0, 64) : fallback;

export function defaultFloorFinishes(floors = 2) {
  return Array.from({ length: floors }, (_, floor) => {
    const material = floor === 0 ? 'tile' : 'wood';
    const definition = FLOOR_FINISHES.find(entry => entry.id === material);
    return { material, color: definition.color };
  });
}

export function makeDefaultProject(defaultFurniture) {
  const house = { width: 12, depth: 10, height: 2.8, floors: 2, roofStyle: 'gable' };
  return {
    version: PROJECT_VERSION,
    name: 'Ngôi nhà đầu tiên',
    house,
    floorFinishes: defaultFloorFinishes(house.floors),
    furniture: defaultFurniture(house),
    npcs: [
      { id: uid('npc'), name: 'Minh', x: -0.7, z: 1.4, rotation: -0.4, color: '#d07854', behavior: 'wander', speed: 1.2, floor: 0 },
      { id: uid('npc'), name: 'Lan', x: -2.6, z: 2.7, rotation: 0.6, color: '#5f8a86', behavior: 'wander', speed: 1.05, floor: 1 },
    ],
    settings: {
      time: 45, grid: true, cutaway: false, shadows: true, animateNPCs: true, snap: true,
      weather: 'clear', wind: 35, growPlants: true, activeFloor: 0,
    },
  };
}

export function normalizeProject(raw, catalog) {
  if (!raw || ![1, 2].includes(raw.version) || !raw.house || !Array.isArray(raw.furniture) || !Array.isArray(raw.npcs)) {
    throw new Error('Tệp không đúng định dạng HTK DREAM (phiên bản 1 hoặc 2).');
  }
  if (raw.furniture.length > MAX_FURNITURE || raw.npcs.length > MAX_NPCS) {
    throw new Error('Giới hạn 250 đồ vật và 30 NPC trong một bản thiết kế.');
  }
  const source = raw.house;
  const floors = raw.version === 1 ? 1 : clamp(Math.round(finite(source.floors, 2, 1, MAX_FLOORS)), 1, MAX_FLOORS);
  const house = {
    width: finite(source.width, 12, 6, 24),
    depth: finite(source.depth, 10, 6, 24),
    height: finite(source.height, 2.8, 2.2, 4),
    floors,
    roofStyle: source.roofStyle === 'flat' ? 'flat' : 'gable',
  };
  const rawFinishes = Array.isArray(raw.floorFinishes) ? raw.floorFinishes : [];
  const floorFinishes = Array.from({ length: floors }, (_, floor) => {
    const entry = rawFinishes[floor] || {};
    const material = FLOOR_FINISHES.some(definition => definition.id === entry.material) ? entry.material : (floor === 0 ? 'tile' : 'wood');
    const definition = FLOOR_FINISHES.find(item => item.id === material);
    return { material, color: color(entry.color, definition.color) };
  });
  const ids = new Set();
  const freshID = (v, prefix) => {
    const id = typeof v === 'string' && v.length < 100 && !ids.has(v) ? v : uid(prefix);
    ids.add(id);
    return id;
  };
  const clampFloor = value => clamp(Math.round(finite(value, 0, 0, floors - 1)), 0, floors - 1);
  const furniture = raw.furniture.map(item => {
    const entry = catalog.find(candidate => candidate.type === item?.type);
    if (!entry) throw new Error('Tệp chứa đồ vật không được hỗ trợ.');
    let normalized = {
      id: freshID(item.id, 'item'), type: entry.type, name: label(item.name, entry.name),
      x: finite(item.x, 0, -house.width / 2, house.width / 2),
      z: finite(item.z, 0, -house.depth / 2, house.depth / 2),
      floor: climbFloor(item.floor, clampFloor),
      rotation: finite(item.rotation, 0, -Math.PI * 100, Math.PI * 100),
      width: finite(item.width, entry.width, 0.1, 8),
      depth: finite(item.depth, entry.depth, 0.1, 8),
      height: finite(item.height, entry.height, 0.01, 4),
      color: color(item.color, entry.color),
    };
    if (isPlantType(entry.type) || entry.plant) normalized = normalizePlantTraits({ ...normalized, growth: item.growth, water: item.water, health: item.health });
    return normalized;
  });
  const npcs = raw.npcs.map(npc => ({
    id: freshID(npc?.id, 'npc'),
    name: label(npc?.name, 'NPC'),
    x: finite(npc?.x, 0, -house.width / 2, house.width / 2),
    z: finite(npc?.z, 0, -house.depth / 2, house.depth / 2),
    floor: climbFloor(npc?.floor, clampFloor),
    rotation: finite(npc?.rotation, 0, -Math.PI * 100, Math.PI * 100),
    color: color(npc?.color, '#d07854'),
    behavior: ['idle', 'wander', 'follow'].includes(npc?.behavior) ? npc.behavior : 'idle',
    speed: finite(npc?.speed, 1.2, 0.3, 3),
  }));
  const s = raw.settings || {};
  const activeFloor = clamp(Math.round(finite(s.activeFloor, 0, 0, floors - 1)), 0, floors - 1);
  return {
    version: PROJECT_VERSION,
    name: label(raw.name, 'Ngôi nhà của bạn'),
    house,
    floorFinishes,
    furniture,
    npcs,
    settings: {
      time: finite(s.time, 45, 0, 100),
      grid: s.grid !== false,
      cutaway: s.cutaway === true,
      shadows: s.shadows !== false,
      animateNPCs: s.animateNPCs !== false,
      snap: s.snap !== false,
      weather: WEATHER_MODES[s.weather] ? s.weather : 'clear',
      wind: finite(s.wind, 35, 0, 100),
      growPlants: s.growPlants !== false,
      activeFloor,
    },
  };
}

function climbFloor(value, clampFloor) {
  return clampFloor(Number.isFinite(Number(value)) ? Number(value) : 0);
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
