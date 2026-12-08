/**
 * Chạy 1 lần duy nhất để đăng nhập kênh YouTube PC Media và lưu refresh_token vào youtube_token.json.
 * Sau khi có youtube_token.json, auto_post.js sẽ tự tạo lịch Live ngầm không cần đăng nhập lại.
 *
 * Cách chạy:
 *   1. Điền YOUTUBE_CLIENT_ID và YOUTUBE_CLIENT_SECRET trong auto_post.js (hoặc biến môi trường).
 *   2. Chạy: node youtube_auth.js
 *   3. Mở link hiện trên màn hình -> đăng nhập đúng kênh YouTube PC Media -> Cho phép.
 */
const fs = require('fs');
const http = require('http');
const path = require('path');
const axios = require('axios');

const TOKEN_FILE = path.join(__dirname, 'youtube_token.json');
const PORT = 3456;
const REDIRECT_URI = `http://localhost:${PORT}/oauth2callback`;

function readYouTubeClientFromAutoPost() {
  const src = fs.readFileSync(path.join(__dirname, 'auto_post.js'), 'utf8');
  const idMatch = src.match(/YOUTUBE_CLIENT_ID:\s*'([^']*)'/);
  const secMatch = src.match(/YOUTUBE_CLIENT_SECRET:\s*'([^']*)'/);
  return {
    clientId: process.env.YOUTUBE_CLIENT_ID || (idMatch && idMatch[1]) || '',
    clientSecret: process.env.YOUTUBE_CLIENT_SECRET || (secMatch && secMatch[1]) || '',
  };
}

async function main() {
  const { clientId, clientSecret } = readYouTubeClientFromAutoPost();
  if (!clientId || !clientSecret || clientId.startsWith('YOUR_')) {
    console.error('❌ Vui lòng điền YOUTUBE_CLIENT_ID và YOUTUBE_CLIENT_SECRET vào auto_post.js trước.');
    process.exit(1);
  }

  const authUrl =
    'https://accounts.google.com/o/oauth2/v2/auth?' +
    new URLSearchParams({
      client_id: clientId,
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/youtube',
      access_type: 'offline',
      prompt: 'consent',
    }).toString();

  console.log('\n🔗 Mở link sau trong trình duyệt và đăng nhập đúng kênh YouTube PC Media:\n');
  console.log(authUrl + '\n');
  console.log(`⏳ Đang chờ xác nhận tại ${REDIRECT_URI} ...\n`);

  const server = http.createServer(async (req, res) => {
    if (!req.url.startsWith('/oauth2callback')) {
      res.end('OK');
      return;
    }
    const urlObj = new URL(req.url, `http://localhost:${PORT}`);
    const code = urlObj.searchParams.get('code');
    const error = urlObj.searchParams.get('error');
    if (error || !code) {
      res.end('Xác thực thất bại: ' + (error || 'thiếu code'));
      server.close();
      process.exit(1);
    }

    try {
      const tokenRes = await axios.post(
        'https://oauth2.googleapis.com/token',
        new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: REDIRECT_URI,
          grant_type: 'authorization_code',
        }),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
      );

      fs.writeFileSync(TOKEN_FILE, JSON.stringify({ refresh_token: tokenRes.data.refresh_token }, null, 2));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h2>✅ Đã kết nối YouTube thành công! Bạn có thể đóng tab này.</h2>');
      console.log(`🎉 Đã lưu refresh_token vào: ${TOKEN_FILE}`);
      server.close();
    } catch (e) {
      res.end('Lỗi đổi token: ' + (e.response ? JSON.stringify(e.response.data) : e.message));
      server.close();
      process.exit(1);
    }
  });

  server.listen(PORT);
}

main();
