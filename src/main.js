import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildArchitecture } from './architecture.js';
import { CATALOG, createFurniture, defaultFurniture } from './furniture.js';
import { createNPCVisual, updateNPCVisual, advanceNPC, isPositionWalkable } from './npc.js';
import {
  STORAGE_KEY, LEGACY_STORAGE_KEYS, uid, makeDefaultProject, normalizeProject, defaultFloor,
  regenerateRooms, insertFloor, duplicateFloor, removeFloor, relinkElevations, clampIndoorItemsToFloor,
  footprint, intersects, SnapshotHistory, MAX_FURNITURE, MAX_NPCS,
} from './project.js';
import {
  FLOOR_FINISHES, CEILING_MATERIALS, ROOF_STYLES, PLAN_TEMPLATES, WINDOW_PATTERNS, SOIL_TYPES,
  FLOOR_NAMES, MAX_FLOORS, floorName, floorBounds, interiorBounds, siteBounds, playerBounds, floorArea,
  resolveSurface, surfacesAt, floorAtHeight, deckRect, siteGroundTop, stairLayoutForPair, stairFootprint, stairWellForFloor,
  roofMetrics, totalBuildingHeight, buildingBounds, EYE_HEIGHT, STEP_UP, clamp,
} from './building.js';
import { weatherState, WEATHER_MODES, SEASONS, windLoadN, projectedFacadeWidth } from './weather.js';
import { PLANT_SPECIES, isPlantType, isOutdoorPlantType, stepPlant, waterPlant, updatePlantVisual, plantSwayAngle, plantLight } from './plants.js';
import { createHydroState, stepHydro, drainageReport } from './hydro.js';
import { validateProject, structuralEstimate, STATUS_LABELS } from './validation.js';
import './style.css';

const $ = id => document.getElementById(id);
const on = (id, event, fn) => $(id)?.addEventListener(event, fn);
const host = $('scene-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color('#eae8df');
scene.fog = new THREE.Fog('#eae8df', 34, 120);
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

const camera = new THREE.PerspectiveCamera(43, 1, 0.05, 320);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.085;
controls.minDistance = 3;
controls.maxDistance = 110;
controls.maxPolarAngle = Math.PI / 2 - 0.035;
controls.target.set(0, 3, 0);
camera.position.set(18, 20, 24);
controls.update();

const hemi = new THREE.HemisphereLight('#fff5df', '#8c9687', 2.4);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#ffe6c9', 4);
sun.position.set(-8, 20, 8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -34; sun.shadow.camera.right = 34;
sun.shadow.camera.top = 34; sun.shadow.camera.bottom = -34;
sun.shadow.camera.far = 160; sun.shadow.bias = -0.00015; sun.shadow.normalBias = 0.035;
sun.shadow.radius = 3;
scene.add(sun);
const lightningLight = new THREE.PointLight('#dfe9ff', 0, 80, 1.4);
lightningLight.position.set(6, 24, 6);
scene.add(lightningLight);

const groundMat = new THREE.MeshStandardMaterial({ color: '#dfe0d4', roughness: 1 });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), groundMat);
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.25; ground.receiveShadow = true; scene.add(ground);
const lawnMat = new THREE.MeshStandardMaterial({ color: '#aab996', roughness: 1 });
const lawn = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), lawnMat);
lawn.rotation.x = -Math.PI / 2; lawn.receiveShadow = true; scene.add(lawn);
let lawnTexture;
{
  const size = 128, data = new Uint8Array(size * size * 4);
  const hash = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const n = hash(x, y), stripe = 0.975 + 0.025 * Math.sin(x * 0.35 + Math.floor(y / 6) * 1.1);
    const value = clamp(Math.round(255 * (0.9 + n * 0.1) * stripe), 0, 255);
    const index = (y * size + x) * 4;
    data[index] = value; data[index + 1] = value; data[index + 2] = value; data[index + 3] = 255;
  }
  lawnTexture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  lawnTexture.wrapS = lawnTexture.wrapT = THREE.RepeatWrapping;
  lawnTexture.colorSpace = THREE.SRGBColorSpace; lawnTexture.generateMipmaps = true; lawnTexture.needsUpdate = true;
  lawnMat.map = lawnTexture;
}
const grid = new THREE.GridHelper(70, 70, '#b7b8aa', '#cdcec1');
grid.position.y = 0.085; grid.material.transparent = true; grid.material.opacity = 0.26; grid.material.depthWrite = false; scene.add(grid);

const furnitureRoot = new THREE.Group(), npcRoot = new THREE.Group(), selectionRoot = new THREE.Group();
scene.add(furnitureRoot, npcRoot, selectionRoot);
const furnitureViews = new Map(), npcViews = new Map();

// weather visuals
const RAIN_COUNT = 1800;
const rainPositions = new Float32Array(RAIN_COUNT * 6);
const rainDrops = [];
for (let i = 0; i < RAIN_COUNT; i++) rainDrops.push({ x: (Math.random() - 0.5) * 52, y: Math.random() * 26 - 0.5, z: (Math.random() - 0.5) * 46 + 2, speed: 0.85 + Math.random() * 0.3 });
const rainGeo = new THREE.BufferGeometry();
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
const rainMat = new THREE.LineBasicMaterial({ color: '#b4c9db', transparent: true, opacity: 0, depthWrite: false });
const rain = new THREE.LineSegments(rainGeo, rainMat);
rain.frustumCulled = false; rain.visible = false; scene.add(rain);

const clouds = [];
{
  const width = 256, height = 128;
  const data = new Uint8Array(width * height * 4);
  const blobs = [[0.5, 0.55, 0.28, 0.24], [0.32, 0.62, 0.2, 0.17], [0.68, 0.6, 0.22, 0.18], [0.42, 0.42, 0.18, 0.17], [0.6, 0.44, 0.17, 0.16], [0.22, 0.68, 0.14, 0.12], [0.8, 0.68, 0.14, 0.12]];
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
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace; texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearFilter; texture.needsUpdate = true;
  const cloudMat = new THREE.SpriteMaterial({ map: texture, transparent: true, opacity: 0.55, depthWrite: false, fog: false, color: '#ffffff' });
  clouds.material = cloudMat;
  const cloudWhite = new THREE.Color('#ffffff'), cloudDark = new THREE.Color('#5f6b79');
  clouds.white = cloudWhite; clouds.dark = cloudDark;
  for (let i = 0; i < 14; i++) {
    const sprite = new THREE.Sprite(cloudMat);
    const angle = (i / 14) * Math.PI * 2 + 0.4;
    const radius = 53 + (i % 3) * 12;
    sprite.position.set(Math.cos(angle) * radius, 27 + (i % 4) * 4, Math.sin(angle) * radius - 12);
    const size = 18 + (i % 4) * 5;
    sprite.scale.set(size, size * 0.44, 1);
    sprite.userData = { speed: 0.7 + (i % 5) * 0.12 };
    sprite.visible = false;
    scene.add(sprite);
    clouds.push(sprite);
  }
}
const starPositions = new Float32Array(260 * 3);
for (let i = 0; i < 260; i++) {
  const theta = Math.random() * Math.PI * 2, phi = Math.random() * Math.PI * 0.42;
  const radius = 110;
  starPositions[i * 3] = Math.cos(theta) * Math.sin(phi) * radius;
  starPositions[i * 3 + 1] = Math.cos(phi) * radius + 10;
  starPositions[i * 3 + 2] = Math.sin(theta) * Math.sin(phi) * radius;
}
const starGeo = new THREE.BufferGeometry();
starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
const starMat = new THREE.PointsMaterial({ color: '#fff4da', size: 0.42, transparent: true, opacity: 0, depthWrite: false });
const stars = new THREE.Points(starGeo, starMat);
stars.visible = false; stars.frustumCulled = false; scene.add(stars);

const puddleRoot = new THREE.Group();
scene.add(puddleRoot);
const puddleMat = new THREE.MeshStandardMaterial({ color: '#7f9aa8', roughness: 0.18, metalness: 0.05, transparent: true, opacity: 0.36, depthWrite: false });
const puddles = [];
for (let i = 0; i < 8; i++) {
  const puddle = new THREE.Mesh(new THREE.CircleGeometry(1, 22), puddleMat);
  puddle.rotation.x = -Math.PI / 2;
  puddle.scale.set(1, 0.6, 1);
  puddle.visible = false;
  puddleRoot.add(puddle);
  puddles.push(puddle);
}

let project, history, architecture, archMeta;
let collidersByFloor = [], playerCollidersByFloor = [], outdoorColliders = [], worldVersion = 0;
let weather = weatherState();
let hydroState = createHydroState();
let hydroRates = {};
let hydroAccumulator = 0;
let activePlacement = null, ghost = null, ghostValid = false, mode = 'design', selected = null, view = 'perspective';
let drag = null, pointerDown = null, cursorWorld = null, category = 'all', toastTimer, saveTimer, elapsed = 0, autoSaveFailed = false;
let wetness = 0, lightning = 0, lightningTimer = 3, hudTimer = 0, plantCareTimer = 0, plantPersistTimer = 0, validationCache = null;
const keys = new Set();
const clock = new THREE.Clock();
const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const player = { x: 0, z: 0, y: 0, yaw: 0, pitch: -0.05, floor: 0 };

try {
  let saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) for (const key of LEGACY_STORAGE_KEYS) { saved = localStorage.getItem(key); if (saved) break; }
  project = saved ? normalizeProject(JSON.parse(saved), CATALOG) : makeDefaultProject(defaultFurniture);
} catch { project = makeDefaultProject(defaultFurniture); }
history = new SnapshotHistory(project);
hydroState = createHydroState({ soilMoisture: project.site.soilMoisture || 0.28 });

const activeFloorIndex = () => clamp(Math.round(project.settings.activeFloor || 0), 0, project.floors.length - 1);
const activeFloor = () => project.floors[activeFloorIndex()];
const floorOf = item => clamp(Math.round(Number(item.floor) || 0), 0, project.floors.length - 1);
const entityLevel = item => item.outdoor ? siteGroundTop(project.site) : project.floors[floorOf(item)].elevation;
const isOutdoor = item => Boolean(item.outdoor);

function toast(message, error = false) {
  const el = $('toast'); if (!el) return;
  el.textContent = message; el.classList.add('visible'); el.classList.toggle('error', error);
  el.setAttribute('role', error ? 'alert' : 'status');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('visible'), 3600);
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
  group.position.set(item.x, entityLevel(item), item.z);
  group.rotation.y = item.rotation || 0;
  group.userData.floor = isOutdoor(item) ? -1 : floorOf(item);
  tag(group, item.id, 'furniture'); furnitureRoot.add(group); furnitureViews.set(item.id, group);
  return group;
}
function npcView(npc) {
  const group = createNPCVisual(npc);
  group.position.set(npc.x, project.floors[floorOf(npc)].elevation, npc.z);
  group.rotation.y = npc.rotation || 0;
  group.userData.floor = floorOf(npc);
  tag(group, npc.id, 'npc'); npcRoot.add(group); npcViews.set(npc.id, group);
  return group;
}
function rebuildColliders() {
  const floors = project.floors;
  collidersByFloor = Array.from({ length: floors.length }, (_, f) => [...(architecture.collidersByFloor?.[f] || [])]);
  playerCollidersByFloor = Array.from({ length: floors.length }, (_, f) => [...(architecture.playerCollidersByFloor?.[f] || [])]);
  outdoorColliders = [];
  for (const item of project.furniture) {
    if (item.outdoor) {
      const species = PLANT_SPECIES[item.type];
      if (species?.collidable !== false) outdoorColliders.push({ ...footprint(item), id: item.id });
      continue;
    }
    if (item.height <= 0.12 || item.type === 'rug') continue;
    const f = floorOf(item);
    const box = { ...footprint(item), id: item.id };
    collidersByFloor[f].push(box);
    playerCollidersByFloor[f].push(box);
  }
  worldVersion++;
}
function visibleFloor(f) {
  if (project.settings.isolateFloor) return f === activeFloorIndex();
  if (project.settings.section === 'floor') return f <= activeFloorIndex();
  return true;
}
function applyVisibility() {
  const isolate = project.settings.isolateFloor;
  furnitureViews.forEach(view => {
    const id = view.userData.entityID;
    const item = project.furniture.find(entry => entry.id === id);
    if (!item) return;
    if (item.outdoor) view.visible = !isolate;
    else view.visible = visibleFloor(floorOf(item));
  });
  npcViews.forEach(view => {
    const id = view.userData.entityID;
    const npc = project.npcs.find(entry => entry.id === id);
    if (npc) view.visible = visibleFloor(floorOf(npc));
  });
}
function architectureOptions() {
  return {
    site: project.site,
    building: project.building,
    floors: project.floors,
    activeFloor: activeFloorIndex(),
    section: mode === 'walk' ? 'none' : project.settings.section,
    isolateFloor: mode === 'walk' ? false : project.settings.isolateFloor,
    showRoof: project.settings.showRoof,
    showCeilings: project.settings.showCeilings,
    showSlabs: project.settings.showSlabs,
    showWalls: project.settings.showWalls,
    showStructure: project.settings.showStructure,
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
  scheduleValidation();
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
  updateSiteVisuals();
  grid.visible = project.settings.grid && mode !== 'walk';
  renderer.shadowMap.enabled = project.settings.shadows;
  if (mode === 'walk') { findSpawn(); camera.position.set(player.x, player.y + EYE_HEIGHT, player.z); }
  updateWeather(0);
  syncUI();
  updateSelection();
  refreshInspector();
  scheduleValidation();
}
function updateSiteVisuals() {
  lawn.scale.set(project.site.width, project.site.depth, 1);
  lawn.position.set(0, siteGroundTop(project.site) - 0.004, 0.6);
  if (lawnTexture) lawnTexture.repeat.set(project.site.width / 3.8, project.site.depth / 3.8);
  lawnMat.color.set('#aab996');
  const count = Math.max(8, Math.ceil((project.site.width * project.site.depth) / 90));
  while (puddles.length < count) {
    const puddle = new THREE.Mesh(new THREE.CircleGeometry(1, 22), puddleMat);
    puddle.rotation.x = -Math.PI / 2; puddle.scale.set(1, 0.6, 1); puddle.visible = false;
    puddleRoot.add(puddle); puddles.push(puddle);
  }
}
function persist(showToast = false) {
  try {
    project.site.soilMoisture = hydroState.soilMoisture;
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
function schedulePersist() { clearTimeout(saveTimer); saveTimer = setTimeout(() => persist(), 450); }
function commit(message, { record = true } = {}) {
  if (record) history.push(project);
  syncUI(); updateSelection(); schedulePersist();
  if ($('status-label')) $('status-label').textContent = 'Đang lưu…';
  if (message) toast(message);
  scheduleValidation();
}
function resetHydroForProject() {
  hydroState = createHydroState({ soilMoisture: project.site.soilMoisture ?? 0.28 });
  hydroRates = {}; hydroAccumulator = 0;
}
function applyHistory(next) {
  if (!next) return;
  project = next; selected = null; cancelPlacement(); resetHydroForProject(); refreshWorld(); persist();
}
function getSelected() {
  if (!selected) return null;
  return (selected.kind === 'npc' ? project.npcs : project.furniture).find(item => item.id === selected.id) || null;
}
function selectEntity(id, kind, show = true) {
  selected = id ? { id, kind } : null;
  updateSelection(); refreshInspector();
  if (id && show) showInspectorTab('properties');
}
function updateSelection() {
  [...selectionRoot.children].forEach(dispose);
  const item = getSelected(); if (!item) return;
  const width = selected.kind === 'npc' ? 0.72 : item.width + 0.12;
  const depth = selected.kind === 'npc' ? 0.72 : item.depth + 0.12;
  const points = [
    new THREE.Vector3(-width / 2, 0, -depth / 2), new THREE.Vector3(width / 2, 0, -depth / 2),
    new THREE.Vector3(width / 2, 0, depth / 2), new THREE.Vector3(-width / 2, 0, depth / 2),
  ];
  const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: '#dc693f', depthTest: false }));
  line.position.set(item.x, entityLevel(item) + 0.03, item.z);
  line.rotation.y = item.rotation || 0;
  line.renderOrder = 10; selectionRoot.add(line);
  for (const point of points) {
    const dot = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.035, 0.095), new THREE.MeshBasicMaterial({ color: '#fff9ed', depthTest: false }));
    dot.position.copy(point); line.add(dot);
  }
}
function floorOptionsHtml(selectedValue) {
  return project.floors.map((floor, index) => `<option value="${index}" ${index === selectedValue ? 'selected' : ''}>${escapeHtml(floor.name)}</option>`).join('');
}
function escapeHtml(value) { return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])); }

function refreshFloorSelects() {
  const floorSelect = $('floor-select');
  if (floorSelect) {
    floorSelect.innerHTML = floorOptionsHtml(mode === 'walk' ? player.floor : activeFloorIndex());
    floorSelect.disabled = mode === 'walk';
  }
  const objectFloor = $('object-floor');
  if (objectFloor) {
    const item = getSelected();
    if (item?.outdoor) {
      objectFloor.innerHTML = '<option value="-1">Sân vườn</option>';
      objectFloor.value = '-1'; objectFloor.disabled = true;
    } else {
      objectFloor.innerHTML = floorOptionsHtml(item ? floorOf(item) : activeFloorIndex());
      objectFloor.value = String(item ? floorOf(item) : activeFloorIndex());
      objectFloor.disabled = !item || selected?.kind === 'npc' && false;
    }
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
  const species = PLANT_SPECIES[item.type];
  if ($('plant-species')) $('plant-species').textContent = species ? `${species.name} · vùng rễ ${species.rootRadius.toFixed(2)} m · tán ${species.canopyRadius.toFixed(2)} m` : '';
}
function refreshInspector() {
  const item = getSelected();
  const title = item ? item.name || CATALOG.find(entry => entry.type === item.type)?.name || 'NPC' : 'Chưa chọn đối tượng';
  if ($('selected-name')) $('selected-name').textContent = title;
  if ($('inspector-fields')) $('inspector-fields').hidden = !item;
  $('inspector')?.classList.toggle('has-selection', !!item);
  if (!item) { refreshPlantCare(); return; }
  refreshFloorSelects();
  const values = {
    'object-name': title, 'object-x': item.x.toFixed(2), 'object-z': item.z.toFixed(2),
    'object-rotation': Math.round((item.rotation || 0) * 180 / Math.PI),
    'object-width': item.width || 0.55, 'object-depth': item.depth || 0.45, 'object-height': item.height || 1.75,
    'object-color': item.color || '#d07854',
  };
  Object.entries(values).forEach(([id, value]) => { if ($(id)) $(id).value = value; });
  if ($('object-floor')) $('object-floor').value = item.outdoor ? '-1' : String(floorOf(item));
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
  if ($('floor-count')) $('floor-count').textContent = project.floors.length;
  if ($('undo-button')) $('undo-button').disabled = !history.canUndo;
  if ($('redo-button')) $('redo-button').disabled = !history.canRedo;
  const floor = activeFloor();
  if (floor) {
    setValue('floor-name', floor.name);
    setValue('floor-width', floor.width);
    setValue('floor-depth', floor.depth);
    setValue('floor-elevation', floor.elevation);
    setValue('floor-slab', floor.slabThickness);
    setValue('floor-wall-height', floor.wallHeight);
    setValue('floor-wall-thickness', floor.wallThickness);
    setValue('floor-wall-color', floor.wallColor);
    setValue('floor-plan', floor.plan);
    setValue('floor-window-pattern', floor.windowPattern);
    setChecked('floor-balcony', floor.balcony);
    setValue('floor-finish-material', floor.floorFinish.material);
    setValue('floor-finish-color', floor.floorFinish.color);
    setChecked('floor-ceiling-enabled', floor.ceiling.enabled);
    setValue('floor-ceiling-material', floor.ceiling.material);
    setValue('floor-ceiling-color', floor.ceiling.color);
    if ($('floor-summary')) $('floor-summary').textContent = `${floorArea(floor).toFixed(1)} m² · cao độ ${floor.elevation.toFixed(2)} m`;
    if ($('floor-room-list')) $('floor-room-list').innerHTML = floor.rooms.map(room => `<span>${escapeHtml(room.name)}</span>`).join('');
  }
  const roof = project.building.roof;
  setValue('roof-style', roof.style); setValue('roof-pitch', roof.pitchDeg); setValue('roof-overhang', roof.overhang);
  setValue('roof-color', roof.color); setValue('gutter-capacity', roof.gutter.capacityLps);
  setValue('gutter-downpipes', roof.gutter.downpipes); setValue('gutter-blockage', roof.gutter.blockagePercent);
  const foundation = project.building.foundation, structure = project.building.structure;
  setValue('foundation-thickness', foundation.slabThickness); setValue('footing-width', foundation.footingWidth); setValue('footing-depth', foundation.footingDepth);
  setValue('structure-live-load', structure.liveLoadKPa); setValue('structure-column-size', structure.columnSize);
  setValue('site-width', project.site.width); setValue('site-depth', project.site.depth);
  setValue('site-orientation', project.site.orientation); setValue('site-soil', project.site.soil); setValue('site-ground', project.site.groundElevation);
  setValue('section-mode', project.settings.section); setChecked('isolate-floor', project.settings.isolateFloor);
  setChecked('toggle-roof', project.settings.showRoof); setChecked('toggle-ceilings', project.settings.showCeilings); setChecked('toggle-slabs', project.settings.showSlabs);
  setChecked('toggle-walls', project.settings.showWalls); setChecked('toggle-structure', project.settings.showStructure);
  setChecked('toggle-grid', project.settings.grid); setChecked('toggle-cutaway', project.settings.section === 'floor'); setChecked('cutaway-toggle', project.settings.section === 'floor');
  setChecked('toggle-shadows', project.settings.shadows); setChecked('toggle-npc', project.settings.animateNPCs); setChecked('snap-toggle', project.settings.snap); setChecked('toggle-plants', project.settings.growPlants);
  setValue('time-slider', project.settings.time); setValue('season-select', project.settings.season);
  setValue('wind-slider', project.settings.wind); setValue('wind-direction-slider', project.settings.windDirectionDeg);
  document.querySelectorAll('[data-weather]').forEach(button => button.classList.toggle('active', button.dataset.weather === project.settings.weather));
  document.querySelectorAll('[data-mode]').forEach(button => { const active = button.dataset.mode === mode; button.classList.toggle('active', active); button.setAttribute('aria-pressed', active); });
  document.querySelectorAll('[data-view]').forEach(button => { const active = button.dataset.view === view; button.classList.toggle('active', active); button.setAttribute('aria-pressed', active); });
  if ($('walk-help')) $('walk-help').hidden = mode !== 'walk';
  if ($('walk-floor')) $('walk-floor').textContent = floorName(player.floor);
  refreshFloorSelects();
  renderFloorTree();
  refreshInspector();
  refreshWeatherHud();
}
function setValue(id, value) { const el = $(id); if (el && document.activeElement !== el) el.value = value; }
function setChecked(id, value) { const el = $(id); if (el) el.checked = Boolean(value); }
function renderFloorTree() {
  const tree = $('floor-tree'); if (!tree) return;
  tree.replaceChildren();
  [...project.floors].reverse().forEach(floor => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'floor-row' + (floor.level === activeFloorIndex() ? ' active' : '');
    button.dataset.floor = floor.level;
    button.innerHTML = `<span class="floor-level">${floor.level === 0 ? 'G' : floor.level}</span><span class="floor-copy"><strong>${escapeHtml(floor.name)}</strong><small>${floor.width.toFixed(1)} × ${floor.depth.toFixed(1)} m · ${floor.elevation.toFixed(2)} m · ${floor.plan === 'rooms' ? 'nhiều phòng' : floor.plan === 'studio' ? 'studio' : 'mở'}</small></span><span class="floor-area">${floorArea(floor).toFixed(0)} m²</span>`;
    button.addEventListener('click', () => setActiveFloor(floor.level));
    tree.append(button);
  });
}
function showPanel(panel) {
  document.querySelectorAll('[data-panel]').forEach(el => el.classList.toggle('active', el.dataset.panel === panel));
  for (const name of ['furniture', 'npc', 'house', 'validate']) { const el = $('panel-' + name); if (el) el.hidden = name !== panel; }
  showInspectorTab('library');
}
function showInspectorTab(tab) {
  document.querySelectorAll('[data-inspector-tab]').forEach(button => button.classList.toggle('active', button.dataset.inspectorTab === tab));
  if ($('library-content')) $('library-content').hidden = tab !== 'library';
  if ($('properties-content')) $('properties-content').hidden = tab !== 'properties';
}

/* ---------- weather, drainage, validation ---------- */
function updateWeather(immediate = 0) {
  weather = weatherState({
    time: project.settings.time / 100,
    mode: project.settings.weather,
    wind: project.settings.wind,
    windDirectionDeg: project.settings.windDirectionDeg,
    season: project.settings.season,
    orientation: project.site.orientation,
  });
  if (immediate === 0) { hudTimer = 0; updateWeatherScene(0); }
}
function refreshWeatherHud() {
  const w = weather;
  if ($('time-label')) $('time-label').textContent = w.clock;
  if ($('wind-label')) $('wind-label').textContent = `${w.windSpeedMs.toFixed(1)} m/s · cấp ${w.beaufort.level}`;
  if ($('wind-direction-label')) $('wind-direction-label').textContent = `${w.windDirectionDeg.toFixed(0)}° ${w.windDirectionName}`;
  const badge = $('scene-weather');
  if (badge) badge.textContent = `${w.modeName.toUpperCase()} · ${w.temperatureC.toFixed(1)}°C · ${w.windSpeedMs.toFixed(1)} M/S · ${w.windDirectionName.toUpperCase()}`;
  const readout = $('weather-readout');
  if (readout) {
    readout.innerHTML =
      `<span>Nhiệt độ <b>${w.temperatureC.toFixed(1)}°C</b></span>` +
      `<span>Độ ẩm <b>${w.humidity.toFixed(0)}%</b></span>` +
      `<span>Gió <b>${w.windSpeedMs.toFixed(1)} m/s · cấp ${w.beaufort.level}</b></span>` +
      `<span>Hướng gió <b>${w.windDirectionName}</b></span>` +
      `<span>Bức xạ <b>${Math.round(w.irradiance)} W/m²</b></span>` +
      `<span>Mưa <b>${w.rainMmH} mm/h</b></span>` +
      `<span>Mặt trời <b>${w.sunElevationDeg.toFixed(0)}°</b></span>` +
      `<span>Mùa <b>${w.seasonName}</b></span>`;
  }
  const drainage = $('drainage-readout');
  if (drainage) {
    const rates = hydroRates || {};
    drainage.innerHTML =
      `<span>Mái thu <b>${(rates.roofFlowLps || 0).toFixed(2)} L/s</b></span>` +
      `<span>Máng xối <b>${(rates.gutterCapacityLps || 0).toFixed(2)} L/s</b></span>` +
      `<span>Tràn máng <b>${(rates.gutterOverflowLps || 0).toFixed(2)} L/s</b></span>` +
      `<span>Thấm <b>${(rates.infiltrationLps || 0).toFixed(2)} L/s</b></span>` +
      `<span>Đọng nước <b>${(rates.puddleLiters || 0).toFixed(1)} L</b></span>` +
      `<span>Độ ẩm đất <b>${(rates.soilMoisturePercent || (project.site.soilMoisture * 100) || 0).toFixed(0)}%</b></span>`;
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
      lightningLight.position.set((Math.random() - 0.5) * 45, 18 + Math.random() * 9, (Math.random() - 0.4) * 34);
    }
  }
  lightning *= Math.exp(-dt * 9);
  const flash = lightning > 0.02 ? lightning : 0;
  if (flash > 0) sky.lerp(new THREE.Color('#e8f0ff'), flash * 0.28);
  scene.background.copy(sky); scene.fog.color.copy(sky);
  scene.fog.near = 34 - w.rainIntensity * 16;
  scene.fog.far = 125 - w.rainIntensity * 55 - w.cloudCover * 12;
  if (day > 0.001) {
    const dir = w.sunDirection;
    sun.position.set(dir.x * 48, Math.max(6, dir.y * 48), dir.z * 48);
    sun.color.set(w.sunElevationDeg < 16 ? '#ffb377' : w.cloudCover > 0.7 ? '#e3e8ee' : '#ffe9cf');
    sun.intensity = 0.35 + w.irradiance / 1000 * 4.0;
  } else {
    sun.position.set(-14, 30, -16);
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
  clouds.material.color.copy(clouds.white).lerp(clouds.dark, clamp(w.cloudCover * 1.05, 0, 1)).multiplyScalar(0.6 + day * 0.45);
  const windVector = w.windDirectionVector;
  clouds.forEach((cloud, index) => {
    cloud.visible = w.cloudCover * clouds.length > index + 0.4;
    if (!cloud.visible || dt <= 0) return;
    cloud.position.x += windVector.x * w.windSpeedMs * 0.32 * dt * cloud.userData.speed;
    cloud.position.z += windVector.z * w.windSpeedMs * 0.32 * dt * cloud.userData.speed;
    if (cloud.position.x > 78) cloud.position.x = -78;
    if (cloud.position.x < -78) cloud.position.x = 78;
    if (cloud.position.z > 50) cloud.position.z = -60;
    if (cloud.position.z < -60) cloud.position.z = 50;
  });
  rain.visible = w.rainIntensity > 0.01;
  rainMat.opacity = w.rainIntensity * 0.5;
  if (rain.visible && dt > 0) {
    const dropSpeed = 9.5;
    const windX = windVector.x * w.windSpeedMs * 0.55;
    const windZ = windVector.z * w.windSpeedMs * 0.55;
    const length = 0.16 + w.rainIntensity * 0.3;
    const vx = windX / dropSpeed, vz = windZ / dropSpeed;
    for (let i = 0; i < RAIN_COUNT; i++) {
      const drop = rainDrops[i];
      drop.x += windX * dt; drop.z += windZ * dt; drop.y -= dropSpeed * drop.speed * dt;
      if (drop.y < -0.12) { drop.y += 26; drop.x = (Math.random() - 0.5) * 52; drop.z = (Math.random() - 0.5) * 46 + 2; }
      if (drop.x > 26) drop.x -= 52; if (drop.x < -26) drop.x += 52;
      if (drop.z > 26) drop.z -= 46; if (drop.z < -22) drop.z += 46;
      const offset = i * 6;
      rainPositions[offset] = drop.x; rainPositions[offset + 1] = drop.y; rainPositions[offset + 2] = drop.z;
      rainPositions[offset + 3] = drop.x - vx * length; rainPositions[offset + 4] = drop.y + length; rainPositions[offset + 5] = drop.z - vz * length;
    }
    rainGeo.attributes.position.needsUpdate = true;
  }
  wetness += (w.rainIntensity - wetness) * Math.min(1, dt * 0.5);
  lawnMat.color.set('#aab996').lerp(new THREE.Color('#869773'), wetness * 0.85);
  lawnMat.roughness = 1 - wetness * 0.5;
  groundMat.color.set('#dfe0d4').lerp(new THREE.Color('#b9bcad'), wetness * 0.8);
  groundMat.roughness = 1 - wetness * 0.45;
  hudTimer -= dt;
  if (hudTimer <= 0) { hudTimer = 0.18; refreshWeatherHud(); updatePuddles(); }
}
function updatePuddles() {
  const liters = hydroRates.puddleLiters || 0;
  puddles.forEach((puddle, index) => {
    puddle.visible = liters > 4 && wetness > 0.15;
    if (!puddle.visible) return;
    const angle = index * 2.39996 + 0.4;
    const radius = Math.min(project.site.width, project.site.depth) * (0.28 + (index % 3) * 0.1);
    puddle.position.set(Math.cos(angle) * radius, siteGroundTop(project.site) + 0.004, Math.sin(angle) * radius * 0.75 + 0.7);
    const scale = clamp(Math.sqrt(liters / 25 + 0.2) * (0.35 + (index % 3) * 0.1), 0.2, 1.8);
    puddle.scale.set(scale, scale * 0.62, 1);
  });
  puddleMat.opacity = clamp(0.16 + Math.min(0.35, liters / 200), 0.16, 0.5);
}
function stepWaterSimulation(dt) {
  hydroAccumulator += dt;
  if (hydroAccumulator < 0.2) return;
  const step = Math.min(hydroAccumulator, 1);
  hydroAccumulator = 0;
  const top = project.floors.at(-1);
  const roofArea = roofMetrics(top, project.building.roof).collectionArea;
  const bounds = buildingBounds(project.floors);
  const footprintArea = (bounds.maxX - bounds.minX) * (bounds.maxZ - bounds.minZ);
  const siteArea = project.site.width * project.site.depth;
  const deckArea = deckRect(project.floors[0]).width * 2.4;
  const perviousArea = Math.max(0, siteArea - footprintArea - deckArea);
  const imperviousArea = Math.max(0, footprintArea + deckArea);
  const result = stepHydro(hydroState, {
    rainMmH: weather.rainMmH, roofArea, perviousArea, imperviousArea,
    soil: project.site.soil, gutter: project.building.roof.gutter,
  }, step);
  hydroState = result.state;
  hydroRates = result.rates;
}
function simulatePlants(dt) {
  if (!project.settings.growPlants) return;
  for (const item of project.furniture) {
    if (!isPlantType(item.type)) continue;
    const outdoor = Boolean(item.outdoor);
    const env = {
      irradiance: weather.irradiance, temperatureC: weather.temperatureC,
      windSpeedMs: weather.windSpeedMs, rainMmH: outdoor ? weather.rainMmH : 0, indoor: !outdoor,
    };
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
    if (item) updatePlantVisual(view, item, weather, elapsed, !item.outdoor);
  }
}
function scheduleValidation() {
  validationCache = null;
  clearTimeout(scheduleValidation.timer);
  scheduleValidation.timer = setTimeout(() => renderValidation(), 220);
}
function runValidation() {
  if (!validationCache) validationCache = validateProject(project);
  return validationCache;
}
function renderValidation() {
  const result = runValidation();
  const summary = $('validation-summary'); const list = $('validation-list');
  if (!summary || !list) return;
  summary.innerHTML = Object.entries(result.summary).map(([status, count]) =>
    `<span class="validation-chip ${status.toLowerCase()}"><b>${count}</b> ${STATUS_LABELS[status]}</span>`).join('');
  list.replaceChildren();
  const groups = { geometry: 'Hình học & kiến trúc', connectivity: 'Liên kết đứng', structure: 'Kết cấu sơ bộ', environment: 'Môi trường & cây trồng' };
  for (const [category, label] of Object.entries(groups)) {
    const entries = result.checks.filter(entry => entry.category === category);
    if (!entries.length) continue;
    const group = document.createElement('div'); group.className = 'validation-group';
    group.innerHTML = `<h3>${label}</h3>`;
    for (const entry of entries) {
      const item = document.createElement('div');
      item.className = 'validation-item ' + entry.status.toLowerCase();
      item.innerHTML = `<div class="validation-item-head"><span class="validation-dot"></span><strong>${escapeHtml(entry.label)}</strong><span class="validation-status">${STATUS_LABELS[entry.status]}</span></div>` +
        `<div class="validation-values"><span>Đo: ${escapeHtml(String(entry.measured))}</span><span>Kỳ vọng: ${escapeHtml(String(entry.expected))}</span><span>Dung sai: ${escapeHtml(String(entry.tolerance))}</span></div>` +
        `<p>${escapeHtml(entry.explanation)}</p>`;
      group.append(item);
    }
    list.append(group);
  }
  const note = document.createElement('p');
  note.className = 'validation-note';
  note.textContent = 'Kết quả kiểm tra là ước tính sơ bộ từ mô hình hình học, không thay thế hồ sơ kỹ sư kết cấu hoặc cấp phép xây dựng. Mô hình nước là mô hình gộp (bucket model), không phải CFD.';
  list.append(note);
}
function refreshDrainageReport() { updatePuddles(); refreshWeatherHud(); }

/* ---------- placement & editing ---------- */
function canPlaceIndoor(item, ignoredID = null, kind = 'furniture') {
  const floorIndex = floorOf(item);
  const floor = project.floors[floorIndex];
  if (!floor) return false;
  if (kind === 'npc') {
    return isPositionWalkable(item.x, item.z, collidersByFloor[floorIndex], 0.25, interiorBounds(floor));
  }
  const box = footprint(item, 0.015);
  const bounds = interiorBounds(floor);
  if (box.minX < bounds.minX || box.maxX > bounds.maxX || box.minZ < bounds.minZ || box.maxZ > bounds.maxZ) return false;
  if (architecture.collidersByFloor[floorIndex].some(wall => intersects(box, wall))) return false;
  if (item.type === 'rug') return true;
  return !project.furniture.some(other => other.id !== ignoredID && !other.outdoor && floorOf(other) === floorIndex && other.type !== 'rug' && intersects(box, footprint(other)));
}
function canPlaceOutdoor(item, ignoredID = null) {
  const box = footprint(item, 0.015);
  const site = siteBounds(project.site);
  if (box.minX < site.minX + 0.2 || box.maxX > site.maxX - 0.2 || box.minZ < site.minZ + 0.2 || box.maxZ > site.maxZ - 0.2) return false;
  const floorsOuter = buildingBounds(project.floors);
  if (box.maxX > floorsOuter.minX - 0.35 && box.minX < floorsOuter.maxX + 0.35 && box.maxZ > floorsOuter.minZ - 0.35 && box.minZ < floorsOuter.maxZ + 0.35) return false;
  const deck = deckRect(project.floors[0]);
  if (box.maxX > deck.minX && box.minX < deck.maxX && box.maxZ > deck.minZ - 0.4 && box.minZ < deck.maxZ + 0.6) return false;
  const species = PLANT_SPECIES[item.type];
  if (species?.collidable === false) return true;
  return !project.furniture.some(other => other.id !== ignoredID && other.outdoor && PLANT_SPECIES[other.type]?.collidable !== false && intersects(box, footprint(other)));
}
function canPlace(item, ignoredID = null, kind = 'furniture') {
  return item.outdoor ? canPlaceOutdoor(item, ignoredID) : canPlaceIndoor(item, ignoredID, kind);
}
function snap(value) { return project.settings.snap ? Math.round(value * 4) / 4 : Math.round(value * 100) / 100; }
function placementLevel() {
  if (activePlacement) return activePlacement.outdoor ? siteGroundTop(project.site) : project.floors[floorOf(activePlacement)].elevation;
  const item = getSelected();
  if (item) return entityLevel(item);
  return project.floors[activeFloorIndex()].elevation;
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
    const floor = floorOf(entity);
    if (mode !== 'walk' && floor !== activeFloorIndex()) continue;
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
  const catalogEntry = isNPC ? { type: 'npc', color: $('npc-color')?.value || '#d07854', name: $('npc-name')?.value || 'NPC' } : CATALOG.find(candidate => candidate.type === type);
  if (!catalogEntry) return;
  const outdoor = Boolean(catalogEntry.outdoor);
  if (outdoor) { project.settings.activeFloor = 0; }
  const floor = activeFloorIndex();
  activePlacement = { ...catalogEntry, kind: isNPC ? 'npc' : 'furniture', rotation: 0, x: 0, z: 0, floor, outdoor };
  ghost = isNPC ? createNPCVisual(activePlacement) : createFurniture(activePlacement);
  ghost.traverse(obj => {
    if (!obj.isMesh) return;
    obj.material = obj.material.clone(); obj.material.transparent = true; obj.material.opacity = 0.55; obj.material.depthWrite = false; obj.material.castShadow = false;
  });
  ghost.visible = false; scene.add(ghost); host.classList.add('placing');
  if ($('placement-hint')) {
    $('placement-hint').hidden = false;
    $('placement-hint').textContent = 'Đang đặt ' + (catalogEntry.name || 'NPC') + (outdoor ? ' tại sân vườn' : ' tại ' + floorName(floor)) + ' · Nhấp để đặt · R xoay · Esc hủy';
  }
  document.querySelectorAll('[data-furniture-type]').forEach(button => button.classList.toggle('selected', button.dataset.furnitureType === type));
  toast('Chọn một vị trí để đặt ' + (catalogEntry.name || 'NPC') + '.');
}
function updateGhost(point) {
  if (!activePlacement || !ghost || !point) return;
  activePlacement.x = snap(point.x); activePlacement.z = snap(point.z);
  ghostValid = canPlace(activePlacement, null, activePlacement.kind);
  ghost.position.set(activePlacement.x, entityLevel(activePlacement) + 0.014, activePlacement.z);
  ghost.rotation.y = activePlacement.rotation;
  ghost.visible = true;
  ghost.traverse(obj => { if (obj.isMesh && obj.material.color) obj.material.color.set(ghostValid ? activePlacement.color : '#e56353'); });
}
function placeActive() {
  if (!activePlacement || !ghost?.visible) return;
  if (!ghostValid) { toast('Vị trí này vướng tường, cầu thang, cây hoặc đồ vật. Chọn khoảng trống khác.', true); return; }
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
    const { type, name, width, depth, height, color, x, z, rotation, floor, outdoor } = activePlacement;
    const species = PLANT_SPECIES[type];
    item = {
      id: uid(), type, name, width, depth, height, color, x, z, floor: outdoor ? 0 : floorOf({ floor }), rotation, outdoor: Boolean(outdoor),
    };
    if (isPlantType(type)) {
      item.growth = species?.kind === 'tree' ? 0.34 : 0.55;
      item.water = 68; item.health = 100;
    }
    project.furniture.push(item); itemView(item); rebuildColliders();
  }
  cancelPlacement(); selectEntity(item.id, isNPC ? 'npc' : 'furniture'); applyVisibility(); commit('Đã thêm ' + item.name + (isOutdoor(item) ? ' ở sân vườn.' : ' tại ' + floorName(floorOf(item)) + '.'));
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
  if (values.some(value => !Number.isFinite(value))) { toast('Vui lòng nhập số hợp lệ.', true); refreshInspector(); return; }
  const previousFloor = floorOf(item);
  if (!item.outdoor) {
    const rawFloor = Number($('object-floor')?.value);
    next.floor = Number.isFinite(rawFloor) && rawFloor >= 0 ? clamp(Math.round(rawFloor), 0, project.floors.length - 1) : previousFloor;
  }
  next.x = values[0]; next.z = values[1]; next.rotation = values[2] / 180 * Math.PI;
  if (selected.kind === 'furniture') {
    [next.width, next.depth, next.height] = values.slice(3);
    if (next.width < 0.1 || next.depth < 0.1 || next.height < 0.01 || next.width > 12 || next.depth > 12 || next.height > 12) {
      toast('Kích thước hợp lệ: 0,1–12 m.', true); refreshInspector(); return;
    }
  }
  next.color = $('object-color')?.value || item.color;
  const floorChanged = !item.outdoor && next.floor !== previousFloor;
  const changedTransform = ['x', 'z', 'width', 'depth', 'rotation'].some(key => Math.abs((next[key] || 0) - (item[key] || 0)) > 0.001) || floorChanged;
  if (changedTransform && !canPlace(next, item.id, selected.kind)) {
    toast('Đối tượng vướng tường, cầu thang, cây hoặc vượt ra ngoài phạm vi.', true); refreshInspector(); return;
  }
  Object.assign(item, next);
  if (floorChanged) {
    project.settings.activeFloor = next.floor;
    if (project.settings.section === 'none') project.settings.section = 'floor';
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
  if (kind === 'npc') { project.npcs = project.npcs.filter(npc => npc.id !== id); if (npcViews.has(id)) dispose(npcViews.get(id)); npcViews.delete(id); }
  else { project.furniture = project.furniture.filter(entry => entry.id !== id); if (furnitureViews.has(id)) dispose(furnitureViews.get(id)); furnitureViews.delete(id); rebuildColliders(); }
  selectEntity(null); commit('Đã xóa ' + (item?.name || 'đối tượng') + '.');
}
function duplicateSelected() {
  const item = getSelected(); if (!item) return;
  const kind = selected.kind;
  if ((kind === 'npc' ? project.npcs.length >= MAX_NPCS : project.furniture.length >= MAX_FURNITURE)) { toast('Đã đạt giới hạn đối tượng.', true); return; }
  const next = { ...item, id: uid(kind), name: (item.name || 'Đối tượng') + ' (bản sao)' };
  let found = false;
  for (let radius = 0.5; radius <= 8 && !found; radius += 0.5) for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 8) {
    next.x = snap(item.x + Math.cos(angle) * radius); next.z = snap(item.z + Math.sin(angle) * radius);
    if (canPlace(next, null, kind)) { found = true; break; }
  }
  if (!found) { toast('Không còn khoảng trống đủ rộng để nhân bản.', true); return; }
  if (kind === 'npc') { project.npcs.push(next); npcView(next); }
  else { project.furniture.push(next); itemView(next); rebuildColliders(); }
  selectEntity(next.id, kind); applyVisibility(); commit('Đã tạo bản sao ở vị trí trống gần nhất.');
}
function setActiveFloor(level, { announce = true } = {}) {
  const index = clamp(Math.round(Number(level) || 0), 0, project.floors.length - 1);
  if (index === activeFloorIndex() && !announce) { syncUI(); return; }
  selectEntity(null); cancelPlacement();
  project.settings.activeFloor = index;
  if (index > 0 && project.settings.section === 'none' && mode !== 'walk') {
    project.settings.section = 'floor';
    if (announce) toast('Đã bật mặt cắt để chỉnh ' + floorName(index) + '.');
  }
  refreshArchitecture();
  applyVisibility();
  commit();
  if ($('floor-select')) $('floor-select').value = String(index);
  renderFloorTree();
}
function fitView(next = 'perspective') {
  if (mode === 'walk') setMode('design');
  view = next; controls.enabled = true;
  const top = project.floors.at(-1);
  const house = buildingBounds(project.floors);
  const span = Math.max(house.maxX - house.minX, house.maxZ - house.minZ);
  const height = totalBuildingHeight(project.floors, project.building.roof);
  controls.target.set(0, height * 0.4, 0);
  if (next === 'top') { camera.position.set(0, Math.max(span * 1.9, height * 2.1), 0.01); controls.enableRotate = false; }
  else { camera.position.set(span * 1.3, height * 0.8 + 3.2, span * 1.8); controls.enableRotate = true; }
  camera.up.set(0, 1, 0); camera.lookAt(controls.target); controls.update(); syncUI();
}
function collidersForPlayer(y) {
  let floor = 0;
  for (let f = 1; f < project.floors.length; f++) if (y >= project.floors[f].elevation - 0.5) floor = f;
  floor = clamp(floor, 0, project.floors.length - 1);
  const base = floor === 0 ? [...playerCollidersByFloor[0], ...outdoorColliders] : playerCollidersByFloor[floor];
  return { floor, colliders: base, bounds: floor === 0 ? siteBounds(project.site) : interiorBounds(project.floors[floor]) };
}
function findSpawn() {
  const floor0 = project.floors[0];
  const deck = deckRect(floor0);
  player.x = 0;
  player.z = Math.min(project.site.depth / 2 - 0.4, floor0.depth / 2 + 4.1);
  player.y = siteGroundTop(project.site);
  player.yaw = 0; player.pitch = -0.04; player.floor = 0;
  const support = resolveSurface(project.floors, project.site, player.x, player.z, player.y, STEP_UP, 0.5);
  if (!support) { player.z = Math.min(project.site.depth / 2 - 0.4, deck.maxZ - 0.2); player.y = siteGroundTop(project.site); }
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
    toast('Nhấp vào khung 3D để nhìn quanh. W A S D di chuyển, Shift đi nhanh, cầu thang lên các tầng.');
  } else {
    controls.enabled = true;
    if (previous === 'walk') { refreshArchitecture(); fitView('perspective'); }
    grid.visible = project.settings.grid;
    if (next === 'npc') { showPanel('npc'); activatePlacement('npc'); }
  }
  host.classList.toggle('walking', next === 'walk');
  syncUI(); applyVisibility(); updateSelection();
}
function movePlayerAxis(axis, delta) {
  if (!delta) return;
  const nx = player.x + (axis === 'x' ? delta : 0), nz = player.z + (axis === 'z' ? delta : 0);
  const support = resolveSurface(project.floors, project.site, nx, nz, player.y, STEP_UP, 0.5);
  if (!support) return;
  if (support.type === 'floor') {
    for (let pair = 0; pair < project.floors.length - 1; pair++) {
      const stair = stairLayoutForPair(project.floors, pair);
      if (!stair || support.floor !== pair) continue;
      if (nx > stair.x0 && nx < stair.x1 && nz > stair.zTop && nz < stair.zBottom) return;
    }
  }
  const info = collidersForPlayer(player.y);
  const bounds = info.bounds;
  const radius = 0.23;
  if (nx < bounds.minX + radius || nx > bounds.maxX - radius || nz < bounds.minZ + radius || nz > bounds.maxZ - radius) return;
  if (!isPositionWalkable(nx, nz, info.colliders, radius, null)) return;
  player.x = nx; player.z = nz; player.y = support.y;
  const nextFloor = floorAtHeight(project.floors, player.y);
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
    movePlayerAxis('x', dx); movePlayerAxis('z', dz);
  }
  camera.position.set(player.x, player.y + EYE_HEIGHT, player.z);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(player.pitch, player.yaw, 0);
}
function refreshFloorForm() { syncUI(); }

/* ---------- events ---------- */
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
    group?.position.set(item.x, entityLevel(item), item.z);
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
for (const [id, key] of Object.entries({ 'toggle-grid': 'grid', 'toggle-shadows': 'shadows', 'toggle-npc': 'animateNPCs', 'snap-toggle': 'snap', 'toggle-plants': 'growPlants', 'isolate-floor': 'isolateFloor', 'toggle-roof': 'showRoof', 'toggle-ceilings': 'showCeilings', 'toggle-slabs': 'showSlabs', 'toggle-walls': 'showWalls', 'toggle-structure': 'showStructure' })) on(id, 'change', () => {
  project.settings[key] = $(id).checked;
  if (key === 'grid') grid.visible = project.settings.grid && mode !== 'walk';
  if (key === 'shadows') renderer.shadowMap.enabled = project.settings.shadows;
  if (['isolateFloor', 'showRoof', 'showCeilings', 'showSlabs', 'showWalls', 'showStructure'].includes(key)) refreshArchitecture();
  applyVisibility(); commit();
});
for (const id of ['toggle-cutaway', 'cutaway-toggle']) on(id, 'change', () => {
  project.settings.section = $(id).checked ? 'floor' : 'none';
  refreshArchitecture(); applyVisibility(); commit();
});
on('section-mode', 'change', () => { project.settings.section = $('section-mode').value; refreshArchitecture(); applyVisibility(); commit(); });
on('floor-select', 'change', () => { if (mode === 'walk') setMode('design'); setActiveFloor(Number($('floor-select').value)); });
on('time-slider', 'input', () => { project.settings.time = Number($('time-slider').value); updateWeather(0); refreshWeatherHud(); });
on('time-slider', 'change', () => commit());
on('season-select', 'change', () => { project.settings.season = SEASONS[$('season-select').value] ? $('season-select').value : 'summer'; updateWeather(0); commit(); });
on('wind-slider', 'input', () => { project.settings.wind = Number($('wind-slider').value); updateWeather(0); refreshWeatherHud(); });
on('wind-slider', 'change', () => commit());
on('wind-direction-slider', 'input', () => { project.settings.windDirectionDeg = Number($('wind-direction-slider').value); updateWeather(0); refreshWeatherHud(); });
on('wind-direction-slider', 'change', () => commit());
on('water-plant', 'click', () => {
  const item = getSelected(); if (!item || selected?.kind !== 'furniture' || !isPlantType(item.type)) return;
  const next = waterPlant(item, 45); item.water = next.water;
  refreshPlantCare();
  const view = furnitureViews.get(item.id); if (view) updatePlantVisual(view, item, weather, elapsed, !item.outdoor);
  commit('Đã tưới nước cho ' + (item.name || 'cây') + '.');
});
for (const id of ['floor-name', 'floor-width', 'floor-depth', 'floor-elevation', 'floor-slab', 'floor-wall-height', 'floor-wall-thickness', 'floor-wall-color', 'floor-plan', 'floor-window-pattern', 'floor-balcony', 'floor-finish-material', 'floor-finish-color', 'floor-ceiling-enabled', 'floor-ceiling-material', 'floor-ceiling-color']) on(id, 'change', () => updateActiveFloorFromForm());
for (const id of ['roof-style', 'roof-pitch', 'roof-overhang', 'roof-color', 'gutter-capacity', 'gutter-downpipes', 'gutter-blockage', 'foundation-thickness', 'footing-width', 'footing-depth', 'structure-live-load', 'structure-column-size']) on(id, 'change', () => updateBuildingFromForm());
for (const id of ['site-width', 'site-depth', 'site-orientation', 'site-soil', 'site-ground']) on(id, 'change', () => updateSiteFromForm());
on('apply-floor', 'click', () => updateActiveFloorFromForm());
on('relink-elevations', 'click', () => { relinkElevations(project); refreshWorld(); fitView(view); commit('Đã cân lại cao độ các tầng.'); });
on('add-floor', 'click', () => addFloor());
on('duplicate-floor', 'click', () => duplicateActiveFloor());
on('delete-floor', 'click', () => deleteActiveFloor());
on('apply-house', 'click', () => updateActiveFloorFromForm());
on('export-project', 'click', () => {
  project.site.soilMoisture = hydroState.soilMoisture;
  const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'htk-dream-thiet-ke.json'; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Đã xuất tệp thiết kế JSON.');
});
on('import-project', 'click', () => $('import-file').click());
on('import-file', 'change', async event => {
  const file = event.target.files?.[0]; if (!file) return;
  try {
    if (file.size > 2 * 1024 * 1024) throw new Error('Tệp quá lớn. Hỗ trợ thiết kế JSON tối đa 2 MB.');
    const next = normalizeProject(JSON.parse(await file.text()), CATALOG);
    setMode('design'); project = next; selected = null; resetHydroForProject(); refreshWorld(); fitView(); renderFloorTree(); commit('Đã nhập bản thiết kế.');
  } catch (error) { toast('Không nhập được: ' + error.message, true); }
  event.target.value = '';
});
on('reset-project', 'click', () => {
  if (!window.confirm('Tạo lại ngôi nhà mẫu? Bạn có thể hoàn tác hoặc xuất tệp trước khi làm mới.')) return;
  setMode('design'); project = makeDefaultProject(defaultFurniture); selected = null; resetHydroForProject(); refreshWorld(); fitView(); renderFloorTree(); commit('Đã khôi phục nhà mẫu.');
});

function updateActiveFloorFromForm() {
  const floor = activeFloor(); if (!floor) return;
  const width = Number($('floor-width').value), depth = Number($('floor-depth').value), elevation = Number($('floor-elevation').value);
  const slab = Number($('floor-slab').value), wallHeight = Number($('floor-wall-height').value), wallThickness = Number($('floor-wall-thickness').value);
  if (![width, depth, elevation, slab, wallHeight, wallThickness].every(Number.isFinite) || width < 4 || width > 40 || depth < 4 || depth > 40 || elevation < -2 || elevation > 40 || slab < 0.1 || slab > 0.6 || wallHeight < 2.2 || wallHeight > 5 || wallThickness < 0.08 || wallThickness > 0.4) {
    toast('Kích thước tầng không hợp lệ: ngang/sâu 4–40 m, cao tường 2,2–5 m, sàn 0,1–0,6 m, tường 0,08–0,4 m.', true); syncUI(); return;
  }
  const previousWidth = floor.width, previousDepth = floor.depth;
  floor.name = ($('floor-name').value || floorName(floor.level)).trim().slice(0, 64);
  floor.width = width; floor.depth = depth; floor.elevation = elevation; floor.slabThickness = slab;
  floor.wallHeight = wallHeight; floor.wallThickness = wallThickness;
  floor.wallColor = $('floor-wall-color').value;
  floor.plan = ['rooms', 'studio', 'open'].includes($('floor-plan').value) ? $('floor-plan').value : 'rooms';
  floor.windowPattern = ['full', 'large', 'minimal'].includes($('floor-window-pattern').value) ? $('floor-window-pattern').value : 'full';
  floor.balcony = $('floor-balcony').checked;
  floor.floorFinish = { material: FLOOR_FINISHES.some(entry => entry.id === $('floor-finish-material').value) ? $('floor-finish-material').value : 'wood', color: $('floor-finish-color').value };
  floor.ceiling = { ...floor.ceiling, enabled: $('floor-ceiling-enabled').checked, material: CEILING_MATERIALS.some(entry => entry.id === $('floor-ceiling-material').value) ? $('floor-ceiling-material').value : 'plaster', color: $('floor-ceiling-color').value };
  regenerateRooms(floor);
  let moved = 0;
  if (width < previousWidth || depth < previousDepth) moved = clampIndoorItemsToFloor(project, floor.level);
  refreshWorld();
  commit(moved ? `Đã cập nhật tầng; ${moved} đối tượng được dời vào trong biên.` : 'Đã cập nhật tầng.');
}
function updateBuildingFromForm() {
  const roof = project.building.roof, foundation = project.building.foundation, structure = project.building.structure;
  const pitch = Number($('roof-pitch').value), overhang = Number($('roof-overhang').value);
  const capacity = Number($('gutter-capacity').value), downpipes = Math.round(Number($('gutter-downpipes').value)), blockage = Number($('gutter-blockage').value);
  if (![pitch, overhang, capacity, downpipes, blockage].every(Number.isFinite) || pitch < 5 || pitch > 60 || overhang < 0 || overhang > 2 || capacity < 0 || capacity > 50 || downpipes < 0 || downpipes > 8 || blockage < 0 || blockage > 95) {
    toast('Thông số mái/gutter không hợp lệ.', true); syncUI(); return;
  }
  roof.style = ROOF_STYLES.some(entry => entry.id === $('roof-style').value) ? $('roof-style').value : 'gable';
  roof.pitchDeg = pitch; roof.overhang = overhang; roof.color = $('roof-color').value;
  roof.gutter = { capacityLps: capacity, downpipes, blockagePercent: blockage };
  foundation.slabThickness = clamp(Number($('foundation-thickness').value) || 0.35, 0.15, 0.8);
  foundation.footingWidth = clamp(Number($('footing-width').value) || 0.6, 0.3, 1.5);
  foundation.footingDepth = clamp(Number($('footing-depth').value) || 0.6, 0.3, 1.5);
  structure.liveLoadKPa = clamp(Number($('structure-live-load').value) || 2, 0.5, 10);
  structure.columnSize = clamp(Number($('structure-column-size').value) || 0.24, 0.18, 0.8);
  refreshWorld(); fitView(view); commit('Đã cập nhật mái, móng và kết cấu.');
}
function updateSiteFromForm() {
  const width = Number($('site-width').value), depth = Number($('site-depth').value), ground = Number($('site-ground').value), orientation = Number($('site-orientation').value);
  if (![width, depth, ground, orientation].every(Number.isFinite) || width < 8 || width > 80 || depth < 8 || depth > 80 || ground < -2 || ground > 1) {
    toast('Khu đất không hợp lệ: 8–80 m, cao độ -2…1 m.', true); syncUI(); return;
  }
  project.site.width = width; project.site.depth = depth; project.site.groundElevation = ground; project.site.orientation = clamp(orientation, 0, 359);
  project.site.soil = SOIL_TYPES.some(entry => entry.id === $('site-soil').value) ? $('site-soil').value : 'loam';
  const site = siteBounds(project.site);
  for (const item of project.furniture.filter(entry => entry.outdoor)) {
    item.x = clamp(item.x, site.minX + item.width / 2, site.maxX - item.width / 2);
    item.z = clamp(item.z, site.minZ + item.depth / 2, site.maxZ - item.depth / 2);
  }
  refreshWorld(); fitView(view); updateWeather(0); commit('Đã cập nhật khu đất.');
}
function addFloor() {
  if (project.floors.length >= MAX_FLOORS) { toast('Đã đạt giới hạn 6 tầng.', true); return; }
  const previous = project.floors.at(-1);
  const level = project.floors.length;
  const floor = defaultFloor(level, {
    id: uid('floor'), name: floorName(level), width: previous.width, depth: previous.depth,
    wallHeight: previous.wallHeight, wallThickness: previous.wallThickness, wallColor: previous.wallColor,
    elevation: previous.elevation + previous.wallHeight + 0.2, plan: 'open', windowPattern: 'large', balcony: false,
    floorFinish: { material: 'wood', color: '#c8a678' }, ceiling: { enabled: true },
  });
  insertFloor(project, project.floors.length, floor);
  project.settings.section = 'floor';
  refreshWorld(); fitView(view); renderFloorTree(); commit('Đã thêm ' + floorName(level) + '.');
}
function duplicateActiveFloor() {
  if (project.floors.length >= MAX_FLOORS) { toast('Đã đạt giới hạn 6 tầng.', true); return; }
  const index = activeFloorIndex();
  const source = project.floors[index];
  duplicateFloor(project, index);
  project.settings.section = 'floor';
  refreshWorld(); fitView(view); renderFloorTree(); commit('Đã nhân bản ' + source.name + '.');
}
function deleteActiveFloor() {
  if (project.floors.length <= 1) { toast('Không thể xóa tầng duy nhất.', true); return; }
  const index = activeFloorIndex();
  const floor = project.floors[index];
  if (!window.confirm(`Xóa ${floor.name}? Toàn bộ đồ đạc và NPC trên tầng này sẽ bị xóa.`)) return;
  removeFloor(project, index);
  refreshWorld(); fitView(view); renderFloorTree(); commit('Đã xóa ' + floor.name + '.');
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
  if (['monstera', 'herb', 'tree', 'shrub', 'grass'].includes(type)) return '<svg viewBox="0 0 120 96" aria-hidden="true">' + base + shapes.plant + '</svg>';
  const shape = shapes[type] || '<path d="m22 41 47-22 34 19-47 25Z" fill="' + color + '"/><path d="M27 45v26m70-29v25M56 62v20" stroke="#9b7c56" stroke-width="5"/><path d="m22 41 34 22v6L22 48Zm34 22 47-25v7L56 69Z" fill="#b69b78"/>';
  return '<svg viewBox="0 0 120 96" aria-hidden="true">' + base + shape + '</svg>';
}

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
renderValidation();

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05); elapsed += dt;
  updateWeatherScene(dt);
  stepWaterSimulation(dt);
  updatePlayer(dt);
  if (mode !== 'walk') controls.update();
  simulatePlants(dt);
  animatePlants();
  const playerFloor = player.floor;
  for (const npc of project.npcs) {
    const floor = floorOf(npc);
    const colliders = collidersByFloor[floor] || [];
    const bounds = architecture?.boundsByFloor?.[floor] || interiorBounds(project.floors[floor]);
    const context = { bounds, colliders, elapsed, worldVersion, player: mode === 'walk' && floor === playerFloor ? player : null };
    const beingEdited = selected?.id === npc.id && mode !== 'walk';
    const moving = project.settings.animateNPCs && !beingEdited ? advanceNPC(npc, dt, context) : false;
    const group = npcViews.get(npc.id); if (!group) continue;
    group.position.set(npc.x, project.floors[floor].elevation, npc.z);
    group.rotation.y = npc.rotation || 0;
    updateNPCVisual(group, moving, elapsed);
  }
  for (const [id, view] of furnitureViews) {
    if (!view.userData.plant) continue;
    const item = project.furniture.find(entry => entry.id === id);
    if (item) view.position.y = entityLevel(item);
  }
  plantCareTimer -= dt;
  if (plantCareTimer <= 0) { plantCareTimer = 0.35; const item = getSelected(); if (item && selected?.kind === 'furniture' && isPlantType(item.type)) refreshPlantCare(); }
  renderer.render(scene, camera);
});

const diagnostics = {
  snapshot: () => structuredClone(project),
  stats: () => ({
    mode, view, activeFloor: activeFloorIndex(), selected: selected ? { ...selected } : null,
    placing: activePlacement ? { type: activePlacement.type, floor: activePlacement.floor, outdoor: activePlacement.outdoor } : null,
    camera: camera.position.toArray(), player: { ...player },
    drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
    collisions: collidersByFloor.reduce((sum, list) => sum + list.length, 0) + outdoorColliders.length,
    structure: architecture ? archMeta : null,
    weather: weather ? {
      mode: weather.mode, modeName: weather.modeName, clock: weather.clock, season: weather.season, seasonName: weather.seasonName,
      daylight: weather.daylight, irradiance: weather.irradiance, temperatureC: weather.temperatureC, humidity: weather.humidity,
      windSpeedMs: weather.windSpeedMs, gustMs: weather.gustMs, windPressurePa: weather.windPressurePa,
      windDirectionDeg: weather.windDirectionDeg, windDirectionName: weather.windDirectionName, beaufort: weather.beaufort,
      rainMmH: weather.rainMmH, rainIntensity: weather.rainIntensity, cloudCover: weather.cloudCover,
      rainVisible: rain.visible, starsVisible: stars.visible,
    } : null,
    hydro: { ...hydroRates, soilMoisture: hydroState.soilMoisture, puddleLiters: hydroState.puddleLiters },
    validation: validationCache ? { summary: validationCache.summary } : null,
    plants: project.furniture.filter(item => isPlantType(item.type)).map(item => ({ id: item.id, type: item.type, outdoor: item.outdoor, growth: item.growth, water: item.water, health: item.health, floor: item.floor })),
  }),
  floorTop: floor => project.floors[floor]?.elevation,
  surfacesAt: (x, z) => surfacesAt(project.floors, project.site, x, z),
  stairs: () => project.floors.slice(0, -1).map((_, i) => stairLayoutForPair(project.floors, i)),
  siteGround: () => siteGroundTop(project.site),
  screenPoint: (x, y, z) => {
    const point = new THREE.Vector3(x, y, z).project(camera), rect = renderer.domElement.getBoundingClientRect();
    return { x: rect.left + (point.x + 1) * rect.width / 2, y: rect.top + (1 - point.y) * rect.height / 2 };
  },
  runValidation: () => validateProject(project),
  history: () => ({ index: history.index, length: history.entries.length, canUndo: history.canUndo, canRedo: history.canRedo, last: history.entries.slice(-3).map(entry => JSON.parse(entry)) }),
  structureReport: () => structuralEstimate(project, weather),
  drainageReport: () => drainageReport(project, weather),
};
window.__HTK__ = diagnostics;
window.__NEST__ = diagnostics;
