# HTK DREAM V2 — Nhà ở 3D nhiều tầng, có mô hình kỹ thuật

**HTK DREAM — Realistic Architectural Building and Environmental Simulation.**
**Thiết kế nhà nhiều tầng theo kích thước thật 1:1, chỉnh riêng từng tầng, dựng sàn/trần/mái/cầu thang, mô phỏng nắng–mưa–gió, thoát nước mưa và cây trồng — chạy offline trên Windows hoặc trình duyệt.**

[![CI](https://github.com/shirmtry/HTK-DREAM/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/shirmtry/HTK-DREAM/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-MIT-7c8975?style=flat-square)](LICENSE)

![Giao diện HTK DREAM V2](docs/preview.png)

> **Trạng thái V2.0.0:** đã phát hành tại [GitHub Releases v2.0.0](https://github.com/shirmtry/HTK-DREAM/releases/tag/v2.0.0) (PR #1 đã được merge vào `main`). Release **v1.0.0** vẫn được giữ nguyên. Ứng dụng chưa ký số; Windows SmartScreen có thể cảnh báo lần đầu.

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

### Tải HTK DREAM V2.0.0 (Windows 10/11, 64-bit)

Trang phát hành: **[GitHub Releases v2.0.0](https://github.com/shirmtry/HTK-DREAM/releases/tag/v2.0.0)**

| Tệp | Tải về | Kích thước |
| --- | --- | --- |
| **Windows Installer — NSIS** | [`HTK-DREAM-Setup-2.0.0.exe`](https://github.com/shirmtry/HTK-DREAM/releases/download/v2.0.0/HTK-DREAM-Setup-2.0.0.exe) | 123.467.964 bytes (~118 MB) |
| **Portable Version — ZIP** | [`HTK-DREAM-Portable-2.0.0.zip`](https://github.com/shirmtry/HTK-DREAM/releases/download/v2.0.0/HTK-DREAM-Portable-2.0.0.zip) | 161.014.480 bytes (~154 MB) |

SHA-256 của bản phát hành:

```text
1648b370409f71d941978786c545b969766a310c503336b2f808841412825083  HTK-DREAM-Setup-2.0.0.exe
18c9d8dafa4cfe52fadc143bc048cf8811f2d0e85208ab0e35ba054da10c3db6  HTK-DREAM-Portable-2.0.0.zip
```

**Cài đặt NSIS:** nhấp đúp tệp `.exe`, chọn thư mục cài đặt, để trình cài tạo lối tắt Desktop/Start Menu; có thể gỡ cài đặt trong Windows Settings. **Bản portable:** giải nén ZIP ra thư mục bất kỳ rồi chạy `HTK DREAM.exe`; không cần cài đặt hay kết nối mạng.

Ứng dụng chạy offline. Dự án được tự động lưu trong dữ liệu ứng dụng trên thiết bị; dùng **Xuất dự án** để sao lưu JSON hoặc **Mở dự án đã lưu** để nhập lại. Bản phát hành **v1.0.0** vẫn có tại [Releases](https://github.com/shirmtry/HTK-DREAM/releases/tag/v1.0.0).

> Bản dựng chưa ký số, nên Windows SmartScreen có thể cảnh báo lần đầu. Chọn **Thông tin thêm → Vẫn chạy**.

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

Kết quả xác minh V2.0.0 gần nhất:

- **Unit:** 36/36 bài kiểm thử đạt.
- **Browser E2E:** 17/17 kiểm tra đạt; 0 lỗi trang/console; kiểm tra mặc định **41 PASS / 0 WARNING / 0 FAIL / 1 NOT_VERIFIABLE** (mục chứng nhận kết cấu chuyên nghiệp).
- **Electron:** 6/6 kiểm tra đạt trên bản cài NSIS; 6/6 trên bản portable ZIP.
- **Build production:** đạt; **CI trên nhánh và PR:** thành công.
- Artifact phát hành đã được tải lại công khai từ GitHub và có SHA-256 khớp hoàn toàn với bản dựng cục bộ.

Chi tiết trong `docs/V2-REPORT.md`; log/JSON kiểm thử nằm trong `reports/` (được tạo khi chạy test).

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

## Hướng phát triển

Các mục sau **chưa được triển khai** và không được tính là tính năng hiện có:

- Trình vẽ tường/phòng/cửa tự do và chỉnh vùng phòng.
- Tường nhiều lớp vật liệu, cách nhiệt và mô hình ẩm.
- Nắng theo từng phòng bằng ray-tracing và bóng che của công trình/cây xung quanh.
- Mô hình thủy lực máng/ống chi tiết hơn và mưa xiên theo gió.
- FEA sơ bộ hoặc xuất mô hình sang công cụ kết cấu chuyên nghiệp.
- NPC leo cầu thang/thang máy và lịch sinh hoạt.
- Tối ưu instancing/merge hình học cho công trình lớn.

## Đóng góp

Repository hiện chưa có `CONTRIBUTING.md` chính thức. Có thể mở issue hoặc pull request mô tả rõ phạm vi thay đổi; không force-push và không đưa tệp cài đặt/zip lớn vào Git — dùng GitHub Releases cho artifact.

## Giấy phép

[MIT](LICENSE) © 2026 Dinh Tan Huy
