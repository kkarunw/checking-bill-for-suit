const STATUS_LABEL = {
  PAID: 'ชำระครบ',
  PAID_EXTRA: 'ชำระครบ + ซื้อเพิ่ม',
  UNDERPAID: 'ชำระไม่ครบ',
  OVERPAID: 'ชำระเกิน',
  REVIEW: 'ต้องตรวจสอบ',
  UNVERIFIED: 'ยังไม่ตรวจสลิป',
  DUPLICATE: 'ข้อมูลซ้ำ'
};

const API_URL = window.EVENT_UNIFORM_API_URL || '';
let currentPage = 'dashboard';
let studentFilters = { search: '', status: '', section: '' };
let sectionsCache = null;
let searchDebounce;

const THAI_MONTHS = [
  'ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.',
  'ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'
];

function assertApiConfigured() {
  if (!API_URL) {
    throw new Error('ยังไม่ได้ตั้งค่า EVENT_UNIFORM_API_URL ใน config.js');
  }
}

async function apiGet(action, params = {}) {
  assertApiConfigured();
  const url = new URL(API_URL);
  url.searchParams.set('action', action);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, value);
    }
  });

  const res = await fetch(url.toString(), { method: 'GET' });
  const data = await res.json();
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return data?.data ?? data;
}

async function apiPost(action, payload = {}) {
  assertApiConfigured();

  // Apps Script Web Apps can be fussy with CORS preflight when JSON headers are used.
  // Sending text/plain keeps this as a "simple request".
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, ...payload })
  });

  const data = await res.json();
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return data?.data ?? data;
}

function navigate(page) {
  currentPage = page;
  document.querySelectorAll('.nav-item').forEach(el => {
    el.classList.toggle('active', el.dataset.page === page);
  });
  renderPage();
}

document.querySelectorAll('.nav-item').forEach(el => {
  el.addEventListener('click', () => navigate(el.dataset.page));
});

function root() { return document.getElementById('pageRoot'); }
function loading() { root().innerHTML = '<div class="loading">กำลังโหลดข้อมูล…</div>'; }

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2800);
}

function showError(err) {
  console.error(err);
  showToast('เกิดข้อผิดพลาด: ' + (err?.message || err));
}

function closeModal() {
  document.getElementById('modalBackdrop').classList.remove('open');
  document.getElementById('modalContent').innerHTML = '';
}

document.getElementById('modalBackdrop').addEventListener('click', e => {
  if (e.target.id === 'modalBackdrop') closeModal();
});

function fmtMoney(n) {
  if (n === null || n === undefined || n === '') return '—';
  return Number(n).toLocaleString('th-TH') + ' ฿';
}

function badge(status) {
  return `<span class="badge badge-${status}">${STATUS_LABEL[status] || status}</span>`;
}

function statCard(label, value, colorClass = '') {
  return `<div class="card"><div class="stat-label">${label}</div><div class="stat-value ${colorClass}">${value}</div></div>`;
}

async function renderPage() {
  loading();
  try {
    if (currentPage === 'dashboard') return await renderDashboard();
    if (currentPage === 'students') return await renderStudents();
    if (currentPage === 'review') return await renderReview();
    if (currentPage === 'polo') return await renderPolo();
    if (currentPage === 'settings') return await renderSettings();
  } catch (err) {
    showError(err);
    root().innerHTML = `
      <div class="card">
        <div class="empty-state">
          <div class="big">⚠</div>
          ${err.message || err}
          <div style="margin-top:10px;font-size:12px;">
            เปิด <span class="mono">config.js</span> แล้วใส่ URL ของ Apps Script Web App ก่อน
          </div>
        </div>
      </div>`;
  }
}

async function renderDashboard() {
  const data = await apiGet('getDashboardData');
  const s = data.settings;

  root().innerHTML = `
    <div class="topbar">
      <div>
        <h1 class="page-title">Dashboard</h1>
        <div class="page-sub">ภาพรวมการชำระเงินและสั่งเสื้อ — อัปเดตสดจาก Google Form</div>
      </div>
      <div class="cohort-badge">${s.batchName} · ปีการศึกษา ${s.academicYear}</div>
    </div>

    <div class="grid grid-6">
      ${statCard('นักศึกษาทั้งหมด', data.totalStudents)}
      ${statCard('ชำระแล้ว', data.paidCount, 'green')}
      ${statCard('ยังไม่ตรวจสลิป', data.unverifiedCount)}
      ${statCard('ต้องตรวจสอบ', data.reviewCount + data.underpaidCount + data.duplicateCount, 'orange')}
      ${statCard('เสื้อโปโลเพิ่ม', data.extraPoloCount + ' ตัว', 'violet')}
      ${statCard('ยอดรับแล้ว', fmtMoney(data.totalReceived), 'green')}
    </div>

    <div class="section-title">ความคืบหน้าการชำระเงิน</div>
    <div class="card">
      <div class="progress-track"><div class="progress-fill" style="width:${data.progressPct}%"></div></div>
      <div class="progress-caption">${data.paidCount} / ${data.totalStudents} คน — ${data.progressPct}%</div>
    </div>

    <div class="section-title">⚑ ต้องตรวจสอบ ${data.needsAttention.length ? '(' + data.needsAttention.length + ')' : ''}</div>
    ${renderAttentionStubs(data.needsAttention)}
  `;
}

function renderAttentionStubs(items) {
  if (!items.length) {
    return '<div class="card"><div class="empty-state"><div class="big">✓</div>ไม่มีรายการที่ต้องตรวจสอบตอนนี้</div></div>';
  }

  return '<div class="stub-list">' + items.map(r => `
    <div class="stub status-${r.status}">
      <div class="stub-strip"></div>
      <div class="stub-body">
        <div>
          <div class="stub-id">${r.studentId}</div>
          <div class="stub-name">${r.fullName || '(ไม่ทราบชื่อ)'}</div>
        </div>
        <div class="stub-amount">${fmtMoney(r.transferredAmount)}</div>
        ${badge(r.status)}
        <div class="stub-note">${r.note || ''}</div>
      </div>
      <div class="stub-perf"></div>
      <div class="stub-action">
        <button class="btn-secondary btn-sm" onclick="openVerifyModal('${r.studentId}')">ตรวจสอบ</button>
      </div>
    </div>
  `).join('') + '</div>';
}

async function renderStudents() {
  const [records, sections] = await Promise.all([
    apiGet('getStudents', studentFilters),
    sectionsCache ? Promise.resolve(sectionsCache) : apiGet('getSections')
  ]);
  sectionsCache = sections;

  root().innerHTML = `
    <div class="topbar">
      <div>
        <h1 class="page-title">Students</h1>
        <div class="page-sub">${records.length} คน</div>
      </div>
      <button class="btn-secondary" onclick="exportCsv()">Export CSV</button>
    </div>

    <div class="table-toolbar">
      <input id="searchBox" placeholder="ค้นหา รหัส / ชื่อ / ชื่อเล่น"
        value="${studentFilters.search}" oninput="onSearchInput(this.value)">

      <select id="statusFilter" onchange="onStatusFilter(this.value)">
        <option value="">สถานะทั้งหมด</option>
        ${Object.keys(STATUS_LABEL).map(k =>
          `<option value="${k}" ${studentFilters.status === k ? 'selected' : ''}>${STATUS_LABEL[k]}</option>`
        ).join('')}
      </select>

      <select id="sectionFilter" onchange="onSectionFilter(this.value)">
        <option value="">กลุ่มเรียนทั้งหมด</option>
        ${sections.map(sec =>
          `<option value="${sec}" ${studentFilters.section === sec ? 'selected' : ''}>${sec}</option>`
        ).join('')}
      </select>
    </div>

    <div class="card" style="padding:0; overflow-x:auto;">
      <table>
        <thead><tr>
          <th>รหัสนักศึกษา</th><th>ชื่อ-นามสกุล</th><th>กลุ่ม</th><th>ไซส์</th>
          <th>โปโลเพิ่ม</th><th>ยอดโอน</th><th>สถานะ</th><th></th>
        </tr></thead>
        <tbody>
          ${records.length ? records.map(studentRow).join('') :
            '<tr><td colspan="8"><div class="empty-state">ไม่พบข้อมูล</div></td></tr>'}
        </tbody>
      </table>
    </div>
  `;
}

function studentRow(r) {
  return `<tr>
    <td class="mono">${r.studentId}${!r.idLooksValid ? ' <span title="รูปแบบรหัสผิดปกติ">⚠️</span>' : ''}</td>
    <td>${r.fullName || '<span class="muted">—</span>'}${r.nickname ? ' <span class="muted">(' + r.nickname + ')</span>' : ''}</td>
    <td>${r.section || '<span class="muted">—</span>'}</td>
    <td>${r.poloSize || '—'}</td>
    <td>${r.extraPoloConfirmed || 0}</td>
    <td class="mono">${fmtMoney(r.transferredAmount)}</td>
    <td>${badge(r.status)}</td>
    <td><button class="btn-ghost btn-sm" onclick="openVerifyModal('${r.studentId}')">ตรวจสอบ</button></td>
  </tr>`;
}

function onSearchInput(val) {
  studentFilters.search = val;
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(renderStudents, 300);
}
function onStatusFilter(val) {
  studentFilters.status = val;
  renderStudents();
}
function onSectionFilter(val) {
  studentFilters.section = val;
  renderStudents();
}

async function exportCsv() {
  try {
    const csv = await apiGet('exportStudentsCsv', studentFilters);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'students_export.csv';
    link.click();
    URL.revokeObjectURL(link.href);
  } catch (err) {
    showError(err);
  }
}

async function renderReview() {
  const records = await apiGet('getReviewQueue');
  root().innerHTML = `
    <div class="topbar">
      <div>
        <h1 class="page-title">Payment Review</h1>
        <div class="page-sub">${records.length} รายการต้องดำเนินการ</div>
      </div>
    </div>
    ${records.length
      ? '<div class="stub-list">' + records.map(reviewStub).join('') + '</div>'
      : '<div class="card"><div class="empty-state"><div class="big">✓</div>ไม่มีรายการค้างตรวจสอบ</div></div>'
    }
  `;
}

function reviewStub(r) {
  return `
    <div class="stub status-${r.status}">
      <div class="stub-strip"></div>
      <div class="stub-body">
        <div>
          <div class="stub-id">${r.studentId}</div>
          <div class="stub-name">${r.fullName || '(ไม่ทราบชื่อ)'}</div>
        </div>
        ${badge(r.status)}
        <div class="stub-amount">${fmtMoney(r.transferredAmount)}</div>
        <div class="stub-note">
          ${r.slipUrl ? `<a href="${r.slipUrl}" target="_blank" rel="noopener">ดูสลิป ↗</a>` : 'ไม่มีลิงก์สลิป'}
          · ส่งเมื่อ ${r.submittedAt || '—'}
          ${r.submissionCount > 1 ? ' · ส่ง ' + r.submissionCount + ' ครั้ง' : ''}
        </div>
      </div>
      <div class="stub-perf"></div>
      <div class="stub-action">
        <button class="btn-primary btn-sm" onclick="openVerifyModal('${r.studentId}')">กรอกยอด / ตรวจสอบ</button>
      </div>
    </div>
  `;
}

function buildDayOptions(selected) {
  let opts = '<option value="">วัน</option>';
  for (let d = 1; d <= 31; d++) {
    opts += `<option value="${d}" ${selected === d ? 'selected' : ''}>${d}</option>`;
  }
  return opts;
}
function buildMonthOptions(selected) {
  let opts = '<option value="">เดือน</option>';
  THAI_MONTHS.forEach((m, i) => {
    opts += `<option value="${i + 1}" ${selected === i + 1 ? 'selected' : ''}>${m}</option>`;
  });
  return opts;
}
function buildYearOptions(selected) {
  const nowBE = new Date().getFullYear() + 543;
  let opts = '<option value="">ปี (พ.ศ.)</option>';
  for (let y = nowBE - 1; y <= nowBE + 1; y++) {
    const short = y % 100;
    opts += `<option value="${short}" ${selected === short ? 'selected' : ''}>${y}</option>`;
  }
  return opts;
}

function parseThaiDate(text) {
  const empty = { day: null, month: null, year: null };
  if (!text) return empty;

  const thaiMatch = String(text).match(/(\d{1,2})\s+([ก-ฮ.]+)\s+(\d{2,4})/);
  if (thaiMatch) {
    const day = parseInt(thaiMatch[1], 10);
    const monthIdx = THAI_MONTHS.indexOf(thaiMatch[2]);
    let year = parseInt(thaiMatch[3], 10);
    if (year > 100) year %= 100;
    return { day, month: monthIdx !== -1 ? monthIdx + 1 : null, year };
  }

  const slashMatch = String(text).match(/(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})/);
  if (slashMatch) {
    let year = parseInt(slashMatch[3], 10);
    if (year > 100) year %= 100;
    return {
      day: parseInt(slashMatch[1], 10),
      month: parseInt(slashMatch[2], 10),
      year
    };
  }

  return empty;
}

function combineThaiDate() {
  const d = document.getElementById('f_date_day').value;
  const m = document.getElementById('f_date_month').value;
  const y = document.getElementById('f_date_year').value;
  if (!d || !m || !y) return '';
  return `${d} ${THAI_MONTHS[parseInt(m, 10) - 1]} ${y}`;
}

async function openVerifyModal(studentId) {
  document.getElementById('modalContent').innerHTML = '<div class="loading">กำลังโหลด…</div>';
  document.getElementById('modalBackdrop').classList.add('open');

  try {
    const r = await apiGet('getStudentDetail', { studentId });
    if (!r) {
      closeModal();
      showToast('ไม่พบข้อมูลนักศึกษา');
      return;
    }

    const parsedDate = parseThaiDate(r.transferDate);
    const safeName = (r.fullName || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");

    document.getElementById('modalContent').innerHTML = `
      <h3>${r.fullName || r.studentId}</h3>
      <div class="sub mono">${r.studentId}${r.nickname ? ' · ' + r.nickname : ''}</div>

      ${r.slipUrl ? `<div class="field"><a href="${r.slipUrl}" target="_blank" rel="noopener">🔗 เปิดดูสลิปที่แนบมา</a></div>` : ''}

      <div class="field">
        <label>ยอดเงินที่โอน (บาท)</label>
        <input type="number" id="f_amount" value="${r.transferredAmount ?? ''}" placeholder="เช่น 4100">
      </div>

      <div class="field">
        <label>วันที่โอน</label>
        <div style="display:flex;gap:6px;">
          <select id="f_date_day" style="flex:1;">${buildDayOptions(parsedDate.day)}</select>
          <select id="f_date_month" style="flex:1.4;">${buildMonthOptions(parsedDate.month)}</select>
          <select id="f_date_year" style="flex:1;">${buildYearOptions(parsedDate.year)}</select>
        </div>
      </div>

      <div class="field">
        <label>ชื่อบัญชีผู้โอน (ถ้าไม่ใช่ชื่อนักศึกษา)</label>
        <input type="text" id="f_sender" value="${r.senderName || ''}" placeholder="เช่น ชื่อผู้ปกครอง">
      </div>

      <div class="field">
        <label>จำนวนโปโลเพิ่มที่ยืนยันแล้ว</label>
        <input type="number" id="f_extra" value="${r.extraPoloConfirmed || 0}" min="0">
      </div>

      <div class="field">
        <label>หมายเหตุ</label>
        <textarea id="f_note" rows="2" placeholder="เช่น ยืนยัน Polo เพิ่ม 1 ตัวทาง LINE">${r.adminNote || ''}</textarea>
      </div>

      <div class="modal-actions">
        <button class="btn-secondary" onclick="closeModal()">ยกเลิก</button>
        <button class="btn-primary" onclick="submitVerify('${r.studentId}','${safeName}')">บันทึก</button>
      </div>
    `;
  } catch (err) {
    closeModal();
    showError(err);
  }
}

async function submitVerify(studentId, fullName) {
  const payload = {
    studentId,
    fullName,
    transferredAmount: document.getElementById('f_amount').value,
    transferDate: combineThaiDate(),
    senderName: document.getElementById('f_sender').value,
    extraPoloConfirmed: document.getElementById('f_extra').value,
    adminNote: document.getElementById('f_note').value
  };

  try {
    const res = await apiPost('saveVerification', { data: payload });
    closeModal();
    showToast('บันทึกแล้ว — สถานะ: ' + (STATUS_LABEL[res.status] || res.status));
    renderPage();
  } catch (err) {
    showError(err);
  }
}

async function renderPolo() {
  const [data, sections, rows] = await Promise.all([
    apiGet('getPoloSummary'),
    apiGet('getSections'),
    apiGet('getSectionSummary')
  ]);

  root().innerHTML = `
    <div class="topbar"><div>
      <h1 class="page-title">Polo Summary</h1>
      <div class="page-sub">สรุปยอดสั่งเสื้อแยกไซส์ สำหรับส่งร้านตัดเสื้อ</div>
    </div></div>

    <div class="card" style="padding:0;overflow-x:auto;">
      <table>
        <thead><tr><th>ไซส์</th><th>จำนวนหลัก (Included)</th><th>สั่งเพิ่ม (Extra)</th><th>รวม</th></tr></thead>
        <tbody>
          ${data.bySize.map(row => `<tr>
            <td class="mono">${row.size}</td>
            <td class="mono">${row.included}</td>
            <td class="mono">${row.extra}</td>
            <td class="mono" style="font-weight:600">${row.total}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>

    <div class="grid grid-3" style="margin-top:14px;">
      ${statCard('เสื้อหลัก', data.includedTotal)}
      ${statCard('เสื้อสั่งเพิ่ม', data.extraTotal, 'violet')}
      ${statCard('รวมทั้งหมด', data.grandTotal, 'green')}
    </div>

    <div class="section-title">สรุปตามกลุ่มเรียน (1–${sections.length || 6})</div>
    <div id="sectionSummaryTable" class="card" style="padding:0;overflow-x:auto;"></div>
  `;

  renderSectionSummaryTable(rows);
}

function renderSectionSummaryTable(rows) {
  const el = document.getElementById('sectionSummaryTable');
  if (!el) return;

  if (!rows.length) {
    el.innerHTML = '<div class="empty-state">ยังไม่มีข้อมูลกลุ่มเรียน — นำเข้ารายชื่อ Roster ในหน้า Settings ก่อน</div>';
    return;
  }

  el.innerHTML = `
    <table>
      <thead><tr>
        <th>กลุ่ม</th><th>นักศึกษา</th><th>ชำระแล้ว</th><th>ยังไม่ตรวจสลิป</th>
        <th>ต้องตรวจสอบ</th><th>โปโลเพิ่ม</th><th>ยอดรับแล้ว</th>
      </tr></thead>
      <tbody>
        ${rows.map(s => `<tr>
          <td class="mono" style="font-weight:600">${s.section}</td>
          <td class="mono">${s.total}</td>
          <td class="mono">${s.paid}</td>
          <td class="mono">${s.unverified}</td>
          <td class="mono">${s.needsAttention}</td>
          <td class="mono">${s.extraPolo}</td>
          <td class="mono">${fmtMoney(s.received)}</td>
        </tr>`).join('')}
      </tbody>
    </table>
  `;
}

async function renderSettings() {
  const s = await apiGet('getSettings');

  root().innerHTML = `
    <div class="topbar"><div>
      <h1 class="page-title">Settings</h1>
      <div class="page-sub">ตั้งค่าราคาและข้อมูลรุ่นการศึกษา — มีผลกับการคำนวณยอดทั้งระบบทันที</div>
    </div></div>

    <div class="card" style="max-width:440px;">
      <div class="field"><label>ปีการศึกษา</label><input id="s_year" value="${s.academicYear}"></div>
      <div class="field"><label>รหัสรุ่นนักศึกษา</label><input id="s_code" value="${s.studentCode}"></div>
      <div class="field"><label>ชื่อรุ่น</label><input id="s_batch" value="${s.batchName}"></div>
      <div class="field"><label>ราคาแพ็กเกจพื้นฐาน (บาท)</label><input type="number" id="s_base" value="${s.basePackagePrice}"></div>
      <div class="field"><label>ราคาโปโลเพิ่ม/ตัว (บาท)</label><input type="number" id="s_polo" value="${s.extraPoloPrice}"></div>
      <div class="field"><label>วันปิดรับชำระ</label><input id="s_deadline" value="${s.paymentDeadline}"></div>
      <div class="modal-actions" style="justify-content:flex-start;">
        <button class="btn-primary" onclick="saveSettingsForm()">บันทึกการตั้งค่า</button>
      </div>
    </div>

    <div class="section-title">นำเข้ารายชื่อนักศึกษาหลัก (Roster)</div>
    <div class="card" style="max-width:600px;">
      <div class="page-sub" style="margin-bottom:10px;">
        อัปโหลดไฟล์ .csv หรือวางข้อมูลเอง — คอลัมน์: รหัสนักศึกษา, คำนำหน้า, ชื่อ-นามสกุล, ชื่อเล่น, Section, เบอร์โทร
      </div>
      <input type="file" id="rosterFile" accept=".csv,.txt,text/csv,text/plain" onchange="onRosterFileChosen(this)" style="margin-bottom:10px;">
      <textarea id="rosterCsv" rows="6" style="width:100%;" placeholder="2611211105422, นางสาว, นัฐนันท์ สุปราการ, PANSA, Sec1, 0635240649"></textarea>
      <div class="modal-actions" style="justify-content:flex-start;">
        <button class="btn-secondary" onclick="importRoster()">นำเข้ารายชื่อ</button>
      </div>
    </div>
  `;
}

async function saveSettingsForm() {
  const payload = {
    academicYear: document.getElementById('s_year').value,
    studentCode: document.getElementById('s_code').value,
    batchName: document.getElementById('s_batch').value,
    basePackagePrice: document.getElementById('s_base').value,
    extraPoloPrice: document.getElementById('s_polo').value,
    paymentDeadline: document.getElementById('s_deadline').value
  };

  try {
    await apiPost('saveSettings', { data: payload });
    showToast('บันทึกการตั้งค่าแล้ว');
  } catch (err) {
    showError(err);
  }
}

function onRosterFileChosen(input) {
  const file = input.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = e => {
    document.getElementById('rosterCsv').value = e.target.result;
  };
  reader.readAsText(file, 'utf-8');
}

async function importRoster() {
  const text = document.getElementById('rosterCsv').value;
  if (!text.trim()) {
    showToast('กรุณาวางข้อมูลก่อน');
    return;
  }

  try {
    const res = await apiPost('importRosterCsv', { text });
    sectionsCache = null;
    showToast('นำเข้าแล้ว ' + res.imported + ' รายชื่อ');
  } catch (err) {
    showError(err);
  }
}

renderPage();
