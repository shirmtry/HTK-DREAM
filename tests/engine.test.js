import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDefaultProject, normalizeProject, footprint, intersects, SnapshotHistory } from '../src/project.js';
import { CATALOG, defaultFurniture } from '../src/furniture.js';
import { buildArchitecture } from '../src/architecture.js';
import { isPositionWalkable, findPath, advanceNPC } from '../src/npc.js';

const EPSILON = 1e-7;
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < EPSILON, `${actual} should equal ${expected}`);
const defaultProject = () => makeDefaultProject(defaultFurniture);
const box = (minX, maxX, minZ, maxZ) => ({ minX, maxX, minZ, maxZ });
const bounds = box(-4, 4, -4, 4);
const wallWithDoor = [box(-0.1, 0.1, -4, -0.5), box(-0.1, 0.1, 0.5, 4)];

function assertSafePath(start, path, colliders, limits, radius = 0.24) {
  let previous = start;
  for (const waypoint of path) {
    const distance = Math.hypot(waypoint.x - previous.x, waypoint.z - previous.z);
    const samples = Math.max(1, Math.ceil(distance / 0.015));
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const x = previous.x + (waypoint.x - previous.x) * t;
      const z = previous.z + (waypoint.z - previous.z) * t;
      assert.ok(isPositionWalkable(x, z, colliders, radius, limits), `Path clips an obstacle at ${x.toFixed(3)}, ${z.toFixed(3)}`);
    }
    previous = waypoint;
  }
}

test('JSON export/import round trip preserves a complete usable project', () => {
  const original = defaultProject();
  const imported = normalizeProject(JSON.parse(JSON.stringify(original)), CATALOG);
  assert.deepEqual(imported.house, original.house);
  assert.deepEqual(imported.npcs, original.npcs);
  assert.deepEqual(imported.settings, original.settings);
  assert.equal(imported.furniture.length, original.furniture.length);
  for (let i = 0; i < imported.furniture.length; i++) {
    const item = imported.furniture[i];
    for (const key of ['id', 'type', 'x', 'z', 'rotation', 'width', 'depth', 'height', 'color']) {
      assert.equal(item[key], original.furniture[i][key]);
    }
  }
  assert.equal(new Set([...imported.furniture, ...imported.npcs].map(item => item.id)).size, imported.furniture.length + imported.npcs.length);
});

test('import bounds malformed dimensions, positions and unsupported behavior without mutating the source', () => {
  const raw = defaultProject();
  raw.house = { width: '999', depth: -5, height: 'invalid' };
  Object.assign(raw.furniture[0], { x: 999, z: -999, width: -5, depth: Infinity, height: 900, color: 'url(javascript:bad)', name: '  ' });
  Object.assign(raw.npcs[0], { behavior: 'fly', speed: -5, color: '<script>', name: '  Người mới  ' });
  raw.settings = { time: 999, grid: false, shadows: false };
  const normalized = normalizeProject(raw, CATALOG);
  assert.deepEqual(normalized.house, { width: 24, depth: 6, height: 2.8 });
  const item = normalized.furniture[0];
  assert.equal(item.x, 12);
  assert.equal(item.z, -3);
  assert.equal(item.width, 0.1);
  assert.equal(item.depth, CATALOG.find(entry => entry.type === item.type).depth);
  assert.equal(item.height, 4);
  assert.match(item.color, /^#[0-9a-f]{6}$/i);
  assert.ok(item.name.length > 0);
  assert.equal(normalized.npcs[0].behavior, 'idle');
  assert.equal(normalized.npcs[0].speed, 0.3);
  assert.equal(normalized.npcs[0].name, 'Người mới');
  assert.equal(normalized.settings.time, 100);
  assert.equal(normalized.settings.grid, false);
  assert.equal(normalized.settings.shadows, false);
  assert.equal(raw.furniture[0].x, 999);
  assert.equal(raw.npcs[0].behavior, 'fly');
});

test('import repairs duplicate identifiers across both furniture and NPCs', () => {
  const raw = defaultProject();
  raw.furniture.forEach(item => { item.id = 'duplicate'; });
  raw.npcs[0].id = 'duplicate';
  const imported = normalizeProject(raw, CATALOG);
  const identifiers = [...imported.furniture, ...imported.npcs].map(item => item.id);
  assert.equal(new Set(identifiers).size, identifiers.length);
});

test('unsupported JSON versions, unknown furniture and oversized scenes fail before use', () => {
  for (const raw of [null, {}, { ...defaultProject(), version: 2 }]) {
    assert.throws(() => normalizeProject(raw, CATALOG));
  }
  const unknown = defaultProject();
  unknown.furniture[0].type = 'unsupported';
  assert.throws(() => normalizeProject(unknown, CATALOG));
  const tooManyItems = defaultProject();
  tooManyItems.furniture = Array.from({ length: 251 }, () => ({ ...tooManyItems.furniture[0] }));
  assert.throws(() => normalizeProject(tooManyItems, CATALOG));
  const tooManyPeople = defaultProject();
  tooManyPeople.npcs = Array.from({ length: 31 }, () => ({ ...tooManyPeople.npcs[0] }));
  assert.throws(() => normalizeProject(tooManyPeople, CATALOG));
});

test('rotating a rectangular object changes its collision footprint with padding in metres', () => {
  const item = { x: 3, z: -2, width: 4, depth: 2, rotation: Math.PI / 2 };
  const result = footprint(item, 0.1);
  close(result.minX, 1.9);
  close(result.maxX, 4.1);
  close(result.minZ, -4.1);
  close(result.maxZ, 0.1);
  const diagonal = footprint({ ...item, rotation: Math.PI / 4 });
  close(diagonal.maxX - diagonal.minX, 3 * Math.SQRT2);
  close(diagonal.maxZ - diagonal.minZ, 3 * Math.SQRT2);
  assert.equal(intersects(box(0, 1, 0, 1), box(1, 2, 0, 1)), false);
  assert.equal(intersects(box(0, 1, 0, 1), box(0.8, 2, 0, 1)), true);
});

test('undo/redo stores independent snapshots and a new edit discards the abandoned future', () => {
  const project = { furniture: [{ x: 0 }] };
  const history = new SnapshotHistory(project);
  project.furniture[0].x = 1;
  history.push(project);
  project.furniture[0].x = 2;
  history.push(project);
  assert.equal(history.undo().furniture[0].x, 1);
  assert.equal(history.redo().furniture[0].x, 2);
  const recovered = history.undo();
  recovered.furniture[0].x = 99;
  assert.equal(history.undo().furniture[0].x, 0);
  assert.equal(history.redo().furniture[0].x, 1);
  history.push({ furniture: [{ x: 3 }] });
  assert.equal(history.canRedo, false);
  assert.equal(history.undo().furniture[0].x, 1);
});

test('history respects its memory limit and ignores unchanged saves', () => {
  const history = new SnapshotHistory({ value: 0 }, 3);
  history.push({ value: 0 });
  assert.equal(history.canUndo, false);
  for (let value = 1; value <= 5; value++) history.push({ value });
  assert.equal(history.entries.length, 3);
  assert.deepEqual(history.undo(), { value: 4 });
  assert.deepEqual(history.undo(), { value: 3 });
  assert.equal(history.undo(), null);
});

test('NPC radius clears a one metre door, blocks walls and stays within house bounds', () => {
  assert.equal(isPositionWalkable(0, 0, wallWithDoor, 0.24, bounds), true);
  assert.equal(isPositionWalkable(0, 0.4, wallWithDoor, 0.24, bounds), false);
  assert.equal(isPositionWalkable(0, 2, wallWithDoor, 0.24, bounds), false);
  assert.equal(isPositionWalkable(3.9, 0, [], 0.24, bounds), false);
  assert.equal(isPositionWalkable(NaN, 0, [], 0.24, bounds), false);
});

test('pathfinder enters a different room through the doorway without cutting wall corners', () => {
  const start = { x: -2, z: 2 };
  const goal = { x: 2, z: 2 };
  const path = findPath(start, goal, wallWithDoor, bounds);
  assert.ok(path.length > 1, 'A wall requires a route through the door');
  assert.deepEqual(path.at(-1), goal);
  assert.ok(path.some(point => Math.abs(point.z) < 0.5), 'Route passes through the available door');
  assertSafePath(start, path, wallWithDoor, bounds);
});

test('pathfinder returns no route through a sealed wall or a passage narrower than an NPC', () => {
  const start = { x: -2, z: 0 };
  const goal = { x: 2, z: 0 };
  assert.deepEqual(findPath(start, goal, [box(-0.1, 0.1, -4, 4)], bounds), []);
  const narrowDoor = [box(-0.1, 0.1, -4, -0.15), box(-0.1, 0.1, 0.15, 4)];
  assert.deepEqual(findPath(start, goal, narrowDoor, bounds), []);
});

test('follow behavior reaches a player across a wall using its door at a consistent walking speed', () => {
  const npc = { x: -2, z: 2, rotation: 0, behavior: 'follow', speed: 1.2 };
  const player = { x: 2, z: 2 };
  let moved = false;
  for (let frame = 0; frame < 1000; frame++) {
    const before = { x: npc.x, z: npc.z };
    moved = advanceNPC(npc, 1 / 30, { colliders: wallWithDoor, bounds, player, elapsed: frame / 30 }) || moved;
    assert.ok(Math.hypot(npc.x - before.x, npc.z - before.z) <= 1.2 / 30 + EPSILON);
    assert.ok(isPositionWalkable(npc.x, npc.z, wallWithDoor, 0.24, bounds));
  }
  assert.equal(moved, true);
  assert.ok(npc.x > 0.5);
  assert.ok(Math.hypot(npc.x - player.x, npc.z - player.z) <= 0.96);
});

test('idle NPC stays still and an NPC embedded by a layout change is recovered onto free floor', () => {
  const idle = { x: -2, z: -2, rotation: 0, behavior: 'idle', speed: 1.2 };
  assert.equal(advanceNPC(idle, 1 / 30, { colliders: wallWithDoor, bounds }), false);
  assert.equal(idle.x, -2);
  assert.equal(idle.z, -2);
  const embedded = { x: 0, z: -2, rotation: 0, behavior: 'idle', speed: 1.2 };
  advanceNPC(embedded, 1 / 30, { colliders: wallWithDoor, bounds });
  assert.ok(isPositionWalkable(embedded.x, embedded.z, wallWithDoor, 0.24, bounds));
});

test('sample home has a safe NPC spawn and connected living, kitchen, bedroom and bathroom', () => {
  const project = defaultProject();
  const architecture = buildArchitecture({ ...project.house, cutaway: true });
  const solidFurniture = project.furniture.filter(item => !['rug', 'lamp'].includes(item.type));
  const colliders = [...architecture.colliders, ...solidFurniture.map(item => footprint(item))];
  const start = project.npcs[0];
  assert.ok(isPositionWalkable(start.x, start.z, colliders, 0.24, architecture.bounds), 'Default resident starts on free floor');
  const destinations = [
    { name: 'kitchen', x: -0.4, z: -2.2 },
    { name: 'bedroom', x: 2.8, z: -0.8 },
    { name: 'bathroom', x: 2.8, z: 2 },
  ];
  for (const destination of destinations) {
    assert.ok(isPositionWalkable(destination.x, destination.z, colliders, 0.24, architecture.bounds), `${destination.name} goal is free floor`);
    const path = findPath(start, destination, colliders, architecture.bounds);
    assert.ok(path.length, `Default resident can reach ${destination.name}`);
    close(path.at(-1).x, destination.x);
    close(path.at(-1).z, destination.z);
    assertSafePath(start, path, colliders, architecture.bounds);
  }
});
