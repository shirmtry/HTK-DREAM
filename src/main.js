import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildArchitecture } from './architecture.js';
import { CATALOG, createFurniture, defaultFurniture } from './furniture.js';
import { createNPCVisual, updateNPCVisual, advanceNPC, isPositionWalkable } from './npc.js';
import {
  STORAGE_KEY, LEGACY_STORAGE_KEYS, uid, makeDefaultProject, normalizeProject, defaultFloorFinishes,
  footprint, intersects, SnapshotHistory, MAX_FURNITURE, MAX_NPCS,
} from './project.js';
import {
  FLOOR_FINISHES, FLOOR_NAMES, MAX_FLOORS, floorTop, ceilingBase, storyPitch, totalHeight,
  resolveSurface, floorAtHeight, playerBounds, EYE_HEIGHT, STEP_UP, clamp,
} from './building.js';
import { weatherState, WEATHER_MODES } from './weather.js';
import { PLANT_SPECIES, isPlantType, stepPlant, waterPlant, updatePlantVisual, plantSwayAngle } from './plants.js';
import './style.css';

const $ = id => document.getElementById(id);
const on = (id, event, fn) => $(id)?.addEventListener(event, fn);
const host = $('scene-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color('#eae8df');
scene.fog = new THREE.Fog('#eae8df', 30, 95);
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
renderer.toneMappingExposure = 1.14;
renderer.domElement.setAttribute('aria-label', 'Không gian thiết kế nhà 3D nhiều tầng. Chọn đồ vật để di chuyển hoặc chỉnh kích thước.');
renderer.domElement.tabIndex = 0;
host.prepend(renderer.domElement);

const camera = new THREE.PerspectiveCamera(43, 1, 0.05, 260);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.085;
controls.minDistance = 3;
controls.maxDistance = 90;
controls.maxPolarAngle = Math.PI / 2 - 0.035;
controls.target.set(0, 0.3, 0);
camera.position.set(15, 17, 20);
controls.update();

const hemi = new THREE.HemisphereLight('#fff5df', '#8c9687', 2.4);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#ffe6c9', 4);
sun.position.set(-8, 16, 8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -24; sun.shadow.camera.right = 24;
sun.shadow.camera.top = 24; sun.shadow.camera.bottom = -24;
sun.shadow.camera.far = 120; sun.shadow.bias = -0.00015; sun.shadow.normalBias = 0.035;
sun.shadow.radius = 3;
scene.add(sun);
const lightningLight = new THREE.PointLight('#dfe9ff', 0, 60, 1.4);
lightningLight.position.set(6, 20, 6);
scene.add(lightningLight);

const palette = {
  lawnBase: new THREE.Color('#aab996'), lawnWet: new THREE.Color('#869773'),
  groundBase: new THREE.Color('#dfe0d4'), groundWet: new THREE.Color('#b9bcad'),
};
const lawnMat = new THREE.MeshStandardMaterial({ color: palette.lawnBase, roughness: 1 });
const groundMat = new THREE.MeshStandardMaterial({ color: palette.groundBase, roughness: 1 });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), groundMat);
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.25; ground.receiveShadow = true; scene.add(ground);
const lawn = new THREE.Mesh(new THREE.PlaneGeometry(46, 42), lawnMat);
lawn.rotation.x = -Math.PI / 2; lawn.position.set(0, -0.236, 0.6); lawn.receiveShadow = true; scene.add(lawn);
{
  const size = 128, data = new Uint8Array(size * size * 4);
  const hash = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const n = hash(x, y), stripe = 0.975 + 0.025 * Math.sin(x * 0.35 + Math.floor(y / 6) * 1.1);
    const shade = (0.9 + n * 0.1) * stripe;
    const value = clamp(Math.round(255 * shade), 0, 255);
    const index = (y * size + x) * 4;
    data[index] = value; data[index + 1] = value; data[index + 2] = value; data[index + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.repeat.set(12, 11);
  texture.colorSpace = THREE.SRGBColorSpace; texture.generateMipmaps = true; texture.needsUpdate = true;
  lawnMat.map = texture;
}
const grid = new THREE.GridHelper(50, 50, '#b7b8aa', '#cdcec1');
grid.position.y = 0.085; grid.material.transparent = true; grid.material.opacity = 0.26; grid.material.depthWrite = false; scene.add(grid);

const furnitureRoot = new THREE.Group(), npcRoot = new THREE.Group(), selectionRoot = new THREE.Group();
scene.add(furnitureRoot, npcRoot, selectionRoot);
const furnitureViews = new Map(), npcViews = new Map();

// weather scene effects
const RAIN_COUNT = 1700;
const rainPositions = new Float32Array(RAIN_COUNT * 6);
const rainDrops = [];
for (let i = 0; i < RAIN_COUNT; i++) rainDrops.push({ x: (Math.random() - 0.5) * 42, y: Math.random() * 22 - 0.5, z: (Math.random() - 0.5) * 38 + 2, speed: 0.85 + Math.random() * 0.3 });
const rainGeo = new THREE.BufferGeometry();
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
const rainMat = new THREE.LineBasicMaterial({ color: '#b4c9db', transparent: true, opacity: 0, depthWrite: false });
const rain = new THREE.LineSegments(rainGeo, rainMat);
rain.frustumCulled = false; rain.visible = false;
scene.add(rain);

const cloudWhite = new THREE.Color('#ffffff'), cloudDark = new THREE.Color('#5f6b79');
const cloudRoot = new THREE.Group();
scene.add(cloudRoot);
const clouds = [];
{
  const width = 256, height = 128;
  const data = new Uint8Array(width * height * 4);
  const blobs = [
    [0.5, 0.55, 0.28, 0.24], [0.32, 0.62, 0.2, 0.17], [0.68, 0.6, 0.22, 0.18],
    [0.42, 0.42, 0.18, 0.17], [0.6, 0.44, 0.17, 0.16], [0.22, 0.68, 0.14, 0.12], [0.8, 0.68, 0.14, 0.12],
  ];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const u = x / width, v = y / height;
    let alpha = 0, shade = 0.92;
    for (const [cx, cy, rx, ry] of blobs) {
      const dx = (u - cx) / rx, dy = (v - cy) / ry;
      const distance = dx * dx + dy * dy;
      if (distance < 1) {
        const a = 1 - distance;
        const puff = a * a * (3 - 2 * a);
        if (puff > alpha) { alpha = puff; shade = clamp(0.86 + (cy - v) * 1.2, 0.66, 1); }
      }
    }
    const edge = clamp(Math.min(u, 1 - u) * 12, 0, 1) * clamp(Math.min(v, 1 - v) * 9, 0, 1);
    alpha = clamp(alpha * 1.5, 0, 1) * edge;
    const value = Math.round(255 * shade);
    const index = (y * width + x) * 4;
    data[index] = value; data[index + 1] = value; data[index + 2] = value; data[index + 3] = Math.round(alpha * 255);
  }
  const cloudTexture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  cloudTexture.colorSpace = THREE.SRGBColorSpace;
  cloudTexture.magFilter = THREE.LinearFilter; cloudTexture.minFilter = THREE.LinearFilter;
  cloudTexture.needsUpdate = true;
  const cloudMat = new THREE.SpriteMaterial({ map: cloudTexture, transparent: true, opacity: 0.55, depthWrite: false, fog: false, color: '#ffffff' });
  for (let i = 0; i < 12; i++) {
    const sprite = new THREE.Sprite(cloudMat);
    const angle = (i / 12) * Math.PI * 2 + 0.4;
    const radius = 46 + (i % 3) * 10;
    sprite.position.set(Math.cos(angle) * radius, 23 + (i % 4) * 3.4, Math.sin(angle) * radius - 10);
    const size = 17 + (i % 4) * 5;
    sprite.scale.set(size, size * 0.44, 1);
    sprite.userData = { speed: 0.7 + (i % 5) * 0.12 };
    sprite.visible = false;
    cloudRoot.add(sprite);
    clouds.push(sprite);
  }
  clouds.material = cloudMat;
}

const starPositions = new Float32Array(260 * 3);
for (let i = 0; i < 260; i++) {
  const theta = Math.random() * Math.PI * 2, phi = Math.random() * Math.PI * 0.42;
  const radius = 85;
  starPositions[i * 3] = Math.cos(theta) * Math.sin(phi) * radius;
  starPositions[i * 3 + 1] = Math.cos(phi) * radius + 8;
  starPositions[i * 3 + 2] = Math.sin(theta) * Math.sin(phi) * radius;
}
const starGeo = new THREE.BufferGeometry();
starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
const starMat = new THREE.PointsMaterial({ color: '#fff4da', size: 0.36, transparent: true, opacity: 0, depthWrite: false });
const stars = new THREE.Points(starGeo, starMat);
stars.visible = false; stars.frustumCulled = false;
scene.add(stars);

let project, history, architecture, archMeta;
let collidersByFloor = [], playerCollidersByFloor = [], worldVersion = 0;
let weather = weatherState();
let mode = 'design', selected = null, activePlacement = null, ghost = null, ghostValid = false;
let category = 'all', view = 'perspective', saveTimer, toastTimer, drag = null;
let cursorWorld = null, pointerDown = null, elapsed = 0, autoSaveFailed = false;
let wetness = 0, lightning = 0, lightningTimer = 3, hudTimer = 0, plantCareTimer = 0, plantPersistTimer = 0;
const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const player = { x: 0, z: 0, y: 0.04, yaw: 0, pitch: -0.06, floor: 0 };
const keys = new Set();
const clock = new THREE.Clock();

try {
  let saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) for (const key of LEGACY_STORAGE_KEYS) { saved = localStorage.getItem(key); if (saved) break; }
  project = saved ? normalizeProject(JSON.parse(saved), CATALOG) : makeDefaultProject(defaultFurniture);
} catch { project = makeDefaultProject(defaultFurniture); }
history = new SnapshotHistory(project);

const floorOf = entity => clamp(Math.round(Number(entity?.floor) || 0), 0, project.house.floors - 1);
const activeFloor = () => clamp(Math.round(Number(project.settings.activeFloor) || 0), 0, project.house.floors - 1);
const floorName = floor => FLOOR_NAMES[floor] || ('Tầng ' + (floor + 1));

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
  const level = floorTop(project.house, floorOf(item));
  group.position.set(item.x, level, item.z); group.rotation.y = item.rotation || 0;
  group.userData.floor = floorOf(item);
  tag(group, item.id, 'furniture'); furnitureRoot.add(group); furnitureViews.set(item.id, group);
  return group;
}
function npcView(npc) {
  const group = createNPCVisual(npc);
  const level = floorTop(project.house, floorOf(npc));
  group.position.set(npc.x, level, npc.z); group.rotation.y = npc.rotation || 0;
  group.userData.floor = floorOf(npc);
  tag(group, npc.id, 'npc'); npcRoot.add(group); npcViews.set(npc.id, group); return group;
}
function rebuildColliders() {
  const floors = project.house.floors;
  collidersByFloor = Array.from({ length: floors }, (_, f) => [...(architecture.collidersByFloor?.[f] || [])]);
  playerCollidersByFloor = Array.from({ length: floors }, (_, f) => [...(architecture.playerCollidersByFloor?.[f] || [])]);
  for (const item of project.furniture) {
    if (item.height <= 0.12 || item.type === 'rug') continue;
    const floor = floorOf(item);
    const box = { ...footprint(item), id: item.id };
    collidersByFloor[floor].push(box);
    playerCollidersByFloor[floor].push(box);
  }
  worldVersion++;
}
function applyVisibility() {
  const cut = project.settings.cutaway && mode !== 'walk';
  const af = activeFloor();
  furnitureViews.forEach(view => { view.visible = !cut || (view.userData.floor || 0) <= af; });
  npcViews.forEach(view => { view.visible = !cut || (view.userData.floor || 0) <= af; });
}
function architectureOptions() {
  return {
    ...project.house,
    floorFinishes: project.floorFinishes,
    cutaway: mode === 'walk' ? false : Boolean(project.settings.cutaway),
    activeFloor: activeFloor(),
  };
}
function refreshArchitecture() {
  if (architecture) dispose(architecture.group);
  architecture = buildArchitecture(architectureOptions());
  archMeta = architecture.meta;
  scene.add(architecture.group);
  rebuildColliders();
  applyVisibility();
  updateSelection();
  syncUI();
}
function refreshWorld() {
  if (architecture) dispose(architecture.group);
  architecture = buildArchitecture(architectureOptions());
  archMeta = architecture.meta;
  scene.add(architecture.group);
  furnitureViews.forEach(dispose); furnitureViews.clear();
  npcViews.forEach(dispose); npcViews.clear();
  project.furniture.forEach(itemView);
  project.npcs.forEach(npcView);
  rebuildColliders();
  applyVisibility();
  grid.visible = project.settings.grid && mode !== 'walk';
  renderer.shadowMap.enabled = project.settings.shadows;
  refreshFloorSelects();
  if (mode === 'walk') { findSpawn(); camera.position.set(player.x, player.y + EYE_HEIGHT, player.z); }
  updateWeather(0);
  renderFloorFinishesUI();
  syncUI();
  updateSelection();
  refreshInspector();
  refreshPlantCare();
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
  const points = [new THREE.Vector3(-width / 2, 0, -depth / 2), new THREE.Vector3(width / 2, 0, -depth / 2), new THREE.Vector3(width / 2, 0, depth / 2), new THREE.Vector3(-width / 2, 0, depth / 2)];
  const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: '#dc693f', depthTest: false }));
  line.position.set(item.x, floorTop(project.house, floorOf(item)) + 0.03, item.z); line.rotation.y = item.rotation || 0; line.renderOrder = 10; selectionRoot.add(line);
  for (const p of points) {
    const dot = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.035, 0.095), new THREE.MeshBasicMaterial({ color: '#fff9ed', depthTest: false }));
    dot.position.copy(p); line.add(dot);
  }
}
function refreshFloorSelects() {
  const floors = project.house.floors;
  for (const id of ['floor-select', 'object-floor']) {
    const select = $(id); if (!select) continue;
    const current = select.value;
    select.replaceChildren(...Array.from({ length: floors }, (_, f) => {
      const option = document.createElement('option'); option.value = String(f); option.textContent = floorName(f); return option;
    }));
    if (Number(current) >= 0 && Number(current) < floors) select.value = current;
  }
  if ($('floor-select')) {
    $('floor-select').disabled = mode === 'walk';
    $('floor-select').value = String(mode === 'walk' ? player.floor : activeFloor());
  }
}
function refreshPlantCare() {
  const item = getSelected();
  const box = $('plant-care');
  if (!item || selected?.kind !== 'furniture' || !isPlantType(item.type)) { if (box) box.hidden = true; return; }
  if (box) box.hidden = false;
  const growth = Math.round(clamp(item.growth, 0, 1) * 100);
  const water = Math.round(clamp(item.water, 0, 100));
  const health = Math.round(clamp(item.health, 0, 100));
  const set = (id, value) => { const el = $(id); if (el) el.textContent = value + '%'; };
  set('plant-growth', growth); set('plant-water', water); set('plant-health', health);
  const bar = (id, value) => { const el = $(id); if (el) el.style.width = clamp(value, 0, 100) + '%'; };
  bar('plant-growth-bar', growth); bar('plant-water-bar', water); bar('plant-health-bar', health);
  const title = $('plant-species');
  if (title) title.textContent = PLANT_SPECIES[item.type]?.name || '';
}
function refreshInspector() {
  const item = getSelected();
  const title = item ? item.name || CATALOG.find(c => c.type === item.type)?.name || 'NPC' : 'Chưa chọn đối tượng';
  if ($('selected-name')) $('selected-name').textContent = title;
  if ($('inspector-fields')) $('inspector-fields').hidden = !item;
  $('inspector')?.classList.toggle('has-selection', !!item);
  if (!item) { refreshPlantCare(); return; }
  refreshFloorSelects();
  const values = {
    'object-name': title, 'object-x': item.x.toFixed(2), 'object-z': item.z.toFixed(2),
    'object-floor': String(floorOf(item)),
    'object-rotation': Math.round((item.rotation || 0) * 180 / Math.PI),
    'object-width': item.width || 0.55, 'object-depth': item.depth || 0.45, 'object-height': item.height || 1.75,
    'object-color': item.color || '#d07854',
  };
  Object.entries(values).forEach(([id, value]) => { if ($(id)) $(id).value = value; });
  ['object-width', 'object-depth', 'object-height'].forEach(id => { if ($(id)) $(id).disabled = selected.kind === 'npc'; });
  if (selected.kind === 'npc') {
    if ($('npc-behavior')) $('npc-behavior').value = item.behavior;
    if ($('npc-speed')) $('npc-speed').value = item.speed;
    if ($('npc-name')) $('npc-name').value = item.name;
    if ($('npc-color')) $('npc-color').value = item.color;
  }
  refreshPlantCare();
}
function syncUI() {
  if ($('object-count')) $('object-count').textContent = project.furniture.length;
  if ($('npc-count')) $('npc-count').textContent = project.npcs.length;
  if ($('floor-count')) $('floor-count').textContent = project.house.floors;
  if ($('undo-button')) $('undo-button').disabled = !history.canUndo;
  if ($('redo-button')) $('redo-button').disabled = !history.canRedo;
  for (const key of ['width', 'depth', 'height']) if ($('house-' + key)) $('house-' + key).value = project.house[key];
  if ($('house-floors')) $('house-floors').value = String(project.house.floors);
  if ($('house-roof')) $('house-roof').value = project.house.roofStyle;
  const checkboxes = {
    'toggle-grid': 'grid', 'toggle-cutaway': 'cutaway', 'cutaway-toggle': 'cutaway', 'toggle-shadows': 'shadows',
    'toggle-npc': 'animateNPCs', 'snap-toggle': 'snap', 'toggle-plants': 'growPlants',
  };
  Object.entries(checkboxes).forEach(([id, key]) => { if ($(id)) $(id).checked = Boolean(project.settings[key]); });
  if ($('time-slider')) $('time-slider').value = project.settings.time;
  if ($('wind-slider') && document.activeElement !== $('wind-slider')) $('wind-slider').value = project.settings.wind;
  document.querySelectorAll('[data-weather]').forEach(button => button.classList.toggle('active', button.dataset.weather === project.settings.weather));
  document.querySelectorAll('[data-mode]').forEach(button => { const active = button.dataset.mode === mode; button.classList.toggle('active', active); button.setAttribute('aria-pressed', active); });
  document.querySelectorAll('[data-view]').forEach(button => { const active = button.dataset.view === view; button.classList.toggle('active', active); button.setAttribute('aria-pressed', active); });
  if ($('walk-help')) $('walk-help').hidden = mode !== 'walk';
  if ($('walk-floor')) $('walk-floor').textContent = floorName(player.floor);
  refreshFloorSelects();
  refreshInspector();
}
function renderFloorFinishesUI() {
  const container = $('floor-finishes'); if (!container) return;
  container.replaceChildren();
  project.floorFinishes.forEach((finish, floor) => {
    const row = document.createElement('div'); row.className = 'floor-finish-row'; row.dataset.floor = floor;
    const info = document.createElement('div'); info.className = 'floor-finish-info';
    const strong = document.createElement('strong'); strong.textContent = floorName(floor);
    const small = document.createElement('small'); small.textContent = (project.house.width * project.house.depth).toFixed(0) + ' m²';
    info.append(strong, small);
    const select = document.createElement('select'); select.setAttribute('aria-label', 'Vật liệu sàn ' + floorName(floor));
    for (const definition of FLOOR_FINISHES) {
      const option = document.createElement('option'); option.value = definition.id; option.textContent = definition.name; select.append(option);
    }
    select.value = finish.material;
    select.addEventListener('change', () => {
      const definition = FLOOR_FINISHES.find(entry => entry.id === select.value) || FLOOR_FINISHES[0];
      project.floorFinishes[floor] = { material: definition.id, color: definition.color };
      refreshArchitecture(); renderFloorFinishesUI(); commit('Đã đổi vật liệu sàn ' + floorName(floor) + '.');
    });
    const colorInput = document.createElement('input'); colorInput.type = 'color'; colorInput.value = finish.color; colorInput.setAttribute('aria-label', 'Màu sàn ' + floorName(floor));
    colorInput.addEventListener('change', () => {
      project.floorFinishes[floor] = { ...project.floorFinishes[floor], color: colorInput.value };
      refreshArchitecture(); commit();
    });
    row.append(info, select, colorInput); container.append(row);
  });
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

function updateWeather(immediate = 0) {
  weather = weatherState({ time: project.settings.time / 100, mode: project.settings.weather, wind: project.settings.wind });
  if (immediate === 0) { hudTimer = 0; updateWeatherScene(0); }
}
function updateWeatherHud() {
  const w = weather;
  if ($('time-label')) $('time-label').textContent = w.clock;
  if ($('wind-label')) $('wind-label').textContent = w.windSpeedMs.toFixed(1) + ' m/s';
  const badge = $('scene-weather');
  if (badge) badge.textContent = w.modeName.toUpperCase() + ' · ' + w.temperatureC.toFixed(1) + '°C · ' + w.windSpeedMs.toFixed(1) + ' M/S';
  const readout = $('weather-readout');
  if (readout) {
    readout.innerHTML =
      '<span>Nhiệt độ <b>' + w.temperatureC.toFixed(1) + '°C</b></span>' +
      '<span>Gió <b>' + w.windSpeedMs.toFixed(1) + ' m/s · cấp ' + w.beaufort.level + '</b></span>' +
      '<span>Bức xạ <b>' + w.irradiance + ' W/m²</b></span>' +
      '<span>Mưa <b>' + w.rainMmH + ' mm/h</b></span>' +
      '<span>Mặt trời <b>' + w.sunElevationDeg.toFixed(0) + '°</b></span>' +
      '<span>Thời tiết <b>' + w.modeName + '</b></span>';
  }
}
function updateWeatherScene(dt) {
  const w = weather, day = w.daylight;
  const sky = new THREE.Color('#141c2b').lerp(new THREE.Color('#cfe4ee'), clamp(day * 1.2, 0, 1));
  const overcast = new THREE.Color('#141a24').lerp(new THREE.Color('#aab5bd'), day);
  sky.lerp(overcast, clamp((w.cloudCover - 0.15) / 0.85, 0, 1) * 0.9);
  sky.multiplyScalar(1 - w.rainIntensity * 0.28);
  if (w.mode === 'storm' && dt > 0) {
    lightningTimer -= dt;
    if (lightningTimer <= 0) {
      lightning = 1;
      lightningTimer = 2.2 + Math.random() * 4.5;
      lightningLight.position.set((Math.random() - 0.5) * 40, 16 + Math.random() * 8, (Math.random() - 0.4) * 30);
    }
  }
  lightning *= Math.exp(-dt * 9);
  const flash = lightning > 0.02 ? lightning : 0;
  if (flash > 0) sky.lerp(new THREE.Color('#e8f0ff'), flash * 0.28);
  scene.background.copy(sky);
  scene.fog.color.copy(sky);
  scene.fog.near = 30 - w.rainIntensity * 14;
  scene.fog.far = 95 - w.rainIntensity * 50 - w.cloudCover * 10;
  if (day > 0.001) {
    const dir = w.sunDirection;
    sun.position.set(dir.x * 36, Math.max(5, dir.y * 36), dir.z * 36);
    sun.color.set(w.sunElevationDeg < 16 ? '#ffb377' : w.cloudCover > 0.7 ? '#e3e8ee' : '#ffe9cf');
    sun.intensity = 0.35 + w.irradiance / 1000 * 4.0;
  } else {
    sun.position.set(-10, 24, -12);
    sun.color.set('#9eb3dc');
    sun.intensity = 0.2;
  }
  hemi.intensity = 0.34 + day * (2.0 - w.cloudCover * 0.75) + flash * 2.8;
  hemi.color.set(day > 0.05 ? (w.cloudCover > 0.6 ? '#dfe6ea' : '#fff4df') : '#6f7fa0');
  hemi.groundColor.set(day > 0.05 ? '#8a8e7a' : '#2a2c33');
  renderer.toneMappingExposure = 1.14 - w.rainIntensity * 0.1 + flash * 0.12;
  lightningLight.intensity = flash * 110;
  stars.visible = day < 0.22 && w.cloudCover < 0.55;
  if (stars.visible) starMat.opacity = (1 - day / 0.22) * (1 - w.cloudCover) * 0.9;
  clouds.material.opacity = clamp(0.05 + w.cloudCover * 0.64, 0, 0.72);
  clouds.material.color.copy(cloudWhite).lerp(cloudDark, clamp(w.cloudCover * 1.05, 0, 1)).multiplyScalar(0.6 + day * 0.45);
  clouds.forEach((cloud, index) => {
    cloud.visible = w.cloudCover * clouds.length > index + 0.4;
    if (!cloud.visible || dt <= 0) return;
    cloud.position.x += w.windSpeedMs * 0.28 * dt * cloud.userData.speed;
    if (cloud.position.x > 64) cloud.position.x = -64;
    if (cloud.position.x < -64) cloud.position.x = 64;
  });
  rain.visible = w.rainIntensity > 0.01;
  rainMat.opacity = w.rainIntensity * 0.5;
  if (rain.visible && dt > 0) {
    const dropSpeed = 9.5, windX = w.windSpeedMs * 0.5, windZ = w.windSpeedMs * 0.18;
    const length = 0.16 + w.rainIntensity * 0.3;
    const vx = windX / dropSpeed, vz = windZ / dropSpeed;
    for (let i = 0; i < RAIN_COUNT; i++) {
      const drop = rainDrops[i];
      drop.x += windX * dt; drop.z += windZ * dt; drop.y -= dropSpeed * drop.speed * dt;
      if (drop.y < -0.12) { drop.y += 22; drop.x = (Math.random() - 0.5) * 42; drop.z = (Math.random() - 0.5) * 38 + 2; }
      if (drop.x > 22) drop.x -= 44; if (drop.x < -22) drop.x += 44;
      if (drop.z > 22) drop.z -= 40; if (drop.z < -18) drop.z += 40;
      const offset = i * 6;
      rainPositions[offset] = drop.x; rainPositions[offset + 1] = drop.y; rainPositions[offset + 2] = drop.z;
      rainPositions[offset + 3] = drop.x - vx * length; rainPositions[offset + 4] = drop.y + length; rainPositions[offset + 5] = drop.z - vz * length;
    }
    rainGeo.attributes.position.needsUpdate = true;
  }
  wetness += (w.rainIntensity - wetness) * Math.min(1, dt * 0.5);
  lawnMat.color.copy(palette.lawnBase).lerp(palette.lawnWet, wetness * 0.85);
  lawnMat.roughness = 1 - wetness * 0.5;
  groundMat.color.copy(palette.groundBase).lerp(palette.groundWet, wetness * 0.8);
  groundMat.roughness = 1 - wetness * 0.45;
  hudTimer -= dt;
  if (hudTimer <= 0) { hudTimer = 0.15; updateWeatherHud(); }
}
function simulatePlants(dt) {
  if (!project.settings.growPlants) return;
  const env = { irradiance: weather.irradiance, temperatureC: weather.temperatureC, windSpeedMs: weather.windSpeedMs, rainMmH: 0, indoor: true };
  for (const item of project.furniture) {
    if (!isPlantType(item.type)) continue;
    const next = stepPlant(item, dt, env);
    item.growth = next.growth; item.water = next.water; item.health = next.health;
  }
  plantPersistTimer += dt;
  if (plantPersistTimer > 15) { plantPersistTimer = 0; persist(); }
}
function animatePlants() {
  for (const [id, view] of furnitureViews) {
    if (!view.userData.plant) continue;
    const item = project.furniture.find(entry => entry.id === id);
    if (item) updatePlantVisual(view, item, weather, elapsed, true);
  }
  architecture?.trees?.forEach(tree => {
    const data = tree.userData.tree; if (!data) return;
    const angle = plantSwayAngle({ windSpeedMs: weather.gustMs || weather.windSpeedMs, time: elapsed, phase: data.phase, height: data.height, flexibility: data.flexibility, indoor: false });
    data.sway.rotation.z = -angle;
    data.sway.rotation.x = angle * 0.3 * Math.sin(elapsed * 1.2 + data.phase);
  });
}

function canPlace(item, ignoredID = null, kind = 'furniture') {
  const floor = floorOf(item);
  if (kind === 'npc') {
    return isPositionWalkable(item.x, item.z, collidersByFloor[floor], 0.25, architecture.boundsByFloor[floor]);
  }
  const box = footprint(item, 0.015), { width, depth } = project.house;
  if (box.minX < -width / 2 + 0.18 || box.maxX > width / 2 - 0.18 || box.minZ < -depth / 2 + 0.18 || box.maxZ > depth / 2 - 0.18) return false;
  if (architecture.collidersByFloor[floor].some(wall => intersects(box, wall))) return false;
  if (item.type === 'rug') return floor >= 0;
  return !project.furniture.some(other => other.id !== ignoredID && floorOf(other) === floor && other.type !== 'rug' && intersects(box, footprint(other)));
}
function snap(value) { return project.settings.snap ? Math.round(value * 4) / 4 : Math.round(value * 100) / 100; }
function placementLevel() {
  if (activePlacement) return floorTop(project.house, floorOf(activePlacement));
  const item = getSelected();
  if (item) return floorTop(project.house, floorOf(item));
  return floorTop(project.house, activeFloor());
}
function eventPoint(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  floorPlane.constant = -placementLevel();
  return raycaster.ray.intersectPlane(floorPlane, new THREE.Vector3());
}
function pickEntity(event) {
  eventPoint(event);
  const hits = raycaster.intersectObjects([...furnitureRoot.children, ...npcRoot.children], true);
  for (const hit of hits) {
    const id = hit.object.userData.entityID, kind = hit.object.userData.entityKind;
    if (!id) continue;
    const list = kind === 'npc' ? project.npcs : project.furniture;
    const entity = list.find(entry => entry.id === id);
    if (!entity) continue;
    if (mode !== 'walk' && floorOf(entity) !== activeFloor()) continue;
    const view = (kind === 'npc' ? npcViews : furnitureViews).get(id);
    if (view && !view.visible) continue;
    return { id, kind };
  }
  return null;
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
  if ((isNPC ? project.npcs.length >= MAX_NPCS : project.furniture.length >= MAX_FURNITURE)) { toast('Đã đạt giới hạn đối tượng của bản thiết kế.', true); return; }
  const floor = activeFloor();
  const entry = isNPC
    ? { type: 'npc', color: $('npc-color')?.value || '#d07854', name: $('npc-name')?.value || 'NPC', floor }
    : { ...CATALOG.find(c => c.type === type), floor };
  if (!entry || !entry.type) return;
  activePlacement = { ...entry, kind: isNPC ? 'npc' : 'furniture', rotation: 0, x: 0, z: 0, floor };
  ghost = isNPC ? createNPCVisual(activePlacement) : createFurniture(activePlacement);
  ghost.traverse(obj => {
    if (!obj.isMesh) return;
    obj.material = obj.material.clone(); obj.material.transparent = true; obj.material.opacity = 0.55; obj.material.depthWrite = false; obj.material.castShadow = false;
  });
  ghost.visible = false; scene.add(ghost); host.classList.add('placing');
  const hint = $('placement-hint');
  if (hint) { hint.hidden = false; hint.textContent = 'Đang đặt ' + (entry.name || 'NPC') + ' tại ' + floorName(floor) + ' · Nhấp để đặt · R xoay · Esc hủy'; }
  document.querySelectorAll('[data-furniture-type]').forEach(button => button.classList.toggle('selected', button.dataset.furnitureType === type));
  toast('Chọn một vị trí tại ' + floorName(floor) + ' để đặt ' + (entry.name || 'NPC') + '.');
}
function updateGhost(point) {
  if (!activePlacement || !ghost || !point) return;
  activePlacement.x = snap(point.x); activePlacement.z = snap(point.z);
  ghostValid = canPlace(activePlacement, null, activePlacement.kind);
  const level = floorTop(project.house, floorOf(activePlacement));
  ghost.position.set(activePlacement.x, level + 0.015, activePlacement.z); ghost.rotation.y = activePlacement.rotation; ghost.visible = true;
  ghost.traverse(obj => { if (obj.isMesh && obj.material.color) obj.material.color.set(ghostValid ? activePlacement.color : '#e56353'); });
}
function placeActive() {
  if (!activePlacement || !ghost?.visible) return;
  if (!ghostValid) { toast('Vị trí này vướng tường, cầu thang hoặc đồ vật. Chọn khoảng trống khác.', true); return; }
  const isNPC = activePlacement.kind === 'npc';
  if ((isNPC ? project.npcs.length >= MAX_NPCS : project.furniture.length >= MAX_FURNITURE)) { cancelPlacement(); toast('Đã đạt giới hạn đối tượng.', true); return; }
  let item;
  if (isNPC) {
    item = {
      id: uid('npc'), name: ($('npc-name')?.value || 'NPC').slice(0, 64), color: $('npc-color')?.value || '#d07854',
      x: activePlacement.x, z: activePlacement.z, floor: floorOf(activePlacement), rotation: activePlacement.rotation,
      behavior: $('npc-behavior')?.value || 'wander', speed: THREE.MathUtils.clamp(Number($('npc-speed')?.value) || 1.2, 0.3, 3),
    };
    project.npcs.push(item); npcView(item);
  } else {
    const { type, name, width, depth, height, color, x, z, rotation, floor } = activePlacement;
    item = { id: uid(), type, name, width, depth, height, color, x, z, floor: floorOf({ floor }), rotation };
    if (isPlantType(type)) { item.growth = 0.55; item.water = 78; item.health = 100; }
    project.furniture.push(item); itemView(item); rebuildColliders();
  }
  cancelPlacement(); selectEntity(item.id, isNPC ? 'npc' : 'furniture'); applyVisibility(); commit('Đã thêm ' + item.name + ' tại ' + floorName(floorOf(item)) + '.');
}
function redrawEntity(item, kind) {
  const map = kind === 'npc' ? npcViews : furnitureViews;
  if (map.has(item.id)) dispose(map.get(item.id)); map.delete(item.id);
  kind === 'npc' ? npcView(item) : itemView(item);
  if (kind === 'furniture') rebuildColliders();
  applyVisibility();
}
function editInspector() {
  const item = getSelected(); if (!item) return;
  const next = { ...item };
  next.name = ($('object-name')?.value || item.name || 'Đối tượng').trim().slice(0, 64);
  const numericIds = ['object-x', 'object-z', 'object-rotation', 'object-width', 'object-depth', 'object-height'];
  const values = numericIds.map(id => Number($(id)?.value));
  if (values.some(v => !Number.isFinite(v))) { toast('Vui lòng nhập số hợp lệ.', true); refreshInspector(); return; }
  const previousFloor = floorOf(item);
  next.floor = clamp(Math.round(Number($('object-floor')?.value)), 0, project.house.floors - 1);
  if (!Number.isFinite(next.floor)) next.floor = previousFloor;
  next.x = values[0]; next.z = values[1]; next.rotation = values[2] / 180 * Math.PI;
  if (selected.kind === 'furniture') {
    [next.width, next.depth, next.height] = values.slice(3);
    if (next.width < 0.1 || next.depth < 0.1 || next.height < 0.01 || next.width > 8 || next.depth > 8 || next.height > 4) {
      toast('Kích thước hợp lệ: ngang/sâu 0,1–8 m; cao 0,01–4 m.', true); refreshInspector(); return;
    }
  }
  next.color = $('object-color')?.value || item.color;
  const changedTransform = ['x', 'z', 'width', 'depth', 'rotation'].some(key => Math.abs((next[key] || 0) - (item[key] || 0)) > 0.001) || next.floor !== previousFloor;
  if (changedTransform && !canPlace(next, item.id, selected.kind)) {
    toast('Đối tượng vướng tường, cầu thang, đồ vật hoặc vượt ra ngoài nhà.', true); refreshInspector(); return;
  }
  Object.assign(item, next);
  if (next.floor !== previousFloor) {
    project.settings.activeFloor = next.floor;
    refreshWorld();
    commit('Đã chuyển ' + item.name + ' sang ' + floorName(next.floor) + '.');
  } else {
    redrawEntity(item, selected.kind);
    commit();
  }
  refreshInspector();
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
  if ((kind === 'npc' ? project.npcs.length >= MAX_NPCS : project.furniture.length >= MAX_FURNITURE)) { toast('Đã đạt giới hạn đối tượng.', true); return; }
  const next = { ...item, id: uid(kind), name: (item.name || 'Đối tượng') + ' (bản sao)' };
  let found = false;
  for (let radius = 0.5; radius <= 6 && !found; radius += 0.5) for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 8) {
    next.x = snap(item.x + Math.cos(angle) * radius); next.z = snap(item.z + Math.sin(angle) * radius);
    if (canPlace(next, null, kind) && (kind !== 'npc' || Math.hypot(next.x - item.x, next.z - item.z) > 0.6)) { found = true; break; }
  }
  if (!found) { toast('Không còn khoảng trống đủ rộng để nhân bản.', true); return; }
  if (kind === 'npc') { project.npcs.push(next); npcView(next); }
  else { project.furniture.push(next); itemView(next); rebuildColliders(); }
  selectEntity(next.id, kind); applyVisibility(); commit('Đã tạo bản sao ở vị trí trống gần nhất.');
}
function setActiveFloor(nextFloor) {
  const floor = clamp(Math.round(Number(nextFloor) || 0), 0, project.house.floors - 1);
  if (floor === activeFloor()) { refreshFloorSelects(); return; }
  selectEntity(null); cancelPlacement();
  project.settings.activeFloor = floor;
  if (floor > 0 && !project.settings.cutaway && mode !== 'walk') {
    project.settings.cutaway = true;
    toast('Đã bật chế độ mặt cắt để chỉnh ' + floorName(floor) + '.');
  }
  refreshArchitecture();
  commit();
}
function fitView(next = 'perspective') {
  if (mode === 'walk') setMode('design');
  view = next; controls.enabled = true;
  const house = project.house;
  const span = Math.max(house.width, house.depth);
  const topY = totalHeight(house);
  controls.target.set(0, topY * 0.42, 0);
  if (next === 'top') { camera.position.set(0, Math.max(span * 1.9, topY * 2.2), 0.01); controls.enableRotate = false; }
  else { camera.position.set(span * 1.05, topY * 1.35 + span * 0.55, span * 1.45); controls.enableRotate = true; }
  camera.up.set(0, 1, 0); camera.lookAt(controls.target); controls.update(); syncUI();
}

function collidersForPlayer(y) {
  let floor = 0;
  for (let f = 1; f < project.house.floors; f++) if (y >= floorTop(project.house, f) - 0.5) floor = f;
  floor = clamp(floor, 0, project.house.floors - 1);
  return { floor, colliders: playerCollidersByFloor[floor], bounds: playerBounds(project.house, floor) };
}
function findSpawn() {
  const house = project.house;
  player.x = 0; player.z = house.depth / 2 + 1.55; player.y = 0.04; player.yaw = 0; player.pitch = -0.06; player.floor = 0;
  if (!resolveSurface(house, player.x, player.z, player.y, STEP_UP, 0.5)) player.z = house.depth / 2 + 1.0;
}
function setMode(next) {
  const previous = mode; mode = next; cancelPlacement(); keys.clear();
  if (document.pointerLockElement && next !== 'walk') document.exitPointerLock();
  if (next === 'walk') {
    selected = null;
    if (previous !== 'walk') view = 'inside';
    controls.enabled = false;
    refreshArchitecture();
    grid.visible = false;
    findSpawn();
    camera.position.set(player.x, player.y + EYE_HEIGHT, player.z);
    camera.rotation.order = 'YXZ'; camera.rotation.set(player.pitch, player.yaw, 0);
    toast('Nhấp vào khung 3D để nhìn quanh. W A S D di chuyển, đi lên cầu thang để lên lầu, Shift đi nhanh.');
  } else {
    controls.enabled = true;
    if (previous === 'walk') {
      refreshArchitecture();
      fitView('perspective');
    } else if (previous === 'npc' && next === 'design') {
      // keep current view
    }
    grid.visible = project.settings.grid;
    if (next === 'npc') { showPanel('npc'); activatePlacement('npc'); }
  }
  host.classList.toggle('walking', next === 'walk');
  syncUI(); applyVisibility(); updateSelection();
}
function movePlayerAxis(axis, delta) {
  if (!delta) return;
  const house = project.house;
  const nx = player.x + (axis === 'x' ? delta : 0), nz = player.z + (axis === 'z' ? delta : 0);
  const support = resolveSurface(house, nx, nz, player.y, STEP_UP, 0.5);
  if (!support) return;
  // Never walk under the staircase through low headroom: on the ground floor the
  // stair footprint itself is only reachable as a stair surface.
  if (support.type === 'floor' && support.floor === 0 && archMeta?.stair) {
    const stair = archMeta.stair;
    if (nx > stair.x0 && nx < stair.x1 && nz > stair.zTop && nz < stair.zBottom) return;
  }
  const info = collidersForPlayer(player.y);
  const bounds = info.bounds;
  const radius = 0.23;
  if (nx < bounds.minX + radius || nx > bounds.maxX - radius || nz < bounds.minZ + radius || nz > bounds.maxZ - radius) return;
  if (!isPositionWalkable(nx, nz, info.colliders, radius, null)) return;
  player.x = nx; player.z = nz; player.y = support.y;
  const nextFloor = floorAtHeight(house, player.y);
  if (nextFloor !== player.floor) { player.floor = nextFloor; if ($('walk-floor')) $('walk-floor').textContent = floorName(player.floor); }
}
function updatePlayer(dt) {
  if (mode !== 'walk') return;
  const forward = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'));
  const strafe = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'));
  if (forward || strafe) {
    const length = Math.hypot(forward, strafe) || 1;
    const speed = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3.8 : 2.0) * dt;
    const dx = (-Math.sin(player.yaw) * forward + Math.cos(player.yaw) * strafe) / length * speed;
    const dz = (-Math.cos(player.yaw) * forward - Math.sin(player.yaw) * strafe) / length * speed;
    movePlayerAxis('x', dx);
    movePlayerAxis('z', dz);
  }
  camera.position.set(player.x, player.y + EYE_HEIGHT, player.z);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(player.pitch, player.yaw, 0);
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
    group?.position.set(item.x, floorTop(project.house, floorOf(item)), item.z);
    updateSelection(); refreshInspector();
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
  player.yaw -= event.movementX * 0.0023;
  player.pitch = THREE.MathUtils.clamp(player.pitch - event.movementY * 0.0023, -1.35, 1.35);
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
    else {
      const item = getSelected();
      if (item) {
        const next = { ...item, rotation: (item.rotation || 0) + Math.PI / 4 };
        if (canPlace(next, item.id, selected.kind)) { item.rotation = next.rotation; redrawEntity(item, selected.kind); commit(); }
        else toast('Không đủ khoảng trống để xoay.', true);
      }
    }
  }
  if (mode === 'walk' && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(event.code)) {
    event.preventDefault(); keys.add(event.code);
  }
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
    chair: '<path d="m42 47 22-12 20 11-22 13Z" fill="' + color + '"/><path d="m42 47V24l21-12 4 23M44 49v25m36-27v25M62 58v22" stroke="#9d805d" stroke-width="4" fill="none"/>',
    rug: '<path d="m19 52 51-27 33 24-51 29Z" fill="' + color + '"/><path d="m30 53 40-20 22 16-39 21Z" fill="none" stroke="#f0eadd" stroke-width="2"/>',
    kitchen: '<path d="m20 40 52-26 30 17-51 28Z" fill="#eee9df"/><path d="M20 40v25l31 18V59Z" fill="' + color + '"/><path d="m51 59 51-28v25L51 83Z" fill="#a3a990"/><path d="m49 37 14-7 13 7-15 7Z" fill="#c3c8c2"/><path d="m78 28 10-5 8 5-9 6Z" fill="#4d514b"/>',
  };
  if (['monstera', 'herb'].includes(type)) return '<svg viewBox="0 0 120 96" aria-hidden="true">' + base + shapes.plant + '</svg>';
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

function defaultNPCs(house) {
  const sx = house.width / 12, sz = house.depth / 10;
  const list = [{ id: uid('npc'), name: 'Minh', x: -0.7 * sx, z: 1.4 * sz, rotation: -0.4, color: '#d07854', behavior: 'wander', speed: 1.2, floor: 0 }];
  if (house.floors >= 2) list.push({ id: uid('npc'), name: 'Lan', x: -2.6 * sx, z: 2.7 * sz, rotation: 0.6, color: '#5f8a86', behavior: 'wander', speed: 1.05, floor: 1 });
  return list;
}

document.querySelectorAll('[data-panel]').forEach(button => button.addEventListener('click', () => showPanel(button.dataset.panel)));
document.querySelectorAll('[data-inspector-tab]').forEach(button => button.addEventListener('click', () => showInspectorTab(button.dataset.inspectorTab)));
document.querySelectorAll('[data-category]').forEach(button => button.addEventListener('click', () => { category = button.dataset.category; document.querySelectorAll('[data-category]').forEach(b => b.classList.toggle('active', b === button)); renderLibrary(); }));
document.querySelectorAll('[data-mode]').forEach(button => button.addEventListener('click', () => setMode(button.dataset.mode)));
document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => button.dataset.view === 'inside' ? setMode('walk') : fitView(button.dataset.view)));
document.querySelectorAll('[data-weather]').forEach(button => button.addEventListener('click', () => {
  project.settings.weather = WEATHER_MODES[button.dataset.weather] ? button.dataset.weather : 'clear';
  updateWeather(0); syncUI(); commit();
}));
on('fit-view', 'click', () => fitView(view === 'top' ? 'top' : 'perspective'));
on('undo-button', 'click', () => applyHistory(history.undo()));
on('redo-button', 'click', () => applyHistory(history.redo()));
on('save-project', 'click', () => persist(true));
on('duplicate-object', 'click', duplicateSelected); on('delete-object', 'click', removeSelected);
['object-name', 'object-x', 'object-z', 'object-floor', 'object-rotation', 'object-width', 'object-depth', 'object-height', 'object-color'].forEach(id => on(id, 'change', editInspector));
on('npc-add', 'click', () => { if (mode !== 'npc') setMode('npc'); else activatePlacement('npc'); });
for (const [id, key] of Object.entries({ 'npc-name': 'name', 'npc-behavior': 'behavior', 'npc-color': 'color', 'npc-speed': 'speed' })) on(id, 'change', () => {
  const npc = selected?.kind === 'npc' ? getSelected() : null;
  if (npc) { npc[key] = key === 'speed' ? THREE.MathUtils.clamp(Number($(id).value) || 1.2, 0.3, 3) : $(id).value.slice(0, 64); if (key === 'color') redrawEntity(npc, 'npc'); commit(); }
});
for (const [id, key] of Object.entries({ 'toggle-grid': 'grid', 'toggle-shadows': 'shadows', 'toggle-npc': 'animateNPCs', 'snap-toggle': 'snap', 'toggle-plants': 'growPlants' })) on(id, 'change', () => {
  project.settings[key] = $(id).checked;
  if (key === 'grid') grid.visible = project.settings.grid && mode !== 'walk';
  if (key === 'shadows') renderer.shadowMap.enabled = project.settings.shadows;
  commit();
});
for (const id of ['toggle-cutaway', 'cutaway-toggle']) on(id, 'change', () => {
  project.settings.cutaway = $(id).checked;
  renderer.shadowMap.enabled = project.settings.shadows;
  refreshArchitecture();
  commit();
});
on('floor-select', 'change', () => { if (mode === 'walk') setMode('design'); setActiveFloor(Number($('floor-select').value)); });
on('time-slider', 'input', () => { project.settings.time = Number($('time-slider').value); updateWeather(0); });
on('time-slider', 'change', () => commit());
on('wind-slider', 'input', () => { project.settings.wind = Number($('wind-slider').value); updateWeather(0); });
on('wind-slider', 'change', () => commit());
on('water-plant', 'click', () => {
  const item = getSelected(); if (!item || selected?.kind !== 'furniture' || !isPlantType(item.type)) return;
  const next = waterPlant(item, 45);
  item.water = next.water;
  refreshPlantCare();
  const view = furnitureViews.get(item.id); if (view) updatePlantVisual(view, item, weather, elapsed, true);
  commit('Đã tưới nước cho ' + (item.name || 'cây') + '.');
});
on('apply-house', 'click', () => {
  const width = Number($('house-width').value), depth = Number($('house-depth').value), height = Number($('house-height').value);
  const floors = Math.round(Number($('house-floors')?.value || project.house.floors));
  const roofStyle = $('house-roof')?.value === 'flat' ? 'flat' : 'gable';
  if (![width, depth, height].every(Number.isFinite) || width < 6 || width > 24 || depth < 6 || depth > 24 || height < 2.2 || height > 4) {
    toast('Ngang/sâu từ 6–24 m, cao mỗi tầng từ 2,2–4 m.', true); return;
  }
  if (!(floors >= 1 && floors <= MAX_FLOORS)) { toast('Số tầng từ 1 đến 3.', true); return; }
  const footprintChanged = width !== project.house.width || depth !== project.house.depth;
  const removedItems = project.furniture.filter(item => floorOf(item) >= floors).length + project.npcs.filter(npc => floorOf(npc) >= floors).length;
  if (removedItems > 0 && !window.confirm('Giảm số tầng sẽ xóa đồ đạc và NPC ở các tầng trên. Tiếp tục?')) return;
  if (footprintChanged && !window.confirm('Đổi mặt bằng sẽ sắp xếp lại đồ đạc và NPC về nhà mẫu theo kích thước mới. Tiếp tục?')) return;
  cancelPlacement(); selected = null; keys.clear();
  const nextHouse = { width, depth, height, floors, roofStyle };
  const previousFinishes = project.floorFinishes;
  const defaults = defaultFloorFinishes(floors);
  project.house = nextHouse;
  project.floorFinishes = Array.from({ length: floors }, (_, f) => previousFinishes[f] || defaults[f]);
  if (footprintChanged) {
    project.furniture = defaultFurniture(nextHouse);
    project.npcs = defaultNPCs(nextHouse);
  } else if (removedItems > 0) {
    project.furniture = project.furniture.filter(item => floorOf(item) < floors);
    project.npcs = project.npcs.filter(npc => floorOf(npc) < floors);
  }
  project.settings.activeFloor = Math.min(activeFloor(), floors - 1);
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
  if (!width || !height) return;
  camera.aspect = width / height; camera.updateProjectionMatrix(); renderer.setSize(width, height);
}
new ResizeObserver(resize).observe(host);

refreshFloorSelects();
refreshWorld();
renderLibrary();
fitView();
resize();
updateWeather(0);

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05); elapsed += dt;
  weather = weatherState({ time: project.settings.time / 100, mode: project.settings.weather, wind: project.settings.wind });
  updateWeatherScene(dt);
  updatePlayer(dt);
  if (mode !== 'walk') controls.update();
  simulatePlants(dt);
  animatePlants();
  const playerFloor = player.floor;
  for (const npc of project.npcs) {
    const floor = floorOf(npc);
    const colliders = collidersByFloor[floor] || [];
    const bounds = architecture?.boundsByFloor?.[floor] || { minX: -6, maxX: 6, minZ: -5, maxZ: 5 };
    const context = {
      bounds, colliders, elapsed, worldVersion,
      player: mode === 'walk' && floor === playerFloor ? player : null,
    };
    const beingEdited = selected?.id === npc.id && mode !== 'walk';
    const moving = project.settings.animateNPCs && !beingEdited ? advanceNPC(npc, dt, context) : false;
    const group = npcViews.get(npc.id); if (!group) continue;
    group.position.set(npc.x, floorTop(project.house, floor), npc.z);
    group.rotation.y = npc.rotation || 0;
    updateNPCVisual(group, moving, elapsed);
  }
  plantCareTimer -= dt;
  if (plantCareTimer <= 0) { plantCareTimer = 0.35; const item = getSelected(); if (item && selected?.kind === 'furniture' && isPlantType(item.type)) refreshPlantCare(); }
  renderer.render(scene, camera);
});

// Read-only diagnostics used by the end-to-end verification scripts.
const diagnostics = {
  snapshot: () => structuredClone(project),
  stats: () => ({
    mode, view, activeFloor: activeFloor(), selected: selected ? { ...selected } : null,
    placing: activePlacement ? { type: activePlacement.type, floor: activePlacement.floor } : null,
    camera: camera.position.toArray(), player: { ...player },
    drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
    collisions: collidersByFloor.reduce((sum, list) => sum + list.length, 0),
    structure: architecture ? {
      floors: project.house.floors, roofStyle: project.house.roofStyle,
      hasRoof: archMeta.hasRoof, hasCeiling: archMeta.hasCeiling, visibleFloors: archMeta.visibleFloors,
      floorTops: archMeta.floorTops, stair: archMeta.stair, roofHeight: archMeta.roofHeight, totalHeight: archMeta.totalHeight,
    } : null,
    weather: {
      mode: weather.mode, modeName: weather.modeName, clock: weather.clock, daylight: weather.daylight,
      irradiance: weather.irradiance, temperatureC: weather.temperatureC, windSpeedMs: weather.windSpeedMs,
      gustMs: weather.gustMs, windPressurePa: weather.windPressurePa, beaufort: weather.beaufort,
      rainMmH: weather.rainMmH, rainIntensity: weather.rainIntensity, cloudCover: weather.cloudCover,
      rainVisible: rain.visible, starsVisible: stars.visible,
    },
    trees: architecture?.trees?.map(tree => ({ swayZ: tree.userData.tree.sway.rotation.z, height: tree.userData.tree.height })) || [],
    plants: project.furniture.filter(item => isPlantType(item.type)).map(item => ({ id: item.id, type: item.type, growth: item.growth, water: item.water, health: item.health, floor: item.floor })),
    floorFinishes: structuredClone(project.floorFinishes),
  }),
  screenPoint: (x, y, z) => {
    const p = new THREE.Vector3(x, y, z).project(camera), r = renderer.domElement.getBoundingClientRect();
    return { x: r.left + (p.x + 1) * r.width / 2, y: r.top + (1 - p.y) * r.height / 2 };
  },
  floorTop: floor => floorTop(project.house, floor),
};
window.__HTK__ = diagnostics;
window.__NEST__ = diagnostics;
