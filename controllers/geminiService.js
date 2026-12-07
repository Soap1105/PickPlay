const { GoogleGenerativeAI } = require("@google/generative-ai");

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// 4단 모델 폴백 체인 (정확도·검색 연동 > 안정성·무료 가용성 순)
const MODEL_CHAIN = [
    { model: "gemini-2.5-flash", useSearch: true, timeoutMs: 30000, label: "기본 AI(검색 연동)" },
    { model: "gemini-3-flash-preview", useSearch: false, timeoutMs: 22000, label: "보조 AI(3세대)" },
    { model: "gemini-3.5-flash-lite", useSearch: false, timeoutMs: 22000, label: "경량 AI(3.5)" },
    { model: "gemini-2.5-flash-lite", useSearch: false, timeoutMs: 22000, label: "안정 백업 AI" }
];

/**
 * 한국 표준시(KST) 기준 현재 날짜 문자열(YYYY년 MM월 DD일)을 반환한다.
 */
function getKstDateString() {
    const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
    const y = kst.getUTCFullYear();
    const m = String(kst.getUTCMonth() + 1).padStart(2, '0');
    const d = String(kst.getUTCDate()).padStart(2, '0');
    return `${y}년 ${m}월 ${d}일`;
}

function withTimeout(promise, ms, label) {
    let timer;
    const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => {
            const err = new Error(`${label} 응답 시간 초과 (${Math.round(ms / 1000)}초)`);
            err.status = 504;
            reject(err);
        }, ms);
    });
    return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

function buildPrompt(topic, todayStr, useSearch) {
    const modeNote = useSearch ? "" : " (오프라인 일반 모드)";
    return `
너는 빙고 게임을 위해 정확하고 일관된 단어 목록을 생성하는 전문가 AI야.${modeNote}
기준 날짜: ${todayStr} (한국 시간 기준)
주제: "${topic}"

### [입력 검증 - 최우선 거부 규칙]
주제가 다음 중 하나에 해당하면 어떤 단어도 만들지 말고 즉시 invalid_topic 오류를 반환해:
- 한글 자음(ㄱ~ㅎ) 또는 모음 하나/조합만으로 이루어진 경우 (예: "ㅋ", "ㄷㄱ", "ㅠㅠ")
- 알파벳 단일 문자 또는 의미 없는 문자열 (예: "a", "ABC", "asdf")
- 맥락 파악이 불가능한 무작위 문자/기호 입력
- 단순 인사말·감탄사·대화체·테스트성 입력처럼 명확한 고유 카테고리/집합을 이루지 않는 일반 단어 (예: "안녕", "하이", "반가워", "뭐하지", "아무거나", "테스트"). 이런 입력을 억지로 '인사말 모음'이나 '해당 단어가 들어간 노래/작품'으로 끼워 맞추지 마.

### [필수 지침 - 원칙의 우선순위]
1. 제1원칙 (실존성·정확성): 반드시 주제 "${topic}"에 정확히 부합하는 실존 고유 명칭만 사용해. 개수를 채우려고 없는 단어를 지어내는 것은 절대 금지야.
2. 제2원칙 (시의성 및 기준일 검증):
   - 주제에 "현역", "현재", "최신", "올해", "요즘" 등 현재 시점 조건이 포함된 경우, 반드시 기준 날짜(${todayStr}) 시점의 최신 정보를 기준으로 검증해. 은퇴·이적·방출·해체·종영·단종된 과거 대상은 제외해.
   - 반대로 "2024년", "90년대"처럼 과거 시점이 명시된 경우, 반드시 그 당시 기준으로 작성해.
3. 제3원칙 (수량 및 속도): 실존하는 단어를 최소 30개에서 최대 45개 범위로 추출해. 확실한 단어 35개 전후를 확보했다면 더 늘리지 말고 즉시 반환해. 실존 대상 자체가 25개 미만인 극소 주제만 too_narrow 오류를 반환해.
4. 제4원칙 (대중성 우선): 대중에게 가장 친숙하고 인지도 높은 대표 대상부터 우선 추출해.

### [카테고리별 규칙]
- 인물/캐릭터: 관계 묘사("X의 동생" 등) 금지, 표준 이름/활동명만 사용.
- 미디어(노래·영화·작품): 부가 설명(가수, 연도, 괄호 부제 등) 빼고 순수 제목만 추출.
- 제품/브랜드: 상위 분류명("라면") 대신 구체적 상품명("신라면") 추출.

### [금지 대상 및 품질 규칙]
- 등급(SSR, 3성 등), 시스템 메뉴(공지, 픽업), 광고 문구, 주제명 그 자체는 제외.
- 동일하거나 의미상 중복되는 단어 금지 (예: "나루토"와 "우즈마키 나루토" 동시 포함 금지).
- 각 단어는 최대 12글자 이내여야 하며, 12글자를 넘으면 억지로 자르지 말고 목록에서 제외해.

### [출력 형식 - JSON만 출력, 다른 텍스트 절대 금지]
성공: { "status": "success", "words": ["단어1", "단어2", ...] }
입력 거부: { "status": "error", "reason": "invalid_topic", "message": "'${topic}'은(는) 주제를 파악하기 어려운 입력입니다. 구체적인 주제를 입력해 주세요." }
범위 부족: { "status": "error", "reason": "too_narrow", "message": "'${topic}'은(는) 빙고판 25칸을 채울 만큼 충분한 대상을 찾기 어렵습니다. 조금 더 넓은 주제를 입력해 주세요." }
`;
}

function extractJsonObject(rawText) {
    const cleaned = String(rawText || '').replace(/```json/gi, '').replace(/```/g, '').trim();
    const startIdx = cleaned.indexOf('{');
    if (startIdx === -1) throw new Error("No JSON found in response");

    let depth = 0;
    let endIdx = -1;
    for (let i = startIdx; i < cleaned.length; i++) {
        if (cleaned[i] === '{') depth++;
        else if (cleaned[i] === '}') {
            depth--;
            if (depth === 0) { endIdx = i; break; }
        }
    }
    if (endIdx === -1) throw new Error("Malformed JSON: no closing brace");
    return JSON.parse(cleaned.substring(startIdx, endIdx + 1));
}

function sanitizeGeneratedWords(words, topic) {
    if (!Array.isArray(words)) return [];
    const topicNorm = String(topic || '').trim().toLowerCase();
    const seen = new Set();
    const result = [];
    for (const raw of words) {
        if (typeof raw !== 'string') continue;
        const w = raw.replace(/[\r\n\t]+/g, ' ').trim();
        if (!w || w.length > 12) continue;
        const key = w.toLowerCase();
        if (key === topicNorm || seen.has(key)) continue;
        seen.add(key);
        result.push(w);
        if (result.length >= 50) break;
    }
    return result;
}

function countStreamedWords(fullText) {
    const match = /"words"\s*:\s*\[/i.exec(fullText);
    if (!match) return 0;
    let slice = fullText.slice(match.index + match[0].length);
    const closeIdx = slice.indexOf(']');
    if (closeIdx !== -1) slice = slice.slice(0, closeIdx);
    const tokens = slice.match(/"(?:\\.|[^"\\])*"/g);
    return tokens ? tokens.length : 0;
}

async function readModelResponseText(model, prompt, onProgress) {
    if (typeof model.generateContentStream !== 'function') {
        const result = await model.generateContent(prompt);
        return result.response.text();
    }

    const streamResult = await model.generateContentStream(prompt);
    let fullText = '';
    let lastEmitTs = 0;
    let lastWordCount = -1;

    for await (const chunk of streamResult.stream) {
        const chunkText = typeof chunk.text === 'function' ? chunk.text() : '';
        if (!chunkText) continue;
        fullText += chunkText;

        if (typeof onProgress === 'function') {
            const now = Date.now();
            const wordCount = countStreamedWords(fullText);
            if (wordCount > lastWordCount && (now - lastEmitTs >= 250 || lastWordCount < 0)) {
                lastWordCount = wordCount;
                lastEmitTs = now;
                if (wordCount > 0) {
                    const pct = Math.min(86, 35 + Math.round((Math.min(wordCount, 35) / 35) * 51));
                    onProgress(`AI가 단어를 생성하고 있습니다... (${wordCount}개 확인)`, pct);
                } else if (fullText.trim().length > 0) {
                    onProgress("AI가 주제에 맞는 단어를 선별하고 있습니다...", 35);
                }
            }
        }
    }

    if (!fullText && streamResult.response) {
        const finalResp = await streamResult.response;
        fullText = finalResp && typeof finalResp.text === 'function' ? finalResp.text() : '';
    }
    return fullText;
}

async function callSingleModel(cfg, topic, todayStr, onProgress = null) {
    const modelOptions = { model: cfg.model };
    if (cfg.useSearch) {
        modelOptions.tools = [{ googleSearch: {} }];
    } else {
        modelOptions.generationConfig = { responseMimeType: "application/json" };
    }
    const model = genAI.getGenerativeModel(modelOptions);
    const prompt = buildPrompt(topic, todayStr, cfg.useSearch);
    const rawText = await withTimeout(readModelResponseText(model, prompt, onProgress), cfg.timeoutMs, cfg.label);
    const parsed = extractJsonObject(rawText);

    if (parsed.status === "error") {
        const reason = parsed.reason === "invalid_topic" ? "invalid_topic" : "too_narrow";
        return {
            status: "error",
            reason,
            message: parsed.message || `'${topic}' 주제에서 충분한 단어를 찾을 수 없습니다.`
        };
    }

    if (parsed.status === "success") {
        const cleanWords = sanitizeGeneratedWords(parsed.words, topic);
        if (cleanWords.length >= 25) {
            return { status: "success", words: cleanWords, modelUsed: cfg.model };
        }
        return {
            status: "error",
            reason: "too_narrow",
            message: `'${topic}' 주제에서 빙고판 25칸을 채울 만큼 유효한 단어를 찾지 못했습니다.`
        };
    }

    throw new Error("Unexpected JSON schema from Gemini");
}

const geminiService = {
    async generateBingoWords(topic, onProgress = null, onApiCall = null) {
        const todayStr = getKstDateString();
        let lastError = null;

        for (let i = 0; i < MODEL_CHAIN.length; i++) {
            const cfg = MODEL_CHAIN[i];
            if (typeof onApiCall === 'function' && onApiCall(cfg) === false) {
                return {
                    status: "error",
                    reason: "global_quota_exhausted",
                    httpStatus: 429,
                    message: "오늘의 무료 AI 주제 생성량이 모두 소진되었어요. (매일 00시 초기화)\n아래 추천 테마로 바로 시작하거나 빙고 칸을 직접 채워보세요."
                };
            }
            if (typeof onProgress === 'function') {
                if (i === 0) onProgress("주제 관련 최신 단어를 찾고 있습니다...", 32);
                else onProgress(`${cfg.label}로 다시 시도하고 있습니다...`, 35 + i * 15);
            }

            try {
                const res = await callSingleModel(cfg, topic, todayStr, onProgress);
                // 입력 거부(invalid_topic) 또는 범위 부족(too_narrow)은 입력 문제이므로 즉시 반환
                if (res.status === "error" && (res.reason === "invalid_topic" || res.reason === "too_narrow")) {
                    return res;
                }
                if (res.status === "success") {
                    return res;
                }
            } catch (err) {
                lastError = err;
                console.warn(`[Gemini Fallback ${i + 1}/${MODEL_CHAIN.length}] ${cfg.model} 실패:`, err.status || '', err.message);
            }
        }

        const status = lastError && lastError.status;
        let msg = "AI 서버가 잠시 혼잡해 단어를 가져오지 못했습니다.";
        if (status === 429) msg = "무료 AI 호출 한도를 초과해 단어를 불러오지 못했습니다.";
        else if (status === 504) msg = "AI 응답 시간이 초과되어 단어 생성이 중단되었습니다.";

        return {
            status: "error",
            reason: "api_error",
            httpStatus: status || 503,
            message: msg
        };
    }
};

module.exports = geminiService;
module.exports.getKstDateString = getKstDateString;
module.exports.sanitizeGeneratedWords = sanitizeGeneratedWords;
module.exports.MODEL_CHAIN = MODEL_CHAIN;
