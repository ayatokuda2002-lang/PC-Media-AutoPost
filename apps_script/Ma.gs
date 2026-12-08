function doGet() {
  var html = HtmlService.createHtmlOutputFromFile('Index').getContent();
  var ui = HtmlService.createHtmlOutputFromFile('PosterUI').getContent();
  return HtmlService.createHtmlOutput(html.replace('</body>', ui + '</body>'))
    .setTitle('PC Media — Livestream Bóng Đá by Vinh Huy')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function loginUser(username, password) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Users');
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim().toLowerCase() === String(username).trim().toLowerCase() &&
        String(data[i][1]).trim() === String(password).trim()) {
      return {
        status: 'success',
        user: {
          username: String(data[i][0]).trim(),
          role: String(data[i][2]).trim().toLowerCase(),
          name: String(data[i][3]).trim(),
          email: String(data[i][4] || '').trim()
        }
      };
    }
  }
  return { status: 'error', message: 'Sai tài khoản hoặc mật khẩu!' };
}

function getInitialBundle(role, staffName) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cleanRole = String(role || 'staff').trim().toLowerCase();
  const cleanName = String(staffName || '').trim().toLowerCase();
  const isAdmin = (cleanRole === 'admin');
  const isSecretary = (cleanRole === 'secretary');
  const isCtv = (cleanRole === 'ctv');

  const cfgSheet = ss.getSheetByName('Config');
  const cfgData = cfgSheet ? cfgSheet.getDataRange().getValues() : [];
  const services = [], cskh = [], cams = [], blvs = [], statuses = [];
  for (let i = 1; i < cfgData.length; i++) {
    if (cfgData[i][0]) services.push({ name: cfgData[i][0], price: Number(cfgData[i][1] || 0) });
    if (cfgData[i][2]) cskh.push(String(cfgData[i][2]).trim());
    if (cfgData[i][3]) cams.push(String(cfgData[i][3]).trim());
    if (cfgData[i][4]) blvs.push(String(cfgData[i][4]).trim());
    if (cfgData[i][5]) statuses.push(String(cfgData[i][5]).trim());
  }
  const fbLink = (cfgData.length > 1 && cfgData[1][6]) ? String(cfgData[1][6]).trim() : '';
  const ytLink = (cfgData.length > 1 && cfgData[1][7]) ? String(cfgData[1][7]).trim() : 'https://www.youtube.com/@PC.media.0110';

  const txSheet = ss.getSheetByName('Nhat_Ky_Thu_Chi');
  const maxRow = txSheet.getLastRow();
  const list = [];
  if (maxRow >= 2) {
    const range = txSheet.getRange(2, 1, maxRow - 1, 25);
    const data = range.getDisplayValues();
    const raw = range.getValues();
    const tz = Session.getScriptTimeZone();

    for (let i = 0; i < data.length; i++) {
      if (!data[i][1]) continue;

      const cskhName = String(data[i][16] || '').trim();
      const camName = String(data[i][18] || '').trim();
      const blvName = String(data[i][20] || '').trim();

      if (isCtv) {
        const isAssigned = (cleanName !== '') && (
          cskhName.toLowerCase() === cleanName ||
          camName.toLowerCase() === cleanName ||
          blvName.toLowerCase() === cleanName
        );
        if (!isAssigned) continue;
      }

      let isoDate = String(data[i][1]).trim();
      if (raw[i][1] instanceof Date) {
        isoDate = Utilities.formatDate(raw[i][1], tz, 'yyyy-MM-dd');
      } else if (isoDate.includes('/')) {
        const p = isoDate.split('/');
        if (p.length === 3) isoDate = `${p[2]}-${p[1].padStart(2, '0')}-${p[0].padStart(2, '0')}`;
      }
      const vnDate = isoDate.includes('-') ? isoDate.split('-').reverse().join('/') : data[i][1];

      list.push({
        rowIndex: i + 2, id: data[i][0], date: vnDate, isoDate: isoDate, time: data[i][2],
        status: data[i][3], alert: data[i][4], project: data[i][5], match: data[i][6],
        pitch: data[i][7], pitchNum: String(data[i][8] || '').trim(),
        phone: String(data[i][9] || '').trim(), channel: String(data[i][10] || '').trim(),
        service: data[i][11],
        revenue: isAdmin ? Number(raw[i][12] || 0) : 0,
        deposit: isAdmin ? Number(raw[i][13] || 0) : 0,
        remaining: isAdmin ? Number(raw[i][14] || 0) : 0,
        payStatus: data[i][15],
        cskh: cskhName, cskhCost: (isAdmin || cskhName.toLowerCase() === cleanName) ? Number(raw[i][17] || 0) : 0,
        cam: camName, camCost: (isAdmin || camName.toLowerCase() === cleanName) ? Number(raw[i][19] || 0) : 0,
        blv: blvName, blvCost: (isAdmin || blvName.toLowerCase() === cleanName) ? Number(raw[i][21] || 0) : 0,
        otherCost: isAdmin ? Number(raw[i][22] || 0) : 0,
        profit: isAdmin ? Number(raw[i][23] || 0) : 0,
        note: data[i][24] || ''
      });
    }
  }

  posterAttachTeams_(txSheet, list);
  const customers = [];
  if (isAdmin || isSecretary) {
    const custSheet = ss.getSheetByName('Khach_Hang');
    if (custSheet && custSheet.getLastRow() >= 2) {
      const cData = custSheet.getRange(2, 1, custSheet.getLastRow() - 1, 9).getValues();
      for (let i = 0; i < cData.length; i++) {
        if (!cData[i][1] && !cData[i][2]) continue;
        customers.push({
          rowIndex: i + 2, id: String(cData[i][0]).trim(), name: String(cData[i][1]).trim(),
          phone: String(cData[i][2]).trim(), channel: String(cData[i][3]).trim(),
          category: String(cData[i][4]).trim(), pitch: String(cData[i][5]).trim(),
          bookings: Number(cData[i][6] || 0),
          totalSpent: isAdmin ? Number(cData[i][7] || 0) : 0,
          note: String(cData[i][8]).trim()
        });
      }
    }
  }

  return {
    config: { services, cskh, cams, blvs, statuses, fbLink, ytLink },
    transactions: list.reverse(),
    customers: customers.reverse()
  };
}

function saveCompanyLinks(fbLink, ytLink) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cfgSheet = ss.getSheetByName('Config');
  cfgSheet.getRange('G1').setValue('Link_Facebook_Cong_Ty');
  cfgSheet.getRange('H1').setValue('Link_YouTube_Cong_Ty');
  cfgSheet.getRange('G2').setValue(String(fbLink || '').trim());
  cfgSheet.getRange('H2').setValue(String(ytLink || '').trim());
  return { status: 'success' };
}

function upsertCustomer(cust) {
  const cleanPhone = String(cust.phone || '').replace(/\s+/g, '').trim();
  const cleanName = String(cust.name || '').trim();
  if (!cleanPhone && !cleanName) return;

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName('Khach_Hang');
  if (!sheet) {
    sheet = ss.insertSheet('Khach_Hang');
    sheet.appendRow(['Ma_KH', 'Ten_Khach_Doi', 'SDT_Zalo', 'Kenh_Lien_He', 'Phan_Loai', 'San_Quen_Khu_Vuc', 'So_Lan_Dat', 'Tong_Chi_Tieu', 'Ghi_Chu_KH']);
  }
  const data = sheet.getDataRange().getValues();
  let foundRow = -1;
  if (cleanPhone) {
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][2] || '').replace(/\s+/g, '').trim() === cleanPhone) { foundRow = i + 1; break; }
    }
  }
  const addBookings = Number(cust.addBookings || 0);
  const addSpent = Number(cust.addSpent || 0);

  if (foundRow !== -1) {
    const cur = sheet.getRange(foundRow, 2, 1, 8).getValues()[0];
    sheet.getRange(foundRow, 2, 1, 8).setValues([[
      cleanName || cur[0], cleanPhone, cust.channel || cur[2] || 'Zalo',
      cust.category || cur[3] || 'Khách quen', cust.pitch || cur[4] || '',
      Number(cur[5] || 0) + addBookings, Number(cur[6] || 0) + addSpent, cust.custNote || cur[7] || ''
    ]]);
    sheet.getRange(foundRow, 3).setNumberFormat('@');
  } else if (cleanPhone) {
    const nextRow = sheet.getLastRow() + 1;
    sheet.getRange(nextRow, 1, 1, 9).setValues([[
      'KH-' + String(nextRow - 1).padStart(3, '0'), cleanName, cleanPhone,
      cust.channel || 'Zalo', cust.category || 'Khách lẻ', cust.pitch || '',
      Math.max(addBookings, 1), addSpent, cust.custNote || ''
    ]]);
    sheet.getRange(nextRow, 3).setNumberFormat('@');
  }
}

function getNextEmptyTxRow(sheet) {
  const colB = sheet.getRange(2, 2, Math.max(sheet.getLastRow(), 2), 1).getValues();
  for (let i = 0; i < colB.length; i++) { if (!colB[i][0]) return i + 2; }
  return sheet.getLastRow() + 1;
}

function addTransaction(tx) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Nhat_Ky_Thu_Chi');
  const r = getNextEmptyTxRow(sheet);
  const code = 'PCM-' + String(r - 1).padStart(3, '0');
  sheet.getRange(r, 1, 1, 25).setValues([[
    code, tx.date, tx.time || '', tx.status,
    `=IF(B${r}=""; ""; IF(OR(D${r}="Mới chốt (Chờ cọc)"; D${r}="Đã xác nhận (Chờ live)"); IF(B${r}-TODAY()=1; "⚠️ NGÀY MAI LIVE"; IF(B${r}=TODAY(); "🔴 HÔM NAY LIVE"; IF(B${r}<TODAY(); "❗ Quá hạn chưa chốt"; "⏳ Còn " & (B${r}-TODAY()) & " ngày"))); "✅ Xong"))`,
    tx.project || 'Trận lẻ', tx.match, tx.pitch || '', tx.pitchNum || '', tx.phone || '', tx.channel || '', tx.service,
    Number(tx.revenue || 0), Number(tx.deposit || 0),
    `=IF(B${r}=""; ""; IF(P${r}="Đã thu đủ"; 0; M${r}-N${r}))`,
    tx.payStatus || 'Chưa thu', tx.cskh || '', Number(tx.cskhCost || 0),
    tx.cam || '', Number(tx.camCost || 0), tx.blv || '', Number(tx.blvCost || 0), Number(tx.otherCost || 0),
    `=IF(B${r}=""; ""; M${r}-(R${r}+T${r}+V${r}+W${r}))`, tx.note || ''
  ]]);
  sheet.getRange(r, 2).setNumberFormat('dd/mm/yyyy');
  sheet.getRange(r, 10).setNumberFormat('@');
  posterWriteTeams_(r, tx);
  if (tx.phone) upsertCustomer({ name: tx.match, phone: tx.phone, channel: tx.channel, category: tx.custCategory || 'Khách lẻ', pitch: tx.pitch, addBookings: 1, addSpent: Number(tx.revenue || 0) });
  return { status: 'success', id: code, rowIndex: r };
}

function updateTransaction(r, tx) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Nhat_Ky_Thu_Chi');
  const existing = sheet.getRange(r, 1, 1, 23).getValues()[0];
  const existingId = existing[0];

  const isLimited = Boolean(tx.keepOriginalFinance);
  const finalRev       = isLimited ? Number(existing[12] || 0) : Number(tx.revenue || 0);
  const finalDep       = isLimited ? Number(existing[13] || 0) : Number(tx.deposit || 0);
  const finalCskhCost  = isLimited ? Number(existing[17] || 0) : Number(tx.cskhCost || 0);
  const finalCamCost   = isLimited ? Number(existing[19] || 0) : Number(tx.camCost || 0);
  const finalBlvCost   = isLimited ? Number(existing[21] || 0) : Number(tx.blvCost || 0);
  const finalOtherCost = isLimited ? Number(existing[22] || 0) : Number(tx.otherCost || 0);

  sheet.getRange(r, 1, 1, 25).setValues([[
    existingId, tx.date, tx.time || '', tx.status,
    `=IF(B${r}=""; ""; IF(OR(D${r}="Mới chốt (Chờ cọc)"; D${r}="Đã xác nhận (Chờ live)"); IF(B${r}-TODAY()=1; "⚠️ NGÀY MAI LIVE"; IF(B${r}=TODAY(); "🔴 HÔM NAY LIVE"; IF(B${r}<TODAY(); "❗ Quá hạn chưa chốt"; "⏳ Còn " & (B${r}-TODAY()) & " ngày"))); "✅ Xong"))`,
    tx.project || 'Trận lẻ', tx.match, tx.pitch || '', tx.pitchNum || '', tx.phone || '', tx.channel || '', tx.service,
    finalRev, finalDep,
    `=IF(B${r}=""; ""; IF(P${r}="Đã thu đủ"; 0; M${r}-N${r}))`,
    tx.payStatus || 'Chưa thu', tx.cskh || '', finalCskhCost,
    tx.cam || '', finalCamCost, tx.blv || '', finalBlvCost, finalOtherCost,
    `=IF(B${r}=""; ""; M${r}-(R${r}+T${r}+V${r}+W${r}))`, tx.note || ''
  ]]);
  sheet.getRange(r, 2).setNumberFormat('dd/mm/yyyy');
  sheet.getRange(r, 10).setNumberFormat('@');
  posterWriteTeams_(r, tx);
  if (tx.phone) upsertCustomer({ name: tx.match, phone: tx.phone, channel: tx.channel, category: tx.custCategory || '', pitch: tx.pitch, addBookings: 0, addSpent: 0 });
  return { status: 'success' };
}

function deleteTransaction(rowIndex) {
  SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Nhat_Ky_Thu_Chi').deleteRow(rowIndex);
  return { status: 'success' };
}

function updateQuickStatus(rowIndex, newStatus, newPayStatus) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Nhat_Ky_Thu_Chi');
  if (newStatus) sheet.getRange(rowIndex, 4).setValue(newStatus);
  if (newPayStatus) sheet.getRange(rowIndex, 16).setValue(newPayStatus);
  return { status: 'success' };
}

function changeOwnPassword(username, oldPass, newPass) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Users');
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim().toLowerCase() === String(username).trim().toLowerCase()) {
      if (String(data[i][1]).trim() !== String(oldPass).trim()) return { status: 'error', message: 'Mật khẩu hiện tại không chính xác!' };
      sheet.getRange(i + 1, 2).setValue(String(newPass).trim());
      return { status: 'success' };
    }
  }
  return { status: 'error', message: 'Không tìm thấy tài khoản!' };
}

function getAllUsers() {
  const data = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Users').getDataRange().getValues();
  const users = [];
  for (let i = 1; i < data.length; i++) {
    if (!data[i][0]) continue;
    users.push({ rowIndex: i + 1, username: String(data[i][0]).trim(), role: String(data[i][2]).trim().toLowerCase(), name: String(data[i][3]).trim(), email: String(data[i][4] || '').trim() });
  }
  return users;
}

function addStaffAndAccount(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cfgSheet = ss.getSheetByName('Config');
  const name = String(payload.name).trim();
  function appendCol(colIdx) {
    const vals = cfgSheet.getRange(2, colIdx, Math.max(cfgSheet.getLastRow(), 2), 1).getValues();
    let target = 2;
    for (let i = 0; i < vals.length; i++) {
      if (String(vals[i][0]).trim() === name) return;
      if (vals[i][0] !== '') target = i + 3;
    }
    cfgSheet.getRange(target, colIdx).setValue(name);
  }
  if (payload.isCskh) appendCol(3);
  if (payload.isCam) appendCol(4);
  if (payload.isBlv) appendCol(5);

  if (payload.createAccount) {
    const uSheet = ss.getSheetByName('Users');
    const uData = uSheet.getDataRange().getValues();
    const uname = String(payload.username).trim();
    for (let i = 1; i < uData.length; i++) {
      if (String(uData[i][0]).trim().toLowerCase() === uname.toLowerCase()) return { status: 'error', message: `Tên đăng nhập "${uname}" đã tồn tại!` };
    }
    uSheet.appendRow([uname, String(payload.password).trim(), payload.role || 'staff', name, String(payload.email || '').trim()]);
  }
  return { status: 'success' };
}

function updateUserRoleOrPass(rowIndex, newRole, newPass, newEmail) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Users');
  if (newRole) sheet.getRange(rowIndex, 3).setValue(newRole);
  if (newPass) sheet.getRange(rowIndex, 2).setValue(String(newPass).trim());
  if (newEmail !== undefined && newEmail !== null) sheet.getRange(rowIndex, 5).setValue(String(newEmail).trim());
  return { status: 'success' };
}

function deleteUserAccount(rowIndex) {
  SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Users').deleteRow(rowIndex);
  return { status: 'success' };
}

function sendDailyReminderEmail() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const data = ss.getSheetByName('Nhat_Ky_Thu_Chi').getDataRange().getDisplayValues();
  const uSheet = ss.getSheetByName('Users');
  const emailByName = {};
  const adminEmails = [];

  if (uSheet) {
    const uData = uSheet.getDataRange().getValues();
    for (let i = 1; i < uData.length; i++) {
      const role = String(uData[i][2] || '').trim().toLowerCase();
      const fullName = String(uData[i][3] || '').trim().toLowerCase();
      const mail = String(uData[i][4] || '').trim();
      if (mail && mail.includes('@')) {
        if (fullName) emailByName[fullName] = mail;
        if (role === 'admin' && !adminEmails.includes(mail)) adminEmails.push(mail);
      }
    }
  }
  const ownerEmail = Session.getActiveUser().getEmail();
  if (ownerEmail && !adminEmails.includes(ownerEmail)) adminEmails.push(ownerEmail);

  const adminAlerts = [];
  const staffTasksMap = {};
  function addTask(staffName, roleLabel, lineText) {
    const mail = emailByName[String(staffName || '').trim().toLowerCase()];
    if (!mail) return;
    if (!staffTasksMap[mail]) staffTasksMap[mail] = { name: String(staffName).trim(), lines: [] };
    staffTasksMap[mail].lines.push(`• [${roleLabel}] ${lineText}`);
  }

  for (let i = 1; i < data.length; i++) {
    if (data[i][4] === '⚠️ NGÀY MAI LIVE') {
      const san = data[i][8] ? `${data[i][7]} (${data[i][8]})` : (data[i][7] || 'Chưa rõ sân');
      const cam = String(data[i][18] || '').trim();
      const blv = String(data[i][20] || '').trim();
      const note = data[i][24] ? ` | Ghi chú: ${data[i][24]}` : '';
      const base = `${data[i][2] || ''} | ${data[i][6]} — Sân: ${san} | SĐT: ${data[i][9] || 'Chưa có'}${note}`;
      adminAlerts.push(`• ${base} | Quay: ${cam || 'Chưa xếp'} | BLV: ${blv || 'Chưa xếp'}`);
      if (cam) addTask(cam, 'QUAY PHIM', `${base} (BLV: ${blv || 'Chưa xếp'})`);
      if (blv) addTask(blv, 'BLV', `${base} (Quay: ${cam || 'Chưa xếp'})`);
    }
  }

  if (adminAlerts.length > 0 && adminEmails.length > 0) {
    MailApp.sendEmail({
      to: adminEmails.join(','),
      subject: `⚠️ [PC Media] Nhắc lịch ${adminAlerts.length} trận Livestream ngày mai`,
      body: `Chào Vinh Huy,\n\nTổng hợp lịch Livestream PC Media ngày mai:\n\n${adminAlerts.join('\n')}\n\nMở file quản lý: ${ss.getUrl()}`
    });
  }
  Object.keys(staffTasksMap).forEach(mail => {
    if (adminEmails.includes(mail)) return;
    const info = staffTasksMap[mail];
    MailApp.sendEmail({
      to: mail,
      subject: `⚠️ [PC Media] Nhắc lịch quay/live ngày mai — ${info.name}`,
      body: `Chào ${info.name},\n\nBạn có lịch công tác Livestream cùng PC Media ngày mai:\n\n${info.lines.join('\n')}\n\nLưu ý kiểm tra pin, thẻ nhớ, micro và đến sân trước 20–30 phút. Chúc anh em lên sóng thật cháy!`
    });
  });
}

function doPost(e) {
  var r = posterTryHandle_(e);
  if (r) return r;
  return ContentService.createTextOutput('OK');
}
