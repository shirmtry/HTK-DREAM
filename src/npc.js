import * as THREE from 'three';

const NPC_RADIUS = 0.24;
const CELL = 0.4;
const runtime = new WeakMap();
const gridCache = new WeakMap();
const EMPTY_COLLIDERS = [];

/** A 1.72m adult, with its feet at y=0 and its face toward local +Z. */
export function createNPCVisual(data = {}) {
  const group = new THREE.Group();
  group.name = data.name || 'Cư dân';
  const shirt = new THREE.MeshStandardMaterial({ color: data.color || '#d97651', roughness: 0.94 });
  const skin = new THREE.MeshStandardMaterial({ color: data.skinColor || '#c99574', roughness: 0.9 });
  const trousers = new THREE.MeshStandardMaterial({ color: '#34444a', roughness: 0.95 });
  const hair = new THREE.MeshStandardMaterial({ color: '#302622', roughness: 1 });
  const shoe = new THREE.MeshStandardMaterial({ color: '#e8e4dc', roughness: 0.8 });
  const dark = new THREE.MeshStandardMaterial({ color: '#302d2a', roughness: 0.8 });
  const mesh = (geometry, material, x, y, z, parent = group) => {
    const object = new THREE.Mesh(geometry, material);
    object.position.set(x, y, z);
    object.castShadow = true;
    object.receiveShadow = true;
    parent.add(object);
    return object;
  };
  const body = new THREE.Group();
  group.add(body);
  mesh(new THREE.CapsuleGeometry(0.19, 0.27, 5, 10), shirt, 0, 1.1, 0, body).scale.z = 0.7;
  mesh(new THREE.CylinderGeometry(0.072, 0.08, 0.13, 10), skin, 0, 1.43, 0, body);
  mesh(new THREE.SphereGeometry(0.14, 14, 10), skin, 0, 1.56, 0, body).scale.set(0.94, 1.12, 0.9);
  mesh(new THREE.SphereGeometry(0.147, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52), hair, 0, 1.595, -0.01, body);
  mesh(new THREE.BoxGeometry(0.25, 0.08, 0.07), hair, 0, 1.635, -0.105, body);
  mesh(new THREE.SphereGeometry(0.025, 8, 6), skin, 0, 1.555, 0.129, body).scale.set(0.65, 0.75, 1);
  for (const side of [-1, 1]) {
    mesh(new THREE.SphereGeometry(0.011, 8, 6), dark, side * 0.05, 1.59, 0.115, body);
    mesh(new THREE.SphereGeometry(0.031, 8, 6), skin, side * 0.137, 1.56, -0.005, body).scale.set(0.5, 1, 0.8);
  }
  const arms = [];
  const legs = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.22, 1.285, 0);
    arm.rotation.z = side * 0.08;
    body.add(arm);
    mesh(new THREE.CapsuleGeometry(0.073, 0.17, 4, 8), shirt, 0, -0.09, 0, arm);
    mesh(new THREE.CapsuleGeometry(0.046, 0.2, 4, 8), skin, 0, -0.31, 0, arm);
    mesh(new THREE.SphereGeometry(0.052, 8, 6), skin, 0, -0.465, 0, arm);
    arms.push(arm);
    const leg = new THREE.Group();
    leg.position.set(side * 0.105, 0.84, 0);
    body.add(leg);
    mesh(new THREE.CapsuleGeometry(0.08, 0.55, 4, 8), trousers, 0, -0.365, 0, leg);
    mesh(new THREE.BoxGeometry(0.14, 0.09, 0.24), shoe, 0, -0.79, 0.045, leg);
    legs.push(leg);
  }
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.29, 0.32, 40),
    new THREE.MeshBasicMaterial({ color: data.color || '#d97651', transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.018;
  group.add(ring);
  group.userData.animation = { body, arms, legs, blend: 0, phase: Math.random() * Math.PI * 2 };
  group.userData.npc = true;
  return group;
}

export function updateNPCVisual(group, moving, elapsed = 0) {
  const state = group.userData.animation;
  if (!state) return;
  state.blend += ((moving ? 1 : 0) - state.blend) * 0.16;
  const phase = elapsed * 8.4 + state.phase;
  const swing = Math.sin(phase) * 0.42 * state.blend;
  state.legs[0].rotation.x = swing;
  state.legs[1].rotation.x = -swing;
  state.arms[0].rotation.x = -swing * 0.78;
  state.arms[1].rotation.x = swing * 0.78;
  state.body.position.y = Math.abs(Math.cos(phase)) * 0.019 * state.blend + Math.sin(elapsed * 1.7 + state.phase) * 0.003;
}

/** Circular footprint against rectangular obstacles; all values are in metres. */
export function isPositionWalkable(x, z, colliders = EMPTY_COLLIDERS, radius = NPC_RADIUS, bounds = null) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (bounds && (x < bounds.minX + radius || x > bounds.maxX - radius || z < bounds.minZ + radius || z > bounds.maxZ - radius)) return false;
  for (const box of colliders) {
    const dx = x - Math.max(box.minX, Math.min(x, box.maxX));
    const dz = z - Math.max(box.minZ, Math.min(z, box.maxZ));
    if (dx * dx + dz * dz < radius * radius + 0.000001) return false;
  }
  return true;
}

function segmentClear(a, b, colliders, bounds, radius) {
  if (!isPositionWalkable(a.x, a.z, colliders, radius, bounds) || !isPositionWalkable(b.x, b.z, colliders, radius, bounds)) return false;
  const vx = b.x - a.x;
  const vz = b.z - a.z;
  const lengthSquared = vx * vx + vz * vz;
  for (const box of colliders) {
    if (Math.max(a.x, b.x) < box.minX - radius || Math.min(a.x, b.x) > box.maxX + radius || Math.max(a.z, b.z) < box.minZ - radius || Math.min(a.z, b.z) > box.maxZ + radius) continue;
    // A segment intersecting the rectangle, or approaching any of its corners,
    // intersects the rectangle swept by the NPC's circular footprint.
    let enter = 0;
    let exit = 1;
    let crosses = true;
    for (const [origin, delta, low, high] of [[a.x, vx, box.minX, box.maxX], [a.z, vz, box.minZ, box.maxZ]]) {
      if (Math.abs(delta) < 1e-9) {
        if (origin < low || origin > high) { crosses = false; break; }
      } else {
        const t1 = (low - origin) / delta;
        const t2 = (high - origin) / delta;
        enter = Math.max(enter, Math.min(t1, t2));
        exit = Math.min(exit, Math.max(t1, t2));
        if (enter > exit) { crosses = false; break; }
      }
    }
    if (crosses) return false;
    for (const x of [box.minX, box.maxX]) {
      for (const z of [box.minZ, box.maxZ]) {
        const t = lengthSquared > 0 ? Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / lengthSquared)) : 0;
        if ((a.x + vx * t - x) ** 2 + (a.z + vz * t - z) ** 2 < radius * radius + 0.000001) return false;
      }
    }
  }
  return true;
}

function makeGrid(colliders, bounds, radius, version = 0) {
  const key = [bounds.minX, bounds.maxX, bounds.minZ, bounds.maxZ, radius, version].join(':');
  let cache = gridCache.get(colliders);
  if (cache?.key === key) return cache;
  const minX = bounds.minX + radius + 0.005;
  const minZ = bounds.minZ + radius + 0.005;
  const columns = Math.max(1, Math.floor((bounds.maxX - radius - minX) / CELL) + 1);
  const rows = Math.max(1, Math.floor((bounds.maxZ - radius - minZ) / CELL) + 1);
  const open = new Uint8Array(columns * rows);
  const point = (index) => ({ x: minX + (index % columns) * CELL, z: minZ + Math.floor(index / columns) * CELL });
  for (let index = 0; index < open.length; index++) {
    const p = point(index);
    open[index] = isPositionWalkable(p.x, p.z, colliders, radius, bounds) ? 1 : 0;
  }
  cache = { key, minX, minZ, columns, rows, open, point };
  gridCache.set(colliders, cache);
  return cache;
}

function nearestNode(position, grid, colliders, bounds, radius, requireConnection) {
  let best = -1;
  let bestDistance = Infinity;
  for (let i = 0; i < grid.open.length; i++) {
    if (!grid.open[i]) continue;
    const p = grid.point(i);
    const distance = (position.x - p.x) ** 2 + (position.z - p.z) ** 2;
    if (distance >= bestDistance) continue;
    if (requireConnection && !segmentClear(position, p, colliders, bounds, radius)) continue;
    best = i;
    bestDistance = distance;
  }
  return best;
}

class MinHeap {
  constructor() { this.items = []; }
  push(item) {
    const values = this.items;
    values.push(item);
    let index = values.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (values[parent].score <= item.score) break;
      values[index] = values[parent];
      index = parent;
    }
    values[index] = item;
  }
  pop() {
    const values = this.items;
    const first = values[0];
    const last = values.pop();
    if (values.length) {
      let index = 0;
      while (index * 2 + 1 < values.length) {
        const left = index * 2 + 1;
        const right = left + 1;
        const child = right < values.length && values[right].score < values[left].score ? right : left;
        if (values[child].score >= last.score) break;
        values[index] = values[child];
        index = child;
      }
      values[index] = last;
    }
    return first;
  }
}

/** Returns safe waypoints, excluding start. An unreachable goal returns []. */
export function findPath(start, goal, colliders = EMPTY_COLLIDERS, bounds = null, radius = NPC_RADIUS, version = 0) {
  if (!bounds) {
    bounds = { minX: Math.min(start.x, goal.x) - 8, maxX: Math.max(start.x, goal.x) + 8, minZ: Math.min(start.z, goal.z) - 8, maxZ: Math.max(start.z, goal.z) + 8 };
  }
  if (Math.hypot(start.x - goal.x, start.z - goal.z) < 0.03) return [];
  if (segmentClear(start, goal, colliders, bounds, radius)) return [{ x: goal.x, z: goal.z }];
  const grid = makeGrid(colliders, bounds, radius, version);
  const startIndex = nearestNode(start, grid, colliders, bounds, radius, true);
  const goalSafe = isPositionWalkable(goal.x, goal.z, colliders, radius, bounds);
  const goalIndex = nearestNode(goal, grid, colliders, bounds, radius, goalSafe);
  if (startIndex < 0 || goalIndex < 0) return [];
  const destination = grid.point(goalIndex);
  const previous = new Int32Array(grid.open.length).fill(-1);
  const costs = new Float32Array(grid.open.length).fill(Infinity);
  const closed = new Uint8Array(grid.open.length);
  const frontier = new MinHeap();
  const heuristic = (index) => { const p = grid.point(index); return Math.hypot(p.x - destination.x, p.z - destination.z); };
  costs[startIndex] = 0;
  frontier.push({ index: startIndex, score: heuristic(startIndex) });
  const directions = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  let found = false;
  while (frontier.items.length) {
    const current = frontier.pop().index;
    if (closed[current]) continue;
    if (current === goalIndex) { found = true; break; }
    closed[current] = 1;
    const cx = current % grid.columns;
    const cz = Math.floor(current / grid.columns);
    for (const [dx, dz] of directions) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= grid.columns || nz >= grid.rows) continue;
      const next = nz * grid.columns + nx;
      if (!grid.open[next] || closed[next]) continue;
      const nextCost = costs[current] + Math.hypot(dx, dz) * CELL;
      if (nextCost >= costs[next]) continue;
      if (!segmentClear(grid.point(current), grid.point(next), colliders, bounds, radius)) continue;
      costs[next] = nextCost;
      previous[next] = current;
      frontier.push({ index: next, score: nextCost + heuristic(next) });
    }
  }
  if (!found) return [];
  const raw = [];
  for (let current = goalIndex; current !== -1; current = previous[current]) {
    raw.push(grid.point(current));
    if (current === startIndex) break;
  }
  raw.reverse();
  if (goalSafe) raw.push({ x: goal.x, z: goal.z });
  const smoothed = [];
  let anchor = start;
  let index = 0;
  while (index < raw.length) {
    let farthest = index;
    for (let j = index + 1; j < raw.length; j++) {
      if (segmentClear(anchor, raw[j], colliders, bounds, radius)) farthest = j;
    }
    smoothed.push(raw[farthest]);
    anchor = raw[farthest];
    index = farthest + 1;
  }
  return smoothed;
}

export function advanceNPC(npc, dt, context = {}) {
  dt = Math.min(0.05, Math.max(0, Number(dt) || 0));
  const colliders = context.colliders || EMPTY_COLLIDERS;
  const bounds = context.bounds || { minX: -6, maxX: 6, minZ: -5, maxZ: 5 };
  const version = context.worldVersion || 0;
  let state = runtime.get(npc);
  if (!state) {
    state = { path: [], clock: 0, nextPlan: 0, waitUntil: 0, behavior: npc.behavior, world: null, goal: null };
    runtime.set(npc, state);
  }
  state.clock += dt;
  const now = Number.isFinite(context.elapsed) ? context.elapsed : state.clock;
  const world = makeGrid(colliders, bounds, NPC_RADIUS, version);
  if (state.behavior !== npc.behavior || state.world !== world) {
    state.path = [];
    state.nextPlan = 0;
    state.waitUntil = 0;
    state.behavior = npc.behavior;
    state.world = world;
  }
  if (!isPositionWalkable(npc.x, npc.z, colliders, NPC_RADIUS, bounds)) {
    const nearest = nearestNode(npc, world, colliders, bounds, NPC_RADIUS, false);
    if (nearest < 0) return false;
    const p = world.point(nearest);
    npc.x = p.x;
    npc.z = p.z;
    state.path = [];
    state.nextPlan = 0;
  }
  if (npc.behavior === 'idle' || !['wander', 'follow'].includes(npc.behavior)) return false;
  const configuredSpeed = Number(npc.speed);
  const speed = Math.max(0, Math.min(4, Number.isFinite(configuredSpeed) ? configuredSpeed : 1.2));
  if (speed === 0 || dt === 0) return false;
  if (npc.behavior === 'follow') {
    const player = context.player;
    if (!player || !Number.isFinite(player.x) || !Number.isFinite(player.z)) return false;
    const distance = Math.hypot(player.x - npc.x, player.z - npc.z);
    if (distance <= 0.95) { state.path = []; return false; }
    const movedGoal = !state.goal || Math.hypot(player.x - state.goal.x, player.z - state.goal.z) > 0.55;
    if (now >= state.nextPlan && (movedGoal || !state.path.length || now >= state.nextPlan + 0.6)) {
      const goal = { x: player.x + (npc.x - player.x) / distance * 0.8, z: player.z + (npc.z - player.z) / distance * 0.8 };
      state.path = findPath(npc, goal, colliders, bounds, NPC_RADIUS, version);
      state.goal = { x: player.x, z: player.z };
      state.nextPlan = now + 0.6;
    }
  } else if (!state.path.length && now >= state.waitUntil && now >= state.nextPlan) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const goal = attempt === 0 && npc.target ? npc.target : {
        x: bounds.minX + NPC_RADIUS + Math.random() * (bounds.maxX - bounds.minX - NPC_RADIUS * 2),
        z: bounds.minZ + NPC_RADIUS + Math.random() * (bounds.maxZ - bounds.minZ - NPC_RADIUS * 2),
      };
      if (Math.hypot(goal.x - npc.x, goal.z - npc.z) < 0.8) continue;
      if (!isPositionWalkable(goal.x, goal.z, colliders, NPC_RADIUS, bounds)) continue;
      state.path = findPath(npc, goal, colliders, bounds, NPC_RADIUS, version);
      if (state.path.length) break;
    }
    state.nextPlan = now + 1;
    if (!state.path.length) state.waitUntil = now + 1.5;
  }
  while (state.path.length && Math.hypot(state.path[0].x - npc.x, state.path[0].z - npc.z) < 0.005) state.path.shift();
  if (!state.path.length) return false;
  const target = state.path[0];
  const dx = target.x - npc.x;
  const dz = target.z - npc.z;
  const distance = Math.hypot(dx, dz);
  const step = Math.min(speed * dt, distance);
  const next = { x: npc.x + dx / distance * step, z: npc.z + dz / distance * step };
  if (!segmentClear(npc, next, colliders, bounds, NPC_RADIUS)) {
    state.path = [];
    state.nextPlan = now + 0.25;
    return false;
  }
  npc.x = next.x;
  npc.z = next.z;
  const angle = Math.atan2(dx, dz);
  const current = Number(npc.rotation) || 0;
  const delta = Math.atan2(Math.sin(angle - current), Math.cos(angle - current));
  npc.rotation = current + delta * Math.min(1, dt * 10);
  if (distance <= step + 0.00001) {
    state.path.shift();
    if (!state.path.length && npc.behavior === 'wander') {
      state.waitUntil = now + 1.2 + Math.random() * 2.5;
      npc.target = null;
    }
  }
  return step > 0;
}
