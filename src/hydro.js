import { clamp, SOIL_TYPES } from './building.js';

export const SOIL_ROOT_DEPTH_M = 0.3;
export const DEFAULT_SITE_DRAIN_LPS = 9;

export function soilProfile(soilId) {
  return SOIL_TYPES.find(soil => soil.id === soilId) || SOIL_TYPES[0];
}

/** 1 mm of rain over 1 m² is 1 litre. */
export function roofRunoffLps(rainMmH, areaM2) {
  return Math.max(0, Number(rainMmH) || 0) * Math.max(0, Number(areaM2) || 0) / 3600;
}

export function effectiveGutterCapacityLps({ capacityLps = 4.5, downpipes = 2, blockagePercent = 0 } = {}) {
  return Math.max(0, Number(capacityLps) || 0) * Math.max(0, Number(downpipes) || 0) * (1 - clamp(Number(blockagePercent) || 0, 0, 100) / 100);
}

export function createHydroState({ soilMoisture = 0.28, puddleLiters = 0 } = {}) {
  return {
    soilMoisture: clamp(Number(soilMoisture) || 0, 0, 1),
    puddleLiters: Math.max(0, Number(puddleLiters) || 0),
    cumulativeRainLiters: 0,
    cumulativeInfiltratedLiters: 0,
    cumulativeDrainedLiters: 0,
    cumulativeOverflowLiters: 0,
  };
}

/**
 * Lumped deterministic rainfall/drainage model (bucket model).
 * Roof rain is split between gutters/downpipes and gutter overflow.
 * Downpipe discharge, direct rain and existing puddles can infiltrate into the
 * root zone (limited by soil type, saturation and area), drain via the site
 * stormwater network, or remain as stored surface water (puddles).
 * Every litre is accounted for in the cumulative counters.
 */
export function stepHydro(stateInput, params, dtSeconds) {
  const state = { ...createHydroState(), ...stateInput };
  const dt = clamp(Number(dtSeconds) || 0, 0, 60);
  if (dt === 0) return { state, rates: {}, massBalance: 0 };
  const rainMmH = Math.max(0, Number(params.rainMmH) || 0);
  const roofArea = Math.max(0, Number(params.roofArea) || 0);
  const perviousArea = Math.max(0, Number(params.perviousArea) || 0);
  const imperviousArea = Math.max(0, Number(params.imperviousArea) || 0);
  const siteDrainLps = Number.isFinite(Number(params.siteDrainLps)) ? Math.max(0, Number(params.siteDrainLps)) : DEFAULT_SITE_DRAIN_LPS;
  const soil = soilProfile(params.soil);
  const gutter = params.gutter || {};
  const gutterCapacity = effectiveGutterCapacityLps(gutter);
  const roofFlow = roofRunoffLps(rainMmH, roofArea);
  const roofCaptured = Math.min(roofFlow, gutterCapacity);
  const gutterOverflow = roofFlow - roofCaptured;
  const directPervious = roofRunoffLps(rainMmH, perviousArea);
  const directImpervious = roofRunoffLps(rainMmH, imperviousArea);
  const downpipeFlow = roofCaptured;

  const soilCapacityLiters = perviousArea * SOIL_ROOT_DEPTH_M * 1000;
  const fieldCapacityLiters = soilCapacityLiters * soil.fieldCapacity;
  const availableStorage = Math.max(0, fieldCapacityLiters - state.soilMoisture * soilCapacityLiters);
  const infiltrationCapacity = soil.infiltrationMmH * (perviousArea + imperviousArea * 0.25) / 3600;
  const directInputs = (roofFlow + directPervious + directImpervious) * dt;
  const demandLiters = (directPervious + downpipeFlow) * 0.7 * dt;
  const infiltratedLiters = Math.min(demandLiters, infiltrationCapacity * dt, availableStorage);
  const surfaceInput = gutterOverflow * dt + directImpervious * dt + directPervious * dt * 0.3 + downpipeFlow * 0.3 * dt + (demandLiters - infiltratedLiters);
  const puddlePre = state.puddleLiters + surfaceInput;
  const remainingStorage = Math.max(0, availableStorage - infiltratedLiters);
  const remainingInfiltration = Math.max(0, (infiltrationCapacity - infiltratedLiters / dt) * dt);
  const puddleInfiltrated = Math.min(puddlePre, remainingInfiltration, remainingStorage);
  const afterInfiltration = puddlePre - puddleInfiltrated;
  const drainedLiters = Math.min(afterInfiltration, siteDrainLps * dt);
  const puddleLiters = Math.max(0, afterInfiltration - drainedLiters);
  const totalInfiltrated = infiltratedLiters + puddleInfiltrated;
  const previousPuddle = Math.max(0, Number(stateInput?.puddleLiters) || 0);
  const massBalance = directInputs - (totalInfiltrated + drainedLiters + (puddleLiters - previousPuddle));

  state.soilMoisture = soilCapacityLiters > 0 ? clamp(state.soilMoisture + totalInfiltrated / soilCapacityLiters, 0, 1) : state.soilMoisture;
  state.puddleLiters = puddleLiters;
  state.cumulativeRainLiters += directInputs;
  state.cumulativeInfiltratedLiters += totalInfiltrated;
  state.cumulativeDrainedLiters += drainedLiters;
  state.cumulativeOverflowLiters += gutterOverflow * dt;

  return {
    state,
    rates: {
      roofFlowLps: roofFlow,
      roofCapturedLps: roofCaptured,
      gutterCapacityLps: gutterCapacity,
      gutterOverflowLps: gutterOverflow,
      downpipeFlowLps: downpipeFlow,
      infiltrationLps: totalInfiltrated / dt,
      drainLps: drainedLiters / dt,
      puddleLiters,
      puddleMm: perviousArea > 0 ? puddleLiters / perviousArea : 0,
      soilMoisturePercent: state.soilMoisture * 100,
      fieldCapacityPercent: soil.fieldCapacity * 100,
      rainMmH,
      rainfallLitersPerSecond: roofFlow + directPervious + directImpervious,
    },
    massBalance,
  };
}

export function drainageReport(project, weather) {
  const floors = project.floors || [];
  const top = floors.at(-1);
  const roof = project.building?.roof || {};
  const site = project.site || { width: 30, depth: 26, soil: 'loam' };
  const soil = soilProfile(site.soil);
  const roofArea = top ? (top.width + 2 * (roof.overhang || 0)) * (top.depth + 2 * (roof.overhang || 0)) : 0;
  const houseFootprint = top ? top.width * top.depth : 0;
  const siteArea = (site.width || 30) * (site.depth || 26);
  const perviousArea = Math.max(0, siteArea - houseFootprint * 1.25);
  const imperviousArea = Math.max(0, houseFootprint * 0.25);
  const gutter = roof.gutter || {};
  const result = stepHydro(createHydroState(), {
    rainMmH: weather?.rainMmH || 0,
    roofArea,
    perviousArea,
    imperviousArea,
    soil: soil.id,
    gutter,
  }, 1);
  return {
    ...result.rates,
    roofArea,
    perviousArea,
    imperviousArea,
    soil: soil.id,
    soilName: soil.name,
    infiltrationCapacityMmH: soil.infiltrationMmH,
    fieldCapacityPercent: soil.fieldCapacity * 100,
    gutterCapacityLps: effectiveGutterCapacityLps(gutter),
    designRainMmH: 50,
    designRoofFlowLps: roofRunoffLps(50, roofArea),
  };
}
