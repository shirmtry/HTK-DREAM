export const STORAGE_KEY = 'htk-dream.v1';
export const LEGACY_STORAGE_KEY = 'nest-home-studio.v1';
export const uid = (prefix = 'item') => `${prefix}-${crypto.randomUUID()}`;
const finite = (v, fallback, min, max) => Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : fallback;
const color = (v, fallback) => /^#[0-9a-f]{6}$/i.test(v || '') ? v : fallback;
const label = (v, fallback) => typeof v === 'string' && v.trim() ? v.trim().slice(0, 64) : fallback;

export function makeDefaultProject(defaultFurniture) {
  return {
    version: 1, name: 'Ngôi nhà đầu tiên', house: { width: 12, depth: 10, height: 2.8 },
    furniture: defaultFurniture({ width: 12, depth: 10 }),
    npcs: [{ id: uid('npc'), name: 'Minh', x: -0.7, z: 1.4, rotation: -0.4, color: '#d07854', behavior: 'wander', speed: 1.2 }],
    settings: { time: 45, grid: true, cutaway: true, shadows: true, animateNPCs: true, snap: true },
  };
}

export function normalizeProject(raw, catalog) {
  if (!raw || raw.version !== 1 || !raw.house || !Array.isArray(raw.furniture) || !Array.isArray(raw.npcs)) {
    throw new Error('Tệp không đúng định dạng HTK DREAM phiên bản 1.');
  }
  if (raw.furniture.length > 250 || raw.npcs.length > 30) throw new Error('Giới hạn 250 đồ vật và 30 NPC trong một bản thiết kế.');
  const house = { width: finite(raw.house.width, 12, 6, 24), depth: finite(raw.house.depth, 10, 6, 24), height: finite(raw.house.height, 2.8, 2.2, 4) };
  const ids = new Set();
  const freshID = (v, prefix) => { const id = typeof v === 'string' && v.length < 100 && !ids.has(v) ? v : uid(prefix); ids.add(id); return id; };
  const furniture = raw.furniture.map(item => {
    const entry = catalog.find(c => c.type === item?.type);
    if (!entry) throw new Error('Tệp chứa đồ vật không được hỗ trợ.');
    return { id: freshID(item.id, 'item'), type: entry.type, name: label(item.name, entry.name),
      x: finite(item.x, 0, -house.width / 2, house.width / 2), z: finite(item.z, 0, -house.depth / 2, house.depth / 2),
      rotation: finite(item.rotation, 0, -Math.PI * 100, Math.PI * 100),
      width: finite(item.width, entry.width, 0.1, 8), depth: finite(item.depth, entry.depth, 0.1, 8),
      height: finite(item.height, entry.height, 0.01, 4), color: color(item.color, entry.color),
    };
  });
  const npcs = raw.npcs.map(npc => ({
    id: freshID(npc?.id, 'npc'), name: label(npc?.name, 'NPC'), x: finite(npc?.x, 0, -house.width / 2, house.width / 2),
    z: finite(npc?.z, 0, -house.depth / 2, house.depth / 2), rotation: finite(npc?.rotation, 0, -Math.PI * 100, Math.PI * 100),
    color: color(npc?.color, '#d07854'), behavior: ['idle', 'wander', 'follow'].includes(npc?.behavior) ? npc.behavior : 'idle', speed: finite(npc?.speed, 1.2, 0.3, 3),
  }));
  const s = raw.settings || {};
  return { version: 1, name: label(raw.name, 'Ngôi nhà của bạn'), house, furniture, npcs, settings: {
    time: finite(s.time, 45, 0, 100), grid: s.grid !== false, cutaway: s.cutaway !== false, shadows: s.shadows !== false, animateNPCs: s.animateNPCs !== false, snap: s.snap !== false,
  } };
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
