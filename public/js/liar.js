// liar.js (Spatial Split-Screen Overhaul - Dual Mode waiting/playing)
(function () {
    // common.js에서 생성된 전역 변수(window.socket, window.myName, window.roomId)를 활용합니다.

    const setupArea = document.querySelector('#liar-container .setup-area');
    const waitingArea = document.querySelector('#liar-container .waiting-area');
    const playerUI = document.querySelector('#liar-container .player-ui');
    const openSettingsBtn = document.getElementById('open-settings-liar');
    const startGameBtn = document.getElementById('start-game-liar');

    let amIHost = false;
    let currentUsers = [];
    let liarGameStarted = false; // 실제 게임 진행 중인지 여부

    let lastRoleData = null; // F5 새로고침 및 보드 재렌더링 시 내 3D 카드 영구 보존용
    window.liarVotes = {};
    window.gameScores = {};
    window.winTarget = 3;
    let lastLiarSettings = { winTarget: 3, descRounds: 2, selectedCategories: [] };
    let mySubmittedDescs = [];
    let allPlayersDescs = {};
    let currentMaxLaps = 2;
    let isTurnPhaseActive = false;
    let isRoleHeaderMasked = false;
    let isDealingCards = false; // 카드 딜링 전 조기 노출 방지 잠금 플래그
    let phaseAnimTimeout = null;
    let liarSpeechTimingsMap = {};
    let liarConfirmedSet = new Set();
    let isShowdownAnimating = false;
    let isShowdownDone = false;
    let showdownTimers = [];
    let dealSoundTimers = [];
    let showdownVotersForTarget = {};
    let showdownInspectedId = null;
    let liarShowdownAudioCtx = null;
    let liarVictoryTimer = null;

    function clearLiarVictoryOverlay() {
        if (liarVictoryTimer) {
            clearTimeout(liarVictoryTimer);
            liarVictoryTimer = null;
        }
        const existing = document.getElementById('liar-victory-overlay');
        if (existing) existing.remove();
    }

    function playLiarVictoryNewspaper(result, winnerObj, onDone) {
        clearLiarVictoryOverlay();
        if (!winnerObj) {
            if (typeof onDone === 'function') onDone();
            return;
        }

        const esc = window.escapeHtml || (s => String(s || ''));
        const winnerName = esc(winnerObj.name || '우승자');
        const winnerStat = (result.stats || []).find(s => s.id === winnerObj.id);
        const winnerScore = winnerStat && typeof winnerStat.score === 'number'
            ? winnerStat.score
            : (window.winTarget || 3);
        const roundCount = Array.isArray(result.history) && result.history.length > 0
            ? result.history.length
            : winnerScore;
        const liarName = esc(result.liarName || '미상');
        const word = esc(result.word || '비공개');
        const isLiarVictory = (result.liarId && winnerObj.id === result.liarId) || Boolean(result.liarWon);

        const headlineText = isLiarVictory
            ? `완벽한 속임수! ‘${winnerName}’, 모두의 눈을 속이고 최종 우승!`
            : `거짓말 간파! ‘${winnerName}’, ${roundCount}라운드 심리전 끝 최종 우승!`;
        const subheadText = isLiarVictory
            ? `치밀한 위장 끝 최종 ${winnerScore}승 달성`
            : `치열한 심문 끝 최종 ${winnerScore}승 선취`;
        const lead1 = isLiarVictory
            ? `제시어 ‘${word}’를 둘러싼 ${roundCount}라운드의 팽팽한 거짓말 공방 끝에 ${winnerName} 님이 최종 승자로 기록됐다.`
            : `${roundCount}라운드에 걸친 수사본부 심리전 끝에 ${winnerName} 님이 목표 ${winnerScore}승에 가장 먼저 도달하며 사건을 종결지었다.`;
        const lead2 = isLiarVictory
            ? `마지막까지 정체를 감춘 치밀한 블러핑과 흔들림 없는 진술이 승부를 갈랐다.`
            : `마지막 라운드 제시어 ‘${word}’ 공방에서 라이어(${liarName})의 거짓말을 꿰뚫어보며 완벽한 판정을 이끌어냈다.`;
        const captionText = `▲ ${winnerScore}승을 달성하며 최종 우승을 확정지은 ${winnerName}`;
        const mascotSvg = window.buildMascotSvg
            ? window.buildMascotSvg(winnerObj.color || '#FC944D', winnerObj.costume || [])
            : '';

        const overlay = document.createElement('div');
        overlay.id = 'liar-victory-overlay';
        overlay.innerHTML = `
            <div class="liar-np-flash"></div>
            <article class="liar-np-sheet">
                <div class="liar-np-masthead">
                    <span class="liar-np-title">THE PICKPLAY TIMES</span>
                    <span class="liar-np-extra-badge">긴급 호외</span>
                </div>
                <div class="liar-np-meta-bar">
                    <span>SPECIAL EDITION · VOL. 2026</span>
                    <span>PICKPLAY 수사본부 발행</span>
                    <span>FINAL VERDICT</span>
                </div>
                <h2 class="liar-np-headline">${headlineText}</h2>
                <div class="liar-np-columns">
                    <div class="liar-np-photo-col">
                        <div class="liar-np-photo-frame">${mascotSvg}</div>
                        <div class="liar-np-caption">${captionText}</div>
                    </div>
                    <div class="liar-np-main-article">
                        <h3 class="liar-np-subhead">${subheadText}</h3>
                        <p class="liar-np-lead">${lead1}</p>
                        <p class="liar-np-lead">${lead2}</p>
                    </div>
                    <div class="liar-np-side-col">
                        <div class="liar-np-side-box">
                            <h4>사건 기록 요약</h4>
                            <p>최종 승수: ${winnerScore}승<br>총 진행: ${roundCount}라운드<br>마지막 라이어: ${liarName}</p>
                        </div>
                        <div class="liar-np-side-box">
                            <h4>수사본부 브리핑</h4>
                            <p>잠시 후 전체 상세 성적표가 공개됩니다.</p>
                        </div>
                    </div>
                </div>
                <div class="liar-np-stamp">CASE CLOSED</div>
            </article>
        `;
        document.body.appendChild(overlay);

        liarVictoryTimer = setTimeout(() => {
            clearLiarVictoryOverlay();
            if (typeof onDone === 'function') onDone();
        }, 2800);
    }

    function getShowdownAudioCtx() {
        const sm = window.soundManager;
        if (sm && sm.isMuted) return null;
        if (!liarShowdownAudioCtx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (AC) liarShowdownAudioCtx = new AC();
        }
        if (liarShowdownAudioCtx && liarShowdownAudioCtx.state === 'suspended') {
            liarShowdownAudioCtx.resume().catch(() => {});
        }
        return liarShowdownAudioCtx;
    }

    function playShowdownTone(freqStart, freqEnd, dur, type = 'triangle', baseVol = 0.2) {
        const ctx = getShowdownAudioCtx();
        if (!ctx) return;
        const sm = window.soundManager;
        const scale = sm && typeof sm.sfxVolume === 'number' ? Math.min(1, sm.sfxVolume / 0.5) : 1;
        const vol = Math.max(0.01, baseVol * scale);
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freqStart, now);
        osc.frequency.exponentialRampToValueAtTime(Math.max(25, freqEnd), now + dur);
        gain.gain.setValueAtTime(vol, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + dur + 0.01);
    }

    function playShowdownChipImpact(leaderMax) {
        const pitch = 380 * Math.pow(1.06, leaderMax);
        playShowdownTone(pitch, pitch * 0.44, 0.075, 'triangle', 0.22);
        if (leaderMax >= 3) {
            const hbVol = Math.min(0.18 + (leaderMax - 3) * 0.06, 0.42);
            showdownTimers.push(setTimeout(() => {
                if (isShowdownAnimating) playShowdownTone(Math.max(55, 88 - leaderMax * 3), 38, 0.15, 'sine', hbVol);
            }, 65));
        }
    }

    function playShowdownStampImpact() {
        playShowdownTone(150, 36, 0.26, 'sine', 0.48);
    }

    function cleanupShowdownAnimation() {
        isShowdownAnimating = false;
        isShowdownDone = false;
        showdownInspectedId = null;
        showdownVotersForTarget = {};
        showdownTimers.forEach(t => clearTimeout(t));
        showdownTimers = [];
        dealSoundTimers.forEach(t => clearTimeout(t));
        dealSoundTimers = [];
        document.querySelectorAll('.liar-flying-chip, .liar-verdict-stamp, .liar-board-tie-stamp, .liar-identity-reveal-tag, .liar-arrest-reveal-overlay').forEach(el => el.remove());
        const grid = document.getElementById('liar-table-grid');
        if (grid) grid.classList.remove('liar-board-shake');
        const boardLayer = document.getElementById('liar-phase-board-layer');
        if (boardLayer) boardLayer.classList.remove('is-showdown-active');
        document.querySelectorAll('.dossier-card').forEach(c => {
            c.classList.remove(
                'tally-weight-1', 'tally-weight-2', 'tally-weight-3', 'tally-weight-4', 'tally-weight-5',
                'is-tally-dimmed', 'is-tally-winner', 'is-tally-tied', 'is-tally-inspected', 'is-tally-voter-highlight'
            );
        });
    }

    function formatLapTimeText(sec, lap) {
        if (sec === undefined || sec === null) return '미진술';
        const prefix = (currentMaxLaps || 2) > 1 ? `${lap}차 ` : '';
        return `${prefix}${sec}초`;
    }

    const LIAR_PHASE_CONFIG = {
        role: {
            badge: 'PHASE 1',
            title: '기밀 역할 확인',
            color: '#8C6B4E'
        },
        turn1: {
            badge: 'ROUND 1',
            title: '첫 번째 진술',
            color: '#C25918'
        },
        turn2: {
            badge: 'ROUND 2',
            title: '두 번째 진술',
            color: '#C25918'
        },
        voting: {
            badge: 'VOTE',
            title: '용의자 지목',
            color: '#A8201A'
        },
        final_guess: {
            badge: 'FINAL GUESS',
            title: '라이어 최후의 변론',
            color: '#A8201A'
        }
    };

    let phaseDelayTimeout = null;

    function stopLiarPhaseBanner() {
        if (phaseDelayTimeout) {
            clearTimeout(phaseDelayTimeout);
            phaseDelayTimeout = null;
        }
        if (phaseAnimTimeout) {
            clearTimeout(phaseAnimTimeout);
            phaseAnimTimeout = null;
        }
        const overlay = document.getElementById('liar-phase-overlay');
        if (overlay) overlay.classList.remove('is-active');
    }

    function playLiarPhaseBanner(phaseKey, durationMs = 1500) {
        const cfg = LIAR_PHASE_CONFIG[phaseKey];
        if (!cfg) return;

        const overlay = document.getElementById('liar-phase-overlay');
        const content = document.getElementById('liar-diag-content');
        const badge = document.getElementById('liar-strip-badge');
        const title = document.getElementById('liar-strip-title');
        if (!overlay || !content || !badge || !title) return;

        if (phaseAnimTimeout) {
            clearTimeout(phaseAnimTimeout);
            phaseAnimTimeout = null;
        }

        content.style.setProperty('--phase-accent', cfg.color);
        badge.textContent = cfg.badge;
        title.textContent = cfg.title;

        overlay.classList.remove('is-active');
        void overlay.offsetWidth; // DOM reflow
        overlay.classList.add('is-active');

        phaseAnimTimeout = setTimeout(() => {
            overlay.classList.remove('is-active');
            phaseAnimTimeout = null;
        }, durationMs);
    }

    function formatSlotSpeechBubbleHtml(descs, maxLaps) {
        if (!Array.isArray(descs) || descs.length === 0) return '';
        const esc = window.escapeHtml || (s => s);
        const rows = descs.map((d, idx) => {
            if (maxLaps <= 1) {
                // 1바퀴 모드: 1차 라벨 아예 제거하고 담백한 단일 텍스트 출력
                return `
                    <div class="liar-speech-row-item single-turn">
                        <span class="liar-s-text">${esc(d)}</span>
                    </div>
                `;
            }
            // 2바퀴 모드: 심플 넘버링 배지 (1, 2)
            const turnClass = idx === 0 ? 'turn-1' : 'turn-2';
            return `
                <div class="liar-speech-row-item ${turnClass}">
                    <span class="liar-s-idx">${idx + 1}</span>
                    <span class="liar-s-text">${esc(d)}</span>
                </div>
            `;
        }).join('');
        return `
            <div class="liar-speech-bubble-wrap">
                <div class="liar-speech-bubble-caret"></div>
                <div class="liar-speech-container">${rows}</div>
            </div>
        `;
    }

    // --- 플레이어 일체형 캐릭터 카드 HTML 생성 헬퍼 (내 카드 / 타인 카드 완벽 동일 규격) ---
    function buildPlayerCardFaceHtml(user) {
        const esc = window.escapeHtml || (s => s);
        const myScore = window.gameScores ? (window.gameScores[user.id] || 0) : 0;
        const target = window.winTarget || 3;
        let dotsHtml = '<div class="liar-pcard-dots">';
        for (let i = 0; i < target; i++) {
            dotsHtml += `<span class="liar-pcard-dot ${i < myScore ? 'filled' : ''}"></span>`;
        }
        dotsHtml += '</div>';

        const userColor = user.color || '#FC944D';
        const mascotHtml = window.buildMascotSvg ? window.buildMascotSvg(userColor, user.costume || []) : (user.avatar || '😀');
        const safeUserName = esc(user.name || '익명');
        const isHostUser = user.isHost || false;
        const crownHtml = isHostUser ? '<span class="liar-pcard-crown">👑</span>' : '';

        const hasVoted = window.liarVotes && !!window.liarVotes[user.id];
        const voteCheckHtml = `<div class="liar-pcard-vote-check ${hasVoted ? 'is-voted' : ''}" id="liar-vote-check-${user.id}"><i class="fas fa-check"></i></div>`;

        return `
            <div class="liar-pcard-frame">
                <div class="liar-pcard-top">
                    ${dotsHtml}
                    ${voteCheckHtml}
                </div>
                <div class="liar-pcard-portrait">
                    <div class="liar-pcard-mascot">${mascotHtml}</div>
                </div>
                <div class="liar-pcard-nameplate">
                    ${crownHtml}<span class="liar-pcard-name">${safeUserName}</span>
                </div>
            </div>
        `;
    }

    // --- 스타일 C: 수사 서류철 카드 앞/뒷면 및 Peek 오버레이 렌더러 ---
    function buildStyleCDossierCardHtml(data, user) {
        const esc = window.escapeHtml || (s => s);
        const userColor = user.color || '#FC944D';
        const mascotHtml = window.buildMascotSvg ? window.buildMascotSvg(userColor, user.costume || []) : (user.avatar || '🕵️');
        const safeUserName = esc(user.name || window.myName || '나');

        const isWordMode = (data.subMode === 'word');
        let roleTitle = '시민 (수사관)';
        let roleClass = 'citizen';
        let wordText = esc(data.word || '비공개');
        let wordClass = 'citizen-blue';

        if (isWordMode) {
            roleTitle = '워드 모드';
            roleClass = 'citizen';
            wordText = esc(data.word || '비공개');
        } else if (data.isLiar) {
            roleTitle = '라이어 (용의자)';
            roleClass = 'liar';
            wordText = '??? (제시어 모름)';
            wordClass = 'liar-red';
        }

        const categoryText = esc(data.category || '비공개');

        return `
            <div class="liar-dossier-flipper" id="liar-my-dossier-flipper">
                <div class="liar-dossier-inner">
                    <!-- 뒷면 (모든 플레이어 100% 동일 표지) -->
                    <div class="liar-card-face liar-face-back">
                        <div class="liar-back-tab">NO.01 ${safeUserName}</div>
                        <div class="liar-back-header">
                            <span class="liar-back-title">CASE #2026-LIAR</span>
                            <span style="font-size: 0.65rem; font-weight: 900; color: #5a3d28;">CONFIDENTIAL</span>
                        </div>
                        <div class="liar-back-seal-box">
                            <div class="liar-seal-circle">
                                <i class="fas fa-shield-cat"></i>
                                <span>POLICE DEPT</span>
                                <span>VERIFIED</span>
                            </div>
                            <div class="liar-hold-prompt">
                                <i class="fas fa-fingerprint"></i> 길게 눌러 기밀 서류 열람
                            </div>
                        </div>
                        <div class="liar-back-footer">
                            <span>PICKPLAY SPECIAL UNIT</span>
                            <span>TOP SECRET</span>
                        </div>
                    </div>

                    <!-- 앞면 (A 수사 서류철 + C 큰 머그샷 + 순백 폴라로이드) -->
                    <div class="liar-card-face liar-face-front">
                        <div class="liar-front-bar">
                            <span class="liar-front-id">FILE #2026-LIAR</span>
                            <span class="liar-front-tape">TOP SECRET</span>
                        </div>
                        <div class="liar-role-stamp-area">
                            <span class="liar-role-stamp ${roleClass}">${roleTitle}</span>
                        </div>
                        <div class="liar-photo-polaroid">
                            <div class="liar-photo-pin"></div>
                            <div class="liar-mugshot-stage">
                                <div class="liar-mugshot-ruler">
                                    <span>180</span>
                                    <span>160</span>
                                    <span>140</span>
                                    <span>120</span>
                                </div>
                                ${mascotHtml}
                                <div class="liar-photo-shadow"></div>
                            </div>
                            <div class="liar-photo-caption">EVIDENCE PHOTO</div>
                        </div>
                        <div class="liar-intel-panel">
                            <div class="liar-cat-label">카테고리: ${categoryText}</div>
                            <div class="liar-keyword-text ${wordClass}">${wordText}</div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    // 전역 Peek 모달 띄우기 (손을 떼면 즉시 닫힘)
    window.showLiarPeekOverlay = function (show) {
        let overlay = document.getElementById('liar-peek-modal-overlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'liar-peek-modal-overlay';
            overlay.className = 'liar-peek-overlay';
            document.body.appendChild(overlay);
        }
        if (show && lastRoleData) {
            const meUser = (currentUsers || []).find(u => u.id === (window.socket && window.socket.id)) || { name: window.myName || '나' };
            const cardHtml = buildStyleCDossierCardHtml(lastRoleData, meUser);
            overlay.innerHTML = `
                <div style="transform: scale(0.95); pointer-events: none;">
                    ${cardHtml}
                </div>
            `;
            const innerFlipper = overlay.querySelector('.liar-dossier-flipper');
            if (innerFlipper) innerFlipper.classList.add('is-flipped');
            overlay.classList.add('active');
        } else {
            overlay.classList.remove('active');
            overlay.innerHTML = '';
        }
    };

    // --- 내 통합 마스코트·역할 플립 카드 및 발언창 일원화 렌더러 ---
    function renderMyRoleCard(data, autoFlipped = false) {
        if (!data || isDealingCards) return;
        const mySlotId = (window.socket && window.socket.id) ? window.socket.id : null;
        if (!mySlotId) return;

        const slotContent = document.getElementById(`liar-slot-content-${mySlotId}`);
        const avatarWrap = document.querySelector(`#liar-slot-${mySlotId} .liar-slot-avatar-wrapper`);
        const meUser = (currentUsers || []).find(u => u.id === mySlotId) || { id: mySlotId, name: window.myName || '나' };

        // 턴 진행 중(인게임)일 때는 내 자리에 미니 서류철과 [확인] 버튼 배치
        if (avatarWrap) {
            const mascotHtml = window.buildMascotSvg ? window.buildMascotSvg(meUser.color || '#FC944D', meUser.costume || []) : (meUser.avatar || '🕵️');
            avatarWrap.innerHTML = `
                <div class="liar-mini-avatar-stage">
                    ${mascotHtml}
                </div>
            `;
        }

        // 하단 말풍선 또는 발언 내용 유지
        if (slotContent) {
            if (mySubmittedDescs && mySubmittedDescs.length > 0) {
                slotContent.innerHTML = formatSlotSpeechBubbleHtml(mySubmittedDescs, currentMaxLaps);
            } else {
                slotContent.innerHTML = '';
            }
        }
    }

    // --- 어몽어스 스타일 플레이어 슬롯 및 신규 수사 서류철 투표 칩 & 개표 렌더링 함수 ---
    function sortShowdownVotes(votePairs) {
        const groups = {};
        votePairs.forEach(v => {
            if (!groups[v.targetId]) groups[v.targetId] = [];
            groups[v.targetId].push(v);
        });
        const sortedTargets = Object.keys(groups).sort((a, b) => groups[a].length - groups[b].length);
        if (sortedTargets.length <= 1) return votePairs;

        const result = [];
        const topA = sortedTargets[sortedTargets.length - 1];
        const topB = sortedTargets[sortedTargets.length - 2];

        sortedTargets.slice(0, -2).forEach(t => {
            groups[t].forEach(v => result.push(v));
        });

        const queueA = [...groups[topA]];
        const queueB = [...groups[topB]];
        while (queueB.length > 0 || queueA.length > 0) {
            if (queueB.length > 0) result.push(queueB.shift());
            if (queueA.length > 0) result.push(queueA.shift());
        }
        return result;
    }

    function runLiarShowdownSequence(votes) {
        cleanupShowdownAnimation();

        const boardLayer = document.getElementById('liar-phase-board-layer');
        if (boardLayer) {
            boardLayer.classList.remove('mode-voting');
            boardLayer.classList.add('is-showdown-active');
        }
        const voteFooter = document.getElementById('liar-p4-vote-footer');
        if (voteFooter) voteFooter.style.display = 'none';

        const stageBadge = document.getElementById('liar-stage-badge');
        if (stageBadge) stageBadge.textContent = '개표 진행 중';
        const turnPill = document.getElementById('liar-turn-pill');
        const speakerStrong = document.getElementById('liar-speaker-name');
        if (turnPill) turnPill.textContent = '개표';
        if (speakerStrong) speakerStrong.textContent = '증거 칩 집계 중';

        const votePairs = [];
        if (votes) {
            for (const voterId in votes) {
                const targetId = votes[voterId];
                if (!targetId || voterId === targetId) continue;
                const voterUser = currentUsers.find(u => u.id === voterId);
                const targetCard = document.getElementById(`liar-dossier-${targetId}`);
                if (voterUser && targetCard) {
                    votePairs.push({ voterId, targetId, voterUser });
                }
            }
        }

        const orderedVotes = sortShowdownVotes(votePairs);
        const voteCounts = {};
        currentUsers.forEach(u => {
            voteCounts[u.id] = 0;
            showdownVotersForTarget[u.id] = [];
        });

        const getLeaderMax = () => {
            let m = 0;
            Object.values(voteCounts).forEach(v => { if (v > m) m = v; });
            return m;
        };

        const finalizeShowdown = () => {
            if (!isShowdownAnimating) return;
            const maxVotes = getLeaderMax();
            const topIds = Object.keys(voteCounts).filter(id => voteCounts[id] === maxVotes && maxVotes > 0);
            const isTie = topIds.length > 1;

            if (maxVotes === 0) {
                if (speakerStrong) speakerStrong.textContent = '유효 투표 없음';
                isShowdownAnimating = false;
                isShowdownDone = true;
                return;
            }

            if (isTie) {
                currentUsers.forEach(u => {
                    const card = document.getElementById(`liar-dossier-${u.id}`);
                    if (!card) return;
                    if (topIds.includes(u.id)) {
                        card.classList.add('is-tally-tied');
                    } else {
                        card.classList.add('is-tally-dimmed');
                    }
                });
                if (boardLayer) {
                    const tieStamp = document.createElement('div');
                    tieStamp.className = 'liar-board-tie-stamp';
                    tieStamp.textContent = '동률 · 검거 실패';
                    boardLayer.appendChild(tieStamp);
                }
                playShowdownStampImpact();
                showdownTimers.push(setTimeout(() => {
                    if (!isShowdownDone) return;
                    const grid = document.getElementById('liar-table-grid');
                    if (grid) {
                        grid.classList.remove('liar-board-shake');
                        void grid.offsetWidth;
                        grid.classList.add('liar-board-shake');
                    }
                }, 80));
                if (speakerStrong) speakerStrong.textContent = `투표 동률 (${maxVotes}표) — 검거 실패`;
            } else {
                const winnerId = topIds[0];
                const winnerUser = currentUsers.find(u => u.id === winnerId);
                playShowdownStampImpact();

                currentUsers.forEach(u => {
                    const card = document.getElementById(`liar-dossier-${u.id}`);
                    if (!card) return;
                    if (u.id === winnerId) {
                        card.classList.add('is-tally-winner');
                        const stamp = document.createElement('div');
                        stamp.className = 'liar-verdict-stamp';
                        stamp.textContent = '체포 영장';
                        card.appendChild(stamp);
                    } else {
                        card.classList.add('is-tally-dimmed');
                    }
                });

                showdownTimers.push(setTimeout(() => {
                    if (!isShowdownDone) return;
                    const grid = document.getElementById('liar-table-grid');
                    if (grid) {
                        grid.classList.remove('liar-board-shake');
                        void grid.offsetWidth;
                        grid.classList.add('liar-board-shake');
                    }
                    const winCard = document.getElementById(`liar-dossier-${winnerId}`);
                    if (winCard) {
                        winCard.querySelectorAll('.liar-evidence-chip').forEach(el => el.classList.add('stamp-jolt'));
                    }
                }, 80));

                if (speakerStrong) {
                    speakerStrong.textContent = `${winnerUser ? winnerUser.name : '용의자'} 체포 영장 발부`;
                }
            }

            if (stageBadge) stageBadge.textContent = '개표 완료 (카드 클릭 시 투표자 확인)';
            isShowdownAnimating = false;
            isShowdownDone = true;
        };

        isShowdownAnimating = true;

        if (orderedVotes.length === 0) {
            showdownTimers.push(setTimeout(finalizeShowdown, 400));
            return;
        }

        const simCounts = {};
        let elapsed = 160;

        orderedVotes.forEach((item, idx) => {
            simCounts[item.targetId] = (simCounts[item.targetId] || 0) + 1;
            const isLast = idx === orderedVotes.length - 1;
            const isLandslideTail = simCounts[item.targetId] >= 5 && !isLast;

            if (isLast && simCounts[item.targetId] <= 5) {
                showdownTimers.push(setTimeout(() => {
                    if (isShowdownAnimating && speakerStrong) {
                        speakerStrong.textContent = '마지막 표 확인 중...';
                    }
                }, Math.max(0, elapsed - 150)));
                elapsed += 380;
            }

            showdownTimers.push(setTimeout(() => {
                if (!isShowdownAnimating) return;
                const homeChip = document.getElementById(`liar-home-chip-${item.voterId}`);
                const rack = document.getElementById(`liar-fan-rack-${item.targetId}`);
                const targetCard = document.getElementById(`liar-dossier-${item.targetId}`);
                if (!rack || !targetCard || !document.body.contains(targetCard)) return;

                const targetUser = currentUsers.find(u => u.id === item.targetId);
                if (speakerStrong) {
                    speakerStrong.textContent = `${item.voterUser.name} → ${targetUser ? targetUser.name : '용의자'} 지목`;
                }

                const vColor = item.voterUser.color || '#FC944D';
                const vSvg = window.buildMascotSvg ? window.buildMascotSvg(vColor, item.voterUser.costume || []) : '';

                const landingChip = document.createElement('div');
                landingChip.className = 'liar-evidence-chip';
                landingChip.style.borderColor = vColor;
                landingChip.title = `${item.voterUser.name} 지목`;
                landingChip.innerHTML = vSvg;
                landingChip.style.opacity = '0';
                rack.appendChild(landingChip);

                const applyLanding = () => {
                    if (!isShowdownAnimating || !document.body.contains(targetCard)) {
                        landingChip.remove();
                        return;
                    }
                    landingChip.style.opacity = '1';
                    landingChip.classList.add('just-dropped');

                    voteCounts[item.targetId] = (voteCounts[item.targetId] || 0) + 1;
                    if (!showdownVotersForTarget[item.targetId]) showdownVotersForTarget[item.targetId] = [];
                    showdownVotersForTarget[item.targetId].push(item.voterId);
                    playShowdownChipImpact(getLeaderMax());

                    const c = Math.min(voteCounts[item.targetId], 5);
                    targetCard.classList.remove('tally-weight-1', 'tally-weight-2', 'tally-weight-3', 'tally-weight-4', 'tally-weight-5');
                    targetCard.classList.add(`tally-weight-${c}`);
                };

                if (!homeChip || !document.body.contains(homeChip)) {
                    applyLanding();
                    return;
                }

                homeChip.classList.add('is-pulling');
                showdownTimers.push(setTimeout(() => {
                    if (!isShowdownAnimating || !document.body.contains(targetCard)) return;
                    const fromR = homeChip.getBoundingClientRect();
                    const destR = landingChip.getBoundingClientRect();
                    homeChip.classList.remove('is-pulling');
                    homeChip.classList.add('is-used');

                    const flyer = document.createElement('div');
                    flyer.className = 'liar-evidence-chip liar-flying-chip';
                    flyer.style.borderColor = vColor;
                    flyer.innerHTML = vSvg;
                    flyer.style.left = `${fromR.left}px`;
                    flyer.style.top = `${fromR.top}px`;
                    document.body.appendChild(flyer);

                    const startTime = performance.now();
                    const DUR = 230;
                    function animateArc(now) {
                        if (!isShowdownAnimating || !document.body.contains(targetCard)) {
                            flyer.remove();
                            return;
                        }
                        const t = Math.min((now - startTime) / DUR, 1);
                        const ease = 1 - Math.pow(1 - t, 3);
                        flyer.style.left = `${fromR.left + (destR.left - fromR.left) * ease}px`;
                        flyer.style.top = `${fromR.top + (destR.top - fromR.top) * ease - Math.sin(t * Math.PI) * 34}px`;
                        if (t < 1) {
                            requestAnimationFrame(animateArc);
                        } else {
                            flyer.remove();
                            applyLanding();
                        }
                    }
                    requestAnimationFrame(animateArc);
                }, 85));
            }, elapsed));

            elapsed += isLandslideTail ? 260 : 420;
        });

        showdownTimers.push(setTimeout(finalizeShowdown, elapsed + 440));
    }

    window.renderLiarUsers = function (users, hostStatus) {
        const finalUsers = (users && users.length > 0) ? users : (window.roomPlayers || []);
        currentUsers = finalUsers;
        amIHost = hostStatus;

        const mainWrapper = document.getElementById('main-wrapper');

        if (!liarGameStarted) {
            // [대기실 모드] 원래 플레이어 UI 사용 (오른쪽 사이드바의 user-grid 활성화)
            document.body.classList.remove('game-mode-liar', 'game-theme-liar');

            if (mainWrapper) {
                mainWrapper.className = mainWrapper.className.replace(/\bplayers-\d+\b/g, '').trim();
            }

            const userGrid = document.getElementById('user-grid');
            if (!userGrid) return;
            userGrid.innerHTML = '';

            finalUsers.forEach(user => {
                const card = document.createElement('div');
                card.className = 'user-card';
                if (user.id === socket.id) card.classList.add('is-me');

                const infoDiv = document.createElement('div');
                infoDiv.className = 'user-info';

                const avatarWrapper = document.createElement('div');
                avatarWrapper.className = 'avatar-wrapper';
                const avatar = document.createElement('div');
                avatar.className = 'avatar';
                const userColor = user.color || '#FC944D';
                if (window.buildMascotSvg) {
                    avatar.innerHTML = window.buildMascotSvg(userColor, user.costume || []);
                } else {
                    avatar.textContent = user.avatar || '😀';
                }
                avatarWrapper.appendChild(avatar);

                const nickname = document.createElement('div');
                nickname.className = 'nickname';
                nickname.textContent = user.name;
                if (window.getUserBadgeHtml) {
                    nickname.innerHTML += window.getUserBadgeHtml(user);
                }

                infoDiv.appendChild(nickname);

                // 방장인 경우 상대방 강퇴 버튼
                const kickBtn = window.createKickButton(user, amIHost, socket.id, setupArea.style.display !== 'none');
                if (kickBtn) card.appendChild(kickBtn);

                card.appendChild(avatarWrapper);
                card.appendChild(infoDiv);

                userGrid.appendChild(card);
            });
        } else {
            // [게임방 모드] 신규 수사 테이블 보드 렌더링 동기화
            document.body.classList.add('game-mode-liar', 'game-theme-liar');

            const boardLayer = document.getElementById('liar-phase-board-layer');
            if (boardLayer && boardLayer.style.display === 'flex' && !isShowdownAnimating && !isShowdownDone) {
                renderLiarTableGrid();
            }
        }
    };

    window.updateLiarRoleUI = function (isHostStatus) {
        amIHost = isHostStatus;

        // 대기실에서는 글로벌 꽉찬화면 클래스 및 특수 피처 은폐
        cleanupShowdownAnimation();
        document.body.classList.remove('game-mode-liar', 'game-theme-liar');

        // [이슈 28 해결] 라이어 구식 대기 영역 강제 비활성화
        setupArea.style.display = 'none';
        waitingArea.style.display = 'none';
        if (playerUI) playerUI.style.display = 'flex';

        // 단판 라운드가 아닌 전체 대기 상태일 때는 최신 대기방으로 복귀
        if (!window.isGamePlaying && window.gameType === 'liar' && typeof window.returnToWaitingStage === 'function') {
            window.returnToWaitingStage();
        }

        // 결과창 방장 지령 버튼 제어
        const hostBtns = document.getElementById('host-buttons');
        const guestTxt = document.getElementById('guest-text');
        if (hostBtns && guestTxt) {
            hostBtns.style.display = amIHost ? 'block' : 'none';
            guestTxt.style.display = amIHost ? 'none' : 'block';
        }

        updateLiarLobbySettingsUI(lastLiarSettings);
    };

    window.initLiarUI = function (isHostStatus) {
        window.updateLiarRoleUI(isHostStatus);
    };

    // 라이어 게임 전역 상태
    window.isGamePlaying = false;

    if (openSettingsBtn) {
        openSettingsBtn.addEventListener('click', () => {
            window.openSettingsModal('liar', (settings) => {
                window.liarSelectedCategories = settings.selectedCategories;
                window.liarSubMode = settings.subMode;
                window.liarDescRounds = settings.descRounds;
                window.liarTurnOrderType = settings.turnOrderType;
                if (window.showToast) window.showToast('설정이 저장되었습니다!', 'success');
            });
        });
    }

    if (startGameBtn) {
        startGameBtn.addEventListener('click', () => {
            const players = window.roomPlayers || currentUsers || [];
            if (players.length < 3) {
                if (window.showToast) window.showToast('라이어 게임은 최소 3명 이상이어야 시작할 수 있습니다!', 'error');
                return;
            }
            const winTarget = parseInt(document.getElementById('win-target-select')?.value || '3');
            const subMode = window.liarSubMode || document.getElementById('liar-sub-mode')?.value || 'classic';
            const descRounds = parseInt(window.liarDescRounds || document.getElementById('liar-desc-rounds')?.value || '2', 10);
            const turnOrderType = window.liarTurnOrderType || document.getElementById('liar-turn-order-type')?.value || 'sequential';
            const categories = window.liarSelectedCategories;

            socket.emit('setup liar game', {
                winTarget: winTarget,
                subMode: subMode,
                descRounds: descRounds === 1 ? 1 : 2,
                turnOrderType: turnOrderType,
                categories: categories || []
            });
        });
    }

    function updateMyScoreChip() {
        const scoreChip = document.getElementById('liar-my-score-chip');
        if (!scoreChip) return;
        const myId = (window.socket && window.socket.id) ? window.socket.id : null;
        const myScore = (window.gameScores && myId) ? (window.gameScores[myId] || 0) : 0;
        const targetWins = window.winTarget || 3;
        scoreChip.textContent = `내 승수 ${myScore}/${targetWins}`;
    }

    // 점수 동기화 수신
    socket.on('update scores', (scores, target) => {
        window.gameScores = scores;
        window.winTarget = target;
        updateMyScoreChip();
        // 카드 딜링 연출 중에는 보드를 덮어써서 카드를 조기 노출시키지 않도록 방어
        if (window.gameType === 'liar' && !isDealingCards) {
            window.renderLiarUsers(window.roomPlayers, amIHost);
        }
    });

    // 페이즈 전환 연출 수신 (서류 순차 배치 + 스탬프 배너)
    socket.on('liar phase transition', (data) => {
        if (!data || !data.phaseKey) return;
        if (Array.isArray(data.turnOrder) && data.turnOrder.length > 0) {
            window.currentTurnOrder = data.turnOrder;
        }

        if (data.phaseKey === 'role') {
            stopLiarPhaseBanner();
            return;
        }

        stopLiarPhaseBanner();

        if (data.phaseKey === 'turn1') {
            isTurnPhaseActive = true;
            const p1Layer = document.getElementById('liar-phase-1-layer');
            const boardLayer = document.getElementById('liar-phase-board-layer');
            const bottomDock = document.getElementById('liar-bottom-dock');
            const inputFooter = document.getElementById('liar-p3-input-footer');
            const voteFooter = document.getElementById('liar-p4-vote-footer');
            const dockStatus = document.getElementById('liar-dock-status');
            const dockStatusText = document.getElementById('liar-dock-status-text');

            const wasRoleConfirmWait = !!(boardLayer && boardLayer.classList.contains('is-role-confirm-wait'));
            const alreadyOnBoard = !wasRoleConfirmWait && !!(boardLayer && boardLayer.style.display === 'flex' && document.querySelectorAll('#liar-table-grid .dossier-card').length > 0);

            if (p1Layer) p1Layer.style.display = 'none';
            if (playerUI) playerUI.style.display = 'flex';
            if (boardLayer) {
                boardLayer.style.display = 'flex';
                boardLayer.classList.remove('is-role-confirm-wait');
            }
            if (bottomDock) bottomDock.style.display = 'flex';
            if (inputFooter) inputFooter.style.display = 'none';
            if (voteFooter) voteFooter.style.display = 'none';
            if (dockStatus) {
                dockStatus.style.display = 'flex';
                if (dockStatusText) dockStatusText.textContent = '첫 번째 진술을 시작합니다...';
            }

            const stageBadge = document.getElementById('liar-stage-badge');
            const turnPill = document.getElementById('liar-turn-pill');
            const speakerStrong = document.getElementById('liar-speaker-name');
            const maxLaps = data.maxLaps || currentMaxLaps || 2;
            if (stageBadge) stageBadge.textContent = `진술 제1라운드 (1/${maxLaps}바퀴)`;
            if (turnPill) turnPill.textContent = '배치 중';
            if (speakerStrong) speakerStrong.textContent = '첫 번째 진술 준비';

            if (alreadyOnBoard) {
                playLiarPhaseBanner('turn1', 1400);
                return;
            }

            if (dockStatusText) dockStatusText.textContent = '수사 서류를 발언 순서대로 배치하고 있습니다...';
            renderLiarTableGrid({ animateDeal: true });

            const dealCount = (window.currentTurnOrder && window.currentTurnOrder.length) || currentUsers.length || 4;
            const bannerDelay = Math.min(dealCount * 200 + 220, 1850);
            phaseDelayTimeout = setTimeout(() => {
                phaseDelayTimeout = null;
                playLiarPhaseBanner('turn1', 1400);
            }, bannerDelay);
            return;
        }

        if (data.phaseKey === 'turn2' || data.phaseKey === 'voting' || data.phaseKey === 'final_guess') {
            playLiarPhaseBanner(data.phaseKey, 1500);
        }
    });

    // 게임 타입 변경 감지 (로비 이동 시 원복 처리)
    socket.on('game changed', (mode) => {
        stopLiarPhaseBanner();
        if (mode !== 'liar') {
            if (window.soundManager) window.soundManager.stopBgm(450);
            document.body.classList.remove('game-mode-liar', 'game-theme-liar');
            if (gridBoard) gridBoard.style.display = 'none';
            inputZone.style.display = 'none';
        } else {
            // 대기방인 경우 원래 레이아웃 복구
            document.body.classList.remove('game-mode-liar', 'game-theme-liar');
            if (gridBoard) gridBoard.style.display = 'none';
        }

        const mainWrapper = document.getElementById('main-wrapper');
        if (mainWrapper) {
            mainWrapper.className = mainWrapper.className.replace(/\bplayers-\d+\b/g, '').trim();
        }

        if (mode === 'lobby') {
            liarGameStarted = false;
            isTurnPhaseActive = false;
            isRoleHeaderMasked = false;
            allPlayersDescs = {};
            window.gameScores = {};
            window.liarVotes = {};
            if (window.gameType === 'liar') {
                window.renderLiarUsers(window.roomPlayers, amIHost);
            }
        }
    });

    // =========================================================================
    // 스타일 C 5단계 수사본부 인게임 엔진 (홀드 to 피크 & 서류 테이블 배치 시스템)
    // =========================================================================
    let liarSelectedVoteTarget = null;
    let liarSpeechesMap = {}; // { playerId: [desc1, desc2] }

    function bindSecretFolderEvents() {
        const trigger = document.getElementById('secret-folder-trigger');
        const modal = document.getElementById('secret-modal');
        if (!trigger || !modal) return;

        const openSecret = (e) => {
            if (e && e.type !== 'touchstart') {
                e.preventDefault();
            }
            const srcTo = document.getElementById('liar-p1-letter-to');
            const srcBody = document.getElementById('liar-p1-letter-body');
            const srcBureau = document.getElementById('liar-p1-letter-bureau');

            const dstTo = document.getElementById('secret-modal-to');
            const dstBody = document.getElementById('secret-modal-body');
            const dstBureau = document.getElementById('secret-modal-bureau');

            if (dstTo && srcTo && srcTo.textContent) dstTo.textContent = srcTo.textContent;
            if (dstBureau && srcBureau && srcBureau.textContent) dstBureau.textContent = srcBureau.textContent;
            if (dstBody) {
                if (srcBody && srcBody.innerHTML.trim()) {
                    dstBody.innerHTML = srcBody.innerHTML;
                } else if (lastRoleData) {
                    const safeCat = escapeLiarText(lastRoleData.category || '비공개');
                    const safeWord = escapeLiarText(lastRoleData.word || '제시어');
                    const isWordMode = (lastRoleData.subMode === 'word');
                    const showAsLiar = !!(lastRoleData.isLiar && !isWordMode);
                    dstBody.innerHTML = showAsLiar
                        ? '본 사건은 극비 수사 회의입니다.<br>귀하는 오늘 밤 <span class="hl-role is-liar">라이어</span> 자격으로<br>' +
                          `<span class="hl-cat">${safeCat}</span> 분야의 단서 없이 임무에 합류합니다.<br>확인을 마친 뒤 정체를 숨긴 채 심문에 합류하십시오.`
                        : '본 사건은 극비 수사 회의입니다.<br>귀하는 오늘 밤 <span class="hl-role">시민</span> 자격으로<br>' +
                          `<span class="hl-cat">${safeCat}</span> 분야의 단서 <span class="hl-word">${safeWord}</span> 을(를) 배정받았습니다.<br>확인을 마친 뒤 자리로 이동해 심문에 합류하십시오.`;
                }
            }

            trigger.classList.add('is-pressed');
            modal.classList.add('is-open');

            if (window.soundManager && typeof window.soundManager.play === 'function') {
                window.soundManager.play('cardFlip');
            }
        };

        const closeSecret = () => {
            trigger.classList.remove('is-pressed');
            modal.classList.remove('is-open');
        };

        trigger.onmousedown = openSecret;
        window.addEventListener('mouseup', closeSecret);
        trigger.onmouseleave = closeSecret;
        trigger.ontouchstart = openSecret;
        window.addEventListener('touchend', closeSecret);
        window.addEventListener('touchcancel', closeSecret);
        window.addEventListener('blur', closeSecret);
    }

    function escapeLiarText(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function renderLiarTableGrid(options = {}) {
        const animateDeal = !!(options && options.animateDeal);
        const grid = document.getElementById('liar-table-grid');
        if (!grid) return;
        grid.innerHTML = '';

        const myId = (window.socket && window.socket.id) ? window.socket.id : null;
        const rawUsers = (currentUsers && currentUsers.length) ? currentUsers : (window.roomPlayers || []);
        const turnOrder = (window.currentTurnOrder && window.currentTurnOrder.length) ? window.currentTurnOrder : rawUsers.map(u => u.id);
        const users = [...rawUsers].sort((a, b) => {
            const idxA = turnOrder.indexOf(a.id);
            const idxB = turnOrder.indexOf(b.id);
            if (idxA === -1 && idxB === -1) return 0;
            if (idxA === -1) return 1;
            if (idxB === -1) return -1;
            return idxA - idxB;
        });

        users.forEach((user, idx) => {
            const isMe = (user.id === myId);
            const userColor = user.color || '#FC944D';
            const costume = user.costume || [];
            const mascotSvg = window.buildMascotSvg ? window.buildMascotSvg(userColor, costume) : (user.avatar || '수사관');
            const safeName = window.escapeHtml ? window.escapeHtml(user.name) : (user.name || '수사관');

            const orderIdx = turnOrder.indexOf(user.id);
            const orderStr = orderIdx !== -1 ? `${orderIdx + 1}번째 발언` : `${idx + 1}번째`;

            const card = document.createElement('div');
            card.className = `dossier-card ${isMe ? 'is-me' : ''}${animateDeal ? ' is-dealing' : ''}`;
            card.id = `liar-dossier-${user.id}`;
            if (animateDeal) {
                card.style.setProperty('--deal-delay', `${idx * 200}ms`);
                card.addEventListener('animationend', () => {
                    card.classList.remove('is-dealing');
                }, { once: true });
                dealSoundTimers.push(setTimeout(() => {
                    if (window.soundManager && typeof window.soundManager.play === 'function') {
                        window.soundManager.play('cardDeal');
                    }
                }, idx * 200));
                dealSoundTimers.push(setTimeout(() => {
                    const homeChip = document.getElementById(`liar-home-chip-${user.id}`);
                    if (homeChip) {
                        homeChip.classList.remove('is-chip-pending');
                        homeChip.classList.add('is-chip-dropping');
                    }
                }, idx * 200 + 1000));
            }
            card.dataset.userId = user.id;

            const userDescs = liarSpeechesMap[user.id] || [];
            const userTimings = liarSpeechTimingsMap[user.id] || [];
            const isConfirmed = liarConfirmedSet.has(user.id);
            const isSingleLap = (currentMaxLaps || 2) <= 1;
            const userScore = (window.gameScores && window.gameScores[user.id]) || 0;
            const targetWins = window.winTarget || 3;
            const lap1Val = userDescs[0];
            const lap2Val = userDescs[1];
            const hasLap1 = !!lap1Val;
            const hasLap2 = !!lap2Val;

            if (isMe) card.classList.add('is-me-card');

            card.innerHTML = `
                <div class="liar-chip-fan-rack" id="liar-fan-rack-${user.id}"></div>
                <!-- 상단 헤더: 순번 태그 + 확인 상태 / 진술 중 뱃지 -->
                <div class="card-header-bar">
                    <span class="tag-speech-order">${orderStr}</span>
                    <div class="card-header-right-tags">
                        <span class="card-confirm-badge ${isConfirmed ? 'is-ready' : ''}" id="confirm-badge-${user.id}">${isConfirmed ? '지령 수령' : '열람 중'}</span>
                        <span class="live-speaking-tag">진술 중</span>
                    </div>
                </div>

                <!-- 프로필 행: 컴팩트 마스코트 프레임(좌) + 닉네임/승수/진술수(우) + 출발 칩 도크 -->
                <div class="card-profile-row">
                    <div class="mugshot-stage">
                        ${mascotSvg}
                    </div>
                    <div class="card-user-info">
                        <div class="card-user-name">
                            ${safeName}
                            ${isMe ? '<span class="badge-me">나</span>' : ''}
                        </div>
                        <div class="card-meta-badges">
                            <span class="card-win-badge">${userScore}/${targetWins}승</span>
                            <span class="card-meta-sep">·</span>
                            <div class="lap-indicators" id="progress-dots-${user.id}">진술 ${userDescs.length}/${currentMaxLaps || 2}</div>
                        </div>
                    </div>
                    <div class="liar-chip-home-dock">
                        <div class="liar-evidence-chip ${animateDeal ? 'is-chip-pending' : ''}" id="liar-home-chip-${user.id}" style="border-color:${userColor};" title="${safeName}">
                            ${mascotSvg}
                        </div>
                    </div>
                </div>

                <!-- 진술 박스 (40자 기준 슬롯 밑줄 + 우측 상단 소요시간 + 하단 투표 예약 영역) -->
                <div class="speech-content-box ${isSingleLap ? 'is-single-lap' : ''}" id="quote-box-${user.id}">
                    <div class="speech-line ${hasLap1 ? '' : 'is-empty'}" id="stmt-lap1-${user.id}">
                        <span class="speech-lap-tag">1차</span>
                        <span class="speech-text ${lap1Val === ' ' ? 'waiting' : ''}">${lap1Val === ' ' ? '(미진술)' : (lap1Val ? `"${lap1Val}"` : '')}</span>
                        <span class="speech-time-stamp" id="stmt-time-lap1-${user.id}">${formatLapTimeText(userTimings[0], 1)}</span>
                    </div>
                    <div class="speech-line ${hasLap2 ? '' : 'is-empty'}" id="stmt-lap2-${user.id}">
                        <span class="speech-lap-tag">2차</span>
                        <span class="speech-text ${lap2Val === ' ' ? 'waiting' : ''}">${lap2Val === ' ' ? '(미진술)' : (lap2Val ? `"${lap2Val}"` : '')}</span>
                        <span class="speech-time-stamp" id="stmt-time-lap2-${user.id}">${formatLapTimeText(userTimings[1], 2)}</span>
                    </div>
                    <div class="speech-vote-reserve" aria-hidden="true"></div>
                </div>

                <!-- 지목 투표 버튼 -->
                <div class="stamp-arrest">지목하기</div>
            `;

            card.onclick = () => {
                if (isShowdownDone) {
                    const nextInspect = showdownInspectedId === user.id ? null : user.id;
                    showdownInspectedId = nextInspect;
                    document.querySelectorAll('.dossier-card').forEach(c => {
                        c.classList.remove('is-tally-inspected', 'is-tally-voter-highlight');
                    });
                    if (nextInspect) {
                        card.classList.add('is-tally-inspected');
                        (showdownVotersForTarget[nextInspect] || []).forEach(vId => {
                            const vCard = document.getElementById(`liar-dossier-${vId}`);
                            if (vCard) vCard.classList.add('is-tally-voter-highlight');
                        });
                    }
                    return;
                }

                const boardLayer = document.getElementById('liar-phase-board-layer');
                if (!boardLayer || !boardLayer.classList.contains('mode-voting')) return;
                if (user.id === myId) return;

                document.querySelectorAll('.dossier-card').forEach(c => {
                    c.classList.remove('is-vote-target');
                    const btn = c.querySelector('.stamp-arrest');
                    if (btn) btn.textContent = '지목하기';
                });
                card.classList.add('is-vote-target');
                const clickedBtn = card.querySelector('.stamp-arrest');
                if (clickedBtn) clickedBtn.textContent = '지목됨';
                liarSelectedVoteTarget = user.id;

                const targetNameEl = document.getElementById('liar-voted-target-name');
                if (targetNameEl) targetNameEl.textContent = safeName;
            };

            grid.appendChild(card);
        });

        bindSecretFolderEvents();
    }

    function startLiarPhase2Transition() {
        const stageBadge = document.getElementById('liar-stage-badge');
        if (stageBadge) stageBadge.textContent = '역할 확인 대기 중';

        // 모든 유저 확인 시 서버가 turn1 전환 이벤트를 송출하므로, 1페이즈 대기 상태만 유지
        const confirmBtn = document.getElementById('liar-p1-confirm-btn');
        if (confirmBtn) {
            confirmBtn.disabled = true;
            confirmBtn.textContent = '확인 완료 (다른 수사관 대기 중...)';
        }
    }

    // --- 소켓 이벤트: 역할 배정 수신 시 페이즈 1 기밀 서류 열람 시작 ---
    socket.on('liar role assigned', (data) => {
        if (window.soundManager) window.soundManager.playBgm('liar', 600);
        resetLiarBoardForNewRound();
        if (Array.isArray(data.turnOrder)) {
            window.currentTurnOrder = data.turnOrder;
        }
        const oldRes = document.getElementById('liar-round-result-overlay');
        if (oldRes) oldRes.remove();
        const resModal = document.getElementById('result-modal');
        if (resModal) resModal.style.display = 'none';
        const liarResPanel = document.querySelector('.liar-result-panel');
        if (liarResPanel) liarResPanel.remove();
        if (typeof showContainer === 'function') showContainer('liar-container');
        liarGameStarted = true;
        lastRoleData = data;

        setupArea.style.display = 'none';
        waitingArea.style.display = 'none';
        document.body.classList.add('game-mode-liar', 'game-theme-liar');

        const stage = document.getElementById('liar-game-stage');
        if (stage) stage.classList.remove('mode-voting');

        // 상단 헤더 갱신
        const stageBadge = document.getElementById('liar-stage-badge');
        const catChip = document.getElementById('liar-category-chip');
        const timerLabel = document.getElementById('liar-timer-label');
        const timerSec = document.getElementById('liar-timer-sec');
        const timerBar = document.getElementById('liar-timer-bar');

        if (stageBadge) stageBadge.textContent = '페이즈 1: 기밀 역할 확인';
        const modeChip = document.getElementById('liar-mode-chip');
        if (modeChip) {
            const isWord = (data.subMode === 'word');
            modeChip.textContent = isWord ? '라이어 워드' : '클래식';
            modeChip.classList.toggle('is-word-mode', isWord);
        }
        if (catChip) catChip.textContent = `단서: ${data.category || '비공개'}`;
        const turnPill = document.getElementById('liar-turn-pill');
        const speakerStrong = document.getElementById('liar-speaker-name');
        if (turnPill) turnPill.textContent = '역할 확인';
        if (speakerStrong) speakerStrong.textContent = '기밀 서류 열람 중';
        if (timerLabel) timerLabel.textContent = '자동 시작까지';
        updateMyScoreChip();
        const finalGuessModal = document.getElementById('liar-final-guess-modal');
        if (finalGuessModal) {
            finalGuessModal.style.display = 'none';
            finalGuessModal.innerHTML = '';
        }
        if (timerSec) timerSec.textContent = '12s';
        if (timerBar) timerBar.style.width = '100%';

        // 1페이즈 레이어 노출 및 2~4페이즈 레이어 숨김 (하단 기밀 서류철 독도 1페이즈에선 숨김)
        const p1Layer = document.getElementById('liar-phase-1-layer');
        const boardLayer = document.getElementById('liar-phase-board-layer');
        const bottomDock = document.getElementById('liar-bottom-dock');
        if (p1Layer) p1Layer.style.display = 'flex';
        if (boardLayer) {
            boardLayer.style.display = 'none';
            boardLayer.classList.add('is-role-confirm-wait');
        }
        if (bottomDock) bottomDock.style.display = 'none';

        // 내 정보 및 발언 순서 계산
        const myId = (window.socket && window.socket.id) ? window.socket.id : null;
        const rawUsers = (currentUsers && currentUsers.length) ? currentUsers : (window.roomPlayers || []);
        const meUser = rawUsers.find(u => u.id === myId) || { name: window.myName || '수사관', color: '#FC944D', costume: [] };
        const displayName = meUser.name || window.myName || '수사관';
        const turnOrder = (window.currentTurnOrder && window.currentTurnOrder.length) ? window.currentTurnOrder : rawUsers.map(u => u.id);
        const myOrderIdx = myId ? turnOrder.indexOf(myId) : -1;
        const myOrderNum = myOrderIdx >= 0 ? myOrderIdx + 1 : 1;
        const totalPlayers = rawUsers.length || turnOrder.length || 1;
        const mascotSvg = window.buildMascotSvg ? window.buildMascotSvg(meUser.color, meUser.costume) : '';

        // 1단계 봉투 수신인 + 2단계 편지/입장 패스 세팅
        const recipientEl = document.getElementById('liar-p1-recipient');
        const letterToEl = document.getElementById('liar-p1-letter-to');
        const passNoEl = document.getElementById('liar-p1-pass-no');
        const passAvatarEl = document.getElementById('liar-p1-pass-avatar');
        const passNameEl = document.getElementById('liar-p1-pass-name');
        const passOrderEl = document.getElementById('liar-p1-pass-order');
        const countEl = document.getElementById('liar-p1-confirm-count');
        const lampGroupEl = document.getElementById('liar-p1-lamp-group');

        if (recipientEl) recipientEl.textContent = `TO. ${displayName} 수사관 귀하`;
        if (letterToEl) letterToEl.textContent = `TO. ${displayName} 수사관 귀하`;
        if (passNoEl) passNoEl.textContent = `NO.${String(myOrderNum).padStart(2, '0')}`;
        if (passAvatarEl) passAvatarEl.innerHTML = mascotSvg;
        if (passNameEl) passNameEl.textContent = displayName;
        if (passOrderEl) passOrderEl.textContent = `${myOrderNum}번째 발언`;
        if (countEl) countEl.textContent = `착석 인원 0 / ${totalPlayers}명`;
        if (lampGroupEl) {
            lampGroupEl.innerHTML = Array.from({ length: totalPlayers }, () => '<span class="liar-lamp-dot"></span>').join('');
        }

        // 초대 편지 본문 세팅 (라이어 워드 모드는 라이어에게도 시민과 동일하게 표시)
        const letterBodyEl = document.getElementById('liar-p1-letter-body');
        if (letterBodyEl) {
            const safeCat = escapeLiarText(data.category || '비공개');
            const safeWord = escapeLiarText(data.word || '제시어');
            const isWordMode = (data.subMode === 'word');
            const showAsLiar = !!(data.isLiar && !isWordMode);
            if (showAsLiar) {
                letterBodyEl.innerHTML =
                    '본 사건은 극비 수사 회의입니다.<br>' +
                    '귀하는 오늘 밤 <span class="hl-role is-liar">라이어</span> 자격으로<br>' +
                    `<span class="hl-cat">${safeCat}</span> 분야의 단서 없이 임무에 합류합니다.<br>` +
                    '확인을 마친 뒤 정체를 숨긴 채 심문에 합류하십시오.';
            } else {
                letterBodyEl.innerHTML =
                    '본 사건은 극비 수사 회의입니다.<br>' +
                    '귀하는 오늘 밤 <span class="hl-role">시민</span> 자격으로<br>' +
                    `<span class="hl-cat">${safeCat}</span> 분야의 단서 <span class="hl-word">${safeWord}</span> 을(를) 배정받았습니다.<br>` +
                    '확인을 마친 뒤 자리로 이동해 심문에 합류하십시오.';
            }
        }

        // 중앙 봉투 클릭 개봉 연출
        const envelopeEl = document.getElementById('liar-p1-envelope');
        let isEnvelopeOpening = false;
        if (p1Layer) p1Layer.classList.remove('is-opened', 'is-leaving');
        if (envelopeEl) {
            envelopeEl.classList.remove('opening');
            envelopeEl.onclick = () => {
                if (isEnvelopeOpening || (p1Layer && p1Layer.classList.contains('is-opened'))) return;
                isEnvelopeOpening = true;
                if (window.soundManager && typeof window.soundManager.play === 'function') {
                    window.soundManager.play('buttonClick');
                }
                envelopeEl.classList.add('opening');
                setTimeout(() => {
                    if (p1Layer) p1Layer.classList.add('is-opened');
                    if (window.soundManager && typeof window.soundManager.play === 'function') {
                        window.soundManager.play('cardFlip');
                    }
                    isEnvelopeOpening = false;
                }, 240);
            };
        }

        // [확인 완료 (자리로 이동)] 버튼 바인딩
        const confirmBtn = document.getElementById('liar-p1-confirm-btn');
        if (confirmBtn) {
            confirmBtn.disabled = false;
            confirmBtn.textContent = '확인 완료 (자리로 이동)';
            confirmBtn.onclick = () => {
                confirmBtn.disabled = true;
                if (window.soundManager && typeof window.soundManager.play === 'function') {
                    window.soundManager.play('buttonClick');
                }
                socket.emit('confirm liar role');
                startLiarPhase2Transition();
            };
        }
    });

    socket.on('liar role confirm update', (data) => {
        if (!data) return;
        const confirmedIds = Array.isArray(data.confirmedIds) ? data.confirmedIds : [];
        liarConfirmedSet = new Set(confirmedIds);

        const c = data.confirmedCount ?? 0;
        const t = data.totalCount ?? 0;
        const countEl = document.getElementById('liar-p1-confirm-count');
        if (countEl) {
            countEl.textContent = `착석 인원 ${c} / ${t}명`;
        }
        const lampGroupEl = document.getElementById('liar-p1-lamp-group');
        if (lampGroupEl) {
            if (lampGroupEl.children.length !== t && t > 0) {
                lampGroupEl.innerHTML = Array.from({ length: t }, () => '<span class="liar-lamp-dot"></span>').join('');
            }
            Array.from(lampGroupEl.children).forEach((dot, idx) => {
                dot.classList.toggle('on', idx < c);
            });
        }

        document.querySelectorAll('.card-confirm-badge').forEach(badge => {
            const uid = badge.id.replace('confirm-badge-', '');
            const ok = liarConfirmedSet.has(uid);
            badge.classList.toggle('is-ready', ok);
            badge.textContent = ok ? '지령 수령' : '열람 중';
        });
    });

    // --- 소켓 이벤트: 3페이즈 턴 전환 및 진술 심문 ---
    socket.on('liar next turn', (data) => {
        stopLiarPhaseBanner();
        isTurnPhaseActive = true;
        const p1Layer = document.getElementById('liar-phase-1-layer');
        const boardLayer = document.getElementById('liar-phase-board-layer');
        if (p1Layer && p1Layer.style.display !== 'none') p1Layer.style.display = 'none';
        if (playerUI) playerUI.style.display = 'flex';
        const bottomDock = document.getElementById('liar-bottom-dock');
        if (bottomDock) bottomDock.style.display = 'flex';
        if (boardLayer) {
            boardLayer.classList.remove('is-role-confirm-wait');
            if (boardLayer.style.display !== 'flex') {
                boardLayer.style.display = 'flex';
                renderLiarTableGrid();
            }
        }

        // 서버 필드: playerName, playerId, turnOrder, nextPlayerName
        const currentLap = data.lap || 1;
        const maxLaps = data.maxLaps || currentMaxLaps || 2;
        const speakerName = data.playerName || '수사관';
        const speakerId = data.playerId;
        const isMyTurn = !!data.isMyTurn;

        if (data.turnOrder && Array.isArray(data.turnOrder)) {
            const orderChanged = JSON.stringify(window.currentTurnOrder || []) !== JSON.stringify(data.turnOrder);
            window.currentTurnOrder = data.turnOrder;
            if (orderChanged) {
                renderLiarTableGrid();
            }
        }

        const stageBadge = document.getElementById('liar-stage-badge');
        const catChip = document.getElementById('liar-category-chip');
        const turnPill = document.getElementById('liar-turn-pill');
        const speakerStrong = document.getElementById('liar-speaker-name');

        if (stageBadge) stageBadge.textContent = `진술 제${currentLap}라운드 (${currentLap}/${maxLaps}바퀴)`;
        if (turnPill) {
            turnPill.textContent = isMyTurn ? '내 차례' : '진술 중';
            turnPill.classList.toggle('is-my-turn', isMyTurn);
        }
        if (speakerStrong) {
            const esc = window.escapeHtml || (s => s);
            const mainText = isMyTurn ? '내 진술 차례' : `${esc(speakerName)} 진술`;
            const nextHtml = (data.nextPlayerName && !isMyTurn)
                ? `<span class="speaker-next-sub">다음: ${esc(data.nextPlayerName)}</span>`
                : '';
            speakerStrong.innerHTML = `${mainText}${nextHtml}`;
        }
        if (catChip && lastRoleData && lastRoleData.category) {
            catChip.textContent = `단서: ${lastRoleData.category}`;
        }

        // 모든 카드의 is-active-speaker 제거 후 현재 발언자에게만 부여
        document.querySelectorAll('.dossier-card').forEach(card => {
            card.classList.remove('is-active-speaker', 'is-speaker');
        });
        if (speakerId) {
            const currentCard = document.getElementById(`liar-dossier-${speakerId}`);
            if (currentCard) currentCard.classList.add('is-active-speaker');
        }

        // 내 턴이면 하단 인풋 열기, 타인 턴이면 대기 안내 바 표시
        const inputFooter = document.getElementById('liar-p3-input-footer');
        const dockStatus = document.getElementById('liar-dock-status');
        const dockStatusText = document.getElementById('liar-dock-status-text');
        const speechInput = document.getElementById('liar-speech-input');
        const speechCounter = document.getElementById('liar-speech-counter');
        if (inputFooter) {
            if (isMyTurn) {
                inputFooter.style.display = 'flex';
                if (dockStatus) dockStatus.style.display = 'none';
                if (speechInput) {
                    speechInput.value = '';
                    if (speechCounter) speechCounter.textContent = '0 / 40';
                    setTimeout(() => speechInput.focus(), 100);
                }
            } else {
                inputFooter.style.display = 'none';
                if (dockStatus) {
                    dockStatus.style.display = 'flex';
                    if (dockStatusText) dockStatusText.textContent = '4×2 수사 노트에서 모든 참여자의 진술을 비교하세요';
                }
            }
        }
    });

    // --- 소켓 이벤트: 진술 제출 수신 시 카드에 진술 누적 ---
    socket.on('liar hint received', (data) => {
        const playerId = data.playerId;
        const desc = (data.desc !== undefined && data.desc !== null) ? data.desc : (data.hint || '');
        if (!playerId) return;

        if (!liarSpeechesMap[playerId]) liarSpeechesMap[playerId] = [];
        liarSpeechesMap[playerId].push(desc);

        if (Array.isArray(data.timings)) {
            liarSpeechTimingsMap[playerId] = data.timings;
        } else if (data.elapsedSec !== undefined && data.elapsedSec !== null) {
            if (!liarSpeechTimingsMap[playerId]) liarSpeechTimingsMap[playerId] = [];
            liarSpeechTimingsMap[playerId].push(data.elapsedSec);
        }
        const descs = liarSpeechesMap[playerId];
        const lap = data.lap || descs.length;
        const lapTimeEl = document.getElementById(`stmt-time-lap${lap}-${playerId}`);
        if (lapTimeEl && Array.isArray(liarSpeechTimingsMap[playerId])) {
            lapTimeEl.textContent = formatLapTimeText(liarSpeechTimingsMap[playerId][lap - 1], lap);
        }

        const rowEl = document.getElementById(`stmt-lap${lap}-${playerId}`);
        if (rowEl) {
            rowEl.classList.remove('is-empty', 'is-just-recorded');
            const valEl = rowEl.querySelector('.speech-text');
            if (valEl) {
                if (desc === ' ' || desc === '') {
                    valEl.textContent = '(미진술)';
                    valEl.classList.add('waiting');
                } else {
                    valEl.textContent = `"${desc}"`;
                    valEl.classList.remove('waiting');
                    if (window.soundManager && typeof window.soundManager.playLiarWrite === 'function') {
                        window.soundManager.playLiarWrite();
                    }
                }
            }
            void rowEl.offsetWidth;
            rowEl.classList.add('is-just-recorded');
            setTimeout(() => rowEl.classList.remove('is-just-recorded'), 350);
        }

        // 진술 횟수 배지 최신화
        const dotsBox = document.getElementById(`progress-dots-${playerId}`);
        if (dotsBox) {
            dotsBox.textContent = `진술 ${descs.length}/${currentMaxLaps || 2}`;
        }

        if (window.soundManager && typeof window.soundManager.play === 'function') {
            window.soundManager.play('buttonClick');
        }
    });

    // --- 소켓 이벤트: 4페이즈 용의자 지목 투표 시작 ---
    socket.on('liar voting phase start', () => {
        isTurnPhaseActive = false;
        liarSelectedVoteTarget = null;

        const boardLayer = document.getElementById('liar-phase-board-layer');
        if (boardLayer) {
            boardLayer.style.display = 'flex';
            boardLayer.classList.add('mode-voting');
        }

        const inputFooter = document.getElementById('liar-p3-input-footer');
        if (inputFooter) inputFooter.style.display = 'none';

        const dockStatus = document.getElementById('liar-dock-status');
        if (dockStatus) dockStatus.style.display = 'none';

        const voteFooter = document.getElementById('liar-p4-vote-footer');
        if (voteFooter) voteFooter.style.display = 'flex';

        const stageBadge = document.getElementById('liar-stage-badge');
        if (stageBadge) stageBadge.textContent = '용의자 체포 투표 (1인 지목)';

        const turnPill = document.getElementById('liar-turn-pill');
        const speakerStrong = document.getElementById('liar-speaker-name');
        if (turnPill) turnPill.textContent = '투표 중';
        if (speakerStrong) speakerStrong.textContent = '용의자 지목';

        const timerLabel = document.getElementById('liar-timer-label');
        if (timerLabel) timerLabel.textContent = '체포 투표 남은 시간';

        const targetNameEl = document.getElementById('liar-voted-target-name');
        if (targetNameEl) targetNameEl.textContent = '선택 안 됨';

        // 발언자 하이라이트 해제
        document.querySelectorAll('.dossier-card').forEach(c => c.classList.remove('is-speaker', 'is-vote-target'));

        // [체포 영장 집행] 버튼 이벤트 바인딩
        const voteConfirmBtn = document.getElementById('liar-vote-confirm-btn');
        if (voteConfirmBtn) {
            voteConfirmBtn.onclick = () => {
                if (!liarSelectedVoteTarget) {
                    if (window.showToast) window.showToast('체포할 용의자 카드를 먼저 선택하세요!');
                    return;
                }
                socket.emit('vote liar', liarSelectedVoteTarget);

                const targetCard = document.getElementById(`liar-dossier-${liarSelectedVoteTarget}`);
                if (targetCard) targetCard.classList.add('is-arrested');

                voteFooter.style.display = 'none';
                if (window.soundManager && typeof window.soundManager.play === 'function') {
                    window.soundManager.play('cardDeal');
                }
            };
        }
    });

    socket.on('liar player voted', (playerId) => {
        if (!window.liarVotes) window.liarVotes = {};
        window.liarVotes[playerId] = true;
        const checkBadge = document.getElementById(`liar-vote-check-${playerId}`);
        if (checkBadge) {
            checkBadge.classList.add('is-voted');
            checkBadge.style.display = 'flex';
        }
    });

    // --- [피처 개편 4] 라이어 검거 성공 시 최후의 추리 & 실시간 타이핑 중계 ---
    socket.on('final guess phase', (data) => {
        window.isGamePlaying = false;

        const boardLayer = document.getElementById('liar-phase-board-layer');
        if (boardLayer) boardLayer.classList.remove('mode-voting');

        const inputFooter = document.getElementById('liar-p3-input-footer');
        const voteFooter = document.getElementById('liar-p4-vote-footer');
        const dockStatus = document.getElementById('liar-dock-status');
        if (inputFooter) inputFooter.style.display = 'none';
        if (voteFooter) voteFooter.style.display = 'none';
        if (dockStatus) dockStatus.style.display = 'none';

        const stageBadge = document.getElementById('liar-stage-badge');
        const turnPill = document.getElementById('liar-turn-pill');
        const speakerStrong = document.getElementById('liar-speaker-name');
        const safeLiarName = window.escapeHtml ? window.escapeHtml(data.liarName || '라이어') : (data.liarName || '라이어');
        const safeCat = window.escapeHtml ? window.escapeHtml(data.category || '비공개') : (data.category || '비공개');
        if (stageBadge) stageBadge.textContent = '라이어 검거 · 최후의 추리';
        if (turnPill) turnPill.textContent = '역전 기회';
        if (speakerStrong) speakerStrong.textContent = `${safeLiarName} 추리 중`;

        const modal = document.getElementById('liar-final-guess-modal');
        if (!modal) return;
        modal.style.display = 'flex';

        if (socket.id === data.liarId) {
            modal.innerHTML = `
                <div class="liar-final-card is-liar-turn">
                    <div class="liar-final-tab">라이어 검거</div>
                    <div class="liar-final-header">
                        <span class="liar-final-stamp">ARRESTED · 검거됨</span>
                        <span class="liar-final-cat">단서 분류: ${safeCat}</span>
                    </div>
                    <h3 class="liar-final-title">정체가 발각되었습니다!</h3>
                    <p class="liar-final-desc">지금까지 들은 진술을 바탕으로 <strong>진짜 제시어</strong>를 맞히면 역전 승리합니다.</p>
                    <div class="liar-final-input-row">
                        <input type="text" id="final-guess-input" class="liar-final-input" maxlength="20" placeholder="제시어를 입력하세요" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
                        <button type="button" id="final-guess-btn" class="liar-final-submit-btn">정답 제출</button>
                    </div>
                </div>
            `;

            setTimeout(() => {
                const guessInput = document.getElementById('final-guess-input');
                const finalBtn = document.getElementById('final-guess-btn');

                if (guessInput) {
                    guessInput.focus();
                    guessInput.addEventListener('input', () => {
                        socket.emit('final guess typing', guessInput.value);
                    });
                }

                const submitAction = () => {
                    const val = guessInput ? guessInput.value.trim() : '';
                    if (!val) {
                        if (window.showToast) window.showToast('정답을 입력해 주세요!', 'warning');
                        return;
                    }
                    socket.emit('submit final guess', val);
                    modal.innerHTML = `
                        <div class="liar-final-card">
                            <div class="liar-final-tab">라이어 검거</div>
                            <div class="liar-final-header">
                                <span class="liar-final-stamp">제출 완료</span>
                                <span class="liar-final-cat">단서 분류: ${safeCat}</span>
                            </div>
                            <div class="liar-final-result-body">
                                <div class="liar-final-answer-block">
                                    <span class="liar-final-sub-label">제출한 답안</span>
                                    <span id="final-submitted-word" class="liar-final-word-val">${window.escapeHtml ? window.escapeHtml(val) : val}</span>
                                </div>
                                <div id="final-real-word-block" class="liar-final-real-block">
                                    <span class="liar-final-sub-label">실제 제시어</span>
                                    <span id="final-real-word-val" class="liar-final-word-val"></span>
                                </div>
                            </div>
                            <span id="final-verdict-seal" class="liar-final-verdict-seal"></span>
                        </div>
                    `;
                };

                if (finalBtn) finalBtn.onclick = submitAction;
                if (guessInput) {
                    guessInput.addEventListener('keyup', (e) => {
                        if (e.key === 'Enter') submitAction();
                    });
                }
            }, 50);
        } else {
            modal.innerHTML = `
                <div class="liar-final-card">
                    <div class="liar-final-tab">라이어 검거</div>
                    <div class="liar-final-header">
                        <span class="liar-final-stamp">검거 완료</span>
                        <span class="liar-final-cat">단서 분류: ${safeCat}</span>
                    </div>
                    <h3 class="liar-final-title">라이어 <strong>${safeLiarName}</strong> 검거!</h3>
                    <p class="liar-final-desc">라이어가 제시어를 추리하고 있습니다. 정답을 맞히면 <strong>시민 패배</strong>입니다.</p>
                    <div class="liar-live-typing-box">
                        <span class="liar-live-typing-label">실시간 입력 중계</span>
                        <div id="live-typing-chars" class="liar-live-typing-chars">(입력 대기 중...)</div>
                    </div>
                </div>
            `;
        }
    });

    // --- [피처 개편 5] 라운드 마감 시 증거 칩 저울 쇼다운 연출 ---
    socket.on('liar showdown start', (data) => {
        getShowdownAudioCtx();
        runLiarShowdownSequence((data && data.votes) ? data.votes : {});
    });

    socket.on('liar arrest reveal', (data) => {
        if (!data || (!data.isTie && !data.targetId)) return;

        const speakerStrong = document.getElementById('liar-speaker-name');
        if (speakerStrong) {
            if (data.isTie) {
                speakerStrong.textContent = '동표 발생! 용의자를 체포하지 못했습니다.';
            } else {
                speakerStrong.textContent = data.isLiar
                    ? `${data.targetName || '용의자'}님은 라이어였습니다!`
                    : `${data.targetName || '용의자'}님은 시민이었습니다...`;
            }
        }
        const stageBadge = document.getElementById('liar-stage-badge');
        if (stageBadge) {
            if (data.isTie) {
                stageBadge.textContent = '동표 — 체포 불발';
            } else {
                stageBadge.textContent = data.isLiar ? '라이어 검거 성공' : '오검거 — 라이어 생존';
            }
        }

        document.querySelectorAll('.liar-arrest-reveal-overlay').forEach(el => el.remove());

        const esc = window.escapeHtml || (s => String(s ?? ''));
        const buildDossierFocusHtml = (opts) => {
            const mascotSvg = window.buildMascotSvg ? window.buildMascotSvg(opts.color || '#FC944D', opts.costume || []) : '';
            const roleClass = opts.isLiar ? 'role-liar' : 'role-citizen';
            const stampText = opts.isLiar ? '라이어' : '시민';
            const stampClass = opts.isLiar ? 'liar' : 'citizen';
            return `
                <div id="${opts.id}" class="liar-entry-pass liar-reveal-pass ${roleClass} ${opts.collapsed ? 'is-collapsed' : ''}">
                    <div class="liar-pass-header">
                        <div class="liar-pass-hole"></div>
                        <div class="liar-pass-header-meta">
                            <span>INVESTIGATION PASS</span>
                            <span class="${opts.highlightRight ? 'is-arrested-txt' : ''}">${esc(opts.subRight || opts.subLeft || '')}</span>
                        </div>
                    </div>
                    <div class="liar-pass-body">
                        <div class="liar-pass-avatar">${mascotSvg}</div>
                        <div class="liar-pass-identity">
                            <strong>${esc(opts.name || '유저')}</strong>
                        </div>
                    </div>
                    <div class="liar-reveal-seal ${stampClass}">${stampText}</div>
                </div>
            `;
        };

        const overlay = document.createElement('div');
        overlay.className = 'liar-arrest-reveal-overlay';

        const cardsHtml = data.isTie
            ? buildDossierFocusHtml({
                id: 'liar-reveal-target',
                subLeft: '실제 라이어',
                subRight: '동표 · 체포 불발',
                highlightRight: true,
                name: data.liarName,
                color: data.liarColor,
                costume: data.liarCostume,
                isLiar: true,
                collapsed: false
            })
            : (data.isLiar
                ? buildDossierFocusHtml({
                    id: 'liar-reveal-target',
                    subLeft: '용의자 서류',
                    subRight: '최다 득표',
                    highlightRight: true,
                    name: data.targetName,
                    color: data.targetColor,
                    costume: data.targetCostume,
                    isLiar: true,
                    collapsed: false
                })
                : (
                    buildDossierFocusHtml({
                        id: 'liar-reveal-target',
                        subLeft: '용의자 서류',
                        subRight: '최다 득표',
                        highlightRight: true,
                        name: data.targetName,
                        color: data.targetColor,
                        costume: data.targetCostume,
                        isLiar: false,
                        collapsed: false
                    }) +
                    buildDossierFocusHtml({
                        id: 'liar-reveal-real-liar',
                        subLeft: '실제 정체',
                        subRight: '',
                        highlightRight: false,
                        name: data.liarName,
                        color: data.liarColor,
                        costume: data.liarCostume,
                        isLiar: true,
                        collapsed: true
                    })
                ));

        overlay.innerHTML = `<div class="liar-reveal-stage">${cardsHtml}</div>`;
        const hostLayer = document.getElementById('liar-phase-board-layer') || document.body;
        hostLayer.appendChild(overlay);

        const targetEl = document.getElementById('liar-reveal-target');
        const realLiarEl = document.getElementById('liar-reveal-real-liar');

        showdownTimers.push(setTimeout(() => {
            overlay.classList.add('is-visible');
            if (targetEl) targetEl.classList.add('is-focus');
        }, 40));

        showdownTimers.push(setTimeout(() => {
            if (targetEl) targetEl.classList.add('is-stamped', 'is-recoil');
            if (window.soundManager && typeof window.soundManager.play === 'function') {
                window.soundManager.play('stamp');
            }
        }, 700));

        if (!data.isTie && !data.isLiar && realLiarEl) {
            showdownTimers.push(setTimeout(() => {
                realLiarEl.classList.remove('is-collapsed');
            }, 1550));
            showdownTimers.push(setTimeout(() => {
                realLiarEl.classList.add('is-focus');
            }, 1700));
            showdownTimers.push(setTimeout(() => {
                realLiarEl.classList.add('is-stamped', 'is-recoil');
                if (window.soundManager && typeof window.soundManager.play === 'function') {
                    window.soundManager.play('stamp');
                }
            }, 2350));
        }
    });

    function resetLiarBoardForNewRound() {
        cleanupShowdownAnimation();
        liarSpeechesMap = {};
        liarSpeechTimingsMap = {};
        liarConfirmedSet = new Set();
        liarSelectedVoteTarget = null;
        isTurnPhaseActive = false;
        window.currentTurnOrder = [];

        const p1List = document.getElementById('liar-p1-confirm-list');
        if (p1List) p1List.innerHTML = '';

        const secretModal = document.getElementById('secret-modal');
        if (secretModal) secretModal.classList.remove('is-open');

        clearLiarVictoryOverlay();
        const secretTrigger = document.getElementById('secret-folder-trigger');
        if (secretTrigger) secretTrigger.classList.remove('is-pressed');

        const resultModal = document.getElementById('liar-round-result-modal');
        if (resultModal) {
            resultModal.style.display = 'none';
            resultModal.innerHTML = '';
        }

        const p1Layer = document.getElementById('liar-phase-1-layer');
        if (p1Layer) {
            p1Layer.style.display = 'flex';
            p1Layer.classList.remove('is-opened', 'is-leaving');
        }
        const p1Envelope = document.getElementById('liar-p1-envelope');
        if (p1Envelope) p1Envelope.classList.remove('opening');

        const boardLayer = document.getElementById('liar-phase-board-layer');
        if (boardLayer) {
            boardLayer.style.display = 'none';
            boardLayer.classList.remove('mode-voting');
            boardLayer.classList.add('is-role-confirm-wait');
        }

        const p3Footer = document.getElementById('liar-p3-input-footer');
        if (p3Footer) p3Footer.style.display = 'none';

        const p4Footer = document.getElementById('liar-p4-vote-footer');
        if (p4Footer) p4Footer.style.display = 'none';

        document.querySelectorAll('.dossier-card').forEach(c => {
            c.classList.remove('is-vote-target', 'is-speaker', 'is-active-speaker', 'is-arrested', 'is-peeking', 'is-holding');
        });
        document.querySelectorAll('.speech-line').forEach(l => l.classList.remove('is-just-recorded'));
        document.querySelectorAll('.tally-vote-badge-row, .tally-warrant-mark').forEach(el => el.remove());
    }

    function renderRoundOverView(result) {
        if (!result) return;
        cleanupShowdownAnimation();
        stopLiarPhaseBanner();
        window.isGamePlaying = false;

        // 서버 최신 통계에서 점수 동기화 및 도트 갱신
        if (result && result.stats && Array.isArray(result.stats)) {
            if (!window.gameScores) window.gameScores = {};
            result.stats.forEach(s => {
                window.gameScores[s.id] = s.score;
            });
            // 백그라운드 슬롯 도트 즉시 최신화
            if (window.roomPlayers && window.renderLiarUsers) {
                window.renderLiarUsers(window.roomPlayers, amIHost);
            }
        }

        const isWordMode = (result.subMode === 'word');
        const esc = window.escapeHtml || (s => s);
        const targetGroups = {};
        if (currentUsers && currentUsers.length > 0) {
            currentUsers.forEach(u => {
                targetGroups[u.id] = {
                    name: u.name,
                    voters: [],
                    tally: 0
                };
            });
        } else if (result.playerNames) {
            Object.keys(result.playerNames).forEach(pid => {
                targetGroups[pid] = {
                    name: result.playerNames[pid],
                    voters: [],
                    tally: 0
                };
            });
        }

        if (result.votes) {
            const statLookup = {};
            (result.stats || []).forEach(s => { statLookup[s.id] = s; });
            (window.roomPlayers || currentUsers || []).forEach(u => {
                if (!statLookup[u.id]) statLookup[u.id] = u;
            });
            for (let voterId in result.votes) {
                const targetId = result.votes[voterId];
                if (targetGroups[targetId]) {
                    const voterName = (result.playerNames && result.playerNames[voterId]) || '알수없음';
                    const voterInfo = statLookup[voterId] || {};
                    targetGroups[targetId].voters.push({
                        id: voterId,
                        name: voterName,
                        color: voterInfo.color || '#FC944D',
                        costume: voterInfo.costume || []
                    });
                    targetGroups[targetId].tally++;
                }
            }
        }

        let maxVoteTally = 0;
        Object.keys(targetGroups).forEach(pid => {
            if (targetGroups[pid].tally > maxVoteTally) {
                maxVoteTally = targetGroups[pid].tally;
            }
        });

        const targetWins = window.winTarget || 3;
        const scoresBoardHtml = `
            <div class="liar-result-section" style="margin-top: 8px; padding: 8px 12px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 6px;">
                    <h4 class="liar-result-sec-title" style="margin: 0;">
                        누적 스코어 <span class="liar-result-sec-sub">(목표 ${targetWins}승)</span>
                    </h4>
                </div>
                <div class="liar-result-scores-grid">
                    ${(result.stats || []).map(s => {
                        const mascotSvg = window.buildMascotSvg ? window.buildMascotSvg(s.color || '#FC944D', s.costume || []) : '';
                        let dotsHtml = '';
                        for (let i = 0; i < targetWins; i++) {
                            const isFilled = i < s.score;
                            dotsHtml += `<span class="liar-result-dot ${isFilled ? 'filled' : ''}"></span>`;
                        }
                        return `
                            <div class="liar-result-score-card">
                                <div style="width:24px; height:24px; flex-shrink:0;">${mascotSvg}</div>
                                <div style="flex:1; min-width:0;">
                                    <div class="liar-result-player-name">${esc(s.name)}</div>
                                    <div style="display:flex; align-items:center; gap:4px;">${dotsHtml}</div>
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        `;

        const roundTitle = result.citizensWon ? '시민 승리' : '라이어 승리';
        const roundTitleColor = result.citizensWon ? '#10b981' : '#ef4444';
        const isMultiLap = (result.maxLaps || 1) > 1;
        const orderedPids = (result.turnOrder && result.turnOrder.length > 0)
            ? result.turnOrder
            : Object.keys(targetGroups);

        const cardsGridHtml = orderedPids.map(pid => {
            const name = esc((result.playerNames && result.playerNames[pid]) || targetGroups[pid]?.name || '알수없음');
            const statObj = (result.stats || []).find(s => s.id === pid);
            const isPlayerLiar = statObj
                ? !!statObj.isLiar
                : (result.playerNames && result.playerNames[pid] === result.liarName);

            const roleFlagHtml = isPlayerLiar
                ? '<span class="liar-card-role-tag liar">라이어</span>'
                : '<span class="liar-card-role-tag citizen">시민</span>';

            const userColor = statObj?.color || '#FC944D';
            const userCostume = statObj?.costume || [];
            const mascotSvg = window.buildMascotSvg ? window.buildMascotSvg(userColor, userCostume) : '';

            const lapList = (result.submissionsByLap && Array.isArray(result.submissionsByLap[pid]))
                ? result.submissionsByLap[pid]
                : (result.submissions && result.submissions[pid] ? [result.submissions[pid]] : []);

            const fmtSpeech = (raw) => {
                const trimmed = (raw || '').trim();
                return trimmed ? esc(trimmed) : '<span class="res-txt-empty">(미진술)</span>';
            };
            let speechInnerHtml = '';
            if (isMultiLap) {
                const desc1 = fmtSpeech(lapList[0]);
                const desc2 = fmtSpeech(lapList[1]);
                speechInnerHtml = `
                    <div class="liar-res-speech-line turn-1"><span class="res-idx">1차</span><span class="res-txt">${desc1}</span></div>
                    <div class="liar-res-speech-line turn-2"><span class="res-idx">2차</span><span class="res-txt">${desc2}</span></div>
                `;
            } else {
                const raw1 = lapList[0] || (result.submissions && result.submissions[pid]) || '';
                const desc1 = fmtSpeech(raw1);
                speechInnerHtml = `
                    <div class="liar-res-speech-line turn-1"><span class="res-idx">발언</span><span class="res-txt">${desc1}</span></div>
                `;
            }

            const tInfo = targetGroups[pid] || { tally: 0, voters: [] };
            const isTopVoted = (tInfo.tally === maxVoteTally && maxVoteTally > 0);
            let voterChipsHtml = '';
            if (tInfo.tally > 0) {
                const avatarChips = tInfo.voters.map(v => {
                    const vSvg = window.buildMascotSvg ? window.buildMascotSvg(v.color, v.costume) : '';
                    return `<span class="res-voter-mini-chip" style="border-color:${esc(v.color)};" title="${esc(v.name)}">${vSvg}</span>`;
                }).join('');
                voterChipsHtml = `
                    <div class="liar-res-vote-badge ${isTopVoted ? 'top-voted' : ''}">
                        <span class="res-vote-count">${tInfo.tally}표</span>
                        <div class="res-voter-avatar-stack">${avatarChips}</div>
                    </div>
                `;
            } else {
                voterChipsHtml = `
                    <div class="liar-res-vote-badge is-zero">
                        <span class="res-vote-count">0표</span>
                        <span class="res-vote-zero">득표 없음</span>
                    </div>
                `;
            }

            return `
                <div class="liar-result-player-box ${isPlayerLiar ? 'is-liar-card' : ''}">
                    <div class="liar-res-card-top">
                        <div class="liar-res-card-avatar">${mascotSvg}</div>
                        <div class="liar-res-card-info">
                            <div class="liar-res-card-name-row">
                                <span class="liar-res-card-name">${name}</span>
                                ${roleFlagHtml}
                            </div>
                        </div>
                    </div>
                    <div class="liar-res-card-speeches ${isMultiLap ? '' : 'is-single-lap'}">
                        ${speechInnerHtml}
                    </div>
                    ${voterChipsHtml}
                </div>
            `;
        }).join('');

        const finalGuessStatHtml = result.finalGuess ? `
            <div class="liar-key-stat-box">
                <span class="liar-key-stat-label">최후 추리</span>
                <span class="liar-key-stat-val ${result.finalGuessCorrect ? 'reveal-liar' : 'reveal-citizen'}">${esc(result.finalGuess)}</span>
            </div>
        ` : '';

        const keyStatsRightHtml = isWordMode ? `
            <div class="liar-key-stat-box">
                <span class="liar-key-stat-label">라이어</span>
                <span class="liar-key-stat-val reveal-liar">${esc(result.liarName || '')}</span>
            </div>
            <div class="liar-key-stat-box">
                <span class="liar-key-stat-label">시민 단어</span>
                <span class="liar-key-stat-val reveal-word">${esc(result.word || '')}</span>
            </div>
            <div class="liar-key-stat-box">
                <span class="liar-key-stat-label">라이어 단어</span>
                <span class="liar-key-stat-val reveal-subword">${esc(result.liarWord || '알 수 없음')}</span>
            </div>
            ${finalGuessStatHtml}
        ` : `
            <div class="liar-key-stat-box">
                <span class="liar-key-stat-label">라이어</span>
                <span class="liar-key-stat-val reveal-liar">${esc(result.liarName || '')}</span>
            </div>
            <div class="liar-key-stat-box">
                <span class="liar-key-stat-label">제시어</span>
                <span class="liar-key-stat-val reveal-word">${esc(result.word || '')}</span>
            </div>
            ${finalGuessStatHtml}
        `;

        const buildResultShellHtml = (footerHtml) => `
            <div class="liar-result-shell">
                <div class="liar-result-folder-tab">사건 결과 보고서</div>
                <div class="liar-glass-panel liar-result-panel" style="max-width: 900px; width: 100%; max-height: 82vh; overflow-y: auto;">
                    <div class="liar-res-headline-row">
                        <div class="liar-res-title-group">
                            <span class="liar-result-title" style="color: ${roundTitleColor}; font-size: 1.45rem; font-weight: 900; margin: 0;">${roundTitle}</span>
                            <span class="liar-result-msg" style="font-size: 0.9rem; margin: 0;">${esc(result.message || '')}</span>
                        </div>
                        <div class="liar-res-key-stats">
                            ${keyStatsRightHtml}
                        </div>
                    </div>

                    <div class="liar-result-cards-grid">
                        ${cardsGridHtml}
                    </div>

                    ${scoresBoardHtml}

                    <div style="margin-top: 10px; flex-shrink: 0; text-align: center;">
                        ${footerHtml}
                    </div>
                </div>
            </div>
        `;

        const finalGuessModal = document.getElementById('liar-final-guess-modal');
        if (finalGuessModal) {
            finalGuessModal.style.display = 'none';
            finalGuessModal.innerHTML = '';
        }

        const resultModal = document.getElementById('liar-round-result-modal');
        const targetContainer = resultModal || playerUI;

        if (result.isFinalGameOver) {
            if (resultModal) {
                resultModal.style.display = 'flex';
            }
            targetContainer.innerHTML = buildResultShellHtml(`
                <button id="btn-view-final-result" class="liar-next-round-btn">최종 결과 보러가기</button>
            `);


            const onConfirmResult = () => {
                socket.emit('confirm result');

                // [이슈 23] 방장은 확인 즉시 게임 초기화도 처리
                if (amIHost) {
                    socket.emit('restart liar game');
                } else {
                    // [이슈 30 해결] 게스트는 방장이 게임 초기화하기 전에 스스로 대기방 UI로 복구 처리하여 갇힘 방지
                    setTimeout(() => {
                        window.liarVotes = {};
                        window.gameScores = {};
                        liarGameStarted = false;
                        resetLiarBoardForNewRound();

                        document.body.classList.remove('game-mode-liar', 'game-theme-liar');

                        const mainWrapper = document.getElementById('main-wrapper');
                        if (mainWrapper) {
                            mainWrapper.className = mainWrapper.className.replace(/\bplayers-\d+\b/g, '').trim();
                        }

                        setupArea.style.display = 'none';
                        waitingArea.style.display = 'none';

                        if (window.gameType === 'liar' && typeof window.returnToWaitingStage === 'function') {
                            window.returnToWaitingStage();
                        } else if (typeof showContainer === 'function') {
                            showContainer('lobby-container');
                        }

                        const players = window.roomPlayers || currentUsers || [];
                        if (window.gameType === 'liar' && players.length > 0) {
                            window.updateLiarRoleUI(amIHost);
                            window.renderLiarUsers(window.roomPlayers, amIHost);
                        }
                    }, 500);
                }
            };

            const viewFinalBtn = document.getElementById('btn-view-final-result');
            if (viewFinalBtn) {
                viewFinalBtn.onclick = () => {
                    if (resultModal) {
                        resultModal.style.display = 'none';
                        resultModal.innerHTML = '';
                    }
                    const findCostume = (id, c) => {
                        if (Array.isArray(c) && c.length > 0) return c;
                        const found = (window.roomPlayers || currentUsers || []).find(p => p.id === id);
                        return (found && Array.isArray(found.costume)) ? found.costume : [];
                    };

                    const formattedStats = (result.stats || []).map(s => ({
                        id: s.id,
                        name: s.name,
                        color: s.color || '#FC944D',
                        costume: findCostume(s.id, s.costume),
                        stat1: `${s.score}승`,
                        stat2: s.stat2Text || '-',
                        isWinner: result.winner && s.id === result.winner.id
                    }));

                    const winnerObj = result.winner ? {
                        id: result.winner.id,
                        name: result.winner.name,
                        color: result.winner.color || '#fbbf24',
                        costume: findCostume(result.winner.id, result.winner.costume),
                        scoreText: `${result.winner.name} 우승!`
                    } : null;

                    const openFinalModal = () => window.showGameResultModal({
                        mode: 'liar',
                        modeName: '라이어 게임',
                        customTitle: '최종 수사 보고서',
                        winner: winnerObj,
                        stat1Header: '최종 승수',
                        stat2Header: '검거 성공률',
                        rules: [
                            '1위: 목표 승수 선착순 달성 (우승)',
                            '2위 이하: 누적 승수가 높은 순서',
                            '승수 동점 시: 라이어 검거(지목) 성공률이 높은 순'
                        ],
                        stats: formattedStats,
                        history: result.history || [],
                        onConfirm: onConfirmResult
                    });

                    playLiarVictoryNewspaper(result, winnerObj, openFinalModal);
                };
            }
            return;
        }

        // 라운드 종료 통계 렌더링
        const hostDisplay = amIHost ? 'block' : 'none';
        const guestDisplay = amIHost ? 'none' : 'block';

        const btnHtml = `
            <div id="host-buttons" style="display: ${hostDisplay};">
                <button id="next-round-btn" class="liar-next-round-btn">다음 라운드 시작 (방장)</button>
            </div>
            <div id="guest-text" style="display: ${guestDisplay};">
                <div style="color: #5C432D; font-size: 0.92rem; font-weight: 800; margin-top: 6px;">
                    방장이 다음 라운드를 시작할 때까지 대기 중...
                </div>
            </div>
        `;

        if (resultModal) {
            resultModal.style.display = 'flex';
        }

        targetContainer.innerHTML = buildResultShellHtml(btnHtml);

        setTimeout(() => {
            const nextBtn = document.getElementById('next-round-btn');
            if (nextBtn) {
                nextBtn.onclick = () => {
                    if (resultModal) {
                        resultModal.style.display = 'none';
                        resultModal.innerHTML = '';
                    }
                    resetLiarBoardForNewRound();
                    socket.emit('next liar round');
                };
            }
        }, 50);
    }

    socket.on('round over', (result) => {
        renderRoundOverView(result);
    });

    socket.on('final guess result', (data) => {
        if (!data) return;
        const modal = document.getElementById('liar-final-guess-modal');
        if (!modal || modal.style.display === 'none') return;

        const esc = window.escapeHtml || (s => String(s ?? ''));
        const safeLiarName = esc(data.liarName || '라이어');
        const safeGuess = esc(data.guessWord || '');
        const safeReal = esc(data.realWord || '');
        const isCorrect = !!data.isCorrect;

        let card = modal.querySelector('.liar-final-card');
        // 관전자 화면이면 실시간 중계 카드를 판정 모드로 전환
        if (!card || !document.getElementById('final-real-word-block')) {
            modal.innerHTML = `
                <div class="liar-final-card">
                    <div class="liar-final-tab">라이어 검거</div>
                    <div class="liar-final-header">
                        <span class="liar-final-stamp">최후의 추리</span>
                        <span class="liar-final-cat">라이어 · ${safeLiarName}</span>
                    </div>
                    <div class="liar-final-result-body">
                        <div class="liar-final-compare-box is-submitted">
                            <span class="liar-final-sub-label">제출한 답안</span>
                            <span id="final-submitted-word" class="liar-final-word-val">${safeGuess}</span>
                        </div>
                        <div class="liar-final-vs-badge">VS</div>
                        <div id="final-real-word-block" class="liar-final-compare-box is-real">
                            <span class="liar-final-sub-label">실제 제시어</span>
                            <span id="final-real-word-val" class="liar-final-word-val">${safeReal}</span>
                        </div>
                    </div>
                    <span id="final-verdict-seal" class="liar-final-verdict-seal"></span>
                </div>
            `;
            card = modal.querySelector('.liar-final-card');
        } else {
            const subEl = document.getElementById('final-submitted-word');
            const realEl = document.getElementById('final-real-word-val');
            if (subEl) subEl.textContent = data.guessWord || '';
            if (realEl) realEl.textContent = data.realWord || '';
        }

        const subWordEl = document.getElementById('final-submitted-word');
        const sealEl = document.getElementById('final-verdict-seal');
        if (subWordEl && !isCorrect) {
            subWordEl.classList.add('is-strike-ready');
        }
        if (sealEl) {
            sealEl.className = `liar-final-verdict-seal ${isCorrect ? 'win-liar' : 'win-citizen'}`;
            sealEl.textContent = isCorrect ? '정답 · 라이어 승' : '오답 · 시민 승';
        }

        showdownTimers.push(setTimeout(() => {
            if (card) card.classList.add('step-reveal');
        }, 550));

        showdownTimers.push(setTimeout(() => {
            if (card) {
                card.classList.add('step-verdict', 'is-recoil', isCorrect ? 'verdict-liar' : 'verdict-citizen');
            }
            if (window.soundManager && typeof window.soundManager.play === 'function') {
                window.soundManager.play('stamp');
            }
        }, 1250));
    });

    // 라이어 최후의 추리 실시간 단어 중계 처리
    socket.on('final guess typing update', (data) => {
        const charsDiv = document.getElementById('live-typing-chars');
        if (!charsDiv) return;

        const word = data.partialWord || '';
        const prevLen = charsDiv.querySelectorAll('span.liar-char').length;

        if (!word) {
            charsDiv.textContent = '(입력 대기 중...)';
            return;
        }

        if (prevLen === 0 || word.length < prevLen) {
            charsDiv.innerHTML = '';
            for (let i = 0; i < word.length; i++) {
                const span = document.createElement('span');
                span.className = 'liar-char';
                span.textContent = word[i] === ' ' ? '\u00A0' : word[i];
                span.style.cssText = 'display: inline-block; opacity: 1;';
                charsDiv.appendChild(span);
            }
        } else {
            const spans = charsDiv.querySelectorAll('span.liar-char');
            for (let i = 0; i < prevLen; i++) {
                spans[i].textContent = word[i] === ' ' ? '\u00A0' : word[i];
            }

            for (let i = prevLen; i < word.length; i++) {
                const span = document.createElement('span');
                span.className = 'liar-char';
                span.textContent = word[i] === ' ' ? '\u00A0' : word[i];
                span.style.cssText = `
                    display: inline-block;
                    opacity: 0;
                    transform: translateY(-6px);
                    animation: liarCharDrop 0.18s ease forwards;
                `;
                charsDiv.appendChild(span);
            }
        }
    });

    // --- 1라운드 및 다음 라운드 시작 시 3초 카운트다운 연출 및 보드 동기화 ---
    socket.on('liar game countdown start', (seconds) => {
        if (typeof showContainer === 'function') showContainer('liar-container');
        setupArea.style.display = 'none';
        waitingArea.style.display = 'none';
        resetLiarBoardForNewRound();
        lastRoleData = null;
        mySubmittedDescs = [];
        allPlayersDescs = {};
        isTurnPhaseActive = false;
        isRoleHeaderMasked = false;

        document.body.classList.add('game-mode-liar');

        // 3초 카운트다운 연출 실행
        if (window.playStartCountdown) {
            window.playStartCountdown();
        }

        // 카드 배치 활성화를 위해 렌더링 동기화
        liarGameStarted = true;
        window.renderLiarUsers(window.roomPlayers, amIHost);
    });

    socket.on('liar game countdown tick', (seconds) => {
        // 3D 카드 플립 우회하므로 아무것도 하지 않음 (타이머 충돌 방지)
    });

    function updateLiarLobbySettingsUI(settings) {
        const previewEl = document.getElementById('liar-lobby-settings-preview');
        const hostPreviewEl = document.getElementById('liar-host-settings-preview');
        if (!settings) return;

        const categoriesText = settings.selectedCategories && settings.selectedCategories.length > 0
            ? settings.selectedCategories.join(', ')
            : "전체 랜덤";
        const descRoundsText = settings.descRounds === 1 ? '1바퀴' : '2바퀴';

        const html = `
            <div class="lobby-settings-title" style="justify-content: center; font-size: 0.95rem; margin-bottom: 14px; color: #ff7675; font-weight: 800; border-bottom: 1px solid rgba(255,118,117,0.15); padding-bottom: 6px;">게임 설정</div>
            <div class="lobby-settings-grid">
                <div class="lobby-settings-item">
                    <span class="lobby-settings-label">목표 승수</span>
                    <span class="lobby-settings-val"><span style="background: rgba(231, 76, 60, 0.12); border: 1px solid rgba(231, 76, 60, 0.3); color: #ff7675; padding: 2px 8px; border-radius: 6px; font-size: 0.8rem;">${settings.winTarget}승</span></span>
                </div>
                <div class="lobby-settings-item">
                    <span class="lobby-settings-label">설명 횟수</span>
                    <span class="lobby-settings-val"><span style="background: rgba(231, 76, 60, 0.12); border: 1px solid rgba(231, 76, 60, 0.3); color: #ff7675; padding: 2px 8px; border-radius: 6px; font-size: 0.8rem;">${descRoundsText}</span></span>
                </div>
                <div class="lobby-settings-item">
                    <span class="lobby-settings-label">선택 카테고리</span>
                    <span class="lobby-settings-val"><span style="background: rgba(231, 76, 60, 0.12); border: 1px solid rgba(231, 76, 60, 0.3); color: #ff7675; padding: 2px 8px; border-radius: 6px; font-size: 0.8rem; display: inline-block; max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${categoriesText}">${categoriesText}</span></span>
                </div>
            </div>
        `;
        if (previewEl) {
            previewEl.innerHTML = html;
            previewEl.style.display = 'block';
        }
        if (hostPreviewEl) {
            hostPreviewEl.innerHTML = html;
            hostPreviewEl.style.display = 'block';
        }
    }

    socket.on('lobby settings updated', (data) => {
        if (data && data.liar) {
            lastLiarSettings = data.liar;
            updateLiarLobbySettingsUI(data.liar);
        }
    });

    // 게임 완전히 재시작 시 록온 초기화 및 UI 전체 복원
    socket.on('game restarted', () => {
        stopLiarPhaseBanner();
        window.liarVotes = {};
        window.gameScores = {};
        liarGameStarted = false;
        isTurnPhaseActive = false;
        isRoleHeaderMasked = false;
        allPlayersDescs = {};
        resetLiarBoardForNewRound();

        document.body.classList.remove('game-mode-liar', 'game-theme-liar');

        const mainWrapper = document.getElementById('main-wrapper');
        if (mainWrapper) {
            mainWrapper.className = mainWrapper.className.replace(/\bplayers-\d+\b/g, '').trim();
        }

        // [이슈 28 해결] 구식 대기방 노출 차단
        setupArea.style.display = 'none';
        waitingArea.style.display = 'none';

        const players = window.roomPlayers || currentUsers || [];
        if (window.gameType === 'liar' && players.length > 0) {
            window.updateLiarRoleUI(amIHost);
            window.renderLiarUsers(window.roomPlayers, amIHost);
        }
    });

    // 소켓 타이머 연동 처리 (정통 파티게임형: 불필요한 줄글 배제하고 남은 초와 라운드만 직관 노출)
    socket.on('liar timer tick', (data) => {
        // 신규 상단 타이머 갱신
        const timerSec = document.getElementById('liar-timer-sec');
        if (timerSec) {
            timerSec.textContent = data.timeLeft + 's';
            timerSec.classList.toggle('is-urgent', data.timeLeft <= 5);
            if (data.timeLeft <= 5) {
                timerSec.style.color = '#FF6B5B';
            } else if (data.timeLeft <= 10) {
                timerSec.style.color = '#f1c40f';
            } else {
                timerSec.style.color = '#27ae60';
            }
        }
        const timerLabel = document.getElementById('liar-timer-label');
        if (timerLabel && data.lap) {
            timerLabel.textContent = '남은 시간';
        }
    });

    // --- [피처 개편 5] 새로고침(F5) 세션 복구 핸들러 (스타일 C 보드 & 기밀 열람 완전 복구) ---
    socket.on('restore liar state', (data) => {
        if (!data) return;
        if (window.soundManager) window.soundManager.playBgm('liar', 600);

        if (typeof showContainer === 'function') showContainer('liar-container');
        const gameTitleEl = document.getElementById('game-title');
        if (gameTitleEl) gameTitleEl.textContent = '라이어 게임';

        liarGameStarted = true;
        window.isGamePlaying = (data.status === 'submission' || data.status === 'playing');
        window.gameScores = data.scores || {};
        window.winTarget = data.winTarget || 3;
        window.liarVotes = data.votes || {};
        window.currentTurnOrder = Array.isArray(data.turnOrder) ? data.turnOrder : [];

        setupArea.style.display = 'none';
        waitingArea.style.display = 'none';
        resetLiarBoardForNewRound();

        document.body.classList.add('game-mode-liar', 'game-theme-liar');

        lastRoleData = data;
        currentMaxLaps = data.maxLaps === 1 ? 1 : 2;
        liarConfirmedSet = new Set(Array.isArray(data.confirmedIds) ? data.confirmedIds : []);
        liarSpeechTimingsMap = data.speechTimings || {};

        // 발언 기록 복구 (liarSpeechesMap)
        liarSpeechesMap = {};
        const byLap = data.submissionsByLap || {};
        for (const pid in byLap) {
            if (Array.isArray(byLap[pid])) {
                liarSpeechesMap[pid] = [...byLap[pid]];
            }
        }
        const subs = data.submissions || {};
        for (const pid in subs) {
            if (!liarSpeechesMap[pid] || liarSpeechesMap[pid].length === 0) {
                liarSpeechesMap[pid] = [subs[pid]];
            }
        }
        mySubmittedDescs = liarSpeechesMap[socket.id] ? [...liarSpeechesMap[socket.id]] : [];
        allPlayersDescs = { ...liarSpeechesMap };
        isTurnPhaseActive = (data.status === 'submission' && !data.isRolePhaseActive);

        // 내 역할 편지 / 기밀 열람(#secret-modal)용 데이터 채우기
        const rawUsers = (currentUsers && currentUsers.length) ? currentUsers : (window.roomPlayers || []);
        const meUser = rawUsers.find(u => u.id === socket.id) || { name: window.myName || '수사관', color: '#FC944D', costume: [] };
        const displayName = meUser.name || window.myName || '수사관';
        const turnOrder = window.currentTurnOrder.length ? window.currentTurnOrder : rawUsers.map(u => u.id);
        const myOrderIdx = turnOrder.indexOf(socket.id);
        const myOrderNum = myOrderIdx >= 0 ? myOrderIdx + 1 : 1;
        const totalPlayers = rawUsers.length || turnOrder.length || 1;
        const mascotSvg = window.buildMascotSvg ? window.buildMascotSvg(meUser.color, meUser.costume) : '';

        const recipientEl = document.getElementById('liar-p1-recipient');
        const letterToEl = document.getElementById('liar-p1-letter-to');
        const passNoEl = document.getElementById('liar-p1-pass-no');
        const passAvatarEl = document.getElementById('liar-p1-pass-avatar');
        const passNameEl = document.getElementById('liar-p1-pass-name');
        const passOrderEl = document.getElementById('liar-p1-pass-order');
        const letterBodyEl = document.getElementById('liar-p1-letter-body');

        if (recipientEl) recipientEl.textContent = `TO. ${displayName} 수사관 귀하`;
        if (letterToEl) letterToEl.textContent = `TO. ${displayName} 수사관 귀하`;
        if (passNoEl) passNoEl.textContent = `NO.${String(myOrderNum).padStart(2, '0')}`;
        if (passAvatarEl) passAvatarEl.innerHTML = mascotSvg;
        if (passNameEl) passNameEl.textContent = displayName;
        if (passOrderEl) passOrderEl.textContent = `${myOrderNum}번째 발언`;

        const safeCat = escapeLiarText(data.category || '비공개');
        const safeWord = escapeLiarText(data.word || '제시어');
        const isWordMode = (data.subMode === 'word');
        const showAsLiar = !!(data.isLiar && !isWordMode);
        if (letterBodyEl) {
            letterBodyEl.innerHTML = showAsLiar
                ? '본 사건은 극비 수사 회의입니다.<br>' +
                  '귀하는 오늘 밤 <span class="hl-role is-liar">라이어</span> 자격으로<br>' +
                  `<span class="hl-cat">${safeCat}</span> 분야의 단서 없이 임무에 합류합니다.<br>` +
                  '확인을 마친 뒤 정체를 숨긴 채 심문에 합류하십시오.'
                : '본 사건은 극비 수사 회의입니다.<br>' +
                  '귀하는 오늘 밤 <span class="hl-role">시민</span> 자격으로<br>' +
                  `<span class="hl-cat">${safeCat}</span> 분야의 단서 <span class="hl-word">${safeWord}</span> 을(를) 배정받았습니다.<br>` +
                  '확인을 마친 뒤 자리로 이동해 심문에 합류하십시오.';
        }

        // 상단 헤더 복구
        const modeChip = document.getElementById('liar-mode-chip');
        if (modeChip) {
            modeChip.textContent = isWordMode ? '라이어 워드' : '클래식';
            modeChip.classList.toggle('is-word-mode', isWordMode);
        }
        const catChip = document.getElementById('liar-category-chip');
        if (catChip) catChip.textContent = `단서: ${data.category || '비공개'}`;
        const timerSec = document.getElementById('liar-timer-sec');
        if (timerSec && data.timeLeft > 0) timerSec.textContent = `${data.timeLeft}s`;
        updateMyScoreChip();

        const p1Layer = document.getElementById('liar-phase-1-layer');
        const boardLayer = document.getElementById('liar-phase-board-layer');
        const bottomDock = document.getElementById('liar-bottom-dock');
        const p3Footer = document.getElementById('liar-p3-input-footer');
        const p4Footer = document.getElementById('liar-p4-vote-footer');
        const dockStatus = document.getElementById('liar-dock-status');
        const dockStatusText = document.getElementById('liar-dock-status-text');
        const stageBadge = document.getElementById('liar-stage-badge');
        const turnPill = document.getElementById('liar-turn-pill');
        const speakerStrong = document.getElementById('liar-speaker-name');

        const isRolePhase = (data.status === 'submission' && data.isRolePhaseActive);
        const alreadyConfirmed = liarConfirmedSet.has(socket.id);

        if (isRolePhase && !alreadyConfirmed) {
            // 페이즈 1 미확인 상태: 초대장 + 확인 버튼 정상 바인딩
            if (p1Layer) {
                p1Layer.style.display = 'flex';
                p1Layer.classList.remove('is-opened', 'is-leaving');
            }
            if (boardLayer) {
                boardLayer.style.display = 'none';
                boardLayer.classList.add('is-role-confirm-wait');
            }
            if (bottomDock) bottomDock.style.display = 'none';
            if (stageBadge) stageBadge.textContent = '페이즈 1: 기밀 역할 확인';

            const countEl = document.getElementById('liar-p1-confirm-count');
            const lampGroupEl = document.getElementById('liar-p1-lamp-group');
            if (countEl) countEl.textContent = `착석 인원 ${liarConfirmedSet.size} / ${totalPlayers}명`;
            if (lampGroupEl) {
                lampGroupEl.innerHTML = Array.from({ length: totalPlayers }, (_, idx) =>
                    `<span class="liar-lamp-dot ${idx < liarConfirmedSet.size ? 'is-on' : ''}"></span>`
                ).join('');
            }

            const envelopeEl = document.getElementById('liar-p1-envelope');
            let isEnvelopeOpening = false;
            if (envelopeEl) {
                envelopeEl.classList.remove('opening');
                envelopeEl.onclick = () => {
                    if (isEnvelopeOpening || (p1Layer && p1Layer.classList.contains('is-opened'))) return;
                    isEnvelopeOpening = true;
                    envelopeEl.classList.add('opening');
                    setTimeout(() => {
                        if (p1Layer) p1Layer.classList.add('is-opened');
                        isEnvelopeOpening = false;
                    }, 240);
                };
            }
            const confirmBtn = document.getElementById('liar-p1-confirm-btn');
            if (confirmBtn) {
                confirmBtn.disabled = false;
                confirmBtn.textContent = '확인 완료 (자리로 이동)';
                confirmBtn.onclick = () => {
                    confirmBtn.disabled = true;
                    socket.emit('confirm liar role');
                    startLiarPhase2Transition();
                };
            }
            return;
        }

        // 이미 확인 완료했거나 발언/투표/최후추리/결과 중이면 보드 레이어 즉시 복원
        if (p1Layer) {
            p1Layer.style.display = 'none';
            p1Layer.classList.remove('is-opened', 'is-leaving');
        }
        if (boardLayer) {
            boardLayer.style.display = 'flex';
            boardLayer.classList.toggle('is-role-confirm-wait', isRolePhase);
            boardLayer.classList.toggle('mode-voting', data.status === 'playing');
        }
        if (bottomDock) bottomDock.style.display = 'flex';

        window.renderLiarUsers(window.roomPlayers, amIHost);

        if (isRolePhase) {
            if (stageBadge) stageBadge.textContent = '수사관 착석 대기 중';
            if (turnPill) turnPill.textContent = '대기 중';
            if (speakerStrong) speakerStrong.textContent = '다른 수사관 확인 중';
            if (p3Footer) p3Footer.style.display = 'none';
            if (p4Footer) p4Footer.style.display = 'none';
            if (dockStatus) {
                dockStatus.style.display = 'flex';
                if (dockStatusText) dockStatusText.textContent = '다른 수사관들이 역할을 확인하고 있습니다.';
            }
        } else if (data.status === 'submission') {
            if (stageBadge) stageBadge.textContent = `진술 제${data.currentLap || 1}라운드 (${data.currentLap || 1}/${currentMaxLaps}바퀴)`;
            if (data.isMyTurn) {
                if (turnPill) turnPill.textContent = '내 차례';
                if (speakerStrong) speakerStrong.textContent = '내 진술 차례';
                if (dockStatus) dockStatus.style.display = 'none';
                if (p4Footer) p4Footer.style.display = 'none';
                if (p3Footer) p3Footer.style.display = 'flex';
                const speechInput = document.getElementById('liar-speech-input');
                if (speechInput) speechInput.focus();
            } else {
                if (turnPill) turnPill.textContent = '진술 중';
                if (speakerStrong) speakerStrong.textContent = `${data.currentTurnName || '수사관'} 진술`;
                if (p3Footer) p3Footer.style.display = 'none';
                if (p4Footer) p4Footer.style.display = 'none';
                if (dockStatus) {
                    dockStatus.style.display = 'flex';
                    if (dockStatusText) dockStatusText.textContent = `${data.currentTurnName || '다른 수사관'}의 진술을 확인하는 중입니다.`;
                }
            }
            if (data.currentTurnId) {
                const activeCard = document.getElementById(`liar-dossier-${data.currentTurnId}`);
                if (activeCard) activeCard.classList.add('is-active-speaker', 'is-speaker');
            }
        } else if (data.status === 'playing') {
            if (stageBadge) stageBadge.textContent = '용의자 체포 투표 (1인 지목)';
            if (turnPill) turnPill.textContent = '투표 중';
            if (speakerStrong) speakerStrong.textContent = '용의자 지목';
            if (p3Footer) p3Footer.style.display = 'none';

            if (data.votes) {
                for (const pid in data.votes) {
                    const checkBadge = document.getElementById(`liar-vote-check-${pid}`);
                    if (checkBadge) {
                        checkBadge.classList.add('is-voted');
                        checkBadge.style.display = 'flex';
                    }
                }
            }

            if (data.hasVoted) {
                if (p4Footer) p4Footer.style.display = 'none';
                if (dockStatus) {
                    dockStatus.style.display = 'flex';
                    if (dockStatusText) dockStatusText.textContent = '투표 완료. 다른 수사관의 투표를 기다리는 중...';
                }
            } else {
                if (dockStatus) dockStatus.style.display = 'none';
                if (p4Footer) p4Footer.style.display = 'flex';
                const voteConfirmBtn = document.getElementById('liar-vote-confirm-btn');
                if (voteConfirmBtn) {
                    voteConfirmBtn.onclick = () => {
                        if (!liarSelectedVoteTarget) {
                            if (window.showToast) window.showToast('체포할 용의자 카드를 먼저 선택하세요!');
                            return;
                        }
                        socket.emit('vote liar', liarSelectedVoteTarget);
                        const targetCard = document.getElementById(`liar-dossier-${liarSelectedVoteTarget}`);
                        if (targetCard) targetCard.classList.add('is-arrested');
                        if (p4Footer) p4Footer.style.display = 'none';
                    };
                }
            }
        } else if (data.status === 'final_guess') {
            if (p3Footer) p3Footer.style.display = 'none';
            if (p4Footer) p4Footer.style.display = 'none';
            if (dockStatus) {
                dockStatus.style.display = 'flex';
                if (dockStatusText) dockStatusText.textContent = '검거된 라이어가 최후의 추리를 진행 중입니다...';
            }
        } else if (data.status === 'ROUND_OVER' && data.lastRoundResult) {
            renderRoundOverView(data.lastRoundResult);
        }
    });

    function initLiarSpeechSubmit() {
        const sendBtn = document.getElementById('liar-speech-submit-btn');
        const speechInput = document.getElementById('liar-speech-input');
        const speechCounter = document.getElementById('liar-speech-counter');
        if (!sendBtn || !speechInput || speechInput.dataset.bound === '1') return;
        speechInput.dataset.bound = '1';

        speechInput.addEventListener('input', () => {
            if (speechInput.value.length > 40) {
                speechInput.value = speechInput.value.slice(0, 40);
            }
            if (speechCounter) speechCounter.textContent = `${speechInput.value.length} / 40`;
            socket.emit('liar desc typing', speechInput.value);
        });

        const submitSpeech = () => {
            const text = speechInput.value.trim();
            if (!text) return;
            socket.emit('submit description', text);
            speechInput.value = '';
            if (speechCounter) speechCounter.textContent = '0 / 40';
            const inputFooter = document.getElementById('liar-p3-input-footer');
            if (inputFooter) inputFooter.style.display = 'none';
            const dockStatus = document.getElementById('liar-dock-status');
            const dockStatusText = document.getElementById('liar-dock-status-text');
            if (dockStatus) {
                dockStatus.style.display = 'flex';
                if (dockStatusText) dockStatusText.textContent = '진술을 제출했습니다. 다음 수사관을 기다리는 중...';
            }
        };

        sendBtn.onclick = submitSpeech;
        speechInput.onkeydown = (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                submitSpeech();
            }
        };
    }
    document.addEventListener('DOMContentLoaded', initLiarSpeechSubmit);
    initLiarSpeechSubmit();
})();
    