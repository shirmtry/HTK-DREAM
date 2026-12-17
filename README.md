# HTK DREAM V2 — Nhà ở 3D nhiều tầng, có mô hình kỹ thuật

**Thiết kế nhà nhiều tầng theo kích thước thật 1:1, chỉnh riêng từng tầng, dựng sàn/trần/mái/cầu thang, mô phỏng nắng–mưa–gió, thoát nước mưa và cây trồng — chạy offline trên Windows hoặc trình duyệt.**

[![CI](https://github.com/shirmtry/HTK-DREAM/actions/workflows/ci.yml/badge.svg?branch=feat%2Fhtk-dream-realism-v2)](https://github.com/shirmtry/HTK-DREAM/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-MIT-7c8975?style=flat-square)](LICENSE)

![Giao diện HTK DREAM V2](docs/preview.png)

> **Trạng thái V2:** mã nguồn V2.0.0 đang trong [Pull Request #1](https://github.com/shirmtry/HTK-DREAM/pull/1) trên nhánh `feat/htk-dream-realism-v2` và chưa phát hành công khai. Bản phát hành **v1.0.0** vẫn giữ nguyên trên [Releases](https://github.com/shirmtry/HTK-DREAM/releases/latest). Bản cài V2 đã được kiểm chứng cục bộ (xem `docs/V2-REPORT.md`) và sẽ được phát hành sau khi PR được duyệt.

## V2 có gì mới

### Kiến trúc phân tầng thật
- Mô hình **Site → Building → Floors → Rooms → Walls/Doors/Windows → Slabs/Ceilings → Structure → Furniture**.
- 3 tầng mặc định, hỗ trợ tới **6 tầng**; mỗi tầng có kích thước ngang/sâu, cao độ sàn, chiều dày sàn, chiều cao/dày tường, màu tường, vật liệu sàn và trần độc lập.
- Thêm, nhân bản, xóa, đổi tên tầng trong **cây tầng**; chỉnh tầng này không làm thay đổi tầng khác.
- Mỗi tầng có **sàn riêng**, **trần riêng có thể bật/tắt và đổi vật liệu**, **tường có lỗ mở cửa đi/cửa sổ thật**, **cầu thang nối đúng cao độ**.
- Ba mẫu mặt bằng mỗi tầng: 2 phòng ngủ + khách/bếp, studio 1 phòng ngủ, không gian mở; ba hệ cửa sổ: nhiều cửa, cửa lớn, tối giản; ban công tùy chọn.

### Cấu kiện & hiển thị
- Móng + footing, cột, dầm bê tông sơ bộ, sàn có lỗ chờ cầu thang.
- Mái dốc 2 mái, mái hông (hip), mái bằng sân thượng; chỉnh **độ dốc, độ nhô, màu mái**; máng xối và ống thoát nước mưa.
- Mặt cắt **theo tầng** và **mặt cắt dọc**; chỉ hiện tầng đang chọn; ẩn/hiện mái, trần, sàn, tường, kết cấu.
- Cầu thang switchback: mỗi chuyến đổi chiều và đổi phía, có chiếu nghỉ, lan can kính/tay vịn; kiểm tra được bậc, mặt bậc, độ rộng và đường đi thực tế.

### Môi trường & vật lý sơ bộ
- **Nắng:** giờ trong ngày, mùa (xuân/hạ/thu/đông), hướng nhà; bức xạ mặt trời, bóng đổ, bầu trời ngày/đêm.
- **Mưa & thoát nước:** cường độ mưa, dòng chảy mái, năng lực máng/ống, tắc máng, tràn, thấm, đọng nước, độ ẩm đất (mô hình gộp có cân bằng khối lượng).
- **Gió:** tốc độ, hướng, gió giật, áp lực động q = ½ρv², tải gió lên mặt đứng, cây uốn theo gió.
- **Khí hậu:** nhiệt độ, độ ẩm, bức xạ, độ ẩm đất; mưa đọng tạo vũng nước trên sân.
- **Cây trồng:** cây trong nhà, trầu bà, thảo mộc; cây bóng mát, bụi cây, thảm cỏ ngoài trời; tăng trưởng, nước, sức khỏe, vùng rễ/tán, phản ứng gió.

### Báo cáo kiểm tra
- Bảng **Kiểm tra** độc lập với Three.js: hình học, liên kết đứng, kết cấu sơ bộ và môi trường.
- Mỗi mục trả về **PASS / WARNING / FAIL / NOT_VERIFIABLE**, giá trị đo, giá trị kỳ vọng, dung sai và giải thích.
- Các kiểm tra gồm thông thủy, kích thước tầng, lỗ mở, độ phủ mái, cầu thang, va chạm đồ đạc, năng lực máng xối, độ ẩm/thấm, sức khỏe cây, tĩnh tải/hoạt tải, ứng suất cột, truyền tải và tải gió.
- **Không thay thế hồ sơ kỹ sư kết cấu/cấp phép xây dựng.** HTK DREAM dùng mô hình ước tính phục vụ thiết kế sơ bộ.

### Giữ nguyên nền tảng cũ
- Electron offline, installer Windows và bản portable ZIP.
- Tự động lưu, xuất/nhập JSON, hoàn tác/làm lại.
- **Tương thích ngược:** dự án V1 được nâng cấp sang V2, giữ nguyên đồ đạc, NPC, tên và các thiết lập được hỗ trợ.
- NPC theo tầng; chế độ đi bộ WASD leo cầu thang giữa các tầng.

## Cài đặt

### Bản phát hành
Bản **v1.0.0** hiện có trên [Releases](https://github.com/shirmtry/HTK-DREAM/releases/latest):

| Tệp | Cách dùng |
| --- | --- |
| `HTK-DREAM-Setup-1.0.0.exe` | Cài đặt Windows 10/11 64-bit |
| `HTK-DREAM-Portable-1.0.0.zip` | Giải nén và chạy `HTK DREAM.exe` |

### Từ mã nguồn (V2)

Yêu cầu Node.js 22.12+.

```bash
npm install
npm run dev        # web tại http://127.0.0.1:5173
npm run desktop    # build rồi mở Electron
npm run dist:win   # tạo installer + portable ZIP trong release/
```

## Kiểm thử

```bash
npm test           # 36 bài kiểm thử logic/hình học/vật lý
npm run build      # build production
npm run test:browser   # E2E Playwright (cần dev server)
npm run test:desktop   # build + kiểm thử Electron
```

Kết quả V2 gần nhất: **36/36 unit test**, **17/17 kiểm tra trình duyệt**, **6/6 kiểm tra Electron** (bản dev, bản cài và bản portable). Chi tiết trong `docs/V2-REPORT.md` và thư mục `reports/` (được tạo khi chạy test).

## Mô hình dữ liệu rút gọn

```text
project (version 2)
├─ site              # kích thước, cao độ đất, hướng, loại đất, độ ẩm đất
├─ building
│  ├─ roof           # kiểu mái, độ dốc, độ nhô, máng xối/ống thoát/tắc
│  ├─ foundation     # sàn móng, footing
│  └─ structure      # vật liệu, hoạt tải, cột, dầm
├─ floors[]          # mỗi tầng: elevation, kích thước, sàn, tường,
│                    # mặt bằng, cửa sổ, ban công, trần, rooms
├─ furniture[]       # đồ đạc/cây trong nhà, cây ngoài trời (outdoor)
├─ npcs[]            # nhân vật theo tầng
└─ settings          # thời gian, mùa, thời tiết, gió, mặt cắt, hiển thị
```

Đơn vị nội bộ: **mét**. Mọi phép kiểm tra hình học chạy trên dữ liệu thuần (không phụ thuộc Three.js).

## Cấu trúc mã nguồn

```text
src/building.js      toán học tầng, mặt bằng, cầu thang, mái, vùng đi lại
src/project.js       schema V2, chuẩn hoá, migration V1, quản lý tầng
src/architecture.js  dựng hình sàn/tường/trần/mái/móng/kết cấu/cầu thang
src/weather.js       mặt trời, mùa, mây, mưa, gió, Beaufort, tải gió
src/hydro.js         dòng chảy mái, máng xối, tràn, thấm, đọng nước
src/plants.js        loài cây, sinh trưởng, nước, sức khoẻ, phản ứng gió
src/validation.js    engine kiểm tra độc lập + báo cáo PASS/WARNING/FAIL
src/main.js          cảnh 3D, editor, thời tiết, cây, NPC, lưu trữ, UI
electron/main.cjs    tiến trình Electron + HTTP server nội bộ
scripts/             icon, kiểm thử trình duyệt/desktop, đóng gói ZIP
tests/               36 bài kiểm thử logic và hình học
```

## Giới hạn đã biết (không tuyên bố vượt quá)

- Mặt bằng phòng/cửa đi/cửa sổ được sinh từ **mẫu mặt bằng**, chưa có trình vẽ tường tự do; vị trí cửa riêng lẻ chưa kéo thả tùy ý.
- Chiều dày/vật liệu tường là một lớp màu/hình học, chưa mô phỏng nhiều lớp cách nhiệt/ẩm.
- Kết cấu là **ước tính sơ bộ** (tải trọng, ứng suất cột, truyền tải hình học), không phải phần tử hữu hạn, không thay thế kỹ sư.
- Nước mưa dùng **mô hình gộp** (bucket model), không phải CFD/thủy lực đường ống thực; chưa mô phỏng nước dâng trong ống hoặc mưa xiên theo gió.
- Nắng chiếu theo hướng/mùa; chưa ray-trace độ phơi nắng từng phòng hoặc bóng che của cây/công trình lân cận.
- Sinh trưởng cây là mô hình hệ số đơn giản, không phải mô hình thực vật học; vùng rễ không mô phỏng rễ thật.
- NPC không tự leo cầu thang; NPC “đi theo” sẽ dừng khi người chơi khác tầng.
- Chưa hỗ trợ nhiều công trình trên một khu đất, thang máy, hồ nước ngầm hoặc hệ thống điện/nước chi tiết.
- Chưa tối ưu hóa instancing/merge hình học cho công trình rất lớn; cảnh mặc định 3 tầng có khoảng 2.000 draw call.

Chi tiết đầy đủ về mô hình vật lý, kiểm thử và giới hạn: [`docs/V2-REPORT.md`](docs/V2-REPORT.md).

## Giấy phép

[MIT](LICENSE) © 2026 Dinh Tan Huy
