/**
 * Generate a transparent PNG shield monogram logo for teams without a logo.
 * Usage: node scripts/generate_monogram_logo.js --name "HiHi HaHa FC" --side 2 --out output/logo_hh.png
 */
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer');

function getInitials(teamName) {
  const stopWords = new Set(['fc', 'clb', 'club', 'team', 'doi', 'đội', 'bong', 'bóng', 'da', 'đá']);
  const words = String(teamName || 'FC')
    .trim()
    .split(/\s+/)
    .filter((w) => !stopWords.has(w.toLowerCase()));
  const source = words.length ? words : String(teamName || 'FC').trim().split(/\s+/);
  if (source.length === 1) {
    return source[0].slice(0, 2).toUpperCase();
  }
  return (source[0][0] + source[1][0]).toUpperCase();
}

function parseArgs(argv) {
  const args = { name: 'FC', side: 1, out: '' };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--name' && argv[i + 1]) args.name = argv[++i];
    else if (argv[i] === '--side' && argv[i + 1]) args.side = Number(argv[++i]) || 1;
    else if (argv[i] === '--out' && argv[i + 1]) args.out = argv[++i];
  }
  return args;
}

async function generateMonogramLogo({ name, side = 1, out }) {
  const initials = getInitials(name);
  const primary = side === 2 ? '#C81D25' : '#0E2346';
  const secondary = side === 2 ? '#8B1117' : '#07142B';
  const outPath = out || path.join(__dirname, '..', 'output', `monogram_${initials}_${side}.png`);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    width: 512px; height: 512px;
    background: transparent;
    display: flex; align-items: center; justify-content: center;
    font-family: 'Montserrat', 'Segoe UI', Arial, sans-serif;
  }
  svg { width: 480px; height: 480px; filter: drop-shadow(0 10px 18px rgba(0,0,0,0.28)); }
</style>
</head>
<body>
  <svg viewBox="0 0 200 220" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="shieldBg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${primary}" />
        <stop offset="100%" stop-color="${secondary}" />
      </linearGradient>
      <linearGradient id="goldRim" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#F6DC8C" />
        <stop offset="50%" stop-color="#D4AF37" />
        <stop offset="100%" stop-color="#AA8220" />
      </linearGradient>
    </defs>
    <path d="M100 12 L182 38 V106 C182 156 146 190 100 208 C54 190 18 156 18 106 V38 Z"
          fill="url(#shieldBg)" stroke="url(#goldRim)" stroke-width="8" stroke-linejoin="round" />
    <path d="M100 24 L170 46 V105 C170 148 139 178 100 194 C61 178 30 148 30 105 V46 Z"
          fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="2" />
    <polygon points="100,32 103,40 111,40 105,45 107,53 100,48 93,53 95,45 89,40 97,40" fill="#F6DC8C" />
    <text x="100" y="128" text-anchor="middle" fill="#FFFFFF" font-size="72" font-weight="900" letter-spacing="2">${initials}</text>
    <text x="100" y="156" text-anchor="middle" fill="#F6DC8C" font-size="10" font-weight="700" letter-spacing="2">FOOTBALL CLUB</text>
  </svg>
</body>
</html>`;

  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 512, height: 512, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: 'load' });
    await page.screenshot({ path: outPath, omitBackground: true });
  } finally {
    await browser.close();
  }
  return outPath;
}

if (require.main === module) {
  const args = parseArgs(process.argv);
  generateMonogramLogo(args)
    .then((p) => console.log(p))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}

module.exports = { generateMonogramLogo, getInitials };
