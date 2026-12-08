/**
 * PC MEDIA — PosterBot.gs
 * File BỔ SUNG cho project Apps Script ĐANG CÓ (webapp PC Media). KHÔNG xóa/đè code cũ.
 * Mọi tên hàm/biến có tiền tố "poster" để không trùng với code hiện tại.
 *
 * CÁCH GẮN:
 * 1. Mở project Apps Script hiện có -> dấu "+" cạnh Tệp -> Tập lệnh -> đặt tên "PosterBot" -> dán file này.
 * 2. Chạy hàm posterSetupSheet() một lần (thêm cột mới vào bên phải tab Nhat_Ky_Thu_Chi).
 * 3. Cài đặt dự án -> Thuộc tính tập lệnh -> thêm POSTER_SECRET = <chuỗi bí mật tự đặt>.
 * 4. Trong doPost(e) HIỆN CÓ, thêm 2 dòng ngay đầu hàm (xem posterRouteSnippet bên dưới):
 *
 *      var posterResult = posterTryHandle_(e);
 *      if (posterResult) return posterResult;
 *
 *    Nếu project chưa có doPost thì thêm:
 *      function doPost(e) { var r = posterTryHandle_(e); if (r) return r; }
 * 5. Deploy lại webapp: Triển khai -> Quản lý bản triển khai -> bút chì -> Phiên bản: Mới -> Triển khai.
 *    (Giữ nguyên URL /exec cũ, URL này dùng cho APPS_SCRIPT_URL trong auto_post.js.)
 *
 * Quy ước: dòng mới bắt đầu từ POSTER_FIRST_NEW_ROW (PCM-001..010 ở dòng 2-11 không bị đụng tới).
 */

var POSTER_SPREADSHEET_ID = '1Q5vg-HtHLz0LNHcH-YcjhotVB40nklwvx7edmYsDzDo'; // file Master
var POSTER_SHEET_NAME = 'Nhat_Ky_Thu_Chi';
var POSTER_MAX_TEAMS = 12;
var POSTER_FIRST_NEW_ROW = 12;

function posterGetSheet_() {
  return SpreadsheetApp.openById(POSTER_SPREADSHEET_ID).getSheetByName(POSTER_SHEET_NAME);
}

function posterNewHeaders_() {
  var h = [], i;
  for (i = 1; i <= POSTER_MAX_TEAMS; i++) h.push('Doi_' + i);
  for (i = 3; i <= POSTER_MAX_TEAMS; i++) h.push('Logo_' + i);
  h.push('Anh_Doi_1', 'Anh_Doi_2', 'Trang_Thai_Dang', 'Quan');
  return h;
}

/** Chỉ THÊM cột còn thiếu vào bên phải, không sửa/xóa cột hoặc dữ liệu cũ. */
function posterSetupSheet() {
  var sheet = posterGetSheet_();
  var lastCol = sheet.getLastColumn();
  var existing = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  var toAdd = posterNewHeaders_().filter(function (h) { return existing.indexOf(h) === -1; });

  if (toAdd.length) {
    var need = lastCol + toAdd.length - sheet.getMaxColumns();
    if (need > 0) sheet.insertColumnsAfter(sheet.getMaxColumns(), need);
    sheet.getRange(1, lastCol + 1, 1, toAdd.length).setValues([toAdd])
      .setFontWeight('bold').setBackground('#1C1E22').setFontColor('#D4AF37');
  }

  var head = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
  var colStatus = head.indexOf('Trang_Thai_Dang') + 1;
  var rule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['Chưa đăng', 'Đã đăng', 'Lỗi'], true).setAllowInvalid(false).build();
  sheet.getRange(POSTER_FIRST_NEW_ROW, colStatus, sheet.getMaxRows() - POSTER_FIRST_NEW_ROW + 1, 1).setDataValidation(rule);

  Logger.log('Đã thêm ' + toAdd.length + ' cột mới: ' + toAdd.join(', '));
}

/**
 * Gọi từ doPost hiện có. Trả về ContentService output nếu là yêu cầu của bot
 * (body.action === 'poster_mark'), ngược lại trả null để doPost cũ xử lý tiếp.
 */
function posterTryHandle_(e) {
  var body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return null; // không phải JSON của bot
  }
  if (!body || body.action !== 'poster_mark') return null;

  var result;
  try {
    var secret = PropertiesService.getScriptProperties().getProperty('POSTER_SECRET');
    if (!secret || body.secret !== secret) {
      result = { ok: false, error: 'Sai SECRET' };
    } else {
      result = posterMarkPosted_(body);
    }
  } catch (err2) {
    result = { ok: false, error: String(err2) };
  }
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

function posterMarkPosted_(body) {
  var sheet = posterGetSheet_();
  var data = sheet.getDataRange().getValues();
  var head = data[0].map(String);
  var colId = head.indexOf('Ma_Don');
  var colStatus = head.indexOf('Trang_Thai_Dang');
  var colLink = head.indexOf('Link_Facebook_Post');
  var colYt = head.indexOf('Link_YouTube_Live');
  if (colId < 0 || colStatus < 0) return { ok: false, error: 'Thiếu cột Ma_Don hoặc Trang_Thai_Dang (chạy posterSetupSheet)' };

  for (var r = 1; r < data.length; r++) {
    if (String(data[r][colId]).trim() === String(body.maTran).trim()) {
      sheet.getRange(r + 1, colStatus + 1).setValue(body.trangThai || 'Đã đăng');
      if (body.linkBaiDang && colLink >= 0) sheet.getRange(r + 1, colLink + 1).setValue(body.linkBaiDang);
      if (body.linkYouTubeLive && colYt >= 0) sheet.getRange(r + 1, colYt + 1).setValue(body.linkYouTubeLive);
      return { ok: true, row: r + 1 };
    }
  }
  return { ok: false, error: 'Không tìm thấy Ma_Don ' + body.maTran };
}


/* ===================== PHẦN WEBAPP: ĐỘI BÓNG & LOGO ===================== */

var POSTER_LOGO_FOLDER = 'PCMedia_Logo';

/** Chạy 1 lần trong trình soạn thảo để cấp quyền Drive cho việc tải logo. */
function posterAuthorizeDrive() {
  posterGetLogoFolder_();
  Logger.log('Đã cấp quyền Drive. Thư mục logo: ' + POSTER_LOGO_FOLDER);
}

function posterGetLogoFolder_() {
  var it = DriveApp.getFoldersByName(POSTER_LOGO_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(POSTER_LOGO_FOLDER);
}

/** Webapp gọi: nhận ảnh logo (base64) từ điện thoại, lưu Drive, trả link. */
function posterUploadLogo(base64, filename, mime) {
  try {
    if (!base64 || base64.length > 3 * 1024 * 1024) return { status: 'error', message: 'Ảnh quá lớn hoặc rỗng' };
    if (!/^image\//.test(String(mime || ''))) return { status: 'error', message: 'Chỉ nhận file ảnh' };
    var blob = Utilities.newBlob(Utilities.base64Decode(base64), mime, String(filename || 'logo.png'));
    var file = posterGetLogoFolder_().createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return { status: 'success', url: 'https://drive.google.com/uc?export=view&id=' + file.getId() };
  } catch (err) {
    return { status: 'error', message: String(err) };
  }
}

/** Gắn danh sách đội + trạng thái đăng vào từng đơn trả về cho webapp (item.teams, item.posterStatus). */
function posterAttachTeams_(sheet, list) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2 || !list.length) return;
  var lastCol = sheet.getLastColumn();
  var head = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  var data = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  var idx = function (n) { return head.indexOf(n); };
  var cStatus = idx('Trang_Thai_Dang');
  var cQuan = idx('Quan');
  var cAnh1 = idx('Anh_Doi_1'), cAnh2 = idx('Anh_Doi_2');

  list.forEach(function (it) {
    var row = data[it.rowIndex - 2];
    it.teams = [];
    it.posterStatus = '';
    it.district = '';
    if (!row) return;
    for (var i = 1; i <= POSTER_MAX_TEAMS; i++) {
      var cName = idx('Doi_' + i);
      var cLogo = idx(i <= 2 ? 'Link_Logo_Doi_' + i : 'Logo_' + i);
      var name = cName >= 0 ? String(row[cName] || '').trim() : '';
      var logo = cLogo >= 0 ? String(row[cLogo] || '').trim() : '';
      var photo = i === 1 && cAnh1 >= 0 ? String(row[cAnh1] || '').trim() : (i === 2 && cAnh2 >= 0 ? String(row[cAnh2] || '').trim() : '');
      if (name) it.teams.push({ name: name, logo: logo, photo: photo });
    }
    if (cStatus >= 0) it.posterStatus = String(row[cStatus] || '').trim();
    if (cQuan >= 0) it.district = String(row[cQuan] || '').trim();
  });
}

/** Ghi tên đội, logo, trạng thái đăng vào đúng cột của dòng r (gọi sau khi lưu đơn). */
function posterWriteTeams_(r, tx) {
  if (!tx || !Array.isArray(tx.teams)) return;
  var sheet = posterGetSheet_();
  var head = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
  var idx = function (n) { return head.indexOf(n); };
  if (idx('Doi_1') < 0 || idx('Logo_3') < 0 || idx('Link_Logo_Doi_1') < 0) return; // chưa chạy posterSetupSheet

  var names = [], logos = [];
  for (var i = 0; i < POSTER_MAX_TEAMS; i++) {
    var t = tx.teams[i] || {};
    names.push(String(t.name || '').trim());
    logos.push(String(t.logo || '').trim());
  }
  sheet.getRange(r, idx('Doi_1') + 1, 1, POSTER_MAX_TEAMS).setValues([names]);
  sheet.getRange(r, idx('Link_Logo_Doi_1') + 1, 1, 2).setValues([[logos[0], logos[1]]]);
  sheet.getRange(r, idx('Logo_3') + 1, 1, POSTER_MAX_TEAMS - 2).setValues([logos.slice(2)]);
  if (idx('Anh_Doi_1') >= 0) sheet.getRange(r, idx('Anh_Doi_1') + 1).setValue(String((tx.teams[0] && tx.teams[0].photo) || '').trim());
  if (idx('Anh_Doi_2') >= 0) sheet.getRange(r, idx('Anh_Doi_2') + 1).setValue(String((tx.teams[1] && tx.teams[1].photo) || '').trim());
  if (idx('Trang_Thai_Dang') >= 0 && typeof tx.posterStatus === 'string') {
    sheet.getRange(r, idx('Trang_Thai_Dang') + 1).setValue(tx.posterStatus);
  }
  if (idx('Quan') >= 0 && typeof tx.district === 'string') {
    sheet.getRange(r, idx('Quan') + 1).setValue(tx.district.trim());
  }
}
