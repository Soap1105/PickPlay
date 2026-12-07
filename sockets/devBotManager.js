const fs = require('fs');
const path = require('path');
const { io: Client } = require('socket.io-client');
const { checkBingoLines } = require('./bingoHelpers');
const { getSortedUserList, updateReadyStatus } = require('./utils');

// 폭탄 돌리기 단어 DB 로드
let bombWordsData = [];
try {
    const dataPath = path.join(__dirname, '../data/bombWords.json');
    const rawBomb = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
    bombWordsData = Array.isArray(rawBomb)
        ? rawBomb.map(item => ({
            ...item,
            words: Array.isArray(item.words) ? item.words.filter(w => typeof w === 'string' && !w.startsWith('//')) : []
        }))
        : [];
} catch (err) {
    bombWordsData = [{ category: '기본 과일', words: ['사과', '바나나', '포도', '딸기', '수박', '참외', '복숭아', '자두'] }];
}

// 라이어 게임 단어 DB 로드 (최후 변론 추리용)
let liarWordsData = [];
try {
    const liarPath = path.join(__dirname, '../data/liarWords.json');
    liarWordsData = JSON.parse(fs.readFileSync(liarPath, 'utf8'));
} catch (err) {
    liarWordsData = [];
}

// 라이어 게임 고품질 봇 대사 DB 로드 (제시어 맞춤형 힌트 & 카테고리 블러핑)
let liarBotHintsData = { categories: {}, generic_bluff: [] };
try {
    const hintsPath = path.join(__dirname, '../data/liarBotHints.json');
    liarBotHintsData = JSON.parse(fs.readFileSync(hintsPath, 'utf8'));
} catch (err) {
    console.error('liarBotHints.json 로드 실패', err);
}

const BOT_NAMES = ['알파봇', '베타봇', '감마봇', '델타봇', '네오봇', '제타봇', '오메가봇'];
const BOT_COLORS = ['#3B82F6', '#22C55E', '#8B5CF6', '#EC4899', '#FACC15', '#EF4444', '#B47B56'];
const BOT_COSTUMES = [
    ['hat_crown', 'face_grin'],
    ['glasses_pixel', 'face_cat_mouth'],
    ['hat_frog', 'face_frieren'],
    ['hat_detective', 'eyes_monocle'],
    ['hat_koishi', 'eyes_blush', 'face_cat_mouth'],
    ['hat_marisa'],
    ['hat_sprout', 'eyes_round'],
    ['eyes_bandaid', 'body_bowtie'],
    ['hat_crown', 'body_bowtie'],
    []
];

// 방별 사용된 대사 풀 (7명 봇 1·2차 14회 전역 중복 0% 보장)
const liarRoomUsedDescs = {};

// 방별 활성화된 봇 인스턴스 저장소: roomId -> { bots: [], difficulty: 'normal' }
const activeRoomBots = {};

function randInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

// 빙고 5x5 최적 칸(Greedy) 선택 휴리스틱
function chooseBestBingoWord(board, calledNumbers, lockedWords = {}) {
    if (!Array.isArray(board) || board.length < 25) return null;
    const normalize = (s) => String(s).replace(/\s+/g, '').trim().toLowerCase();
    const calledSet = new Set((calledNumbers || []).map(normalize));

    const lines = [
        [0, 1, 2, 3, 4], [5, 6, 7, 8, 9], [10, 11, 12, 13, 14], [15, 16, 17, 18, 19], [20, 21, 22, 23, 24],
        [0, 5, 10, 15, 20], [1, 6, 11, 16, 21], [2, 7, 12, 17, 22], [3, 8, 13, 18, 23], [4, 9, 14, 19, 24],
        [0, 6, 12, 18, 24], [4, 8, 12, 16, 20]
    ];

    let bestIdx = -1;
    let bestScore = -1;

    for (let idx = 0; idx < 25; idx++) {
        const word = board[idx];
        if (!word) continue;
        if (calledSet.has(normalize(word))) continue;
        if (lockedWords && lockedWords[word] !== undefined) continue;

        let score = 0;
        // 정중앙 및 대각선 교차 가중치
        if (idx === 12) score += 8;
        else if ([0, 4, 20, 24, 6, 8, 16, 18].includes(idx)) score += 3;

        for (const line of lines) {
            if (!line.includes(idx)) continue;
            const markedCount = line.filter(i => calledSet.has(normalize(board[i]))).length;
            // 이미 4칸이 채워진 줄이면 최우선(즉시 1줄 완성)
            if (markedCount === 4) score += 100;
            else if (markedCount === 3) score += 25;
            else if (markedCount === 2) score += 8;
            else if (markedCount === 1) score += 2;
        }

        // 약간의 랜덤성 추가
        score += Math.random() * 1.5;

        if (score > bestScore) {
            bestScore = score;
            bestIdx = idx;
        }
    }

    return bestIdx !== -1 ? board[bestIdx] : null;
}

let serverListeningPort = null;

function setServerPort(port) {
    serverListeningPort = port;
}

function getActualServerPort() {
    return serverListeningPort || process.env.PORT || 80;
}

function createBotInstance(roomId, botIndex, gameRooms, difficulty = 'normal') {
    const port = getActualServerPort();
    // 3300 포트(학내 서버) 등 HTTPS 환경 대응
    const isHttps = (port === 3300 || port === 443 || String(process.env.PORT) === '3300');
    const protocol = isHttps ? 'https' : 'http';
    const host = isHttps ? 'infognu.ansan.ac.kr' : '127.0.0.1';
    const url = `${protocol}://${host}:${port}`;
    const botName = BOT_NAMES[botIndex % BOT_NAMES.length];
    
    // 현재 방에 이미 존재하는 플레이어들의 색상을 확인하여 중복 회피
    const room = gameRooms ? gameRooms[roomId] : null;
    const usedColors = new Set(room && room.players ? Object.values(room.players).map(p => p.color).filter(Boolean) : []);
    const botColor = BOT_COLORS.find(c => !usedColors.has(c)) || BOT_COLORS[botIndex % BOT_COLORS.length];
    const botCostume = BOT_COSTUMES[botIndex % BOT_COSTUMES.length];
    const clientId = `devbot_${roomId}_${botIndex}_${Date.now()}`;

    const botSocket = Client(url, {
        reconnection: false,
        forceNew: true,
        transports: ['websocket', 'polling'],
        rejectUnauthorized: false // HTTPS 인증서 보안 에러 자동 통과
    });

    botSocket.on('connect_error', (err) => {
        console.error(`[DEV BOT] ${botName} 소켓 연결 실패 (대상: ${url}):`, err.message);
    });

    const state = {
        socket: botSocket,
        name: botName,
        clientId: clientId,
        timers: new Set(),
        // 빙고 상태
        bingoBoard: [],
        calledNumbers: [],
        lockedWords: {},
        winLines: 3,
        // 라이어 상태
        isLiar: false,
        liarCategory: '',
        liarWord: '',
        // 폭탄 상태
        bombCategory: '',
        bombSubMode: 'random',
        bombUsedWords: [],
        bombHearts: {}
    };

    function addTimer(fn, delay) {
        const t = setTimeout(() => {
            state.timers.delete(t);
            if (botSocket.connected) fn();
        }, delay);
        state.timers.add(t);
        return t;
    }

    function clearAllBotTimers() {
        for (const t of state.timers) {
            clearTimeout(t);
        }
        state.timers.clear();
    }

    botSocket.on('connect', () => {
        botSocket.emit('join room', {
            roomId: roomId,
            name: botName,
            color: botColor,
            costume: botCostume,
            clientId: clientId
        });
    });

    // 투표 시작 시 자동 참여
    botSocket.on('vote timer', (data) => {
        if (data && data.status === 'started') {
            addTimer(() => {
                const pick = Math.random() < 0.5 ? 'bingo' : 'liar';
                botSocket.emit('vote game', pick);
            }, randInt(600, 1800));
        }
    });

    // =========================================================
    // 1. 빙고 게임 (Bingo) 자동 플레이
    // =========================================================
    botSocket.on('setup theme input', (data) => {
        clearAllBotTimers();
        state.winLines = data.winLines || 3;
        state.calledNumbers = [];
        state.lockedWords = {};

        let words = Array.isArray(data.presetWords) ? [...data.presetWords] : [];
        if (words.length < 25) {
            const fallback = ['사과', '바나나', '포도', '수박', '딸기', '참외', '복숭아', '자두', '키위', '망고', '파인애플', '오렌지', '레몬', '체리', '블루베리', '라즈베리', '멜론', '석류', '자몽', '감', '배', '귤', '코코넛', '아보카도', '무화과'];
            words = [...new Set([...words, ...fallback])];
        }
        // 셔플 후 25개 선택
        words.sort(() => Math.random() - 0.5);
        state.bingoBoard = words.slice(0, 25);

        addTimer(() => {
            botSocket.emit('submit theme board', {
                roomId: roomId,
                board: state.bingoBoard,
                name: botName
            });
        }, randInt(600, 1400));
    });

    botSocket.on('start theme game', (data) => {
        if (Array.isArray(data.board) && data.board.length === 25) {
            state.bingoBoard = data.board;
        }
        if (data.winLines) state.winLines = data.winLines;
        state.calledNumbers = [];
        state.lockedWords = {};
    });

    botSocket.on('update board', (newBoard) => {
        if (Array.isArray(newBoard) && newBoard.length === 25) {
            state.bingoBoard = newBoard;
        }
    });

    botSocket.on('number called', (word) => {
        if (!state.calledNumbers.includes(word)) {
            state.calledNumbers.push(word);
        }
        checkAndDeclareBingo();
    });

    botSocket.on('server called numbers', (list) => {
        state.calledNumbers = Array.isArray(list) ? [...list] : [];
        checkAndDeclareBingo();
    });

    botSocket.on('locked words updated', (locked) => {
        state.lockedWords = locked || {};
    });

    function checkAndDeclareBingo() {
        if (!state.bingoBoard || state.bingoBoard.length < 25) return;
        const lines = checkBingoLines(state.bingoBoard, state.calledNumbers);
        if (lines >= state.winLines) {
            addTimer(() => {
                botSocket.emit('bingo declared', { name: botName });
            }, randInt(300, 700));
        }
    }

    botSocket.on('turn update', (data) => {
        if (!data || data.currentTurnId !== botSocket.id) return;

        const initialRoom = gameRooms[roomId];
        // 1) 게임 시작 첫 턴: 클라이언트 3초 카운트다운 연출(3.5초)이 끝난 뒤에 단어 선택하도록 보정
        const isGameStartFirstTurn = initialRoom && (!initialRoom.calledNumbers || initialRoom.calledNumbers.length === 0);
        // 2) 시간 왜곡 2번째 턴(추가 단어 선택): 이미 팝업은 끝났으므로 일반보다 빠른 0.8~1.3초 후 선택
        const isTimeWarpSecondTurn = data.isTimeWarp === true;
        // 3) 4종 이벤트(자리바꾸기, 야간자율학습, 결석처리, 칠판지우개) 팝업 노출 대기 시간 동기화
        const eventWaitMs = data.eventDelayMs || ((initialRoom && initialRoom.timeWarpRemaining > 0 && !isTimeWarpSecondTurn) ? 2200 : 0);

        let delay;
        if (eventWaitMs > 0) {
            delay = eventWaitMs + randInt(700, 1300);
        } else if (isTimeWarpSecondTurn) {
            delay = randInt(800, 1300);
        } else if (isGameStartFirstTurn) {
            delay = randInt(4800, 5500);
        } else {
            delay = randInt(1200, 2000);
        }

        addTimer(() => {
            const room = gameRooms[roomId];
            if (!room || room.mode !== 'bingo' || room.status !== 'PLAYING') return;
            if (room.turnOrder[room.currentTurnIndex] !== botSocket.id) return;

            const player = room.players[botSocket.id];
            const isAbsent = !!(player && player.skipCount > 0);
            const lines = checkBingoLines(state.bingoBoard, room.calledNumbers || []);
            if (!isAbsent && lines >= (room.winLines || state.winLines)) {
                botSocket.emit('bingo declared', { name: botName });
                return;
            }

            const maxEvents = Math.max(0, (room.winLines || state.winLines) - 1);
            const usedEvents = (player && player.usedEventCount) || 0;
            const canUseEvent = room.useEvents && (Math.min(lines, maxEvents) > usedEvents) && !isTimeWarpSecondTurn;

            if (canUseEvent && Math.random() < 0.35) {
                botSocket.emit('trigger event');
                return;
            }

            const word = chooseBestBingoWord(state.bingoBoard, room.calledNumbers || [], room.lockedWords || {});
            if (word) {
                botSocket.emit('theme word selected', { roomId: roomId, word: word });
            }
        }, delay);
    });

    botSocket.on('select skip target', (data) => {
        if (!data || data.actorId !== botSocket.id) return;
        if (Array.isArray(data.candidates) && data.candidates.length > 0) {
            addTimer(() => {
                const room = gameRooms[roomId];
                let bestTargetId = data.candidates[0].id;

                // 인간/봇 차별 가산점 없이 공정하게 타겟 선정 (70% 확률로 최다 빙고 줄 선두 그룹 중 무작위, 30% 완전 무작위)
                if (room && room.players && Math.random() < 0.7) {
                    let maxLines = -1;
                    let topCandidates = [];
                    data.candidates.forEach(c => {
                        const targetPlayer = room.players[c.id];
                        const bLines = targetPlayer ? checkBingoLines(targetPlayer.board || [], room.calledNumbers || []) : 0;
                        if (bLines > maxLines) {
                            maxLines = bLines;
                            topCandidates = [c.id];
                        } else if (bLines === maxLines) {
                            topCandidates.push(c.id);
                        }
                    });
                    bestTargetId = topCandidates[Math.floor(Math.random() * topCandidates.length)];
                } else {
                    bestTargetId = data.candidates[Math.floor(Math.random() * data.candidates.length)].id;
                }

                botSocket.emit('skip target selected', { targetId: bestTargetId });
            }, randInt(900, 1600));
        }
    });

    botSocket.on('select erase word', (data) => {
        if (data && Array.isArray(data.words) && data.words.length > 0) {
            addTimer(() => {
                const chosen = data.words[Math.floor(Math.random() * data.words.length)];
                botSocket.emit('erase word selected', { word: chosen });
            }, randInt(800, 1400));
        }
    });

    botSocket.on('game over', () => {
        clearAllBotTimers();
        addTimer(() => {
            botSocket.emit('confirm result');
        }, randInt(500, 1000));
    });

    // =========================================================
    // 2. 라이어 게임 (Liar) 자동 플레이
    // =========================================================
    botSocket.on('liar role assigned', (data) => {
        clearAllBotTimers();
        state.isLiar = !!data.isLiar;
        state.liarCategory = data.category || '';
        state.liarWord = data.word || '';
        state.usedLiarHints = [];
        // 라운드 시작 시 방 전역 대사 저장소 초기화 (첫 봇이 감지 시)
        if (!liarRoomUsedDescs[roomId] || liarRoomUsedDescs[roomId].roundTime !== data.roundStartTime) {
            liarRoomUsedDescs[roomId] = {
                used: new Set(),
                timestamp: Date.now()
            };
        }
        // 봇 역할 확인 완료 자동 응답 (순차 체크)
        const confirmDelay = 420 + (botIndex % 8) * 130;
        addTimer(() => {
            botSocket.emit('confirm liar role');
        }, confirmDelay);
    });

    botSocket.on('liar next turn', (data) => {
        if (!data || !data.isMyTurn || data.playerId !== botSocket.id) return;

        const room = gameRooms[roomId];
        if (!room || room.mode !== 'liar' || room.status !== 'submission') return;

        const currentLap = data.lap || (room.liarGame && room.liarGame.currentLap) || 1;
        const category = state.liarCategory || (room.liarGame && room.liarGame.category) || '';
        const word = state.liarWord || (state.isLiar ? '?' : (room.liarGame && room.liarGame.word)) || '';
        const isLiarSecret = state.isLiar && word === '?'; // 클래식 모드 라이어

        if (!liarRoomUsedDescs[roomId]) {
            liarRoomUsedDescs[roomId] = { used: new Set(), timestamp: Date.now() };
        }
        const roomUsedSet = liarRoomUsedDescs[roomId].used;
        const catData = liarBotHintsData.categories[category];

        // ── 봇 발언 문장 결정 ──
        let desc = '';

        if (currentLap >= 2) {
            // [2차 턴] 1차 발언들을 바탕으로 한 추리/반론/의심 연계
            const submissionsByLap = room.liarGame?.submissionsByLap || {};
            const players = room.players || {};

            if (isLiarSecret) {
                // 라이어의 2차 반론: 1차 시민 힌트에 슬쩍 묻어가거나 의심 방어
                const liarRebuttals = [
                    '1차 때 말씀하신 특징들 저도 다 잘 알고 공감해요.',
                    '제가 설명을 좀 아꼈더니 의심받는데 저 진짜 시민이에요.',
                    '다들 생각하시는 그 물건 맞고 저도 자주 접해요.',
                    '앞선 분이 말씀하신 특징이 아주 정확한 포인트네요.',
                    '괜히 오버해서 설명하다 라이어 될까 봐 조심스러웠어요.'
                ];
                const availableRebuttal = liarRebuttals.filter(r => !roomUsedSet.has(r));
                desc = availableRebuttal.length > 0
                    ? availableRebuttal[Math.floor(Math.random() * availableRebuttal.length)]
                    : liarRebuttals[Math.floor(Math.random() * liarRebuttals.length)];
            } else {
                // 시민의 2차 추리: 1차 발언 중 라이어 의심자 지목 또는 단서 확인
                const liarId = room.liarGame?.liarId;
                // 라이어의 1차 발언이 존재하고 55% 확률로 라이어 1차 발언의 모호함을 찌름
                let targetSuspectName = null;
                if (liarId && submissionsByLap[liarId] && submissionsByLap[liarId][0] && Math.random() < 0.55) {
                    targetSuspectName = players[liarId]?.name;
                } else {
                    // 다른 플레이어 1차 발언 중 한 명 랜덤 지목
                    const otherPids = Object.keys(submissionsByLap).filter(pid => pid !== botSocket.id && submissionsByLap[pid]?.length > 0);
                    if (otherPids.length > 0) {
                        const randomPid = otherPids[Math.floor(Math.random() * otherPids.length)];
                        targetSuspectName = players[randomPid]?.name;
                    }
                }

                if (targetSuspectName && Math.random() < 0.65) {
                    const suspectLines = [
                        `${targetSuspectName}님 1차 설명이 너무 둘러대는 느낌이라 의심돼요.`,
                        `${targetSuspectName}님 제시어 모르고 대충 맞장구치신 것 같네요.`,
                        `${targetSuspectName}님 발언이 너무 흔한 말이라 라이어 같아요.`,
                        `${targetSuspectName}님이 핵심 특징을 일부러 피해서 말씀하시네요.`
                    ];
                    const avSuspect = suspectLines.filter(s => !roomUsedSet.has(s));
                    desc = avSuspect.length > 0 ? avSuspect[Math.floor(Math.random() * avSuspect.length)] : suspectLines[0];
                } else {
                    // 본인 제시어 심화 힌트 제공
                    const hints = (catData && catData.hints && catData.hints[word]) || [];
                    const unusedHints = hints.filter(h => !roomUsedSet.has(h) && !state.usedLiarHints.includes(h));
                    if (unusedHints.length > 0) {
                        desc = unusedHints[Math.floor(Math.random() * unusedHints.length)];
                    } else {
                        desc = '아까 다른 분 설명 들으니 확실히 시민분들이 맞네요.';
                    }
                }
            }
        } else {
            // [1차 턴] 제시어 고유 힌트 또는 라이어 블러핑
            let hintPool = [];
            if (isLiarSecret) {
                if (catData && Array.isArray(catData.bluff)) hintPool.push(...catData.bluff);
                if (Array.isArray(liarBotHintsData.generic_bluff)) hintPool.push(...liarBotHintsData.generic_bluff);
            } else {
                if (catData && catData.hints && Array.isArray(catData.hints[word])) {
                    hintPool.push(...catData.hints[word]);
                }
                if (catData && Array.isArray(catData.bluff)) hintPool.push(...catData.bluff);
            }

            if (hintPool.length === 0) {
                hintPool = [
                    '어릴 때부터 익숙하게 알고 있던 대상이에요.',
                    '특징이 뚜렷해서 다들 바로 떠올리실 듯해요.',
                    '일상생활이나 미디어에서 자주 본 기억이 나요.',
                    '이름만 들어도 어떤 느낌인지 바로 감이 와요.',
                    '비슷한 종류 중에서도 인지도가 꽤 높은 편이에요.'
                ];
            }

            let available = hintPool.filter(h => !roomUsedSet.has(h));
            if (available.length === 0) available = hintPool.filter(h => !state.usedLiarHints.includes(h));
            if (available.length === 0) available = hintPool;

            desc = available[Math.floor(Math.random() * available.length)];
        }

        // 40자 안전 제한 (39자 컷)
        if (desc.length > 39) desc = desc.slice(0, 39);
        roomUsedSet.add(desc);
        if (!Array.isArray(state.usedLiarHints)) state.usedLiarHints = [];
        state.usedLiarHints.push(desc);

        // ── 봇별 인간다운 가변 고민 시간 (2.5초 ~ 6.5초) 및 실시간 타이핑 연출 ──
        // 봇마다 고민하는 시간 분산 (성향 차이 부여)
        const thinkDelay = randInt(1800, 4800);

        addTimer(() => {
            const curRoom = gameRooms[roomId];
            if (!curRoom || curRoom.mode !== 'liar' || curRoom.status !== 'submission') return;
            const turnOrder = curRoom.liarGame?.turnOrder || [];
            const curIdx = curRoom.liarGame?.currentTurnIndex || 0;
            if (turnOrder[curIdx] !== botSocket.id) return;

            // 실시간 타이핑 시뮬레이션 (글자당 70ms~130ms)
            let typedLen = 0;
            const charDelay = randInt(70, 120);

            function typeNextChar() {
                const checkRoom = gameRooms[roomId];
                if (!checkRoom || checkRoom.mode !== 'liar' || checkRoom.status !== 'submission') return;
                if (checkRoom.liarGame?.turnOrder[checkRoom.liarGame.currentTurnIndex] !== botSocket.id) return;

                typedLen++;
                const partial = desc.slice(0, typedLen);
                botSocket.emit('liar desc typing', partial);

                if (typedLen < desc.length) {
                    addTimer(typeNextChar, charDelay);
                } else {
                    // 타이핑 완료 후 0.4초 숨고르고 제출
                    addTimer(() => {
                        botSocket.emit('submit description', desc);
                    }, 400);
                }
            }

            typeNextChar();
        }, thinkDelay);
    });

    botSocket.on('liar voting phase start', () => {
        addTimer(() => {
            const room = gameRooms[roomId];
            if (!room || room.mode !== 'liar' || room.status !== 'playing' || !room.liarGame) return;

            const candidates = (room.liarGame.turnOrder || []).filter(pid => pid !== botSocket.id && room.players[pid]);
            if (candidates.length === 0) return;

            let targetId = candidates[Math.floor(Math.random() * candidates.length)];
            if (!state.isLiar && room.liarGame.liarId && candidates.includes(room.liarGame.liarId)) {
                // [밸런스 패치] 시민 봇의 컨닝 투표율 너프 (기존 55% -> 18%) 및 자연스러운 분산 투표
                const roll = Math.random();
                if (roll < 0.18) {
                    // 18% 확률로 실제 라이어 지목
                    targetId = room.liarGame.liarId;
                } else if (roll < 0.53) {
                    // 35% 확률로 직전 발언자 의심 (인간적인 흐름)
                    const turnOrder = room.liarGame.turnOrder || [];
                    const myIdx = turnOrder.indexOf(botSocket.id);
                    const prevId = myIdx > 0 ? turnOrder[myIdx - 1] : turnOrder[turnOrder.length - 1];
                    if (prevId && prevId !== botSocket.id && candidates.includes(prevId)) {
                        targetId = prevId;
                    }
                }
                // 나머지 47%는 candidates 중 무작위 분산 투표로 몰표 방지
            }
            botSocket.emit('vote liar', targetId);
        }, randInt(1200, 2600));
    });

    botSocket.on('final guess phase', (data) => {
        if (!data || data.liarId !== botSocket.id) return;

        const room = gameRooms[roomId];
        const realWord = room && room.liarGame ? room.liarGame.word : '사과';
        const category = data.category || (room && room.liarGame ? room.liarGame.category : '');

        // ── [1·2차 단어 단서 종합 스코어링 추리] ──
        // 시민들이 발언한 모든 문장 수집
        const allDescs = [];
        if (room && room.liarGame) {
            const submissions = room.liarGame.submissionsByLap || {};
            for (let pid in submissions) {
                if (pid !== botSocket.id && Array.isArray(submissions[pid])) {
                    allDescs.push(...submissions[pid]);
                }
            }
        }
        const combinedText = allDescs.join(' ');

        // 같은 카테고리 내 단어 후보들 로드
        let candidateWords = [];
        const catObj = liarWordsData.find(c => c.category === category);
        if (catObj && Array.isArray(catObj.words)) {
            candidateWords = [...catObj.words];
        } else {
            candidateWords = [realWord];
        }

        // 각 후보 단어별 단서 힌트 DB와의 키워드 매칭 점수 계산
        const catHints = liarBotHintsData.categories[category]?.hints || {};
        let bestWord = realWord;
        let bestScore = -1;

        candidateWords.forEach(w => {
            let score = 0;
            // 1. 단어명 자체가 시민 발언에 실수로 언급되었는지 체크
            if (combinedText.includes(w)) score += 50;

            // 2. 단어의 고유 힌트 문장 속 핵심 키워드가 시민 발언에 얼마나 일치하는지 종합
            const hints = catHints[w] || [];
            hints.forEach(h => {
                // 힌트 문장에서 2글자 이상 핵심 명사/키워드 추출
                const keywords = h.split(/[\s,.]+/).filter(k => k.length >= 2);
                keywords.forEach(kw => {
                    if (combinedText.includes(kw)) {
                        score += 5;
                    }
                });
            });

            // 약간의 인간적 직관/오차 노이즈 (0~3점)
            score += Math.random() * 3;

            if (score > bestScore) {
                bestScore = score;
                bestWord = w;
            }
        });

        // 종합 스코어링 결과 채택 (단서가 쌓였으면 높은 확률로 단서 1위 단어 선택)
        let guessWord = bestWord;
        // 단서 점수가 너무 낮거나 단서가 없으면 카테고리 후보 중 랜덤 선택
        if (bestScore <= 3 && candidateWords.length > 0) {
            guessWord = candidateWords[Math.floor(Math.random() * candidateWords.length)];
        }

        // 실시간 타이핑 연출 후 제출
        let step = 0;
        function typeGuessStep() {
            step++;
            const partial = guessWord.slice(0, step);
            botSocket.emit('final guess typing', partial);
            if (step < guessWord.length) {
                addTimer(typeGuessStep, randInt(180, 300));
            } else {
                addTimer(() => {
                    botSocket.emit('submit final guess', guessWord);
                }, 450);
            }
        }
        addTimer(typeGuessStep, 900);
    });

    botSocket.on('round over', (data) => {
        clearAllBotTimers();
        if (data && data.isFinalGameOver) {
            addTimer(() => {
                botSocket.emit('confirm result');
            }, randInt(500, 1000));
        }
    });

    // =========================================================
    // 3. 단어 폭탄 돌리기 (Bomb) 자동 플레이
    // =========================================================
    botSocket.on('bomb hearts updated', (data) => {
        if (data && data.hearts) state.bombHearts = data.hearts;
    });

    botSocket.on('bomb round started', (data) => {
        clearAllBotTimers();
        state.bombCategory = data.category || '';
        state.bombUsedWords = [];
        if (data.hearts) state.bombHearts = data.hearts;

        if (data.currentTurnId === botSocket.id) {
            // 서버의 추첨 연출 락(슈퍼 폭탄 인트로 2초 + rouletteDuration)이 풀린 직후부터 타이핑 시작
            const countdownDelay = (data.isSuperIntro ? 2000 : 0) + (data.rouletteDuration || 3600) + 150;
            addTimer(() => {
                scheduleBombTurnAction(roomId, true);
            }, countdownDelay);
        }
    });

    botSocket.on('bomb word accepted', (data) => {
        if (data && data.word && !state.bombUsedWords.includes(data.word)) {
            state.bombUsedWords.push(data.word);
        }
    });

    botSocket.on('bomb turn changed', (data) => {
        if (!data) return;
        if (data.nextTurnId === botSocket.id) {
            scheduleBombTurnAction(roomId, false);
        }
    });

    botSocket.on('bomb exploded', (data) => {
        clearAllBotTimers();
        if (data && data.isGameOver) {
            addTimer(() => {
                botSocket.emit('confirm result');
            }, randInt(500, 1000));
        }
    });

    function scheduleBombTurnAction(roomId, isFirstTurnOfRound) {
        const room = gameRooms[roomId];
        if (!room || !room.bombGame || room.status !== 'playing') return;

        const diff = activeRoomBots[roomId]?.difficulty || difficulty;
        const wordPool = room.bombGame.wordPool || [];
        const usedWords = room.bombGame.usedWords || [];
        const available = wordPool.filter(w => !usedWords.includes(w));
        if (available.length === 0) return;

        const answerWord = available[Math.floor(Math.random() * available.length)];

        // 일부러 오답을 먼저 쳐서 빨간 말풍선 흔들림을 보여줄 확률 (18%)
        const makeTypoFirst = Math.random() < 0.18;

        const thinkDelay = diff === 'hard'
            ? randInt(400, 850)
            : (diff === 'easy' ? randInt(1400, 2600) : randInt(700, 1450));
        const charDelay = diff === 'hard' ? randInt(90, 150) : randInt(140, 230);

        if (makeTypoFirst) {
            const wrongWord = usedWords.length > 0
                ? usedWords[Math.floor(Math.random() * usedWords.length)]
                : `${answerWord}ㅋ`;

            simulateWordTypingAndSubmit(wrongWord, thinkDelay, charDelay, () => {
                simulateWordTypingAndSubmit(answerWord, 750, charDelay);
            });
        } else {
            simulateWordTypingAndSubmit(answerWord, thinkDelay, charDelay);
        }
    }

    function simulateWordTypingAndSubmit(word, initialDelay, stepDelay, onAfterSubmit) {
        let idx = 0;
        addTimer(function typeNext() {
            const room = gameRooms[roomId];
            if (!room || !room.bombGame || room.bombGame.currentTurnId !== botSocket.id || room.status !== 'playing') {
                return;
            }
            idx++;
            const partial = word.slice(0, idx);
            botSocket.emit('bomb typing', partial);

            if (idx < word.length) {
                addTimer(typeNext, stepDelay);
            } else {
                addTimer(function trySubmit() {
                    const latestRoom = gameRooms[roomId];
                    if (!latestRoom || !latestRoom.bombGame || latestRoom.bombGame.currentTurnId !== botSocket.id || latestRoom.status !== 'playing') {
                        return;
                    }
                    // 서버 락(추첨 연출/패스 정지) 중이면 제출이 무시되므로 풀릴 때까지 재시도
                    const bg = latestRoom.bombGame;
                    if (bg.isCountingDown || Date.now() < (bg.passHoldUntil || 0)) {
                        addTimer(trySubmit, 120);
                        return;
                    }
                    botSocket.emit('submit bomb word', word);
                    if (typeof onAfterSubmit === 'function') {
                        onAfterSubmit();
                    }
                }, 180);
            }
        }, initialDelay);
    }

    state.destroy = () => {
        clearAllBotTimers();
        if (botSocket) {
            botSocket.removeAllListeners();
            botSocket.disconnect();
        }
    };

    return state;
}

function clearBotsInRoom(roomId) {
    const entry = activeRoomBots[roomId];
    if (!entry) return 0;
    const count = entry.bots.length;
    entry.bots.forEach(b => b.destroy());
    delete activeRoomBots[roomId];
    return count;
}

function removeSingleBot(roomId, botSocketId) {
    const entry = activeRoomBots[roomId];
    if (!entry) return false;
    const botIdx = entry.bots.findIndex(b => b.socket && b.socket.id === botSocketId);
    if (botIdx === -1) return false;
    const [bot] = entry.bots.splice(botIdx, 1);
    bot.destroy();
    if (entry.bots.length === 0) {
        delete activeRoomBots[roomId];
    }
    return true;
}

function getBotSocketIds(roomId) {
    const entry = activeRoomBots[roomId];
    if (!entry) return new Set();
    return new Set(entry.bots.map(b => b.socket.id).filter(Boolean));
}

function handleBotChatCommand(io, socket, gameRooms, rawText) {
    const roomId = socket.roomId;
    if (!roomId || !gameRooms[roomId]) return false;
    const room = gameRooms[roomId];

    const trimmed = String(rawText || '').trim();
    if (!trimmed.startsWith('/bot')) return false;

    if (socket.id !== room.hostId) {
        socket.emit('action failed', '방장만 /bot 테스트 명령어를 사용할 수 있습니다.');
        return true;
    }

    const parts = trimmed.split(/\s+/);
    const arg = (parts[1] || '3').toLowerCase();

    if (arg === 'clear' || arg === 'off' || arg === '0') {
        const entry = activeRoomBots[roomId];
        let botIds = [];
        if (entry && entry.bots) {
            botIds = entry.bots.map(b => b.socket && b.socket.id).filter(Boolean);
        }
        const removed = clearBotsInRoom(roomId);

        // 방 상태 객체에서 봇 소켓 ID 동기 삭제
        botIds.forEach(bId => {
            if (room.players && room.players[bId]) {
                delete room.players[bId];
            }
            if (room.slots) {
                const sIdx = room.slots.indexOf(bId);
                if (sIdx !== -1) room.slots[sIdx] = null;
            }
            if (room.joinOrder) {
                room.joinOrder = room.joinOrder.filter(id => id !== bId);
            }
        });

        io.to(roomId).emit('update user list', getSortedUserList(room));
        updateReadyStatus(io, room, roomId);
        io.to(roomId).emit('system message', `[DEV] 테스트 봇 ${removed}명을 모두 퇴장시켰습니다.`);

        // 최소 인원 검사: 게임 중/준비 중이었는데 인원이 2명 미만이면 즉시 중단
        const remainingPlayers = Object.keys(room.players || {}).length;
        if (remainingPlayers < 2 && (room.status === 'PLAYING' || room.status === 'INPUTTING')) {
            room.status = 'WAITING';
            room.gameStarted = false;
            io.to(roomId).emit('game status update', { started: false });
            io.to(roomId).emit('system message', '플레이어가 부족하여(2명 미만) 게임이 중단되었습니다.');
            io.to(roomId).emit('game stopped insufficient', { minRequired: 2 });
        }

        return true;
    }

    if (arg === 'hard' || arg === 'easy' || arg === 'normal') {
        if (!activeRoomBots[roomId]) {
            activeRoomBots[roomId] = { bots: [], difficulty: arg };
        } else {
            activeRoomBots[roomId].difficulty = arg;
        }
        io.to(roomId).emit('system message', `[DEV] 봇 난이도가 '${arg.toUpperCase()}'로 설정되었습니다.`);
        return true;
    }

    if (room.status !== 'WAITING') {
        socket.emit('action failed', '게임 시작 전(대기실)에만 봇을 추가할 수 있습니다.');
        return true;
    }

    const requestedCount = Math.max(1, Math.min(7, parseInt(arg, 10) || 3));
    const currentPlayerCount = Object.keys(room.players).length;
    const availableSlots = Math.max(0, 8 - currentPlayerCount);

    if (availableSlots <= 0) {
        socket.emit('action failed', '방 정원(8명)이 가득 차서 봇을 추가할 수 없습니다.');
        return true;
    }

    const spawnCount = Math.min(requestedCount, availableSlots);
    if (!activeRoomBots[roomId]) {
        activeRoomBots[roomId] = { bots: [], difficulty: 'normal' };
    }

    const startIdx = activeRoomBots[roomId].bots.length;
    for (let i = 0; i < spawnCount; i++) {
        const bot = createBotInstance(roomId, startIdx + i, gameRooms, activeRoomBots[roomId].difficulty);
        activeRoomBots[roomId].bots.push(bot);
    }

    io.to(roomId).emit('system message', `[DEV] 테스트 봇 ${spawnCount}명이 투입되었습니다. (해제: /bot clear, 난이도: /bot hard|normal|easy)`);
    return true;
}

module.exports = {
    handleBotChatCommand,
    clearBotsInRoom,
    removeSingleBot,
    getBotSocketIds,
    setServerPort
};

