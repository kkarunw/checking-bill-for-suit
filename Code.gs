/**
 * EVENT UNIFORM TRACKER
 * Google Apps Script backend for a Vercel/static frontend.
 *
 * Bind this script to the Google Sheet that receives Google Form responses.
 * Deploy as Web App and paste the /exec URL into config.js on the frontend.
 */

const SPREADSHEET_ID = '';

const SHEET_ROSTER = 'Roster';
const SHEET_VERIFICATION = 'PaymentVerification';
const SHEET_SETTINGS = 'Settings';
const SHEET_AUDIT = 'AuditLog';

const FORM_COLS = {
  TIMESTAMP: 0,
  ACK_PARENT: 1,
  ACK_PAYMENT_INFO: 2,
  STUDENT_ID: 3,
  TITLE: 4,
  FULL_NAME: 5,
  PHONE: 6,
  ACK_POLO_TERMS: 7,
  POLO_SIZE: 8,
  NICKNAME: 9,
  ACK_OTHER: 10,
  SLIP_URL: 11
};

const DEFAULT_SETTINGS = {
  academicYear: '2569',
  studentCode: '26',
  batchName: 'EVENT 69',
  basePackagePrice: 3600,
  extraPoloPrice: 500,
  paymentDeadline: '2569-08-31'
};

// ---------- HTTP API ----------

function doGet(e) {
  try {
    ensureInternalSheets_();
    const action = (e && e.parameter && e.parameter.action) || 'health';

    let result;
    switch (action) {
      case 'health':
        result = { status: 'ok', app: 'EVENT Uniform Tracker' };
        break;

      case 'getDashboardData':
        result = getDashboardData();
        break;

      case 'getStudents':
        result = getStudents({
          search: e.parameter.search || '',
          status: e.parameter.status || '',
          section: e.parameter.section || ''
        });
        break;

      case 'getReviewQueue':
        result = getReviewQueue();
        break;

      case 'getStudentDetail':
        result = getStudentDetail(e.parameter.studentId || '');
        break;

      case 'getSections':
        result = getSections();
        break;

      case 'getSectionSummary':
        result = getSectionSummary();
        break;

      case 'getPoloSummary':
        result = getPoloSummary();
        break;

      case 'getSettings':
        result = getSettings();
        break;

      case 'exportStudentsCsv':
        result = exportStudentsCsv({
          search: e.parameter.search || '',
          status: e.parameter.status || '',
          section: e.parameter.section || ''
        });
        break;

      default:
        throw new Error('Unknown action: ' + action);
    }

    return jsonResponse_({ ok: true, data: result });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message || String(err) });
  }
}

function doPost(e) {
  try {
    ensureInternalSheets_();

    const body = JSON.parse(
      e && e.postData && e.postData.contents ? e.postData.contents : '{}'
    );

    let result;
    switch (body.action) {
      case 'saveVerification':
        result = saveVerification(body.data || {});
        break;

      case 'saveSettings':
        result = saveSettings(body.data || {});
        break;

      case 'importRosterCsv':
        result = importRosterCsv(body.text || '');
        break;

      default:
        throw new Error('Unknown POST action: ' + body.action);
    }

    return jsonResponse_({ ok: true, data: result });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message || String(err) });
  }
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getSS_() {
  return SPREADSHEET_ID
    ? SpreadsheetApp.openById(SPREADSHEET_ID)
    : SpreadsheetApp.getActiveSpreadsheet();
}

// ---------- setup ----------

function ensureInternalSheets_() {
  const ss = getSS_();

  if (!ss.getSheetByName(SHEET_SETTINGS)) {
    const sh = ss.insertSheet(SHEET_SETTINGS);
    sh.getRange(1, 1, 1, 2).setValues([['Key', 'Value']]);
    const rows = Object.keys(DEFAULT_SETTINGS).map(k => [k, DEFAULT_SETTINGS[k]]);
    sh.getRange(2, 1, rows.length, 2).setValues(rows);
    sh.setFrozenRows(1);
    sh.autoResizeColumns(1, 2);
  }

  if (!ss.getSheetByName(SHEET_VERIFICATION)) {
    const sh = ss.insertSheet(SHEET_VERIFICATION);
    sh.getRange(1, 1, 1, 14).setValues([[
      'StudentID', 'FullName', 'TransferredAmount', 'TransferDate', 'TransferTime',
      'SenderName', 'SenderNameMatches', 'SlipNoteMatch', 'ExtraPoloConfirmed',
      'PaymentStatus', 'VerifiedBy', 'VerifiedAt', 'AdminNote', 'LastUpdated'
    ]]);
    sh.setFrozenRows(1);
  }

  if (!ss.getSheetByName(SHEET_ROSTER)) {
    const sh = ss.insertSheet(SHEET_ROSTER);
    sh.getRange(1, 1, 1, 6).setValues([[
      'StudentID', 'Title', 'FullName', 'Nickname', 'Section', 'Phone'
    ]]);
    sh.setFrozenRows(1);
  }

  if (!ss.getSheetByName(SHEET_AUDIT)) {
    const sh = ss.insertSheet(SHEET_AUDIT);
    sh.getRange(1, 1, 1, 6).setValues([[
      'Timestamp', 'User', 'StudentID', 'Field', 'OldValue', 'NewValue'
    ]]);
    sh.setFrozenRows(1);
  }
}

function getFormSheet_() {
  const ss = getSS_();
  const sheets = ss.getSheets();
  const internal = [
    SHEET_ROSTER,
    SHEET_VERIFICATION,
    SHEET_SETTINGS,
    SHEET_AUDIT
  ];

  for (const sh of sheets) {
    if (internal.indexOf(sh.getName()) !== -1) continue;
    if (sh.getLastRow() < 1) continue;

    const a1 = String(sh.getRange(1, 1).getValue());
    const d1 = String(sh.getRange(1, 4).getValue());

    if (
      a1.indexOf('ประทับเวลา') !== -1 &&
      d1.indexOf('รหัสนักศึกษา') !== -1
    ) {
      return sh;
    }
  }

  for (const sh of sheets) {
    if (internal.indexOf(sh.getName()) === -1) return sh;
  }

  throw new Error('ไม่พบชีตคำตอบฟอร์ม กรุณาตรวจสอบแท็บคำตอบ Google Form');
}

// ---------- settings ----------

function getSettings() {
  const sh = getSS_().getSheetByName(SHEET_SETTINGS);
  const values = sh.getDataRange().getValues();
  const settings = {};

  for (let i = 1; i < values.length; i++) {
    const key = values[i][0];
    if (!key) continue;
    settings[key] = values[i][1];
  }

  Object.keys(DEFAULT_SETTINGS).forEach(k => {
    if (!(k in settings)) settings[k] = DEFAULT_SETTINGS[k];
  });

  return settings;
}

function saveSettings(newSettings) {
  const sh = getSS_().getSheetByName(SHEET_SETTINGS);
  const before = getSettings();
  const values = sh.getDataRange().getValues();
  const keyRow = {};

  for (let i = 1; i < values.length; i++) {
    keyRow[values[i][0]] = i + 1;
  }

  Object.keys(newSettings).forEach(key => {
    const val = newSettings[key];
    if (keyRow[key]) {
      sh.getRange(keyRow[key], 2).setValue(val);
    } else {
      sh.appendRow([key, val]);
    }
  });

  writeAudit_(
    'SETTINGS',
    Session.getActiveUser().getEmail() || 'staff',
    'settings',
    JSON.stringify(before),
    JSON.stringify(newSettings)
  );

  return getSettings();
}

// ---------- roster ----------

function getRoster_() {
  const sh = getSS_().getSheetByName(SHEET_ROSTER);
  const values = sh.getDataRange().getValues();
  const roster = {};

  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const id = normalizeStudentId_(row[0]);
    if (!id) continue;

    roster[id] = {
      studentId: id,
      title: row[1] || '',
      fullName: row[2] || '',
      nickname: row[3] || '',
      section: row[4] || '',
      phone: row[5] || ''
    };
  }

  return roster;
}

function getRosterList() {
  return Object.values(getRoster_());
}

function importRosterCsv(text) {
  const sh = getSS_().getSheetByName(SHEET_ROSTER);
  const lines = String(text || '')
    .split(/\r?\n/)
    .filter(l => l.trim().length > 0);

  if (!lines.length) return { imported: 0 };

  const delimiter = lines[0].indexOf('\t') !== -1 ? '\t' : ',';
  let startIdx = 0;

  if (/รหัส|student.?id/i.test(lines[0])) startIdx = 1;

  const rows = [];
  for (let i = startIdx; i < lines.length; i++) {
    const cols = lines[i].split(delimiter).map(c => c.trim());
    const id = normalizeStudentId_(cols[0]);
    if (!id) continue;

    rows.push([
      id,
      cols[1] || '',
      cols[2] || '',
      cols[3] || '',
      cols[4] || '',
      cols[5] || ''
    ]);
  }

  if (!rows.length) return { imported: 0 };

  const lastRow = sh.getLastRow();
  if (lastRow > 1) {
    sh.getRange(2, 1, lastRow - 1, 6).clearContent();
  }

  sh.getRange(2, 1, rows.length, 6).setValues(rows);
  writeAudit_('ROSTER', 'staff', 'roster_import', '', rows.length + ' rows');

  return { imported: rows.length };
}

// ---------- verification ----------

function getVerificationMap_() {
  const sh = getSS_().getSheetByName(SHEET_VERIFICATION);
  const values = sh.getDataRange().getValues();
  const map = {};

  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const id = normalizeStudentId_(row[0]);
    if (!id) continue;

    map[id] = {
      rowIndex: i + 1,
      studentId: id,
      fullName: row[1] || '',
      transferredAmount: row[2] === '' ? null : Number(row[2]),
      transferDate: row[3] || '',
      transferTime: row[4] || '',
      senderName: row[5] || '',
      senderNameMatches: row[6] || '',
      slipNoteMatch: row[7] || '',
      extraPoloConfirmed: row[8] === '' ? 0 : Number(row[8]),
      paymentStatus: row[9] || '',
      verifiedBy: row[10] || '',
      verifiedAt: row[11] || '',
      adminNote: row[12] || '',
      lastUpdated: row[13] || ''
    };
  }

  return map;
}

function saveVerification(data) {
  const settings = getSettings();
  const sh = getSS_().getSheetByName(SHEET_VERIFICATION);
  const id = normalizeStudentId_(data.studentId);

  if (!id) throw new Error('รหัสนักศึกษาไม่ถูกต้อง');

  const map = getVerificationMap_();
  const existing = map[id];

  const amount =
    data.transferredAmount === '' || data.transferredAmount == null
      ? null
      : Number(data.transferredAmount);

  const extraQty =
    data.extraPoloConfirmed === '' || data.extraPoloConfirmed == null
      ? 0
      : Number(data.extraPoloConfirmed);

  const result = reconcilePayment_(
    Number(settings.basePackagePrice),
    Number(settings.extraPoloPrice),
    amount,
    extraQty
  );

  const now = new Date();
  const verifier =
    data.verifiedBy ||
    Session.getActiveUser().getEmail() ||
    'staff';

  const rowValues = [
    id,
    data.fullName || (existing ? existing.fullName : ''),
    amount === null ? '' : amount,
    data.transferDate || '',
    data.transferTime || '',
    data.senderName || '',
    data.senderNameMatches || '',
    data.slipNoteMatch || '',
    extraQty,
    result.status,
    verifier,
    now,
    data.adminNote || (existing ? existing.adminNote : ''),
    now
  ];

  if (existing) {
    sh.getRange(existing.rowIndex, 1, 1, rowValues.length).setValues([rowValues]);
  } else {
    sh.appendRow(rowValues);
  }

  writeAudit_(
    id,
    verifier,
    'payment_status',
    existing ? existing.paymentStatus : '(none)',
    result.status
  );

  return {
    studentId: id,
    status: result.status,
    possibleExtraPolo: result.possibleExtraPolo || 0
  };
}

function reconcilePayment_(basePrice, poloPrice, transferredAmount, confirmedExtraQty) {
  if (transferredAmount === null || transferredAmount === undefined) {
    return { status: 'UNVERIFIED' };
  }

  if (confirmedExtraQty !== null && confirmedExtraQty !== undefined) {
    const expected = basePrice + confirmedExtraQty * poloPrice;
    const diff = transferredAmount - expected;

    if (diff === 0) {
      return { status: confirmedExtraQty > 0 ? 'PAID_EXTRA' : 'PAID' };
    }
    if (diff < 0) return { status: 'UNDERPAID', diff };
    return { status: 'OVERPAID', diff };
  }

  const excess = transferredAmount - basePrice;

  if (excess === 0) return { status: 'PAID' };
  if (excess < 0) return { status: 'UNDERPAID', diff: excess };

  if (excess > 0 && poloPrice > 0 && excess % poloPrice === 0) {
    return {
      status: 'REVIEW',
      possibleExtraPolo: excess / poloPrice
    };
  }

  return { status: 'REVIEW' };
}

function normalizeStudentId_(raw) {
  if (raw === null || raw === undefined) return '';

  let s = String(raw).trim();

  if (/^\d+(\.\d+)?e[+-]?\d+$/i.test(s)) {
    s = Number(raw).toFixed(0);
  }

  return s.replace(/\s+/g, '');
}

function writeAudit_(studentId, user, field, oldValue, newValue) {
  const sh = getSS_().getSheetByName(SHEET_AUDIT);
  sh.appendRow([
    new Date(),
    user || 'system',
    studentId,
    field,
    oldValue,
    newValue
  ]);
}

// ---------- form submissions ----------

function readSubmissions_() {
  const sh = getFormSheet_();
  const lastRow = sh.getLastRow();

  if (lastRow < 2) return [];

  const values = sh.getRange(2, 1, lastRow - 1, 12).getValues();
  const submissions = [];

  values.forEach((row, idx) => {
    const id = normalizeStudentId_(row[FORM_COLS.STUDENT_ID]);
    if (!id) return;

    submissions.push({
      rowNumber: idx + 2,
      timestamp: formatTimestamp_(row[FORM_COLS.TIMESTAMP]),
      timestampValue:
        row[FORM_COLS.TIMESTAMP] instanceof Date
          ? row[FORM_COLS.TIMESTAMP].getTime()
          : 0,
      studentId: id,
      title: row[FORM_COLS.TITLE] || '',
      fullName: row[FORM_COLS.FULL_NAME] || '',
      phone: row[FORM_COLS.PHONE] || '',
      poloSize: row[FORM_COLS.POLO_SIZE] || '',
      nickname: String(row[FORM_COLS.NICKNAME] || '').trim().toUpperCase(),
      slipUrl: row[FORM_COLS.SLIP_URL] || '',
      idLooksValid: /^\d{13}$/.test(id)
    });
  });

  return submissions;
}

function formatTimestamp_(val) {
  if (!val) return '';

  if (val instanceof Date) {
    return Utilities.formatDate(
      val,
      Session.getScriptTimeZone() || 'Asia/Bangkok',
      'dd MMM yyyy, HH:mm'
    );
  }

  return String(val);
}

function buildStudentRecords_() {
  const submissions = readSubmissions_();
  const roster = getRoster_();
  const verification = getVerificationMap_();
  const settings = getSettings();

  const byId = {};
  submissions.forEach(sub => {
    if (!byId[sub.studentId]) byId[sub.studentId] = [];
    byId[sub.studentId].push(sub);
  });

  const records = [];

  Object.keys(byId).forEach(id => {
    const subs = byId[id].sort(
      (a, b) => (b.timestampValue || 0) - (a.timestampValue || 0)
    );

    const latest = subs[0];
    const isDuplicate = subs.length > 1;
    const rosterInfo = roster[id];
    const v = verification[id];

    let status = v ? v.paymentStatus : 'UNVERIFIED';
    if (!status) status = 'UNVERIFIED';
    if (isDuplicate) status = 'DUPLICATE';

    records.push({
      studentId: id,
      title: latest.title,
      fullName: latest.fullName,
      nickname: latest.nickname,
      phone: latest.phone,
      section: rosterInfo ? rosterInfo.section : '',
      inRoster: !!rosterInfo,
      idLooksValid: latest.idLooksValid,
      poloSize: latest.poloSize,
      slipUrl: latest.slipUrl,
      submittedAt: latest.timestamp,
      submittedAtValue: latest.timestampValue || 0,
      submissionCount: subs.length,
      allSubmissions: subs,
      transferredAmount: v ? v.transferredAmount : null,
      transferDate: v ? v.transferDate : '',
      senderName: v ? v.senderName : '',
      extraPoloConfirmed: v ? v.extraPoloConfirmed : 0,
      status,
      adminNote: v ? v.adminNote : '',
      verifiedBy: v ? v.verifiedBy : '',
      basePackagePrice: Number(settings.basePackagePrice),
      extraPoloPrice: Number(settings.extraPoloPrice)
    });
  });

  return records;
}

// ---------- public data functions ----------

function getDashboardData() {
  const records = buildStudentRecords_();
  const settings = getSettings();

  let paid = 0;
  let unverified = 0;
  let review = 0;
  let extraPolo = 0;
  let totalReceived = 0;
  let duplicate = 0;
  let underpaid = 0;

  records.forEach(r => {
    if (r.status === 'PAID' || r.status === 'PAID_EXTRA') paid++;
    if (r.status === 'UNVERIFIED') unverified++;
    if (r.status === 'REVIEW') review++;
    if (r.status === 'DUPLICATE') duplicate++;
    if (r.status === 'UNDERPAID') underpaid++;
    if (r.extraPoloConfirmed > 0) extraPolo += r.extraPoloConfirmed;
    if (r.transferredAmount) totalReceived += r.transferredAmount;
  });

  const total = records.length;

  const needsAttention = records
    .filter(r =>
      ['REVIEW', 'UNDERPAID', 'DUPLICATE'].indexOf(r.status) !== -1 ||
      !r.idLooksValid
    )
    .sort((a, b) => (b.submittedAtValue || 0) - (a.submittedAtValue || 0))
    .slice(0, 12)
    .map(r => ({
      studentId: r.studentId,
      fullName: r.fullName,
      transferredAmount: r.transferredAmount,
      status: r.status,
      idLooksValid: r.idLooksValid,
      note: buildIssueNote_(r)
    }));

  return {
    settings,
    totalStudents: total,
    paidCount: paid,
    unverifiedCount: unverified,
    reviewCount: review,
    duplicateCount: duplicate,
    underpaidCount: underpaid,
    extraPoloCount: extraPolo,
    totalReceived,
    progressPct: total ? Math.round((paid / total) * 1000) / 10 : 0,
    needsAttention
  };
}

function buildIssueNote_(r) {
  if (!r.idLooksValid) {
    return 'รหัสนักศึกษาไม่ใช่รูปแบบ 13 หลัก — ตรวจสอบว่ากรอกผิดหรือไม่';
  }
  if (r.status === 'DUPLICATE') {
    return 'ส่งฟอร์มซ้ำ ' + r.submissionCount + ' ครั้ง';
  }
  if (r.status === 'UNDERPAID') return 'ชำระไม่ครบยอด';
  if (r.status === 'REVIEW') return 'ยอดโอนไม่ตรงยอดมาตรฐาน ต้องตรวจสอบ';
  return '';
}

function getStudents(filters) {
  let records = buildStudentRecords_();
  filters = filters || {};

  if (filters.status) {
    records = records.filter(r => r.status === filters.status);
  }

  if (filters.search) {
    const q = filters.search.trim().toLowerCase();
    records = records.filter(r =>
      r.studentId.toLowerCase().indexOf(q) !== -1 ||
      r.fullName.toLowerCase().indexOf(q) !== -1 ||
      r.nickname.toLowerCase().indexOf(q) !== -1
    );
  }

  if (filters.section) {
    records = records.filter(r => r.section === filters.section);
  }

  records.sort((a, b) => a.fullName.localeCompare(b.fullName, 'th'));
  return records;
}

function getReviewQueue() {
  return buildStudentRecords_()
    .filter(r =>
      ['REVIEW', 'UNDERPAID', 'DUPLICATE', 'UNVERIFIED'].indexOf(r.status) !== -1 ||
      !r.idLooksValid
    )
    .sort((a, b) => (b.submittedAtValue || 0) - (a.submittedAtValue || 0));
}

function getStudentDetail(studentId) {
  const id = normalizeStudentId_(studentId);
  const records = buildStudentRecords_();
  const record = records.find(r => r.studentId === id);

  if (!record) return null;

  const sh = getSS_().getSheetByName(SHEET_AUDIT);
  const values = sh.getDataRange().getValues();
  const history = [];

  for (let i = 1; i < values.length; i++) {
    if (normalizeStudentId_(values[i][2]) === id) {
      history.push({
        timestamp: formatTimestamp_(values[i][0]),
        user: values[i][1],
        field: values[i][3],
        oldValue: values[i][4],
        newValue: values[i][5]
      });
    }
  }

  history.reverse();
  record.auditHistory = history;
  return record;
}

function getSections() {
  const roster = getRoster_();
  const sections = {};

  Object.values(roster).forEach(r => {
    if (r.section) sections[r.section] = true;
  });

  return Object.keys(sections).sort((a, b) =>
    a.localeCompare(b, 'th', { numeric: true })
  );
}

function getSectionSummary() {
  const records = buildStudentRecords_();
  const bySection = {};

  records.forEach(r => {
    const key = r.section || 'ไม่ระบุกลุ่ม';

    if (!bySection[key]) {
      bySection[key] = {
        section: key,
        total: 0,
        paid: 0,
        needsAttention: 0,
        unverified: 0,
        extraPolo: 0,
        received: 0
      };
    }

    const s = bySection[key];
    s.total += 1;

    if (r.status === 'PAID' || r.status === 'PAID_EXTRA') s.paid += 1;
    if (r.status === 'UNVERIFIED') s.unverified += 1;

    if (['REVIEW', 'UNDERPAID', 'DUPLICATE'].indexOf(r.status) !== -1) {
      s.needsAttention += 1;
    }

    s.extraPolo += r.extraPoloConfirmed || 0;

    if (r.transferredAmount) {
      s.received += r.transferredAmount;
    }
  });

  return Object.values(bySection).sort((a, b) =>
    a.section.localeCompare(b.section, 'th', { numeric: true })
  );
}

function getPoloSummary() {
  const records = buildStudentRecords_();
  const bySize = {};
  let includedTotal = 0;
  let extraTotal = 0;

  records.forEach(r => {
    const size = String(r.poloSize || 'ไม่ระบุ').trim();

    if (!bySize[size]) {
      bySize[size] = { included: 0, extra: 0 };
    }

    bySize[size].included += 1;
    bySize[size].extra += r.extraPoloConfirmed || 0;
    includedTotal += 1;
    extraTotal += r.extraPoloConfirmed || 0;
  });

  return {
    bySize: Object.keys(bySize)
      .sort()
      .map(size => ({
        size,
        included: bySize[size].included,
        extra: bySize[size].extra,
        total: bySize[size].included + bySize[size].extra
      })),
    includedTotal,
    extraTotal,
    grandTotal: includedTotal + extraTotal
  };
}

function exportStudentsCsv(filters) {
  const records = getStudents(filters);

  const header = [
    'StudentID',
    'FullName',
    'Section',
    'PoloSize',
    'ExtraPolo',
    'TransferredAmount',
    'Status'
  ];

  const rows = records.map(r => [
    r.studentId,
    r.fullName,
    r.section,
    r.poloSize,
    r.extraPoloConfirmed,
    r.transferredAmount || '',
    r.status
  ]);

  return [header]
    .concat(rows)
    .map(row =>
      row
        .map(cell => '"' + String(cell).replace(/"/g, '""') + '"')
        .join(',')
    )
    .join('\n');
}
