import * as THREE from 'three';
import { createPlantVisual, isPlantType } from './plants.js';

export const CATALOG = [
  { type: 'sofa', name: 'Sofa vải', category: 'seating', width: 2.55, depth: 0.95, height: 0.86, color: '#d2c9b8' },
  { type: 'coffee-table', name: 'Bàn trà', category: 'tables', width: 1.25, depth: 0.7, height: 0.38, color: '#926d49' },
  { type: 'rug', name: 'Thảm dệt', category: 'decor', width: 3.25, depth: 2.5, height: 0.018, color: '#b8ac92' },
  { type: 'lamp', name: 'Đèn đứng', category: 'decor', width: 0.55, depth: 0.55, height: 1.7, color: '#e9dfc8' },
  { type: 'dining-table', name: 'Bàn ăn', category: 'tables', width: 1.8, depth: 0.9, height: 0.76, color: '#a78157' },
  { type: 'chair', name: 'Ghế gỗ', category: 'seating', width: 0.5, depth: 0.55, height: 0.82, color: '#c3a482' },
  { type: 'kitchen', name: 'Tủ bếp', category: 'tables', width: 3.2, depth: 0.65, height: 0.92, color: '#83917e' },
  { type: 'bed', name: 'Giường đôi', category: 'bedroom', width: 1.8, depth: 2.2, height: 0.95, color: '#bdc1aa' },
  { type: 'wardrobe', name: 'Tủ quần áo', category: 'bedroom', width: 1.7, depth: 0.6, height: 2.15, color: '#d6cfbd' },
  { type: 'desk', name: 'Bàn làm việc', category: 'tables', width: 1.4, depth: 0.65, height: 0.76, color: '#ae8e68' },
  { type: 'plant', name: 'Cây trong nhà', category: 'decor', width: 0.65, depth: 0.65, height: 1.45, color: '#6f865c', plant: true },
  { type: 'monstera', name: 'Trầu bà lá xẻ', category: 'decor', width: 0.75, depth: 0.75, height: 1.25, color: '#54785c', plant: true },
  { type: 'herb', name: 'Khay thảo mộc', category: 'decor', width: 0.85, depth: 0.36, height: 0.42, color: '#7a9160', plant: true },
  { type: 'tree', name: 'Cây bóng mát', category: 'landscape', width: 3.0, depth: 3.0, height: 4.2, color: '#5f7c57', plant: true, outdoor: true },
  { type: 'shrub', name: 'Bụi cây', category: 'landscape', width: 1.3, depth: 1.3, height: 0.95, color: '#728b63', plant: true, outdoor: true },
  { type: 'grass', name: 'Thảm cỏ', category: 'landscape', width: 2.6, depth: 2.2, height: 0.14, color: '#7f9a64', plant: true, outdoor: true },
  { type: 'vanity', name: 'Tủ lavabo', category: 'decor', width: 1.2, depth: 0.55, height: 0.86, color: '#9aa68e' },
  { type: 'toilet', name: 'Bồn vệ sinh', category: 'decor', width: 0.42, depth: 0.72, height: 0.78, color: '#f2f1e9' },
  { type: 'shower', name: 'Buồng tắm kính', category: 'decor', width: 1.15, depth: 1.15, height: 2.1, color: '#d1e1d9' },
];

const mat = (color, roughness = 0.75, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });

/** Furniture is created around its ground-level centre; x/z size matches its catalogue footprint. */
export function createFurniture(item) {
  const spec = { ...CATALOG.find(entry => entry.type === item.type), ...item };
  if (isPlantType(spec.type)) return createPlantVisual(spec);
  const group = new THREE.Group();
  group.name = spec.name || spec.type;
  const w = spec.width || 1;
  const d = spec.depth || 1;
  const h = spec.height || 1;
  const body = mat(spec.color || '#bca88e');
  const wood = mat('#99744f');
  const paleWood = mat('#c8aa81');
  const dark = mat('#3e423a', 0.48, { metalness: 0.2 });
  const cream = mat('#eee7d6');

  function box(width, height, depth, x, y, z, material = body) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }
  function cylinder(radiusTop, radiusBottom, height, x, y, z, material = body, segments = 20) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }
  function legs(height, insetX = 0.1, insetZ = 0.1, thickness = 0.055, material = wood) {
    for (const x of [-w / 2 + insetX, w / 2 - insetX]) for (const z of [-d / 2 + insetZ, d / 2 - insetZ]) box(thickness, height, thickness, x, height / 2, z, material);
  }

  if (spec.type === 'sofa') {
    legs(0.15, 0.15, 0.14, 0.06, dark);
    box(w, 0.22, d, 0, 0.25, 0);
    box(w - 0.08, h - 0.25, 0.18, 0, 0.25 + (h - 0.25) / 2, -d / 2 + 0.09);
    for (const x of [-w / 2 + 0.1, w / 2 - 0.1]) box(0.2, 0.41, d, x, 0.43, 0);
    const cushion = mat(new THREE.Color(spec.color).offsetHSL(0, -0.03, 0.045));
    const seatWidth = (w - 0.48) / 3;
    for (let i = 0; i < 3; i++) box(seatWidth - 0.025, 0.15, d - 0.23, -w / 2 + 0.24 + seatWidth * (i + 0.5), 0.43, 0.07, cushion);
    for (const [x, color, angle] of [[-w * 0.3, '#9aab95', -0.15], [w * 0.3, '#ac7859', 0.17]]) {
      const pillow = box(0.38, 0.35, 0.16, x, 0.67, -d * 0.16, mat(color));
      pillow.rotation.z = angle;
      pillow.rotation.x = -0.12;
    }
  } else if (spec.type === 'coffee-table') {
    legs(h - 0.055, 0.15, 0.12, 0.055);
    box(w, 0.055, d, 0, h - 0.0275, 0);
    box(w * 0.7, 0.028, d * 0.6, 0, 0.14, 0, wood);
    box(0.29, 0.025, 0.21, -w * 0.23, h + 0.013, 0, mat('#dad8ca'));
    const book = box(0.23, 0.028, 0.18, -w * 0.22, h + 0.04, -0.005, mat('#657b77'));
    book.rotation.y = 0.18;
    cylinder(0.09, 0.07, 0.11, w * 0.2, h + 0.055, 0, cream);
    cylinder(0.066, 0.066, 0.005, w * 0.2, h + 0.112, 0, mat('#705a3d'));
  } else if (spec.type === 'dining-table') {
    legs(h - 0.07, 0.15, 0.13, 0.08);
    box(w, 0.07, d, 0, h - 0.035, 0);
    box(w - 0.28, 0.1, 0.04, 0, h - 0.14, -d / 2 + 0.15, wood);
    box(w - 0.28, 0.1, 0.04, 0, h - 0.14, d / 2 - 0.15, wood);
    cylinder(0.1, 0.07, 0.22, 0, h + 0.11, 0, mat('#d2c9b5'));
    for (const [x, z] of [[-0.05, 0.01], [0.04, 0.02], [0.02, -0.05]]) {
      cylinder(0.008, 0.008, 0.32, x, h + 0.33, z, mat('#6d805b'), 7);
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), mat('#81926e'));
      leaf.scale.set(1, 0.35, 0.55);
      leaf.position.set(x + 0.045, h + 0.44, z);
      leaf.rotation.z = 0.6;
      group.add(leaf);
    }
  } else if (spec.type === 'chair') {
    legs(0.44, 0.075, 0.08, 0.04, paleWood);
    box(w, 0.055, d * 0.82, 0, 0.46, 0.035);
    for (const x of [-w * 0.4, w * 0.4]) box(0.04, h - 0.39, 0.04, x, 0.39 + (h - 0.39) / 2, -d * 0.4, paleWood);
    box(w, 0.2, 0.055, 0, h - 0.1, -d * 0.4, paleWood);
    box(w * 0.88, 0.035, d * 0.71, 0, 0.505, 0.035, mat('#d7d2bc'));
  } else if (spec.type === 'bed') {
    legs(0.2, 0.12, 0.13, 0.075);
    box(w, 0.23, d - 0.08, 0, 0.29, 0.04, wood);
    box(w, h, 0.11, 0, h / 2, -d / 2 + 0.055, body);
    box(w - 0.08, 0.18, d - 0.17, 0, 0.48, 0.04, cream);
    box(w - 0.1, 0.075, d * 0.58, 0, 0.6, d * 0.2, body);
    box(w - 0.09, 0.018, 0.32, 0, 0.648, d * 0.33, mat('#a0aa92'));
    for (const x of [-w * 0.24, w * 0.24]) {
      const pillow = box(w * 0.39, 0.14, d * 0.22, x, 0.63, -d * 0.3, mat('#f6f1e5'));
      pillow.rotation.z = x < 0 ? 0.025 : -0.025;
    }
  } else if (spec.type === 'wardrobe') {
    box(w - 0.08, 0.1, d - 0.05, 0, 0.05, 0, wood);
    box(w, h - 0.1, d, 0, (h + 0.1) / 2, 0);
    for (const x of [-w * 0.25, w * 0.25]) box(w / 2 - 0.018, h - 0.14, 0.027, x, (h + 0.1) / 2, d / 2 + 0.009, mat(new THREE.Color(spec.color).offsetHSL(0, 0, 0.025)));
    for (const x of [-0.06, 0.06]) box(0.018, 0.22, 0.035, x, h * 0.52, d / 2 + 0.04, dark);
  } else if (spec.type === 'kitchen') {
    box(w - 0.06, 0.12, d - 0.08, 0, 0.06, 0, dark);
    box(w, h - 0.17, d, 0, 0.12 + (h - 0.17) / 2, 0);
    box(w + 0.025, 0.05, d + 0.035, 0, h - 0.025, 0, mat('#ede8dd', 0.42));
    const count = Math.max(2, Math.round(w / 0.55));
    for (let i = 0; i < count; i++) {
      const x = -w / 2 + (i + 0.5) * w / count;
      box(w / count - 0.022, h - 0.21, 0.022, x, 0.12 + (h - 0.21) / 2, d / 2 + 0.012, body);
      box(0.15, 0.015, 0.028, x, h - 0.14, d / 2 + 0.035, dark);
    }
    box(Math.min(0.65, w * 0.24), 0.015, d * 0.65, w * 0.24, h + 0.008, 0, dark);
    for (const x of [w * 0.24 - 0.14, w * 0.24 + 0.14]) for (const z of [-d * 0.14, d * 0.14]) {
      cylinder(0.075, 0.075, 0.009, x, h + 0.021, z, mat('#78817c', 0.5), 16);
    }
    box(Math.min(0.55, w * 0.22), 0.012, d * 0.59, -w * 0.23, h + 0.007, 0, mat('#a6ada5', 0.2, { metalness: 0.65 }));
    box(Math.min(0.45, w * 0.18), 0.014, d * 0.46, -w * 0.23, h + 0.015, 0, mat('#79847e', 0.25, { metalness: 0.7 }));
    cylinder(0.016, 0.016, 0.23, -w * 0.23, h + 0.115, -d * 0.29, dark, 10);
    box(0.025, 0.025, 0.16, -w * 0.23, h + 0.23, -d * 0.19, dark);
  } else if (spec.type === 'desk') {
    legs(h - 0.055, 0.07, 0.075, 0.055, dark);
    box(w, 0.055, d, 0, h - 0.0275, 0);
    box(w * 0.3, 0.24, d * 0.8, w * 0.29, h - 0.18, 0);
    box(0.13, 0.016, 0.2, -w * 0.13, h + 0.008, -0.05, dark);
    box(0.025, 0.22, 0.025, -w * 0.13, h + 0.12, -0.09, dark);
    box(Math.min(0.6, w * 0.5), 0.35, 0.035, -w * 0.13, h + 0.31, -0.11, dark);
    box(Math.min(0.55, w * 0.45), 0.3, 0.006, -w * 0.13, h + 0.31, -0.089, mat('#728e8b', 0.35, { emissive: '#2b4442', emissiveIntensity: 0.25 }));
    box(0.37, 0.016, 0.13, -w * 0.13, h + 0.008, d * 0.27, mat('#c9c7bd'));
  } else if (spec.type === 'vanity') {
    legs(0.16, 0.1, 0.1, 0.035, dark);
    box(w, h - 0.2, d, 0, 0.16 + (h - 0.2) / 2, 0);
    box(w + 0.025, 0.045, d + 0.025, 0, h - 0.023, 0, cream);
    box(w * 0.6, 0.075, d * 0.67, 0, h + 0.035, 0, mat('#eeeee7', 0.25));
    box(w * 0.5, 0.003, d * 0.5, 0, h + 0.075, 0.02, mat('#bbc9c2', 0.2));
    cylinder(0.017, 0.017, 0.19, 0, h + 0.095, -d * 0.35, dark, 10);
    box(0.03, 0.025, 0.12, 0, h + 0.18, -d * 0.25, dark);
    for (const x of [-w * 0.25, w * 0.25]) box(0.16, 0.018, 0.028, x, h * 0.75, d / 2 + 0.02, dark);
    box(w * 0.66, 0.71, 0.025, 0, h + 0.66, -d * 0.45, mat('#c4d8d3', 0.1, { metalness: 0.65 }));
  } else if (spec.type === 'toilet') {
    const porcelain = mat(spec.color, 0.25);
    const bowl = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), porcelain);
    bowl.scale.set(w / 2, h * 0.2, d * 0.37);
    bowl.position.set(0, h * 0.4, d * 0.12);
    bowl.castShadow = true;
    bowl.receiveShadow = true;
    group.add(bowl);
    box(w * 0.55, h * 0.36, d * 0.48, 0, h * 0.18, d * 0.04, porcelain);
    box(w * 0.91, h * 0.5, d * 0.23, 0, h * 0.75, -d * 0.38, porcelain);
    const lid = cylinder(w * 0.45, w * 0.45, 0.035, 0, h * 0.6, d * 0.12, porcelain);
    lid.scale.z = d * 0.7 / w;
    box(0.06, 0.008, 0.035, 0, h + 0.006, -d * 0.38, dark);
  } else if (spec.type === 'shower') {
    box(w, 0.065, d, 0, 0.0325, 0, mat('#e5e6dc', 0.45));
    box(0.1, 0.008, 0.1, 0, 0.069, 0, dark);
    const glass = mat(spec.color, 0.08, { transparent: true, opacity: 0.16, metalness: 0.05, depthWrite: false });
    for (const x of [-w / 2, w / 2]) {
      const pane = box(0.015, h, d, x, h / 2, 0, glass);
      pane.castShadow = false;
      box(0.022, h, 0.022, x, h / 2, d / 2, dark);
    }
    const door = box(w, h, 0.015, 0, h / 2, d / 2, glass);
    door.castShadow = false;
    box(w, 0.022, 0.022, 0, h, d / 2, dark);
    box(0.02, 0.2, 0.035, w * 0.3, h * 0.48, d / 2 + 0.028, dark);
    cylinder(0.018, 0.018, h * 0.65, 0, h * 0.57, -d * 0.45, dark, 10);
    box(0.03, 0.03, d * 0.32, 0, h * 0.9, -d * 0.3, dark);
    cylinder(0.12, 0.12, 0.025, 0, h * 0.89, -d * 0.17, dark, 16);
  } else if (spec.type === 'rug') {
    box(w, h, d, 0, h / 2 + 0.012, 0);
    const border = mat(new THREE.Color(spec.color).offsetHSL(0, -0.02, 0.09));
    for (const x of [-w / 2 + 0.09, w / 2 - 0.09]) box(0.035, 0.004, d - 0.14, x, h + 0.015, 0, border);
    for (const z of [-d / 2 + 0.09, d / 2 - 0.09]) box(w - 0.14, 0.004, 0.035, 0, h + 0.015, z, border);
    for (let i = 0; i < 12; i++) box(w * 0.92, 0.003, 0.012, 0, h + 0.016, -d * 0.43 + i * d * 0.078, border);
  } else if (spec.type === 'lamp') {
    cylinder(w * 0.34, w * 0.36, 0.04, 0, 0.02, 0, dark);
    cylinder(0.022, 0.022, h * 0.76, 0, h * 0.38, 0, dark, 12);
    cylinder(w * 0.31, w * 0.49, h * 0.24, 0, h * 0.88, 0, mat(spec.color, 0.95));
    cylinder(w * 0.46, w * 0.46, 0.008, 0, h * 0.762, 0, mat('#fff2cd', 1, { emissive: '#f6dfad', emissiveIntensity: 0.4 }));
  } else {
    box(w, h, d, 0, h / 2, 0);
  }
  return group;
}

export function defaultFurniture(floors = [{ width: 12, depth: 10 }, { width: 12, depth: 10 }, { width: 12, depth: 10 }]) {
  const items = [];
  const floor0 = floors[0] || { width: 12, depth: 10 };
  const floor1 = floors[1] || floor0;
  const floor2 = floors[2] || null;
  const sx0 = floor0.width / 12, sz0 = floor0.depth / 10;
  const scale0 = Math.min(1, sx0, sz0);
  const ground = [
    ['rug', -2.8, 1.35, 0, 0], ['sofa', -2.85, 0.18, 0, 0], ['coffee-table', -2.85, 1.65, 0, 0],
    ['lamp', -1.15, 0.15, 0, 0], ['plant', -4.0, 2.8, 0, 0], ['kitchen', -3.25, -4.54, 0, 0],
    ['dining-table', -2.7, -2.35, 0, 0], ['chair', -3.27, -3.1, 0, 0], ['chair', -2.15, -3.1, 0, 0],
    ['chair', -3.27, -1.6, Math.PI, 0], ['chair', -2.15, -1.6, Math.PI, 0], ['plant', -0.05, -4.25, 0, 0],
    ['bed', 3.85, -2.9, 0, 0], ['wardrobe', 5.55, -1.2, -Math.PI / 2, 0], ['plant', 2.25, -4.35, 0, 0],
    ['vanity', 2.75, 0.4, 0, 0], ['toilet', 5.4, 2.0, -Math.PI / 2, 0], ['shower', 5.18, 4.15, Math.PI, 0], ['plant', 2.3, 4.3, 0, 0],
  ];
  const upper = [
    ['rug', -1.8, 2.6, 0, 1], ['sofa', -2.0, 3.35, 0, 1], ['coffee-table', -2.0, 2.2, 0, 1],
    ['lamp', -1.0, 1.0, 0, 1], ['herb', 0.0, 4.3, 0, 1], ['monstera', -0.5, 1.8, 0, 1],
    ['plant', -1.2, 4.35, 0, 1], ['desk', -3.25, -4.42, 0, 1], ['chair', -3.25, -3.5, Math.PI, 1],
    ['plant', -5.25, -4.35, 0, 1], ['bed', 3.85, -2.9, 0, 1], ['wardrobe', 5.48, -1.2, -Math.PI / 2, 1],
    ['plant', 2.25, -4.35, 0, 1], ['vanity', 2.75, 0.4, 0, 1], ['toilet', 5.4, 2.0, -Math.PI / 2, 1],
    ['shower', 5.18, 4.15, Math.PI, 1], ['plant', 2.3, 4.3, 0, 1],
  ];
  const third = [
    ['rug', -1.8, 2.6, 0, 2], ['sofa', -2.0, 3.35, 0, 2], ['coffee-table', -2.0, 2.2, 0, 2],
    ['lamp', -1.0, 1.0, 0, 2], ['monstera', -0.5, 1.8, 0, 2], ['plant', 2.25, -4.35, 0, 2],
    ['desk', 1.4, -3.1, 0, 2], ['chair', 1.4, -2.2, Math.PI, 2], ['herb', 2.5, 4.3, 0, 2],
  ];
  const addGroup = (list, floor) => {
    const layout = floors[floor] || floor0;
    const sx = layout.width / 12, sz = layout.depth / 10;
    const scale = Math.min(1, sx, sz);
    for (const [type, x, z, rotation] of list) {
      const spec = CATALOG.find(entry => entry.type === type);
      let placedX = x * sx;
      let placedZ = z * sz;
      if (type === 'kitchen') placedZ = -layout.depth / 2 + 0.2 + spec.depth * scale / 2;
      if (type === 'vanity') placedZ = 0.15 + spec.depth * scale / 2;
      if (type === 'wardrobe') placedX = layout.width / 2 - 0.2 - spec.depth * scale / 2;
      const item = {
        id: 'furniture-' + (items.length + 1), type: spec.type, name: spec.name, x: placedX, z: placedZ, floor,
        rotation, width: spec.width * scale, depth: spec.depth * scale, height: spec.height * scale, color: spec.color, outdoor: false,
      };
      if (isPlantType(type)) {
        item.growth = 0.52 + (items.length % 5) * 0.08;
        item.water = 68 + (items.length % 4) * 6;
        item.health = 100;
      }
      items.push(item);
    }
  };
  addGroup(ground, 0);
  if (floors.length >= 2) addGroup(upper, 1);
  if (floors.length >= 3) addGroup(third, 2);

  // Outdoor landscape: editable vegetation with root zones and growth state.
  const landscape = [
    ['tree', -8.2, -2.2], ['tree', 8.4, -3.2], ['tree', -8.4, 7.0],
    ['shrub', -7.0, 5.6], ['shrub', 7.0, 4.8],
    ['grass', -3.2, 8.8], ['grass', 3.8, 9.0],
  ];
  for (const [type, x, z] of landscape) {
    const spec = CATALOG.find(entry => entry.type === type);
    items.push({
      id: 'furniture-' + (items.length + 1), type, name: spec.name, x, z, floor: 0, rotation: 0,
      width: spec.width, depth: spec.depth, height: spec.height, color: spec.color, outdoor: true,
      growth: type === 'tree' ? 0.72 : type === 'shrub' ? 0.66 : 0.8,
      water: 58, health: 100,
    });
  }
  return items;
}
