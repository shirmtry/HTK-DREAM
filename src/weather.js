import { clamp, cardinalDirection } from './building.js';

export const AIR_DENSITY = 1.225;
export const MAX_WIND_MS = 36;
export const SITE_LATITUDE_DEG = 16;
export const WIND_NET_PRESSURE_COEFFICIENT = 1.3;

export const WEATHER_MODES = {
  clear: { id: 'clear', name: 'Nắng', cloudCover: 0.08, rainMmH: 0, lightTransmission: 0.98, gustFactor: 1.15 },
  cloudy: { id: 'cloudy', name: 'Ít mây', cloudCover: 0.48, rainMmH: 0, lightTransmission: 0.72, gustFactor: 1.2 },
  rain: { id: 'rain', name: 'Mưa', cloudCover: 0.84, rainMmH: 12, lightTransmission: 0.36, gustFactor: 1.3 },
  storm: { id: 'storm', name: 'Bão', cloudCover: 0.97, rainMmH: 42, lightTransmission: 0.18, gustFactor: 1.55 },
};
export const WEATHER_LABELS = Object.fromEntries(Object.values(WEATHER_MODES).map(mode => [mode.id, mode.name]));

export const SEASONS = {
  spring: { id: 'spring', name: 'Xuân', declinationDeg: 0, dayLengthHours: 12.1, temperatureOffset: 0 },
  summer: { id: 'summer', name: 'Hè', declinationDeg: 23.44, dayLengthHours: 12.9, temperatureOffset: 3 },
  autumn: { id: 'autumn', name: 'Thu', declinationDeg: 0, dayLengthHours: 12.0, temperatureOffset: 0 },
  winter: { id: 'winter', name: 'Đông', declinationDeg: -23.44, dayLengthHours: 10.9, temperatureOffset: -2.5 },
};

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

export function windPressurePa(speedMs) {
  const speed = Math.max(0, Number(speedMs) || 0);
  return 0.5 * AIR_DENSITY * speed * speed;
}

/** Wind direction is the compass heading the wind blows toward. 0 = north (-Z), 90 = east (+X). */
export function windDirectionVector(degrees) {
  const rad = ((Number(degrees) || 0) % 360 + 360) % 360 * Math.PI / 180;
  return { x: Math.sin(rad), z: -Math.cos(rad) };
}

export function windLoadN(speedMs, facadeAreaM2, netCoefficient = WIND_NET_PRESSURE_COEFFICIENT) {
  return windPressurePa(speedMs) * Math.max(0, netCoefficient) * Math.max(0, Number(facadeAreaM2) || 0);
}

/** Projected facade width perpendicular to a compass wind direction. */
export function projectedFacadeWidth(width, depth, windDirectionDeg) {
  const rad = ((Number(windDirectionDeg) || 0) % 360 + 360) % 360 * Math.PI / 180;
  return Math.abs(width * Math.sin(rad)) + Math.abs(depth * Math.cos(rad));
}

export function solarPosition(time, season = 'summer', orientationDeg = 0) {
  const config = SEASONS[season] || SEASONS.summer;
  const t = clamp(Number(time) || 0, 0, 1);
  const hour = t * 24;
  const sunrise = 12 - config.dayLengthHours / 2;
  const sunset = 12 + config.dayLengthHours / 2;
  const daylight = hour >= sunrise && hour <= sunset ? Math.sin(Math.PI * (hour - sunrise) / config.dayLengthHours) : 0;
  const latitudeRad = SITE_LATITUDE_DEG * Math.PI / 180;
  const declinationRad = config.declinationDeg * Math.PI / 180;
  const peakElevation = clamp(90 - SITE_LATITUDE_DEG + config.declinationDeg, 10, 88);
  const elevationDeg = Math.max(0, daylight * peakElevation);
  const azimuthDeg = clamp((hour - sunrise) / config.dayLengthHours * 180 + 90 - (Number(orientationDeg) || 0), -360, 720);
  const azRad = ((azimuthDeg % 360) + 360) % 360 * Math.PI / 180;
  const direction = {
    x: Math.sin(azRad),
    y: Math.max(0.08, daylight * 1.15),
    z: -Math.cos(azRad),
  };
  const length = Math.hypot(direction.x, direction.y, direction.z) || 1;
  direction.x /= length; direction.y /= length; direction.z /= length;
  const hourInteger = Math.floor(hour);
  const minute = Math.floor((hour - hourInteger) * 60);
  return {
    hour, minute, hourInteger, daylight, elevationDeg, azimuthDeg,
    sunriseHours: sunrise, sunsetHours: sunset, dayLengthHours: config.dayLengthHours,
    season: config.id, seasonName: config.name, direction,
    clock: String(hourInteger).padStart(2, '0') + ':' + String(minute).padStart(2, '0'),
  };
}

export function weatherState({
  time = 0.45, mode = 'clear', wind = 35, windDirectionDeg = 225, season = 'summer', orientation = 0,
} = {}) {
  const config = WEATHER_MODES[mode] || WEATHER_MODES.clear;
  const seasonConfig = SEASONS[season] || SEASONS.summer;
  const solar = solarPosition(time, seasonConfig.id, orientation);
  const cloudCover = clamp(config.cloudCover, 0, 1);
  const irradiance = Math.round(1000 * solar.daylight * config.lightTransmission * (1 - cloudCover * 0.1));
  const windSpeedMs = windSpeedFromSetting(wind);
  const gustMs = windSpeedMs * config.gustFactor;
  const rainIntensity = clamp(config.rainMmH / 42, 0, 1);
  const humidity = clamp(58 + cloudCover * 22 + rainIntensity * 10 - solar.daylight * 10, 30, 100);
  const temperatureC = Math.round((20 + 10 * solar.daylight - 2 * cloudCover * 1.4 - (config.rainMmH > 0 ? 2 : 0) + seasonConfig.temperatureOffset) * 10) / 10;
  const bf = beaufort(windSpeedMs);
  const vector = windDirectionVector(windDirectionDeg);
  return {
    mode: config.id,
    modeName: config.name,
    clock: solar.clock,
    hour: solar.hour,
    minute: solar.minute,
    daylight: solar.daylight,
    sunElevationDeg: solar.elevationDeg,
    sunAzimuthDeg: solar.azimuthDeg,
    sunDirection: solar.direction,
    sunriseHours: solar.sunriseHours,
    sunsetHours: solar.sunsetHours,
    dayLengthHours: solar.dayLengthHours,
    season: seasonConfig.id,
    seasonName: seasonConfig.name,
    irradiance,
    temperatureC,
    humidity,
    windSpeedMs,
    gustMs,
    windPressurePa: windPressurePa(windSpeedMs),
    windDirectionDeg: ((Number(windDirectionDeg) || 0) % 360 + 360) % 360,
    windDirectionName: cardinalDirection(windDirectionDeg),
    windDirectionVector: vector,
    beaufort: bf,
    rainMmH: config.rainMmH,
    rainIntensity,
    cloudCover,
    windSetting: clamp(Number(wind) || 0, 0, 100),
  };
}
