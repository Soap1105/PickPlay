const express = require('express');
const http = require('http');
const { Server } = require("socket.io");
const path = require('path');
require('dotenv').config();

const themeRoutes = require('./routes/themeRoutes');
const socketManager = require('./sockets/socketManager');

const app = express();
const server = http.createServer(app);

// --- 👇 [수정] CORS 설정 추가 (연결 오류 방지) ---
const io = new Server(server, {
  maxHttpBufferSize: 16 * 1024, // 소켓 단일 패킷 최대 크기 16KB 제한 (대용량 페이로드 공격 방어)
  cors: {
    origin: "*", // 모든 주소에서 접속 허용
    methods: ["GET", "POST"]
  }
});

app.use(express.static(path.join(__dirname, 'public')));
app.use('/bgm', express.static(path.join(__dirname, 'public', 'BGM')));
app.use(express.json({ limit: '16kb' }));

// io 및 gameRooms 객체를 모든 요청(req)에 첨부하여 컨트롤러에서 접근 가능하게 설정
app.use((req, res, next) => {
  req.io = io;
  req.gameRooms = socketManager.gameRooms;
  next();
});

// API 라우트 연결
app.use('/api/themes', themeRoutes);

// 소켓 로직 연결
socketManager(io);

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/room/:roomId', (req, res) => {
  const roomId = req.params.roomId || '';
  if (!/^[a-zA-Z0-9_-]{1,20}$/.test(roomId)) {
    const safeRoomId = 'room-' + Math.random().toString(36).substring(2, 9);
    return res.redirect(`/room/${safeRoomId}`);
  }
  res.sendFile(path.join(__dirname, 'public', 'games', 'game.html'));
});

app.get('/presentation', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'presentation.html'));
});

const devBotManager = require('./sockets/devBotManager');

const PORT = process.env.PORT || 80;
server.listen(PORT, () => {
  const actualPort = server.address().port;
  devBotManager.setServerPort(actualPort);
  console.log(`Server running on port ${actualPort}`);
});
