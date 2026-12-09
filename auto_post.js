const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const axios = require('axios');
const FormData = require('form-data');
const puppeteer = require('puppeteer');

// ============================================================================
// CẤU HÌNH
// ============================================================================
const CONFIG = {
  // true: chỉ xuất ảnh vào output/ + in caption. false: đăng thật lên Fanpage.
  TEST_MODE: process.env.TEST_MODE === 'true',

  // false: kiểm tra tất cả kèo đang "Chưa đăng".
  // true: chỉ đăng các trận có Ngày quay = hôm nay.
  ONLY_TODAY: process.env.ONLY_TODAY === 'true',

  // Link CSV công khai của TAB "Nhat_Ky_Thu_Chi"
  GOOGLE_SHEET_CSV_URL:
    process.env.GOOGLE_SHEET_CSV_URL ||
    'https://docs.google.com/spreadsheets/d/e/2PACX-1vRUCplDWiiewQuX2Oe3_p0n3Gtc8osve5PAb83kgE6RoedRgQ6c2ns3mhmm4mu4EL523pH_RdMNgpAB/pub?gid=0&single=true&output=csv',

  // Facebook (hỗ trợ đăng đồng thời nhiều Fanpage — ưu tiên đọc từ GitHub Secrets / env)
  FACEBOOK_PAGES: process.env.FACEBOOK_PAGES_JSON
    ? JSON.parse(process.env.FACEBOOK_PAGES_JSON)
    : [
        { name: 'PC Media - Livestream bóng đá phủi', pageId: '1537408296114714', accessToken: process.env.FB_PAGE_1_TOKEN || '' },
        { name: 'PC Media', pageId: '1318112281383717', accessToken: process.env.FB_PAGE_2_TOKEN || '' },
      ],
  FACEBOOK_GRAPH_VERSION: 'v21.0',

  // YouTube Live API (ưu tiên YOUTUBE_TOKEN_JSON từ env, hoặc file youtube_token.json cục bộ)
  YOUTUBE_CLIENT_ID: process.env.YOUTUBE_CLIENT_ID || '',
  YOUTUBE_CLIENT_SECRET: process.env.YOUTUBE_CLIENT_SECRET || '',
  YOUTUBE_STREAM_ID: process.env.YOUTUBE_STREAM_ID || '',
  YOUTUBE_PRIVACY: process.env.YOUTUBE_PRIVACY || 'public', // 'public' | 'unlisted' | 'private'
  YOUTUBE_TOKEN_FILE: path.join(__dirname, 'youtube_token.json'),

  // Gemini AI vẽ trọn gói poster (khi có GEMINI_API_KEY; nếu chưa điền hoặc lỗi sẽ tự dự phòng bằng poster.html)
  USE_GEMINI_POSTER: process.env.USE_GEMINI_POSTER !== 'false',
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
  GEMINI_IMAGE_MODEL: 'gemini-3-pro-image-preview', // Mạnh nhất về giữ nét logo & chữ tiếng Việt

  // Ảnh nền Canva tùy chọn (dùng cho chế độ dự phòng poster.html)
  BG_FRIENDLY: path.join(__dirname, 'assets', 'bg_giaohuu.png'),
  BG_TOUR: path.join(__dirname, 'assets', 'bg_dagiai.png'),
  PCMEDIA_LOGO_WHITE: path.join(__dirname, 'assets', 'logo_pcmedia_white.png'),

  // Chỉ đăng 1 ảnh poster lên Fanpage (không đăng kèm ảnh logo riêng vì logo đã có trên poster)
  ATTACH_LOGOS_TO_POST: false,

  // Apps Script Web App để ghi lại "Đã đăng" vào Sheet (để trống = bỏ qua)
  APPS_SCRIPT_URL: process.env.APPS_SCRIPT_URL || '',
  APPS_SCRIPT_SECRET: process.env.APPS_SCRIPT_SECRET || '',

  HOTLINE: '0337.555.815',
  MAX_TEAMS: 12,

  OUTPUT_DIR: path.join(__dirname, 'output'),
  POSTER_TEMPLATE: path.join(__dirname, 'poster.html'),
  SAMPLE_CSV: path.join(__dirname, 'sample_lich.csv'),
};

// Chạy: node auto_post.js --sample  => đọc sample_lich.csv, bỏ qua lọc ngày (để kiểm tra giao diện)
const USE_SAMPLE = process.argv.includes('--sample');

// ============================================================================
// TIỆN ÍCH
// ============================================================================
function getTodayDDMMYYYY() {
  const n = new Date();
  return `${String(n.getDate()).padStart(2, '0')}/${String(n.getMonth() + 1).padStart(2, '0')}/${n.getFullYear()}`;
}

function normalizeDate(s) {
  if (!s) return '';
  const p = String(s).trim().replace(/[-.]/g, '/').split('/');
  if (p.length !== 3) return String(s).trim();
  return `${p[0].padStart(2, '0')}/${p[1].padStart(2, '0')}/${p[2].length === 2 ? '20' + p[2] : p[2]}`;
}

function normalizeTime(s) {
  const m = String(s || '').match(/(\d{1,2})[:h](\d{2})/);
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : String(s || '').trim();
}

function formatPosterDate(s) {
  return normalizeDate(s).split('/').join(' . ');
}

function sanitizeFileName(name) {
  return String(name || '').trim().replace(/[<>:"/\\|?*]+/g, '').replace(/\s+/g, '_').slice(0, 60);
}

function normalizeStr(s) {
  return String(s || '').trim().toLowerCase().normalize('NFC');
}

/** Link Google Drive -> link ảnh trực tiếp */
function normalizeImageUrl(url) {
  const u = String(url || '').trim();
  if (!u) return '';
  const m = u.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=)([\w-]+)/);
  if (m) return `https://drive.google.com/thumbnail?id=${m[1]}&sz=w600`;
  return u;
}

function parseCSV(text) {
  const t = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i], nx = t[i + 1];
    if (q) {
      if (c === '"' && nx === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field.trim()); field = ''; }
    else if (c === '\r' || c === '\n') {
      if (c === '\r' && nx === '\n') i++;
      row.push(field.trim()); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field.length || row.length) { row.push(field.trim()); rows.push(row); }
  if (rows.length < 2) return [];
  const headers = rows[0];
  return rows.slice(1).filter((r) => r.some((x) => x !== '')).map((r) => {
    const o = {};
    headers.forEach((h, i) => (o[h] = (r[i] || '').trim()));
    return o;
  });
}

/** Đổi tên cột của tab Nhat_Ky_Thu_Chi sang tên nội bộ dùng trong script */
function mapRow(r) {
  const m = {
    Ma_Tran: r.Ma_Don,
    Ngay: r.Ngay_Quay,
    Gio: r.Gio_Da,
    GiaiDau: /^trận lẻ$/i.test(String(r.Ten_Giai_Du_An || '').trim()) ? 'Giao hữu' : r.Ten_Giai_Du_An,
    San: r.San_Bong,
    Quan: /^không có$/i.test(String(r.Quan || '').trim()) ? '' : String(r.Quan || '').trim(),
    LinkLive: r.Link_YouTube_Live,
    TrangThai: r.Trang_Thai_Dang,
    Doi_1: r.Doi_1,
  };
  for (let i = 1; i <= CONFIG.MAX_TEAMS; i++) {
    m[`Doi_${i}`] = r[`Doi_${i}`];
    // Logo đội 1, 2 dùng cột có sẵn; đội 3-12 dùng Logo_3..Logo_12
    m[`Logo_${i}`] = i === 1 ? r.Link_Logo_Doi_1 : i === 2 ? r.Link_Logo_Doi_2 : r[`Logo_${i}`];
    m[`Anh_${i}`] = i === 1 ? (r.Anh_Doi_1 || r.Link_Anh_Doi) : i === 2 ? r.Anh_Doi_2 : '';
  }
  return m;
}

/** Gom Doi_1..Doi_12 + Logo_1..Logo_12 thành mảng đội */
function extractTeams(m) {
  const teams = [];
  const cleanMedia = (val) => (/^không có$/i.test(String(val || '').trim()) ? '' : normalizeImageUrl(val));
  for (let i = 1; i <= CONFIG.MAX_TEAMS; i++) {
    const rawName = (m[`Doi_${i}`] || '').trim();
    const logo = cleanMedia(m[`Logo_${i}`]);
    const photo = cleanMedia(m[`Anh_${i}`]);
    const hasName = rawName !== '' && !/^không có$/i.test(rawName);
    if (!hasName && !logo && !photo) continue;
    teams.push({
      name: hasName ? rawName : '',
      logo,
      photo,
    });
  }
  return teams;
}

// ============================================================================
// DỮ LIỆU
// ============================================================================
async function fetchSchedule() {
  if (USE_SAMPLE) {
    console.log('🧪 Chế độ --sample: đọc sample_lich.csv (bỏ qua lọc ngày & trạng thái)\n');
    return parseCSV(fs.readFileSync(CONFIG.SAMPLE_CSV, 'utf8')).map(mapRow);
  }
  console.log('📥 Đang tải lịch thi đấu từ Google Sheets...');
  const res = await axios.get(CONFIG.GOOGLE_SHEET_CSV_URL, { responseType: 'text', timeout: 15000 });
  return parseCSV(res.data).map(mapRow);
}

// ============================================================================
// TẠO POSTER TRỌN GÓI BẰNG GEMINI IMAGE GENERATION API
// ============================================================================
async function fetchImageBase64(urlOrPath) {
  if (!urlOrPath) return null;
  if (fs.existsSync(urlOrPath)) {
    const ext = path.extname(urlOrPath).toLowerCase();
    const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';
    return { mime_type: mime, data: fs.readFileSync(urlOrPath).toString('base64') };
  }
  const res = await axios.get(urlOrPath, { responseType: 'arraybuffer', timeout: 20000 });
  const mime = String(res.headers['content-type'] || 'image/png').split(';')[0];
  return { mime_type: mime, data: Buffer.from(res.data).toString('base64') };
}

function isGeminiConfigured() {
  return CONFIG.USE_GEMINI_POSTER && CONFIG.GEMINI_API_KEY && !CONFIG.GEMINI_API_KEY.startsWith('YOUR_');
}

async function renderPosterWithGemini(match, teams) {
  fs.mkdirSync(CONFIG.OUTPUT_DIR, { recursive: true });
  const parts = [];
  const refs = [];

  if (fs.existsSync(CONFIG.PCMEDIA_LOGO_WHITE)) {
    const pcLogo = await fetchImageBase64(CONFIG.PCMEDIA_LOGO_WHITE);
    if (pcLogo) {
      parts.push({ inline_data: pcLogo });
      refs.push('Image 1 is the official PC MEDIA brand logo (place cleanly in the top-left corner).');
    }
  }

  for (let i = 0; i < teams.length; i++) {
    const t = teams[i];
    if (t.logo) {
      try {
        const img = await fetchImageBase64(t.logo);
        if (img) {
          parts.push({ inline_data: img });
          refs.push(`Image ${parts.length} is the logo of team "${t.name.toUpperCase()}".`);
        }
      } catch (e) {
        console.warn(`⚠️  Không tải được logo "${t.name}" để gửi Gemini: ${e.message}`);
      }
    }
    if (t.photo && teams.length <= 2) {
      try {
        const ph = await fetchImageBase64(t.photo);
        if (ph) {
          parts.push({ inline_data: ph });
          refs.push(`Image ${parts.length} is the team/player photo of "${t.name.toUpperCase()}" (seamlessly blend into the stadium atmosphere without boxy borders).`);
        }
      } catch (e) {
        console.warn(`⚠️  Không tải được ảnh đội "${t.name}" để gửi Gemini: ${e.message}`);
      }
    }
  }

  const dateStr = normalizeDate(match.Ngay);
  const timeStr = normalizeTime(match.Gio);
  const venueStr = String(match.San || '').toUpperCase();
  const tourStr = String(match.GiaiDau || 'GIAO HỮU').toUpperCase();

  const layoutDesc =
    teams.length <= 2
      ? `2-team football Matchday broadcast poster: "${teams[0].name.toUpperCase()}" VS "${(teams[1] && teams[1].name.toUpperCase()) || ''}". Include a bold 3D metallic "MATCH DAY" headline at upper center, a "LIVE" pill top-right, "${tourStr}" pill above MATCH DAY, and a sleek frosted dark-glass bottom bar displaying both team logos, team names, "VS", date "${dateStr}", time "${timeStr}", and venue "${venueStr}".`
      : `Football tournament Matchday poster for "${tourStr}" featuring ${teams.length} teams: ${teams.map((t, i) => (t.name ? t.name.toUpperCase() : `TEAM ${i + 1}`)).join(', ')}. Left side: bold "MATCHDAY" headline and clean grid of all team logos/names. Right side: dramatic glowing 3D soccer ball with fire/blue energy trails. Bottom-left bar: "${dateStr} | ${timeStr} | ${venueStr}".`;

  const prompt = [
    `Design a professional 16:9 (1920x1080) Vietnamese football livestream Matchday poster in dark navy, emerald, cyan neon, and gold sports broadcast style with dramatic stadium floodlights and smoke.`,
    refs.join(' '),
    `Top-left corner: place the PC MEDIA logo and text "HOTLINE: ${CONFIG.HOTLINE}".`,
    layoutDesc,
    `CRITICAL: Render all Vietnamese text, accents/diacritics, team names, time "${timeStr}", date "${dateStr}", and hotline "${CONFIG.HOTLINE}" 100% accurately and legibly. Do not invent extra text.`,
  ].join('\n');

  parts.unshift({ text: prompt });

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${CONFIG.GEMINI_IMAGE_MODEL}:generateContent?key=${CONFIG.GEMINI_API_KEY}`;
  const res = await axios.post(
    endpoint,
    {
      contents: [{ parts }],
      generationConfig: {
        responseModalities: ['IMAGE'],
        imageConfig: { aspectRatio: '16:9' },
      },
    },
    { timeout: 120000 }
  );

  const candParts = (res.data && res.data.candidates && res.data.candidates[0] && res.data.candidates[0].content && res.data.candidates[0].content.parts) || [];
  const imgPart = candParts.find((p) => (p.inlineData && p.inlineData.data) || (p.inline_data && p.inline_data.data));
  if (!imgPart) {
    throw new Error('Gemini không trả về dữ liệu ảnh.');
  }

  const b64 = (imgPart.inlineData || imgPart.inline_data).data;
  const base =
    teams.length === 2
      ? `poster_${sanitizeFileName(teams[0].name)}_vs_${sanitizeFileName(teams[1].name)}`
      : `poster_${sanitizeFileName(match.Ma_Tran || 'giai')}_${sanitizeFileName(match.GiaiDau)}`;
  const out = path.join(CONFIG.OUTPUT_DIR, `${base}.png`);
  fs.writeFileSync(out, Buffer.from(b64, 'base64'));
  return out;
}

// ============================================================================
// RENDER POSTER (HTML + PUPPETEER DỰ PHÒNG)
// ============================================================================
async function renderPoster(browser, match, teams) {
  fs.mkdirSync(CONFIG.OUTPUT_DIR, { recursive: true });
  const page = await browser.newPage();
  try {
    await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 2 });
    await page.goto(pathToFileURL(CONFIG.POSTER_TEMPLATE).href, { waitUntil: 'networkidle0', timeout: 30000 });

    const isTour = teams.length >= 3;
    const bgFile = isTour ? CONFIG.BG_TOUR : CONFIG.BG_FRIENDLY;
    const data = {
      tournament: String(match.GiaiDau || '').toUpperCase(),
      matchInfo: `${formatPosterDate(match.Ngay)}  |  ${normalizeTime(match.Gio)}  |  ${String(match.San || '').toUpperCase()}`,
      teams: teams.map((t) => ({ name: t.name.toUpperCase(), logo: t.logo, photo: t.photo || '' })),
      bgImage: fs.existsSync(bgFile) ? pathToFileURL(bgFile).href : '',
    };
    await page.evaluate((d) => window.fillPoster(d), data);

    const base = teams.length === 2
      ? `poster_${sanitizeFileName(teams[0].name)}_vs_${sanitizeFileName(teams[1].name)}`
      : `poster_${sanitizeFileName(match.Ma_Tran || 'giai')}_${sanitizeFileName(match.GiaiDau)}`;
    const out = path.join(CONFIG.OUTPUT_DIR, `${base}.png`);
    await page.screenshot({ path: out, type: 'png', clip: { x: 0, y: 0, width: 1920, height: 1080 } });
    return out;
  } finally {
    await page.close();
  }
}

// ============================================================================
// CAPTION
// ============================================================================
function buildCaption(match, teams) {
  const date = normalizeDate(match.Ngay);
  const time = normalizeTime(match.Gio);
  const venue = match.Quan ? `${match.San} (${match.Quan})` : match.San;
  const live = match.LinkLive
    ? `📺 XEM TRỰC TIẾP FULL HD 1080P TẠI:\n👉 ${match.LinkLive}`
    : `📺 PHÁT SÓNG TRỰC TIẾP FULL HD 1080P TRÊN FANPAGE PC MEDIA!`;

  let head, matchup;
  if (teams.length <= 2) {
    const a = (teams[0] && teams[0].name) || '?';
    const b = (teams[1] && teams[1].name) || '?';
    head = `🔥 [TRỰC TIẾP BÓNG ĐÁ PHỦI SÀI GÒN] ${a.toUpperCase()} ⚔️ ${b.toUpperCase()} 🔥`;
    matchup = `⚔️ Cặp đấu: ${a} vs ${b}`;
  } else {
    const namedTeams = teams.filter((t) => t.name);
    head = `🔥 [TRỰC TIẾP] ${String(match.GiaiDau).toUpperCase()} — ${teams.length} ĐỘI TRANH TÀI 🔥`;
    matchup = namedTeams.length > 0
      ? `⚔️ Các đội tham dự (${teams.length} đội):\n` + teams.map((t, i) => `   ${i + 1}. ${t.name || `Đội ${i + 1}`}`).join('\n')
      : `⚔️ Quy tụ ${teams.length} đội bóng tranh tài!`;
  }

  return [
    head,
    '',
    `Anh em phủi Sài Gòn lên kèo chưa?! Sân cỏ lại rực lửa tại ${match.GiaiDau}! Từng pha bóng đều căng đét, không xem trực tiếp là tiếc hùi hụi nha anh em! ⚽💥`,
    '',
    `🏆 Giải đấu: ${match.GiaiDau}`,
    matchup,
    `⏰ Thời gian: ${time} — Ngày ${date}`,
    `🏟️ Địa điểm: ${venue}`,
    '',
    live,
    '',
    '💬 Anh em bắt kèo đội nào? Comment dự đoán ngay bên dưới và share mạnh để cổ vũ nhé!',
    '',
    '🎥 PC MEDIA — DỊCH VỤ LIVESTREAM BÓNG ĐÁ CHUYÊN NGHIỆP (FULL HD 1080P | BẢNG TỶ SỐ | BLV NHIỆT LỬA)',
    `📞 BOOKING LIVESTREAM: ${CONFIG.HOTLINE}`,
    '',
    '#PCMedia #LivestreamBongDa #BongDaPhuiSaiGon #PhuiSaiGon #BongDaPhongTrao #FullHD1080p',
  ].join('\n');
}

// ============================================================================
// YOUTUBE LIVE AUTO-SCHEDULE
// ============================================================================
function buildYouTubeTitle(match, teams) {
  if (teams.length <= 2) {
    const a = (teams[0] && teams[0].name) || '?';
    const b = (teams[1] && teams[1].name) || '?';
    return `[TRỰC TIẾP] ${a.toUpperCase()} vs ${b.toUpperCase()} | ${match.GiaiDau} | PC MEDIA`;
  }
  return `[TRỰC TIẾP] ${String(match.GiaiDau).toUpperCase()} (${teams.length} ĐỘI) | PC MEDIA`;
}

function buildScheduledStartISO(match) {
  const [dd, mm, yyyy] = normalizeDate(match.Ngay).split('/');
  const [hh, min] = normalizeTime(match.Gio).split(':');
  const candidate = new Date(`${yyyy}-${mm}-${dd}T${hh || '19'}:${min || '30'}:00+07:00`);
  // YouTube yêu cầu scheduledStartTime phải ở tương lai; nếu đã sát/qua giờ thì cộng 5 phút từ hiện tại
  const minStart = new Date(Date.now() + 5 * 60 * 1000);
  const finalDate = isNaN(candidate.getTime()) || candidate < minStart ? minStart : candidate;
  return finalDate.toISOString();
}

function getYouTubeTokenObj() {
  if (process.env.YOUTUBE_TOKEN_JSON) {
    return JSON.parse(process.env.YOUTUBE_TOKEN_JSON);
  }
  if (fs.existsSync(CONFIG.YOUTUBE_TOKEN_FILE)) {
    return JSON.parse(fs.readFileSync(CONFIG.YOUTUBE_TOKEN_FILE, 'utf8'));
  }
  return null;
}

function isYouTubeConfigured() {
  return (
    CONFIG.YOUTUBE_CLIENT_ID &&
    !CONFIG.YOUTUBE_CLIENT_ID.startsWith('YOUR_') &&
    CONFIG.YOUTUBE_CLIENT_SECRET &&
    !CONFIG.YOUTUBE_CLIENT_SECRET.startsWith('YOUR_') &&
    Boolean(getYouTubeTokenObj())
  );
}

async function getYouTubeAccessToken() {
  const tok = getYouTubeTokenObj();
  const { refresh_token } = tok || {};
  const res = await axios.post(
    'https://oauth2.googleapis.com/token',
    new URLSearchParams({
      client_id: CONFIG.YOUTUBE_CLIENT_ID,
      client_secret: CONFIG.YOUTUBE_CLIENT_SECRET,
      refresh_token,
      grant_type: 'refresh_token',
    }),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 15000 }
  );
  return res.data.access_token;
}

async function scheduleYouTubeLive(match, teams, posterPath) {
  const accessToken = await getYouTubeAccessToken();
  const headers = { Authorization: `Bearer ${accessToken}` };
  const title = buildYouTubeTitle(match, teams).slice(0, 100);
  const scheduledStartTime = buildScheduledStartISO(match);
  const description = [
    `${title}`,
    `Thời gian: ${normalizeTime(match.Gio)} — ${normalizeDate(match.Ngay)}`,
    `Địa điểm: ${match.San}`,
    `PC Media — Dịch vụ Livestream Bóng Đá Chuyên Nghiệp (Full HD 1080p) | Booking: ${CONFIG.HOTLINE}`,
  ].join('\n');

  const createRes = await axios.post(
    'https://www.googleapis.com/youtube/v3/liveBroadcasts?part=snippet,status,contentDetails',
    {
      snippet: { title, description, scheduledStartTime },
      status: { privacyStatus: CONFIG.YOUTUBE_PRIVACY, selfDeclaredMadeForKids: false },
      contentDetails: { enableAutoStart: true, enableAutoStop: true },
    },
    { headers, timeout: 20000 }
  );

  const broadcastId = createRes.data.id;

  // Gắn luôn ảnh poster vừa xuất làm thumbnail cho buổi Live YouTube
  try {
    await axios.post(
      `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${broadcastId}`,
      fs.readFileSync(posterPath),
      { headers: { ...headers, 'Content-Type': 'image/png' }, maxBodyLength: Infinity, timeout: 30000 }
    );
  } catch (e) {
    console.warn(`⚠️  Tạo lịch YouTube OK nhưng chưa gắn được thumbnail: ${e.message}`);
  }

  // Nếu có YOUTUBE_STREAM_ID cố định thì gắn vào broadcast luôn
  if (CONFIG.YOUTUBE_STREAM_ID) {
    await axios.post(
      `https://www.googleapis.com/youtube/v3/liveBroadcasts/bind?id=${broadcastId}&part=id,contentDetails&streamId=${CONFIG.YOUTUBE_STREAM_ID}`,
      null,
      { headers, timeout: 15000 }
    );
  }

  return `https://www.youtube.com/watch?v=${broadcastId}`;
}

// ============================================================================
// FACEBOOK (HỖ TRỢ ĐĂNG ĐỒNG THỜI NHIỀU FANPAGE)
// ============================================================================
function getConfiguredPages() {
  const pages = (CONFIG.FACEBOOK_PAGES || []).filter(
    (p) => p.pageId && p.accessToken && !String(p.accessToken).startsWith('YOUR_')
  );
  if (pages.length === 0) {
    throw new Error('Chưa cấu hình FACEBOOK_PAGES trong auto_post.js.');
  }
  return pages;
}

const graphBase = (pageId) => `https://graph.facebook.com/${CONFIG.FACEBOOK_GRAPH_VERSION}/${pageId}`;

async function uploadPhoto(page, source, filename, extra) {
  const form = new FormData();
  form.append('source', source, { filename });
  Object.entries(extra).forEach(([k, v]) => form.append(k, v));
  form.append('access_token', page.accessToken);
  const res = await axios.post(`${graphBase(page.pageId)}/photos`, form, {
    headers: form.getHeaders(), maxBodyLength: Infinity, timeout: 90000,
  });
  return res.data;
}

async function downloadLogo(url) {
  const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 20000 });
  const ext = (String(res.headers['content-type'] || '').split('/')[1] || 'png').split(';')[0];
  return { buffer: Buffer.from(res.data), ext };
}

async function postToSinglePage(page, posterPath, caption, logoBuffers) {
  const mediaIds = [];
  const poster = await uploadPhoto(page, fs.createReadStream(posterPath), path.basename(posterPath), { published: 'false' });
  mediaIds.push(poster.id);

  for (let i = 0; i < logoBuffers.length; i++) {
    try {
      const { buffer, ext } = logoBuffers[i];
      const r = await uploadPhoto(page, buffer, `logo_${i + 1}.${ext}`, { published: 'false' });
      mediaIds.push(r.id);
    } catch (e) {
      console.warn(`⚠️  [${page.name}] Bỏ qua 1 logo: ${e.message}`);
    }
  }

  const params = new URLSearchParams();
  params.append('message', caption);
  params.append('access_token', page.accessToken);
  mediaIds.forEach((id, i) => params.append(`attached_media[${i}]`, JSON.stringify({ media_fbid: id })));
  const res = await axios.post(`${graphBase(page.pageId)}/feed`, params, { timeout: 60000 });
  return { id: res.data.id, link: `https://www.facebook.com/${res.data.id}` };
}

async function commentOnPost(page, postId, message) {
  const params = new URLSearchParams();
  params.append('message', message);
  params.append('access_token', page.accessToken);
  await axios.post(`https://graph.facebook.com/${CONFIG.FACEBOOK_GRAPH_VERSION}/${postId}/comments`, params, { timeout: 30000 });
}

/** Đăng lên tất cả Fanpage trong CONFIG.FACEBOOK_PAGES, trả về { link } tổng hợp */
async function postToFacebook(posterPath, caption, teams, linkLive) {
  const pages = getConfiguredPages();
  const logos = CONFIG.ATTACH_LOGOS_TO_POST ? teams.filter((t) => t.logo).slice(0, CONFIG.MAX_TEAMS) : [];
  const logoBuffers = [];

  for (let i = 0; i < logos.length; i++) {
    try {
      logoBuffers.push(await downloadLogo(logos[i].logo));
    } catch (e) {
      console.warn(`⚠️  Bỏ qua logo "${logos[i].name}" (không tải được): ${e.message}`);
    }
  }

  const links = [];
  for (const page of pages) {
    const r = await postToSinglePage(page, posterPath, caption, logoBuffers);
    console.log(`   ✅ [${page.name}]: ${r.link}`);
    if (linkLive) {
      try {
        await commentOnPost(page, r.id, `🔴 LINK XEM TRỰC TIẾP FULL HD (YOUTUBE LIVE):\n👉 ${linkLive}\nAnh em bấm vào đặt nhắc nhở để không bỏ lỡ nhé! ⚽🔥`);
        console.log(`   💬 [${page.name}]: Đã thả link YouTube ở bình luận đầu tiên.`);
      } catch (ce) {
        console.warn(`   ⚠️  [${page.name}] Không thả được bình luận link YouTube: ${ce.message}`);
      }
    }
    links.push(r.link);
  }
  return { link: links.join(' | ') };
}

async function markPosted(match, link, youtubeLink) {
  if (!CONFIG.APPS_SCRIPT_URL || !match.Ma_Tran) {
    console.log('ℹ️  Chưa cấu hình APPS_SCRIPT_URL — không tự cập nhật trạng thái trong Sheet.');
    return;
  }
  const res = await axios.post(
    CONFIG.APPS_SCRIPT_URL,
    JSON.stringify({
      action: 'poster_mark',
      secret: CONFIG.APPS_SCRIPT_SECRET,
      maTran: match.Ma_Tran,
      trangThai: 'Đã đăng',
      linkBaiDang: link,
      linkYouTubeLive: youtubeLink || '',
    }),
    { headers: { 'Content-Type': 'text/plain;charset=utf-8' }, timeout: 30000 }
  );
  console.log('📝 Cập nhật Sheet:', JSON.stringify(res.data));
}

// ============================================================================
// MAIN
// ============================================================================
async function main() {
  const today = getTodayDDMMYYYY();
  console.log('============================================================');
  console.log(`🚀 PC MEDIA AUTO-POST | Hôm nay: ${today}`);
  console.log(`⚙️  Chế độ: ${CONFIG.TEST_MODE ? 'TEST_MODE (chỉ xuất ảnh & in caption)' : 'LIVE (đăng Fanpage)'}`);
  console.log('============================================================\n');

  const all = await fetchSchedule();
  const list = all.filter((m) => {
    if (USE_SAMPLE) return true;
    if (normalizeStr(m.TrangThai) !== 'chưa đăng') return false;
    return CONFIG.ONLY_TODAY ? normalizeDate(m.Ngay) === today : true;
  });

  if (!list.length) {
    console.log(`ℹ️  Không có trận nào "Chưa đăng" trong ngày ${today}. (Đọc được ${all.length} dòng${all.length && !('Doi_1' in all[0]) ? ' — ⚠️ KHÔNG thấy cột Doi_1, kiểm tra lại link CSV đúng tab LichDang chưa' : ''}).`);
    return;
  }
  console.log(`✅ Có ${list.length} trận cần xử lý.\n`);

  let browser = null;
  try {
    for (let i = 0; i < list.length; i++) {
      const match = list[i];
      const teams = extractTeams(match);
      console.log(`--- [${i + 1}/${list.length}] ${match.GiaiDau} (${teams.length} đội) ---`);
      if (teams.length < 2) { console.warn('⚠️  Cần ít nhất 2 đội (Doi_1, Doi_2) — bỏ qua dòng này.\n'); continue; }

      let posterPath = null;
      const canvaPoster = match.Ma_Tran
        ? path.join(CONFIG.OUTPUT_DIR, `${sanitizeFileName(match.Ma_Tran)}.png`)
        : '';
      if (canvaPoster && fs.existsSync(canvaPoster)) {
        posterPath = canvaPoster;
        console.log(`🎨 Dùng sẵn poster Canva: ${posterPath}`);
      }
      if (!posterPath && isGeminiConfigured()) {
        try {
          console.log(`🎨 Đang nhờ Gemini (${CONFIG.GEMINI_IMAGE_MODEL}) thiết kế poster...`);
          posterPath = await renderPosterWithGemini(match, teams);
        } catch (ge) {
          console.warn(`⚠️  Gemini thiết kế lỗi (${ge.response ? JSON.stringify(ge.response.data) : ge.message}) — chuyển sang mẫu poster.html dự phòng.`);
        }
      }
      if (!posterPath) {
        if (!browser) browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
        posterPath = await renderPoster(browser, match, teams);
      }
      console.log(`🖼️  Đã xuất poster: ${posterPath}`);

      if (CONFIG.TEST_MODE || USE_SAMPLE) {
        const caption = buildCaption(match, teams);
        const logoCount = teams.filter((t) => t.logo).length;
        console.log(`🖼️  Sẽ đăng kèm ${CONFIG.ATTACH_LOGOS_TO_POST ? logoCount : 0} ảnh logo.`);
        if (!match.LinkLive) {
          console.log(`📺 [YOUTUBE XEM TRƯỚC]: ${buildYouTubeTitle(match, teams)} (${buildScheduledStartISO(match)})`);
        }
        console.log('\n📝 [CAPTION XEM TRƯỚC]:\n');
        console.log(caption);
        console.log('\n------------------------------------------------------------\n');
      } else {
        try {
          if (!match.LinkLive && isYouTubeConfigured()) {
            try {
              console.log('📺 Đang tạo lịch Live trên YouTube...');
              match.LinkLive = await scheduleYouTubeLive(match, teams, posterPath);
              console.log(`✅ Đã tạo lịch YouTube Live: ${match.LinkLive}`);
            } catch (ye) {
              console.warn('⚠️  Tạo lịch YouTube Live lỗi (vẫn tiếp tục đăng Facebook):', ye.response ? JSON.stringify(ye.response.data) : ye.message);
            }
          }
          const caption = buildCaption(match, teams);
          console.log('📤 Đang đăng lên Fanpage...');
          const r = await postToFacebook(posterPath, caption, teams, match.LinkLive);
          console.log(`🎉 Đăng thành công: ${r.link}`);
          await markPosted(match, r.link, match.LinkLive);
        } catch (e) {
          console.error('❌ Lỗi đăng bài:', e.response ? JSON.stringify(e.response.data) : e.message);
        }
      }
    }
  } finally {
    if (browser) await browser.close();
  }
  console.log('🏁 Hoàn tất!');
}

main().catch((e) => {
  console.error('❌ Lỗi:', e.response ? e.response.data : e.message);
  process.exit(1);
});
