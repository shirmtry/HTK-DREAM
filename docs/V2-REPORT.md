# HTK DREAM V2 — Báo cáo triển khai và kiểm chứng

Ngày lập: 2026-12-17  
Nhánh: `feat/htk-dream-realism-v2`  
Phiên bản: `2.0.0` — **đã phát hành** tại https://github.com/shirmtry/HTK-DREAM/releases/tag/v2.0.0
Pull request: https://github.com/shirmtry/HTK-DREAM/pull/1 (**đã merge** vào `main`)

## 1. Trạng thái phục hồi

Phiên làm việc bị ngắt giữa lúc hoàn thiện editor V2. Khi phục hồi, nhánh chứa **11 tệp thay đổi** (9 tệp đã theo dõi + `src/hydro.js`, `src/validation.js` mới). Không có tệp bị hỏng; ứng dụng build được và chạy được. Việc còn dở khi ngắt là kiểm tra round-trip chuẩn hoá dự án và hoàn tất kiểm thử V2.

Đã hoàn tất:
- Kiểm tra round-trip JSON: dữ liệu V2 mặc định chuẩn hoá lại **giống tuyệt đối** (`diff = 0`).
- Migration V1 → V2 và bản lưu “V2 nhà đơn” → V2 nhiều tầng.
- Sửa lỗi cầu thang chồng nhau: chuyển thành cầu thang switchback hai phía có chiếu nghỉ.
- Hoàn thiện editor tầng, mặt cắt, mái, thoát nước, cây cảnh, validation, E2E và đóng gói.

## 2. Kiến trúc trước V2 (audit)

Bản v1.0.0:
- Mô hình dữ liệu phẳng: `{ house: {width,depth,height}, furniture[], npcs[] }`; chỉ một cao độ sàn.
- Hình học: tường bị cắt ngắn 0,65 m khi bật cutaway, không có trần, không có tầng trên, không có móng/cột/dầm.
- Không có cầu thang, không có kiểm tra đứng, không có mô hình nước/gió/mùa.
- Cây chỉ là khối trang trí tĩnh, không có trạng thái sinh trưởng hay phản ứng gió.
- Kiểm thử chỉ bao phủ dữ liệu và một số kiểm tra đồ đạc/NPC.
- Rủi ro migration: dữ liệu V1 phải được nâng cấp, không được mất đồ đạc/NPC hoặc định danh.

Các giới hạn v1 được xử lý trong V2 hoặc ghi nhận tại mục 9.

## 3. Đặc tả dữ liệu V2

Phân cấp:

```text
project
├─ version: 2
├─ site { width, depth, groundElevation, orientation, soil, soilMoisture }
├─ building
│  ├─ roof { style: gable|hip|flat, pitchDeg, overhang, material, color,
│  │         gutter { capacityLps, downpipes, blockagePercent } }
│  ├─ foundation { slabThickness, footingWidth, footingDepth, material, color }
│  └─ structure { material, liveLoadKPa, columnSize, beamDepth }
├─ floors[] (1..6, thứ tự từ thấp lên)
│  ├─ id, name, level
│  ├─ elevation (m), width, depth
│  ├─ slabThickness, wallHeight, wallThickness, wallColor
│  ├─ plan: rooms|studio|open, windowPattern: full|large|minimal, balcony
│  ├─ floorFinish { material, color }
│  ├─ ceiling { enabled, material, color, thickness }
│  └─ rooms[] (sinh từ mẫu mặt bằng)
├─ furniture[] { id, type, name, x, z, floor, rotation, width, depth, height, color,
│                outdoor, growth?, water?, health? }
├─ npcs[] { id, name, x, z, floor, rotation, color, behavior, speed }
└─ settings { time, season, weather, wind, windDirectionDeg, grid, section,
              isolateFloor, showRoof, showCeilings, showSlabs, showWalls,
              showStructure, shadows, animateNPCs, snap, growPlants, activeFloor }
```

Tất cả kích thước dùng **mét**. Tầng là cấu kiện hình học độc lập (không phải nhãn). Đồ đạc và NPC tham chiếu tầng bằng chỉ số tầng; cây ngoài trời có `outdoor: true` và nằm trong khu đất.

## 4. Báo cáo triển khai

### 4.1 Tầng, sàn, trần, tường, lỗ mở
- Sàn từng tầng có cao độ, chiều dày, vật liệu và lỗ chờ cầu thang thật (`subtractRect`).
- Trần là lớp hình học riêng theo tầng: bật/tắt, vật liệu, màu, độ dày; có lỗ cho cầu thang đi lên.
- Tường ngoài và tường trong dày theo tầng; lỗ cửa đi/cửa sổ được cắt thật; collider tương ứng (cửa mở cho người đi, kính cửa sổ vẫn chắn).
- Mẫu mặt bằng `rooms` (4 phòng), `studio` (2 khu), `open` (1 không gian); hệ cửa sổ `full/large/minimal`; ban công theo tầng.
- Editor cây tầng: chọn, thêm, nhân bản, xóa, đổi tên, đổi kích thước/cao độ/vật liệu. Đổi kích thước **không reset đồ đạc**; chỉ dời các đối tượng vượt biên vào trong.

### 4.2 Móng, kết cấu, mái, cầu thang
- Móng + footing; cột và dầm sơ bộ theo cấu hình.
- Mái dốc 2 mái, hip, mái bằng sân thượng; độ dốc/độ nhô/màu cấu hình; máng xối và ống thoát.
- Cầu thang switchback: chuyến chẵn phía tây hướng bắc, chuyến lẻ phía đông hướng nam; bậc, mặt bậc, lan can, chiếu nghỉ; lỗ sàn mỗi tầng.
- Ba chế độ hiển thị: đầy đủ, mặt cắt theo tầng, mặt cắt dọc; chỉ hiện tầng đang chọn; ẩn/hiện mái, trần, sàn, tường, kết cấu.

### 4.3 Thời tiết, nước, cây trồng
- Nắng theo giờ/mùa/hướng nhà; bầu trời, bóng đổ, sao ban đêm.
- Mưa và thoát nước: dòng mái, năng lực gutter, tràn, thấm, đọng, độ ẩm đất; vũng nước hiển thị theo trạng thái mô phỏng.
- Gió có hướng, giật, áp lực động, tải mặt đứng; mây/mưa/cây phản ứng theo hướng.
- Cây trong nhà và ngoài trời: tăng trưởng, nước, sức khỏe, uốn gió, vùng rễ/tán; tưới nước trong bảng thuộc tính.

### 4.4 Validation, lưu trữ, đóng gói
- Engine `src/validation.js` thuần dữ liệu, trả về 4 trạng thái và các trường đo/kỳ vọng/dung sai/giải thích.
- Autosave/localStorage, import/export JSON V2, migration V1, undo/redo.
- Electron offline, installer NSIS và portable ZIP; E2E desktop trên bản dev, bản cài và bản portable.

### 4.5 Các tệp thay đổi chính

| Tệp | Mục đích |
| --- | --- |
| `src/project.js` | Schema V2, migration V1/V2 cũ, chuẩn hoá, quản lý tầng, lịch sử |
| `src/building.js` | Toán học tầng, mặt bằng, cửa, cầu thang đôi, mái, vùng đi lại |
| `src/architecture.js` | Dựng hình đầy đủ nhiều tầng, section, kết cấu, móng, mái, gutter |
| `src/furniture.js` | Thêm cây ngoài trời, bố trí nội thất 3 tầng tránh lỗ cầu thang |
| `src/plants.js` | Loài cây, tăng trưởng/nước/sức khỏe, phản ứng gió, hình học cây |
| `src/weather.js` | Mặt trời/mùa/hướng, mây mưa, gió, Beaufort, tải gió |
| `src/hydro.js` | Mô hình nước mưa/máng/thấm/đọng, cân bằng khối lượng (mới) |
| `src/validation.js` | Engine kiểm tra hình học/đứng/kết cấu/môi trường (mới) |
| `src/main.js` | UI/editor/cảnh 3D/thời tiết/cây/NPC/lưu trữ/diagnostics |
| `index.html`, `src/style.css` | Cây tầng, bảng kiểm tra, điều khiển mái/nước/mùa/mặt cắt, sân vườn |
| `scripts/verify-browser.mjs`, `scripts/verify-desktop.mjs` | E2E V2 |

## 5. Kiểm chứng vật lý

### 5.1 Mô hình đã triển khai (có kiểm thử)

- **Mặt trời:** thời gian 24 h, mùa thay đổi độ dài ngày/độ cao mặt trời; hướng nhà quay phương vị; bức xạ `E ≈ 1000 × daylight × transmission × cloud`, đêm bằng 0.
- **Mưa:** `1 mm trên 1 m² = 1 L`; lưu lượng mái `Q = rain(mm/h) × A(m²) / 3600`; năng lực gutter `capacity × downpipes × (1 − blockage)`; nước dư → tràn → đọng; thấm giới hạn bởi loại đất/diện tích/độ ẩm; có **cân bằng khối lượng** trong `stepHydro`.
- **Gió:** `q = ½ρv²` với `ρ = 1.225 kg/m³`; gió giật theo hệ số mode; Beaufort 0–12; tải mặt đứng sơ bộ `F = q × 1.3 × A_chiếu`; hướng gió vector đơn vị.
- **Kết cấu:** tĩnh tải bê tông/gạch từ thể tích × khối lượng riêng, hoạt tải `kN/m²`, ứng suất cột sơ bộ, kiểm tra cột trên có cột dưới đỡ trong ±0,5 m; **chỉ là ước tính**, có mục NOT_VERIFIABLE cho chứng nhận kỹ sư.
- **Cây:** tăng trưởng logistic giới hạn bởi ánh sáng/nước/sức khỏe/gió; thoát hơi nước tăng theo nắng/nhiệt/gió; mưa ngoài trời tiếp nước; hạn hán và bão làm giảm sức khỏe; uốn gió theo biên độ/drag; kết quả tất định theo thời gian/pha.
- **Cầu thang/đi lại:** bậc/cao độ liên tục, giới hạn bước lên 0,42 m, bước xuống 0,5 m; không xuyên sàn/lỗ cầu thang; NPC bị chặn khỏi vùng cầu thang.

### 5.2 Trạng thái kiểm tra mặc định

- 42 mục kiểm tra: **41 PASS, 0 WARNING, 0 FAIL, 1 NOT_VERIFIABLE** (chứng nhận kết cấu chuyên nghiệp).
- Trường hợp cố ý làm hỏng máng xối (0 L/s, 0 ống, tắc 95%) → **FAIL** ở `water.gutter`; sửa lại → trở về PASS. E2E xác nhận.
- Độ thông thủy, cao độ, kích thước, lỗ mở, mái, cầu thang, va chạm, môi trường và cây đều có mục đo cụ thể.

### 5.3 Phân loại bằng chứng

| Loại | Nội dung | Bằng chứng |
| --- | --- | --- |
| Hình học | sàn/trần/tường/lỗ mở/cầu thang/mái | unit tests + browser layout checks |
| Tính toán vật lý | bức xạ, áp lực gió, lưu lượng nước, tải trọng, sinh trưởng | unit tests (`engine.test.js`) |
| Mô phỏng hình ảnh | bóng đổ, mưa, mây, cây uốn, vũng nước | E2E + ảnh trong `docs/` |
| Kiểm tra kỹ thuật sơ bộ | ứng suất cột, tải gió, truyền tải | `validation.js`, có disclaimer |
| Chưa triển khai | CFD, mô phỏng kết cấu FEA, ray-trace nắng, rễ cây thực | liệt kê tại mục 9 |

**Không có kết quả nào được ghi là “đạt” nếu chỉ dựa vào hình 3D hiển thị.**

## 6. Kiểm thử — kết quả thực tế

| Bộ kiểm thử | Kết quả | Ghi chú |
| --- | --- | --- |
| `npm test` | **36/36 pass**, 0 fail | schema/migration, hình học 1–3 tầng, tầng độc lập, trần/mái/cầu thang/cửa, collider, thời tiết, nước, cây, validation, NPC |
| `npm run test:browser` | **17/17 check pass** | E2E V2, 0 page error, 0 console error, 41 PASS/1 NOT_VERIFIABLE mặc định; leo cầu thang 3 tầng bằng bàn phím |
| `npm run test:desktop` | **6/6 check pass** | Electron dev, bản cài NSIS và bản portable ZIP |
| `npm run build` | **PASS** | Vite production bundle |

Kết quả **chạy lại ngày phát hành** (2026-12-17): unit **36/36**, browser **17/17** (0 page/console error, 41 PASS/1 NOT_VERIFIABLE), Electron bản cài **6/6**, bản portable **6/6**, build production **PASS**, CI trên nhánh và PR **SUCCESS**.

Báo cáo máy đọc: `reports/browser-verification.json`, `reports/desktop-release-installed.json`, `reports/desktop-release-portable.json`. Ảnh: `docs/preview.png`, `docs/floor-editor.png`, `docs/sections.png`, `docs/landscape.png`, `docs/validation.png`, `docs/walk-upper.png`.

## 7. Đóng gói Windows — đã phát hành và xác minh công khai

Release: **https://github.com/shirmtry/HTK-DREAM/releases/tag/v2.0.0**
Tag `v2.0.0` (annotated) trỏ tới commit merge `053726148509239a92d1e2162c76f6155d8e1d0c` trên `main`.

| Tệp | Kích thước (bytes) | SHA-256 cục bộ = SHA-256 tải công khai |
| --- | --- | --- |
| `HTK-DREAM-Setup-2.0.0.exe` | 123.467.964 | `1648b370409f71d941978786c545b969766a310c503336b2f808841412825083` |
| `HTK-DREAM-Portable-2.0.0.zip` | 161.014.480 | `18c9d8dafa4cfe52fadc143bc048cf8811f2d0e85208ab0e35ba054da10c3db6` |

- EXE: file PE (MZ), ProductVersion/FileVersion **2.0.0**, ProductName **HTK DREAM**, chưa ký Authenticode (SmartScreen có thể cảnh báo).
- ZIP: `tar -tf` thành công, 77 mục, có `HTK DREAM.exe` và `resources/app.asar`.
- `app.asar` của bản portable có cùng SHA-256 với bản unpacked; `package.json` bên trong là `htk-dream` **2.0.0**; các tệp `dist/assets` trùng khớp bản build hiện tại.
- Installer cài im lặng vào thư mục sạch, chạy `HTK DREAM.exe`, kiểm tra 6/6, gỡ cài đặt sạch.
- Portable ZIP giải nén, chạy trực tiếp, kiểm tra 6/6.
- **Tải công khai không xác thực** bằng URL release: HTTP 200; tải lại đủ byte và SHA-256 khớp tuyệt đối với bản cục bộ.
- Remote asset digest do GitHub API trả về khớp SHA-256 cục bộ; asset state `uploaded`; release không phải draft/prerelease.
- **v1.0.0 được giữ nguyên** (cùng tag, release và digest).

## 8. Git và phát hành

- Nhánh: `feat/htk-dream-realism-v2` (head `cf0b292`).
- Merge commit vào `main`: `053726148509239a92d1e2162c76f6155d8e1d0c` (PR #1, merged).
- Commit cơ sở: `66a32ff feat(building): add multi-storey shell, stairs, weather and plant simulation core`
- Commit triển khai: `3e729b7 feat(v2): hierarchical multi-storey building engine with weather, drainage, vegetation and validation`
- Commit báo cáo/version: `c9ed633 docs(v2): add release candidate report and 2.0.0 packaging metadata`
- Commit E2E ổn định hoá: `92067c3 test(v2): make malformed-import browser check deterministic`
- Commit tài liệu phát hành: `4ffd535 docs: finalize HTK DREAM v2.0.0 release documentation`
- Pull request chính: https://github.com/shirmtry/HTK-DREAM/pull/1 — **MERGED** vào `main`.
- Pull request tài liệu/test follow-up: https://github.com/shirmtry/HTK-DREAM/pull/2 — **OPEN**, CI success; PR #1 đã merged nên không thể cập nhật thêm, và nhiệm vụ cấm push trực tiếp `main`. PR #2 chứa README có link tải v2.0.0, trạng thái phát hành và E2E ổn định hoá; cần maintainer review/merge.
- CI trên nhánh, PR #1 và PR #2: **success** (job `test`, Ubuntu, Node 24).
- Tag/release: **v2.0.0** tại https://github.com/shirmtry/HTK-DREAM/releases/tag/v2.0.0; tag annotated trỏ `0537261`; release đã publish, hai asset uploaded và tải công khai đã xác minh.
- Không force-push; không reset/clean; giữ nguyên lịch sử `main` và release v1.0.0.

## 9. Giới hạn / NOT_IMPLEMENTED

- Chưa có trình vẽ tường/phòng tự do; mặt bằng và vị trí cửa theo mẫu.
- Chưa có nhiều lớp vật liệu tường/cách nhiệt/độ ẩm; chỉ màu và hình học.
- Kết cấu không phải FEA; tải trọng/ứng suất là ước tính sơ bộ, không phải chứng nhận.
- Nước mưa là mô hình gộp; không có CFD, thủy lực ống chi tiết, mưa xiên theo gió.
- Chưa ray-trace phơi nắng cho từng phòng; hướng/mùa ảnh hưởng toàn cảnh.
- Sinh trưởng cây là mô hình đơn giản; rễ không mô phỏng thực.
- NPC không leo cầu thang; đi theo người chơi chỉ trong cùng tầng.
- Một công trình/khu đất; chưa có thang máy, điện/nước chi tiết, nhiều tòa nhà.
- Hiệu năng chưa dùng instancing/merge; cảnh mặc định ~2.000 draw call.
- Chưa có chứng nhận/phê duyệt công trình.

## 10. Hướng tiếp theo

1. Trình vẽ tường/cửa tự do + snapping; chỉnh vùng phòng.
2. Ray-trace nắng theo phòng và che nắng; mô hình nhiệt/ẩm trong nhà.
3. Thủy lực ống/máng chi tiết hơn và mưa xiên theo gió.
4. FEA sơ bộ hoặc xuất mô hình sang công cụ kết cấu; kiểm tra nền đất.
5. NPC leo cầu thang/thang máy; lịch sinh hoạt.
6. Tối ưu hình học/instancing và bộ nhớ cho công trình lớn.
