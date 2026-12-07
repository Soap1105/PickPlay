// bingo.js
(function () {
    // common.js에서 생성된 전역 변수(window.socket, window.myName, window.roomId)를 활용합니다.
    const readyStatusDisplay = document.querySelector('#bingo-container .ready-status-display');
    const setupArea = document.querySelector('#bingo-container .setup-area');
    const waitingArea = document.querySelector('#bingo-container .waiting-area');

    // 맨 위 전체 순서는 배너의 [다음 차례]로 일원화 (화면 깔끔하게 정리)
    const turnTrack = { style: {} };

    const playerUI = document.querySelector('#bingo-container .player-ui');
    const inputControls = document.getElementById('input-controls');
    const turnOrderSelect = document.getElementById('turn-order-select');
    const openSettingsBtn = document.getElementById('open-settings-bingo');
    const startGameBtn = document.getElementById('start-game-bingo');
    const winLinesRadios = document.getElementsByName('win-lines');
    const themeTitle = document.getElementById('theme-title');
    const readyButton = document.getElementById('ready-button');
    const turnDisplay = document.getElementById('turn-display');
    const mainTurnBanner = document.getElementById('main-turn-banner');
    const turnPill = document.getElementById('turn-pill');
    const turnActionText = document.getElementById('turn-action-text');
    const nextTurnSubtext = document.getElementById('next-turn-subtext');
    const nextPlayerName = document.getElementById('next-player-name');
    const timerChalkStick = document.getElementById('timer-chalk-stick');
    const timerSecDisplay = document.getElementById('timer-sec-display');
    const recentWordPanel = document.getElementById('recent-word-panel');
    const recentChalkText = document.getElementById('recent-chalk-text');
    const recentCallerName = document.getElementById('recent-caller-name');
    const bigEventDisplay = document.getElementById('big-event-display');
    const eventIcon = document.getElementById('event-icon');
    const eventTitle = document.getElementById('event-title');
    const eventMsg = document.getElementById('event-msg');
    const bingoBoard = document.getElementById('bingo-board');
    const calledNumbersDisplay = document.getElementById('called-numbers-display');
    const bingoActionArea = document.getElementById('bingo-action-area');
    const eventTriggerBtn = document.getElementById('event-trigger-btn');
    const victoryBingoBtn = document.getElementById('victory-bingo-btn');

    const autoFillBtn = document.getElementById('auto-fill-btn');
    const shuffleBtn = document.getElementById('bingo-shuffle-btn');
    const rerollBtn = document.getElementById('bingo-reroll-btn');
    const rerollCountDisplay = document.getElementById('reroll-count-display');

    const themeTopicInput = document.getElementById('theme-topic-input');
    const turnTimeLimitSelect = document.getElementById('turn-time-limit');
    const hostManualStartBtn = document.getElementById('host-manual-start-btn');
    const manualStartArea = document.getElementById('manual-start-area');

    const turnTimerBar = document.getElementById('turn-timer-bar');
    const turnTimerProgress = document.getElementById('turn-timer-progress');

    const resultModal = document.getElementById('result-modal');
    const resultWinner = document.getElementById('result-winner');
    const resultStatsBody = document.getElementById('result-stats-body');
    const closeResultBtn = document.getElementById('close-result-btn');

    // 1. 통합 사운드 관리자 (SoundManager) 연동
    function playSound() {
        if (window.soundManager) window.soundManager.playSfx('bingoChalk');
    }

    function playEvent() {
        if (window.soundManager) window.soundManager.playSfx('event');
    }

    function startBingoBgm(fadeMs = 0) {
        if (window.soundManager) window.soundManager.playBgm('bingo', fadeMs);
    }

    function stopBingoBgm(fadeMs = 0) {
        if (window.soundManager) window.soundManager.stopBgm(fadeMs);
    }

    // 4. 변수 초기화
    let myBoard = [];
    let calledNumbers = [];
    let isMyTurn = false;
    let amIHost = false;
    let targetLines = 3;
    let isGameStarted = false;
    let isMyReady = false;
    let currentProgressMap = {};
    let currentThemeWords = [];
    let rerollCount = 0;
    let maxRerollLimit = 0;
    let isRerollMode = false;
    let currentTurnPlayerName = "";
    let currentTurnId = "";
    let myUsedEventCount = 0;
    let currentUsers = [];
    let serverTurnOrder = [];
    let turnTimerInterval = null;
    let turnDuration = 0;
    let turnStartTime = 0;
    let useEventsGlobal = true; // [전역화] 로컬 스코프 선언 보장
    window.useEventsGlobal = true; // [전역화] 렌더링 함수들이 어디서든 참조 가능하게 변경
    let pendingTurnUpdate = null;
    let pendingProgressMap = null;
    let pendingUsersRender = null;
    let lastTurnIndicatorY = null;
    let popupActive = false;
    let lockedWords = {}; // [칠판 지우개] 잠긴 단어 관리
    let eraserActors = {};
    let isErasePickMode = false;
    let eraserAnimating = false;
    let eraserPickCountdownInterval = null;
    let isNightStudyActive = false;
    let nightStudyActorId = null;
    let mySkipCount = 0;

    function updateBoardAbsentState() {
        const stamp = document.getElementById('board-absent-stamp');
        if (stamp) {
            stamp.style.display = (isGameStarted && mySkipCount > 0) ? 'block' : 'none';
        }
    }

    function setNightStudyEffect(active, actorId = null, extraTurns = null) {
        isNightStudyActive = !!active;
        nightStudyActorId = active ? actorId : null;
        const isActor = !!active && actorId === socket.id;
        const blackout = document.getElementById('night-study-blackout');
        const lamp = document.getElementById('night-study-lamp');
        const banner = document.getElementById('main-turn-banner');
        const extraBadge = document.getElementById('bingo-extra-turn-badge');
        if (blackout) blackout.classList.toggle('active', !!active);
        if (lamp) lamp.classList.toggle('active', isActor);
        if (bingoBoard) bingoBoard.classList.toggle('night-spotlight', isActor);
        if (banner) banner.classList.toggle('night-spotlight', !!active);
        if (extraBadge) {
            if (active && typeof extraTurns === 'number') {
                extraBadge.textContent = extraTurns > 0 ? `+${extraTurns} 추가 턴` : '마지막 추가 턴';
            } else if (active) {
                extraBadge.textContent = '+1 추가 턴';
            }
            extraBadge.style.display = active ? 'inline-flex' : 'none';
            extraBadge.classList.toggle('pop', !!active);
        }
    }
    let lastBingoSettings = { winLines: 3, turnOrder: 'host_first', turnTimeLimit: 15, topic: '', useEvents: true };

    function getUserId() {
        let userId = localStorage.getItem('bingo_user_id');
        if (!userId) {
            userId = 'user-' + Math.random().toString(36).substr(2, 9);
            localStorage.setItem('bingo_user_id', userId);
        }
        return userId;
    }
    const myUserId = getUserId();

    function getDuplicates(array) {
        const normalize = (str) => String(str).replace(/\s+/g, '').trim().toLowerCase();
        const seen = new Set();
        const duplicates = new Set();
        array.forEach(item => {
            const normalizedItem = normalize(item);
            if (seen.has(normalizedItem)) duplicates.add(item);
            seen.add(normalizedItem);
        });
        return [...duplicates];
    }

    function updateTurnTrack(users) {
        // [디자인 갱신] 상단 순서는 메인 턴 배너의 '다음 차례'로 일원화되어 상단 트랙 DOM 연산은 no-op 처리
        return;
    }

    function updateTurnSlideIndicator(instant = false) {
        const userGrid = document.getElementById('user-grid');
        if (!userGrid) return;
        let indicator = userGrid.querySelector('.turn-slide-indicator');
        if (!isGameStarted || !currentTurnId) {
            if (indicator) indicator.style.opacity = '0';
            lastTurnIndicatorY = null;
            return;
        }
        const targetCard = document.getElementById(`user-${currentTurnId}`);
        if (!targetCard) {
            if (indicator) indicator.style.opacity = '0';
            return;
        }
        if (!indicator) {
            indicator = document.createElement('div');
            indicator.className = 'turn-slide-indicator';
            indicator.textContent = '차례';
            userGrid.appendChild(indicator);
        }
        const targetY = targetCard.offsetTop + 9;
        if (instant || lastTurnIndicatorY === null) {
            const startY = lastTurnIndicatorY !== null ? lastTurnIndicatorY : targetY;
            indicator.style.transition = 'none';
            indicator.style.transform = `translateY(${startY}px)`;
            indicator.style.opacity = '1';
            void indicator.offsetWidth;
            indicator.style.transition = '';
            if (lastTurnIndicatorY !== null && startY !== targetY) {
                requestAnimationFrame(() => {
                    indicator.style.transform = `translateY(${targetY}px)`;
                });
            }
        } else {
            indicator.style.opacity = '1';
            indicator.style.transform = `translateY(${targetY}px)`;
        }
        lastTurnIndicatorY = targetY;
    }

    window.renderBingoUsers = function (users, hostStatus) {
        if (popupActive) {
            pendingUsersRender = { users, hostStatus };
            return;
        }
        currentUsers = Array.isArray(users) ? users : [];
        const userGrid = document.getElementById('user-grid');
        if (!userGrid) return;
        userGrid.innerHTML = '';
        updateTurnTrack(currentUsers);

        let bingoReadyCount = 0;
        const safeTargetLines = targetLines || 3;
        const safeUseEvents = (typeof window.useEventsGlobal !== 'undefined') ? window.useEventsGlobal : (typeof useEventsGlobal !== 'undefined' ? useEventsGlobal : true);

        currentUsers.forEach(user => {
            if (!user) return;
            if (user.id === socket.id) {
                myUsedEventCount = user.usedEventCount || 0;
                mySkipCount = user.skipCount || 0;
                updateBoardAbsentState();
                updateBingoActionButtons(checkBingoLines(myBoard, calledNumbers));
            }

            const card = document.createElement('div');
            card.className = 'user-card';
            if (user.ready) card.classList.add('is-ready');
            if (user.isSkipped) card.classList.add('is-skipped');
            if (user.skipCount > 0) card.classList.add('is-absent-card');
            card.id = `user-${user.id}`;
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
                avatar.textContent = user.avatar || '';
            }
            avatarWrapper.appendChild(avatar);
            if (user.skipCount > 0) {
                avatar.classList.add('is-absent');
            }

            const nickname = document.createElement('div');
            nickname.className = 'nickname';
            if (user.isWaiting) {
                nickname.textContent = `[대기] ${user.name}`;
            } else {
                nickname.textContent = user.name;
                if (user.ready) {
                    bingoReadyCount++;
                }
                if (user.skipCount > 0) {
                    nickname.innerHTML += ' <span class="absent-tag-badge">결석</span>';
                }
            }
            if (window.getUserBadgeHtml) {
                nickname.innerHTML += window.getUserBadgeHtml(user);
            }

            const statusRow = document.createElement('div');
            statusRow.className = 'status-row';

            if (!isGameStarted && !user.isWaiting) {
                const readyBadge = document.createElement('span');
                readyBadge.className = user.ready ? 'ready-badge' : 'ready-badge is-waiting';
                readyBadge.textContent = user.ready ? '준비완료' : '입력 중';
                statusRow.appendChild(readyBadge);
            } else if (isGameStarted && !user.isWaiting) {
                const dotsContainer = document.createElement('div');
                dotsContainer.className = 'bingo-progress';
                const lines = currentProgressMap[user.id] || 0;
                for (let i = 0; i < safeTargetLines; i++) {
                    const dot = document.createElement('span');
                    dot.className = 'progress-dot';
                    if (i < lines) dot.classList.add('filled');
                    dotsContainer.appendChild(dot);
                }

                if (safeUseEvents) {
                    const divider = document.createElement('span');
                    divider.className = 'status-divider';
                    divider.textContent = '|';

                    const eventContainer = document.createElement('div');
                    eventContainer.className = 'event-progress';

                    const used = user.usedEventCount || 0;
                    const maxSlots = Math.max(0, safeTargetLines - 1);
                    const earned = Math.min(lines, maxSlots);
                    const fillCount = Math.max(0, earned - used);

                    for (let i = 0; i < maxSlots; i++) {
                        const star = document.createElement('i');
                        star.className = 'event-star';
                        if (i < fillCount) {
                            star.className += ' fas fa-star filled';
                            star.style.color = '#FF7675';
                        } else {
                            star.className += ' far fa-star';
                            star.style.color = 'rgba(250, 246, 238, 0.3)';
                        }
                        eventContainer.appendChild(star);
                    }

                    statusRow.appendChild(dotsContainer);
                    statusRow.appendChild(divider);
                    statusRow.appendChild(eventContainer);
                } else {
                    statusRow.appendChild(dotsContainer);
                }
            }
            infoDiv.appendChild(nickname);
            infoDiv.appendChild(statusRow);

            if (typeof window.createKickButton === 'function') {
                const kickBtn = window.createKickButton(user, amIHost, socket.id, !isGameStarted);
                if (kickBtn) card.appendChild(kickBtn);
            }

            card.appendChild(avatarWrapper);
            card.appendChild(infoDiv);
            userGrid.appendChild(card);
        });

        if (!isGameStarted && amIHost && hostManualStartBtn && hostManualStartBtn.disabled) {
            const activeCount = users.filter(u => !u.isWaiting).length;
            const unreadyCount = Math.max(0, activeCount - bingoReadyCount);
            const btnText = hostManualStartBtn.querySelector('#host-btn-text');
            if (btnText && unreadyCount > 0) {
                btnText.textContent = `게임 시작 (${unreadyCount}명 대기 중)`;
            }
        }
        if (isGameStarted) {
            updateTurnSlideIndicator(true);
        }
    };

    function updateReadyStatusVisibility() {
        if (!readyStatusDisplay) return;
        const isInInputMode = (inputControls && inputControls.style.display === 'block');

        if (window.gameType === 'lobby' || !isInInputMode) {
            readyStatusDisplay.style.display = 'none';
            readyStatusDisplay.classList.add('hidden-by-logic');
        } else {
            readyStatusDisplay.style.display = 'inline-flex';
            readyStatusDisplay.classList.remove('hidden-by-logic');
        }
    }

    function updateBingoActionButtons(lines) {
        if (!isGameStarted) return;

        bingoActionArea.style.display = 'flex';

        // 1. 이벤트 버튼 제어 (결석 중에는 이벤트 사용 불가 및 결석 표기)
        if (window.useEventsGlobal) {
            eventTriggerBtn.style.display = 'flex';
            const maxEvents = Math.max(0, targetLines - 1);
            const remaining = Math.min(lines, maxEvents) - myUsedEventCount;

            if (mySkipCount > 0) {
                eventTriggerBtn.disabled = true;
                eventTriggerBtn.classList.remove('active');
                eventTriggerBtn.querySelector('.btn-text').textContent = `결석`;
            } else if (isMyTurn && remaining > 0) {
                eventTriggerBtn.disabled = false;
                eventTriggerBtn.classList.add('active');
                eventTriggerBtn.querySelector('.btn-text').textContent = `찬스 사용 (${remaining})`;
            } else {
                eventTriggerBtn.disabled = true;
                eventTriggerBtn.classList.remove('active');
                eventTriggerBtn.querySelector('.btn-text').textContent = remaining > 0 ? `찬스 사용 (${remaining})` : `찬스 사용`;
            }
        } else {
            eventTriggerBtn.style.display = 'none'; // 이벤트 모드 OFF면 버튼 숨김
        }

        // 2. 승리 버튼 제어 (결석 중에는 빙고 완성 선언 불가)
        if (mySkipCount > 0) {
            victoryBingoBtn.disabled = true;
            victoryBingoBtn.classList.remove('active');
            victoryBingoBtn.querySelector('.btn-text').textContent = `결석`;
        } else if (lines >= targetLines) {
            victoryBingoBtn.disabled = false;
            victoryBingoBtn.classList.add('active');
            victoryBingoBtn.querySelector('.btn-text').textContent = `빙고 완성!`;
        } else {
            victoryBingoBtn.disabled = true;
            victoryBingoBtn.classList.remove('active');
            victoryBingoBtn.querySelector('.btn-text').textContent = `빙고 완성!`;
        }
    }

    function getBingoLines(board, calledNums) {
        const normalize = (str) => String(str).replace(/\s+/g, '').trim().toLowerCase();
        const calledSet = new Set(calledNums.map(normalize));
        const winningIndices = new Set();
        const lines = [];
        let count = 0;
        const checkLine = (indices) => {
            if (indices.every(index => calledSet.has(normalize(board[index])))) {
                count++;
                indices.forEach(idx => winningIndices.add(idx));
                lines.push(indices);
            }
        };
        for (let i = 0; i < 5; i++) checkLine([i * 5, i * 5 + 1, i * 5 + 2, i * 5 + 3, i * 5 + 4]);
        for (let i = 0; i < 5; i++) checkLine([i, i + 5, i + 10, i + 15, i + 20]);
        checkLine([0, 6, 12, 18, 24]);
        checkLine([4, 8, 12, 16, 20]);
        return { count, winningIndices: Array.from(winningIndices), lines };
    }

    function checkBingoLines(board, calledNums) { return getBingoLines(board, calledNums).count; }

    function updateBoardVisuals() {
        const normalize = (str) => String(str).replace(/\s+/g, '').trim().toLowerCase();
        const cells = document.querySelectorAll('.board-cell');

        // 이미 완성됐거나 애니메이션 진행 중인 칸 인덱스를 모두 기억
        const prevCompleted = new Set();
        cells.forEach(cell => {
            if (cell.classList.contains('bingo-completed') || cell.classList.contains('bingo-completing')) {
                prevCompleted.add(parseInt(cell.dataset.index));
            }
        });

        const activeNums = calledNumbers;
        cells.forEach(cell => {
            const word = cell.dataset.word;
            const isCalled = activeNums.some(num => normalize(num) === normalize(word));
            if (isCalled) {
                cell.classList.add('checked', 'is-checked', 'called');
            } else {
                cell.classList.remove('checked', 'is-checked', 'called');
            }
            cell.classList.remove('bingo-completed');
            // 애니메이션 진행 중인 칸은 건드리지 않음 (연속 호출로 인한 중단 방지)
            if (!cell.classList.contains('bingo-completing')) {
                cell.classList.remove('bingo-completing');
            }
            // [칠판 지우개] 잠긴 단어: 발동자는 희미하게 단어 확인 가능(.is-actor), 상대방은 완전 비노출(.is-hidden-word)
            const wasLocked = cell.classList.contains('erased-blank');
            if (word && lockedWords[word] !== undefined) {
                const isActor = eraserActors[word] && eraserActors[word] === socket.id;
                cell.classList.add('erased-blank');
                cell.classList.toggle('is-actor', !!isActor);
                cell.classList.toggle('is-hidden-word', !isActor);
                cell.dataset.lockTurns = lockedWords[word];
                if (isActor) {
                    cell.title = `내가 잠근 단어: ${word}`;
                } else {
                    cell.removeAttribute('title');
                }
            } else {
                cell.classList.remove('erased-blank', 'is-actor', 'is-hidden-word');
                delete cell.dataset.lockTurns;
                cell.removeAttribute('title');
                if (eraserActors[word]) delete eraserActors[word];
                if (wasLocked) {
                    cell.classList.add('restoring-word');
                    setTimeout(() => cell.classList.remove('restoring-word'), 680);
                }
            }
        });

        const { count, lines } = getBingoLines(myBoard, activeNums);
        const stampedIndices = new Set();

        if (bingoBoard) {
            let svg = bingoBoard.querySelector('.chalk-strike-svg-overlay');
            if (!svg) {
                svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                svg.setAttribute('class', 'chalk-strike-svg-overlay');
                svg.setAttribute('viewBox', '0 0 500 500');
                svg.setAttribute('preserveAspectRatio', 'none');
                bingoBoard.insertBefore(svg, bingoBoard.firstChild);
            }

            // SVG에 실제로 남아 있는 선을 단일 진실로 삼아 현재 완성 줄과 동기화 (지우개 소거 연출 중엔 보류)
            const currentKeys = new Set(lines.map(l => l.join('-')));
            const drawnKeys = new Set();
            Array.from(svg.querySelectorAll('.chalk-strike-line')).forEach(el => {
                if (currentKeys.has(el.dataset.lineKey)) {
                    drawnKeys.add(el.dataset.lineKey);
                } else if (!eraserAnimating) {
                    el.remove(); // 빙고가 해제된 줄의 잔상 제거
                }
            });

            lines.forEach(lineIndices => {
                const lineKey = lineIndices.join('-');
                if (drawnKeys.has(lineKey)) return; // 이미 그어진 줄은 재드로잉하지 않음

                const lineEl = document.createElementNS('http://www.w3.org/2000/svg', 'line');
                lineEl.dataset.lineKey = lineKey;
                const first = lineIndices[0];
                const last = lineIndices[4];

                const r1 = Math.floor(first / 5), c1 = first % 5;
                const r2 = Math.floor(last / 5), c2 = last % 5;

                // 500x500 기준 정밀 좌표 계산 (모서리 탈출 0%, 글자 정중앙 관통)
                let x1, y1, x2, y2;
                let lineClass = 'chalk-strike-line anim-draw';

                if (r1 === r2) {
                    // 가로 완성선 (사과~수박 정중앙 관통, 슬림 분필)
                    lineClass += ' strike-row';
                    y1 = r1 * 100 + 50;
                    y2 = y1;
                    x1 = 22;
                    x2 = 478;
                } else if (c1 === c2) {
                    // 세로 완성선
                    lineClass += ' strike-col';
                    x1 = c1 * 100 + 50;
                    x2 = x1;
                    y1 = 22;
                    y2 = 478;
                } else if (r1 === 0 && c1 === 0) {
                    // 좌상 -> 우하 대각선
                    lineClass += ' strike-diag';
                    x1 = 52;
                    y1 = 52;
                    x2 = 448;
                    y2 = 448;
                } else {
                    // 우상 -> 좌하 대각선
                    lineClass += ' strike-diag';
                    x1 = 448;
                    y1 = 52;
                    x2 = 52;
                    y2 = 448;
                }

                lineEl.setAttribute('x1', x1);
                lineEl.setAttribute('y1', y1);
                lineEl.setAttribute('x2', x2);
                lineEl.setAttribute('y2', y2);
                lineEl.setAttribute('class', lineClass);

                const length = Math.hypot(x2 - x1, y2 - y1);
                lineEl.style.strokeDasharray = `${length}`;
                lineEl.style.strokeDashoffset = `${length}`;

                svg.appendChild(lineEl);
            });
        }

        lines.forEach(lineIndices => {
            // 해당 줄에 이전에 완성되지 않은 칸이 하나라도 있으면 새 줄 = 순차 애니메이션 실행
            const isNewLine = lineIndices.some(idx => !prevCompleted.has(idx));
            lineIndices.forEach((index, orderInLine) => {
                if (!cells[index]) return;
                cells[index].classList.add('bingo-completed');
                if (isNewLine && !stampedIndices.has(index)) {
                    stampedIndices.add(index);
                    const delay = orderInLine * 90;
                    cells[index].style.setProperty('--stamp-delay', `${delay}ms`);
                    cells[index].classList.add('bingo-completing');
                    // 애니메이션 종료 후 클래스 제거 (flashLine이 이어서 동작)
                    setTimeout(() => cells[index].classList.remove('bingo-completing'), 500 + delay);
                }
            });
        });

        updateBingoActionButtons(count);
    }

    function getCellFontSize(word) {
        const trimmed = String(word || '').trim();
        const len = trimmed.length;
        if (len <= 4 && !trimmed.includes(' ')) return '4.4cqw';
        if (len <= 6 && !trimmed.includes(' ')) return '3.4cqw';
        return 'clamp(11px, 2.7cqw, 16px)';
    }

    function renderBoard(boardData) {
        if (!bingoBoard) return;
        bingoBoard.innerHTML = '';

        // boardData 유효성 검증 및 입력창 fallback 수집
        let effectiveBoard = Array.isArray(boardData) && boardData.length === 25 ? boardData : null;
        if (!effectiveBoard) {
            const inputs = document.querySelectorAll('.board-input');
            if (inputs && inputs.length === 25) {
                const scraped = Array.from(inputs).map(inp => inp.value.trim()).filter(Boolean);
                if (scraped.length === 25) effectiveBoard = scraped;
            }
        }
        if (!effectiveBoard && Array.isArray(myBoard) && myBoard.length === 25) {
            effectiveBoard = myBoard;
        }
        if (!effectiveBoard) {
            effectiveBoard = Array.from({ length: 25 }, (_, i) => `단어 ${i + 1}`);
        }

        myBoard = effectiveBoard;

        const normalize = (str) => String(str || '').replace(/\s+/g, '').trim().toLowerCase();

        effectiveBoard.forEach((word, index) => {
            const cell = document.createElement('button');
            cell.type = 'button';
            cell.classList.add('board-cell', 'chalk-cell');
            cell.dataset.word = word;
            cell.dataset.index = index;
            cell.style.fontSize = getCellFontSize(word);
            const wordSpan = document.createElement('span');
            wordSpan.className = 'cell-word';
            wordSpan.textContent = word;
            cell.appendChild(wordSpan);

            cell.addEventListener('click', (e) => {
                e.preventDefault();
                if (isErasePickMode) {
                    if (lockedWords[word] !== undefined) {
                        if (window.showToast) window.showToast("이미 잠긴 단어입니다.", "warning");
                        return;
                    }
                    isErasePickMode = false;
                    if (eraserPickCountdownInterval) {
                        clearInterval(eraserPickCountdownInterval);
                        eraserPickCountdownInterval = null;
                    }
                    document.querySelectorAll('.board-cell').forEach(c => c.classList.remove('erase-pickable'));
                    if (turnActionText) turnActionText.textContent = '단어를 하나 선택하세요!';
                    socket.emit('erase word selected', { word });
                    return;
                }
                if (popupActive) return;
                if (!isGameStarted) {
                    if (window.showToast) window.showToast("게임이 아직 시작되지 않았습니다.", "info");
                    return;
                }
                if (!isMyTurn) {
                    const turnName = currentTurnPlayerName || '다른 참가자';
                    if (window.showToast) window.showToast(`당신의 차례가 아닙니다! (${turnName}님의 차례)`, "warning");
                    return;
                }
                const isAlreadyCalled = calledNumbers.some(num => normalize(num) === normalize(word));
                if (isAlreadyCalled) {
                    if (window.showToast) window.showToast("이미 선택된 단어입니다.", "warning");
                    return;
                }
                if (lockedWords && lockedWords[word] !== undefined) {
                    if (window.showToast) window.showToast(`지워진 칸입니다! (${lockedWords[word]}턴 후 복원)`, "warning");
                    return;
                }
                socket.emit('theme word selected', { roomId: window.roomId, word });
            });
            bingoBoard.appendChild(cell);
        });
    }

    let bigEventHideTimer = null;
    let bigEventFadeTimer = null;

    function showBigEvent(icon, title, msg, type, durationMs = 1800) {
        const overlay = bigEventDisplay;
        const content = overlay.querySelector('.event-content');

        if (bigEventHideTimer) clearTimeout(bigEventHideTimer);
        if (bigEventFadeTimer) clearTimeout(bigEventFadeTimer);

        // 이전 타입 클래스 클리어
        const typeClasses = ['type-bad', 'type-bomb', 'type-good', 'type-bonus', 'type-info'];
        overlay.classList.remove(...typeClasses, 'fading-out');
        content.classList.remove(...typeClasses);

        // 타입 클래스 부여
        const normalizedType = type || 'default';
        if (normalizedType !== 'default') {
            overlay.classList.add(`type-${normalizedType}`);
            content.classList.add(`type-${normalizedType}`);
        }

        // 타입 배지 텍스트
        const badgeLabels = {
            bad: '경고 이벤트', bomb: '위험 이벤트',
            good: '행운 이벤트', bonus: '보너스 이벤트',
            info: '안내', default: '찬스 이벤트'
        };
        const badgeText = badgeLabels[normalizedType] || '찬스 이벤트';

        // 기존 배지 제거 후 새로 삽입
        const prevBadge = content.querySelector('.event-type-badge');
        if (prevBadge) prevBadge.remove();
        const badge = document.createElement('div');
        badge.className = `event-type-badge type-${normalizedType}`;
        badge.textContent = badgeText;
        content.insertBefore(badge, content.firstChild);

        // 텍스트 갱신 (아이콘이 없으면 영역 숨김)
        eventIcon.textContent = icon || '';
        eventIcon.style.display = icon ? 'block' : 'none';
        eventTitle.textContent = title;
        eventMsg.textContent = msg;

        // 팝업 표시 + pop-in 애니메이션 재실행
        overlay.style.display = 'flex';
        content.classList.remove('pop-in');
        void content.offsetWidth;
        content.classList.add('pop-in');

        // 지정 시간 후 fade-out 처리
        bigEventHideTimer = setTimeout(() => {
            overlay.classList.add('fading-out');
            bigEventFadeTimer = setTimeout(() => {
                overlay.style.display = 'none';
                overlay.classList.remove('fading-out');
            }, 400);
        }, durationMs);
    }


    // 6. UI 이벤트 리스너

    if (autoFillBtn) {
        autoFillBtn.addEventListener('click', () => {
            if (isMyReady) return;
            const inputs = document.querySelectorAll('.board-input');
            inputs.forEach((input, index) => {
                if (!input.disabled) {
                    input.value = `단어 ${index + 1}`;
                    input.style.fontSize = getCellFontSize(input.value);
                }
            });
        });
    }

    // AI 생성 로딩 모달 취소 버튼 이벤트 바인딩
    const loadingCancelBtn = document.getElementById('ai-loading-cancel-btn');
    // [이슈 해결] 구형 숨김 시작 버튼(#start-game-bingo)과 신형 대기방 시작 버튼(#integrated-start-btn) 상태 동기화 헬퍼
    // 주의: #start-game-bingo.disabled = true 로 설정하면 #integrated-start-btn의 대리 .click() 이벤트가 발화하지 않으므로,
    // disabled 속성은 건드리지 않고 window.isFetchingTheme / window.aiCooldownEndTime 가드와 시각적 상태만 동기화합니다.
    function syncBingoStartBtn(text, isBusy = false) {
        const startBtn = document.getElementById('start-game-bingo');
        if (startBtn) {
            startBtn.textContent = text;
            startBtn.disabled = false;
        }
        if (typeof window.updateIntegratedStartBtnState === 'function') {
            window.updateIntegratedStartBtnState();
        }
    }

    if (loadingCancelBtn) {
        loadingCancelBtn.addEventListener('click', () => {
            if (!amIHost) return; // 방장만 취소 가능

            const inFallback = document.getElementById('ai-fallback-view')?.classList.contains('visible');
            window.isFetchingTheme = false;
            window.aiThemeCanceled = true;
            if (window.aiThemeAbortController) {
                try { window.aiThemeAbortController.abort(); } catch (_) {}
                window.aiThemeAbortController = null;
            }

            // 서버에 취소 소켓 전송
            socket.emit('cancel theme generation');

            // 호스트 UI 컨트롤 복구
            const themeInput = document.getElementById('theme-topic-input');

            if (window.aiCooldownInterval) {
                clearInterval(window.aiCooldownInterval);
                window.aiCooldownInterval = null;
            }
            window.aiCooldownEndTime = null;

            syncBingoStartBtn("게임 시작", false);
            if (themeInput) themeInput.disabled = false;

            resetAILoader();
            if (!inFallback && window.showToast) window.showToast("단어 생성이 취소되었습니다.", "info");
        });
    }

    let currentDraftTopic = '';

    function getStage1DraftKey() {
        return `pp_bingo_draft_${window.roomId || 'default'}`;
    }

    function saveStage1Draft() {
        const inputs = document.querySelectorAll('.board-input');
        if (inputs.length !== 25) return;
        try {
            const words = Array.from(inputs, inp => inp.value || '');
            sessionStorage.setItem(getStage1DraftKey(), JSON.stringify({
                topic: currentDraftTopic,
                words,
                rerollCount
            }));
        } catch (e) {}
    }

    function loadStage1Draft(topic) {
        try {
            const raw = sessionStorage.getItem(getStage1DraftKey());
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (!parsed || parsed.topic !== topic || !Array.isArray(parsed.words) || parsed.words.length !== 25) {
                return null;
            }
            return parsed;
        } catch (e) {
            return null;
        }
    }

    function clearStage1Draft() {
        try {
            sessionStorage.removeItem(getStage1DraftKey());
        } catch (e) {}
    }

    function updateFilledCellsCount() {
        const inputs = document.querySelectorAll('.board-input');
        let filled = 0;
        inputs.forEach(inp => { if (inp.value.trim()) filled++; });
        saveStage1Draft();
        const indicator = document.getElementById('filled-cells-indicator');
        if (indicator) {
            if (isRerollMode) {
                indicator.textContent = '리롤 모드: 교체할 빙고 칸을 클릭하세요';
            } else if (filled >= 25) {
                indicator.innerHTML = `<strong id="filled-cells-count">25</strong> / 25 입력 완료`;
            } else {
                indicator.innerHTML = `채운 칸: <strong id="filled-cells-count">${filled}</strong> / 25`;
            }
            return;
        }
        const countEl = document.getElementById('filled-cells-count');
        if (countEl) countEl.textContent = filled;
    }

    readyButton.addEventListener('click', () => {
        if (isMyReady) {
            socket.emit('cancel ready');

            isMyReady = false;
            readyButton.innerHTML = '<span id="ready-btn-text">준비 완료</span>';
            readyButton.classList.remove('is-ready');
            readyButton.style.background = "";
            readyButton.style.boxShadow = "";
            readyButton.disabled = false;

            document.querySelectorAll('.board-input').forEach(input => {
                input.disabled = false;
            });

            // [리롤 & 셔플 연동] 준비 해제 시 버튼 복원
            updateRerollUI();

            return;
        }

        const inputs = document.querySelectorAll('.board-input');
        const words = [];
        let isAllFilled = true;

        inputs.forEach(input => {
            const val = input.value.trim();
            if (!val) isAllFilled = false;
            words.push(val);
        });

        if (!isAllFilled) {
            if (window.showToast) window.showToast("모든 칸을 채워주세요.", "warning");
            else alert("모든 칸을 채워주세요.");
            return;
        }
        const duplicates = getDuplicates(words);
        if (duplicates.length > 0) {
            const msg = `중복된 단어: ${duplicates.join(', ')}`;
            if (window.showToast) window.showToast(msg, "warning");
            else alert(msg);
            return;
        }

        // [리롤 & 셔플 연동] 준비 완료 시 리롤 모드 해제 및 버튼 비활성화
        isRerollMode = false;
        if (rerollBtn) {
            rerollBtn.classList.remove('reroll-active');
            rerollBtn.disabled = true;
        }
        if (shuffleBtn) shuffleBtn.disabled = true;
        if (autoFillBtn) autoFillBtn.disabled = true;
        inputs.forEach(input => input.classList.remove('rerollable'));

        isMyReady = true;
        readyButton.innerHTML = '<span id="ready-btn-text">준비 해제</span>';
        readyButton.classList.add('is-ready');
        readyButton.style.background = "";
        readyButton.style.boxShadow = "";

        inputs.forEach(input => {
            input.disabled = true;
        });

        socket.emit('submit theme board', {
            roomId: window.roomId,
            board: words,
            name: window.myName,
            useEvents: useEventsGlobal
        });
    });

    if (shuffleBtn) {
        shuffleBtn.addEventListener('click', () => {
            if (isMyReady) return;

            const inputs = document.querySelectorAll('.board-input');
            const words = [];
            inputs.forEach(input => words.push(input.value.trim()));

            const shuffled = [...words].sort(() => Math.random() - 0.5);
            inputs.forEach((input, index) => {
                input.value = shuffled[index] || '';
                input.style.fontSize = input.value ? getCellFontSize(input.value) : '';
            });

        });
    }

    if (rerollBtn) {
        rerollBtn.addEventListener('click', () => {
            if (isMyReady) return;
            if (maxRerollLimit <= 0 || rerollCount >= maxRerollLimit) {
                if (window.showToast) window.showToast("리롤을 더 이상 사용할 수 없습니다.", "warning");
                return;
            }

            isRerollMode = !isRerollMode;
            const inputs = document.querySelectorAll('.board-input');

            if (isRerollMode) {
                rerollBtn.classList.add('reroll-active');
                inputs.forEach(input => input.classList.add('rerollable'));
                updateFilledCellsCount();
                if (window.showToast) window.showToast("교체할 빙고 칸을 선택하세요!", "info");
            } else {
                rerollBtn.classList.remove('reroll-active');
                inputs.forEach(input => input.classList.remove('rerollable'));
                updateFilledCellsCount();
            }
        });
    }

    function updateRerollUI() {
        const hasPresetTheme = currentThemeWords.length >= 25;

        // [셔플/자동채우기 버튼 제어]
        // - AI 주제 모드(이미 25칸이 채워진 상태)에서는 '자동 채우기'를 숨기고 [셔플 | 단어 리롤]만 노출
        // - 자유 주제 모드(빈칸 시작)에서는 '단어 리롤'을 숨기고 [자동 채우기 | 셔플]만 노출
        if (shuffleBtn) shuffleBtn.disabled = isMyReady;
        if (autoFillBtn) {
            autoFillBtn.style.display = hasPresetTheme ? 'none' : 'flex';
            autoFillBtn.disabled = isMyReady;
        }

        if (!rerollBtn || !rerollCountDisplay) return;

        if (maxRerollLimit <= 0) {
            rerollBtn.style.display = 'none';
            rerollBtn.disabled = true;
            rerollBtn.classList.remove('reroll-active');
            isRerollMode = false;
            document.querySelectorAll('.board-input').forEach(input => input.classList.remove('rerollable'));
            return;
        }

        rerollBtn.style.display = 'flex';
        if (rerollCount < maxRerollLimit) {
            rerollBtn.disabled = isMyReady;
            rerollCountDisplay.textContent = `${rerollCount}/${maxRerollLimit} 사용`;
        } else {
            rerollBtn.disabled = true;
            rerollBtn.classList.remove('reroll-active');
            isRerollMode = false;
            document.querySelectorAll('.board-input').forEach(input => input.classList.remove('rerollable'));
            rerollCountDisplay.textContent = `완료`;
        }
    }

    if (openSettingsBtn) {
        openSettingsBtn.addEventListener('click', () => {
            window.openSettingsModal('bingo', (settings) => {
                if (window.showToast) window.showToast('설정이 저장되었습니다!', 'success');
            });
        });
    }

    if (startGameBtn) {
        startGameBtn.addEventListener('click', async () => {
            if (window.isFetchingTheme) return;

            // [버그 방지] 결과창이 열려 있는 동안에는 AI 주제 생성 및 게임 시작 완전 차단
            if (resultModal && resultModal.style.display === 'block') {
                if (window.showToast) window.showToast('아직 결과를 확인 중인 플레이어가 있습니다.', 'warning');
                return;
            }

            const slotsCount = document.querySelectorAll('#waiting-player-matrix .player-slot:not(.empty)').length;
            const playersCount = slotsCount > 0 ? slotsCount : document.querySelectorAll('.user-card').length;
            if (playersCount < 2) {
                if (window.showToast) {
                    window.showToast('빙고 게임은 최소 2명 이상이어야 시작할 수 있습니다!', 'error');
                } else {
                    alert("최소 2명이 모여야 합니다.");
                }
                return;
            }

            const selectedLines = parseInt(document.getElementById('win-lines-select')?.value || '3');
            const selectedOrder = document.getElementById('turn-order-select')?.value || 'host_first';
            const turnTime = parseInt(document.getElementById('turn-time-limit')?.value || '15');
            let topic = document.getElementById('theme-topic-input')?.value || '';
            const themeInput = document.getElementById('theme-topic-input');
            let presetWords = [];

            // 쿨타임 정의 및 연동 함수
            function startLocalCooldown(seconds) {
                if (window.aiCooldownInterval) clearInterval(window.aiCooldownInterval);

                if (themeInput) themeInput.disabled = true;

                let remaining = seconds;
                syncBingoStartBtn(`생성 쿨타임 대기 (${remaining}초)`, true);

                window.aiCooldownInterval = setInterval(() => {
                    remaining--;
                    if (remaining <= 0) {
                        clearInterval(window.aiCooldownInterval);
                        window.aiCooldownInterval = null;
                        window.aiCooldownEndTime = null;

                        syncBingoStartBtn("게임 시작", false);
                        if (themeInput) themeInput.disabled = false;
                    } else {
                        syncBingoStartBtn(`생성 쿨타임 대기 (${remaining}초)`, true);
                    }
                }, 1000);
            }
            window.startBingoAICooldown = startLocalCooldown;

            // 로컬 쿨다운 검사
            const localNow = Date.now();
            if (window.aiCooldownEndTime && localNow < window.aiCooldownEndTime) {
                const remaining = Math.ceil((window.aiCooldownEndTime - localNow) / 1000);
                if (window.showToast) window.showToast(`단어 생성 쿨타임 대기 중입니다. (${remaining}초 남음)`, 'warning');
                return;
            }

            // [AI 빙고 주제 구동부]
            if (topic && topic !== '자유 주제') {
                // [입력값 검증] 한글 자음만으로 구성된 무의미한 입력 차단 (예: ㅋ, ㄷㄱ 등)
                if (/^[ㄱ-ㅎ]+$/.test(topic.trim())) {
                    if (window.showToast) window.showToast('자음만으로는 주제를 생성할 수 없어요. 단어나 카테고리를 입력해주세요! (예: K-POP, 한국 음식)', 'warning');
                    return;
                }
                window.isFetchingTheme = true;
                window.aiThemeCanceled = false;
                if (window.aiThemeAbortController) {
                    try { window.aiThemeAbortController.abort(); } catch (_) {}
                }
                window.aiThemeAbortController = new AbortController();
                syncBingoStartBtn("단어 구성 중...", true);
                if (themeInput) themeInput.disabled = true;

                startAILoader(topic, "단어 생성 준비 중...");

                try {
                    const currentClientId = (typeof myClientId !== 'undefined' && myClientId) ? myClientId : (localStorage.getItem('pp_client_id') || '');
                    const res = await fetch('/api/themes/generate', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        signal: window.aiThemeAbortController.signal,
                        body: JSON.stringify({ title: topic, userId: myUserId, clientId: currentClientId, roomId: window.roomId })
                    });

                    if (!window.isFetchingTheme || window.aiThemeCanceled) {
                        return; // 중간에 취소된 경우 중단
                    }

                    const data = await res.json();

                    if (!window.isFetchingTheme || window.aiThemeCanceled) {
                        return; // 중간에 취소된 경우 중단
                    }

                    window.isFetchingTheme = false;

                    if (res.ok && data.success) {
                        presetWords = data.words;

                        // 캐시 미스(실제 AI가 생성한 경우)에만 30초 로컬 쿨다운 적용
                        if (data.source === 'ai') {
                            window.aiCooldownEndTime = Date.now() + 30000;
                            startLocalCooldown(30);
                        } else {
                            // 캐시 히트 시에는 즉시 입력창 및 버튼 원복
                            syncBingoStartBtn("게임 시작", false);
                            if (themeInput) themeInput.disabled = false;
                        }

                        // DB 캐시 히트 등으로 너무 빨리 응답해도 최소 3초간 러닝 애니메이션 노출
                        const elapsed = Date.now() - aiLoaderStartTs;
                        const completeDelay = Math.max(0, 3000 - elapsed - 450);
                        if (completeDelay > 0) {
                            updateAILoaderStage("기존 단어 목록 발견! 바로 시작합니다.", 96);
                            await waitAILoaderDelay(completeDelay);
                            if (window.aiThemeCanceled) return;
                        }

                        completeAILoader("준비 완료! 빙고판으로 이동합니다.");
                        await waitAILoaderDelay(completeDelay > 0 ? 450 : 750);
                        if (window.aiThemeCanceled) return;
                        resetAILoader();
                    } else {
                        // 실패 시 고정 크기 칠판 모달 안에서 즉시 대안(기본 테마 / 직접 채우기 / 다시 시도) 제시
                        if (res.status === 429 && data.error === 'cooldown') {
                            const remaining = data.remainingTime || 30;
                            window.aiCooldownEndTime = Date.now() + (remaining * 1000);
                            startLocalCooldown(remaining);
                        } else {
                            syncBingoStartBtn("게임 시작", false);
                            if (themeInput) themeInput.disabled = false;
                        }

                        const isGlobalExhausted = data.error === 'global_quota_exhausted';
                        const isInvalid = data.error === 'invalid_topic' || data.error === 'too_narrow';
                        const canRetry = !isInvalid && !isGlobalExhausted;
                        showAIFallbackView({
                            title: isGlobalExhausted ? '오늘의 AI 생성 마감' : (isInvalid ? '주제를 다시 확인해 주세요' : '단어 생성이 잠시 막혔어요'),
                            message: data.message || data.error || "단어를 가져오지 못했습니다.",
                            fallbackThemes: Array.isArray(data.fallbackThemes) ? data.fallbackThemes : [],
                            allowRetry: canRetry,
                            isInvalid,
                            onSelectTheme: (picked) => {
                                resetAILoader();
                                if (themeInput) themeInput.value = picked.title;
                                socket.emit('init theme mode', {
                                    roomId: window.roomId,
                                    topic: picked.title,
                                    winLines: selectedLines,
                                    turnOrder: selectedOrder,
                                    turnTimeLimit: turnTime,
                                    useEvents: document.getElementById('bingo-use-events')?.value === 'true',
                                    presetWords: picked.words
                                });
                            },
                            onManualFill: () => {
                                resetAILoader();
                                if (themeInput) themeInput.value = '';
                                socket.emit('init theme mode', {
                                    roomId: window.roomId,
                                    topic: '',
                                    winLines: selectedLines,
                                    turnOrder: selectedOrder,
                                    turnTimeLimit: turnTime,
                                    useEvents: document.getElementById('bingo-use-events')?.value === 'true',
                                    presetWords: null
                                });
                            },
                            onRetry: () => {
                                resetAILoader();
                                const startBtnEl = document.getElementById('start-game-bingo');
                                if (startBtnEl) startBtnEl.click();
                            }
                        });
                        return;
                    }
                } catch (e) {
                    window.isFetchingTheme = false;
                    syncBingoStartBtn("게임 시작", false);
                    if (themeInput) themeInput.disabled = false;
                    if (e && e.name === 'AbortError' || window.aiThemeCanceled) {
                        resetAILoader();
                        return;
                    }
                    showAIFallbackView({
                        message: "서버와 연결이 끊어졌어요. 다시 시도하거나 빙고 칸을 직접 채워보세요.",
                        fallbackThemes: [],
                        allowRetry: true,
                        onManualFill: () => {
                            resetAILoader();
                            if (themeInput) themeInput.value = '';
                            socket.emit('init theme mode', {
                                roomId: window.roomId,
                                topic: '',
                                winLines: selectedLines,
                                turnOrder: selectedOrder,
                                turnTimeLimit: turnTime,
                                useEvents: document.getElementById('bingo-use-events')?.value === 'true',
                                presetWords: null
                            });
                        },
                        onRetry: () => {
                            resetAILoader();
                            const startBtnEl = document.getElementById('start-game-bingo');
                            if (startBtnEl) startBtnEl.click();
                        }
                    });
                    return;
                }
            }

            socket.emit('init theme mode', {
                roomId: window.roomId,
                topic,
                winLines: selectedLines,
                turnOrder: selectedOrder,
                turnTimeLimit: turnTime,
                useEvents: document.getElementById('bingo-use-events')?.value === 'true',
                presetWords: presetWords
            });
            // setupArea는 서버가 'setup theme input'을 보낼 때 숨김 처리됨
            // 여기서 미리 숨기면 서버가 action failed를 보낼 때 빈 화면이 되는 버그 발생
        });
    }

    if (hostManualStartBtn) {
        hostManualStartBtn.addEventListener('click', () => {
            socket.emit('host manual start bingo');
        });
    }

    // 빙고 이벤트 리스너들
    eventTriggerBtn.addEventListener('click', () => {
        if (!isMyTurn || !window.useEventsGlobal) return;
        const { count } = getBingoLines(myBoard, calledNumbers);
        const remaining = count - myUsedEventCount;
        if (remaining > 0) {
            socket.emit('trigger event', { name: window.myName });
        }
    });

    victoryBingoBtn.addEventListener('click', () => {
        const { count } = getBingoLines(myBoard, calledNumbers);
        if (count >= targetLines) {
            socket.emit('bingo declared', { name: window.myName });
        }
    });

    socket.on('bingo progress update', (progressMap) => {
        if (popupActive) {
            pendingProgressMap = progressMap;
            return;
        }
        currentProgressMap = progressMap;
        if (window.gameType === 'bingo') {
            window.renderBingoUsers(currentUsers, amIHost);
        }
    });

    function updateBingoLobbySettingsUI(settings) {
        const previewEl = document.getElementById('bingo-lobby-settings-preview');
        const hostPreviewEl = document.getElementById('bingo-host-settings-preview');
        if (!settings) return;

        let turnOrderText = "방장 우선";
        if (settings.turnOrder === 'random') turnOrderText = "랜덤 순서";
        else if (settings.turnOrder === 'join_asc') turnOrderText = "입장 순서";

        const limitVal = settings.turnTimeLimit !== undefined ? settings.turnTimeLimit : (settings.turnTime !== undefined ? settings.turnTime : 15);
        const timeLimitText = limitVal > 0 ? `${limitVal}초` : "무제한";
        const safeTopic = settings.topic ? (window.escapeHtml ? window.escapeHtml(settings.topic) : settings.topic) : '';
        const topicText = safeTopic ? `<span style="color:#2ecc71; font-weight:700;">${safeTopic}</span>` : "자유 주제";
        const eventsText = settings.useEvents ? "ON" : "OFF";

        const html = `
            <div class="lobby-settings-title" style="justify-content: center; font-size: 0.95rem; margin-bottom: 14px; color: #64b5f6; font-weight: 800; border-bottom: 1px solid rgba(100,181,246,0.15); padding-bottom: 6px;">게임 설정</div>
            <div class="lobby-settings-grid">
                <div class="lobby-settings-item">
                    <span class="lobby-settings-label">목표 줄 수</span>
                    <span class="lobby-settings-val"><span style="background: rgba(52, 152, 219, 0.12); border: 1px solid rgba(52, 152, 219, 0.3); color: #64b5f6; padding: 2px 8px; border-radius: 6px; font-size: 0.8rem;">${settings.winLines}줄</span></span>
                </div>
                <div class="lobby-settings-item">
                    <span class="lobby-settings-label">시작 순서</span>
                    <span class="lobby-settings-val"><span style="background: rgba(52, 152, 219, 0.12); border: 1px solid rgba(52, 152, 219, 0.3); color: #64b5f6; padding: 2px 8px; border-radius: 6px; font-size: 0.8rem;">${turnOrderText}</span></span>
                </div>
                <div class="lobby-settings-item">
                    <span class="lobby-settings-label">턴 제한시간</span>
                    <span class="lobby-settings-val"><span style="background: rgba(52, 152, 219, 0.12); border: 1px solid rgba(52, 152, 219, 0.3); color: #64b5f6; padding: 2px 8px; border-radius: 6px; font-size: 0.8rem;">${timeLimitText}</span></span>
                </div>
                <div class="lobby-settings-item">
                    <span class="lobby-settings-label">이벤트 모드</span>
                    <span class="lobby-settings-val"><span style="background: rgba(52, 152, 219, 0.12); border: 1px solid rgba(52, 152, 219, 0.3); color: #64b5f6; padding: 2px 8px; border-radius: 6px; font-size: 0.8rem;">${eventsText}</span></span>
                </div>
                <div class="lobby-settings-item" style="grid-column: span 2; text-align: center; margin-top: 4px;">
                    <span class="lobby-settings-label" style="margin-bottom: 4px;">AI 생성 주제</span>
                    <span class="lobby-settings-val"><span style="background: rgba(46, 204, 113, 0.12); border: 1px solid rgba(46, 204, 113, 0.3); color: #2ecc71; padding: 4px 12px; border-radius: 8px; font-size: 0.85rem; font-weight: bold; display: inline-block;">${safeTopic ? safeTopic : '자유 주제'}</span></span>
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
        if (data && data.bingo) {
            lastBingoSettings = data.bingo;
            updateBingoLobbySettingsUI(data.bingo);

            // [Bug Fix] 수신한 빙고 설정을 hidden input 필드에도 확실히 동기화
            const settings = data.bingo;
            const hiddenTurnOrder = document.getElementById('turn-order-select');
            const hiddenTurnTime = document.getElementById('turn-time-limit');
            const hiddenTopic = document.getElementById('theme-topic-input');
            const hiddenWinLines = document.getElementById('win-lines-select');
            const hiddenEvents = document.getElementById('bingo-use-events');

            if (hiddenTurnOrder && settings.turnOrder !== undefined) hiddenTurnOrder.value = settings.turnOrder;
            if (hiddenTurnTime && settings.turnTimeLimit !== undefined) {
                // turnTimeLimit이 수신되지 않거나 turnTime으로 올 경우 대비
                const limitVal = settings.turnTimeLimit !== undefined ? settings.turnTimeLimit : (settings.turnTime !== undefined ? settings.turnTime : 15);
                hiddenTurnTime.value = limitVal;
            }
            if (hiddenTopic && settings.topic !== undefined) hiddenTopic.value = settings.topic;
            if (hiddenWinLines && settings.winLines !== undefined) hiddenWinLines.value = settings.winLines;
            if (hiddenEvents && settings.useEvents !== undefined) hiddenEvents.value = settings.useEvents;
        }
    });

    // AI 생성 진행률 수신 (방장/게스트 공통 칠판 로더 동기화)
    socket.on('theme progress', (data) => {
        const progressContainer = document.getElementById('ai-loading-modal');
        if (!progressContainer) return;

        const stepMsg = data.step || "단어 생성 중...";

        // 취소 이벤트는 방장/게스트 모두 즉시 로더 종료
        if (data.canceled || stepMsg === '취소됨') {
            window.isFetchingTheme = false;
            if (!amIHost && window.showToast) {
                window.showToast("단어 생성 요청이 취소되었습니다.", "warning");
            }
            if (amIHost) {
                const themeInput = document.getElementById('theme-topic-input');
                syncBingoStartBtn("게임 시작", false);
                if (themeInput) themeInput.disabled = false;
            }
            resetAILoader();
            return;
        }

        // 방장이 직접 취소한 경우 뒤늦게 도착하는 서버 진행률/완료 패킷 무시 (재로딩·자동 시작 방지)
        if (amIHost && window.aiThemeCanceled) {
            return;
        }

        // 방장이 이미 폴백 뷰를 보고 있으면 소켓 진행률로 덮어쓰지 않음
        if (amIHost && document.getElementById('ai-fallback-view')?.classList.contains('visible')) {
            return;
        }

        if (progressContainer.style.display !== 'flex') {
            startAILoader('', stepMsg);
        }

        if (typeof data.percent === 'number' && data.percent > 0) {
            updateAILoaderStage(stepMsg, data.percent);
        }

        // 실패 문구 핸들링
        if (data.percent === 0 && (stepMsg.includes('실패') || stepMsg.includes('못했습니다'))) {
            if (window.showToast) {
                const toastType = stepMsg.includes('쿨타임') ? "warning" : "error";
                window.showToast(stepMsg, toastType);
            }

            if (amIHost) {
                const themeInput = document.getElementById('theme-topic-input');
                if (window.aiCooldownInterval) {
                    clearInterval(window.aiCooldownInterval);
                    window.aiCooldownInterval = null;
                }
                window.aiCooldownEndTime = null;
                syncBingoStartBtn("게임 시작", false);
                if (themeInput) themeInput.disabled = false;
            } else {
                setTimeout(resetAILoader, 1200);
            }
            return;
        }

        if (data.percent === 100 && !(amIHost && window.isFetchingTheme)) {
            const elapsed = Date.now() - aiLoaderStartTs;
            const completeDelay = Math.max(0, 3000 - elapsed - 450);
            if (completeDelay > 0) {
                updateAILoaderStage(stepMsg, 96);
                aiCacheFinishTimer = setTimeout(() => {
                    aiCacheFinishTimer = null;
                    if (window.aiThemeCanceled) return;
                    completeAILoader(stepMsg);
                    aiCacheFinishTimer = setTimeout(() => {
                        aiCacheFinishTimer = null;
                        resetAILoader();
                    }, 450);
                }, completeDelay);
            } else {
                completeAILoader(stepMsg);
                aiCacheFinishTimer = setTimeout(() => {
                    aiCacheFinishTimer = null;
                    resetAILoader();
                }, 750);
            }
        }

        // [Bug Fix #7] 방장이 AI 생성 도중 새로고침하여 들어와서 대기 중일 때 자동 게임 시작 처리
        if (data.percent === 100 && amIHost && !window.isFetchingTheme && !window.aiThemeCanceled && data.words) {
            const selectedLines = parseInt(document.getElementById('win-lines-select')?.value || '3');
            const selectedOrder = document.getElementById('turn-order-select')?.value || 'host_first';
            const turnTime = parseInt(document.getElementById('turn-time-limit')?.value || '15');
            let topic = document.getElementById('theme-topic-input')?.value || '';

            socket.emit('init theme mode', {
                roomId: window.roomId,
                topic,
                winLines: selectedLines,
                turnOrder: selectedOrder,
                turnTimeLimit: turnTime,
                useEvents: document.getElementById('bingo-use-events')?.value === 'true',
                presetWords: data.words
            });

            setTimeout(resetAILoader, 1000);
        }
    });

    socket.on('update ready status', (data) => {
        const readyTextEl = document.getElementById('ready-status-text');
        const totalTextEl = document.getElementById('total-status-text');
        if (readyTextEl) readyTextEl.textContent = data.ready;
        if (totalTextEl) totalTextEl.textContent = data.total;
        if (readyStatusDisplay) {
            readyStatusDisplay.innerHTML = `준비 현황: <strong>${data.ready}</strong> / ${data.total}`;
        }
        const unready = Math.max(0, (data.total || 0) - (data.ready || 0));
        if (!isGameStarted && amIHost && hostManualStartBtn && hostManualStartBtn.disabled) {
            const btnText = hostManualStartBtn.querySelector('#host-btn-text');
            if (btnText) {
                btnText.textContent = unready > 0 ? `게임 시작 (${unready}명 대기 중)` : '게임 시작 (준비 대기 중)';
            }
        }
        updateReadyStatusVisibility();
    });

    socket.on('game status update', (data) => { isGameStarted = data.started; });

    function processTurnUpdate(data) {
        if (isErasePickMode) {
            isErasePickMode = false;
            document.querySelectorAll('.board-cell.erase-pickable').forEach(c => c.classList.remove('erase-pickable'));
        }
        if (eraserPickCountdownInterval) {
            clearInterval(eraserPickCountdownInterval);
            eraserPickCountdownInterval = null;
        }
        if (data && Array.isArray(data.turnOrder)) {
            serverTurnOrder = data.turnOrder;
        }
        if (isNightStudyActive && data.currentTurnId !== nightStudyActorId) {
            setNightStudyEffect(false);
        } else if (isNightStudyActive && typeof data.extraTurns === 'number') {
            setNightStudyEffect(true, nightStudyActorId, data.extraTurns);
        }
        currentTurnId = data.currentTurnId;
        currentTurnPlayerName = data.currentTurnName;
        document.querySelectorAll('.user-card').forEach(c => c.classList.remove('current-turn'));
        document.querySelectorAll('.turn-tag-badge').forEach(b => b.remove());
        const currentCard = document.getElementById(`user-${currentTurnId}`);
        if (currentCard) {
            currentCard.classList.add('current-turn');
        }
        updateTurnSlideIndicator(false);
        updateTurnTrack(currentUsers);

        // 출석부 목표 서브태그 및 범례 바 활성화
        const targetLinesTag = document.getElementById('bingo-target-lines-tag');
        const rosterLegend = document.getElementById('bingo-roster-legend');
        const rosterLegendRight = document.getElementById('bingo-roster-legend-right');
        if (targetLinesTag) {
            targetLinesTag.textContent = `목표: ${targetLines || 3}줄 완성`;
            targetLinesTag.style.display = 'inline-block';
        }
        if (rosterLegendRight) {
            rosterLegendRight.textContent = useEventsGlobal ? '줄(완성) · 찬스(잔여)' : '줄(완성)';
        }
        if (rosterLegend) rosterLegend.style.display = 'flex';

        if (socket.id === currentTurnId) {
            isMyTurn = true;
            if (turnPill) {
                turnPill.textContent = "내 차례";
                turnPill.style.background = "var(--chalk-yellow, #FFE885)";
                turnPill.style.color = "#2C1810";
                turnPill.classList.add('is-my-turn');
            }
            if (turnActionText) turnActionText.textContent = "단어를 하나 선택하세요!";
            if (mainTurnBanner) {
                mainTurnBanner.style.display = 'flex';
                mainTurnBanner.classList.remove('time-out');
            }
            bingoBoard.classList.remove('inactive-board');
            bingoBoard.classList.add('active-board');
        } else {
            isMyTurn = false;
            if (turnPill) {
                turnPill.textContent = "진행 중";
                turnPill.style.background = "var(--chalk-yellow, #FFE885)";
                turnPill.style.color = "#2C1810";
                turnPill.classList.remove('is-my-turn');
            }
            if (turnActionText) turnActionText.textContent = `${currentTurnPlayerName}님의 차례`;
            if (mainTurnBanner) {
                mainTurnBanner.style.display = 'flex';
                mainTurnBanner.classList.remove('time-out');
            }
            bingoBoard.classList.add('inactive-board');
            bingoBoard.classList.remove('active-board');
        }

        // 턴 상태에 맞춰 찬스 버튼 활성화/비활성화 즉각 동기화
        updateBingoActionButtons(checkBingoLines(myBoard, calledNumbers));

        // 다음 차례 참가자 계산 및 표시
        if (nextPlayerName && serverTurnOrder && serverTurnOrder.length > 0) {
            const curIdx = serverTurnOrder.indexOf(currentTurnId);
            if (curIdx !== -1) {
                const nextId = serverTurnOrder[(curIdx + 1) % serverTurnOrder.length];
                const nextUserCard = document.getElementById(`user-${nextId}`);
                const nextNickEl = nextUserCard ? nextUserCard.querySelector('.nickname') : null;
                let nextNick = nextNickEl ? nextNickEl.textContent.trim() : (nextId === socket.id ? "나" : "다음 참가자");
                nextNick = nextNick.replace(/[✔✓⏳]/g, '').replace('차례', '').trim();
                nextPlayerName.textContent = nextNick;
            }
        }

        // Timer logic
        if (data.turnTimeLimit > 0) {
            turnDuration = data.turnTimeLimit;
            turnStartTime = Date.now();
            if (turnTimerBar) turnTimerBar.style.display = 'none'; // 구형 타이머 중복 노출 차단
            updateTurnTimerUI();
            if (turnTimerInterval) clearInterval(turnTimerInterval);
            turnTimerInterval = setInterval(updateTurnTimerUI, 100);
        } else {
            if (turnTimerBar) turnTimerBar.style.display = 'none';
            if (turnTimerInterval) clearInterval(turnTimerInterval);
        }

        updateBoardVisuals();
    }

    socket.on('turn update', (data) => {
        if (popupActive) {
            pendingTurnUpdate = data;
            return;
        }
        processTurnUpdate(data);
    });

    // RGB 선형 보간 헬퍼: c1, c2 = [r, g, b], t = 0~1
    function lerpColor(c1, c2, t) {
        return [
            Math.round(c1[0] + (c2[0] - c1[0]) * t),
            Math.round(c1[1] + (c2[1] - c1[1]) * t),
            Math.round(c1[2] + (c2[2] - c1[2]) * t)
        ];
    }

    // percentage(0~100)에 따라 황금색/주황색 -> 적색 그라디언트 반환 (2/5 지점인 40% 이하부터 빨간색 변환)
    function getTimerGradient(percentage) {
        const orange = [230, 126, 34];
        const yellow = [241, 196, 15];
        const red = [231, 76, 60];

        let base;
        if (percentage >= 40) {
            // 100% ~ 40% : 주황색 -> 노란색 (황금빛 유지)
            const t = (percentage - 40) / 60;
            base = lerpColor(orange, yellow, t);
        } else {
            // 40% ~ 0% (2/5 이하) : 주황색 -> 빨간색 (위기감 조성)
            const t = 1 - (percentage / 40);
            base = lerpColor(orange, red, t);
        }

        // 그라디언트용: 같은 색의 72% 밝기 버전을 왼쪽에
        const dark = base.map(v => Math.round(v * 0.72));
        return `linear-gradient(90deg, rgb(${dark.join(',')}), rgb(${base.join(',')}))`;
    }

    // AI 생성용 칠판 러닝 로더 상태 및 헬퍼
    let aiLoaderRaf = null;
    let aiElapsedTimer = null;
    let aiCacheFinishTimer = null;
    let aiCacheFinishResolve = null;
    let aiLoaderStartTs = 0;
    let aiDisplayPercent = 0;
    let aiTargetPercent = 0;

    function renderAILoaderBar(pct) {
        const clamped = Math.max(0, Math.min(100, pct));
        const pctEl = document.getElementById('ai-progress-percent');
        const barEl = document.getElementById('ai-progress-bar');
        const mascotEl = document.getElementById('ai-runner-mascot');
        if (pctEl) pctEl.textContent = `${Math.floor(clamped)}%`;
        if (barEl) {
            barEl.style.width = `${clamped}%`;
            barEl.classList.toggle('is-complete', clamped >= 100);
        }
        if (mascotEl) mascotEl.style.left = `${clamped}%`;
    }

    function stopAILoaderTimers() {
        if (aiLoaderRaf) {
            cancelAnimationFrame(aiLoaderRaf);
            aiLoaderRaf = null;
        }
        if (aiElapsedTimer) {
            clearInterval(aiElapsedTimer);
            aiElapsedTimer = null;
        }
        if (aiCacheFinishTimer) {
            clearTimeout(aiCacheFinishTimer);
            aiCacheFinishTimer = null;
        }
        if (aiCacheFinishResolve) {
            const resolve = aiCacheFinishResolve;
            aiCacheFinishResolve = null;
            resolve();
        }
    }

    function waitAILoaderDelay(ms) {
        if (ms <= 0) return Promise.resolve();
        return new Promise((resolve) => {
            aiCacheFinishResolve = resolve;
            aiCacheFinishTimer = setTimeout(() => {
                aiCacheFinishTimer = null;
                aiCacheFinishResolve = null;
                resolve();
            }, ms);
        });
    }

    function startAILoader(topicLabel, initialStep = '단어 생성 준비 중...') {
        stopAILoaderTimers();
        aiDisplayPercent = 0;
        aiTargetPercent = 8;
        aiLoaderStartTs = Date.now();

        const modal = document.getElementById('ai-loading-modal');
        const titleEl = document.getElementById('ai-loading-title');
        const runnerView = document.getElementById('ai-runner-view');
        const fallbackView = document.getElementById('ai-fallback-view');
        const mascotEl = document.getElementById('ai-runner-mascot');
        const stepEl = document.getElementById('ai-progress-step');
        const elapsedEl = document.getElementById('ai-elapsed-text');
        const cancelBtn = document.getElementById('ai-loading-cancel-btn');
        const manualBtn = document.getElementById('ai-manual-fill-btn');
        const retryBtn = document.getElementById('ai-retry-btn');

        if (modal) modal.style.display = 'flex';
        if (titleEl) titleEl.textContent = topicLabel ? `'${topicLabel}' 준비 중` : '주제 단어 준비 중';
        if (runnerView) runnerView.classList.remove('hidden');
        if (fallbackView) fallbackView.classList.remove('visible');
        if (mascotEl) {
            mascotEl.classList.add('is-running');
            const myColor = localStorage.getItem('pp_color') || '#FC944D';
            mascotEl.querySelectorAll('.player-color').forEach(colorPath => {
                colorPath.style.fill = myColor;
            });
        }
        if (stepEl) stepEl.textContent = initialStep;
        if (elapsedEl) elapsedEl.textContent = '경과: 0초 (보통 10~20초 소요)';
        if (cancelBtn) cancelBtn.style.display = amIHost ? 'inline-block' : 'none';
        if (manualBtn) manualBtn.style.display = 'none';
        if (retryBtn) retryBtn.style.display = 'none';

        renderAILoaderBar(0);

        let lastFrameTs = performance.now();
        const tick = (now) => {
            const dt = Math.min(0.05, Math.max(0, (now - lastFrameTs) / 1000));
            lastFrameTs = now;
            const diff = aiTargetPercent - aiDisplayPercent;
            if (diff > 0) {
                const step = Math.min(diff, Math.max(14 * dt, diff * 4.5 * dt));
                aiDisplayPercent += step;
            }
            renderAILoaderBar(aiDisplayPercent);
            if (aiDisplayPercent < 100) {
                aiLoaderRaf = requestAnimationFrame(tick);
            } else {
                aiLoaderRaf = null;
            }
        };
        aiLoaderRaf = requestAnimationFrame(tick);

        aiElapsedTimer = setInterval(() => {
            const sec = Math.floor((Date.now() - aiLoaderStartTs) / 1000);
            if (!elapsedEl) return;
            if (sec >= 20) {
                elapsedEl.textContent = `경과: ${sec}초 (범위가 넓어 조금 더 걸리고 있어요)`;
            } else {
                elapsedEl.textContent = `경과: ${sec}초 (보통 10~20초 소요)`;
            }
        }, 1000);
    }

    function updateAILoaderStage(stepText, percent) {
        const stepEl = document.getElementById('ai-progress-step');
        if (stepEl && stepText) stepEl.textContent = stepText;
        if (typeof percent === 'number' && percent > aiTargetPercent) {
            aiTargetPercent = Math.min(96, percent);
        }
    }

    function completeAILoader(stepText = '준비 완료! 빙고판으로 이동합니다.') {
        const stepEl = document.getElementById('ai-progress-step');
        const titleEl = document.getElementById('ai-loading-title');
        const mascotEl = document.getElementById('ai-runner-mascot');
        if (stepEl) stepEl.textContent = stepText;
        if (titleEl) titleEl.textContent = '단어 준비 완료';
        if (mascotEl) mascotEl.classList.remove('is-running');
        if (aiLoaderRaf) {
            cancelAnimationFrame(aiLoaderRaf);
            aiLoaderRaf = null;
        }
        aiTargetPercent = 100;
        aiDisplayPercent = 100;
        renderAILoaderBar(100);
        if (aiElapsedTimer) {
            clearInterval(aiElapsedTimer);
            aiElapsedTimer = null;
        }
    }

    function showAIFallbackView({ title, message, fallbackThemes, allowRetry, isInvalid, onSelectTheme, onManualFill, onRetry }) {
        stopAILoaderTimers();
        const modal = document.getElementById('ai-loading-modal');
        const titleEl = document.getElementById('ai-loading-title');
        const pctEl = document.getElementById('ai-progress-percent');
        const runnerView = document.getElementById('ai-runner-view');
        const fallbackView = document.getElementById('ai-fallback-view');
        const mascotEl = document.getElementById('ai-runner-mascot');
        const msgEl = document.getElementById('ai-fallback-msg');
        const gridEl = document.getElementById('ai-fallback-grid');
        const manualBtn = document.getElementById('ai-manual-fill-btn');
        const retryBtn = document.getElementById('ai-retry-btn');
        const cancelBtn = document.getElementById('ai-loading-cancel-btn');

        if (modal) modal.style.display = 'flex';
        if (titleEl) titleEl.textContent = title || (isInvalid ? '주제를 다시 확인해 주세요' : '단어 생성이 잠시 막혔어요');
        if (pctEl) pctEl.style.display = 'none';
        if (runnerView) runnerView.classList.add('hidden');
        if (fallbackView) fallbackView.classList.add('visible');
        if (mascotEl) mascotEl.classList.remove('is-running');
        if (msgEl) msgEl.textContent = message || '단어를 가져오지 못했습니다.';
        if (cancelBtn) cancelBtn.style.display = 'inline-block';

        if (gridEl) {
            gridEl.innerHTML = '';
            const items = (fallbackThemes || []).slice(0, 6);
            gridEl.style.display = items.length > 0 ? 'grid' : 'none';
            items.forEach((t) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'ai-theme-pick-btn';
                btn.textContent = t.title;
                btn.onclick = () => { if (onSelectTheme) onSelectTheme(t); };
                gridEl.appendChild(btn);
            });
        }

        if (manualBtn) {
            manualBtn.style.display = 'inline-block';
            manualBtn.onclick = () => { if (onManualFill) onManualFill(); };
        }
        if (retryBtn) {
            retryBtn.style.display = allowRetry ? 'inline-block' : 'none';
            retryBtn.onclick = () => { if (onRetry) onRetry(); };
        }
    }

    function resetAILoader() {
        stopAILoaderTimers();
        aiFakePercent = 0;
        aiTargetPercent = 0;
        renderAILoaderBar(0);
        const progressContainer = document.getElementById('ai-loading-modal');
        const pctEl = document.getElementById('ai-progress-percent');
        const runnerView = document.getElementById('ai-runner-view');
        const fallbackView = document.getElementById('ai-fallback-view');
        if (progressContainer) progressContainer.style.display = 'none';
        if (pctEl) pctEl.style.display = '';
        if (runnerView) runnerView.classList.remove('hidden');
        if (fallbackView) fallbackView.classList.remove('visible');
    }

    function updateTurnTimerUI() {
        const elapsed = (Date.now() - turnStartTime) / 1000;
        const remaining = Math.max(0, turnDuration - elapsed);
        const percentage = (remaining / turnDuration) * 100;
        const isTimeWarning = percentage <= 40;
        
        // 신형 분필 게이지 바 및 대형 시간초 업데이트
        if (timerChalkStick) {
            timerChalkStick.style.width = percentage + '%';
            timerChalkStick.style.background = isTimeWarning ? 'var(--chalk-red, #FF7675)' : 'var(--chalk-yellow, #FFE885)';
        }
        if (timerSecDisplay) {
            timerSecDisplay.textContent = Math.ceil(remaining) + '초';
            timerSecDisplay.classList.toggle('urgent', isTimeWarning);
        }

        // 40% 이하 도달 시 배너 및 텍스트 긴급(urgent) 클래스 토글 (0초에서도 턴 전환 전까지 유지)
        if (turnActionText) {
            turnActionText.classList.toggle('urgent', isTimeWarning);
        }
        if (mainTurnBanner) {
            mainTurnBanner.classList.toggle('urgent', isTimeWarning);
        }

        if (turnTimerProgress) {
            turnTimerProgress.style.width = percentage + '%';
        }

        const secondsSpan = document.getElementById('turn-timer-seconds');
        if (secondsSpan) {
            secondsSpan.textContent = remaining.toFixed(1) + '초';
        }

        if (remaining <= 0) {
            if (timerSecDisplay) timerSecDisplay.textContent = '0초';
            if (mainTurnBanner) mainTurnBanner.classList.add('time-out');
            if (secondsSpan) secondsSpan.textContent = '0.0초';
            if (turnTimerInterval) clearInterval(turnTimerInterval);
        }
    }

    window.updateBingoRoleUI = function (isHostStatus) {
        amIHost = isHostStatus;
        resetAILoader(); // 대기방 복원/이탈 시 로더 완전 정리

        const myCard = document.getElementById(`user-${socket.id}`);
        if (myCard && amIHost) myCard.classList.add('is-host');

        // [이슈 28 해결] 구식 대기방 영역은 언제나 완전 은폐 처리합니다.
        if (setupArea) setupArea.style.display = 'none';
        if (waitingArea) waitingArea.style.display = 'none';
        if (playerUI) playerUI.style.display = 'none';
        if (readyStatusDisplay) readyStatusDisplay.style.display = 'none';

        if (isGameStarted) {
            if (isMyReady) {
                playerUI.style.display = 'grid';
            }
        } else {
            const isInInputMode = (inputControls && inputControls.style.display === 'block');
            if (isInInputMode) {
                playerUI.style.display = 'grid';
                if (manualStartArea) {
                    manualStartArea.style.display = amIHost ? 'block' : 'none';
                }
            }
            // 단어 입력 단계가 아닐 때만 글로벌 대기방으로 뒷배경을 안전하게 전환합니다.
            if (!isInInputMode && window.gameType === 'bingo') {
                document.body.classList.remove('game-mode-bingo', 'stage-selection');
                document.body.classList.add('in-lobby', 'stage-waiting', 'lobby-theme-bingo');
                const bContainerReset = document.getElementById('bingo-container');
                if (bContainerReset) {
                    bContainerReset.classList.remove('stage-setup-phase', 'stage-ingame-phase');
                }
                if (typeof showContainer === 'function') {
                    showContainer('lobby-container');
                    const stageSelection = document.getElementById('selection-stage');
                    const stageWaiting = document.getElementById('waiting-stage');
                    if (stageSelection) stageSelection.style.display = 'none';
                    if (stageWaiting) stageWaiting.style.display = 'flex';
                }
            }

            // [1-8] 대기실 진입 시 AI 쿨타임이 남아있다면 로컬 카운트다운 타이머 연동 구동
            if (amIHost) {
                const now = Date.now();
                if (window.aiCooldownEndTime && now < window.aiCooldownEndTime) {
                    const remaining = Math.ceil((window.aiCooldownEndTime - now) / 1000);
                    if (typeof window.startBingoAICooldown === 'function') {
                        window.startBingoAICooldown(remaining);
                    }
                }
            }
        }
        updateReadyStatusVisibility();
        updateBingoLobbySettingsUI(lastBingoSettings);
    };

    window.initBingoUI = function (isHostStatus) {
        window.updateBingoRoleUI(isHostStatus);
    };

    socket.on('setup theme input', (data) => {
        window.gameType = 'bingo'; // 빙고 게임 타입 명시적 설정
        if (typeof showContainer === 'function') showContainer('bingo-container');
        document.body.classList.add('game-mode-bingo');
        document.body.classList.remove('in-lobby', 'stage-waiting', 'stage-selection');
        const bContainer = document.getElementById('bingo-container');
        if (bContainer) {
            bContainer.classList.add('stage-setup-phase');
            bContainer.classList.remove('stage-ingame-phase');
        }
        // [작업 2] 이전 게임 잔류 변수 및 데이터 완벽 초기화
        currentTurnId = "";
        currentTurnPlayerName = "";
        pendingTurnUpdate = null;
        popupActive = false;
        setNightStudyEffect(false);
        if (bingoBoard) bingoBoard.classList.remove('event-locked');
        if (bingoBoard) bingoBoard.querySelectorAll('.chalk-strike-line').forEach(el => el.remove());
        calledNumbers = [];
        lockedWords = {};
        currentProgressMap = {};
        myUsedEventCount = 0;
        mySkipCount = 0;
        updateBoardAbsentState();
        isMyTurn = false;
        const leftoverBhModal = document.getElementById('blackhole-modal');
        if (leftoverBhModal) leftoverBhModal.remove();
        if (blackholeCountdownInterval) {
            clearInterval(blackholeCountdownInterval);
            blackholeCountdownInterval = null;
        }

        // [리롤 & 셔플 연동] 전체 단어 목록 저장 및 횟수 리셋
        currentDraftTopic = data.topic || '자유 주제';
        if (!data.isReconnect) {
            clearStage1Draft();
        }
        currentThemeWords = data.presetWords || [];
        rerollCount = 0;
        maxRerollLimit = Math.max(0, currentThemeWords.length - 25);
        isRerollMode = false;
        if (rerollBtn) {
            rerollBtn.classList.remove('reroll-active');
        }
        updateRerollUI();

        // AI 로더 강제 정리 (1단계 단어 채우기에서는 BGM 재생 안 함)
        resetAILoader();
        stopBingoBgm();

        // 타이머 인터벌 해제
        if (turnTimerInterval) {
            clearInterval(turnTimerInterval);
            turnTimerInterval = null;
        }

        // 신형 2단계 UI 컴포넌트 강제 숨김 처리
        if (mainTurnBanner) mainTurnBanner.style.display = 'none';
        if (recentWordPanel) recentWordPanel.style.display = 'none';

        // UI 컴포넌트 강제 리셋 및 숨김 처리
        if (turnDisplay) {
            turnDisplay.style.display = 'none';
            turnDisplay.textContent = '';
        }
        if (victoryBingoBtn) {
            victoryBingoBtn.style.display = ''; // 버튼 숨김 해제
            victoryBingoBtn.disabled = true;
            victoryBingoBtn.classList.remove('active');
        }
        if (turnTimerBar) {
            turnTimerBar.style.display = 'none';
            const secondsSpan = document.getElementById('turn-timer-seconds');
            if (secondsSpan) secondsSpan.textContent = '';
        }
        if (calledNumbersDisplay) {
            calledNumbersDisplay.textContent = '';
            calledNumbersDisplay.style.display = 'none';
        }
        updateTurnTrack([]);

        // 결과 모달 닫기
        const resultModal = document.getElementById('result-modal');
        if (resultModal) {
            resultModal.style.display = 'none';
        }

        targetLines = data.winLines || 3;
        useEventsGlobal = data.useEvents !== undefined ? data.useEvents : true;

        setupArea.style.display = 'none';
        waitingArea.style.display = 'none';
        playerUI.style.display = 'grid';
        themeTitle.style.display = 'inline-flex';
        themeTitle.textContent = data.topic || '자유 주제';
        
        const topStatusBar = document.getElementById('bingo-top-status-bar');
        if (topStatusBar) topStatusBar.style.display = 'flex';

        const guideStrip = document.getElementById('stage1-guide-strip');
        if (guideStrip) guideStrip.style.display = 'flex';

        const rosterLegend = document.getElementById('bingo-roster-legend');
        const rosterLegendRight = document.getElementById('bingo-roster-legend-right');
        if (rosterLegendRight) rosterLegendRight.textContent = '준비 상태';
        if (rosterLegend) rosterLegend.style.display = 'flex';

        bingoBoard.innerHTML = '';
        bingoBoard.classList.remove('inactive-board');
        bingoBoard.classList.remove('active-board');

        bingoActionArea.style.display = 'none';
        isMyReady = false;
        readyButton.disabled = false;
        updateRerollUI();
        readyButton.innerHTML = '<span id="ready-btn-text">준비 완료</span>';
        readyButton.classList.remove('is-ready');
        readyButton.style.display = 'inline-flex';

        inputControls.style.display = 'flex';

        if (hostManualStartBtn) {
            hostManualStartBtn.style.display = amIHost ? 'inline-flex' : 'none';
            hostManualStartBtn.disabled = true;
            hostManualStartBtn.classList.remove('all-ready');
            hostManualStartBtn.innerHTML = '<span id="host-btn-text">게임 시작 (준비 대기 중)</span>';
        }

        let initialWords = [];
        if (data.isReconnect && Array.isArray(data.savedBoard) && data.savedBoard.length === 25) {
            initialWords = data.savedBoard;
        } else if (data.isReconnect) {
            const draft = loadStage1Draft(currentDraftTopic);
            if (draft) {
                initialWords = draft.words;
                if (typeof draft.rerollCount === 'number') {
                    rerollCount = Math.min(maxRerollLimit, Math.max(0, draft.rerollCount));
                }
            }
        }
        if (initialWords.length !== 25) {
            let preset = data.presetWords || [];
            if (preset.length >= 25) {
                preset = [...preset].sort(() => Math.random() - 0.5);
            }
            initialWords = preset;
        }

        const filledCellsCount = document.getElementById('filled-cells-count');
        if (filledCellsCount) filledCellsCount.textContent = (initialWords.length >= 25) ? '25' : '0';

        for (let i = 0; i < 25; i++) {
            const inputCell = document.createElement('input');
            inputCell.classList.add('board-input');
            inputCell.placeholder = `${i + 1}`;
            inputCell.maxLength = 15;
            inputCell.addEventListener('input', function () {
                if (this.value.length > 15) {
                    if (window.showToast) window.showToast("15글자까지만 입력 가능합니다.", "warning");
                    this.value = this.value.slice(0, 15);
                }
                this.style.fontSize = this.value ? getCellFontSize(this.value) : '';
                updateFilledCellsCount();
            });
            inputCell.addEventListener('click', function () {
                if (!isRerollMode) {
                    this.select();
                    return;
                }

                const currentInputs = document.querySelectorAll('.board-input');
                const usedWords = [];
                currentInputs.forEach(inp => {
                    const val = inp.value.trim();
                    if (val) usedWords.push(val);
                });

                const unusedWords = currentThemeWords.filter(w => !usedWords.includes(w));
                if (unusedWords.length > 0 && rerollCount < maxRerollLimit) {
                    const randomWord = unusedWords[Math.floor(Math.random() * unusedWords.length)];
                    this.value = randomWord;
                    this.style.fontSize = getCellFontSize(randomWord);
                    rerollCount++;

                    const nextUnused = currentThemeWords.filter(w => !usedWords.includes(w) && w !== randomWord);
                    if (rerollCount >= maxRerollLimit || nextUnused.length === 0) {
                        isRerollMode = false;
                        if (rerollBtn) rerollBtn.classList.remove('reroll-active');
                        currentInputs.forEach(inp => inp.classList.remove('rerollable'));
                        if (window.showToast) window.showToast("리롤 한도를 모두 소모했습니다.", "info");
                    }

                    updateRerollUI();
                    saveStage1Draft();
                } else {
                    if (window.showToast) window.showToast("교체 가능한 단어가 더 이상 없거나 한도를 초과했습니다.", "warning");
                }
            });
            if (initialWords[i]) {
                inputCell.value = initialWords[i];
                inputCell.style.fontSize = getCellFontSize(initialWords[i]);
            }
            bingoBoard.appendChild(inputCell);
        }
        if (data.isReconnect && data.isReady) {
            isMyReady = true;
            isRerollMode = false;
            readyButton.innerHTML = '<span id="ready-btn-text">준비 해제</span>';
            readyButton.classList.add('is-ready');
            document.querySelectorAll('.board-input').forEach(inp => { inp.disabled = true; });
        }
        updateRerollUI();
        updateFilledCellsCount();
        if (window.roomPlayers && typeof window.renderBingoUsers === 'function') {
            window.renderBingoUsers(window.roomPlayers, amIHost);
        }
        if (!data.isReconnect) {
            playStage1ChalkIntro(data.topic || '자유 주제', targetLines);
        }
    });

    socket.on('start theme game', (data) => {
        clearStage1Draft();
        window.gameType = 'bingo'; // 빙고 게임 타입 명시적 설정
        if (data && Array.isArray(data.turnOrder)) {
            serverTurnOrder = data.turnOrder;
        }
        if (typeof showContainer === 'function') {
            showContainer('bingo-container');
        }
        const bContainer = document.getElementById('bingo-container');
        if (bContainer) {
            bContainer.classList.remove('stage-setup-phase');
            bContainer.classList.add('stage-ingame-phase');
        }
        setupArea.style.display = 'none';
        waitingArea.style.display = 'none';
        const topStatusBar = document.getElementById('bingo-top-status-bar');
        if (topStatusBar) topStatusBar.style.display = 'none';
        const guideStrip = document.getElementById('stage1-guide-strip');
        if (guideStrip) guideStrip.style.display = 'none';
        playerUI.style.display = 'grid';
        if (mainTurnBanner) mainTurnBanner.style.display = 'flex';
        if (recentWordPanel) recentWordPanel.style.display = 'flex';
        if (turnDisplay) turnDisplay.style.display = 'none';
        if (calledNumbersDisplay) calledNumbersDisplay.style.display = 'none';
        const gameTitleEl = document.getElementById('game-title');
        if (gameTitleEl) gameTitleEl.textContent = "빙고 게임";
        resetAILoader(); // 인게임 진입 시 AI 로더 잔상 및 타이머 클리어
        if (readyButton) readyButton.style.display = 'none';
        if (inputControls) inputControls.style.display = 'none';
        if (readyStatusDisplay) readyStatusDisplay.style.display = 'none';
        if (manualStartArea) manualStartArea.style.display = 'none';
        if (hostManualStartBtn) hostManualStartBtn.style.display = 'none';
        targetLines = data.winLines;
        calledNumbers = [];
        if (!data.isReconnect) {
            lockedWords = {};
        }
        myUsedEventCount = 0;
        isGameStarted = true;
        isMyReady = true;
        renderBoard(data.board);
        bingoActionArea.style.display = 'flex';
        bingoActionArea.style.position = 'relative';
        bingoActionArea.style.zIndex = '9999';

        updateBoardVisuals();

        if (data.isReconnect) {
            // 재접속 복구 시 카운트다운 연출을 건너뛰고 BGM·참여자 목록 및 턴 상태 즉시 반영
            startBingoBgm();
            popupActive = false;
            const targetUsers = (window.roomPlayers && window.roomPlayers.length > 0) ? window.roomPlayers : currentUsers;
            if (window.renderBingoUsers && targetUsers && targetUsers.length > 0) {
                window.renderBingoUsers(targetUsers, amIHost);
            }
            if (pendingTurnUpdate) {
                processTurnUpdate(pendingTurnUpdate);
                pendingTurnUpdate = null;
            }
        } else {
            // 종소리 재생 중에는 배경음을 묵음 유지 (종소리 종료 시 startBingoBgm 시작)
            stopBingoBgm();

            // 최초 게임 시작 시 즉시 출석부 렌더링 동기화
            const targetUsers = (window.roomPlayers && window.roomPlayers.length > 0) ? window.roomPlayers : currentUsers;
            if (window.renderBingoUsers && targetUsers && targetUsers.length > 0) {
                window.renderBingoUsers(targetUsers, amIHost);
            }

            // 수업 시작 종소리 + 마스코트 등교 달리기 연출
            playBellCountdown(targetUsers);
        }
    });

    function playBellCountdown(usersList = []) {
        const bellOverlay = document.getElementById('bingo-bell-overlay');
        if (!bellOverlay) {
            popupActive = false;
            startBingoBgm();
            triggerInitialTurn();
            return;
        }

        const trackEl = document.getElementById('bingo-bell-run-track');
        if (trackEl) {
            trackEl.innerHTML = '';
            const runners = (Array.isArray(usersList) && usersList.length > 0)
                ? usersList
                : [{ id: 'me', name: '나', color: '#22C55E', costume: [] }];
            const count = runners.length;

            // 지각생 비율 30~70% 랜덤 (최소 1명)
            const minLate = Math.max(1, Math.floor(count * 0.3));
            const maxLate = Math.max(minLate, Math.ceil(count * 0.7));
            const lateCount = minLate + Math.floor(Math.random() * (maxLate - minLate + 1));

            const indices = Array.from({ length: count }, (_, idx) => idx);
            for (let i = indices.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [indices[i], indices[j]] = [indices[j], indices[i]];
            }
            const lateSet = new Set(indices.slice(0, lateCount));

            let normalOrder = 0;
            let lateOrder = 0;
            runners.forEach((u, idx) => {
                const isLate = lateSet.has(idx);
                const el = document.createElement('div');
                el.className = 'bell-runner' + (isLate ? ' late' : '');

                const delay = isLate
                    ? 1.75 + (lateOrder++) * (count <= 4 ? 0.32 : 0.22)
                    : (normalOrder++) * (count <= 4 ? 0.25 : 0.16);
                // 마스코트마다 이동속도를 약간씩 다르게 부여 (종소리 끝 ~4.4초에 맞춰 도착)
                const dur = isLate
                    ? (1.45 + Math.random() * 0.35)
                    : (2.00 + Math.random() * 0.55);
                const laneBottom = (idx % 2 === 0) ? 14 : 24;

                el.style.bottom = `${laneBottom}%`;
                el.style.setProperty('--run-delay', `${delay.toFixed(2)}s`);
                el.style.setProperty('--run-dur', `${dur.toFixed(2)}s`);

                const mascotSvg = window.buildMascotSvg
                    ? window.buildMascotSvg(u.color || '#3B82F6', u.costume || [], isLate ? 'knockback' : 'normal')
                    : '';
                const safeName = window.escapeHtml ? window.escapeHtml(u.name || '플레이어') : (u.name || '플레이어');
                el.innerHTML = `
                    <div class="bell-runner-body">${mascotSvg}</div>
                    <div class="bell-runner-name">${safeName}</div>
                `;
                trackEl.appendChild(el);
                void el.offsetWidth;
                el.classList.add('run');
            });
        }

        bellOverlay.style.display = 'flex';
        bellOverlay.style.opacity = '1';
        bellOverlay.classList.remove('animating');
        void bellOverlay.offsetWidth;
        bellOverlay.classList.add('animating');

        if (window.soundManager && typeof window.soundManager.playBingoSchoolBell === 'function') {
            window.soundManager.playBingoSchoolBell();
        } else if (window.soundManager && typeof window.soundManager.play === 'function') {
            window.soundManager.play('gameStart');
        }

        popupActive = true;
        setTimeout(() => {
            bellOverlay.style.transition = 'opacity 0.3s ease';
            bellOverlay.style.opacity = '0';
            setTimeout(() => {
                bellOverlay.style.display = 'none';
                bellOverlay.style.opacity = '1';
                bellOverlay.classList.remove('animating');
                if (trackEl) trackEl.innerHTML = '';
                popupActive = false;
                startBingoBgm(1200);
                triggerInitialTurn();
            }, 300);
        }, 4350);
    }

    function triggerInitialTurn() {
        if (pendingTurnUpdate) {
            processTurnUpdate(pendingTurnUpdate);
            pendingTurnUpdate = null;
        } else if (serverTurnOrder && serverTurnOrder.length > 0) {
            const firstTurnId = serverTurnOrder[0];
            const targetUsers = (window.roomPlayers && window.roomPlayers.length > 0) ? window.roomPlayers : currentUsers;
            const firstUser = (targetUsers || []).find(u => u.id === firstTurnId);
            processTurnUpdate({
                currentTurnId: firstTurnId,
                currentTurnName: firstUser ? firstUser.name : '플레이어',
                turnTimeLimit: (lastBingoSettings && lastBingoSettings.turnTimeLimit !== undefined) ? lastBingoSettings.turnTimeLimit : 15,
                turnOrder: serverTurnOrder
            });
        }
    }

    socket.on('restore called words', (data) => {
        if (data.calledNumbers && Array.isArray(data.calledNumbers)) {
            calledNumbers = data.calledNumbers;
        }
        if (data.lockedWords) {
            lockedWords = data.lockedWords;
        }
        updateBoardVisuals();
    });

    let stage1IntroTimer = null;
    let stage1RevealTimer = null;
    function playStage1ChalkIntro(topicText, goalLines) {
        const overlay = document.getElementById('stage1-chalk-intro');
        const eraser = document.getElementById('stage1-intro-eraser');
        const topicEl = document.getElementById('stage1-chalk-topic');
        const goalEl = document.getElementById('stage1-chalk-goal');
        const playerUi = document.querySelector('#bingo-container .player-ui');
        if (!overlay || !eraser) return;

        if (stage1IntroTimer) {
            clearTimeout(stage1IntroTimer);
            stage1IntroTimer = null;
        }
        if (stage1RevealTimer) {
            clearTimeout(stage1RevealTimer);
            stage1RevealTimer = null;
        }

        if (topicEl) topicEl.textContent = topicText || '자유 주제';
        if (goalEl) goalEl.textContent = `목표: ${goalLines || 3}줄 완성`;

        if (playerUi) {
            playerUi.classList.remove('stage1-intro-fading');
            playerUi.classList.add('stage1-intro-active');
        }
        if (bingoBoard) {
            bingoBoard.classList.remove('stage1-intro-reveal');
            bingoBoard.classList.add('stage1-intro-hidden');
        }

        overlay.classList.remove('playing');
        eraser.classList.remove('playing');
        overlay.style.display = 'flex';
        eraser.style.display = 'block';
        void overlay.offsetWidth;

        overlay.classList.add('playing');
        eraser.classList.add('playing');

        stage1RevealTimer = setTimeout(() => {
            if (bingoBoard) {
                bingoBoard.classList.remove('stage1-intro-hidden');
                bingoBoard.classList.add('stage1-intro-reveal');
            }
            setTimeout(() => {
                if (playerUi) {
                    playerUi.classList.remove('stage1-intro-active');
                    playerUi.classList.add('stage1-intro-fading');
                }
            }, 550);
        }, 2650);

        stage1IntroTimer = setTimeout(() => {
            overlay.style.display = 'none';
            eraser.style.display = 'none';
            overlay.classList.remove('playing');
            eraser.classList.remove('playing');
            if (playerUi) {
                playerUi.classList.remove('stage1-intro-active', 'stage1-intro-fading');
            }
            if (bingoBoard) {
                bingoBoard.classList.remove('stage1-intro-hidden', 'stage1-intro-reveal');
            }
        }, 3950);
    }

    let chalkEraserRevealTimer = null;
    let chalkEraserFinishTimer = null;

    function playChalkEraserAnimation(newWord, callerName, skipErase = false) {
        const eraser = document.getElementById('eraser-tool');
        const dust = document.getElementById('eraser-dust');
        const textEl = document.getElementById('recent-chalk-text');
        const callerEl = document.getElementById('recent-caller-name');
        const panel = document.getElementById('recent-word-panel');

        if (chalkEraserRevealTimer) {
            clearTimeout(chalkEraserRevealTimer);
            chalkEraserRevealTimer = null;
        }
        if (chalkEraserFinishTimer) {
            clearTimeout(chalkEraserFinishTimer);
            chalkEraserFinishTimer = null;
        }

        if (panel) panel.style.display = 'flex';
        if (callerEl) callerEl.textContent = callerName || '플레이어';

        if (!eraser || !textEl) {
            if (textEl) textEl.textContent = newWord;
            return;
        }

        // 지우개 애니메이션 클래스 초기화
        eraser.classList.remove('wiping');
        textEl.classList.remove('erasing', 'pop-in');
        if (dust) dust.classList.remove('fading');
        void eraser.offsetWidth; // 리플로우 강제

        if (skipErase) {
            textEl.textContent = newWord;
            textEl.classList.add('pop-in');
            return;
        }

        // 1. 칠판 지우개가 0.65초 동안 지나가며 이전 텍스트를 문질러 지우고 가루 흔적 남김
        eraser.classList.add('wiping');
        textEl.classList.add('erasing');
        if (dust) dust.classList.add('fading');

        // 2. 0.65초(650ms) 경과 즉시 새 단어가 선명하게 등장 (0초 지연 판독 분필 팝)
        chalkEraserRevealTimer = setTimeout(() => {
            chalkEraserRevealTimer = null;
            textEl.classList.remove('erasing');
            textEl.textContent = newWord;
            textEl.classList.add('pop-in');
        }, 650);

        chalkEraserFinishTimer = setTimeout(() => {
            chalkEraserFinishTimer = null;
            eraser.classList.remove('wiping');
            if (dust) dust.classList.remove('fading');
        }, 800);
    }

    socket.on('number called', (number) => {
        playSound();
        calledNumbers.push(number);
        updateBoardVisuals();
        const callerName = currentTurnPlayerName || '플레이어';
        playChalkEraserAnimation(number, callerName, calledNumbers.length <= 1);
    });

    const EVENT_POPUP_MS = 1400;
    let pendingShuffleBoard = null;
    let lastUncheckedWords = [];

    function triggerCellsFlash(wordList, className, durationMs = 2200) {
        if (!Array.isArray(wordList) || wordList.length === 0) return;
        const normalize = (str) => String(str).replace(/\s+/g, '').trim().toLowerCase();
        const targetSet = new Set(wordList.map(normalize));
        document.querySelectorAll('.board-cell').forEach(cell => {
            if (targetSet.has(normalize(cell.dataset.word))) {
                cell.classList.remove(className);
                void cell.offsetWidth;
                cell.classList.add(className);
                setTimeout(() => cell.classList.remove(className), durationMs);
            }
        });
    }

    function playWarpShuffleAnimation() {
        const cells = document.querySelectorAll('#bingo-board .board-cell');
        cells.forEach((cell, idx) => {
            cell.classList.remove('cell-warp-flip');
            void cell.offsetWidth;
            const row = Math.floor(idx / 5);
            const col = idx % 5;
            cell.style.animationDelay = `${(row + col) * 32}ms`;
            cell.classList.add('cell-warp-flip');
            setTimeout(() => {
                cell.classList.remove('cell-warp-flip');
                cell.style.animationDelay = '';
            }, 950);
        });
    }

    let chalkTypoTimer = null;
    function showChalkTypo(title, sub, actorName = '') {
        const el = document.getElementById('bingo-chalk-typo');
        const actorEl = document.getElementById('bingo-chalk-typo-actor');
        const titleEl = document.getElementById('bingo-chalk-typo-title');
        const subEl = document.getElementById('bingo-chalk-typo-sub');
        if (!el) return;
        if (chalkTypoTimer) clearTimeout(chalkTypoTimer);
        el.classList.remove('show');
        el.style.display = 'block';
        if (actorEl) {
            if (actorName) {
                actorEl.textContent = `${actorName} 사용`;
                actorEl.style.display = 'inline-block';
            } else {
                actorEl.textContent = '';
                actorEl.style.display = 'none';
            }
        }
        if (titleEl) titleEl.textContent = title || '';
        if (subEl) subEl.textContent = sub || '';
        void el.offsetWidth;
        el.classList.add('show');
        chalkTypoTimer = setTimeout(() => {
            el.classList.remove('show');
            el.style.display = 'none';
        }, 2100);
    }

    function playAbsentSheetAnimation(targetId, targetName, actorName = '') {
        showChalkTypo('결석 처리', `${targetName || '대상'} 다음 턴 결석`, actorName);
        const targetCard = targetId ? document.getElementById(`user-${targetId}`) : null;
        if (targetCard) {
            targetCard.classList.remove('absent-hit');
            void targetCard.offsetWidth;
            targetCard.classList.add('absent-hit');
            setTimeout(() => targetCard.classList.remove('absent-hit'), 2200);
        }
    }

    function shuffleBoardWithFlip(newBoard) {
        if (!bingoBoard || !Array.isArray(newBoard)) return;
        const prevRects = new Map();
        bingoBoard.querySelectorAll('.board-cell').forEach(cell => {
            if (cell.dataset.word) prevRects.set(cell.dataset.word, cell.getBoundingClientRect());
        });

        renderBoard(newBoard);
        updateBoardVisuals();

        bingoBoard.querySelectorAll('.board-cell').forEach((cell, idx) => {
            const prev = prevRects.get(cell.dataset.word);
            if (!prev) return;
            const next = cell.getBoundingClientRect();
            const dx = prev.left - next.left;
            const dy = prev.top - next.top;
            const tilt = idx % 2 === 0 ? 7 : -7;
            cell.style.transition = 'none';
            cell.style.zIndex = '12';
            cell.style.opacity = '0.78';
            cell.style.transform = `translate(${dx}px, ${dy}px) scale(1.1) rotate(${tilt}deg)`;
        });

        void bingoBoard.offsetWidth;

        bingoBoard.querySelectorAll('.board-cell').forEach((cell, idx) => {
            cell.style.transition = 'transform 0.72s cubic-bezier(0.22, 1.22, 0.36, 1), opacity 0.5s ease';
            cell.style.transitionDelay = `${(idx % 5) * 26}ms`;
            cell.style.opacity = '1';
            cell.style.transform = 'translate(0, 0) scale(1) rotate(0deg)';
            setTimeout(() => {
                cell.style.transition = '';
                cell.style.transitionDelay = '';
                cell.style.zIndex = '';
            }, 850);
        });
    }

    function playEraserWordSequence(targetWord) {
        if (!bingoBoard || !targetWord) {
            eraserAnimating = false;
            updateBoardVisuals();
            return;
        }
        const normalize = (str) => String(str || '').replace(/\s+/g, '').trim().toLowerCase();
        const normTarget = normalize(targetWord);
        const targetCell = Array.from(bingoBoard.querySelectorAll('.board-cell'))
            .find(c => normalize(c.dataset.word) === normTarget);

        // 1단계: 선택 완료 직후 지우개로 단어+체크선 소거 시작
        setTimeout(() => {
            if (targetCell) {
                targetCell.classList.add('erasing-now');
                const eraser = document.createElement('div');
                eraser.className = 'cell-mini-eraser';
                targetCell.appendChild(eraser);
            }

            // 2단계: 단어가 다 지워진 뒤(740ms 후) 깨진 빙고 완성선 좌→우 소거
            setTimeout(() => {
                if (targetCell) {
                    targetCell.classList.remove('erasing-now');
                    const mini = targetCell.querySelector('.cell-mini-eraser');
                    if (mini) mini.remove();
                }

                const svg = bingoBoard.querySelector('.chalk-strike-svg-overlay');
                const { lines } = getBingoLines(myBoard, calledNumbers);
                const currentKeys = new Set(lines.map(l => l.join('-')));
                let erasedLineCount = 0;

                if (svg) {
                    Array.from(svg.querySelectorAll('.chalk-strike-line')).forEach(el => {
                        if (!currentKeys.has(el.dataset.lineKey)) {
                            erasedLineCount++;
                            const len = Number(el.style.strokeDasharray) || 500;
                            el.style.transition = 'stroke-dashoffset 0.6s ease-in-out, opacity 0.2s ease 0.45s';
                            el.style.strokeDashoffset = `-${len}`;
                            el.style.opacity = '0';
                            setTimeout(() => el.remove(), 640);
                        }
                    });
                }

                // 3단계: 빙고선 소거 후 최종 보드 상태 확정 (이후 ~1초 뒤 턴 전환)
                setTimeout(() => {
                    eraserAnimating = false;
                    updateBoardVisuals();
                }, erasedLineCount > 0 ? 640 : 100);
            }, 740);
        }, 850);
    }

    socket.on('server called numbers', (newCalledList) => {
        const normalize = (str) => String(str).replace(/\s+/g, '').trim().toLowerCase();
        const newSet = new Set((newCalledList || []).map(normalize));
        const removedWords = calledNumbers.filter(w => !newSet.has(normalize(w)));

        calledNumbers = newCalledList || [];
        if (!eraserAnimating) {
            updateBoardVisuals();
        }

        if (removedWords.length > 0 && !eraserAnimating) {
            lastUncheckedWords = removedWords;
            triggerCellsFlash(removedWords, 'cell-uncheck-flash', 2200);
            setTimeout(() => {
                triggerCellsFlash(removedWords, 'cell-uncheck-flash', 2200);
            }, EVENT_POPUP_MS + 40);
            calledNumbersDisplay.textContent = `취소된 단어: ${removedWords.join(', ')}`;
        }
    });

    socket.on('locked words updated', (newLockedWords) => {
        const nextLocked = newLockedWords || {};
        lockedWords = nextLocked;
        if (!eraserAnimating) {
            updateBoardVisuals();
        }
    });

    socket.on('time warp next', () => {});

    socket.on('action failed', (msg) => {
        if (window.showToast) window.showToast(msg, "error");
        updateBingoActionButtons(checkBingoLines(myBoard, calledNumbers));
    });

    socket.on('event happened', (data) => {
        // 결석 처리 / 칠판 지우개는 1단계 발동 시점(absence checking / eraser picking)에 사운드 재생 완료
        if (data.type !== 'bomb' && data.type !== 'eraser') {
            playEvent();
        }

        if (turnTimerInterval) clearInterval(turnTimerInterval);
        turnTimerBar.style.display = 'none';
        popupActive = true;
        if (bingoBoard) bingoBoard.classList.add('event-locked');

        const container = document.getElementById('bingo-container');
        const extraBadge = document.getElementById('bingo-extra-turn-badge');

        if (data.type === 'eraser') {
            eraserAnimating = true;
            if (data.targetWord && data.actorId) {
                eraserActors[data.targetWord] = data.actorId;
            }
            showChalkTypo(data.title || '칠판 지우개', data.msg || '단어 1개 2바퀴 잠금', data.actorName || '');
            if (turnActionText) turnActionText.textContent = '칠판 지우개 적용 중...';
            playEraserWordSequence(data.targetWord);
        } else if (data.type === 'bomb') {
            playAbsentSheetAnimation(data.targetId, data.targetName, data.actorName || '');
        } else if (data.type === 'time-warp') {
            showChalkTypo(data.title || '야간자율학습', data.msg || '추가 턴 +1', data.actorName || '');
            setNightStudyEffect(true, data.actorId || currentTurnId, data.extraTurns);
            if (turnActionText) turnActionText.textContent = '야간자율학습 적용 중...';
            if (timerChalkStick) {
                timerChalkStick.style.transition = 'width 0.7s cubic-bezier(0.22, 1.2, 0.36, 1)';
                timerChalkStick.style.width = '100%';
                timerChalkStick.style.background = '#50C9A0';
            }
        } else {
            showChalkTypo(data.title || '찬스', data.msg || '', data.actorName || '');
        }

        const waitMsMap = {
            'shuffle': 3800,
            'time-warp': 2200,
            'bomb': 3200,
            'eraser': data.wasCalled ? 3400 : 2700
        };
        const waitMs = waitMsMap[data.type] || EVENT_POPUP_MS;

        if (data.type === 'shuffle') {
            // 타이포가 사라지며 시선이 보드/출석부로 옮겨가는 시점(1.85s)에 보드 플립 + 출석부 카드 뒤집힘 동기화
            setTimeout(() => {
                document.querySelectorAll('#user-grid .user-card').forEach(card => {
                    if (data.actorId && card.id === `user-${data.actorId}`) return;
                    card.classList.remove('shuffle-hit');
                    void card.offsetWidth;
                    card.classList.add('shuffle-hit');
                    setTimeout(() => card.classList.remove('shuffle-hit'), 950);
                });
                if (pendingShuffleBoard) {
                    shuffleBoardWithFlip(pendingShuffleBoard);
                    pendingShuffleBoard = null;
                }
            }, 1850);
        }

        setTimeout(() => {
            popupActive = false;
            if (bingoBoard) bingoBoard.classList.remove('event-locked');
            if (data.type === 'shuffle' && pendingShuffleBoard) {
                shuffleBoardWithFlip(pendingShuffleBoard);
                pendingShuffleBoard = null;
            }
            lastUncheckedWords = [];
            if (pendingProgressMap) {
                currentProgressMap = pendingProgressMap;
                pendingProgressMap = null;
            }
            if (pendingUsersRender) {
                const { users: pUsers, hostStatus: pHost } = pendingUsersRender;
                pendingUsersRender = null;
                window.renderBingoUsers(pUsers, pHost);
            } else if (window.gameType === 'bingo' && currentProgressMap) {
                window.renderBingoUsers(currentUsers, amIHost);
            }
            if (pendingTurnUpdate) {
                processTurnUpdate(pendingTurnUpdate);
                pendingTurnUpdate = null;
            }
        }, waitMs);
    });

    socket.on('eraser picking', (data) => {
        playEvent();
        if (turnTimerInterval) {
            clearInterval(turnTimerInterval);
            turnTimerInterval = null;
        }
        popupActive = true;
        const actorName = (data && data.actorName) || '';
        showChalkTypo('칠판 지우개', '지울 단어 선택 중', actorName);
    });

    socket.on('select erase word', (data) => {
        if (!data || !Array.isArray(data.words) || data.words.length === 0) return;
        popupActive = false;
        if (turnTimerInterval) {
            clearInterval(turnTimerInterval);
            turnTimerInterval = null;
        }
        if (eraserPickCountdownInterval) {
            clearInterval(eraserPickCountdownInterval);
            eraserPickCountdownInterval = null;
        }

        const normalize = (str) => String(str || '').replace(/\s+/g, '').trim().toLowerCase();
        const targetSet = new Set(data.words.map(normalize));

        isErasePickMode = true;
        let pickLeft = 10;
        if (turnActionText) turnActionText.textContent = `지울 단어를 선택하세요 (${pickLeft}초)`;
        if (timerSecDisplay) timerSecDisplay.textContent = `${pickLeft}초`;
        if (timerChalkStick) {
            timerChalkStick.style.transition = 'width 0.3s linear';
            timerChalkStick.style.width = '100%';
            timerChalkStick.style.background = '#FFE885';
        }
        eraserPickCountdownInterval = setInterval(() => {
            pickLeft--;
            if (pickLeft <= 0) {
                clearInterval(eraserPickCountdownInterval);
                eraserPickCountdownInterval = null;
                isErasePickMode = false;
                document.querySelectorAll('.board-cell.erase-pickable').forEach(c => c.classList.remove('erase-pickable'));
                return;
            }
            if (turnActionText) turnActionText.textContent = `지울 단어를 선택하세요 (${pickLeft}초)`;
            if (timerSecDisplay) timerSecDisplay.textContent = `${pickLeft}초`;
            if (timerChalkStick) timerChalkStick.style.width = `${(pickLeft / 10) * 100}%`;
        }, 1000);

        document.querySelectorAll('.board-cell').forEach(cell => {
            if (targetSet.has(normalize(cell.dataset.word))) {
                cell.classList.add('erase-pickable');
            }
        });
    });

    socket.on('absence checking', (data) => {
        playEvent();
        if (turnTimerInterval) {
            clearInterval(turnTimerInterval);
            turnTimerInterval = null;
        }
        popupActive = true;
        const actorName = (data && data.actorName) || '';
        showChalkTypo('결석 처리', '출석부 확인 중', actorName);
    });

    // [결석 처리] 학급 출석부 타깃 선택 팝업 (전원 열람, 발동자만 클릭 가능)
    let blackholeCountdownInterval = null;

    socket.on('select skip target', (data) => {
        if (turnTimerInterval) {
            clearInterval(turnTimerInterval);
            turnTimerInterval = null;
        }
        const existing = document.getElementById('blackhole-modal');
        if (existing) existing.remove();
        if (blackholeCountdownInterval) clearInterval(blackholeCountdownInterval);

        const isActor = !data.actorId || data.actorId === socket.id;
        const subMsg = isActor
            ? '다음 차례를 쉴 학생을 선택해 결석 도장을 찍으세요'
            : `${data.actorName || '선생님'}님이 출석부에서 결석자를 지목하는 중...`;

        const modal = document.createElement('div');
        modal.id = 'blackhole-modal';
        modal.innerHTML = `
            <div class="blackhole-overlay">
                <div class="attendance-book ${isActor ? '' : 'readonly'}">
                    <div class="book-header">
                        <div>
                            <div class="book-title">학급 출석부</div>
                            <div class="book-sub">${subMsg}</div>
                        </div>
                        <span class="blackhole-timer-text" id="bh-timer-text">10초</span>
                    </div>
                    <div class="blackhole-timer-bar">
                        <div class="blackhole-timer-progress" id="bh-timer-progress"></div>
                    </div>
                    <table class="attendance-table">
                        <thead>
                            <tr>
                                <th>번호</th>
                                <th>이름</th>
                                <th>출결 처리</th>
                            </tr>
                        </thead>
                        <tbody id="bh-candidates"></tbody>
                    </table>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        const candidateContainer = document.getElementById('bh-candidates');
        let picked = false;
        data.candidates.forEach((candidate, idx) => {
            const tr = document.createElement('tr');
            tr.className = 'attendance-row';
            tr.dataset.id = candidate.id;
            const numTd = document.createElement('td');
            numTd.textContent = String(idx + 1);
            const nameTd = document.createElement('td');
            nameTd.textContent = candidate.name;
            const stampTd = document.createElement('td');
            const stampSpan = document.createElement('span');
            stampSpan.className = 'stamp-slot';
            stampSpan.textContent = '출석';
            stampTd.appendChild(stampSpan);
            tr.appendChild(numTd);
            tr.appendChild(nameTd);
            tr.appendChild(stampTd);

            if (isActor) {
                tr.addEventListener('click', () => {
                    if (picked) return;
                    picked = true;
                    if (blackholeCountdownInterval) clearInterval(blackholeCountdownInterval);
                    socket.emit('skip target selected', { targetId: candidate.id });
                });
            }
            candidateContainer.appendChild(tr);
        });

        // 10초 카운트다운
        let timeLeft = 10;
        const progressEl = document.getElementById('bh-timer-progress');
        const textEl = document.getElementById('bh-timer-text');
        blackholeCountdownInterval = setInterval(() => {
            timeLeft--;
            if (progressEl) progressEl.style.width = `${(timeLeft / 10) * 100}%`;
            if (textEl) textEl.textContent = `${timeLeft}초`;
            if (timeLeft <= 0) {
                clearInterval(blackholeCountdownInterval);
            }
        }, 1000);
    });

    socket.on('blackhole target confirmed', (data) => {
        if (blackholeCountdownInterval) clearInterval(blackholeCountdownInterval);
        const modal = document.getElementById('blackhole-modal');
        if (!modal) return;
        const row = data && data.targetId ? modal.querySelector(`.attendance-row[data-id="${data.targetId}"]`) : null;
        if (row) {
            row.classList.add('stamped');
            const slot = row.querySelector('.stamp-slot');
            if (slot) slot.textContent = '결석';
            setTimeout(() => modal.remove(), 520);
        } else {
            modal.remove();
        }
    });

    socket.on('update board', (newBoard) => {
        if (isGameStarted && popupActive) {
            // 이벤트 팝업이 떠 있는 동안에는 보드 교체를 보류했다가 팝업이 닫히는 즉시 눈앞에서 뒤집히며 섞이도록 처리
            pendingShuffleBoard = newBoard;
            return;
        }
        renderBoard(newBoard);
        updateBoardVisuals();
        if (turnTimerInterval) clearInterval(turnTimerInterval);
        manualStartArea.style.display = 'none';
        if (!isGameStarted) {
            showBigEvent('', '게임 시작!', `목표: ${targetLines}줄 빙고!`, 'good');
        }
    });

    socket.on('all players ready', () => {
        if (amIHost && hostManualStartBtn) {
            hostManualStartBtn.style.display = 'inline-flex';
            hostManualStartBtn.disabled = false;
            hostManualStartBtn.classList.add('all-ready');
            hostManualStartBtn.innerHTML = '<span id="host-btn-text">게임 시작</span>';
        }
    });

    socket.on('not all players ready', () => {
        if (amIHost && hostManualStartBtn) {
            hostManualStartBtn.style.display = 'inline-flex';
            hostManualStartBtn.disabled = true;
            hostManualStartBtn.classList.remove('all-ready');
            hostManualStartBtn.innerHTML = '<span id="host-btn-text">게임 시작 (준비 대기 중)</span>';
        }
    });

    socket.on('game over', (data) => {
        stopBingoBgm(800);
        setTimeout(() => {
            if (window.soundManager && typeof window.soundManager.playBingoSchoolBell === 'function') {
                window.soundManager.playBingoSchoolBell();
            } else {
                playEvent();
            }
        }, 500);
        if (turnTimerInterval) clearInterval(turnTimerInterval);
        turnTimerBar.style.display = 'none';

        const useEventsMode = data.useEvents !== undefined ? data.useEvents : useEventsGlobal;
        const winnerObj = typeof data.winner === 'object' ? data.winner : { name: data.winner, color: '#22C55E' };
        const mappedStats = (data.stats || []).map(s => ({
            id: s.id,
            name: s.name,
            color: s.color || '#FC944D',
            costume: s.costume || [],
            rank: s.rank,
            stat1: `${s.bingoCount || 0}줄`,
            stat2: useEventsMode ? `${s.eventUsed || 0}회` : `${s.checkedCount !== undefined ? s.checkedCount : 0} / 25칸`,
            isWinner: s.isWinner !== undefined ? s.isWinner : (s.name === winnerObj.name)
        }));

        const openResultModal = () => {
            if (!window.showGameResultModal) return;
            window.showGameResultModal({
                mode: 'bingo',
                modeName: '빙고',
                customTitle: '빙고 게임 결과',
                winner: winnerObj,
                stat1Header: '빙고 줄 수',
                stat2Header: useEventsMode ? '이벤트 사용' : '체크한 칸',
                rules: useEventsMode ? [
                    '1위: 목표 빙고 줄 수 선착순 완성 (우승)',
                    '2위 이하: 완성한 빙고 줄 수가 많은 순',
                    '줄 수 동점 시: 이벤트 사용 횟수가 적은 순 (동률 시 공동 순위)'
                ] : [
                    '1위: 목표 빙고 줄 수 선착순 완성 (우승)',
                    '2위 이하: 완성한 빙고 줄 수가 많은 순',
                    '줄 수 동점 시: 체크한 칸 수가 많은 순 (동률 시 공동 순위)'
                ],
                stats: mappedStats,
                history: null,
                onConfirm: () => {
                    finalizeGameOverUI();
                    socket.emit('confirm result');
                    document.body.classList.remove('game-mode-bingo');
                    const bContainer = document.getElementById('bingo-container');
                    if (bContainer) {
                        bContainer.classList.remove('stage-setup-phase', 'stage-ingame-phase');
                    }
                    if (typeof window.returnToWaitingStage === 'function') {
                        window.returnToWaitingStage();
                    } else if (typeof showContainer === 'function') {
                        showContainer('lobby-container');
                    }
                    if (typeof updateIntegratedLobbySettingsPreview === 'function') {
                        updateIntegratedLobbySettingsPreview('bingo');
                    }
                }
            });
        };

        const finalizeGameOverUI = () => {
            calledNumbersDisplay.textContent = '';
            bingoBoard.innerHTML = '';
            if (victoryBingoBtn) victoryBingoBtn.style.display = 'none';
            if (themeTitle) themeTitle.style.display = 'none';
            if (readyButton) readyButton.style.display = 'none';
            if (turnDisplay) turnDisplay.style.display = 'none';
            if (inputControls) inputControls.style.display = 'none';
            isGameStarted = false;
            if (playerUI) playerUI.style.display = 'none';

            if (readyStatusDisplay) readyStatusDisplay.style.display = 'none';
            bingoBoard.classList.remove('inactive-board');
            bingoBoard.classList.remove('active-board');
            currentProgressMap = {};
            lockedWords = {};
            const leftoverBhModal = document.getElementById('blackhole-modal');
            if (leftoverBhModal) leftoverBhModal.remove();
            if (blackholeCountdownInterval) {
                clearInterval(blackholeCountdownInterval);
                blackholeCountdownInterval = null;
            }
            if (document.getElementById('turn-track')) document.getElementById('turn-track').style.display = 'none';

            // [이슈 28 해결] 3초 승리 연출 완료 후 최신 대기실 화면으로 복원
            window.updateBingoRoleUI(amIHost);
            if (typeof showContainer === 'function') {
                showContainer('lobby-container');
            }
            document.body.classList.remove('game-mode-bingo');
            document.body.classList.add('in-lobby', 'stage-waiting', 'lobby-theme-bingo');
            const bContainerEnd = document.getElementById('bingo-container');
            if (bContainerEnd) {
                bContainerEnd.classList.remove('stage-setup-phase', 'stage-ingame-phase');
            }
            const stageSelection = document.getElementById('selection-stage');
            const stageWaiting = document.getElementById('waiting-stage');
            if (stageSelection) stageSelection.style.display = 'none';
            if (stageWaiting) stageWaiting.style.display = 'flex';
            if (typeof updateIntegratedLobbySettingsPreview === 'function') {
                updateIntegratedLobbySettingsPreview('bingo');
            }
        };

        const victoryOverlay = document.getElementById('bingo-victory-overlay');
        const victoryWinner = document.getElementById('bingo-victory-winner');
        const RESULT_MODAL_DELAY_MS = 5800; // 브금 페이드(0.5초) + 종료 종소리(~4.9초) 종료 후 0.4초 뒤 결과창 표시
        if (victoryOverlay && data.winner && winnerObj.name) {
            if (victoryWinner) {
                victoryWinner.textContent = `${winnerObj.name} 님 빙고!`;
            }
            victoryOverlay.style.display = 'flex';
            setTimeout(() => {
                victoryOverlay.style.display = 'none';
                openResultModal();
            }, RESULT_MODAL_DELAY_MS);
        } else {
            setTimeout(() => {
                openResultModal();
            }, RESULT_MODAL_DELAY_MS);
        }
    });

    socket.on('false bingo', (msg) => {
        if (window.showToast) window.showToast(`🚨 ${msg}`, "error");
        if (isMyTurn) {
            if (victoryBingoBtn) victoryBingoBtn.disabled = false;
            updateBingoActionButtons(checkBingoLines(myBoard, calledNumbers));
        }
    });

    function resetBingoToLobbyUI() {
        stopBingoBgm();
        if (turnTimerInterval) clearInterval(turnTimerInterval);
        turnTimerBar.style.display = 'none';

        calledNumbersDisplay.textContent = '';
        bingoBoard.innerHTML = '';
        if (victoryBingoBtn) victoryBingoBtn.style.display = 'none';
        if (themeTitle) themeTitle.style.display = 'none';
        if (readyButton) readyButton.style.display = 'none';
        if (turnDisplay) turnDisplay.style.display = 'none';
        if (inputControls) inputControls.style.display = 'none';
        isGameStarted = false;
        isMyReady = false;
        isMyTurn = false;
        if (playerUI) playerUI.style.display = 'none';

        if (readyStatusDisplay) readyStatusDisplay.style.display = 'none';
        bingoBoard.classList.remove('inactive-board');
        bingoBoard.classList.remove('active-board');
        currentProgressMap = {};
        lockedWords = {};
        const leftoverBhModal = document.getElementById('blackhole-modal');
        if (leftoverBhModal) leftoverBhModal.remove();
        if (blackholeCountdownInterval) {
            clearInterval(blackholeCountdownInterval);
            blackholeCountdownInterval = null;
        }
        if (document.getElementById('turn-track')) {
            document.getElementById('turn-track').style.display = 'none';
        }
        const victoryOverlay = document.getElementById('bingo-victory-overlay');
        if (victoryOverlay) victoryOverlay.style.display = 'none';

        // 인원 부족 중단/기권승 복귀 시에도 빙고 대기방 테마 클래스 및 컨테이너 완전 복원
        resetAILoader();
        if (typeof showContainer === 'function') {
            showContainer('lobby-container');
        }
        document.body.classList.remove('game-mode-bingo', 'stage-selection');
        document.body.classList.add('in-lobby', 'stage-waiting', 'lobby-theme-bingo');
        const bContainerEnd = document.getElementById('bingo-container');
        if (bContainerEnd) {
            bContainerEnd.classList.remove('stage-setup-phase', 'stage-ingame-phase');
        }
        const stageSelection = document.getElementById('selection-stage');
        const stageWaiting = document.getElementById('waiting-stage');
        if (stageSelection) stageSelection.style.display = 'none';
        if (stageWaiting) stageWaiting.style.display = 'flex';
        if (typeof updateIntegratedLobbySettingsPreview === 'function') {
            updateIntegratedLobbySettingsPreview('bingo');
        }
        if (typeof window.renderPlayerMatrix === 'function' && Array.isArray(window.roomPlayers)) {
            window.renderPlayerMatrix(window.roomPlayers);
        }

        window.updateBingoRoleUI(amIHost);
    }

    // 상대방 이탈로 인한 기권승(몰수승) 수신 처리
    socket.on('forfeit victory', (data) => {
        resetBingoToLobbyUI();
        playEvent();
        if (window.showToast) {
            window.showToast(data.reason || '상대방의 연결 종료로 기권승(몰수승) 처리되었습니다.', 'success');
        }
    });

    // 방 모드가 빙고 외 모드로 복귀되었을 때 입력 중/인게임 화면 모두 정리
    socket.on('game changed', (mode) => {
        const bCont = document.getElementById('bingo-container');
        const isBingoActive = isGameStarted || document.body.classList.contains('game-mode-bingo') || (bCont && !bCont.classList.contains('hidden-container'));
        if (mode !== 'bingo' && isBingoActive) {
            resetBingoToLobbyUI();
            if (mode === 'lobby') {
                document.body.classList.remove('stage-waiting', 'lobby-theme-bingo');
                document.body.classList.add('stage-selection');
                const stageSel = document.getElementById('selection-stage');
                const stageWait = document.getElementById('waiting-stage');
                if (stageSel) stageSel.style.display = 'flex';
                if (stageWait) stageWait.style.display = 'none';
            }
        }
    });

    // 인원 부족으로 인한 게임 강제 중단 수신
    socket.on('game stopped insufficient', (data) => {
        resetBingoToLobbyUI();
        if (window.showToast) {
            window.showToast(`플레이어가 부족하여(${data.minRequired || 2}명 미만) 게임이 중단되었습니다.`, 'warning');
        }
    });
})();
