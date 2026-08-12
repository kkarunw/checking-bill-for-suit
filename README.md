# EVENT Uniform Tracker

Frontend พร้อม deploy บน **Vercel** และ backend ใช้ **Google Apps Script + Google Sheets**.

## โครงสร้าง

```text
event-uniform-tracker/
├─ index.html
├─ styles.css
├─ app.js
├─ config.js
├─ vercel.json
├─ .gitignore
└─ apps-script/
   └─ Code.gs
```

## 1) อัปขึ้น GitHub

สร้าง repository ใหม่ แล้วอัปไฟล์ทั้งหมดในโฟลเดอร์นี้ขึ้น GitHub ได้เลย

## 2) ตั้ง Google Apps Script backend

1. เปิด Google Sheet ที่รับคำตอบจาก Google Form
2. ไปที่ Extensions → Apps Script
3. ลบ Code.gs เดิม หรือสำรองไว้ก่อน
4. นำไฟล์ `apps-script/Code.gs` ไปวาง
5. ตรวจสอบ `FORM_COLS` ให้ตรงกับคอลัมน์จริงของฟอร์ม
6. Project Settings → Time zone → ตั้งเป็น `(GMT+07:00) Bangkok`
7. Deploy → New deployment → Web app
8. Execute as: **Me**
9. Who has access: เลือกตามนโยบายของบัญชี Google/Workspace ที่ใช้งาน
10. กด Deploy
11. Copy URL ที่ลงท้าย `/exec`

## 3) ใส่ API URL

เปิด `config.js`

```js
window.EVENT_UNIFORM_API_URL = 'https://script.google.com/macros/s/XXXXXXXX/exec';
```

Commit + Push ขึ้น GitHub

## 4) Deploy Vercel

1. Vercel → Add New Project
2. Import GitHub repository นี้
3. Framework Preset: **Other**
4. Build Command: ไม่ต้องใส่
5. Output Directory: ไม่ต้องใส่
6. Deploy

เว็บนี้เป็น static site จึงไม่ต้อง npm install

## สำคัญ

- ถ้าเปิดเว็บแล้วขึ้นว่า `ยังไม่ได้ตั้งค่า EVENT_UNIFORM_API_URL` แปลว่ายังไม่ได้ใส่ Apps Script URL ใน `config.js`
- Google Form response sheet ต้องมีข้อมูลตามตำแหน่งคอลัมน์ใน `FORM_COLS`
- รหัสนักศึกษา 13 หลักควรตั้งคอลัมน์ใน Google Sheet เป็น Plain text เพื่อป้องกันเลขเพี้ยน
- ระบบสร้างชีต `Roster`, `PaymentVerification`, `Settings`, `AuditLog` ให้อัตโนมัติ
- อย่าเปลี่ยนชื่อชีต internal ข้างต้น เว้นแต่แก้ค่าคงที่ใน `Code.gs`

## หมายเหตุเรื่องสิทธิ์

ถ้าข้อมูลเป็นข้อมูลนักศึกษาจริง ไม่ควรเปิด Apps Script Web App เป็นสาธารณะโดยไม่จำเป็น
ควรจำกัดสิทธิ์ให้เหมาะกับบัญชี Google Workspace ของมหาวิทยาลัย หรือเพิ่ม authentication ก่อนใช้งานจริง
