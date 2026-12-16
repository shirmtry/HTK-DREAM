import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildArchitecture } from './architecture.js';
import { CATALOG, createFurniture, defaultFurniture } from './furniture.js';
import { createNPCVisual, updateNPCVisual, advanceNPC, isPositionWalkable } from './npc.js';
import { STORAGE_KEY, LEGACY_STORAGE_KEY, uid, makeDefaultProject, normalizeProject, footprint, intersects, SnapshotHistory } from './project.js';
import './style.css';

const $ = id => document.getElementById(id);
const on = (id, event, fn) => $(id)?.addEventListener(event, fn);
const host = $('scene-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color('#eae8df');
scene.fog = new THREE.Fog('#eae8df', 30, 85);
let renderer;
try { renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); }
catch {
  host.innerHTML = '<div class="webgl-error"><strong>Trình duyệt chưa bật đồ họa 3D.</strong><p>Bật tăng tốc phần cứng trong Chrome hoặc Edge, rồi mở lại trang.</p></div>';
  throw new Error('WebGL unavailable');
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.16;
renderer.domElement.setAttribute('aria-label', 'Không gian thiết kế nhà 3D. Chọn đồ vật để di chuyển hoặc chỉnh kích thước.');
renderer.domElement.tabIndex = 0;
host.prepend(renderer.domElement);
const camera = new THREE.PerspectiveCamera(43, 1, 0.05, 180);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.085;
controls.minDistance = 3;
controls.maxDistance = 48;
controls.maxPolarAngle = Math.PI / 2 - 0.035;
controls.target.set(0, 0.3, 0);
camera.position.set(15, 17, 20);
controls.update();
const hemi = new THREE.HemisphereLight('#fff5df', '#8c9687', 2.8);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#ffe6c9', 4.2);
sun.position.set(-8, 16, 8); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -20; sun.shadow.camera.right = 20;
sun.shadow.camera.top = 20; sun.shadow.camera.bottom = -20;
sun.shadow.camera.far = 55; sun.shadow.normalBias = 0.035; sun.shadow.bias = -0.00015;
sun.shadow.radius = 3; scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(180, 180), new THREE.MeshStandardMaterial({ color: '#e7e5dc', roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.24; ground.receiveShadow = true; scene.add(ground);
const grid = new THREE.GridHelper(50, 50, '#b7b8aa', '#cdcec1');
grid.position.y = 0.012; grid.material.transparent = true; grid.material.opacity = 0.30; grid.material.depthWrite = false; scene.add(grid);
const furnitureRoot = new THREE.Group(), npcRoot = new THREE.Group(), selectionRoot = new THREE.Group();
scene.add(furnitureRoot, npcRoot, selectionRoot);
const furnitureViews = new Map(), npcViews = new Map();
let project, history, architecture, colliders = [], worldVersion = 0;
let mode = 'design', selected = null, activePlacement = null, ghost = null, ghostValid = false;
let category = 'all', view = 'perspective', saveTimer, toastTimer, drag = null;
let cursorWorld = null, pointerDown = null, elapsed = 0, autoSaveFailed = false;
const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.035);
const player = { x: 0, z: 6.8, yaw: 0, pitch: -0.08 };
const keys = new Set();
const clock = new THREE.Clock();

try {
  const saved = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
  project = saved ? normalizeProject(JSON.parse(saved), CATALOG) : makeDefaultProject(defaultFurniture);
} catch { project = makeDefaultProject(defaultFurniture); }
history = new SnapshotHistory(project);

function toast(message, error = false) {
  const el = $('toast'); if (!el) return;
  el.textContent = message; el.classList.add('visible'); el.classList.toggle('error', error);
  el.setAttribute('role', error ? 'alert' : 'status');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('visible'), 3400);
}
function dispose(root) {
  root.traverse(obj => {
    obj.geometry?.dispose();
    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    materials.forEach(material => { if (!material) return; for (const value of Object.values(material)) if (value?.isTexture) value.dispose(); material.dispose(); });
  });
  root.removeFromParent();
}
function tag(root, id, kind) { root.traverse(obj => { obj.userData.entityID = id; obj.userData.entityKind = kind; }); }
function itemView(item) {
  const group = createFurniture(item);
  group.position.set(item.x, 0.04, item.z); group.rotation.y = item.rotation || 0;
  tag(group, item.id, 'furniture'); furnitureRoot.add(group); furnitureViews.set(item.id, group);
  return group;
}
function npcView(npc) {
  const group = createNPCVisual(npc); group.position.set(npc.x, 0.04, npc.z); group.rotation.y = npc.rotation || 0;
  tag(group, npc.id, 'npc'); npcRoot.add(group); npcViews.set(npc.id, group); return group;
}
function rebuildColliders() {
  colliders = [...architecture.colliders, ...project.furniture.filter(item => item.height > 0.12 && item.type !== 'rug').map(item => ({ ...footprint(item), id: item.id }))];
  worldVersion++;
}
function walkingBounds() {
  const { width, depth } = project.house;
  return { minX: -width / 2 + 0.18, maxX: width / 2 - 0.18, minZ: -depth / 2 + 0.18, maxZ: depth / 2 + 2.7 };
}
function refreshWorld() {
  if (architecture) dispose(architecture.group);
  architecture = buildArchitecture({ ...project.house, cutaway: mode === 'walk' ? false : project.settings.cutaway });
  scene.add(architecture.group);
  furnitureViews.forEach(dispose); furnitureViews.clear();
  npcViews.forEach(dispose); npcViews.clear();
  project.furniture.forEach(itemView); project.npcs.forEach(npcView);
  rebuildColliders();
  grid.visible = project.settings.grid && mode !== 'walk';
  renderer.shadowMap.enabled = project.settings.shadows;
  applyTime(); syncUI(); updateSelection();
}
function persist(showToast = false) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
    autoSaveFailed = false;
    if ($('status-label')) $('status-label').textContent = 'Đã lưu trên máy';
    if (showToast) toast('Đã lưu thiết kế trên trình duyệt này.');
  } catch {
    if ($('status-label')) $('status-label').textContent = 'Chưa lưu được';
    if (showToast || !autoSaveFailed) toast('Bộ nhớ trình duyệt đầy. Hãy xuất tệp JSON để giữ thiết kế.', true);
    autoSaveFailed = true;
  }
}
function commit(message) {
  history.push(project); syncUI(); updateSelection();
  if ($('status-label')) $('status-label').textContent = 'Đang lưu…';
  clearTimeout(saveTimer); saveTimer = setTimeout(() => persist(), 400);
  if (message) toast(message);
}
function applyHistory(next) {
  if (!next) return;
  project = next; selected = null; cancelPlacement(); refreshWorld(); persist();
}
function getSelected() {
  if (!selected) return null;
  return (selected.kind === 'npc' ? project.npcs : project.furniture).find(item => item.id === selected.id) || null;
}
function selectEntity(id, kind, show = true) {
  selected = id ? { id, kind } : null; updateSelection(); refreshInspector();
  if (id && show) showInspectorTab('properties');
}
function updateSelection() {
  [...selectionRoot.children].forEach(dispose);
  const item = getSelected(); if (!item) return;
  const width = selected.kind === 'npc' ? 0.72 : item.width + 0.12;
  const depth = selected.kind === 'npc' ? 0.72 : item.depth + 0.12;
  const points = [new THREE.Vector3(-width/2, 0, -depth/2), new THREE.Vector3(width/2, 0, -depth/2), new THREE.Vector3(width/2, 0, depth/2), new THREE.Vector3(-width/2, 0, depth/2)];
  const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: '#dc693f', depthTest: false }));
  line.position.set(item.x, 0.075, item.z); line.rotation.y = item.rotation || 0; line.renderOrder = 10; selectionRoot.add(line);
  for (const p of points) {
    const dot = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.035, 0.095), new THREE.MeshBasicMaterial({ color: '#fff9ed', depthTest: false }));
    dot.position.copy(p); line.add(dot);
  }
}
function refreshInspector() {
  const item = getSelected();
  const title = item ? item.name || CATALOG.find(c => c.type === item.type)?.name || 'NPC' : 'Chưa chọn đối tượng';
  if ($('selected-name')) $('selected-name').textContent = title;
  if ($('inspector-fields')) $('inspector-fields').hidden = !item;
  $('inspector')?.classList.toggle('has-selection', !!item);
  if (!item) return;
  const values = { 'object-name': title, 'object-x': item.x.toFixed(2), 'object-z': item.z.toFixed(2), 'object-rotation': Math.round((item.rotation || 0) * 180 / Math.PI), 'object-width': item.width || 0.55, 'object-depth': item.depth || 0.45, 'object-height': item.height || 1.75, 'object-color': item.color || '#d07854' };
  Object.entries(values).forEach(([id, value]) => { if ($(id)) $(id).value = value; });
  ['object-width', 'object-depth', 'object-height'].forEach(id => { if ($(id)) $(id).disabled = selected.kind === 'npc'; });
  if (selected.kind === 'npc') {
    if ($('npc-behavior')) $('npc-behavior').value = item.behavior;
    if ($('npc-speed')) $('npc-speed').value = item.speed;
    if ($('npc-name')) $('npc-name').value = item.name;
    if ($('npc-color')) $('npc-color').value = item.color;
  }
}
function syncUI() {
  if ($('object-count')) $('object-count').textContent = project.furniture.length;
  if ($('npc-count')) $('npc-count').textContent = project.npcs.length;
  if ($('undo-button')) $('undo-button').disabled = !history.canUndo;
  if ($('redo-button')) $('redo-button').disabled = !history.canRedo;
  for (const key of ['width', 'depth', 'height']) if ($('house-' + key)) $('house-' + key).value = project.house[key];
  const checkboxes = { 'toggle-grid': 'grid', 'toggle-cutaway': 'cutaway', 'toggle-shadows': 'shadows', 'toggle-npc': 'animateNPCs', 'snap-toggle': 'snap' };
  Object.entries(checkboxes).forEach(([id, key]) => { if ($(id)) $(id).checked = project.settings[key]; });
  if ($('time-slider')) $('time-slider').value = project.settings.time;
  const area = document.querySelector('[data-house-area]'); if (area) area.textContent = (project.house.width * project.house.depth).toFixed(0) + ' m²';
  document.querySelectorAll('[data-mode]').forEach(button => { const active = button.dataset.mode === mode; button.classList.toggle('active', active); button.setAttribute('aria-pressed', active); });
  document.querySelectorAll('[data-view]').forEach(button => { const active = button.dataset.view === view; button.classList.toggle('active', active); button.setAttribute('aria-pressed', active); });
  if ($('walk-help')) $('walk-help').hidden = mode !== 'walk';
  refreshInspector();
}
function showPanel(panel) {
  document.querySelectorAll('[data-panel]').forEach(el => el.classList.toggle('active', el.dataset.panel === panel));
  for (const name of ['furniture', 'npc', 'house']) { const el = $('panel-' + name); if (el) el.hidden = name !== panel; }
  showInspectorTab('library');
}
function showInspectorTab(tab) {
  document.querySelectorAll('[data-inspector-tab]').forEach(button => button.classList.toggle('active', button.dataset.inspectorTab === tab));
  if ($('library-content')) $('library-content').hidden = tab !== 'library';
  if ($('properties-content')) $('properties-content').hidden = tab !== 'properties';
}
function applyTime() {
  const t = project.settings.time / 100, daylight = Math.sin(t * Math.PI);
  hemi.intensity = 0.7 + daylight * 2.2; sun.intensity = 0.65 + daylight * 3.3;
  sun.position.set(-12 + t * 25, 4 + daylight * 17, 9);
  sun.color.set(t < 0.24 || t > 0.78 ? '#ffbd80' : '#ffe9d0');
  const sky = new THREE.Color('#b5b6ba').lerp(new THREE.Color('#eae8df'), daylight);
  scene.background.copy(sky); scene.fog.color.copy(sky);
  const label = $('time-label'); if (label) label.textContent = String(Math.round(6 + t * 12)).padStart(2, '0') + ':00';
}
function canPlace(item, ignoredID = null, kind = 'furniture') {
  if (kind === 'npc') return isPositionWalkable(item.x, item.z, colliders, 0.25, walkingBounds());
  const box = footprint(item, 0.015), { width, depth } = project.house;
  if (box.minX < -width / 2 + 0.18 || box.maxX > width / 2 - 0.18 || box.minZ < -depth / 2 + 0.18 || box.maxZ > depth / 2 - 0.18) return false;
  if (architecture.colliders.some(wall => intersects(box, wall))) return false;
  if (item.type === 'rug') return true;
  return !project.furniture.some(other => other.id !== ignoredID && other.type !== 'rug' && intersects(box, footprint(other)));
}
function snap(value) { return project.settings.snap ? Math.round(value * 4) / 4 : Math.round(value * 100) / 100; }
function eventPoint(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  return raycaster.ray.intersectPlane(floorPlane, new THREE.Vector3());
}
function pickEntity(event) {
  eventPoint(event);
  const hit = raycaster.intersectObjects([...furnitureRoot.children, ...npcRoot.children], true).find(h => h.object.userData.entityID);
  return hit ? { id: hit.object.userData.entityID, kind: hit.object.userData.entityKind } : null;
}

function cancelPlacement() {
  if (ghost) dispose(ghost); ghost = null; activePlacement = null; cursorWorld = null;
  host.classList.remove('placing');
  document.querySelectorAll('.library-card').forEach(card => card.classList.remove('selected'));
  if ($('placement-hint')) $('placement-hint').hidden = true;
}
function activatePlacement(type) {
  if (mode === 'walk') setMode('design');
  cancelPlacement(); selectEntity(null);
  const isNPC = type === 'npc';
  if ((isNPC ? project.npcs.length >= 30 : project.furniture.length >= 250)) { toast('Đã đạt giới hạn đối tượng của bản thiết kế.', true); return; }
  const entry = isNPC ? { type: 'npc', color: $('npc-color')?.value || '#d07854', name: $('npc-name')?.value || 'NPC' } : CATALOG.find(c => c.type === type);
  if (!entry) return;
  activePlacement = { ...entry, kind: isNPC ? 'npc' : 'furniture', rotation: 0, x: 0, z: 0 };
  ghost = isNPC ? createNPCVisual(activePlacement) : createFurniture(activePlacement);
  ghost.traverse(obj => {
    if (!obj.isMesh) return;
    obj.material = obj.material.clone(); obj.material.transparent = true; obj.material.opacity = 0.55; obj.material.depthWrite = false; obj.castShadow = false;
  });
  ghost.visible = false; scene.add(ghost); host.classList.add('placing');
  const hint = $('placement-hint'); if (hint) { hint.hidden = false; hint.textContent = 'Đang đặt ' + (entry.name || 'NPC') + ' · Nhấp để đặt · R xoay · Esc hủy'; }
  document.querySelectorAll('[data-furniture-type]').forEach(button => button.classList.toggle('selected', button.dataset.furnitureType === type));
  toast('Chọn một vị trí để đặt ' + (entry.name || 'NPC') + '.');
}
function updateGhost(point) {
  if (!activePlacement || !ghost || !point) return;
  activePlacement.x = snap(point.x); activePlacement.z = snap(point.z);
  ghostValid = canPlace(activePlacement, null, activePlacement.kind);
  ghost.position.set(activePlacement.x, 0.055, activePlacement.z); ghost.rotation.y = activePlacement.rotation; ghost.visible = true;
  ghost.traverse(obj => { if (obj.isMesh && obj.material.color) obj.material.color.set(ghostValid ? activePlacement.color : '#e56353'); });
}
function placeActive() {
  if (!activePlacement || !ghost?.visible) return;
  if (!ghostValid) { toast('Vị trí này vướng tường hoặc đồ vật. Chọn khoảng trống khác.', true); return; }
  const isNPC = activePlacement.kind === 'npc';
  if ((isNPC ? project.npcs.length >= 30 : project.furniture.length >= 250)) { cancelPlacement(); toast('Đã đạt giới hạn đối tượng.', true); return; }
  let item;
  if (isNPC) {
    item = { id: uid('npc'), name: ($('npc-name')?.value || 'NPC').slice(0, 64), color: $('npc-color')?.value || '#d07854', x: activePlacement.x, z: activePlacement.z, rotation: activePlacement.rotation, behavior: $('npc-behavior')?.value || 'wander', speed: THREE.MathUtils.clamp(Number($('npc-speed')?.value) || 1.2, 0.3, 3) };
    project.npcs.push(item); npcView(item);
  } else {
    const { type, name, width, depth, height, color, x, z, rotation } = activePlacement;
    item = { id: uid(), type, name, width, depth, height, color, x, z, rotation }; project.furniture.push(item); itemView(item); rebuildColliders();
  }
  cancelPlacement(); selectEntity(item.id, isNPC ? 'npc' : 'furniture'); commit('Đã thêm ' + item.name + '.');
}
function redrawEntity(item, kind) {
  const map = kind === 'npc' ? npcViews : furnitureViews;
  if (map.has(item.id)) dispose(map.get(item.id)); map.delete(item.id);
  kind === 'npc' ? npcView(item) : itemView(item);
  if (kind === 'furniture') rebuildColliders();
}
function editInspector() {
  const item = getSelected(); if (!item) return;
  const next = { ...item };
  next.name = ($('object-name')?.value || item.name || 'Đối tượng').trim().slice(0, 64);
  const values = ['object-x', 'object-z', 'object-rotation', 'object-width', 'object-depth', 'object-height'].map(id => Number($(id)?.value));
  if (values.some(v => !Number.isFinite(v))) { toast('Vui lòng nhập số hợp lệ.', true); refreshInspector(); return; }
  next.x = values[0]; next.z = values[1]; next.rotation = values[2] / 180 * Math.PI;
  if (selected.kind === 'furniture') {
    [next.width, next.depth, next.height] = values.slice(3);
    if (next.width < 0.1 || next.depth < 0.1 || next.height < 0.01 || next.width > 8 || next.depth > 8 || next.height > 4) { toast('Kích thước hợp lệ: ngang/sâu 0,1–8 m; cao 0,01–4 m.', true); refreshInspector(); return; }
  }
  next.color = $('object-color')?.value || item.color;
  const changedTransform = ['x', 'z', 'width', 'depth', 'rotation'].some(key => Math.abs((next[key] || 0) - (item[key] || 0)) > 0.001);
  if (changedTransform && !canPlace(next, item.id, selected.kind)) { toast('Đối tượng vướng tường, đồ vật hoặc vượt ra ngoài nhà.', true); refreshInspector(); return; }
  Object.assign(item, next); redrawEntity(item, selected.kind); commit();
}
function removeSelected() {
  if (!selected) return;
  const { id, kind } = selected; const item = getSelected();
  if (kind === 'npc') { project.npcs = project.npcs.filter(n => n.id !== id); if (npcViews.has(id)) dispose(npcViews.get(id)); npcViews.delete(id); }
  else { project.furniture = project.furniture.filter(n => n.id !== id); if (furnitureViews.has(id)) dispose(furnitureViews.get(id)); furnitureViews.delete(id); rebuildColliders(); }
  selectEntity(null); commit('Đã xóa ' + (item?.name || 'đối tượng') + '.');
}
function duplicateSelected() {
  const item = getSelected(); if (!item) return;
  const kind = selected.kind;
  if ((kind === 'npc' ? project.npcs.length >= 30 : project.furniture.length >= 250)) { toast('Đã đạt giới hạn đối tượng.', true); return; }
  const next = { ...item, id: uid(kind), name: (item.name || 'Đối tượng') + ' (bản sao)' };
  let found = false;
  for (let radius = 0.5; radius <= 6 && !found; radius += 0.5) for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 8) {
    next.x = snap(item.x + Math.cos(angle) * radius); next.z = snap(item.z + Math.sin(angle) * radius);
    if (canPlace(next, null, kind) && (kind !== 'npc' || Math.hypot(next.x - item.x, next.z - item.z) > 0.6)) { found = true; break; }
  }
  if (!found) { toast('Không còn khoảng trống đủ rộng để nhân bản.', true); return; }
  if (kind === 'npc') { project.npcs.push(next); npcView(next); }
  else { project.furniture.push(next); itemView(next); rebuildColliders(); }
  selectEntity(next.id, kind); commit('Đã tạo bản sao ở vị trí trống gần nhất.');
}
function fitView(next = 'perspective') {
  if (mode === 'walk') setMode('design');
  view = next; controls.enabled = true;
  const size = Math.max(project.house.width, project.house.depth);
  controls.target.set(0, 0.3, 0);
  if (next === 'top') { camera.position.set(0, size * 1.9, 0.01); controls.enableRotate = false; }
  else { camera.position.set(size * 1.05, size * 1.2, size * 1.35); controls.enableRotate = true; }
  camera.up.set(0, 1, 0); camera.lookAt(controls.target); controls.update(); syncUI();
}
function findSpawn() {
  const bounds = walkingBounds();
  if (isPositionWalkable(player.x, player.z, colliders, 0.24, bounds)) return;
  player.x = 0; player.z = project.house.depth / 2 + 1.65;
  player.yaw = 0; player.pitch = -0.06;
}
function setMode(next) {
  const previous = mode; mode = next; cancelPlacement(); keys.clear();
  if (document.pointerLockElement && next !== 'walk') document.exitPointerLock();
  if (next === 'walk') {
    selected = null; updateSelection(); view = 'inside'; controls.enabled = false;
    if (previous !== 'walk') {
      if (architecture) dispose(architecture.group); architecture = buildArchitecture({ ...project.house, cutaway: false }); scene.add(architecture.group); rebuildColliders();
    }
    findSpawn(); grid.visible = false;
    camera.position.set(player.x, 1.68, player.z); camera.rotation.order = 'YXZ'; camera.rotation.set(player.pitch, player.yaw, 0);
    toast('Nhấp vào khung 3D để nhìn quanh. W A S D di chuyển, Shift đi nhanh, Esc thả chuột.');
  } else {
    controls.enabled = true;
    if (previous === 'walk') {
      if (architecture) dispose(architecture.group); architecture = buildArchitecture({ ...project.house, cutaway: project.settings.cutaway }); scene.add(architecture.group); rebuildColliders();
      fitView('perspective');
    }
    grid.visible = project.settings.grid;
    if (next === 'npc') { showPanel('npc'); activatePlacement('npc'); }
  }
  host.classList.toggle('walking', next === 'walk'); syncUI();
}
function updatePlayer(dt) {
  if (mode !== 'walk') return;
  const forward = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'));
  const strafe = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'));
  const length = Math.hypot(forward, strafe) || 1;
  const speed = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3.8 : 2.0) * dt;
  const dx = (-Math.sin(player.yaw) * forward + Math.cos(player.yaw) * strafe) / length * speed;
  const dz = (-Math.cos(player.yaw) * forward - Math.sin(player.yaw) * strafe) / length * speed;
  const bounds = walkingBounds();
  if (isPositionWalkable(player.x + dx, player.z, colliders, 0.23, bounds)) player.x += dx;
  if (isPositionWalkable(player.x, player.z + dz, colliders, 0.23, bounds)) player.z += dz;
  camera.position.set(player.x, 1.68, player.z); camera.rotation.order = 'YXZ'; camera.rotation.set(player.pitch, player.yaw, 0);
}

renderer.domElement.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  if (mode === 'walk') {
    renderer.domElement.requestPointerLock?.()?.catch?.(() => toast('Chưa khóa được chuột. Nhấp lại vào không gian 3D.')); return;
  }
  pointerDown = { x: event.clientX, y: event.clientY };
  if (activePlacement) { eventPoint(event); return; }
  const hit = pickEntity(event);
  if (hit) {
    selectEntity(hit.id, hit.kind);
    const item = getSelected(), point = eventPoint(event);
    drag = { id: item.id, kind: hit.kind, offsetX: item.x - (point?.x || 0), offsetZ: item.z - (point?.z || 0), moved: false };
    controls.enabled = false; renderer.domElement.setPointerCapture(event.pointerId);
  }
});
renderer.domElement.addEventListener('pointermove', event => {
  if (mode === 'walk') return;
  const point = eventPoint(event); cursorWorld = point;
  if (activePlacement) { updateGhost(point); return; }
  if (!drag || !point) return;
  if (pointerDown && Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) < 4) return;
  const item = getSelected(); if (!item) return;
  const next = { ...item, x: snap(point.x + drag.offsetX), z: snap(point.z + drag.offsetZ) };
  if (canPlace(next, item.id, drag.kind)) {
    item.x = next.x; item.z = next.z; drag.moved = true;
    const group = (drag.kind === 'npc' ? npcViews : furnitureViews).get(item.id);
    group?.position.set(item.x, 0.04, item.z); updateSelection(); refreshInspector();
  }
});
renderer.domElement.addEventListener('pointerup', event => {
  if (mode === 'walk' || event.button !== 0) return;
  const distance = pointerDown ? Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) : 100;
  if (drag) {
    if (drag.moved) { rebuildColliders(); commit('Đã di chuyển đối tượng.'); }
    drag = null; controls.enabled = true;
    if (renderer.domElement.hasPointerCapture(event.pointerId)) renderer.domElement.releasePointerCapture(event.pointerId);
  } else if (distance < 5) {
    if (activePlacement) { updateGhost(eventPoint(event)); placeActive(); }
    else if (!pickEntity(event)) selectEntity(null);
  }
  pointerDown = null;
});
renderer.domElement.addEventListener('pointercancel', () => { if (drag) { rebuildColliders(); commit(); } drag = null; pointerDown = null; controls.enabled = mode !== 'walk'; });
renderer.domElement.addEventListener('pointerleave', () => { if (ghost) ghost.visible = false; });
document.addEventListener('mousemove', event => {
  if (mode !== 'walk' || document.pointerLockElement !== renderer.domElement) return;
  player.yaw -= event.movementX * 0.0023; player.pitch = THREE.MathUtils.clamp(player.pitch - event.movementY * 0.0023, -1.35, 1.35);
});
document.addEventListener('keydown', event => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
  if (typing) return;
  if (event.code === 'Escape') { cancelPlacement(); selectEntity(null); if (mode === 'npc') setMode('design'); }
  if ((event.ctrlKey || event.metaKey) && event.code === 'KeyS') { event.preventDefault(); persist(true); return; }
  if ((event.ctrlKey || event.metaKey) && event.code === 'KeyZ') { event.preventDefault(); applyHistory(event.shiftKey ? history.redo() : history.undo()); return; }
  if ((event.ctrlKey || event.metaKey) && event.code === 'KeyY') { event.preventDefault(); applyHistory(history.redo()); return; }
  if ((event.ctrlKey || event.metaKey) && event.code === 'KeyD') { event.preventDefault(); duplicateSelected(); return; }
  if (event.code === 'Delete' || event.code === 'Backspace') { event.preventDefault(); removeSelected(); return; }
  if (event.code === 'KeyR' && mode !== 'walk') {
    if (activePlacement) { activePlacement.rotation += Math.PI / 4; if (cursorWorld) updateGhost(cursorWorld); }
    else { const item = getSelected(); if (item) { const next = { ...item, rotation: (item.rotation || 0) + Math.PI / 4 }; if (canPlace(next, item.id, selected.kind)) { item.rotation = next.rotation; redrawEntity(item, selected.kind); commit(); } else toast('Không đủ khoảng trống để xoay.', true); } }
  }
  if (mode === 'walk' && ['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight'].includes(event.code)) { event.preventDefault(); keys.add(event.code); }
});
document.addEventListener('keyup', event => keys.delete(event.code));
window.addEventListener('blur', () => { keys.clear(); if (drag) { rebuildColliders(); commit(); } drag = null; controls.enabled = mode !== 'walk'; });
document.addEventListener('visibilitychange', () => { if (document.hidden) { keys.clear(); persist(); } });
window.addEventListener('pagehide', () => persist());

function thumbnail(type, color) {
  const base = '<path d="M8 61 61 35 111 61 59 88Z" fill="#e7e2d6"/>';
  const shapes = {
    sofa: '<path d="M21 40 63 21 99 40 57 60Z" fill="' + color + '"/><path d="M21 40v22l36 20V60Z" fill="' + color + '"/><path d="m57 60 42-20v22L57 82Z" fill="#b9b19e"/><path d="M22 38v19l9 5V42l34-16-2-7ZM89 39 56 54v17l10-5V53l33-16v-9Z" fill="#ddd7c8"/><path d="m35 46 15-7 14 7-15 7Zm23-11 14-7 14 7-14 7Z" fill="#ece8dd"/>',
    bed: '<path d="m22 42 41-22 39 21-41 24Z" fill="#e8e1d3"/><path d="M22 42v17l39 23V65Zm39 23 41-24v17L61 82Z" fill="' + color + '"/><path d="m28 39 15-8 14 7-15 9Zm18-10 15-8 14 7-15 9Z" fill="#fffaf0"/><path d="m44 54 40-23 17 10-40 24Z" fill="#acb49a"/><path d="M22 44V25l10-6 2 20Z" fill="#a27a57"/>',
    plant: '<path d="M45 56h32l-5 24H50Z" fill="' + color + '"/><path d="M61 62V26" stroke="#5c7653" stroke-width="3"/><ellipse cx="50" cy="35" rx="9" ry="18" transform="rotate(-38 50 35)" fill="#819267"/><ellipse cx="72" cy="39" rx="9" ry="17" transform="rotate(35 72 39)" fill="#637d59"/><ellipse cx="61" cy="24" rx="7" ry="16" fill="#9ba77a"/>',
    lamp: '<path d="M60 38v40m-13 0h27" stroke="#615d50" stroke-width="3"/><path d="m45 24-9 25h49l-9-25Z" fill="' + color + '"/><ellipse cx="60" cy="24" rx="15" ry="5" fill="#f9edcc"/>',
    wardrobe: '<path d="m33 23 35-13 24 15-35 16Z" fill="#c7aa86"/><path d="M33 23v47l24 16V41Z" fill="' + color + '"/><path d="m57 41 35-16v46L57 86Z" fill="#a58b6d"/><path d="m75 33 0 45" stroke="#79664f"/><path d="M72 51v8m7-10v8" stroke="#ded6b7" stroke-width="2"/>',
    chair: '<path d="m42 47 22-12 20 11-22 13Z" fill="' + color + '"/><path d="M42 47V24l21-12 4 23M44 49v25m36-27v25M62 58v22" stroke="#9d805d" stroke-width="4" fill="none"/>',
    rug: '<path d="m19 52 51-27 33 24-51 29Z" fill="' + color + '"/><path d="m30 53 40-20 22 16-39 21Z" fill="none" stroke="#f0eadd" stroke-width="2"/>',
    kitchen: '<path d="m20 40 52-26 30 17-51 28Z" fill="#eee9df"/><path d="M20 40v25l31 18V59Z" fill="' + color + '"/><path d="m51 59 51-28v25L51 83Z" fill="#a3a990"/><path d="m49 37 14-7 13 7-15 7Z" fill="#c3c8c2"/><path d="m78 28 10-5 8 5-9 6Z" fill="#4d514b"/>',
  };
  const shape = shapes[type] || '<path d="m22 41 47-22 34 19-47 25Z" fill="' + color + '"/><path d="M27 45v26m70-29v25M56 62v20" stroke="#9b7c56" stroke-width="5"/><path d="m22 41 34 22v6L22 48Zm34 22 47-25v7L56 69Z" fill="#b69b78"/>';
  return '<svg viewBox="0 0 120 96" aria-hidden="true">' + base + shape + '</svg>';
}
function renderLibrary() {
  const list = $('library-list'); if (!list) return; list.replaceChildren();
  CATALOG.filter(item => category === 'all' || item.category === category).forEach(item => {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'library-card'; button.dataset.furnitureType = item.type;
    button.innerHTML = thumbnail(item.type, item.color) + '<span class="card-name"></span><span class="card-size"></span><span class="card-add" aria-hidden="true">+</span>';
    button.querySelector('.card-name').textContent = item.name;
    button.querySelector('.card-size').textContent = item.width.toFixed(1) + ' × ' + item.depth.toFixed(1) + ' m';
    button.title = 'Đặt ' + item.name; button.addEventListener('click', () => activatePlacement(item.type)); list.append(button);
  });
}

document.querySelectorAll('[data-panel]').forEach(button => button.addEventListener('click', () => showPanel(button.dataset.panel)));
document.querySelectorAll('[data-inspector-tab]').forEach(button => button.addEventListener('click', () => showInspectorTab(button.dataset.inspectorTab)));
document.querySelectorAll('[data-category]').forEach(button => button.addEventListener('click', () => { category = button.dataset.category; document.querySelectorAll('[data-category]').forEach(b => b.classList.toggle('active', b === button)); renderLibrary(); }));
document.querySelectorAll('[data-mode]').forEach(button => button.addEventListener('click', () => setMode(button.dataset.mode)));
document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => button.dataset.view === 'inside' ? setMode('walk') : fitView(button.dataset.view)));
on('fit-view', 'click', () => fitView(view === 'top' ? 'top' : 'perspective'));
on('undo-button', 'click', () => applyHistory(history.undo()));
on('redo-button', 'click', () => applyHistory(history.redo()));
on('save-project', 'click', () => persist(true));
on('duplicate-object', 'click', duplicateSelected); on('delete-object', 'click', removeSelected);
['object-name','object-x','object-z','object-rotation','object-width','object-depth','object-height','object-color'].forEach(id => on(id, 'change', editInspector));
on('npc-add', 'click', () => { if (mode !== 'npc') setMode('npc'); else activatePlacement('npc'); });
for (const [id, key] of Object.entries({ 'npc-name': 'name', 'npc-behavior': 'behavior', 'npc-color': 'color', 'npc-speed': 'speed' })) on(id, 'change', () => {
  const npc = selected?.kind === 'npc' ? getSelected() : null;
  if (npc) { npc[key] = key === 'speed' ? THREE.MathUtils.clamp(Number($(id).value) || 1.2, 0.3, 3) : $(id).value.slice(0, 64); if (key === 'color') redrawEntity(npc, 'npc'); commit(); }
});
for (const [id, key] of Object.entries({ 'toggle-grid': 'grid', 'toggle-cutaway': 'cutaway', 'toggle-shadows': 'shadows', 'toggle-npc': 'animateNPCs', 'snap-toggle': 'snap' })) on(id, 'change', () => {
  project.settings[key] = $(id).checked;
  if (key === 'cutaway') { if (architecture) dispose(architecture.group); architecture = buildArchitecture({ ...project.house, cutaway: mode === 'walk' ? false : project.settings.cutaway }); scene.add(architecture.group); rebuildColliders(); }
  grid.visible = project.settings.grid && mode !== 'walk'; renderer.shadowMap.enabled = project.settings.shadows; commit();
});
on('time-slider', 'input', () => { project.settings.time = Number($('time-slider').value); applyTime(); });
on('time-slider', 'change', () => commit());
on('apply-house', 'click', () => {
  const width = Number($('house-width').value), depth = Number($('house-depth').value), height = Number($('house-height').value);
  if (![width, depth, height].every(Number.isFinite) || width < 6 || width > 24 || depth < 6 || depth > 24 || height < 2.2 || height > 4) { toast('Ngang/sâu từ 6–24 m, chiều cao từ 2,2–4 m.', true); return; }
  const changesFloor = width !== project.house.width || depth !== project.house.depth;
  if (changesFloor && !window.confirm('Đổi mặt bằng sẽ sắp xếp lại đồ đạc và NPC về nhà mẫu theo kích thước mới. Tiếp tục?')) return;
  cancelPlacement(); selected = null; project.house = { width, depth, height };
  if (changesFloor) { project.furniture = defaultFurniture({ width, depth }); project.npcs = []; }
  refreshWorld(); fitView(); commit('Đã cập nhật kích thước ngôi nhà.');
});
on('export-project', 'click', () => {
  const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'htk-dream-thiet-ke.json'; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Đã xuất tệp thiết kế JSON.');
});
on('import-project', 'click', () => $('import-file').click());
on('import-file', 'change', async event => {
  const file = event.target.files?.[0]; if (!file) return;
  try {
    if (file.size > 1024 * 1024) throw new Error('Tệp quá lớn. Hỗ trợ thiết kế JSON tối đa 1 MB.');
    const next = normalizeProject(JSON.parse(await file.text()), CATALOG);
    setMode('design'); project = next; selected = null; refreshWorld(); fitView(); commit('Đã nhập bản thiết kế.');
  } catch (error) { toast('Không nhập được: ' + error.message, true); }
  event.target.value = '';
});
on('reset-project', 'click', () => {
  if (!window.confirm('Tạo lại ngôi nhà mẫu? Bạn có thể hoàn tác hoặc xuất tệp trước khi làm mới.')) return;
  setMode('design'); project = makeDefaultProject(defaultFurniture); selected = null; refreshWorld(); fitView(); commit('Đã khôi phục nhà mẫu.');
});

function resize() {
  const { width, height } = host.getBoundingClientRect();
  if (!width || !height) return; camera.aspect = width / height; camera.updateProjectionMatrix(); renderer.setSize(width, height);
}
new ResizeObserver(resize).observe(host);
refreshWorld(); renderLibrary(); fitView(); resize();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05); elapsed += dt;
  updatePlayer(dt);
  if (mode !== 'walk') controls.update();
  const context = { bounds: walkingBounds(), colliders, player: mode === 'walk' ? player : null, elapsed, worldVersion };
  for (const npc of project.npcs) {
    const beingEdited = selected?.id === npc.id && mode !== 'walk';
    const moving = project.settings.animateNPCs && !beingEdited ? advanceNPC(npc, dt, context) : false;
    const group = npcViews.get(npc.id); if (!group) continue;
    group.position.set(npc.x, 0.04, npc.z); group.rotation.y = npc.rotation || 0; updateNPCVisual(group, moving, elapsed);
  }
  renderer.render(scene, camera);
});

// Read-only diagnostics used by the end-to-end verification scripts.
const diagnostics = {
  snapshot: () => structuredClone(project),
  stats: () => ({ mode, view, selected: selected ? { ...selected } : null, placing: activePlacement?.type || null, camera: camera.position.toArray(), player: { ...player }, drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, collisions: colliders.length }),
  screenPoint: (x, y, z) => { const p = new THREE.Vector3(x, y, z).project(camera), r = renderer.domElement.getBoundingClientRect(); return { x: r.left + (p.x + 1) * r.width / 2, y: r.top + (1 - p.y) * r.height / 2 }; },
};
window.__HTK__ = diagnostics;
window.__NEST__ = diagnostics;
