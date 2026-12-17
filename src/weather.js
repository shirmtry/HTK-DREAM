import { clamp } from './building.js';

export const AIR_DENSITY = 1.225;
export const MAX_WIND_MS = 36;

export const WEATHER_MODES = {
  clear: { id: 'clear', name: 'Nắng', cloudCover: 0.08, rainMmH: 0, lightTransmission: 0.98, gustFactor: 1.15 },
  cloudy: { id: 'cloudy', name: 'Ít mây', cloudCover: 0.48, rainMmH: 0, lightTransmission: 0.72, gustFactor: 1.2 },
  rain: { id: 'rain', name: 'Mưa', cloudCover: 0.84, rainMmH: 12, lightTransmission: 0.36, gustFactor: 1.3 },
  storm: { id: 'storm', name: 'Bão', cloudCover: 0.97, rainMmH: 42, lightTransmission: 0.18, gustFactor: 1.55 },
};
export const WEATHER_LABELS = Object.fromEntries(Object.values(WEATHER_MODES).map(mode => [mode.id, mode.name]));

export const BEAUFORT_SCALE = [
  { max: 0.3, level: 0, name: 'Lặng gió' },
  { max: 1.6, level: 1, name: 'Gió nhẹ' },
  { max: 3.4, level: 2, name: 'Gió nhẹ' },
  { max: 5.5, level: 3, name: 'Gió nhẹ' },
  { max: 8.0, level: 4, name: 'Gió vừa' },
  { max: 10.8, level: 5, name: 'Gió vừa' },
  { max: 13.9, level: 6, name: 'Gió mạnh' },
  { max: 17.2, level: 7, name: 'Gió mạnh' },
  { max: 20.8, level: 8, name: 'Gió mạnh' },
  { max: 24.5, level: 9, name: 'Gió rất mạnh' },
  { max: 28.5, level: 10, name: 'Bão' },
  { max: 32.7, level: 11, name: 'Bão mạnh' },
  { max: Infinity, level: 12, name: 'Bão cuồng phong' },
];

export function windSpeedFromSetting(setting) {
  return clamp(Number(setting) || 0, 0, 100) / 100 * MAX_WIND_MS;
}

export function beaufort(speedMs) {
  const speed = Math.max(0, Number(speedMs) || 0);
  return BEAUFORT_SCALE.find(entry => speed <= entry.max) || BEAUFORT_SCALE.at(-1);
}

/** Dynamic wind pressure q = ½ ρ v² in pascals. */
export function windPressurePa(speedMs) {
  const speed = Math.max(0, Number(speedMs) || 0);
  return 0.5 * AIR_DENSITY * speed * speed;
}

/** Sun position for a fraction of a 24 hour day (0 = 00:00, 0.5 = 12:00). */
export function solarPosition(time) {
  const t = clamp(Number(time) || 0, 0, 1);
  const hour = t * 24;
  const angle = (hour - 6) / 12 * Math.PI;
  const daylight = Math.max(0, Math.sin(angle));
  const elevationDeg = daylight * 68;
  const azimuthDeg = clamp((hour - 6) * 15, 0, 180);
  const horizontal = Math.sin(angle);
  const direction = {
    x: -Math.cos(angle) * 0.9,
    y: Math.max(0.08, daylight * 1.15),
    z: 0.25 + Math.max(0, horizontal) * 0.6,
  };
  const length = Math.hypot(direction.x, direction.y, direction.z) || 1;
  direction.x /= length; direction.y /= length; direction.z /= length;
  return { hour, daylight, elevationDeg, azimuthDeg, direction };
}

export function weatherState({ time = 0.45, mode = 'clear', wind = 35 } = {}) {
  const config = WEATHER_MODES[mode] || WEATHER_MODES.clear;
  const solar = solarPosition(time);
  const cloudCover = clamp(config.cloudCover, 0, 1);
  const irradiance = Math.round(1000 * solar.daylight * config.lightTransmission * (1 - cloudCover * 0.1));
  const windSpeedMs = windSpeedFromSetting(wind);
  const gustMs = windSpeedMs * config.gustFactor;
  const temperatureC = Math.round((20 + 10 * solar.daylight - 2 * cloudCover * 1.4 - (config.rainMmH > 0 ? 2 : 0)) * 10) / 10;
  const hour = Math.floor(solar.hour);
  const minute = Math.floor((solar.hour - hour) * 60);
  const bf = beaufort(windSpeedMs);
  return {
    mode: config.id,
    modeName: config.name,
    hour,
    minute,
    clock: String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0'),
    daylight: solar.daylight,
    sunElevationDeg: solar.elevationDeg,
    sunAzimuthDeg: solar.azimuthDeg,
    sunDirection: solar.direction,
    irradiance,
    temperatureC,
    windSpeedMs,
    gustMs,
    windPressurePa: windPressurePa(windSpeedMs),
    beaufort: bf,
    rainMmH: config.rainMmH,
    rainIntensity: clamp(config.rainMmH / 42, 0, 1),
    cloudCover,
    windSetting: clamp(Number(wind) || 0, 0, 100),
  };
}
