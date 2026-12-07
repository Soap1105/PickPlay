const ThemeModel = require('../models/themeModel');
const geminiService = require('./geminiService');

exports.getThemes = async (req, res) => {
    try {
        const userId = req.query.userId;
        if (!userId) return res.json([]);

        const themes = await ThemeModel.getThemesByUserId(userId);
        res.json(themes);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'DB 오류 발생' });
    }
};

exports.getThemeById = async (req, res) => {
    try {
        const theme = await ThemeModel.getThemeById(req.params.id);
        if (theme) {
            if (typeof theme.words === 'string') theme.words = JSON.parse(theme.words);
            res.json(theme);
        } else {
            res.status(404).json({ error: '테마 없음' });
        }
    } catch (err) {
        res.status(500).json({ error: 'DB 오류 발생' });
    }
};

function cleanThemeInput(raw, maxLen = 30) {
    if (raw === null || raw === undefined) return '';
    return String(raw)
        .normalize('NFC')
        .replace(/\p{M}/gu, '')
        .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202F\u2060-\u206F\uFEFF]/g, '')
        .trim()
        .slice(0, maxLen);
}

const INVALID_TOPIC_WORDS = new Set([
    '안녕', '안녕하세요', '안녕하십니까', '하이', '헬로', '헬로우', '반가워', '반갑습니다',
    'hi', 'hello', 'hey',
    '테스트', '테스트용', 'test', 'testing',
    '아무거나', '아무것', '뭐하지', '모름', '몰라', '글쎄', '그냥', '없음',
    'asdf', 'qwer', 'zxcv', '1234'
]);

/**
 * AI 호출 전 명백한 비주제(인사말·테스트·자모·단일문자·기호) 여부를 판별한다.
 */
function isObviouslyInvalidTopic(title) {
    const compact = String(title || '').toLowerCase().replace(/[\s!?.,~]+/g, '');
    if (!compact) return true;
    if (INVALID_TOPIC_WORDS.has(compact)) return true;
    if (/^[ㄱ-ㅎㅏ-ㅣ]+$/.test(compact)) return true;
    if (/^[a-z]$/.test(compact)) return true;
    if (/^[^0-9a-zA-Z가-힣]+$/.test(compact)) return true;
    return false;
}

exports.createTheme = async (req, res) => {
    const rawTitle = req.body && req.body.title;
    const rawWords = req.body && req.body.words;
    const userId = cleanThemeInput(req.body && req.body.userId, 32);
    const title = cleanThemeInput(rawTitle, 30);

    if (!userId) return res.status(400).json({ error: '사용자 식별자가 없습니다.' });
    if (!title) return res.status(400).json({ error: '유효한 주제를 입력해주세요.' });
    if (!Array.isArray(rawWords) || rawWords.length !== 25) return res.status(400).json({ error: '단어는 25개여야 합니다.' });
    const words = rawWords.map(w => cleanThemeInput(w, 20));
    if (words.some(w => !w)) return res.status(400).json({ error: '빈 단어가 포함되어 있습니다.' });

    try {
        const themeId = await ThemeModel.createTheme(userId, title, words);
        res.json({ success: true, themeId });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: '저장 실패' });
    }
};

// =========================================================================
// 방어 및 캐시 정책 상수
// =========================================================================
const AI_COOLDOWN_MAP = {
    rooms: {}, // roomId: timestamp
    users: {}  // userId: timestamp
};
const COOLDOWN_DURATION = 30 * 1000;
const USER_DAILY_LIMIT = 50;
const IP_MINUTE_LIMIT = 6;
const IP_DAILY_LIMIT = 150;
const GLOBAL_DAILY_LIMIT = 1200;

const DAILY_COUNTERS = {
    dayKey: '',
    global: 0,
    users: {},
    ips: {}
};
const IP_MINUTE_TIMESTAMPS = {}; // ip -> [timestamps]

const ACTIVE_GENERATIONS = {};
const ACTIVE_USER_GENERATIONS = {};
const IN_FLIGHT_TOPICS = {}; // normalizedTitle -> Promise
exports.ACTIVE_GENERATIONS = ACTIVE_GENERATIONS;

function getKstDayKey() {
    const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
    return `${kst.getUTCFullYear()}-${String(kst.getUTCMonth() + 1).padStart(2, '0')}-${String(kst.getUTCDate()).padStart(2, '0')}`;
}

function getKstYear() {
    const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
    return kst.getUTCFullYear();
}

function resetCountersIfNewDay() {
    const today = getKstDayKey();
    if (DAILY_COUNTERS.dayKey !== today) {
        DAILY_COUNTERS.dayKey = today;
        DAILY_COUNTERS.global = 0;
        DAILY_COUNTERS.users = {};
        DAILY_COUNTERS.ips = {};
    }
}

function getClientIp(req) {
    const fwd = req.headers && req.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd.trim()) {
        return fwd.split(',')[0].trim();
    }
    return req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
}

/**
 * 주제의 시제·연도 의도에 따른 DB 캐시 TTL(ms)을 계산한다.
 * - 과거 연도 명시 or 일반 고정 주제: 영구(Infinity)
 * - 최신/요즘/트렌드/이번 주/이번 달: 7일
 * - 올해 연도 or 현역/현재/지금/소속/올해: 14일
 */
function getThemeTtlMs(title) {
    const t = String(title || '');
    const currentYear = getKstYear();
    const DAY = 24 * 60 * 60 * 1000;

    if (/(최신|요즘|트렌드|이번\s*주|이번\s*달|실시간)/.test(t)) {
        return 7 * DAY;
    }

    const yearMatches = t.match(/\b(19\d{2}|20\d{2})\b/g);
    if (yearMatches && yearMatches.length > 0) {
        const years = yearMatches.map(y => parseInt(y, 10));
        if (years.some(y => y === currentYear)) {
            return 14 * DAY;
        }
        if (years.every(y => y < currentYear)) {
            return Infinity; // 과거 연도 주제는 영구 캐시
        }
    }

    if (/(현역|현재|지금|소속|올해)/.test(t)) {
        return 14 * DAY;
    }

    return Infinity; // 일반 고정 주제는 영구 캐시
}

async function safeGetFallbackThemes(limit = 6) {
    try {
        const list = await ThemeModel.getFallbackThemes(limit);
        return list.map(t => ({ id: t.id, title: t.title, words: t.words }));
    } catch (e) {
        return [];
    }
}

// [NEW] AI 빙고 주제 자동 생성 (DB 영구/시제별 캐싱 + 5중 방어 + 4단 모델 폴백)
exports.generateThemeWords = async (req, res) => {
    const title = cleanThemeInput(req.body && req.body.title, 30);
    const userId = cleanThemeInput(req.body && req.body.userId, 32);
    const clientId = cleanThemeInput(req.body && req.body.clientId, 32);
    const rawRoomId = cleanThemeInput(req.body && req.body.roomId, 20);
    const roomId = /^[a-zA-Z0-9_-]{1,20}$/.test(rawRoomId) ? rawRoomId : '';
    const io = req.io;
    const gameRooms = req.gameRooms;

    if (!title) {
        return res.status(400).json({ error: 'invalid_topic', message: '주제를 입력해 주세요.', fallbackThemes: await safeGetFallbackThemes() });
    }
    if (isObviouslyInvalidTopic(title)) {
        return res.status(400).json({
            error: 'invalid_topic',
            message: `'${title}'은(는) 주제를 파악하기 어려운 입력입니다. 구체적인 주제를 입력해 주세요.`,
            fallbackThemes: await safeGetFallbackThemes()
        });
    }
    if (!userId) {
        return res.status(400).json({ error: 'missing_user', message: '사용자 식별자가 없습니다.' });
    }

    // 방 존재 및 방장/인원 검증 (실제 게임방 없이 API만 찌르는 어뷰징 차단)
    if (gameRooms) {
        const room = roomId ? gameRooms[roomId] : null;
        if (!room) {
            return res.status(403).json({ error: 'invalid_room', message: '유효한 게임 방이 아닙니다. 대기실에서 다시 시도해 주세요.' });
        }
        if (room.hostClientId && room.hostClientId !== (clientId || userId)) {
            return res.status(403).json({ error: 'not_host', message: '방장만 주제를 생성할 수 있습니다.' });
        }
        if (Object.keys(room.players || {}).length < 2) {
            return res.status(400).json({ error: 'insufficient_players', message: '빙고 게임은 최소 2명 이상일 때 시작할 수 있습니다.' });
        }
    }

    // 동시 중복 요청 차단
    if ((roomId && ACTIVE_GENERATIONS[roomId]) || ACTIVE_USER_GENERATIONS[userId]) {
        return res.status(429).json({
            error: 'in_progress',
            message: '이미 단어 생성이 진행 중입니다. 잠시만 기다려주세요.'
        });
    }
    ACTIVE_USER_GENERATIONS[userId] = true;
    const generationToken = Symbol('gen');
    if (roomId) {
        ACTIVE_GENERATIONS[roomId] = { step: '', percent: 0, token: generationToken, canceled: false };
    }

    const isCanceled = () => Boolean(
        roomId && (
            !ACTIVE_GENERATIONS[roomId] ||
            ACTIVE_GENERATIONS[roomId].token !== generationToken ||
            ACTIVE_GENERATIONS[roomId].canceled
        )
    );

    const reportProgress = (step, percent, extra = {}) => {
        if (isCanceled()) return;
        if (io && roomId) {
            ACTIVE_GENERATIONS[roomId] = { ...ACTIVE_GENERATIONS[roomId], step, percent, ...extra };
            io.to(roomId).emit('theme progress', { step, percent, ...extra });
        }
    };

    try {
        reportProgress("기존 단어 목록 확인 중...", 10);

        // 1. DB 캐싱 확인 (영구 또는 시제별 TTL)
        const cachedTheme = await ThemeModel.getThemeByTitle(title);
        let isExpired = false;

        if (cachedTheme) {
            const ttlMs = getThemeTtlMs(title);
            if (Number.isFinite(ttlMs)) {
                const lastUpdated = new Date(cachedTheme.updated_at || cachedTheme.created_at).getTime();
                isExpired = (Date.now() - lastUpdated) > ttlMs;
            } else {
                isExpired = false; // 영구 캐시
            }

            if (!isExpired) {
                console.log(`[Cache Hit] '${title}' - DB에서 바로 로드합니다.`);
                reportProgress("기존 단어 목록 발견! 바로 시작합니다.", 100);
                delete ACTIVE_GENERATIONS[roomId];

                if (typeof cachedTheme.words === 'string') {
                    cachedTheme.words = JSON.parse(cachedTheme.words);
                }
                return res.json({ success: true, themeId: cachedTheme.id, words: cachedTheme.words, source: 'cache' });
            }

            console.log(`[Cache Expired] '${title}' - 기준 기간이 경과해 최신 단어로 갱신합니다.`);
        }

        const getFallbackWords = () => {
            if (!cachedTheme) return null;
            return typeof cachedTheme.words === 'string' ? JSON.parse(cachedTheme.words) : cachedTheme.words;
        };

        // 2. 쿨타임 & 일일/IP/글로벌 상한 검증
        const now = Date.now();
        const clientIp = getClientIp(req);
        resetCountersIfNewDay();

        if (roomId && AI_COOLDOWN_MAP.rooms[roomId] && (now - AI_COOLDOWN_MAP.rooms[roomId]) < COOLDOWN_DURATION) {
            if (cachedTheme) {
                delete ACTIVE_GENERATIONS[roomId];
                return res.json({ success: true, themeId: cachedTheme.id, words: getFallbackWords(), source: 'cache_fallback' });
            }
            const remaining = Math.ceil((COOLDOWN_DURATION - (now - AI_COOLDOWN_MAP.rooms[roomId])) / 1000);
            delete ACTIVE_GENERATIONS[roomId];
            return res.status(429).json({
                error: 'cooldown',
                message: `AI 생성 쿨타임 대기 중입니다. (${remaining}초 후 다시 시도)`,
                remainingTime: remaining,
                fallbackThemes: await safeGetFallbackThemes()
            });
        }

        if (userId && AI_COOLDOWN_MAP.users[userId] && (now - AI_COOLDOWN_MAP.users[userId]) < COOLDOWN_DURATION) {
            if (cachedTheme) {
                delete ACTIVE_GENERATIONS[roomId];
                return res.json({ success: true, themeId: cachedTheme.id, words: getFallbackWords(), source: 'cache_fallback' });
            }
            const remaining = Math.ceil((COOLDOWN_DURATION - (now - AI_COOLDOWN_MAP.users[userId])) / 1000);
            delete ACTIVE_GENERATIONS[roomId];
            return res.status(429).json({
                error: 'cooldown',
                message: `과도한 요청 방지를 위해 ${remaining}초 후 다시 시도할 수 있습니다.`,
                remainingTime: remaining,
                fallbackThemes: await safeGetFallbackThemes()
            });
        }

        // 글로벌 일일 상한(1,200회) & 유저(50회) & IP(분당 6회 / 일일 150회) 검사
        const ipHistory = (IP_MINUTE_TIMESTAMPS[clientIp] || []).filter(ts => (now - ts) < 60000);
        IP_MINUTE_TIMESTAMPS[clientIp] = ipHistory;

        const isGlobalLimit = DAILY_COUNTERS.global >= GLOBAL_DAILY_LIMIT;
        const isUserLimit = (DAILY_COUNTERS.users[userId] || 0) >= USER_DAILY_LIMIT;
        const isIpDailyLimit = (DAILY_COUNTERS.ips[clientIp] || 0) >= IP_DAILY_LIMIT;
        const isIpMinuteLimit = ipHistory.length >= IP_MINUTE_LIMIT;

        if (isGlobalLimit) {
            if (cachedTheme) {
                delete ACTIVE_GENERATIONS[roomId];
                return res.json({ success: true, themeId: cachedTheme.id, words: getFallbackWords(), source: 'cache_fallback' });
            }
            delete ACTIVE_GENERATIONS[roomId];
            return res.status(429).json({
                error: 'global_quota_exhausted',
                message: '오늘의 무료 AI 주제 생성량이 모두 소진되었어요. (매일 00시 초기화)\n아래 추천 테마로 바로 시작하거나 빙고 칸을 직접 채워보세요.',
                fallbackThemes: await safeGetFallbackThemes()
            });
        }

        if (isUserLimit || isIpDailyLimit || isIpMinuteLimit) {
            if (cachedTheme) {
                delete ACTIVE_GENERATIONS[roomId];
                return res.json({ success: true, themeId: cachedTheme.id, words: getFallbackWords(), source: 'cache_fallback' });
            }
            let limitMsg = "잠시 요청이 몰려 있어요. 약 1분 뒤 다시 시도하거나 아래 테마로 바로 시작하세요.";
            if (isUserLimit || isIpDailyLimit) {
                limitMsg = "오늘의 무료 AI 생성 한도에 도달했어요. 아래 기본 테마로 바로 시작하거나 직접 채워보세요.";
            }
            delete ACTIVE_GENERATIONS[roomId];
            return res.status(429).json({
                error: 'rate_limit',
                message: limitMsg,
                fallbackThemes: await safeGetFallbackThemes()
            });
        }

        // 유저/IP 요청 카운터 기록 (전역 한도는 실제 API 호출 시점에만 차감)
        DAILY_COUNTERS.users[userId] = (DAILY_COUNTERS.users[userId] || 0) + 1;
        DAILY_COUNTERS.ips[clientIp] = (DAILY_COUNTERS.ips[clientIp] || 0) + 1;
        ipHistory.push(now);

        // 3. 동일 주제 동시 요청 병합 (In-Flight Coalescing)
        const topicKey = title.toLowerCase();
        reportProgress(isExpired ? "최신 단어로 갱신 중..." : "주제 관련 단어를 찾고 있습니다...", 28);

        let aiPromise = IN_FLIGHT_TOPICS[topicKey];
        const isLeader = !aiPromise;
        if (isLeader) {
            aiPromise = geminiService.generateBingoWords(
                title,
                (step, pct) => {
                    reportProgress(step, pct);
                },
                () => {
                    resetCountersIfNewDay();
                    if (DAILY_COUNTERS.global >= GLOBAL_DAILY_LIMIT) {
                        return false;
                    }
                    DAILY_COUNTERS.global += 1;
                    return true;
                }
            ).finally(() => {
                delete IN_FLIGHT_TOPICS[topicKey];
            });
            IN_FLIGHT_TOPICS[topicKey] = aiPromise;
        }

        let aiResult;
        try {
            aiResult = await aiPromise;
        } catch (callErr) {
            console.error('[Gemini Call Error]', callErr.message);
            aiResult = { status: 'error', reason: 'api_error', httpStatus: 503, message: 'AI 서버 연결 중 오류가 발생했습니다.' };
        }

        // 4. 실패 분기 (invalid_topic vs too_narrow vs api_error)
        if (aiResult.status === "error" || !aiResult.words || aiResult.words.length < 25) {
            if (cachedTheme && aiResult.reason === 'api_error') {
                reportProgress("갱신 지연으로 기존 단어 목록으로 시작합니다.", 100);
                delete ACTIVE_GENERATIONS[roomId];
                return res.json({ success: true, themeId: cachedTheme.id, words: getFallbackWords(), source: 'cache_fallback' });
            }

            const reason = aiResult.reason || 'api_error';
            const httpStatus = (reason === 'invalid_topic' || reason === 'too_narrow')
                ? 400
                : (reason === 'global_quota_exhausted' ? 429 : (aiResult.httpStatus || 503));
            reportProgress(aiResult.message || "단어를 생성하지 못했습니다.", 0);
            delete ACTIVE_GENERATIONS[roomId];

            return res.status(httpStatus).json({
                error: reason,
                message: aiResult.message || '단어 생성에 실패했습니다.',
                fallbackThemes: reason === 'invalid_topic' ? [] : await safeGetFallbackThemes()
            });
        }

        reportProgress("단어판 배치 준비 중...", 90);

        // 5. DB 저장 또는 갱신
        let themeId;
        if (cachedTheme) {
            await ThemeModel.updateThemeWords(cachedTheme.id, aiResult.words);
            themeId = cachedTheme.id;
        } else {
            // 병합 요청 중 이미 다른 요청이 저장했을 수 있어 재확인
            const recheck = await ThemeModel.getThemeByTitle(title);
            if (recheck) {
                themeId = recheck.id;
            } else {
                themeId = await ThemeModel.createTheme(userId, title, aiResult.words, 'System-GeminiAI');
            }
        }

        const finalNow = Date.now();
        if (roomId) AI_COOLDOWN_MAP.rooms[roomId] = finalNow;
        if (userId) AI_COOLDOWN_MAP.users[userId] = finalNow;

        if (isCanceled()) {
            if (roomId && ACTIVE_GENERATIONS[roomId]?.token === generationToken) {
                delete ACTIVE_GENERATIONS[roomId];
            }
            return res.status(499).json({ error: 'canceled', message: '단어 생성이 취소되었습니다.' });
        }

        reportProgress("완료! 빙고판으로 이동합니다.", 100, { words: aiResult.words });
        if (roomId && ACTIVE_GENERATIONS[roomId]?.token === generationToken) {
            delete ACTIVE_GENERATIONS[roomId];
        }
        return res.json({ success: true, themeId, words: aiResult.words, source: isExpired ? 'ai_refreshed' : 'ai' });

    } catch (err) {
        console.error(err);
        if (roomId && ACTIVE_GENERATIONS[roomId]?.token === generationToken) {
            delete ACTIVE_GENERATIONS[roomId];
        }
        return res.status(500).json({
            error: 'api_error',
            message: '단어 생성 중 일시적인 오류가 발생했습니다.',
            fallbackThemes: await safeGetFallbackThemes()
        });
    } finally {
        delete ACTIVE_USER_GENERATIONS[userId];
    }
};

exports.deleteTheme = async (req, res) => {
    const userId = req.query.userId;
    const themeId = req.params.id;

    try {
        const theme = await ThemeModel.getThemeById(themeId);
        if (!theme) return res.status(404).json({ error: '테마가 존재하지 않습니다.' });
        if (theme.creator === 'System') return res.status(403).json({ error: '기본 테마는 삭제할 수 없습니다!' });

        const affected = await ThemeModel.deleteTheme(themeId, userId);
        if (affected > 0) res.json({ success: true });
        else res.status(403).json({ error: '삭제 권한이 없거나 이미 삭제됨' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: '삭제 실패' });
    }
};

exports.cancelRoomGeneration = (roomId) => {
    if (roomId && ACTIVE_GENERATIONS[roomId]) {
        ACTIVE_GENERATIONS[roomId].canceled = true;
    }
};

exports.getThemeTtlMs = getThemeTtlMs;
exports.DAILY_COUNTERS = DAILY_COUNTERS;
exports.GLOBAL_DAILY_LIMIT = GLOBAL_DAILY_LIMIT;
exports.resetCountersIfNewDay = resetCountersIfNewDay;
