// public/js/room.js

/* ── 로딩 오버레이 제어 ── */
const LOADING_MIN_MS = 1500; // 최소 노출 시간
const _loadingStart = Date.now();
let _loadingReady = false;
let _retryTimer = null;
let _stageTimer = null;

// 초기 진입 시 단계별 문구 표시
_stageTimer = setTimeout(() => {
    const statusEl = document.getElementById('loading-status');
    const overlay = document.getElementById('loading-overlay');
    if (statusEl && overlay && !overlay.classList.contains('hidden') && !_retryTimer) {
        statusEl.textContent = '게임 환경을 준비하는 중...';
    }
}, 700);

function hideLoading() {
    const overlay = document.getElementById('loading-overlay');
    if (!overlay) return;
    if (_stageTimer) clearTimeout(_stageTimer);
    const statusEl = document.getElementById('loading-status');
    if (statusEl && !_retryTimer) {
        statusEl.textContent = '입장 준비 완료!';
    }
    const elapsed = Date.now() - _loadingStart;
    const remaining = Math.max(0, LOADING_MIN_MS - elapsed);
    setTimeout(() => {
        overlay.classList.add('hidden');
    }, remaining);
}

function showLoading(status = '서버에 연결하는 중...', retryText = '') {
    const overlay = document.getElementById('loading-overlay');
    const statusEl = document.getElementById('loading-status');
    const retryEl = document.getElementById('loading-retry');
    if (!overlay) return;
    overlay.classList.remove('hidden');
    if (statusEl) statusEl.textContent = status;
    if (retryEl) retryEl.textContent = retryText;
}

let _previewTimers = [];

function clearPreviewTimers() {
    _previewTimers.forEach(t => clearTimeout(t));
    _previewTimers = [];
}

function previewLoadingScreen() {
    const overlay = document.getElementById('loading-overlay');
    const statusEl = document.getElementById('loading-status');
    const retryEl = document.getElementById('loading-retry');
    if (!overlay) return;

    clearPreviewTimers();
    if (retryEl) retryEl.textContent = '';
    if (statusEl) statusEl.textContent = '서버에 연결하는 중...';
    overlay.classList.remove('hidden');

    _previewTimers.push(setTimeout(() => {
        if (statusEl && !overlay.classList.contains('hidden')) {
            statusEl.textContent = '게임 환경을 준비하는 중...';
        }
    }, 800));

    _previewTimers.push(setTimeout(() => {
        if (statusEl && !overlay.classList.contains('hidden')) {
            statusEl.textContent = '입장 준비 완료!';
        }
    }, 1800));

    _previewTimers.push(setTimeout(() => {
        overlay.classList.add('hidden');
        clearPreviewTimers();
    }, 2300));
}

// 오버레이 클릭 시 수동 닫기 (미리보기 등 언제든 즉시 닫기 가능)
document.addEventListener('DOMContentLoaded', () => {
    const overlay = document.getElementById('loading-overlay');
    if (overlay) {
        overlay.addEventListener('click', () => {
            clearPreviewTimers();
            overlay.classList.add('hidden');
        });
    }
});

function startRetryCountdown(seconds) {
    if (_retryTimer) clearInterval(_retryTimer);
    let n = seconds;
    const retryEl = document.getElementById('loading-retry');
    const update = () => {
        if (retryEl) retryEl.textContent = `연결 실패 — ${n}초 후 재시도`;
        if (n <= 0) { clearInterval(_retryTimer); _retryTimer = null; }
        n--;
    };
    update();
    _retryTimer = setInterval(update, 1000);
}

// 소켓 연결 끊김
socket.on('disconnect', () => {
    showLoading('네트워크 재연결 시도 중...');
    startRetryCountdown(5);
});

// 소켓 재연결 시도
socket.on('reconnect_attempt', (attempt) => {
    showLoading('네트워크 재연결 시도 중...');
    startRetryCountdown(5);
});

// 소켓 재연결 성공 → 타이머·재시도 문구 정리 (hideLoading은 role update가 처리)
socket.on('connect', () => {
    if (_retryTimer) {
        clearInterval(_retryTimer);
        _retryTimer = null;
    }
    const retryEl = document.getElementById('loading-retry');
    if (retryEl) retryEl.textContent = '';
    const statusEl = document.getElementById('loading-status');
    const overlay = document.getElementById('loading-overlay');
    if (statusEl && overlay && !overlay.classList.contains('hidden')) {
        statusEl.textContent = '방 정보를 불러오는 중...';
    }
});

// 기존 다크모드 저장값이 남아있을 경우 잔여 클래스 정리
document.body.classList.remove('dark-mode');
localStorage.removeItem('pickplay-theme');

let isHost = false;

// UI Elements
const lobbyContainer = document.getElementById('lobby-container');
const bingoContainer = document.getElementById('bingo-container');
const liarContainer = document.getElementById('liar-container');
const myRoleDisplay = document.getElementById('my-role-display');
const userGrid = document.getElementById('user-grid');
const stylesheetLink = document.getElementById('game-stylesheet');

// Buttons
const gameSelectBtns = document.querySelectorAll('.game-select-btn');
const returnLobbyBtns = document.querySelectorAll('.return-lobby-btn');
const closeResultBtn = document.getElementById('close-result-btn');

function showContainer(containerId) {
    const lobbyDiv = document.getElementById('lobby-container');
    const bingoDiv = document.getElementById('bingo-container');
    const liarDiv = document.getElementById('liar-container');
    const bombDiv = document.getElementById('bomb-container');

    if (lobbyDiv) lobbyDiv.classList.add('hidden-container');
    if (bingoDiv) bingoDiv.classList.add('hidden-container');
    if (liarDiv) liarDiv.classList.add('hidden-container');
    if (bombDiv) bombDiv.classList.add('hidden-container');

    const activeContainer = document.getElementById(containerId);
    if (activeContainer) activeContainer.classList.remove('hidden-container');

    // 인게임 진입 시 열려 있는 마스코트 꾸미기 모달 강제 종료
    if (typeof closeCustomModal === 'function' && containerId !== 'lobby-container') {
        closeCustomModal();
    }

    // 버전 표기는 항상 우하단에 안정적으로 유지
    const versionBadgeEl = document.querySelector('.app-version-fixed');
    if (versionBadgeEl) {
        versionBadgeEl.style.display = 'inline';
    }

    // 상단 메인 타이틀 (#game-title) 대기방/인게임 동적 갱신
    const gameTitleEl = document.getElementById('game-title');
    if (gameTitleEl) {
        if (containerId === 'bingo-container') {
            gameTitleEl.textContent = "빙고 게임";
        } else if (containerId === 'liar-container') {
            gameTitleEl.textContent = "라이어 게임";
        } else if (containerId === 'bomb-container') {
            gameTitleEl.textContent = "폭탄 돌리기";
        } else if (containerId === 'lobby-container') {
            // 게임 이름은 2단계 패널 제목에만 표기하고 GNB는 항상 고정 (화면 전환 시 흔들림 방지)
            gameTitleEl.textContent = "PickPlay 대기실";
        }
    }

    // 빙고 인게임 진입 시 좌측 사이드바 3단 분할 레이아웃 클래스 동기화
    if (containerId === 'bingo-container') {
        document.body.classList.add('game-mode-bingo');
    } else {
        document.body.classList.remove('game-mode-bingo');
    }

    if (containerId !== 'liar-container') {
        document.body.classList.remove('game-mode-liar', 'game-theme-liar');
    }

    // 대기실과 인게임 사이드바 전환 분기
    if (containerId !== 'lobby-container') {
        document.body.classList.remove('in-lobby', 'stage-waiting', 'stage-selection');
        // 인게임 진입 시 lobby-theme 배경 클리어 (인게임 자체 스타일로 대체)
        document.body.classList.remove('lobby-theme-bingo', 'lobby-theme-liar', 'lobby-theme-bomb');

        // 2단계 대기방 및 1단계 선택방 강제 숨김 (인게임 화면 겹침 방지)
        const waitingStage = document.getElementById('waiting-stage');
        const selectionStage = document.getElementById('selection-stage');
        if (waitingStage) waitingStage.style.display = 'none';
        if (selectionStage) selectionStage.style.display = 'none';

        const gameContainer = document.getElementById('game-container');
        if (gameContainer) gameContainer.classList.add('game-active');
    } else {
        document.body.classList.add('in-lobby');
        const gameContainer = document.getElementById('game-container');
        if (gameContainer) gameContainer.classList.remove('game-active');

        const stageWaiting = document.getElementById('waiting-stage');
        const gt = window.gameType;
        if (stageWaiting && stageWaiting.style.display !== 'none' && (gt === 'bingo' || gt === 'liar' || gt === 'bomb')) {
            document.body.classList.remove('stage-selection', 'lobby-theme-bingo', 'lobby-theme-liar', 'lobby-theme-bomb');
            document.body.classList.add('stage-waiting', `lobby-theme-${gt}`);
        }
    }
}

window.returnToWaitingStage = function () {
    if (window.soundManager) window.soundManager.stopBgm(450);
    const stageSelection = document.getElementById('selection-stage');
    const stageWaiting = document.getElementById('waiting-stage');
    if (stageSelection) stageSelection.style.display = 'none';
    if (stageWaiting) stageWaiting.style.display = 'flex';
    if (typeof showContainer === 'function') {
        showContainer('lobby-container');
    }
    const gt = window.gameType;
    document.body.classList.remove('stage-selection', 'lobby-theme-bingo', 'lobby-theme-liar', 'lobby-theme-bomb');
    if (gt === 'bingo' || gt === 'liar' || gt === 'bomb') {
        document.body.classList.add('stage-waiting', `lobby-theme-${gt}`);
    }
    if (typeof triggerWaitingStageEnter === 'function') {
        triggerWaitingStageEnter();
    }
};

socket.on('role update', (data) => {
    hideLoading(); // 방 진입 완료 → 로딩 숨김
    isHost = data.isHost;
    myRoleDisplay.textContent = isHost ? "👑 방장" : "👤 참가자";
    if (!document.body.classList.contains('stage-waiting')) {
        document.body.classList.add('stage-selection');
        document.body.classList.remove('stage-waiting');
    }

    // 1단계 로비 카드들의 클릭/설명 처리
    const cards = document.querySelectorAll('.lobby-game-card');

    const startBtn = document.getElementById('integrated-start-btn');
    const settingsBtn = document.getElementById('integrated-settings-btn');
    const returnBtn = document.getElementById('integrated-return-btn');

    const selectorPanel = document.getElementById('lobby-game-selector-panel');
    const panelTitleText = document.getElementById('lobby-panel-title-text');

    if (selectorPanel) selectorPanel.style.display = 'flex';

    if (isHost) {
        if (panelTitleText) panelTitleText.textContent = '게임 선택';
        cards.forEach(card => {
            card.classList.remove('guest-mode');
            card.style.pointerEvents = 'auto';
            card.style.cursor = 'pointer';
        });

        // 방장 액션 노출
        if (startBtn) startBtn.style.display = 'flex';
        if (settingsBtn) settingsBtn.style.display = 'flex';
        if (returnBtn) {
            returnBtn.style.display = 'flex';
            returnBtn.textContent = '대기실로';
        }
    } else {
        if (panelTitleText) panelTitleText.textContent = '플레이할 게임';
        cards.forEach(card => {
            card.classList.add('guest-mode');
            card.style.pointerEvents = 'none';
            card.style.cursor = 'default';
        });

        // 게스트 액션 노출 제한
        if (startBtn) startBtn.style.display = 'none';
        if (settingsBtn) settingsBtn.style.display = 'none';
        if (returnBtn) {
            returnBtn.style.display = 'none';
        }
    }

    if (window.gameType === 'lobby') {
        const stageSelection = document.getElementById('selection-stage');
        const stageWaiting = document.getElementById('waiting-stage');
        if (stageSelection) stageSelection.style.display = 'flex';
        if (stageWaiting) stageWaiting.style.display = 'none';

        document.body.classList.add('in-lobby');
    }

    // role update가 update user list보다 늦게 도착해도 방장 강퇴 버튼 등이 즉시 동기화되도록 재렌더링
    const isGamePlayingNow = document.getElementById('game-container')?.classList.contains('game-active') || document.body.classList.contains('game-mode-bingo');
    if (!isGamePlayingNow && Array.isArray(window.roomPlayers) && window.roomPlayers.length > 0) {
        renderPlayerMatrix(window.roomPlayers);
    }

    // Trigger role update in specific games if they are active
    if (window.gameType === 'bingo' && window.updateBingoRoleUI) {
        window.updateBingoRoleUI(isHost);
    }
    if (window.gameType === 'liar' && window.updateLiarRoleUI) {
        window.updateLiarRoleUI(isHost);
    }
    if (window.gameType === 'bomb' && window.updateBombRoleUI) {
        window.updateBombRoleUI(isHost);
    }
});

socket.on('update user list', (users) => {
    hideLoading(); // 방 진입 완료 안전장치 (role update 누락 대비)
    window.roomPlayers = users; // 전역 스토어 캐시 보존
    // 룸 ID 복사 텍스트 업데이트
    const roomIdEl = document.getElementById('lobby-room-id-display');
    if (roomIdEl && window.roomId) {
        roomIdEl.textContent = window.roomId;
    }
    const waitingCodeWrap = document.getElementById('waiting-room-code-wrap');
    const waitingCodeVal = document.getElementById('waiting-room-code-val');
    if (waitingCodeWrap && waitingCodeVal) {
        if (window.gameType && window.gameType !== 'lobby' && window.roomId) {
            waitingCodeVal.textContent = window.roomId;
            waitingCodeWrap.style.display = 'inline-flex';
        } else {
            waitingCodeWrap.style.display = 'none';
        }
    }

    const isGamePlaying = document.getElementById('game-container').classList.contains('game-active') || document.body.classList.contains('game-mode-bingo');

    if (isGamePlaying) {
        // 인게임 진행 중일 때는 원래 기존 참여자 목록/사이드바 렌더러 동작
        document.body.classList.remove('in-lobby');

        if (window.gameType === 'bingo' && window.renderBingoUsers) {
            window.renderBingoUsers(users, isHost);
            return;
        }
        if (window.gameType === 'liar' && window.renderLiarUsers) {
            window.renderLiarUsers(users, isHost);
            return;
        }
        if (window.gameType === 'bomb' && window.renderBombUsers) {
            window.renderBombUsers(users, isHost);
            return;
        }
    } else {
        // 대기실 상태일 때는 100% 채팅 모드로 클래스 추가 및 2x4 매트릭스 렌더링
        document.body.classList.add('in-lobby');
        renderPlayerMatrix(users);
        if (window.isLobbyCustomMode || window.isCustomModalOpen) {
            renderCustomShowroom();
        }
    }
});

// Host selects a game
gameSelectBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        const selectedGame = btn.getAttribute('data-game');
        socket.emit('host select game', selectedGame);
    });
});

// Return to lobby
returnLobbyBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        if (!isHost) return;
        // bomb.js에 자체 핸들러가 있으므로 중복 방지
        if (window.gameType === 'bomb') return;

        socket.emit('return to lobby');
    });
});

// =============================================
//  게스트 대기실 파티클 + 팁 로테이션
// =============================================
(function () {
    // --- 배경 파티클 생성 ---
    const particleContainer = document.getElementById('gw-particles');
    if (particleContainer) {
        const COLORS = ['#64c8ff', '#a29bfe', '#fd79a8', '#fdcb6e', '#55efc4'];
        for (let i = 0; i < 18; i++) {
            const p = document.createElement('div');
            p.className = 'gw-particle';
            const size = 8 + Math.random() * 24;
            p.style.cssText = [
                `width:${size}px`, `height:${size}px`,
                `left:${Math.random() * 100}%`,
                `bottom:${-size}px`,
                `background:${COLORS[Math.floor(Math.random() * COLORS.length)]}`,
                `animation-duration:${8 + Math.random() * 12}s`,
                `animation-delay:${Math.random() * 10}s`,
            ].join(';');
            particleContainer.appendChild(p);
        }
    }

    // --- 팁 로테이션 ---
    const TIPS = [
        '💡 <strong>팁:</strong> 채팅창에서 친구들과 대화하며 기다려 보세요!',
        '🎯 <strong>빙고:</strong> 단어 배치 전략이 승패를 가릅니다!',
        '🕵️ <strong>라이어:</strong> 너무 자세히 설명하면 오히려 의심받아요!',
        '💣 <strong>폭탄:</strong> 당황하지 말고 침착하게 단어를 떠올리세요!',
        '👥 <strong>참가자:</strong> 우측 목록에서 함께하는 친구들을 확인하세요!',
    ];
    let tipIndex = 0;
    const tipEl = document.getElementById('guest-tip-text');
    if (!tipEl) return;

    function rotateTip() {
        tipIndex = (tipIndex + 1) % TIPS.length;
        tipEl.style.opacity = '0';
        setTimeout(() => {
            tipEl.innerHTML = TIPS[tipIndex];
            tipEl.style.opacity = '1';
        }, 400);
    }
    setInterval(rotateTip, 5000);
})();


if (closeResultBtn) {
    closeResultBtn.addEventListener('click', () => {
        document.getElementById('result-modal').style.display = 'none';
        // [버그 수정] 결과 확인 완료를 서버에 알림 → confirmedResult = true 처리
        // 이걸 emit해야 방장이 '아직 결과 확인 중인 플레이어가 있습니다' 에러 없이 새 게임 시작 가능
        socket.emit('confirm result');
    });
}

// Server notifies that the game mode has changed
// Server notifies that the game mode has changed
socket.on('game changed', (newGameType) => {
    window.gameType = newGameType;
    const gameContainer = document.getElementById('game-container');
    // [이슈 26] 대기방 복귀 시 결과 모달을 자동으로 닫지 않음 (사용자 클릭 시에만 닫힘)

    // 1단계 로비 카드/대기 상태 동기화
    const selectorPanel = document.getElementById('lobby-game-selector-panel');
    if (selectorPanel) selectorPanel.style.display = 'flex';

    // 결과 확인창 클리어
    gameContainer.classList.remove('game-active', 'game-active-bingo', 'game-active-liar', 'game-active-bomb');

    // 대기방 상태로 돌려놓기 (항상 lobby-container를 먼저 보여줌)
    showContainer('lobby-container');

    // 대기실 배경 무드 테마 전환
    document.body.classList.remove('lobby-theme-bingo', 'lobby-theme-liar', 'lobby-theme-bomb');
    if (newGameType === 'bingo') {
        document.body.classList.add('lobby-theme-bingo');
    } else if (newGameType === 'liar') {
        document.body.classList.add('lobby-theme-liar');
    } else if (newGameType === 'bomb') {
        document.body.classList.add('lobby-theme-bomb');
    }
    // newGameType === 'lobby' 일 때는 클래스 없음 → 기본 배경으로 복귀

    const stageSelection = document.getElementById('selection-stage');
    const stageWaiting = document.getElementById('waiting-stage');

    // 카드 active 스타일 업데이트
    document.querySelectorAll('.lobby-game-card').forEach(card => {
        card.classList.remove('active');
        if (card.getAttribute('data-game') === newGameType) {
            card.classList.add('active');
        }
    });

    if (newGameType === 'lobby') {
        stylesheetLink.href = "";
        document.getElementById('game-title').textContent = "PickPlay 대기실";
        document.body.classList.remove('stage-waiting');
        document.body.classList.add('stage-selection');

        const chatTitleEl = document.querySelector('.chat-title');
        if (chatTitleEl) chatTitleEl.textContent = '채팅';

        if (stageSelection) stageSelection.style.display = 'flex';
        if (stageWaiting) stageWaiting.style.display = 'none';
    } else {
        // 게임 대기방 단계
        document.body.classList.remove('stage-selection');
        document.body.classList.add('stage-waiting');

        const chatTitleEl = document.querySelector('.chat-title');
        if (chatTitleEl) {
            chatTitleEl.textContent = newGameType === 'bingo' ? '칠판 낙서' : (newGameType === 'liar' ? '취조실 무전' : (newGameType === 'bomb' ? '고원 무전' : '대기실 채팅'));
        }

        if (stageSelection) stageSelection.style.display = 'none';
        if (stageWaiting) stageWaiting.style.display = 'flex';

        if (window.roomPlayers && window.roomPlayers.length > 0) {
            renderPlayerMatrix(window.roomPlayers);
        }
        triggerWaitingStageEnter();

        // 대기실 헤더 텍스트 변경 (크기/배치는 CSS #waiting-game-title img 제어, 호버 시 표정 변경)
        const waitingTitleEl = document.getElementById('waiting-game-title');
        const iconStyle = 'cursor:pointer; transition:transform 0.15s ease;';
        // 상단 GNB 타이틀은 PickPlay 대기실로 일관 유지 (화면 전환 시 덜컹거림 원천 방지)
        const gnbGameTitle = document.getElementById('game-title');
        if (gnbGameTitle) gnbGameTitle.textContent = "PickPlay 대기실";

        const intSettingsBtn = document.getElementById('integrated-settings-btn');
        const intStartBtn = document.getElementById('integrated-start-btn');
        const intReturnBtn = document.getElementById('integrated-return-btn');
        const panelHeaderTitle = document.querySelector('#waiting-stage .panel-header-title');

        if (newGameType === 'bingo') {
            stylesheetLink.href = "/css/bingo.css?v=26.11.3";
            if (waitingTitleEl) waitingTitleEl.innerHTML = `<img src="/images/PickBingo1.png" alt="빙고" style="${iconStyle}" onmouseenter="this.src='/images/PickBingo2.png'; this.style.transform='scale(1.1)';" onmouseleave="this.src='/images/PickBingo1.png'; this.style.transform='scale(1)';" /> 빙고 게임 대기방`;
            if (panelHeaderTitle) panelHeaderTitle.textContent = '대기실 파티원';
            if (intSettingsBtn) intSettingsBtn.textContent = '게임 설정';
            if (intStartBtn) intStartBtn.textContent = '게임 시작';
            if (intReturnBtn) {
                intReturnBtn.textContent = '대기실로';
                intReturnBtn.style.display = isHost ? 'flex' : 'none';
            }
            gameContainer.classList.add('game-active-bingo');
            if (window.initBingoUI) window.initBingoUI(isHost);
        } else if (newGameType === 'liar') {
            stylesheetLink.href = "";
            if (waitingTitleEl) waitingTitleEl.innerHTML = `<img src="/images/PickLiar1.png" alt="라이어" style="${iconStyle}" onmouseenter="this.src='/images/PickLiar2.png'; this.style.transform='scale(1.1)';" onmouseleave="this.src='/images/PickLiar1.png'; this.style.transform='scale(1)';" /> 라이어 수사본부 대기방`;
            if (panelHeaderTitle) panelHeaderTitle.textContent = '대기실 파티원';
            if (intSettingsBtn) intSettingsBtn.textContent = '수사 설정';
            if (intStartBtn) intStartBtn.textContent = '게임 시작';
            if (intReturnBtn) {
                intReturnBtn.textContent = '대기실로';
                intReturnBtn.style.display = isHost ? 'flex' : 'none';
            }
            gameContainer.classList.add('game-active-liar');
            if (window.initLiarUI) window.initLiarUI(isHost);
        } else if (newGameType === 'bomb') {
            stylesheetLink.href = "";
            if (waitingTitleEl) waitingTitleEl.innerHTML = `<img src="/images/PickBomb1.png" alt="폭탄" style="${iconStyle}" onmouseenter="this.src='/images/PickBomb2.png'; this.style.transform='scale(1.1)';" onmouseleave="this.src='/images/PickBomb1.png'; this.style.transform='scale(1)';" /> 폭탄 돌리기 대기방`;
            if (panelHeaderTitle) panelHeaderTitle.textContent = '고원 생존자';
            if (intSettingsBtn) intSettingsBtn.textContent = '생존 설정';
            if (intStartBtn) intStartBtn.textContent = '서바이벌 출발';
            if (intReturnBtn) {
                intReturnBtn.textContent = '대기실로';
                intReturnBtn.style.display = isHost ? 'flex' : 'none';
            }
            gameContainer.classList.add('game-active-bomb');
            if (window.initBombUI) window.initBombUI(isHost);
        }

        // 프리뷰 렌더링 호출
        updateIntegratedLobbySettingsPreview(newGameType);
        if (window.updateIntegratedStartBtnState) {
            window.updateIntegratedStartBtnState();
        }
    }
});

// =======================================================
//  [로비 오버홀] 2x4 매트릭스 그리드 빌더 & 동적 프리뷰 연동
// =======================================================

// 최신 룸 세팅 캐시
let latestSettings = {
    bingo: { winLines: 3, turnOrder: 'host_first', turnTimeLimit: 15, topic: '', useEvents: true },
    liar: { winTarget: 3, descRounds: 2, selectedCategories: [] },
    bomb: { hearts: 3, subMode: 'random', timerRange: 'medium', selectedCategories: [] }
};

// 8칸 플레이어 매트릭스 동적 렌더링 함수 (청록 제거 · 고대비 8색 팔레트)
const MASCOT_COLOR_PRESETS = ['#FC944D', '#EF4444', '#EC4899', '#8B5CF6', '#3B82F6', '#22C55E', '#FACC15', '#B47B56'];
const MASCOT_COLOR_NAMES = {
    '#FC944D': '주황',
    '#EF4444': '빨강',
    '#EC4899': '핑크',
    '#8B5CF6': '보라',
    '#3B82F6': '파랑',
    '#22C55E': '초록',
    '#FACC15': '노랑',
    '#B47B56': '모카'
};

// 마스코트 파츠/코스튬 에셋 사전 (모자 6 · 표정 4 · 얼굴 5 · 목 1)
const MASCOT_ITEMS = {
    'hat_crown': {
        name: '황금 왕관',
        category: 'head',
        svg: `<g transform="translate(0, 34) rotate(-3 627 250)">
                <ellipse cx="627" cy="296" rx="146" ry="26" fill="#000000" fill-opacity="0.18"/>
                <path d="M 488,284 Q 627,318 766,284 L 788,162 Q 726,214 696,222 L 627,114 L 558,222 Q 528,214 466,162 Z" fill="#FACC15" stroke="#4A1715" stroke-width="15" stroke-linejoin="round"/>
                <path d="M 492,262 Q 627,294 762,262 L 766,286 Q 627,318 488,286 Z" fill="#D97706" stroke="#4A1715" stroke-width="12" stroke-linejoin="round"/>
                <circle cx="466" cy="154" r="22" fill="#FDE047" stroke="#4A1715" stroke-width="12"/>
                <circle cx="627" cy="108" r="26" fill="#FDE047" stroke="#4A1715" stroke-width="12"/>
                <circle cx="788" cy="154" r="22" fill="#FDE047" stroke="#4A1715" stroke-width="12"/>
                <ellipse cx="627" cy="228" rx="22" ry="26" fill="#EF4444" stroke="#4A1715" stroke-width="10"/>
                <circle cx="548" cy="242" r="15" fill="#3B82F6" stroke="#4A1715" stroke-width="9"/>
                <circle cx="706" cy="242" r="15" fill="#10B981" stroke="#4A1715" stroke-width="9"/>
              </g>`,
        previewSvg: `<svg viewBox="420 70 414 260" style="width:100%;height:100%;">
                        <path d="M 488,284 Q 627,318 766,284 L 788,162 Q 726,214 696,222 L 627,114 L 558,222 Q 528,214 466,162 Z" fill="#FACC15" stroke="#4A1715" stroke-width="15" stroke-linejoin="round"/>
                        <path d="M 492,262 Q 627,294 762,262 L 766,286 Q 627,318 488,286 Z" fill="#D97706" stroke="#4A1715" stroke-width="12" stroke-linejoin="round"/>
                        <circle cx="466" cy="154" r="22" fill="#FDE047" stroke="#4A1715" stroke-width="12"/>
                        <circle cx="627" cy="108" r="26" fill="#FDE047" stroke="#4A1715" stroke-width="12"/>
                        <circle cx="788" cy="154" r="22" fill="#FDE047" stroke="#4A1715" stroke-width="12"/>
                        <ellipse cx="627" cy="228" rx="22" ry="26" fill="#EF4444" stroke="#4A1715" stroke-width="10"/>
                     </svg>`
    },
    'hat_frog': {
        name: '개구리 모자',
        category: 'head',
        svg: `<g transform="translate(0, 44) rotate(-3 627 250)">
                <path d="M 352,294 Q 627,364 902,294 Q 888,332 627,366 Q 366,332 352,294 Z" fill="#000000" fill-opacity="0.2"/>
                <path d="M 340,280 Q 372,226 627,226 Q 882,226 914,280 Q 860,334 627,338 Q 394,334 340,280 Z" fill="#E8C65B" stroke="#4A1715" stroke-width="15" stroke-linejoin="round"/>
                <path d="M 420,264 Q 428,128 627,122 Q 826,128 834,264 Q 627,306 420,264 Z" fill="#F5D873" stroke="#4A1715" stroke-width="15" stroke-linejoin="round"/>
                <path d="M 424,234 Q 627,274 830,234 L 834,264 Q 627,304 420,264 Z" fill="#B91C1C" stroke="#4A1715" stroke-width="12" stroke-linejoin="round"/>
                <circle cx="492" cy="144" r="56" fill="#FFFDF7" stroke="#4A1715" stroke-width="14"/>
                <circle cx="762" cy="144" r="56" fill="#FFFDF7" stroke="#4A1715" stroke-width="14"/>
                <circle cx="502" cy="152" r="26" fill="#2C1810"/>
                <circle cx="752" cy="152" r="26" fill="#2C1810"/>
                <circle cx="492" cy="140" r="9" fill="#FFFFFF"/>
                <circle cx="742" cy="140" r="9" fill="#FFFFFF"/>
              </g>`,
        previewSvg: `<svg viewBox="320 75 614 285" style="width:100%;height:100%;">
                        <path d="M 340,280 Q 372,226 627,226 Q 882,226 914,280 Q 860,334 627,338 Q 394,334 340,280 Z" fill="#E8C65B" stroke="#4A1715" stroke-width="15" stroke-linejoin="round"/>
                        <path d="M 420,264 Q 428,128 627,122 Q 826,128 834,264 Q 627,306 420,264 Z" fill="#F5D873" stroke="#4A1715" stroke-width="15" stroke-linejoin="round"/>
                        <path d="M 424,234 Q 627,274 830,234 L 834,264 Q 627,304 420,264 Z" fill="#B91C1C" stroke="#4A1715" stroke-width="12" stroke-linejoin="round"/>
                        <circle cx="492" cy="144" r="56" fill="#FFFDF7" stroke="#4A1715" stroke-width="14"/>
                        <circle cx="762" cy="144" r="56" fill="#FFFDF7" stroke="#4A1715" stroke-width="14"/>
                        <circle cx="502" cy="152" r="26" fill="#2C1810"/>
                        <circle cx="752" cy="152" r="26" fill="#2C1810"/>
                        <circle cx="492" cy="140" r="9" fill="#FFFFFF"/>
                        <circle cx="742" cy="140" r="9" fill="#FFFFFF"/>
                     </svg>`
    },
    'hat_detective': {
        name: '탐정 중절모',
        category: 'head',
        svg: `<g transform="translate(0, 42) rotate(-4 627 240)">
                <path d="M 380,290 Q 627,344 874,290 Q 854,322 627,348 Q 400,322 380,290 Z" fill="#000000" fill-opacity="0.2"/>
                <path d="M 366,278 Q 627,226 888,278 Q 854,320 627,324 Q 400,320 366,278 Z" fill="#785A3C" stroke="#4A1715" stroke-width="15" stroke-linejoin="round"/>
                <path d="M 448,266 L 484,132 Q 556,108 627,134 Q 698,108 770,132 L 806,266 Q 627,298 448,266 Z" fill="#9A7652" stroke="#4A1715" stroke-width="15" stroke-linejoin="round"/>
                <path d="M 454,238 Q 627,270 800,238 L 806,266 Q 627,298 448,266 Z" fill="#2C1810" stroke="#4A1715" stroke-width="10"/>
                <path d="M 552,144 Q 627,166 702,144" fill="none" stroke="#4A1715" stroke-width="11" stroke-linecap="round"/>
              </g>`,
        previewSvg: `<svg viewBox="345 95 564 250" style="width:100%;height:100%;">
                        <path d="M 366,278 Q 627,226 888,278 Q 854,320 627,324 Q 400,320 366,278 Z" fill="#785A3C" stroke="#4A1715" stroke-width="15" stroke-linejoin="round"/>
                        <path d="M 448,266 L 484,132 Q 556,108 627,134 Q 698,108 770,132 L 806,266 Q 627,298 448,266 Z" fill="#9A7652" stroke="#4A1715" stroke-width="15" stroke-linejoin="round"/>
                        <path d="M 454,238 Q 627,270 800,238 L 806,266 Q 627,298 448,266 Z" fill="#2C1810" stroke="#4A1715" stroke-width="10"/>
                     </svg>`
    },
    'hat_sprout': {
        name: '새싹 머리핀',
        category: 'head',
        svg: `<g>
                <path d="M 627,274 Q 627,188 644,148" fill="none" stroke="#4A1715" stroke-width="24" stroke-linecap="round"/>
                <path d="M 627,274 Q 627,188 644,148" fill="none" stroke="#15803D" stroke-width="10" stroke-linecap="round"/>
                <path d="M 634,174 Q 530,86 462,158 Q 528,236 634,174 Z" fill="#4ADE80" stroke="#4A1715" stroke-width="14" stroke-linejoin="round"/>
                <path d="M 642,158 Q 748,66 818,142 Q 752,226 642,158 Z" fill="#22C55E" stroke="#4A1715" stroke-width="14" stroke-linejoin="round"/>
              </g>`,
        previewSvg: `<svg viewBox="430 60 420 230" style="width:100%;height:100%;">
                        <path d="M 627,274 Q 627,188 644,148" fill="none" stroke="#4A1715" stroke-width="24" stroke-linecap="round"/>
                        <path d="M 634,174 Q 530,86 462,158 Q 528,236 634,174 Z" fill="#4ADE80" stroke="#4A1715" stroke-width="14" stroke-linejoin="round"/>
                        <path d="M 642,158 Q 748,66 818,142 Q 752,226 642,158 Z" fill="#22C55E" stroke="#4A1715" stroke-width="14" stroke-linejoin="round"/>
                     </svg>`
    },
    'hat_koishi': {
        name: '검은 장미 모자',
        category: 'head',
        svg: `<g transform="translate(0, 44) rotate(-3 627 250)">
                <path d="M 342,292 Q 627,358 912,292 Q 888,334 627,366 Q 366,334 342,292 Z" fill="#000000" fill-opacity="0.22"/>
                <path d="M 326,274 Q 627,208 928,274 Q 876,334 627,338 Q 378,334 326,274 Z" fill="#18181B" stroke="#4A1715" stroke-width="15" stroke-linejoin="round"/>
                <path d="M 416,262 C 416,74 838,74 838,262 Q 627,306 416,262 Z" fill="#27272A" stroke="#4A1715" stroke-width="15" stroke-linejoin="round"/>
                <path d="M 418,220 Q 627,264 836,220 L 838,262 Q 627,304 416,262 Z" fill="#FACC15" stroke="#4A1715" stroke-width="12" stroke-linejoin="round"/>
                <g transform="translate(466, 206)">
                  <circle cx="-18" cy="14" r="34" fill="#FDE047" stroke="#4A1715" stroke-width="12"/>
                  <circle cx="24" cy="10" r="32" fill="#FACC15" stroke="#4A1715" stroke-width="12"/>
                  <circle cx="4" cy="-20" r="34" fill="#FEF08A" stroke="#4A1715" stroke-width="12"/>
                  <circle cx="4" cy="4" r="22" fill="#F59E0B" stroke="#4A1715" stroke-width="9"/>
                </g>
              </g>`,
        previewSvg: `<svg viewBox="300 72 654 295" style="width:100%;height:100%;">
                        <path d="M 326,274 Q 627,208 928,274 Q 876,334 627,338 Q 378,334 326,274 Z" fill="#18181B" stroke="#4A1715" stroke-width="15" stroke-linejoin="round"/>
                        <path d="M 416,262 C 416,74 838,74 838,262 Q 627,306 416,262 Z" fill="#27272A" stroke="#4A1715" stroke-width="15" stroke-linejoin="round"/>
                        <path d="M 418,220 Q 627,264 836,220 L 838,262 Q 627,304 416,262 Z" fill="#FACC15" stroke="#4A1715" stroke-width="12" stroke-linejoin="round"/>
                        <circle cx="470" cy="204" r="44" fill="#FDE047" stroke="#4A1715" stroke-width="12"/>
                     </svg>`
    },
    'hat_marisa': {
        name: '마녀 모자',
        category: 'head',
        svg: `<g transform="translate(0, 48) rotate(-4 627 240)">
                <path d="M 304,292 Q 627,364 950,292 Q 912,338 627,368 Q 342,338 304,292 Z" fill="#000000" fill-opacity="0.22"/>
                <path d="M 284,274 Q 627,196 970,274 Q 904,336 627,342 Q 350,336 284,274 Z" fill="#18181B" stroke="#4A1715" stroke-width="15" stroke-linejoin="round"/>
                <path d="M 418,262 L 504,104 Q 576,18 756,38 Q 668,96 716,148 L 836,262 Q 627,306 418,262 Z" fill="#27272A" stroke="#4A1715" stroke-width="15" stroke-linejoin="round"/>
                <path d="M 426,232 Q 627,274 828,232 L 836,262 Q 627,304 418,262 Z" fill="#FFFDF7" stroke="#4A1715" stroke-width="12" stroke-linejoin="round"/>
                <path d="M 627,248 L 522,190 Q 504,244 528,298 Z" fill="#FFFDF7" stroke="#4A1715" stroke-width="12" stroke-linejoin="round"/>
                <path d="M 627,248 L 732,190 Q 750,244 726,298 Z" fill="#FFFDF7" stroke="#4A1715" stroke-width="12" stroke-linejoin="round"/>
                <rect x="602" y="222" width="50" height="52" rx="16" fill="#FACC15" stroke="#4A1715" stroke-width="11"/>
              </g>`,
        previewSvg: `<svg viewBox="260 10 734 360" style="width:100%;height:100%;">
                        <path d="M 284,274 Q 627,196 970,274 Q 904,336 627,342 Q 350,336 284,274 Z" fill="#18181B" stroke="#4A1715" stroke-width="15" stroke-linejoin="round"/>
                        <path d="M 418,262 L 504,104 Q 576,18 756,38 Q 668,96 716,148 L 836,262 Q 627,306 418,262 Z" fill="#27272A" stroke="#4A1715" stroke-width="15" stroke-linejoin="round"/>
                        <path d="M 627,248 L 522,190 Q 504,244 528,298 Z" fill="#FFFDF7" stroke="#4A1715" stroke-width="12" stroke-linejoin="round"/>
                        <path d="M 627,248 L 732,190 Q 750,244 726,298 Z" fill="#FFFDF7" stroke="#4A1715" stroke-width="12" stroke-linejoin="round"/>
                        <rect x="602" y="222" width="50" height="52" rx="16" fill="#FACC15" stroke="#4A1715" stroke-width="11"/>
                     </svg>`
    },
    'glasses_pixel': {
        name: '선글라스',
        category: 'eyes',
        svg: `<g transform="rotate(-4.5 625 588)">
                <rect x="372" y="544" width="194" height="134" rx="56" fill="#000000" fill-opacity="0.18"/>
                <rect x="692" y="546" width="174" height="126" rx="52" fill="#000000" fill-opacity="0.18"/>
                <path d="M 244,572 L 374,580 M 866,580 L 1018,566" fill="none" stroke="#4A1715" stroke-width="18" stroke-linecap="round"/>
                <rect x="370" y="528" width="194" height="134" rx="56" fill="#241612" fill-opacity="0.9" stroke="#4A1715" stroke-width="18"/>
                <rect x="690" y="530" width="174" height="126" rx="52" fill="#241612" fill-opacity="0.9" stroke="#4A1715" stroke-width="18"/>
                <path d="M 564,584 Q 627,550 690,584" fill="none" stroke="#4A1715" stroke-width="20" stroke-linecap="round"/>
                <path d="M 404,562 L 456,550 M 416,588 L 444,580 M 722,562 L 768,552 M 734,586 L 758,579" fill="none" stroke="#FFFDF7" stroke-width="11" stroke-linecap="round" opacity="0.65"/>
              </g>`,
        previewSvg: `<svg viewBox="330 500 590 190" style="width:100%;height:100%;">
                        <g transform="rotate(-4.5 625 588)">
                            <rect x="370" y="528" width="194" height="134" rx="56" fill="#241612" fill-opacity="0.92" stroke="#4A1715" stroke-width="18"/>
                            <rect x="690" y="530" width="174" height="126" rx="52" fill="#241612" fill-opacity="0.92" stroke="#4A1715" stroke-width="18"/>
                            <path d="M 564,584 Q 627,550 690,584" fill="none" stroke="#4A1715" stroke-width="20" stroke-linecap="round"/>
                            <path d="M 404,562 L 456,550 M 416,588 L 444,580 M 722,562 L 768,552 M 734,586 L 758,579" fill="none" stroke="#FFFDF7" stroke-width="11" stroke-linecap="round" opacity="0.65"/>
                        </g>
                     </svg>`
    },
    'eyes_monocle': {
        name: '탐정 모노클',
        category: 'eyes',
        svg: `<g>
                <circle cx="780" cy="575" r="88" fill="#BAE6FD" fill-opacity="0.32" stroke="#D97706" stroke-width="18"/>
                <circle cx="780" cy="575" r="96" fill="none" stroke="#4A1715" stroke-width="8"/>
                <path d="M 738,530 L 768,518" fill="none" stroke="#FFFFFF" stroke-width="12" stroke-linecap="round" opacity="0.8"/>
                <path d="M 866,596 Q 912,670 886,774" fill="none" stroke="#D97706" stroke-width="12" stroke-linecap="round" stroke-dasharray="14 14"/>
              </g>`,
        previewSvg: `<svg viewBox="660 460 270 340" style="width:100%;height:100%;">
                        <circle cx="780" cy="575" r="88" fill="#BAE6FD" fill-opacity="0.45" stroke="#D97706" stroke-width="18"/>
                        <circle cx="780" cy="575" r="96" fill="none" stroke="#4A1715" stroke-width="8"/>
                        <path d="M 866,596 Q 912,670 886,774" fill="none" stroke="#D97706" stroke-width="14" stroke-linecap="round" stroke-dasharray="14 14"/>
                     </svg>`
    },
    'eyes_bandaid': {
        name: '반창고',
        category: 'eyes',
        svg: `<g transform="rotate(-14 614 558)">
                <rect x="546" y="534" width="136" height="54" rx="22" fill="#000000" fill-opacity="0.16" transform="translate(0, 8)"/>
                <rect x="546" y="534" width="136" height="54" rx="22" fill="#FDE68A" stroke="#4A1715" stroke-width="12"/>
                <rect x="590" y="536" width="48" height="50" fill="#FFFDF7" stroke="#4A1715" stroke-width="8"/>
                <circle cx="566" cy="554" r="4" fill="#B45309"/>
                <circle cx="566" cy="570" r="4" fill="#B45309"/>
                <circle cx="662" cy="554" r="4" fill="#B45309"/>
                <circle cx="662" cy="570" r="4" fill="#B45309"/>
              </g>`,
        previewSvg: `<svg viewBox="520 500 188 120" style="width:100%;height:100%;">
                        <g transform="rotate(-14 614 558)">
                            <rect x="546" y="534" width="136" height="54" rx="22" fill="#FDE68A" stroke="#4A1715" stroke-width="12"/>
                            <rect x="590" y="536" width="48" height="50" fill="#FFFDF7" stroke="#4A1715" stroke-width="8"/>
                        </g>
                     </svg>`
    },
    'eyes_round': {
        name: '동글이 안경',
        category: 'eyes',
        svg: `<g transform="rotate(-4 625 588)">
                <path d="M 244,572 L 368,582 M 880,582 L 1018,566" fill="none" stroke="#4A1715" stroke-width="18" stroke-linecap="round"/>
                <circle cx="466" cy="596" r="102" fill="#E0F2FE" fill-opacity="0.28" stroke="#4A1715" stroke-width="18"/>
                <circle cx="780" cy="582" r="96" fill="#E0F2FE" fill-opacity="0.28" stroke="#4A1715" stroke-width="18"/>
                <path d="M 568,588 Q 627,558 684,586" fill="none" stroke="#4A1715" stroke-width="18" stroke-linecap="round"/>
                <path d="M 412,554 L 448,532 M 728,540 L 762,520" fill="none" stroke="#FFFFFF" stroke-width="11" stroke-linecap="round" opacity="0.78"/>
              </g>`,
        previewSvg: `<svg viewBox="330 460 584 260" style="width:100%;height:100%;">
                        <circle cx="466" cy="596" r="102" fill="#E0F2FE" fill-opacity="0.38" stroke="#4A1715" stroke-width="18"/>
                        <circle cx="780" cy="582" r="96" fill="#E0F2FE" fill-opacity="0.38" stroke="#4A1715" stroke-width="18"/>
                        <path d="M 568,588 Q 627,558 684,586" fill="none" stroke="#4A1715" stroke-width="18" stroke-linecap="round"/>
                     </svg>`
    },
    'eyes_blush': {
        name: '발그레 홍조',
        category: 'eyes',
        svg: `<g>
                <ellipse cx="412" cy="686" rx="64" ry="34" fill="#FF6B8B" fill-opacity="0.46"/>
                <ellipse cx="842" cy="662" rx="62" ry="33" fill="#FF6B8B" fill-opacity="0.46"/>
                <path d="M 384,696 L 404,672 M 414,698 L 434,674" fill="none" stroke="#FFFDF7" stroke-width="9" stroke-linecap="round" opacity="0.72"/>
                <path d="M 814,672 L 834,648 M 844,674 L 864,650" fill="none" stroke="#FFFDF7" stroke-width="9" stroke-linecap="round" opacity="0.72"/>
              </g>`,
        previewSvg: `<svg viewBox="310 590 630 160" style="width:100%;height:100%;">
                        <ellipse cx="430" cy="670" rx="80" ry="44" fill="#FF6B8B" fill-opacity="0.68"/>
                        <ellipse cx="820" cy="670" rx="80" ry="44" fill="#FF6B8B" fill-opacity="0.68"/>
                        <path d="M 398,684 L 422,654 M 434,686 L 458,656" fill="none" stroke="#FFFDF7" stroke-width="11" stroke-linecap="round"/>
                        <path d="M 788,684 L 812,654 M 824,686 L 848,656" fill="none" stroke="#FFFDF7" stroke-width="11" stroke-linecap="round"/>
                     </svg>`
    },
    'body_bowtie': {
        name: '나비넥타이',
        category: 'body',
        svg: `<g transform="translate(0, 14)">
                <path d="M 632,812 L 504,752 Q 486,812 504,872 Z" fill="#DC2626" stroke="#4A1715" stroke-width="14" stroke-linejoin="round"/>
                <path d="M 632,812 L 760,752 Q 778,812 760,872 Z" fill="#DC2626" stroke="#4A1715" stroke-width="14" stroke-linejoin="round"/>
                <rect x="604" y="782" width="56" height="60" rx="18" fill="#EF4444" stroke="#4A1715" stroke-width="14"/>
              </g>`,
        previewSvg: `<svg viewBox="460 730 344 180" style="width:100%;height:100%;">
                        <path d="M 632,812 L 504,752 Q 486,812 504,872 Z" fill="#DC2626" stroke="#4A1715" stroke-width="14" stroke-linejoin="round"/>
                        <path d="M 632,812 L 760,752 Q 778,812 760,872 Z" fill="#DC2626" stroke="#4A1715" stroke-width="14" stroke-linejoin="round"/>
                        <rect x="604" y="782" width="56" height="60" rx="18" fill="#EF4444" stroke="#4A1715" stroke-width="14"/>
                     </svg>`
    },
    'face_cat_mouth': {
        name: '꾸러기 표정',
        category: 'face',
        keepDefaultEyes: true,
        svg: `<g>
                <path d="M 578,668 Q 604,706 630,672 Q 656,706 682,668" fill="none" stroke="#4A1715" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"/>
              </g>`,
        previewSvg: `<svg viewBox="550 638 160 95" style="width:100%;height:100%;">
                        <path d="M 578,668 Q 604,706 630,672 Q 656,706 682,668" fill="none" stroke="#4A1715" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/>
                     </svg>`
    },
    'face_frieren': {
        name: '느긋한 표정',
        category: 'face',
        svg: `<g>
                <g fill="none" stroke="#3A1412" stroke-width="19" stroke-linecap="round">
                    <path d="M 412,584 L 516,576 M 414,616 L 518,608"/>
                    <path d="M 730,564 L 834,556 M 732,596 L 836,588"/>
                </g>
                <path d="M 578,668 Q 604,706 630,672 Q 656,706 682,668" fill="none" stroke="#4A1715" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"/>
              </g>`,
        previewSvg: `<svg viewBox="395 540 460 185" style="width:100%;height:100%;">
                        <g fill="none" stroke="#3A1412" stroke-width="20" stroke-linecap="round">
                            <path d="M 412,584 L 516,576 M 414,616 L 518,608"/>
                            <path d="M 730,564 L 834,556 M 732,596 L 836,588"/>
                        </g>
                        <path d="M 578,668 Q 604,706 630,672 Q 656,706 682,668" fill="none" stroke="#4A1715" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
                     </svg>`
    },
    'face_grin': {
        name: '너무 좋아 표정',
        category: 'face',
        svg: `<g>
                <g fill="none" stroke="#3A1412" stroke-width="22" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M 426,555 L 512,602 L 426,648"/>
                    <path d="M 822,528 L 736,574 L 822,620"/>
                </g>
                <path d="M 572,658 Q 630,674 690,654 Q 680,736 632,740 Q 582,738 572,658 Z" fill="#F7B4C1" stroke="#4A1715" stroke-width="12" stroke-linejoin="round"/>
              </g>`,
        previewSvg: `<svg viewBox="400 515 445 245" style="width:100%;height:100%;">
                        <g fill="none" stroke="#3A1412" stroke-width="24" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M 426,555 L 512,602 L 426,648"/>
                            <path d="M 822,528 L 736,574 L 822,620"/>
                        </g>
                        <path d="M 572,658 Q 630,674 690,654 Q 680,736 632,740 Q 582,738 572,658 Z" fill="#F7B4C1" stroke="#4A1715" stroke-width="12" stroke-linejoin="round"/>
                     </svg>`
    },
    'face_dizzy': {
        name: '어질어질 표정',
        category: 'face',
        svg: `<g>
                <g fill="none" stroke="#3A1412" stroke-width="22" stroke-linecap="round">
                    <path d="M 432,558 L 508,634 M 508,558 L 432,634"/>
                    <path d="M 742,534 L 818,610 M 818,534 L 742,610"/>
                </g>
                <path d="M 576,684 Q 596,658 616,684 Q 636,710 656,684 Q 674,662 690,680" fill="none" stroke="#4A1715" stroke-width="15" stroke-linecap="round"/>
              </g>`,
        previewSvg: `<svg viewBox="405 520 440 205" style="width:100%;height:100%;">
                        <g fill="none" stroke="#3A1412" stroke-width="24" stroke-linecap="round">
                            <path d="M 432,558 L 508,634 M 508,558 L 432,634"/>
                            <path d="M 742,534 L 818,610 M 818,534 L 742,610"/>
                        </g>
                        <path d="M 576,684 Q 596,658 616,684 Q 636,710 656,684 Q 674,662 690,680" fill="none" stroke="#4A1715" stroke-width="16" stroke-linecap="round"/>
                     </svg>`
    }
};
window.MASCOT_ITEMS = MASCOT_ITEMS;

function buildMascotSvg(color, costume = [], mood = 'normal') {
    const costumeItems = Array.isArray(costume) ? costume : [];
    const activeFaceId = (mood === 'normal')
        ? costumeItems.find(itemId => MASCOT_ITEMS[itemId]?.category === 'face')
        : null;
    const itemSvgParts = costumeItems
        .filter(itemId => mood === 'normal' || MASCOT_ITEMS[itemId]?.category !== 'face')
        .map(itemId => MASCOT_ITEMS[itemId]?.svg || '')
        .filter(Boolean)
        .join('');

    let faceSvg = '';
    if (mood === 'knockback') {
        faceSvg = `
            <g fill="none" stroke="#3A1412" stroke-width="26" stroke-linecap="round" stroke-linejoin="round">
                <path d="M 426,555 L 512,602 L 426,648"/>
                <path d="M 822,528 L 736,574 L 822,620"/>
            </g>
            <ellipse cx="630" cy="702" rx="34" ry="42" fill="#F7B4C1" stroke="#4A1715" stroke-width="14"/>
            <path d="M 890,468 Q 928,536 922,566 A 32,32 0 1,1 858,566 Q 852,536 890,468 Z" fill="#7DD3FC" stroke="#0369A1" stroke-width="10"/>`;
    } else if (mood === 'fall') {
        faceSvg = `
            <g fill="none" stroke="#3A1412" stroke-width="24" stroke-linecap="round">
                <path d="M 432,558 L 508,634 M 508,558 L 432,634"/>
                <path d="M 742,534 L 818,610 M 818,534 L 742,610"/>
            </g>
            <ellipse cx="630" cy="705" rx="34" ry="42" fill="#F7B4C1" stroke="#4A1715" stroke-width="14"/>`;
    } else if (activeFaceId) {
        if (MASCOT_ITEMS[activeFaceId]?.keepDefaultEyes) {
            faceSvg = `
                <g fill="#3A1412">
                    <path d="M 774,512 763,517 754,531 748,558 749,585 753,602 762,621 771,630 787,634 797,630 804,623 809,613 813,593 812,567 807,546 797,526 786,515 Z"/>
                    <path d="M 463,540 456,543 444,559 438,579 436,603 439,627 447,647 458,659 472,662 482,658 489,651 494,641 498,624 499,603 494,573 486,554 474,542 Z"/>
                </g>`;
        }
    } else {
        faceSvg = `
            <g fill="#3A1412">
                <path d="M 774,512 763,517 754,531 748,558 749,585 753,602 762,621 771,630 787,634 797,630 804,623 809,613 813,593 812,567 807,546 797,526 786,515 Z"/>
                <path d="M 463,540 456,543 444,559 438,579 436,603 439,627 447,647 458,659 472,662 482,658 489,651 494,641 498,624 499,603 494,573 486,554 474,542 Z"/>
            </g>
            <path d="M 634,639 599,647 583,656 566,673 577,707 592,731 615,750 639,755 661,746 677,728 690,698 695,661 672,646 Z"
                  fill="#F7B4C1" style="stroke:#4A1715;stroke-width:12;stroke-linejoin:round;"/>`;
    }

    const bodyContent = `
        <path fill="${color}" style="stroke:#4A1715;stroke-width:12;stroke-linejoin:round;stroke-linecap:round;"
              d="M 949,257 937,249 916,240 902,239 897,241 892,251 893,276 887,295 869,313 857,320 842,325 833,323 817,312 781,294 739,280 692,271 634,268 573,274 533,283 502,293 453,315 401,348 386,346 370,339 353,323 348,312 348,284 344,273 332,272 326,274 302,289 281,310 269,328 255,358 247,389 246,421 249,441 262,472 273,486 273,491 254,526 243,553 231,593 224,632 222,670 226,698 231,713 247,738 247,742 240,747 214,748 192,754 174,764 158,779 147,799 142,823 147,848 158,867 168,878 187,892 220,907 261,915 310,915 314,919 310,952 310,978 314,999 323,1021 329,1030 349,1047 363,1054 383,1060 407,1064 440,1065 480,1059 516,1044 547,1022 604,1024 724,1019 754,1042 778,1054 822,1063 852,1063 877,1059 895,1053 920,1038 939,1017 953,986 959,955 960,900 969,894 992,891 1034,878 1062,865 1081,853 1097,840 1112,822 1121,804 1125,787 1124,769 1119,753 1107,734 1098,726 1081,716 1067,712 1042,710 1016,714 1009,709 1009,704 1021,689 1030,672 1037,649 1040,621 1038,589 1031,557 1020,524 1002,486 981,454 981,450 999,420 1005,399 1006,363 1002,343 993,316 983,296 970,277 Z"/>
        <g fill="#000000" fill-opacity="0.14">
            <path d="M 152,837 162,860 183,881 214,897 262,908 313,906 334,860 340,848 287,874 244,879 192,868 Z"/>
            <path d="M 1115,798 1083,829 1041,846 985,851 946,837 947,861 959,888 1009,879 1060,858 1100,826 Z"/>
            <path d="M 980,308 967,364 956,378 947,376 933,398 924,396 976,441 991,413 997,386 994,345 Z"/>
            <path d="M 269,344 256,386 255,420 263,453 277,476 321,432 303,426 282,403 270,371 Z"/>
            <path d="M 767,1041 727,998 712,990 638,1003 556,998 521,1032 541,1015 698,1016 729,1010 Z"/>
        </g>
        ${faceSvg}
        ${itemSvgParts ? `<g id="customization-layer">${itemSvgParts}</g>` : ''}
    `;

    if (mood === 'fall') {
        return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1254 1254" style="width:100%;height:100%;">
            <g stroke="#FFFDF7" stroke-opacity="0.72" stroke-width="14" stroke-linecap="round" fill="none">
                <path d="M 160,120 L 160,340"/>
                <path d="M 1090,140 L 1090,380"/>
                <path d="M 280,60 L 280,210"/>
                <path d="M 970,80 L 970,220"/>
            </g>
            <g transform="translate(627 650) scale(0.86) translate(-627 -650)">
                <g transform="rotate(-22 627 650)">${bodyContent}</g>
            </g>
        </svg>`;
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1254 1254" style="width:100%;height:100%;">
        <g>${bodyContent}</g>
    </svg>`;
}
window.buildMascotSvg = buildMascotSvg;

let prevRenderedUserIds = new Set();
const slotAnimTimers = new WeakMap();
let waitingEnterRafId = null;

function clearSlotAnimState(slotEl) {
    if (!slotEl) return;
    const prevTimer = slotAnimTimers.get(slotEl);
    if (prevTimer) {
        clearTimeout(prevTimer);
        slotAnimTimers.delete(slotEl);
    }
    slotEl.classList.remove('magnet-slam-in', 'magnet-peel-out', 'bomb-enter-anim', 'bomb-exit-anim', 'liar-enter-anim');
    slotEl.style.removeProperty('--bomb-enter-delay');
    slotEl.style.removeProperty('--liar-enter-delay');
    slotEl.style.animationDelay = '';
}

function playSlotEnterAnim(slotEl, gameMode, delayIdx = 0) {
    if (!slotEl) return;
    clearSlotAnimState(slotEl);
    void slotEl.offsetWidth;

    if (gameMode === 'bomb') {
        const enterDelay = delayIdx * 90;
        slotEl.style.setProperty('--bomb-enter-delay', `${enterDelay}ms`);
        slotEl.classList.add('bomb-enter-anim');
        slotAnimTimers.set(slotEl, setTimeout(() => {
            slotAnimTimers.delete(slotEl);
            slotEl.classList.remove('bomb-enter-anim');
            slotEl.style.removeProperty('--bomb-enter-delay');
        }, 960 + enterDelay));
    } else if (gameMode === 'liar') {
        const enterDelay = delayIdx * 105;
        slotEl.style.setProperty('--liar-enter-delay', `${enterDelay}ms`);
        slotEl.classList.add('liar-enter-anim');
        slotAnimTimers.set(slotEl, setTimeout(() => {
            slotAnimTimers.delete(slotEl);
            slotEl.classList.remove('liar-enter-anim');
            slotEl.style.removeProperty('--liar-enter-delay');
        }, 950 + enterDelay));
    } else if (gameMode === 'bingo') {
        const enterDelay = delayIdx * 85;
        slotEl.style.animationDelay = `${enterDelay}ms`;
        slotEl.classList.add('magnet-slam-in');
        slotAnimTimers.set(slotEl, setTimeout(() => {
            slotAnimTimers.delete(slotEl);
            slotEl.classList.remove('magnet-slam-in');
            slotEl.style.animationDelay = '';
        }, 850 + enterDelay));
    }
}

function triggerWaitingStageEnter() {
    if (waitingEnterRafId) {
        cancelAnimationFrame(waitingEnterRafId);
        waitingEnterRafId = null;
    }
    const waitingMatrix = document.getElementById('waiting-player-matrix');
    if (window.gameType !== 'bingo' && window.gameType !== 'bomb' && window.gameType !== 'liar') {
        if (waitingMatrix) {
            waitingMatrix.querySelectorAll('.player-slot').forEach(clearSlotAnimState);
        }
        return;
    }
    waitingEnterRafId = requestAnimationFrame(() => {
        waitingEnterRafId = null;
        const matrix = document.getElementById('waiting-player-matrix');
        if (!matrix) return;
        const slots = matrix.querySelectorAll('.player-slot:not(.empty)');
        slots.forEach((slot) => {
            const slotIdx = parseInt(slot.getAttribute('data-slot-index') || '0', 10);
            playSlotEnterAnim(slot, window.gameType, slotIdx);
        });
    });
}

function updateSlotMatrix(matrixEl, users, isWaitingMatrix) {
    if (!matrixEl) return;
    const totalSlots = 8;

    let slotEls = matrixEl.querySelectorAll('.player-slot');
    if (slotEls.length !== totalSlots) {
        let initHtml = '';
        for (let i = 0; i < totalSlots; i++) {
            initHtml += `<div class="player-slot empty" data-slot-index="${i}"></div>`;
        }
        matrixEl.innerHTML = initHtml;
        slotEls = matrixEl.querySelectorAll('.player-slot');
    }

    // [고정 슬롯 매핑]: user.slotIndex (0~7) 기준 정렬
    const usersBySlot = new Array(totalSlots).fill(null);
    users.forEach(u => {
        if (u && typeof u.slotIndex === 'number' && u.slotIndex >= 0 && u.slotIndex < totalSlots) {
            usersBySlot[u.slotIndex] = u;
        }
    });
    // slotIndex가 누락된 경우 빈 슬롯에 순차 배치 (하위 호환)
    users.forEach(u => {
        if (u && typeof u.slotIndex !== 'number') {
            const emptyIdx = usersBySlot.indexOf(null);
            if (emptyIdx !== -1) usersBySlot[emptyIdx] = u;
        }
    });

    let bombEnterCount = 0;
    let liarEnterCount = 0;

    for (let i = 0; i < totalSlots; i++) {
        const slotEl = slotEls[i];
        slotEl.setAttribute('data-slot-index', i);
        const user = usersBySlot[i];
        const prevUserId = slotEl.getAttribute('data-user-id');

        if (user) {
            const isMe = user.id === socket.id;
            const isUserHost = typeof user.isHost === 'boolean' ? user.isHost : (users[0] && users[0].id === user.id);
            const isReady = user.isReady || isUserHost;
            const userColor = user.color || '#FC944D';

            const isNewlySeated = prevUserId !== user.id;

            let crownHtml = isUserHost ? `<i class="fas fa-crown host-crown"></i>` : '';

            let badgeClass = '';
            let badgeText = '';
            if (user.confirmedResult === false) {
                badgeClass = 'badge-unconfirmed';
                badgeText = '결과 확인 중';
            } else if (user.isCustomizing) {
                badgeClass = 'badge-customizing';
                badgeText = '코디 중';
            } else {
                badgeClass = isReady ? 'badge-ready' : 'badge-waiting';
                badgeText = isUserHost ? '방장' : (isReady ? '준비 완료' : '대기 중...');
            }

            const safeName = window.escapeHtml ? window.escapeHtml(user.name) : user.name;
            const safeJsName = (user.name || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            let kickHtml = (isHost && !isMe) ? `<div class="slot-kick-btn" onclick="window.confirmKick('${user.id}', '${safeJsName}')">✕</div>` : '';
            const editTokenHtml = isMe ? `<button type="button" class="slot-edit-token" onclick="event.stopPropagation(); window.openCustomModal && window.openCustomModal();" title="내 캐릭터 꾸미기"><i class="fas fa-palette"></i> 꾸미기</button>` : '';

            slotEl.setAttribute('data-user-id', user.id);
            slotEl.style.setProperty('--slot-color', userColor);

            // 카드 전체 클릭 방지: 카드 전체 대신 우상단 꾸미기 버튼 및 하단 컨트롤 바 버튼으로만 모달 오픈
            slotEl.removeAttribute('onclick');
            slotEl.removeAttribute('title');

            if (isWaitingMatrix && window.gameType === 'liar') {
                // 라이어 수사본부 전용 머그샷 슬롯 레이아웃
                const slotNum = String(i + 1).padStart(2, '0');
                const liarStatusText = isUserHost ? '수사 지휘' : (isReady ? '심문 준비' : '조율 중');
                const liarStatusClass = isUserHost ? 'host' : (isReady ? 'ready' : 'waiting');
                slotEl.innerHTML = `
                    <span class="liar-evidence-tag" style="background-color: ${userColor}; color: #221207;">NO.${slotNum}</span>
                    ${editTokenHtml}
                    <div class="liar-mugshot-stage" data-slot-num="${slotNum}">${buildMascotSvg(userColor, user.costume || [])}</div>
                    <div class="liar-slot-name">${safeName}${isMe ? ' (나)' : ''}</div>
                    <div class="liar-status-stamp ${liarStatusClass}">${liarStatusText}</div>
                    ${kickHtml}
                `;
            } else if (isWaitingMatrix && window.gameType === 'bomb') {
                // 폭탄 돌리기 화산 고원 전용 바위 기둥 발판 생존자 (슬롯별 4종 암석 바리에이션)
                const bombStatusText = isUserHost ? '방장' : (isReady ? '생존 준비' : '정비 중');
                const bombStatusClass = isUserHost ? 'host' : (isReady ? 'ready' : 'waiting');
                const pillarVariants = [
                    // 0형: 묵직한 현무암 기둥 + 좌측 용암 틈새
                    `
                        <ellipse cx="110" cy="108" rx="102" ry="8" fill="#EA580C" opacity="0.3"/>
                        <polygon points="18,24 202,24 192,102 152,110 68,110 28,102" fill="#4B3B34" stroke="#1E110C" stroke-width="3" stroke-linejoin="round"/>
                        <polygon points="18,24 60,34 62,108 28,102" fill="#6D584F"/>
                        <polygon points="160,34 202,24 192,102 152,110" fill="#2D201B"/>
                        <polygon points="28,80 192,80 192,102 152,110 68,110 28,102" fill="#EA580C" opacity="0.22"/>
                        <polyline points="60,34 56,74 62,108" fill="none" stroke="#1E110C" stroke-width="2.2" stroke-linecap="round"/>
                        <polyline points="160,34 164,72 152,110" fill="none" stroke="#1E110C" stroke-width="2.2" stroke-linecap="round"/>
                        <polyline points="32,56 46,66 40,80" fill="none" stroke="#EA580C" stroke-width="1.8" stroke-linecap="round" opacity="0.8"/>
                        <polygon points="12,24 38,10 182,10 208,24 176,36 44,36" fill="#8C756A" stroke="#1E110C" stroke-width="3" stroke-linejoin="round"/>
                        <polyline points="42,16 178,16" fill="none" stroke="#B59D91" stroke-width="2" stroke-linecap="round" opacity="0.75"/>
                    `,
                    // 1형: 우측으로 비스듬히 깎인 절벽 기둥 + 좌측 단차 바위턱
                    `
                        <ellipse cx="108" cy="108" rx="96" ry="7" fill="#EA580C" opacity="0.28"/>
                        <polygon points="16,26 204,22 180,104 144,111 64,109 24,96" fill="#473730" stroke="#1E110C" stroke-width="3" stroke-linejoin="round"/>
                        <polygon points="16,26 54,36 52,104 24,96" fill="#725C52"/>
                        <polygon points="164,32 204,22 180,104 144,111" fill="#291D18"/>
                        <polygon points="6,52 28,44 32,88 10,82" fill="#5D4B43" stroke="#1E110C" stroke-width="2.4" stroke-linejoin="round"/>
                        <polygon points="24,80 184,80 180,104 144,111 64,109 24,96" fill="#EA580C" opacity="0.2"/>
                        <polyline points="164,32 156,74 144,111" fill="none" stroke="#1E110C" stroke-width="2.2" stroke-linecap="round"/>
                        <polyline points="174,56 188,48" fill="none" stroke="#EA580C" stroke-width="1.6" stroke-linecap="round" opacity="0.75"/>
                        <polygon points="10,25 34,9 186,11 208,22 178,35 42,36" fill="#877065" stroke="#1E110C" stroke-width="3" stroke-linejoin="round"/>
                        <polyline points="38,15 180,17" fill="none" stroke="#B0988C" stroke-width="2" stroke-linecap="round" opacity="0.7"/>
                    `,
                    // 2형: 좁고 날카로운 첨탑 기둥 + 양옆 암석 파편
                    `
                        <ellipse cx="110" cy="108" rx="90" ry="7" fill="#EA580C" opacity="0.32"/>
                        <polygon points="22,24 198,24 172,104 138,112 82,112 48,104" fill="#43342E" stroke="#1E110C" stroke-width="3" stroke-linejoin="round"/>
                        <polygon points="22,24 62,36 74,110 48,104" fill="#68544B"/>
                        <polygon points="158,36 198,24 172,104 138,112" fill="#281C17"/>
                        <polygon points="8,70 22,64 26,82 12,86" fill="#5C4A42" stroke="#1E110C" stroke-width="2" stroke-linejoin="round"/>
                        <polygon points="196,60 212,66 206,82 192,78" fill="#43342E" stroke="#1E110C" stroke-width="2" stroke-linejoin="round"/>
                        <polygon points="44,82 176,82 172,104 138,112 82,112 48,104" fill="#EA580C" opacity="0.24"/>
                        <polyline points="62,36 68,78 74,110" fill="none" stroke="#1E110C" stroke-width="2" stroke-linecap="round"/>
                        <polyline points="158,36 150,76 138,112" fill="none" stroke="#1E110C" stroke-width="2" stroke-linecap="round"/>
                        <polygon points="14,24 44,10 176,10 206,24 172,37 48,37" fill="#90796E" stroke="#1E110C" stroke-width="3" stroke-linejoin="round"/>
                        <polyline points="48,16 172,16" fill="none" stroke="#BAA397" stroke-width="2" stroke-linecap="round" opacity="0.75"/>
                    `,
                    // 3형: 2단 층리 구조 화산암 + 우측 용암 균열
                    `
                        <ellipse cx="110" cy="108" rx="104" ry="8" fill="#EA580C" opacity="0.28"/>
                        <polygon points="16,24 204,24 198,64 192,104 148,110 72,110 28,104 22,64" fill="#4E3E37" stroke="#1E110C" stroke-width="3" stroke-linejoin="round"/>
                        <polygon points="16,24 58,34 56,107 28,104 22,64" fill="#705B51"/>
                        <polygon points="162,34 204,24 198,64 192,104 148,110 160,64" fill="#2B1F1A"/>
                        <polyline points="22,64 56,66" fill="none" stroke="#1E110C" stroke-width="2.2" stroke-linecap="round"/>
                        <polyline points="162,64 198,64" fill="none" stroke="#1E110C" stroke-width="2.2" stroke-linecap="round"/>
                        <polyline points="172,46 184,54 176,68" fill="none" stroke="#EA580C" stroke-width="1.8" stroke-linecap="round" opacity="0.8"/>
                        <polygon points="28,80 192,80 192,104 148,110 72,110 28,104" fill="#EA580C" opacity="0.22"/>
                        <polygon points="10,24 36,11 184,11 210,24 178,36 42,36" fill="#856E63" stroke="#1E110C" stroke-width="3" stroke-linejoin="round"/>
                        <polyline points="40,17 180,17" fill="none" stroke="#AD9589" stroke-width="2" stroke-linecap="round" opacity="0.72"/>
                    `
                ];
                const pillarOrder = [0, 1, 2, 3, 2, 3, 0, 1];
                const pillarBody = pillarVariants[pillarOrder[i % pillarOrder.length]];
                slotEl.innerHTML = `
                    ${editTokenHtml}
                    <div class="bomb-cliff-sky">
                        <div class="bomb-survivor-stage">${buildMascotSvg(userColor, user.costume || [])}</div>
                    </div>
                    <div class="bomb-cliff-ledge">
                        <svg class="bomb-pillar-svg" viewBox="0 0 220 116" preserveAspectRatio="none" aria-hidden="true">
                            ${pillarBody}
                            <!-- 마스코트 발밑 접지 그림자 -->
                            <ellipse cx="110" cy="23" rx="34" ry="6.5" fill="#140704" opacity="0.5"/>
                        </svg>
                        <div class="bomb-ledge-info">
                            <div class="bomb-slot-name">${safeName}${isMe ? ' (나)' : ''}</div>
                            <div class="bomb-status-badge ${bombStatusClass}">${bombStatusText}</div>
                        </div>
                    </div>
                    ${kickHtml}
                `;
            } else {
                // 기본 / 빙고 슬롯 레이아웃
                slotEl.innerHTML = `
                    ${editTokenHtml}
                    ${crownHtml}
                    <div class="avatar-wrap">${buildMascotSvg(userColor, user.costume || [])}</div>
                    <div class="player-name">${safeName}${isMe ? ' (나)' : ''}</div>
                    <span class="player-badge ${badgeClass}">${badgeText}</span>
                    ${kickHtml}
                `;
            }

            slotEl.classList.remove('empty', 'magnet-peel-out', 'bomb-exit-anim');
            if (isMe) {
                slotEl.classList.add('is-me');
            } else {
                slotEl.classList.remove('is-me');
            }

            const shouldAnimate = Boolean(isWaitingMatrix && window.gameType === 'bingo');
            const shouldBombAnimate = Boolean(isWaitingMatrix && window.gameType === 'bomb');
            const shouldLiarAnimate = Boolean(isWaitingMatrix && window.gameType === 'liar');

            // [자석 찰칵 슬램]: 새 유저 입장 시 카드 안착 + 자석 핀 쾅! 슬램 (오직 빙고 대기방에서만 실행)
            if (shouldAnimate && isNewlySeated && !prevRenderedUserIds.has(user.id)) {
                playSlotEnterAnim(slotEl, 'bingo', 0);
            } else if (shouldBombAnimate && isNewlySeated && !prevRenderedUserIds.has(user.id)) {
                // [폭탄 돌리기 입장 연출]: 바위 상승(360ms) -> 마스코트 낙하 착지(380ms) -> 정보 페이드인(200ms)
                playSlotEnterAnim(slotEl, 'bomb', bombEnterCount++);
            } else if (shouldLiarAnimate && isNewlySeated && !prevRenderedUserIds.has(user.id)) {
                // [라이어 대기실 입장 연출]: 기밀 검열 바(CLASSIFIED / SUSPECT) 상하 개방 -> 이름·도장 해금
                playSlotEnterAnim(slotEl, 'liar', liarEnterCount++);
            } else {
                clearSlotAnimState(slotEl);
            }
        } else {
            // 유저가 없는 빈 슬롯
            const shouldAnimate = Boolean(isWaitingMatrix && window.gameType === 'bingo');
            const shouldBombAnimate = Boolean(isWaitingMatrix && window.gameType === 'bomb');
            const shouldLiarAnimate = Boolean(isWaitingMatrix && window.gameType === 'liar');
            const emptyHtml = (isWaitingMatrix && window.gameType === 'liar')
                ? `<div class="liar-empty-slot"><i class="fas fa-user-secret"></i><span>공석</span></div>`
                : ((isWaitingMatrix && window.gameType === 'bomb')
                    ? `<div class="bomb-empty-slot"><span>생존자 합류 대기</span></div>`
                    : '');

            if (prevUserId && shouldAnimate) {
                // [자석 핀 뽑기 & 카드 낙하]: 방금 유저가 퇴장한 슬롯 (오직 빙고 대기방에서만 실행)
                slotEl.classList.remove('magnet-slam-in');
                slotEl.classList.add('magnet-peel-out');
                slotEl.addEventListener('animationend', function onDropEnd(e) {
                    if (e.animationName === 'cardDropOut') {
                        slotEl.removeEventListener('animationend', onDropEnd);
                        // 퇴장 모션 종료 후 빈 슬롯으로 부드럽게 초기화
                        if (slotEl.classList.contains('magnet-peel-out')) {
                            slotEl.removeAttribute('data-user-id');
                            slotEl.removeAttribute('onclick');
                            slotEl.removeAttribute('title');
                            slotEl.className = 'player-slot empty empty-fade-in';
                            slotEl.style.removeProperty('--slot-color');
                            slotEl.style.animationDelay = '';
                            slotEl.innerHTML = emptyHtml;
                        }
                    }
                });
            } else if (prevUserId && shouldBombAnimate && !slotEl.classList.contains('bomb-exit-anim')) {
                // [폭탄 돌리기 퇴장 연출]: 바위 먼저 추락 -> 마스코트 뒤늦게 추락 후 빈 자리 복귀
                clearSlotAnimState(slotEl);
                slotEl.classList.add('bomb-exit-anim');
                slotAnimTimers.set(slotEl, setTimeout(() => {
                    slotAnimTimers.delete(slotEl);
                    if (slotEl.classList.contains('bomb-exit-anim')) {
                        slotEl.removeAttribute('data-user-id');
                        slotEl.removeAttribute('onclick');
                        slotEl.removeAttribute('title');
                        slotEl.className = 'player-slot empty empty-fade-in';
                        slotEl.style.removeProperty('--slot-color');
                        slotEl.innerHTML = emptyHtml;
                    }
                }, 720));
            } else if (!slotEl.classList.contains('magnet-peel-out') && !slotEl.classList.contains('bomb-exit-anim')) {
                // 원래부터 빈 슬롯이거나 모션 미적용 상태 (1단계 로비 및 타 게임)
                clearSlotAnimState(slotEl);
                slotEl.removeAttribute('data-user-id');
                slotEl.removeAttribute('onclick');
                slotEl.removeAttribute('title');
                slotEl.className = 'player-slot empty';
                slotEl.style.removeProperty('--slot-color');
                slotEl.innerHTML = emptyHtml;
            }
        }
    }
}

function renderPlayerMatrix(users) {
    const lobbyMatrix = document.getElementById('lobby-player-matrix');
    const waitingMatrix = document.getElementById('waiting-player-matrix');
    const lobbyCount = document.getElementById('lobby-user-count');
    const waitingCount = document.getElementById('waiting-user-count');

    // 1단계 로비 매트릭스 업데이트
    updateSlotMatrix(lobbyMatrix, users, false);
    // 2단계 대기방 매트릭스 업데이트
    updateSlotMatrix(waitingMatrix, users, true);

    prevRenderedUserIds = new Set(users.map(u => u.id));

    const countText = `참가: ${users.length} / 8`;
    if (lobbyCount) lobbyCount.textContent = countText;
    if (waitingCount) waitingCount.textContent = countText;

    // 하단 바 실시간 상태 인디케이터 업데이트
    const statusBarEl = document.getElementById('waiting-game-status-bar');
    if (statusBarEl) {
        const userCount = users.length;
        const minCount = (window.gameType === 'liar') ? 3 : 2;
        if (userCount < minCount) {
            statusBarEl.textContent = `인원 부족 (최소 ${minCount}인 필요 · 현재 ${userCount}명)`;
            statusBarEl.style.color = '#FFA07A';
            statusBarEl.style.borderColor = 'rgba(255, 160, 122, 0.4)';
        } else {
            statusBarEl.textContent = `${userCount}명 참가 중 · 게임 시작 가능`;
            statusBarEl.style.color = '#FFE885';
            statusBarEl.style.borderColor = 'rgba(250, 246, 238, 0.3)';
        }
    }

    if (window.updateIntegratedStartBtnState) {
        window.updateIntegratedStartBtnState();
    }

    // 커스텀 모달이 열려 있다면 팔레트 상태 동기화
    if (window.isCustomModalOpen) {
        renderCustomShowroom();
    }
}

window.updateIntegratedStartBtnState = function () {
    const intStartBtn = document.getElementById('integrated-start-btn');
    if (!intStartBtn) return;

    const gType = window.gameType;
    if (!gType || gType === 'lobby') return;

    const users = window.roomPlayers || [];
    const minPlayers = gType === 'liar' ? 3 : 2;
    const hasUnconfirmed = users.some(u => u.confirmedResult === false);

    // 버튼 텍스트 설정 (라이어: 심문 개시, 폭탄: 서바이벌 출발, 그 외: 게임 시작)
    intStartBtn.textContent = gType === 'liar' ? '심문 개시' : (gType === 'bomb' ? '서바이벌 출발' : '게임 시작');
    intStartBtn.disabled = false;
    intStartBtn.style.opacity = '';

    // 빙고 AI 단어 구성 중이거나 쿨타임 대기 중이면 툴팁으로 안내
    if (gType === 'bingo' && window.isFetchingTheme) {
        intStartBtn.classList.add('is-disabled');
        intStartBtn.setAttribute('data-tooltip', '단어 구성 중...');
        return;
    }
    if (gType === 'bingo' && window.aiCooldownEndTime && Date.now() < window.aiCooldownEndTime) {
        const remaining = Math.ceil((window.aiCooldownEndTime - Date.now()) / 1000);
        intStartBtn.classList.add('is-disabled');
        intStartBtn.setAttribute('data-tooltip', `생성 쿨타임 대기 (${remaining}초)`);
        return;
    }

    if (users.length < minPlayers) {
        intStartBtn.classList.add('is-disabled');
        intStartBtn.disabled = true;
        intStartBtn.setAttribute('data-tooltip', `최소 ${minPlayers}명 필요`);
    } else if (hasUnconfirmed) {
        intStartBtn.classList.add('is-disabled');
        intStartBtn.disabled = true;
        intStartBtn.setAttribute('data-tooltip', '결과 확인 대기');
    } else {
        intStartBtn.classList.remove('is-disabled', 'tooltip-flash', 'btn-shake');
        intStartBtn.disabled = false;
        intStartBtn.removeAttribute('data-tooltip');
    }
};

// =============================================
//  통합 마스코트 커스텀 모달 엔진
// =============================================
window.isCustomModalOpen = false;
let customDraftColor = '#FC944D';
let customDraftCostume = [];
let customCategoryFilter = 'all';

function getCommittedMyLook() {
    const users = window.roomPlayers || [];
    const me = users.find(u => u.id === socket.id);
    const rawColor = (me && me.color) ? me.color : (localStorage.getItem('pp_color') || '#FC944D');
    const color = MASCOT_COLOR_PRESETS.find(c => c.toUpperCase() === rawColor.toUpperCase()) || rawColor;
    let costume = [];
    if (me && Array.isArray(me.costume)) {
        costume = [...me.costume];
    } else {
        try { costume = JSON.parse(localStorage.getItem('pp_costume') || '[]'); } catch(e) {}
    }
    return { color, costume };
}

function renderCustomShowroom() {
    const users = window.roomPlayers || [];
    const me = users.find(u => u.id === socket.id);
    const committedColor = (me && me.color) ? me.color : (localStorage.getItem('pp_color') || '#FC944D');
    const activeColor = window.isCustomModalOpen ? customDraftColor : committedColor;
    const activeCostume = window.isCustomModalOpen ? customDraftCostume : getCommittedMyLook().costume;

    const mascotSvg = buildMascotSvg(activeColor, activeCostume);
    const usedByOthers = new Set(
        users.filter(u => u.id !== socket.id).map(u => (u.color || '').toUpperCase()).filter(Boolean)
    );

    const paletteHtml = MASCOT_COLOR_PRESETS.map(c => {
        const isTakenByOther = usedByOthers.has(c.toUpperCase());
        const isSelected = c.toUpperCase() === activeColor.toUpperCase();
        const takenClass = isTakenByOther ? 'swatch-taken' : '';
        const selectedClass = isSelected ? 'swatch-selected' : '';
        const name = MASCOT_COLOR_NAMES[c] || c;
        const onclick = isTakenByOther ? '' : `window.selectDraftColor('${c}')`;
        return `<button type="button" class="showroom-swatch ${takenClass} ${selectedClass}" style="background:${c}" title="${name}${isTakenByOther ? ' (사용 중)' : ''}" ${isTakenByOther ? 'disabled' : `onclick="${onclick}"`}></button>`;
    }).join('');

    // 좌측 4개 장비 슬롯 (머리 / 표정 / 얼굴 / 목)
    const equipSlotsEl = document.getElementById('custom-equip-slots');
    if (equipSlotsEl) {
        const slotMeta = [
            { cat: 'head', label: '머리' },
            { cat: 'face', label: '표정' },
            { cat: 'eyes', label: '얼굴' },
            { cat: 'body', label: '목' }
        ];
        equipSlotsEl.innerHTML = slotMeta.map(s => {
            const equippedId = activeCostume.find(id => MASCOT_ITEMS[id]?.category === s.cat);
            if (equippedId) {
                const it = MASCOT_ITEMS[equippedId];
                return `<button type="button" class="equip-slot filled" title="${it.name} (클릭해 해제)" onclick="window.toggleCostumeItem('${equippedId}')">${it.previewSvg || ''}</button>`;
            }
            return `<button type="button" class="equip-slot empty" title="${s.label} 탭으로 이동" onclick="window.setCustomCategoryFilter('${s.cat}')"><span class="equip-slot-label">${s.label}</span></button>`;
        }).join('');
    }

    // 우측 소품 타일 그리드 (부위별 그룹 정렬 + 줄바꿈 구분)
    const itemGridEl = document.getElementById('custom-modal-item-grid');
    if (itemGridEl) {
        const catOrder = ['head', 'face', 'eyes', 'body'];
        const catLabels = { head: '머리', face: '표정', eyes: '얼굴', body: '목' };
        const renderCard = (itemId) => {
            const item = MASCOT_ITEMS[itemId];
            const isEquipped = activeCostume.includes(itemId);
            return `
                <button type="button" class="costume-item-card ${isEquipped ? 'selected' : ''}" onclick="window.toggleCostumeItem('${itemId}')">
                    ${isEquipped ? '<span class="costume-eq-badge">착용</span>' : ''}
                    <div class="costume-item-icon-box">${item.previewSvg || ''}</div>
                    <div class="costume-item-name">${item.name}</div>
                </button>
            `;
        };
        const getSortedIds = (cat) => Object.keys(MASCOT_ITEMS)
            .filter(id => MASCOT_ITEMS[id]?.category === cat)
            .sort((a, b) => (MASCOT_ITEMS[a]?.name || '').localeCompare(MASCOT_ITEMS[b]?.name || '', 'ko'));

        if (customCategoryFilter === 'all') {
            itemGridEl.innerHTML = catOrder.map(cat => {
                const ids = getSortedIds(cat);
                if (ids.length === 0) return '';
                return `<div class="costume-group-divider">${catLabels[cat]}</div>` + ids.map(renderCard).join('');
            }).join('');
        } else {
            itemGridEl.innerHTML = getSortedIds(customCategoryFilter).map(renderCard).join('');
        }
    }

    // 필터 탭 active 동기화
    const filterTabsEl = document.getElementById('custom-filter-tabs');
    if (filterTabsEl) {
        filterTabsEl.querySelectorAll('.showroom-tab-btn').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-cat') === customCategoryFilter);
        });
    }

    const colorLabelEl = document.getElementById('custom-color-name-label');
    if (colorLabelEl) {
        colorLabelEl.textContent = MASCOT_COLOR_NAMES[activeColor.toUpperCase()] || '';
    }

    const modalAvatar = document.getElementById('custom-modal-avatar-stage');
    const modalPalette = document.getElementById('custom-modal-palette-row');
    if (modalAvatar) modalAvatar.innerHTML = mascotSvg;
    if (modalPalette) modalPalette.innerHTML = paletteHtml;
}
window.renderCustomShowroom = renderCustomShowroom;

window.setCustomCategoryFilter = function(cat) {
    customCategoryFilter = cat || 'all';
    renderCustomShowroom();
};

window.selectDraftColor = function(newColor) {
    customDraftColor = newColor;
    renderCustomShowroom();
};

// 소품(코스튬) 드래프트 토글 장착/해제 함수 (저장하기 전까지 서버 미전송)
window.toggleCostumeItem = function(itemId) {
    if (itemId === 'none') {
        customDraftCostume = [];
        renderCustomShowroom();
        return;
    }
    if (itemId.startsWith('none_')) {
        const targetCat = itemId.replace('none_', '');
        customDraftCostume = customDraftCostume.filter(id => MASCOT_ITEMS[id]?.category !== targetCat);
        renderCustomShowroom();
        return;
    }

    const targetItem = MASCOT_ITEMS[itemId];
    if (!targetItem) return;

    if (customDraftCostume.includes(itemId)) {
        customDraftCostume = customDraftCostume.filter(id => id !== itemId);
    } else {
        customDraftCostume = customDraftCostume.filter(id => {
            const it = MASCOT_ITEMS[id];
            return !it || it.category !== targetItem.category;
        });
        customDraftCostume.push(itemId);
    }
    renderCustomShowroom();
};

window.changeMyColor = function(newColor) {
    localStorage.setItem('pp_color', newColor);
    socket.emit('change color', newColor);
    renderCustomShowroom();
};

window.changeMyCostume = function(newCostume) {
    if (!Array.isArray(newCostume)) return;
    try {
        localStorage.setItem('pp_costume', JSON.stringify(newCostume));
    } catch(e) {}
    socket.emit('change costume', newCostume);
    renderCustomShowroom();
};

// 마스코트 꾸미기 모달 제어 함수 (X 닫기 시 저장 없이 폐기, 저장하기 클릭 시 커밋)
function openCustomModal() {
    const modal = document.getElementById('custom-showroom-modal');
    if (!modal) return;
    const committed = getCommittedMyLook();
    customDraftColor = committed.color;
    customDraftCostume = [...committed.costume];
    customCategoryFilter = 'all';
    modal.style.display = 'block';
    window.isCustomModalOpen = true;
    socket.emit('set customizing status', true);
    renderCustomShowroom();
}

function closeCustomModal() {
    const modal = document.getElementById('custom-showroom-modal');
    if (!modal) return;
    if (modal.style.display === 'block') {
        modal.style.display = 'none';
        window.isCustomModalOpen = false;
        socket.emit('set customizing status', false);
    }
}

function saveCustomModal() {
    const users = window.roomPlayers || [];
    const usedByOthers = new Set(
        users.filter(u => u.id !== socket.id).map(u => (u.color || '').toUpperCase()).filter(Boolean)
    );
    if (usedByOthers.has((customDraftColor || '').toUpperCase())) {
        if (window.showToast) {
            window.showToast('다른 참가자가 먼저 선택한 색상입니다. 다른 색상을 골라주세요.', 'warning');
        }
        renderCustomShowroom();
        return;
    }

    localStorage.setItem('pp_color', customDraftColor);
    try {
        localStorage.setItem('pp_costume', JSON.stringify(customDraftCostume));
    } catch(e) {}
    socket.emit('change color', customDraftColor);
    socket.emit('change costume', customDraftCostume);
    closeCustomModal();
}

window.openCustomModal = openCustomModal;
window.openCustomShowroom = openCustomModal;
window.closeCustomModal = closeCustomModal;
window.saveCustomModal = saveCustomModal;

// 대기실 및 게임 대기방 [내 캐릭터 꾸미기] 버튼 통합 이벤트 바인딩
(function initCustomModalEvents() {
    const lobbyBtn = document.getElementById('lobby-custom-toggle-btn');
    const waitingBtn = document.getElementById('waiting-custom-toggle-btn');
    const closeX = document.getElementById('custom-modal-close-x');
    const doneBtn = document.getElementById('custom-modal-done-btn');
    const resetBtn = document.getElementById('custom-reset-btn');
    const randomBtn = document.getElementById('custom-random-btn');
    const modal = document.getElementById('custom-showroom-modal');

    if (lobbyBtn) {
        lobbyBtn.addEventListener('click', openCustomModal);
    }
    if (waitingBtn) {
        waitingBtn.addEventListener('click', openCustomModal);
    }
    if (closeX) {
        closeX.addEventListener('click', closeCustomModal);
    }
    if (doneBtn) {
        doneBtn.addEventListener('click', saveCustomModal);
    }
    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            customDraftCostume = [];
            renderCustomShowroom();
        });
    }
    if (randomBtn) {
        randomBtn.addEventListener('click', () => {
            const users = window.roomPlayers || [];
            const usedByOthers = new Set(
                users.filter(u => u.id !== socket.id).map(u => (u.color || '').toUpperCase()).filter(Boolean)
            );
            const freeColors = MASCOT_COLOR_PRESETS.filter(c => !usedByOthers.has(c.toUpperCase()));
            if (freeColors.length > 0) {
                customDraftColor = freeColors[Math.floor(Math.random() * freeColors.length)];
            }
            const byCat = { head: [], face: [], eyes: [], body: [] };
            Object.keys(MASCOT_ITEMS).forEach(id => {
                const cat = MASCOT_ITEMS[id]?.category;
                if (byCat[cat]) byCat[cat].push(id);
            });
            const next = [];
            ['head', 'face', 'eyes', 'body'].forEach(cat => {
                const list = byCat[cat];
                const chance = (cat === 'face') ? 0.55 : 0.75;
                if (list.length > 0 && Math.random() < chance) {
                    next.push(list[Math.floor(Math.random() * list.length)]);
                }
            });
            customDraftCostume = next;
            renderCustomShowroom();
        });
    }
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                closeCustomModal();
            }
        });
    }
})();

// 설정 실시간 수신 핸들러 등록
socket.on('lobby settings updated', (data) => {
    if (data) {
        if (data.bingo) latestSettings.bingo = data.bingo;
        if (data.liar) latestSettings.liar = data.liar;
        if (data.bomb) latestSettings.bomb = data.bomb;

        // 현재 특정 대기방 상태라면 통합 프리뷰 리렌더링
        if (window.gameType && window.gameType !== 'lobby') {
            updateIntegratedLobbySettingsPreview(window.gameType);
        }
    }
});

// 통합 프리뷰 드로잉 엔진 (칠판 [학급 규칙] 포스트잇 메모 태그)
function updateIntegratedLobbySettingsPreview(gameType) {
    const previewContainer = document.getElementById('integrated-preview-container');
    if (!previewContainer) return;

    let html = '';

    if (gameType === 'bingo') {
        const settings = latestSettings.bingo;
        const topicText = (settings.topic && settings.topic.trim() !== '') ? settings.topic.trim() : '자유 주제';
        const turnOrderText = settings.turnOrder === 'random' ? '랜덤' : (settings.turnOrder === 'join_asc' ? '입장순' : '방장 우선');
        const limitVal = settings.turnTimeLimit !== undefined ? settings.turnTimeLimit : (settings.turnTime !== undefined ? settings.turnTime : 15);
        const timeLimitText = limitVal === 0 ? '무제한' : `${limitVal}초`;
        html = `
            <div class="chalk-memo-tag">
                <div class="memo-tape"></div>
                <div class="memo-header-title">학급 규칙</div>
                <div class="memo-rules-list">
                    <span class="memo-rule-item">빙고 <strong>${settings.winLines}줄</strong></span>
                    <span class="memo-dot">·</span>
                    <span class="memo-rule-item">제한 <strong>${timeLimitText}</strong></span>
                    <span class="memo-dot">·</span>
                    <span class="memo-rule-item">순서 <strong>${turnOrderText}</strong></span>
                    <span class="memo-dot">·</span>
                    <span class="memo-rule-item" title="${topicText}">주제 <strong class="memo-topic-text">${topicText}</strong></span>
                    <span class="memo-dot">·</span>
                    <span class="memo-rule-item">이벤트 <strong>${settings.useEvents ? 'ON' : 'OFF'}</strong></span>
                </div>
            </div>
        `;
    } else if (gameType === 'liar') {
        const settings = latestSettings.liar;
        const descRounds = settings.descRounds === 1 ? 1 : 2;
        const catList = Array.isArray(settings.selectedCategories) ? settings.selectedCategories : [];
        const totalCats = window.liarTotalCategoryCount || 0;
        if (catList.length > 1 && totalCats === 0 && !window._liarCatCountRequested && typeof socket !== 'undefined') {
            window._liarCatCountRequested = true;
            socket.emit('request liar categories');
            socket.once('liar categories', (cats) => {
                window._liarCatCountRequested = false;
                window.liarTotalCategoryCount = Array.isArray(cats) ? cats.length : 0;
                if (window.gameType === 'liar') {
                    updateIntegratedLobbySettingsPreview('liar');
                }
            });
        }
        let categorySummary = '전체';
        if (catList.length === 1) {
            categorySummary = catList[0];
        } else if (catList.length > 1) {
            categorySummary = (totalCats > 0 && catList.length >= totalCats)
                ? '전체'
                : `${catList[0]} 외 ${catList.length - 1}개`;
        }
        const categoryTooltip = catList.length > 0 ? catList.join(', ') : '전체 카테고리';
        html = `
            <div class="liar-dossier-preview-box">
                <span class="dossier-preview-title">수사 규칙</span>
                <div class="dossier-preview-item">
                    <span class="dp-label">카테고리</span>
                    <strong class="dp-val" title="${categoryTooltip}">${categorySummary}</strong>
                </div>
                <div class="dossier-preview-item">
                    <span class="dp-label">발언</span>
                    <strong class="dp-val">${descRounds}바퀴</strong>
                </div>
                <div class="dossier-preview-item">
                    <span class="dp-label">목표</span>
                    <strong class="dp-val">${settings.winTarget}승</strong>
                </div>
            </div>
        `;
    } else if (gameType === 'bomb') {
        const settings = latestSettings.bomb;
        const timerText = settings.timerRange === 'short' ? '짧게' : (settings.timerRange === 'long' ? '길게' : '보통');
        const cats = Array.isArray(settings.selectedCategories) ? settings.selectedCategories : [];
        const catText = cats.length > 0 ? (cats.length === 1 ? cats[0] : `${cats[0]} 외 ${cats.length - 1}개`) : '전체 랜덤';
        const catTitle = cats.length > 0 ? cats.join(', ') : '전체 랜덤';
        html = `
            <div class="bomb-survival-preview-box">
                <span class="bomb-sign-tri" aria-hidden="true">!</span>
                <span class="bomb-preview-title">생존 규칙</span>
                <div class="bomb-preview-item">
                    <span class="bp-label">목숨</span>
                    <strong class="bp-val">${settings.hearts}</strong>
                </div>
                <span class="bp-sep" aria-hidden="true">·</span>
                <div class="bomb-preview-item">
                    <span class="bp-label">속도</span>
                    <strong class="bp-val">${timerText}</strong>
                </div>
                <span class="bp-sep" aria-hidden="true">·</span>
                <div class="bomb-preview-item" title="${catTitle}">
                    <span class="bp-label">주제</span>
                    <strong class="bp-val">${catText}</strong>
                </div>
            </div>
        `;
    }

    previewContainer.innerHTML = html;
}

// 대리 이벤트 맵핑 (통합 버튼 클릭 -> 원래 버튼 클릭 트리거)
function bindIntegratedEvents() {
    // 통합 시작 버튼
    const integratedStartBtn = document.getElementById('integrated-start-btn');
    let startTooltipTimer = null;
    if (integratedStartBtn) {
        integratedStartBtn.addEventListener('click', () => {
            if (integratedStartBtn.classList.contains('is-disabled')) {
                integratedStartBtn.classList.remove('btn-shake');
                void integratedStartBtn.offsetWidth;
                integratedStartBtn.classList.add('btn-shake', 'tooltip-flash');
                if (startTooltipTimer) clearTimeout(startTooltipTimer);
                startTooltipTimer = setTimeout(() => {
                    integratedStartBtn.classList.remove('tooltip-flash', 'btn-shake');
                }, 1500);
                return;
            }
            if (window.gameType === 'bingo') {
                const btn = document.getElementById('start-game-bingo');
                if (btn) btn.click();
            } else if (window.gameType === 'liar') {
                const btn = document.getElementById('start-game-liar');
                if (btn) btn.click();
            } else if (window.gameType === 'bomb') {
                const btn = document.getElementById('start-game-bomb');
                if (btn) btn.click();
            }
        });
    }

    // 통합 설정 버튼
    const integratedSettingsBtn = document.getElementById('integrated-settings-btn');
    if (integratedSettingsBtn) {
        integratedSettingsBtn.addEventListener('click', () => {
            if (window.gameType === 'bingo') {
                const btn = document.getElementById('open-settings-bingo');
                if (btn) btn.click();
            } else if (window.gameType === 'liar') {
                const btn = document.getElementById('open-settings-liar');
                if (btn) btn.click();
            } else if (window.gameType === 'bomb') {
                const btn = document.getElementById('open-settings-bomb');
                if (btn) btn.click();
            }
        });
    }

    // 통합 대기실로 복귀 핸들러
    window.handleReturnToLobby = function () {
        console.log('[handleReturnToLobby] triggered, isHost:', isHost, 'gameType:', window.gameType);
        if (!isHost) {
            // 게스트는 즉각 퇴장 알림 후 이동
            if (typeof socket !== 'undefined' && socket && socket.connected) {
                socket.emit('client closing');
            }
            window.location.href = '/';
            return;
        }
        // [버그 수정] 방장의 대기실 복귀 소켓 전송 (bomb 전용 및 일반 통합 처리)
        if (window.gameType === 'bomb') {
            socket.emit('return to lobby from bomb');
        } else {
            socket.emit('return to lobby');
        }
        socket.emit('host select game', 'lobby');

        // UI 즉시 선제적 복원 (지연/누락 방어)
        document.body.classList.remove('stage-waiting', 'lobby-theme-bingo', 'lobby-theme-liar', 'lobby-theme-bomb', 'game-mode-liar', 'game-theme-liar');
        document.body.classList.add('stage-selection');
        const stageSelection = document.getElementById('selection-stage');
        const stageWaiting = document.getElementById('waiting-stage');
        if (stageSelection) stageSelection.style.display = 'flex';
        if (stageWaiting) stageWaiting.style.display = 'none';
        const gameTitle = document.getElementById('game-title');
        if (gameTitle) gameTitle.textContent = "PickPlay 대기실";
        const chatTitle = document.querySelector('.chat-title');
        if (chatTitle) chatTitle.textContent = '채팅';
        if (stylesheetLink) stylesheetLink.href = "";
    };

    const integratedReturnBtn = document.getElementById('integrated-return-btn');
    if (integratedReturnBtn) {
        integratedReturnBtn.addEventListener('click', (e) => {
            e.preventDefault();
            window.handleReturnToLobby();
        });
    }

    // 로비 초대 링크 복사 버튼 연동
    const lobbyInviteBtn = document.getElementById('lobby-invite-btn');
    if (lobbyInviteBtn) {
        lobbyInviteBtn.addEventListener('click', () => {
            if (window.copyToClipboard) {
                window.copyToClipboard(window.location.href, '초대 링크가 복사되었습니다!');
            }
            // 버튼 시각적 피드백
            const originalHtml = lobbyInviteBtn.innerHTML;
            lobbyInviteBtn.innerHTML = '<i class="fas fa-check"></i> 복사 완료!';
            lobbyInviteBtn.style.color = '#34d399';
            setTimeout(() => {
                lobbyInviteBtn.innerHTML = originalHtml;
                lobbyInviteBtn.style.color = '';
            }, 1500);
        });
    }

    // 대기방 좌측 방 코드 복사 버튼 연동
    const waitingCodeCopyBtn = document.getElementById('waiting-code-copy-btn');
    if (waitingCodeCopyBtn) {
        waitingCodeCopyBtn.addEventListener('click', () => {
            if (window.copyToClipboard && window.roomId) {
                window.copyToClipboard(window.roomId, '방 코드가 복사되었습니다!');
            }
            const originalHtml = waitingCodeCopyBtn.innerHTML;
            waitingCodeCopyBtn.innerHTML = '<i class="fas fa-check"></i> 완료';
            setTimeout(() => {
                waitingCodeCopyBtn.innerHTML = originalHtml;
            }, 1200);
        });
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindIntegratedEvents);
} else {
    bindIntegratedEvents();
}

// 방장 대기방 유저 강퇴 확인창 헬퍼 함수
window.confirmKick = function (targetId, targetName) {
    if (window.showConfirm) {
        window.showConfirm(`${targetName}님을 강퇴하시겠습니까?`, () => {
            socket.emit('kick user', targetId);
        });
    } else {
        if (confirm(`${targetName}님을 강퇴하시겠습니까?`)) {
            socket.emit('kick user', targetId);
        }
    }
};

// =======================================================
// [Task 3] 게임 시작 3초 카운트다운 모듈
// =======================================================

// 1. 게임 시작 3초 카운트다운 (3 ➡️ 2 ➡️ 1 ➡️ START!)
(function initStartCountdownModule() {
    let isCountdownRunning = false;

    window.playStartCountdown = function (onComplete) {
        if (isCountdownRunning) {
            if (typeof onComplete === 'function') onComplete();
            return;
        }

        const overlay = document.getElementById('game-countdown-overlay');
        const textEl = document.getElementById('game-countdown-text');
        if (!overlay || !textEl) {
            if (typeof onComplete === 'function') onComplete();
            return;
        }

        isCountdownRunning = true;
        overlay.classList.add('active');

        const sequence = ['3', '2', '1', 'START!'];
        let step = 0;

        function playStep() {
            if (step >= sequence.length) {
                overlay.classList.remove('active');
                textEl.className = 'game-countdown-number';
                isCountdownRunning = false;
                if (typeof onComplete === 'function') {
                    onComplete();
                }
                return;
            }

            const val = sequence[step];
            textEl.textContent = val;
            textEl.className = 'game-countdown-number';

            if (val === 'START!') {
                textEl.classList.add('start-text');
                if (typeof onComplete === 'function') {
                    onComplete();
                    onComplete = null;
                }
            }

            // 애니메이션 리플로우 강제
            void textEl.offsetWidth;
            textEl.classList.add('animate');

            step++;
            setTimeout(playStep, 850);
        }

        playStep();
    };
})();

// 방장에 의해 강퇴되었을 때 즉시 퇴장 처리
if (typeof socket !== 'undefined' && socket) {
    socket.on('kicked', () => {
        alert('방장에 의해 강퇴되었습니다.');
        window.location.href = '/';
    });
}

