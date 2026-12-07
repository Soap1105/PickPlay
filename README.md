# PickPlay (v26.12.1)

별도의 설치 없이 웹 브라우저에서 고유 방 코드(UUID)로 지인들과 모여 즐길 수 있는 실시간 멀티플레이 캐주얼 보드게임 플랫폼입니다.

- **개발자**: 권다원
- **개발 기간**: 2026년 03월 ~ 2026년 12월
- **기술 스택**:
  - **FrontEnd**: HTML5, CSS3, JavaScript (SPA 구조)
  - **BackEnd**: Node.js, Express, Socket.IO
  - **Database**: MariaDB / MySQL (`mysql2`)
  - **AI**: Google Gemini API (`@google/generative-ai`)

---

## 1. 주요 게임 및 기능

- **통합 대기실 & 마스코트 커스터마이징**: 색상, 표정, 모자 등 마스코트를 꾸미고 3가지 게임 중 원하는 게임을 선택해 바로 시작할 수 있습니다.
- **빙고 게임**: 교실 칠판 컨셉의 빙고 게임. Gemini API를 활용한 AI 주제 단어 자동 생성 및 4종 특수 이벤트(자리 바꾸기, 야간자율학습, 결석 처리, 칠판 지우개)를 지원합니다.
- **라이어 게임**: 탐정 사무소 컨셉의 추리 게임. 턴제 진술, 투표, 라이어의 최후의 변론(제시어 맞히기 역전승)을 지원합니다.
- **폭탄 돌리기**: 화산 고원 서바이벌 컨셉의 실시간 타이핑 게임. 제한시간 내 주제에 맞는 단어를 입력해 폭탄을 넘기며 최후의 1인으로 살아남는 게임입니다.

---

## 2. 디렉토리 구조

```text
PickPlay/
├── server.js               # Express 웹서버 및 Socket.IO 엔트리포인트
├── db_set.js               # DB 테마 조회 및 관리용 CLI 스크립트
├── bingo_db_dump.sql       # 초기 데이터베이스 스키마 및 기본 테마 덤프
├── package.json            # 의존성 및 실행 스크립트
├── .env.example            # 환경 변수 설정 템플릿
│
├── config/                 # DB 커넥션 풀 설정 (db.js)
├── controllers/            # Gemini API 연동 및 테마 컨트롤러
├── models/                 # DB 쿼리 모델
├── routes/                 # Express REST API 라우터
├── data/                   # 라이어/폭탄 게임 내장 단어 및 힌트 데이터
│
├── sockets/                # Socket.IO 실시간 게임 핸들러
│   ├── socketManager.js    # 소켓 모듈 등록 및 라우팅
│   ├── commonSocket.js     # 방 생성/입장, 대기실, 채팅, 커스터마이징
│   ├── devBotManager.js    # 1인 테스트용 가상 봇 매니저
│   ├── bingoSocket.js      # 빙고 게임 로직 및 이벤트 처리
│   ├── bingoHelpers.js     # 빙고 줄 완성 판정 헬퍼
│   ├── liarSocket.js       # 라이어 게임 상태 머신
│   ├── bombSocket.js       # 폭탄 돌리기 타이머 및 단어 검증
│   └── utils.js            # 공통 유틸 함수
│
└── public/                 # 프론트엔드 정적 파일 (SPA)
    ├── index.html          # 메인 로그인/입장 화면
    ├── games/game.html     # 통합 대기실 및 인게임 SPA 본체
    ├── css/                # common.css, bingo.css, waiting-liar.css, ingame-liar.css, bomb.css
    ├── js/                 # common.js, room.js, bingo.js, liar.js, bomb.js, soundManager.js, settingsModal.js
    ├── images/             # 마스코트 SVG 및 게임 UI 에셋
    ├── sounds/ & BGM/      # 효과음 및 배경음악
```

---

## 3. 설치 및 실행 방법

### 사전 요구사항
- Node.js v16 이상
- MariaDB 또는 MySQL v8 이상

### 1) 의존성 패키지 설치
```bash
npm install
```

### 2) 데이터베이스 복원
MariaDB 또는 MySQL에서 `bingo_db` 데이터베이스를 생성한 뒤, 동봉된 `bingo_db_dump.sql`을 임포트합니다.
```sql
CREATE DATABASE bingo_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```
```bash
mysql -u root -p bingo_db < bingo_db_dump.sql
```

### 3) 환경 변수 설정 (`.env`)
`.env.example` 파일을 복사하여 `.env` 파일을 생성하고 환경에 맞게 값을 입력합니다.
```env
DB_HOST=localhost
DB_USER=root
DB_PASS=your_mysql_password
DB_NAME=bingo_db
GEMINI_API_KEY=your_gemini_api_key_here
PORT=80
```
- `GEMINI_API_KEY`가 없어도 기본 DB 내장 테마 및 자유 주제로 정상 실행됩니다.
- 80번 포트 사용이 어려운 환경에서는 `PORT=3000` 등으로 변경 후 접속하세요.

### 4) 서버 실행
```bash
npm start
```
실행 후 브라우저에서 `http://localhost` (또는 설정한 `http://localhost:PORT`)로 접속합니다.

---

## 4. 1인 테스트 팁

- 방 생성 후 대기실의 **봇 추가** 기능을 사용하면 혼자서도 여러 명의 플레이어가 필요한 빙고·라이어·폭탄 돌리기 게임을 즉시 테스트할 수 있습니다.
