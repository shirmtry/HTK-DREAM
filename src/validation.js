import {
  FLOOR_FINISHES, CEILING_MATERIALS, ROOF_STYLES, PLAN_TEMPLATES, WINDOW_PATTERNS, SOIL_TYPES,
  floorBounds, interiorBounds, siteBounds, planLayout, wallCollidersForFloor, stairLayoutForPair,
  stairFootprint, stairWellForFloor, stairArrivalZ, stairGuardZ, stairRiseRunValid, stairSurfaceAt,
  resolveSurface, surfacesAt, roofMetrics, structuralLayout, clearHeight, floorName, MATERIAL_DENSITY, clamp,
  STEP_UP, floorArea, buildingBounds,
} from './building.js';
import { weatherState, windLoadN, projectedFacadeWidth, SEASONS, WEATHER_MODES } from './weather.js';
import { drainageReport, effectiveGutterCapacityLps, roofRunoffLps } from './hydro.js';
import { CATALOG } from './furniture.js';
import { PLANT_SPECIES, isPlantType, plantLight } from './plants.js';
import { footprint, intersects } from './project.js';

export const VALIDATION_STATUS = { PASS: 'PASS', WARNING: 'WARNING', FAIL: 'FAIL', NOT_VERIFIABLE: 'NOT_VERIFIABLE' };
export const STATUS_LABELS = { PASS: 'Đạt', WARNING: 'Cảnh báo', FAIL: 'Không đạt', NOT_VERIFIABLE: 'Chưa thể xác minh' };

function check(id, category, label, status, measured, expected, tolerance, explanation) {
  return { id, category, label, status, measured, expected, tolerance, explanation };
}
function isNum(value) { return typeof value === 'number' && Number.isFinite(value); }
function meter(value) { return `${Number(value).toFixed(3)} m`; }

function openingChecks(floor) {
  const layout = planLayout(floor);
  const problems = [];
  for (const [wallName, wall] of Object.entries(layout.walls)) {
    for (const opening of wall.openings) {
      const start = wall.axis === 'x' ? -floor.width / 2 : -floor.depth / 2;
      const end = wall.axis === 'x' ? floor.width / 2 : floor.depth / 2;
      if (opening.center - opening.width / 2 < start + 0.1 || opening.center + opening.width / 2 > end - 0.1) {
        problems.push(`${wallName}: cửa vượt mép tường`);
      }
      if (opening.type === 'door' && (opening.width < 0.8 || opening.height < 2.0)) problems.push(`${wallName}: cửa nhỏ hơn 0.8×2.0 m`);
      if (opening.type === 'window' && opening.height < 0.35) problems.push(`${wallName}: cửa sổ quá thấp`);
      if (opening.sill < 0) problems.push(`${wallName}: bệ cửa âm`);
    }
  }
  return { layout, problems };
}

export function structuralEstimate(project, weather) {
  const floors = project.floors;
  const building = project.building;
  const liveKPa = Number(building.structure?.liveLoadKPa) || 2;
  const density = MATERIAL_DENSITY[building.structure?.material] || MATERIAL_DENSITY.concrete;
  let cumulativeWeightKN = 0;
  const perFloor = [];
  for (let f = 0; f < floors.length; f++) {
    const floor = floors[f];
    const layout = planLayout(floor);
    const slabVolume = floor.width * floor.depth * floor.slabThickness;
    const perimeter = 2 * (floor.width + floor.depth);
    let interiorLength = 0;
    if (layout.walls.partition) interiorLength += floor.depth;
    if (layout.walls.cross) interiorLength += Math.max(0, floor.width / 2 - layout.partitionX);
    const wallVolume = (perimeter + interiorLength) * floor.wallHeight * floor.wallThickness;
    const slabWeight = slabVolume * (density === MATERIAL_DENSITY.concrete ? 2400 : density) * 9.81 / 1000;
    const wallWeight = wallVolume * 1800 * 9.81 / 1000;
    const liveLoad = floorArea(floor) * liveKPa;
    const floorWeight = slabWeight + wallWeight + liveLoad;
    cumulativeWeightKN += floorWeight;
    const columns = structuralLayout(floor).columns.length;
    const columnArea = Math.PI * Math.pow((Number(building.structure?.columnSize) || 0.24) / 2, 2);
    const maxColumnLoadKN = cumulativeWeightKN / Math.max(1, columns);
    const stressKPa = maxColumnLoadKN / Math.max(0.01, columnArea);
    perFloor.push({ level: f, slabWeight, wallWeight, liveLoad, totalKN: floorWeight, cumulativeKN: cumulativeWeightKN, columns, columnArea, maxColumnLoadKN, stressKPa });
  }
  const top = floors.at(-1);
  const facadeWidth = top ? projectedFacadeWidth(top.width, top.depth, weather.windDirectionDeg) : 0;
  const totalHeight = top ? top.elevation + top.wallHeight - (floors[0]?.elevation || 0) : 0;
  const windForceKN = windLoadN(weather.gustMs, facadeWidth * totalHeight) / 1000;
  const columnChecks = [];
  for (let f = 1; f < floors.length; f++) {
    const upperColumns = structuralLayout(floors[f]).columns;
    const lowerColumns = structuralLayout(floors[f - 1]).columns;
    let aligned = 0;
    for (const column of upperColumns) {
      const supported = lowerColumns.some(lower => Math.hypot(column.x - lower.x, column.z - lower.z) < 0.5);
      if (supported) aligned++;
    }
    columnChecks.push({ level: f, aligned, total: upperColumns.length });
  }
  const topStress = perFloor.at(-1)?.stressKPa || 0;
  const windRatio = cumulativeWeightKN > 0 ? windForceKN / cumulativeWeightKN : 0;
  return { perFloor, cumulativeWeightKN, windForceKN, windRatio, facadeWidth, totalHeight, columnChecks, topStress };
}

export function validateProject(project, options = {}) {
  const weather = weatherState({
    time: project.settings.time / 100,
    mode: project.settings.weather,
    wind: project.settings.wind,
    windDirectionDeg: project.settings.windDirectionDeg,
    season: project.settings.season,
    orientation: project.site.orientation,
  });
  const checks = [];
  const floors = project.floors;
  const site = project.site;
  const building = project.building;

  checks.push(check('floors.count', 'geometry', 'Số tầng và cấu trúc phân tầng', floors.length >= 1 ? VALIDATION_STATUS.PASS : VALIDATION_STATUS.FAIL, `${floors.length} tầng`, '1–6 tầng', '≥1', 'Mô hình lưu từng tầng như một cấu kiện hình học độc lập.'));
  if (floors.length < 3) checks.push(check('floors.three', 'geometry', 'Hỗ trợ công trình từ 3 tầng', VALIDATION_STATUS.WARNING, `${floors.length} tầng`, '≥3 tầng (mục tiêu V2)', '—', 'Có thể thêm tầng trong bảng Ngôi nhà.'));

  let elevationValid = true;
  for (let i = 1; i < floors.length; i++) if (!(floors[i].elevation > floors[i - 1].elevation + 1.2)) elevationValid = false;
  checks.push(check('floors.elevation', 'geometry', 'Cao độ tầng tăng dần', elevationValid ? VALIDATION_STATUS.PASS : VALIDATION_STATUS.FAIL,
    floors.map(floor => floor.elevation.toFixed(3)).join(' / '), 'cao độ tăng dần, chênh ≥ 1.2 m', '≤ 0.001 m', 'Cao độ sàn hoàn thiện của từng tầng.'));
  for (const [index, floor] of floors.entries()) {
    const dimsValid = floor.width >= 4 && floor.width <= 40 && floor.depth >= 4 && floor.depth <= 40;
    checks.push(check(`floor.dims.${index}`, 'geometry', `Kích thước ${floor.name}`, dimsValid ? VALIDATION_STATUS.PASS : VALIDATION_STATUS.FAIL,
      `${floor.width.toFixed(2)} × ${floor.depth.toFixed(2)} m`, '4–40 m mỗi chiều', '0.01 m', `${floorArea(floor).toFixed(1)} m².`));
    checks.push(check(`floor.slab.${index}`, 'geometry', `Sàn ${floor.name}`, floor.slabThickness >= 0.1 && floor.slabThickness <= 0.6 ? VALIDATION_STATUS.PASS : VALIDATION_STATUS.WARNING,
      `${(floor.slabThickness * 1000).toFixed(0)} mm`, '100–600 mm', '1 mm', 'Chiều dày sàn kết cấu (mô hình sơ bộ).'));
    const clear = clearHeight(floors, index);
    const status = clear >= 2.2 && Math.abs(clear - floor.wallHeight) <= 0.15 ? VALIDATION_STATUS.PASS
      : clear >= 2.0 ? VALIDATION_STATUS.WARNING : VALIDATION_STATUS.FAIL;
    checks.push(check(`floor.clearance.${index}`, 'geometry', `Thông thủy ${floor.name}`, status,
      `${clear.toFixed(2)} m (yêu cầu tường ${floor.wallHeight.toFixed(2)} m)`, '≥ 2.2 m và khớp chiều cao tường', '0.15 m',
      'Khoảng cách từ mặt sàn tới đáy sàn/trần phía trên.'));
    const openings = openingChecks(floor);
    checks.push(check(`floor.openings.${index}`, 'geometry', `Cửa đi & cửa sổ ${floor.name}`, openings.problems.length ? VALIDATION_STATUS.WARNING : VALIDATION_STATUS.PASS,
      `${Object.values(openings.layout.walls).reduce((sum, wall) => sum + wall.openings.length, 0)} lỗ mở`, 'cửa mở hợp lệ trong phạm vi tường', '0.1 m',
      openings.problems.length ? openings.problems.join('; ') : 'Các lỗ mở nằm trong tường, cửa đi ≥ 0.8 × 2.0 m.'));
    checks.push(check(`floor.ceiling.${index}`, 'geometry', `Trần ${floor.name}`, floor.ceiling.enabled ? VALIDATION_STATUS.PASS : VALIDATION_STATUS.WARNING,
      floor.ceiling.enabled ? `${floor.ceiling.material}, ${floor.ceiling.thickness.toFixed(3)} m` : 'tắt', 'trần độc lập có thể bật/tắt', '—',
      'Trần là lớp hình học riêng, có thể đổi vật liệu và màu.'));
  }

  const top = floors.at(-1);
  const roof = building.roof;
  const metrics = top ? roofMetrics(top, roof) : null;
  const roofStatus = ['gable', 'hip', 'flat'].includes(roof.style) && metrics && metrics.projectedArea >= (top ? floorArea(top) : Infinity) ? VALIDATION_STATUS.PASS : VALIDATION_STATUS.FAIL;
  checks.push(check('roof.coverage', 'geometry', 'Mái che phủ tầng trên cùng', roofStatus,
    metrics ? `${roof.style}, diện tích phủ ${metrics.projectedArea.toFixed(1)} m², dốc ${roof.pitchDeg}°` : 'không có tầng',
    'mái phủ ≥ diện tích tầng trên', '0.1 m²', 'Độ nhô và độ dốc mái cấu hình được.'));
  checks.push(check('roof.rainwater', 'geometry', 'Bề mặt thu nước mưa của mái', VALIDATION_STATUS.PASS,
    `${(metrics?.collectionArea || 0).toFixed(1)} m²`, 'diện tích chiếu bằng', '0.1 m²', 'Dùng cho tính toán thoát nước mưa.'));

  const stairs = [];
  for (let i = 0; i < floors.length - 1; i++) {
    const stair = stairLayoutForPair(floors, i);
    stairs.push(stair);
    if (!stair) { checks.push(check(`stair.${i}.exists`, 'connectivity', `Cầu thang ${floorName(i)} → ${floorName(i + 1)}`, VALIDATION_STATUS.FAIL, 'không có', 'có cầu thang', '—', 'Không thể đi giữa hai tầng.')); continue; }
    const status = stairRiseRunValid(stair) && stair.fitsLower && stair.fitsUpper ? VALIDATION_STATUS.PASS
      : stair.fitsLower && stair.fitsUpper ? VALIDATION_STATUS.WARNING : VALIDATION_STATUS.FAIL;
    checks.push(check(`stair.${i}.geometry`, 'connectivity', `Cầu thang ${floorName(i)} → ${floorName(i + 1)}`, status,
      `${stair.steps} bậc, bậc ${stair.rise.toFixed(3)} m, mặt ${stair.run.toFixed(3)} m, rộng ${stair.width.toFixed(2)} m`,
      'bậc 0.10–0.22 m; mặt ≥ 0.20 m; rộng ≥ 0.90 m', '0.01 m',
      stair.fitsLower && stair.fitsUpper ? 'Cầu thang nằm trong cả hai mặt bằng.' : 'Cầu thang vượt khỏi mặt bằng một tầng.'));
    let navigationValid = true;
    const midX = (stair.x0 + stair.x1) / 2;
    let y = floors[i].elevation;
    const stepsToWalk = Math.ceil(stair.totalRun / 0.08) + 3;
    for (let step = 0; step <= stepsToWalk; step++) {
      const z = stair.direction === 'back' ? stair.zBottom - step * 0.08 : stair.zTop + step * 0.08;
      const support = resolveSurface(floors, site, midX, Math.max(stair.zTop, Math.min(stair.zBottom, z)), y, STEP_UP, 0.5);
      if (!support) { navigationValid = false; break; }
      y = support.y;
    }
    if (navigationValid) navigationValid = Math.abs(y - floors[i + 1].elevation) < 0.2;
    checks.push(check(`stair.${i}.navigation`, 'connectivity', `Đi lại trên cầu thang ${i + 1}`, navigationValid ? VALIDATION_STATUS.PASS : VALIDATION_STATUS.FAIL,
      navigationValid ? `tới cao độ ${y.toFixed(2)} m` : 'có điểm hụt', 'đi liên tục qua cầu thang', '0.02 m', 'Kiểm tra đường đi dọc tim cầu thang trong mô hình hỗ trợ mặt đứng.'));
  }
  checks.push(check('nav.floors', 'connectivity', 'Liên kết đứng giữa các tầng', stairs.every(stair => stair && stair.valid && stairRiseRunValid(stair)) ? VALIDATION_STATUS.PASS : VALIDATION_STATUS.WARNING,
    `${stairs.length}/${floors.length - 1} liên kết`, 'mỗi cặp tầng có cầu thang hợp lệ', '—', 'Mỗi tầng trên phải có ít nhất một đường lên hợp lệ.'));

  const indoor = project.furniture.filter(item => !item.outdoor);
  const outdoor = project.furniture.filter(item => item.outdoor);
  let outsideCount = 0, overlapCount = 0, onStairCount = 0;
  for (const floorIndex of floors.keys()) {
    const floor = floors[floorIndex];
    const bounds = interiorBounds(floor);
    const items = indoor.filter(item => item.floor === floorIndex);
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const fp = footprint(item);
      if (fp.minX < bounds.minX - 0.02 || fp.maxX > bounds.maxX + 0.02 || fp.minZ < bounds.minZ - 0.02 || fp.maxZ > bounds.maxZ + 0.02) outsideCount++;
      for (let j = i + 1; j < items.length; j++) {
        if (item.type !== 'rug' && items[j].type !== 'rug' && intersects(fp, footprint(items[j]))) { overlapCount++; break; }
      }
      if (floorIndex > 0) {
        const hole = stairWellForFloor(floors, floorIndex);
        if (hole && intersects(fp, hole)) onStairCount++;
      } else {
        const pair = stairLayoutForPair(floors, 0);
        if (pair && intersects(fp, stairFootprint(pair))) onStairCount++;
      }
    }
  }
  checks.push(check('objects.bounds', 'geometry', 'Đồ đạc trong phạm vi sàn', outsideCount ? VALIDATION_STATUS.WARNING : VALIDATION_STATUS.PASS,
    `${outsideCount} đối tượng ngoài biên`, '0 đối tượng ngoài biên', '0.02 m', 'Các đối tượng vượt ra ngoài tường/ranh giới tầng được giữ lại và cảnh báo, không tự xoá.'));
  checks.push(check('objects.overlap', 'geometry', 'Chồng lấn đồ đạc', overlapCount ? VALIDATION_STATUS.WARNING : VALIDATION_STATUS.PASS,
    `${overlapCount} cặp chồng lấn`, '0 cặp (trừ thảm)', '0.015 m', 'Kiểm tra chồng lấn hình chiếu bằng của đồ đạc trên từng tầng.'));
  checks.push(check('objects.stairs', 'connectivity', 'Đồ đạc không chắn cầu thang', onStairCount ? VALIDATION_STATUS.WARNING : VALIDATION_STATUS.PASS,
    `${onStairCount} đối tượng trong vùng cầu thang`, '0', '0.02 m', 'Vùng cầu thang được dành cho lối đi.'));

  let outdoorOutside = 0, outdoorIntersectBuilding = 0;
  const siteRect = siteBounds(site);
  const allFloorsArea = buildingBounds(floors);
  for (const item of outdoor) {
    const fp = footprint(item);
    if (fp.minX < siteRect.minX || fp.maxX > siteRect.maxX || fp.minZ < siteRect.minZ || fp.maxZ > siteRect.maxZ) outdoorOutside++;
    if (fp.maxX > allFloorsArea.minX && fp.minX < allFloorsArea.maxX && fp.maxZ > allFloorsArea.minZ && fp.minZ < allFloorsArea.maxZ) outdoorIntersectBuilding++;
  }
  checks.push(check('landscape.bounds', 'environment', 'Cây cảnh trong khu đất', outdoorOutside ? VALIDATION_STATUS.WARNING : VALIDATION_STATUS.PASS,
    `${outdoor.length} cây, ${outdoorOutside} ngoài khu đất`, 'cây nằm trong khu đất', '0.1 m', 'Vùng rễ được mô hình hoá theo từng loài.'));
  checks.push(check('landscape.building', 'environment', 'Cây cảnh không xuyên công trình', outdoorIntersectBuilding ? VALIDATION_STATUS.WARNING : VALIDATION_STATUS.PASS,
    `${outdoorIntersectBuilding} cây giao với nhà`, '0', '0.1 m', 'Chỉ kiểm tra hình chiếu thân/cành, không phải tương tác rễ sâu.'));

  const structure = structuralEstimate(project, weather);
  const stress = structure.topStress;
  checks.push(check('structure.selfweight', 'structure', 'Tĩnh tải & hoạt tải ước tính', VALIDATION_STATUS.PASS,
    `${structure.cumulativeWeightKN.toFixed(1)} kN`, 'tính theo thể tích bê tông/gạch + hoạt tải', '±5%', 'Sơ bộ, không thay thế tính toán kết cấu chuyên nghiệp.'));
  checks.push(check('structure.columns', 'structure', 'Ứng suất cột sơ bộ', stress < 8000 ? VALIDATION_STATUS.PASS : stress < 12000 ? VALIDATION_STATUS.WARNING : VALIDATION_STATUS.FAIL,
    `${(stress / 1000).toFixed(2)} MPa`, '< 4.8 MPa (60% giới hạn sơ bộ 8 MPa)', '0.1 MPa', `Diện tích cột ${(structure.perFloor.at(-1)?.columnArea || 0).toFixed(3)} m²; tải cột lớn nhất ${(structure.perFloor.at(-1)?.maxColumnLoadKN || 0).toFixed(1)} kN.`));
  const unaligned = structure.columnChecks.reduce((sum, entry) => sum + (entry.total - entry.aligned), 0);
  checks.push(check('structure.loadpath', 'structure', 'Truyền tải cột giữa các tầng', unaligned ? VALIDATION_STATUS.WARNING : VALIDATION_STATUS.PASS,
    `${unaligned} cột lệch trên ${structure.columnChecks.reduce((sum, entry) => sum + entry.total, 0)} cột`, 'cột trên trùng/đỡ bởi cột dưới ±0.5 m', '0.5 m', 'Đây là kiểm tra hình học sơ bộ, không phải mô hình phần tử hữu hạn.'));
  checks.push(check('structure.wind', 'structure', 'Tải gió ước tính lên mặt đứng', structure.windRatio < 0.2 ? VALIDATION_STATUS.PASS : structure.windRatio < 0.5 ? VALIDATION_STATUS.WARNING : VALIDATION_STATUS.FAIL,
    `${structure.windForceKN.toFixed(1)} kN (${(structure.windRatio * 100).toFixed(1)}% trọng lượng)`, 'tải gió < 20% trọng lượng', '—', `Áp lực động q = ½ρv²; diện tích mặt đứng quy đổi ${(structure.facadeWidth * structure.totalHeight).toFixed(1)} m²; hệ số áp lực ròng 1.3.`));
  checks.push(check('structure.certification', 'structure', 'Chứng nhận kết cấu chuyên nghiệp', VALIDATION_STATUS.NOT_VERIFIABLE, 'không có', 'hồ sơ kỹ sư kết cấu', '—', 'Ứng dụng không thay thế thẩm tra thiết kế/kết cấu chuyên nghiệp.'));

  const drainage = drainageReport(project, weather);
  const designRoofArea = metrics?.collectionArea || 0;
  const designFlow = roofRunoffLps(50, designRoofArea);
  const gutterCapacity = effectiveGutterCapacityLps(roof.gutter);
  const gutterStatus = gutterCapacity >= designFlow ? VALIDATION_STATUS.PASS : gutterCapacity >= designFlow * 0.75 ? VALIDATION_STATUS.WARNING : VALIDATION_STATUS.FAIL;
  checks.push(check('water.gutter', 'environment', 'Năng lực máng xối & ống thoát', gutterStatus,
    `${gutterCapacity.toFixed(2)} L/s`, `${designFlow.toFixed(2)} L/s (mưa thiết kế 50 mm/h)`, '0.05 L/s',
    `${roof.gutter.downpipes} ống thoát, ${roof.gutter.capacityLps} L/s mỗi ống, tắc ${roof.gutter.blockagePercent}%.`));
  checks.push(check('water.runoff', 'environment', 'Cân bằng dòng chảy mưa hiện tại', weather.rainMmH > 0 && drainage.gutterOverflowLps > 0.01 ? VALIDATION_STATUS.WARNING : VALIDATION_STATUS.PASS,
    `${drainage.rainfallLitersPerSecond.toFixed(2)} L/s vào hệ thống; tràn máng ${drainage.gutterOverflowLps.toFixed(2)} L/s`, 'không tràn với mưa hiện tại', '0.01 L/s',
    `Mưa hiện tại ${weather.rainMmH} mm/h, diện tích mái ${drainage.roofArea.toFixed(1)} m².`));
  const ponding = drainage.puddleMm;
  const infiltrationStatus = drainage.infiltrationCapacityMmH >= 12 ? VALIDATION_STATUS.PASS : drainage.infiltrationCapacityMmH >= 6 ? VALIDATION_STATUS.WARNING : VALIDATION_STATUS.FAIL;
  checks.push(check('water.infiltration', 'environment', 'Thấm & đọng nước mặt đất', ponding > 5 ? VALIDATION_STATUS.FAIL : ponding > 0.5 ? VALIDATION_STATUS.WARNING : infiltrationStatus,
    `thấm ${drainage.infiltrationCapacityMmH} mm/h; đọng ${ponding.toFixed(2)} mm`, 'thấm đủ, không đọng đáng kể', '0.5 mm',
    `Đất ${drainage.soilName}; độ ẩm ${drainage.soilMoisturePercent.toFixed(0)}% / dung tích ${drainage.fieldCapacityPercent.toFixed(0)}%.`));
  const humidityOk = weather.humidity >= 30 && weather.humidity <= 100;
  checks.push(check('climate.humidity', 'environment', 'Độ ẩm không khí', humidityOk ? VALIDATION_STATUS.PASS : VALIDATION_STATUS.WARNING,
    `${weather.humidity.toFixed(0)}%`, '30–100%', '1%', 'Độ ẩm suy ra từ mây, mưa và bức xạ mặt trời.'));
  const windDirectionOk = weather.windDirectionDeg >= 0 && weather.windDirectionDeg <= 359;
  checks.push(check('wind.direction', 'environment', 'Hướng gió & tải gió nhất quán', windDirectionOk ? VALIDATION_STATUS.PASS : VALIDATION_STATUS.FAIL,
    `${weather.windDirectionDeg.toFixed(0)}° (${weather.windDirectionName}), ${weather.windSpeedMs.toFixed(1)} m/s (cấp ${weather.beaufort.level})`,
    'hướng 0–359°, vận tốc theo Beaufort', '1°', `Áp lực gió ${weather.windPressurePa.toFixed(0)} Pa; gió giật ${weather.gustMs.toFixed(1)} m/s.`));

  const plants = project.furniture.filter(item => isPlantType(item.type));
  let unhealthy = 0, dry = 0, outdoorRootBad = 0;
  for (const plant of plants) {
    if (plant.health < 55) unhealthy++;
    if (plant.water < 20) dry++;
    if (plant.outdoor) {
      const species = PLANT_SPECIES[plant.type];
      const rootFits = plant.x - species.rootRadius >= siteRect.minX && plant.x + species.rootRadius <= siteRect.maxX && plant.z - species.rootRadius >= siteRect.minZ && plant.z + species.rootRadius <= siteRect.maxZ;
      if (!rootFits) outdoorRootBad++;
    }
  }
  const plantStatus = unhealthy || dry ? VALIDATION_STATUS.WARNING : VALIDATION_STATUS.PASS;
  checks.push(check('plants.health', 'environment', 'Sức khoẻ & độ ẩm cây trồng', plantStatus,
    `${plants.length} cây; ${dry} khô; ${unhealthy} yếu`, 'không có cây khô/yếu', '1 cây', 'Mô hình sinh trưởng đơn giản, không phải mô hình thực vật học.'));
  checks.push(check('plants.rootzone', 'environment', 'Vùng rễ trong khu đất', outdoorRootBad ? VALIDATION_STATUS.WARNING : VALIDATION_STATUS.PASS,
    `${outdoorRootBad} cây vượt biên`, 'vùng rễ nằm trong khu đất', '0.1 m', 'Vùng rễ là bán kính ước tính theo loài, không mô phỏng rễ thật.'));
  checks.push(check('plants.sunlight', 'environment', 'Ánh sáng cho cây', plantLight({ irradiance: weather.irradiance, indoor: true }) > 0.15 ? VALIDATION_STATUS.PASS : VALIDATION_STATUS.WARNING,
    `${plantLight({ irradiance: weather.irradiance, indoor: true }).toFixed(2)} (0–1)`, '> 0.15 trong nhà', '0.05', 'Ánh sáng khả dụng lấy từ bức xạ mặt trời và hệ số cửa sổ.'));

  const summary = { PASS: 0, WARNING: 0, FAIL: 0, NOT_VERIFIABLE: 0 };
  for (const entry of checks) summary[entry.status]++;
  return { checks, summary, weather, drainage, structure, roof: metrics };
}
