<div align="center">

<img src="docs/preview.png" alt="HTK DREAM — giao diện thiết kế nhà ở 3D" width="100%" />

# HTK DREAM

**Hình dung ngôi nhà theo cách của bạn — thiết kế nhà ở 3D theo kích thước thật, ngay trên máy tính.**

[![Release](https://img.shields.io/github/v/release/shirmtry/HTK-DREAM?style=flat-square&color=d56d44)](https://github.com/shirmtry/HTK-DREAM/releases/latest)
[![License](https://img.shields.io/badge/license-MIT-7c8975?style=flat-square)](LICENSE)
![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20Web-343a32?style=flat-square)

[Tải bản cài đặt](#tải-và-cài-đặt) · [Tính năng](#tính-năng) · [Phím tắt](#điều-khiển--phím-tắt) · [Phát triển](#phát-triển)

</div>

---

## Tải và cài đặt

Mở trang **[Releases](https://github.com/shirmtry/HTK-DREAM/releases/latest)** và chọn một trong hai bản cho Windows 10/11 (64-bit):

| Tệp | Cách dùng |
| --- | --- |
| **`HTK-DREAM-Setup-1.0.0.exe`** | Trình cài đặt: nhấp đúp, chọn thư mục cài đặt, tạo lối tắt Desktop và Start Menu, có trình gỡ cài đặt trong Windows. |
| **`HTK-DREAM-Portable-1.0.0.zip`** | Bản mang theo: giải nén ra thư mục bất kỳ rồi chạy `HTK DREAM.exe`. Không cần cài đặt, không cần Internet. |

> Ứng dụng chưa ký số nên Windows SmartScreen có thể hiện cảnh báo lần đầu. Chọn **Thông tin thêm → Vẫn chạy** để tiếp tục. Toàn bộ thiết kế được lưu ngay trên máy của bạn, không có dữ liệu nào gửi lên máy chủ.

### Chạy trực tiếp trên trình duyệt (không cần cài đặt)

Nhấp đúp `START.bat` (cần Node.js 22.12 trở lên) hoặc chạy:

```bash
npm install
npm run dev
```

rồi mở `http://127.0.0.1:5173`.

## Tính năng

- **Không gian 3D tỉ lệ 1:1** — 1 mét trong thiết kế bằng đúng 1 mét thực tế; nhà mẫu 12 × 10 m (120 m²) gồm phòng khách, bếp & ăn, phòng ngủ, phòng tắm, sân gỗ và vườn cây.
- **Thư viện 14 món nội thất** — sofa, bàn trà, thảm, đèn, bàn ăn, ghế, tủ bếp, giường, tủ quần áo, bàn làm việc, cây, lavabo, bồn vệ sinh, buồng tắm kính; mỗi món được dựng hình chi tiết, có kích thước thật.
- **Thiết kế trực tiếp trên khung 3D** — nhấp để chọn, kéo để di chuyển, xoay, nhân bản, xóa; bảng thuộc tính cho phép đổi tên, màu sắc, vị trí và kích thước (ngang/sâu 0,1–8 m, cao 0,01–4 m).
- **Kiểm tra va chạm thông minh** — không cho đồ vật xuyên tường, chồng lên nhau hoặc lọt ra ngoài nhà; hỗ trợ bám lưới.
- **3 góc nhìn** — Phối cảnh (orbit), Mặt bằng (top-down) và Bên trong (góc nhìn thứ nhất, đi lại bằng WASD + chuột).
- **Cư dân NPC** — tạo tối đa 30 NPC với 3 hành vi: đứng yên, đi dạo hoặc đi theo bạn; tự tìm đường qua cửa bằng A* và né tường, đồ đạc.
- **Ánh sáng theo giờ** — thanh thời gian thay đổi nắng, bóng đổ và bầu trời; bật/tắt bóng đổ, lưới, chế độ cắt tường.
- **Thay đổi ngôi nhà** — chỉnh chiều ngang, chiều sâu (6–24 m) và chiều cao (2,2–4 m); nội thất mẫu tự sắp xếp lại theo diện tích mới.
- **Lịch sử 50 bước** — hoàn tác / làm lại mọi thay đổi.
- **Tự động lưu & xuất nhập JSON** — thiết kế được lưu vào bộ nhớ thiết bị; xuất tệp `.json` để sao lưu hoặc chia sẻ, nhập lại có kiểm tra và chuẩn hóa dữ liệu.
- **Giao diện tiếng Việt, responsive** — dùng tốt trên desktop, máy tính bảng và điện thoại.

## Điều khiển & phím tắt

| Thao tác | Phím / chuột |
| --- | --- |
| Xoay góc nhìn | Kéo chuột trái trên nền |
| Thu phóng | Cuộn chuột |
| Chọn / đặt đồ vật | Nhấp chuột trái (khi đang đặt: nhấp để đặt, `R` xoay, `Esc` hủy) |
| Hoàn tác / làm lại | `Ctrl+Z` / `Ctrl+Shift+Z` hoặc `Ctrl+Y` |
| Nhân bản / xóa vật thể đang chọn | `Ctrl+D` / `Delete` (hoặc `Backspace`) |
| Xoay vật thể đang chọn 45° | `R` |
| Lưu thiết kế | `Ctrl+S` |
| Bỏ chọn / thoát chế độ đặt | `Esc` |
| Đi bộ trong chế độ Bên trong | `W A S D` hoặc phím mũi tên, `Shift` đi nhanh, nhấp vào khung 3D để nhìn quanh, `Esc` thả chuột |

## Công nghệ

- [Three.js](https://threejs.org/) 0.187 cho dựng hình và ánh sáng 3D
- [Vite](https://vite.dev/) 8 cho dev server và đóng gói web
- [Electron](https://www.electronjs.org/) 45 + [electron-builder](https://www.electron.build/) 26 cho bản cài đặt Windows
- [Playwright](https://playwright.dev/) cho kiểm thử trình duyệt và kiểm thử ứng dụng desktop
- `node:test` cho kiểm thử logic (nhập/xuất, va chạm, tìm đường, lịch sử)

## Phát triển

Yêu cầu: Node.js 22.12+ và npm.

```bash
npm install          # cài phụ thuộc
npm run dev          # chạy web tại http://127.0.0.1:5173
npm run desktop      # build rồi mở ứng dụng Electron
npm run build        # tạo bản web trong dist/
npm test             # 13 bài kiểm thử logic (node:test)
npm run test:browser # kiểm thử E2E trên trình duyệt (cần dev server đang chạy)
npm run test:desktop # build rồi kiểm thử ứng dụng Electron
npm run dist:win     # tạo bộ cài .exe + gói portable .zip trong release/
npm run icons        # tạo lại build/icon.png, build/icon.ico từ build/icon.svg
```

Mặc định `npm run test:browser` chạy với `http://127.0.0.1:5173`; có thể trỏ tới địa chỉ khác bằng biến môi trường `NEST_URL`. Kiểm thử ứng dụng desktop có thể chạy với bản đã đóng gói bằng `HTK_EXE="đường-dẫn/HTK DREAM.exe" node scripts/verify-desktop.mjs`.

### Cấu trúc thư mục

```text
electron/main.cjs        Tiến trình chính Electron + HTTP server nội bộ phục vụ dist/
build/                   icon.svg, icon.png, icon.ico dùng khi đóng gói
public/favicon.svg       Biểu tượng web
src/main.js              Khởi tạo cảnh 3D, điều khiển, giao diện, lưu trữ
src/architecture.js      Dựng nhà (tường, cửa sổ, cửa đi, sân, vườn), vật cản
src/furniture.js         Thư viện 14 món nội thất + cách bày trí nhà mẫu
src/npc.js               Dựng hình NPC, tìm đường A*, mô phỏng đi dạo/đi theo
src/project.js           Chuẩn hóa dữ liệu, va chạm, lịch sử hoàn tác
src/style.css            Giao diện responsive
scripts/                 Kiểm thử trình duyệt/desktop, tạo icon, đóng gói ZIP
tests/engine.test.js     Kiểm thử logic
```

## Giấy phép

[MIT](LICENSE) © 2026 Dinh Tan Huy
