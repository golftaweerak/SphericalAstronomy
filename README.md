# spherical_astronomy
ทรงกลมท้องฟ้า 3 มิติ และโปรแกรมแปลงพิกัดดาราศาสตร์ (ศูนย์สูตรฟ้า ↔ ขอบฟ้า)

## โครงสร้างโปรเจกต์
- `index.html` — โครงสร้างหน้าเว็บหลัก (PWA-ready)
- `styles/` — `tokens.css` (ตัวแปรสี/ฟอนต์ Light & Dark) และ `main.css`
- `js/`
  - `catalogs.js` — ข้อมูลดาวฤกษ์ กลุ่มดาว 88 กลุ่ม และองค์ประกอบวงโคจรดาวเคราะห์
  - `astronomy.js` — Pure math & ephemeris engine (ระบบพิกัดมือขวา NWU, Precession IAU, Refraction, Kepler, URL presets)
  - `sphere3d.js` — ตัวเรนเดอร์ทรงกลมท้องฟ้า 3 มิติ (Canvas 2D HiDPI)
  - `charts.js` — แผนที่ดาว 2 มิติ, การ์ดดาวเคราะห์, กราฟรายวัน และ Analemma
  - `lessons-quiz.js` — บทเรียน 6 บท, แบบฝึกหัดคำนวณ และแบบทดสอบแผนที่ดาว
  - `app.js` — ตัวควบคุมสถานะ, อีเวนต์ และการอัปเดต UI
- `tests/astronomy.test.mjs` — ชุดทดสอบเชิงตัวเลขด้วย Node test runner

## การทดสอบ
```bash
node --test tests/astronomy.test.mjs
```
