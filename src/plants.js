import * as THREE from 'three';
import { clamp } from './building.js';
import { AIR_DENSITY, windPressurePa } from './weather.js';

export const PLANT_SPECIES = {
  plant: {
    id: 'plant', name: 'Cây trong nhà', growthRate: 0.006, waterUse: 0.85, lightNeed: 0.3,
    windFlexibility: 1.0, healthyColor: '#6f865c', dryColor: '#9a8a58',
  },
  monstera: {
    id: 'monstera', name: 'Trầu bà lá xẻ', growthRate: 0.008, waterUse: 1.05, lightNeed: 0.28,
    windFlexibility: 1.15, healthyColor: '#54785c', dryColor: '#8b8a52',
  },
  herb: {
    id: 'herb', name: 'Khay thảo mộc', growthRate: 0.016, waterUse: 1.5, lightNeed: 0.55,
    windFlexibility: 1.35, healthyColor: '#7a9160', dryColor: '#a9935c',
  },
};
export const PLANT_DEFAULTS = { growth: 0.62, water: 74, health: 100 };

export function isPlantType(type) {
  return Boolean(PLANT_SPECIES[type]);
}

export function normalizePlantTraits(item) {
  const species = PLANT_SPECIES[item.type];
  if (!species) return item;
  return {
    ...item,
    growth: clamp(Number.isFinite(Number(item.growth)) ? Number(item.growth) : PLANT_DEFAULTS.growth, 0.12, 1),
    water: clamp(Number.isFinite(Number(item.water)) ? Number(item.water) : PLANT_DEFAULTS.water, 0, 100),
    health: clamp(Number.isFinite(Number(item.health)) ? Number(item.health) : PLANT_DEFAULTS.health, 0, 100),
  };
}

/** Photosynthetically useful light reaching the plant (0–1). */
export function plantLight(env) {
  const irradiance = Math.max(0, Number(env.irradiance) || 0);
  const windowTransmission = env.indoor === false ? 1 : 0.62;
  return clamp(irradiance / 1000, 0, 1) * windowTransmission;
}

/**
 * One deterministic simulation step for a potted plant.
 * evapotranspiration dries the soil faster in bright, hot, windy weather;
 * rain refills outdoor soil; growth is logistic and limited by light, water and health;
 * storm wind damages health; drought damages health and health recovers when watered.
 */
export function stepPlant(plant, dt, env = {}) {
  const species = PLANT_SPECIES[plant.type];
  if (!species) return plant;
  const totalTime = clamp(Number(dt) || 0, 0, 3600);
  const current = normalizePlantTraits(plant);
  if (totalTime === 0) return current;
  const light = plantLight(env);
  const indoor = env.indoor !== false;
  const temperature = Number.isFinite(Number(env.temperatureC)) ? Number(env.temperatureC) : 24;
  const windSpeed = Math.max(0, Number(env.windSpeedMs) || 0);
  const rain = Math.max(0, Number(env.rainMmH) || 0);
  const heat = Math.max(0, (temperature - 18) / 12);
  const wind = Math.min(1, windSpeed / 12) * (indoor ? 0.2 : 1);
  const lossRate = species.waterUse * (0.15 + 0.5 * light + 0.25 * heat + 0.2 * wind);
  const rainGain = indoor ? 0 : rain * 0.1;
  const lightSatisfaction = clamp(light / species.lightNeed, 0, 1);
  const windStress = indoor ? 0 : Math.max(0, windSpeed - 18) / 22;
  const stressFactor = 1 - Math.min(0.65, windStress * 0.65);
  const substeps = Math.max(1, Math.ceil(totalTime));
  const step = totalTime / substeps;
  let { growth, water, health } = current;
  for (let i = 0; i < substeps; i++) {
    water = clamp(water - step * lossRate + step * rainGain, 0, 100);
    const waterSatisfaction = clamp(water / 30, 0, 1);
    const healthFactor = clamp(health / 70, 0, 1);
    growth = clamp(growth + step * species.growthRate * lightSatisfaction * waterSatisfaction * healthFactor * (1 - growth) * stressFactor, 0.05, 1);
    if (water < 12) health -= step * (12 - water) * 0.22;
    else if (water > 25 && light > 0.12 && growth < 1) health += step * 0.5 * Math.max(0.2, lightSatisfaction);
    if (!indoor && windSpeed > 20) health -= step * Math.pow(windSpeed - 20, 1.4) * 0.05;
    health = clamp(health, 0, 100);
  }
  return { ...current, growth, water, health };
}

export function waterPlant(plant, amount = 45) {
  const current = normalizePlantTraits(plant);
  return { ...current, water: clamp(current.water + amount, 0, 100) };
}

/** Aerodynamic drag on a plant canopy: F = ½ ρ v² Cd A. */
export function windDragForce(windSpeedMs, canopyArea = 1, dragCoefficient = 0.8) {
  const speed = Math.max(0, Number(windSpeedMs) || 0);
  return windPressurePa(speed) * dragCoefficient * Math.max(0, canopyArea);
}

/**
 * Bending angle (radians) caused by wind. Dynamic pressure scales with v²,
 * taller and more flexible plants bend more, and indoor plants are sheltered.
 */
export function plantSwayAmplitude({ windSpeedMs = 0, height = 1, flexibility = 1, indoor = true } = {}) {
  const speed = Math.max(0, Number(windSpeedMs) || 0);
  const shelter = indoor ? 0.16 : 1;
  return clamp(0.035 * Math.pow(speed / 5, 1.4) * flexibility * height * shelter, 0, 0.6);
}

export function plantSwayAngle({ windSpeedMs = 0, time = 0, phase = 0, height = 1, flexibility = 1, indoor = true } = {}) {
  const amplitude = plantSwayAmplitude({ windSpeedMs, height, flexibility, indoor });
  const speed = Math.max(0, Number(windSpeedMs) || 0);
  const frequency = 1.2 + speed * 0.14;
  const oscillation = (Math.sin(time * frequency + phase) + 0.35 * Math.sin(time * frequency * 2.3 + phase * 1.7)) / 1.35;
  return amplitude * (0.35 + oscillation);
}

function leafColor(baseColor, health, dryColor) {
  const color = new THREE.Color(baseColor);
  const dry = new THREE.Color(dryColor);
  return color.lerp(dry, clamp(1 - health / 100, 0, 1));
}

/** Builds a plant with a fixed pot and a swaying, growth-scaled stem/canopy group. */
export function createPlantVisual(spec) {
  const species = PLANT_SPECIES[spec.type] || PLANT_SPECIES.plant;
  const group = new THREE.Group();
  group.name = spec.name || species.name || spec.type;
  const w = spec.width || 0.65;
  const d = spec.depth || 0.65;
  const h = spec.height || 1.4;
  const growth = clamp(Number.isFinite(Number(spec.growth)) ? Number(spec.growth) : PLANT_DEFAULTS.growth, 0.12, 1);
  const health = clamp(Number.isFinite(Number(spec.health)) ? Number(spec.health) : PLANT_DEFAULTS.health, 0, 100);
  const healthyBase = spec.color || species.healthyColor;
  const foliageColor = leafColor(healthyBase, health, species.dryColor);
  const potMat = new THREE.MeshStandardMaterial({ color: '#c6b094', roughness: 0.85 });
  const soilMat = new THREE.MeshStandardMaterial({ color: '#4c3f2c', roughness: 1 });
  const stemMat = new THREE.MeshStandardMaterial({ color: '#77683f', roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ color: foliageColor, roughness: 0.86 });

  let potHeight;
  if (spec.type === 'herb') {
    potHeight = Math.min(0.2, h * 0.45);
    const planter = new THREE.Mesh(new THREE.BoxGeometry(w, potHeight, d), potMat);
    planter.position.y = potHeight / 2; planter.castShadow = true; planter.receiveShadow = true; group.add(planter);
    const soil = new THREE.Mesh(new THREE.BoxGeometry(w - 0.05, 0.02, d - 0.05), soilMat);
    soil.position.y = potHeight + 0.004; group.add(soil);
  } else {
    potHeight = Math.min(0.34, h * 0.26);
    const radius = Math.min(w, d) * 0.28;
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.78, potHeight, 18), potMat);
    pot.position.y = potHeight / 2; pot.castShadow = true; pot.receiveShadow = true; group.add(pot);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.04, radius * 1.04, 0.035, 18), potMat);
    rim.position.y = potHeight - 0.01; group.add(rim);
    const soil = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.9, radius * 0.9, 0.02, 16), soilMat);
    soil.position.y = potHeight + 0.002; group.add(soil);
  }

  const sway = new THREE.Group();
  sway.position.y = potHeight;
  group.add(sway);
  const grow = new THREE.Group();
  sway.add(grow);

  const stemHeight = Math.max(0.12, h - potHeight);
  const mesh = (geometry, material, x, y, z) => {
    const object = new THREE.Mesh(geometry, material);
    object.position.set(x, y, z);
    object.castShadow = true; object.receiveShadow = true;
    grow.add(object);
    return object;
  };

  const seed = typeof spec.id === 'string'
    ? [...spec.id].reduce((sum, char) => sum + char.charCodeAt(0), 0)
    : (Number.isFinite(Number(spec.id)) ? Number(spec.id) : 1);
  const phase = (((seed + (Number(spec.x) || 0) * 3.1 + (Number(spec.z) || 0) * 1.7) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  if (spec.type === 'herb') {
    for (let i = 0; i < 9; i++) {
      const angle = i * 2.39996;
      const radius = (i % 3 + 1) * 0.09 * w / 0.85;
      const stem = mesh(new THREE.CylinderGeometry(0.007, 0.01, stemHeight * (0.55 + (i % 3) * 0.18), 6), stemMat, Math.cos(angle) * radius, stemHeight * 0.32, Math.sin(angle) * radius);
      stem.rotation.z = Math.cos(angle) * 0.35; stem.rotation.x = Math.sin(angle) * 0.35;
      const leaf = mesh(new THREE.SphereGeometry(1, 8, 6), leafMat, Math.cos(angle) * radius * 1.35, stemHeight * 0.75 + (i % 3) * 0.04, Math.sin(angle) * radius * 1.35);
      leaf.scale.set(w * 0.13, stemHeight * 0.13, d * 0.2);
      leaf.rotation.y = -angle;
    }
  } else if (spec.type === 'monstera') {
    for (let i = 0; i < 8; i++) {
      const angle = i * 2.39996 + 0.4;
      const reach = (0.35 + (i % 3) * 0.2) * Math.min(w, d) * 0.45;
      const stem = mesh(new THREE.CylinderGeometry(0.012, 0.02, stemHeight * (0.4 + (i % 4) * 0.13), 6), stemMat, 0, stemHeight * 0.28, 0);
      stem.position.x = Math.cos(angle) * reach * 0.25;
      stem.position.z = Math.sin(angle) * reach * 0.25;
      stem.rotation.z = Math.cos(angle) * 0.5; stem.rotation.x = -Math.sin(angle) * 0.5;
      const leaf = mesh(new THREE.SphereGeometry(1, 12, 8), leafMat, Math.cos(angle) * reach, stemHeight * (0.52 + (i % 4) * 0.1), Math.sin(angle) * reach);
      leaf.scale.set(w * 0.26, 0.018, d * 0.19);
      leaf.rotation.y = -angle; leaf.rotation.z = Math.cos(angle) * 0.45; leaf.rotation.x = Math.sin(angle) * 0.45;
    }
  } else {
    const trunkHeight = stemHeight * 0.68;
    mesh(new THREE.CylinderGeometry(0.045, 0.065, trunkHeight, 10), stemMat, 0, trunkHeight / 2, 0);
    for (let i = 0; i < 14; i++) {
      const angle = i * 2.39996;
      const level = 0.35 + (i / 14) * 0.55;
      const spread = Math.sin(Math.PI * Math.min(1, level * 0.95)) * Math.min(w, d) * 0.36;
      const leaf = mesh(new THREE.SphereGeometry(1, 10, 7), leafMat, Math.sin(angle) * spread, trunkHeight * (0.62 + level * 0.48), Math.cos(angle) * spread);
      leaf.scale.set(w * 0.24, stemHeight * 0.12, d * 0.11);
      leaf.rotation.set(0.25, -angle, Math.sin(angle) * 0.45);
    }
  }

  grow.scale.setScalar(0.5 + 0.5 * growth);
  group.userData.plant = { sway, grow, leafMat, baseColor: healthyBase, dryColor: species.dryColor, species, phase, health, growth };
  return group;
}

export function updatePlantVisual(group, item, weather, elapsed, indoor = true) {
  const data = group?.userData?.plant;
  if (!data) return;
  const windSpeed = Number(weather?.windSpeedMs) || 0;
  const angle = plantSwayAngle({
    windSpeedMs: windSpeed, time: elapsed, phase: data.phase,
    height: item.height || 1, flexibility: data.species.windFlexibility, indoor,
  });
  data.sway.rotation.z = -angle;
  data.sway.rotation.x = angle * 0.28 * Math.sin(elapsed * 1.3 + data.phase);
  const growth = clamp(Number.isFinite(Number(item.growth)) ? Number(item.growth) : PLANT_DEFAULTS.growth, 0.12, 1);
  if (Math.abs(growth - data.growth) > 0.002) {
    data.growth = growth;
    data.grow.scale.setScalar(0.5 + 0.5 * growth);
  }
  const health = clamp(Number.isFinite(Number(item.health)) ? Number(item.health) : PLANT_DEFAULTS.health, 0, 100);
  if (Math.abs(health - data.health) > 0.25) {
    data.health = health;
    data.leafMat.color.copy(leafColor(data.baseColor, health, data.dryColor));
  }
}

export { AIR_DENSITY };
