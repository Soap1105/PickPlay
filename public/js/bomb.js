// public/js/bomb.js
(function () {
    const bombContainer = document.getElementById('bomb-container');
    const bombWordInput = document.getElementById('bomb-word-input');
    const bombThemeValue = document.getElementById('bomb-theme-value');
    const bombTypeBadge = document.getElementById('bomb-type-badge');
    const bombUsedWordsList = document.getElementById('bomb-words-list');

    const bombCenterCore = document.getElementById('bomb-center-core');
    const bombCoreNormalView = document.getElementById('bomb-core-normal-view');
    const bombCoreExplodedView = document.getElementById('bomb-core-exploded-view');
    const bombCoreSuperView = document.getElementById('bomb-core-super-view');
    const bombCoreTargetingView = document.getElementById('bomb-core-targeting-view');
    const bombExplodedBadge = document.getElementById('bomb-exploded-badge');
    const bombCoreLabel = document.getElementById('bomb-core-label');
    const bombCoreWord = document.getElementById('bomb-core-word');
    const bombFloatingToken = document.getElementById('bomb-floating-token');
    const bombExplosionFx = document.getElementById('bomb-explosion-fx');
    const bombLaserSvg = document.getElementById('target-laser-svg');
    const bombLaserLine = document.getElementById('laser-line');
    const bombCrosshairLock = document.getElementById('crosshair-lock');
    let rouletteAnimTimer = null;
    let rouletteAnimActive = false;
    let rouletteRafId = null;
    let suppressTurnReveal = false;
    let isPassHoldClient = false;
    let passHoldTimer = null;
    let bombVictoryZoomTimer = null;
    let bombVictoryModalTimer = null;

    function clearBombVictoryState() {
        if (bombVictoryZoomTimer) {
            clearTimeout(bombVictoryZoomTimer);
            bombVictoryZoomTimer = null;
        }
        if (bombVictoryModalTimer) {
            clearTimeout(bombVictoryModalTimer);
            bombVictoryModalTimer = null;
        }
        const arenaEl = document.getElementById('bomb-arena');
        if (arenaEl) {
            arenaEl.classList.remove('bomb-victory-zoom');
            arenaEl.style.removeProperty('--bomb-tx');
            arenaEl.style.removeProperty('--bomb-ty');
            arenaEl.style.removeProperty('--bomb-zoom-start');
            arenaEl.style.removeProperty('--bomb-zoom-end');
        }
        document.querySelectorAll('#bomb-arena-players .arena-player-slot.bomb-winner-focus').forEach(el => {
            el.classList.remove('bomb-winner-focus');
        });
        if (bombContainer) {
            bombContainer.classList.remove('bomb-victory-active');
            bombContainer.querySelectorAll('.bomb-victory-vignette, .bomb-victory-banner').forEach(el => el.remove());
        }
    }

    function playBombArenaVictory(winner) {
        if (!bombContainer) return;
        const arenaEl = document.getElementById('bomb-arena');
        if (!arenaEl) return;

        const winnerId = winner && winner.id ? winner.id : null;
        const winnerSlot = winnerId
            ? document.querySelector(`#bomb-arena-players .arena-player-slot[data-player-id="${winnerId}"]`)
            : null;

        arenaEl.classList.remove('bomb-victory-zoom');
        void arenaEl.offsetWidth;

        if (winnerSlot) {
            const arenaRect = arenaEl.getBoundingClientRect();
            const slotRect = winnerSlot.getBoundingClientRect();
            const dx = (arenaRect.left + arenaRect.width / 2) - (slotRect.left + slotRect.width / 2);
            const dy = (arenaRect.top + arenaRect.height / 2) - (slotRect.top + slotRect.height / 2);

            arenaEl.style.setProperty('--bomb-tx', `${dx.toFixed(1)}px`);
            arenaEl.style.setProperty('--bomb-ty', `${dy.toFixed(1)}px`);
            arenaEl.style.setProperty('--bomb-zoom-start', '2.38');
            arenaEl.style.setProperty('--bomb-zoom-end', '2.62');
            winnerSlot.classList.add('bomb-winner-focus');
        } else {
            arenaEl.style.setProperty('--bomb-tx', '0px');
            arenaEl.style.setProperty('--bomb-ty', '0px');
            arenaEl.style.setProperty('--bomb-zoom-start', '1.35');
            arenaEl.style.setProperty('--bomb-zoom-end', '1.48');
        }
        arenaEl.classList.add('bomb-victory-zoom');
        bombContainer.classList.add('bomb-victory-active');

        bombContainer.querySelectorAll('.bomb-victory-vignette, .bomb-victory-banner').forEach(el => el.remove());
        const vignette = document.createElement('div');
        vignette.className = 'bomb-victory-vignette';
        bombContainer.appendChild(vignette);

        const banner = document.createElement('div');
        banner.className = 'bomb-victory-banner';
        const safeWinnerName = window.escapeHtml
            ? window.escapeHtml((winner && winner.name) ? winner.name : '생존자')
            : ((winner && winner.name) ? winner.name : '생존자');
        banner.innerHTML = `
            <span class="bomb-victory-tag">LAST SURVIVOR</span>
            <div class="bomb-victory-name">${safeWinnerName} 최후의 1인!</div>
        `;
        bombContainer.appendChild(banner);
    }

    const bombResultMsg = document.getElementById('bomb-result-msg');
    const bombResultHintBox = document.getElementById('bomb-result-hint-box');

    const bombDockBox = document.getElementById('bomb-dock-box');
    const bombTurnChip = document.getElementById('bomb-turn-chip');
    const bombInputErrorBadge = document.getElementById('bomb-input-error-badge');

    const startGameBombBtn = document.getElementById('start-game-bomb');
    const openSettingsBombBtn = document.getElementById('open-settings-bomb');
    const returnLobbyBtns = document.querySelectorAll('.return-lobby-btn');

    let isMyTurn = false;
    let localIsHost = false;
    let currentBombUsers = [];
    let bombMaxHearts = 3;
    const activeKnockbackMoodMap = {};
    let activeBubbleEntry = null; // { playerId, word }
    let usedWordsHistory = [];
    let currentTypingState = null; // { playerId, text }
    let rejectState = null;        // { playerId, word }
    let justReceivedId = null;
    let currentTimeLeft = 30;
    let redThreshold = 4;
    let fastThreshold = 9;
    let currentBombPhase = 'normal';
    let currentIsSuperBomb = false;
    let dockErrorTimer = null;
    let coreImpactTimer = null;
    let countdownLockTimer = null;
    let isCountingDownClient = false;
    let lastTypingEmitTime = 0;
    let lastBombSettings = { hearts: 3, subMode: 'random', timerRange: 'medium', selectedCategories: [] };

    const HEART_SVG_PATH = '<path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>';

    function getHeartsSvgHtml(currentHearts, maxHearts = bombMaxHearts) {
        let html = '';
        const count = Math.max(0, currentHearts);
        for (let i = 0; i < maxHearts; i++) {
            const emptyClass = (i < count) ? '' : 'empty';
            html += `<svg class="heart-svg ${emptyClass}" viewBox="0 0 24 24">${HEART_SVG_PATH}</svg>`;
        }
        return html;
    }

    const prevArenaCoords = new Map();
    const eliminatedOrder = [];
    const burnedOutIds = new Set();

    function renderEliminatedList(newlyAddedId = null) {
        const panel = document.getElementById('bomb-eliminated-panel');
        const listEl = document.getElementById('bomb-eliminated-list');
        if (!panel || !listEl) return;
        if (eliminatedOrder.length === 0) {
            panel.style.display = 'none';
            listEl.innerHTML = '';
            return;
        }
        panel.style.display = 'flex';
        listEl.innerHTML = eliminatedOrder.map((u, idx) => {
            const safeName = window.escapeHtml ? window.escapeHtml(u.name) : u.name;
            const color = u.color || '#FC944D';
            const enterClass = (newlyAddedId && u.id === newlyAddedId) ? ' elim-chip-enter' : '';
            return `<span class="elim-chip${enterClass}"><span class="elim-order">${idx + 1}</span><span class="elim-dot" style="background:${color};"></span><span class="elim-name">${safeName}</span></span>`;
        }).join('');
    }

    function spawnBurningCorpse(user, fromPos, toPos) {
        const fxLayer = document.getElementById('bomb-arena-corpse-fx');
        if (!fxLayer) return;
        const userColor = user.color || '#FC944D';
        const mascotHtml = window.buildMascotSvg ? window.buildMascotSvg(userColor, user.costume || [], 'fall') : '';
        const safeName = window.escapeHtml ? window.escapeHtml(user.name) : user.name;

        const corpse = document.createElement('div');
        corpse.className = 'arena-player-slot arena-burning-corpse';
        if (toPos.isBackDead) corpse.classList.add('is-dead-back');
        corpse.style.left = `${fromPos.x}px`;
        corpse.style.top = `${fromPos.y}px`;
        corpse.innerHTML = `
            <div class="arena-avatar-wrap">
                <div class="arena-avatar">${mascotHtml}</div>
            </div>
            <div class="arena-player-name">${safeName}</div>
        `;
        fxLayer.appendChild(corpse);
        void corpse.offsetWidth; // 초기 위치(fromPos) 커밋 후 이동 transition 보장

        requestAnimationFrame(() => {
            corpse.style.left = `${toPos.x}px`;
            corpse.style.top = `${toPos.y}px`;
        });

        setTimeout(() => {
            const splash = document.createElement('div');
            splash.className = 'arena-lava-splash';
            splash.style.left = `${toPos.x}px`;
            splash.style.top = `${toPos.y + 8}px`;
            fxLayer.appendChild(splash);
            corpse.classList.add('corpse-burning');
            setTimeout(() => splash.remove(), 800);
        }, 480);

        setTimeout(() => {
            corpse.remove();
            if (!eliminatedOrder.some(e => e.id === user.id)) {
                eliminatedOrder.push({ id: user.id, name: user.name, color: userColor });
                renderEliminatedList(user.id);
            }
        }, 2250);
    }

    // 방향별 정밀 거리 보간: 풀피(코어 외곽) -> 피 1(절벽 끝 100%) -> 0 HP(용암 추락)
    function getArenaGeometry(index, total, heartCount = bombMaxHearts, isGameActive = false) {
        const arenaEl = document.getElementById('bomb-arena');
        const plateauEl = arenaEl ? arenaEl.querySelector('.bomb-rock-plateau') : null;
        const w = arenaEl ? arenaEl.clientWidth : 1100;
        const h = arenaEl ? arenaEl.clientHeight : 520;
        const pW = (plateauEl && plateauEl.clientWidth) ? plateauEl.clientWidth : Math.min(w * 0.92, 1088);
        const pH = (plateauEl && plateauEl.clientHeight) ? plateauEl.clientHeight : h * 0.84;

        const cx = w / 2;
        const cy = h * 0.44;
        // SVG 바위 윗면 폴리곤 비율 기준 (가로 45%, 세로 37%)
        const topRx = pW * 0.45;
        const topRy = pH * 0.37;

        // 중앙 코어 크기 + 슬롯 크기 기반 최소 안전 반경 확보 (작은 모니터 겹침 방지)
        const coreEl = document.getElementById('bomb-center-core');
        const coreHalfW = coreEl ? (coreEl.offsetWidth / 2) : Math.min(130, w * 0.11);
        const coreHalfH = coreEl ? (coreEl.offsetHeight / 2) : Math.min(54, h * 0.10);
        const slotHalfW = Math.min(60, Math.max(40, w * 0.05));
        const slotHalfH = Math.min(56, Math.max(36, h * 0.095));
        const minSafeRx = coreHalfW + slotHalfW + 12;
        const minSafeRy = coreHalfH + slotHalfH + 10;

        const edgeRx = Math.max(topRx * 0.90, minSafeRx + 8);
        const edgeRy = Math.max(topRy * 0.90, minSafeRy + 6);
        const innerRx = Math.min(edgeRx * 0.94, Math.max(topRx * 0.62, minSafeRx));
        const innerRy = Math.min(edgeRy * 0.94, Math.max(topRy * 0.68, minSafeRy));

        const angle = (Math.PI / 2) + (2 * Math.PI * index / Math.max(1, total));
        const cosVal = Math.cos(angle);
        const sinVal = Math.sin(angle);

        let rx = innerRx;
        let ry = innerRy;
        let isDeadPos = false;

        if (isGameActive) {
            if (heartCount <= 0) {
                isDeadPos = true;
                rx = topRx * 1.24;
                // 앞면 3D 절벽 벽(pH * 0.528)을 완전히 넘어 용암 수면 위로 추락하도록 보정
                ry = (sinVal < 0) ? topRy * 1.12 : pH * 0.54;
            } else if (heartCount < bombMaxHearts) {
                const denom = Math.max(1, bombMaxHearts - 1);
                const t = Math.min(1, Math.max(0, (bombMaxHearts - heartCount) / denom));
                rx = innerRx + (edgeRx - innerRx) * t;
                ry = innerRy + (edgeRy - innerRy) * t;
            }
        }

        const x = cx + rx * cosVal;
        let y = cy + ry * sinVal;
        if (isDeadPos && sinVal > 0) {
            y = Math.min(y, h - 46);
        }

        const bubbleDir = (sinVal > 0.45) ? 'bottom' : 'top';

        const isBackDead = isDeadPos && sinVal < -0.25;
        return { x, y, cx, cy, angle, isBackDead, bubbleDir };
    }

    function getUserArenaPos(userId) {
        const ordered = getOrderedUsersForArena(currentBombUsers);
        const idx = ordered.findIndex(u => u.id === userId);
        if (idx === -1) return null;
        const heartCount = (window.bombHearts && window.bombHearts[userId] !== undefined)
            ? window.bombHearts[userId]
            : bombMaxHearts;
        return getArenaGeometry(idx, ordered.length, heartCount, true);
    }


    function stopLockOnMortarRoulette() {
        if (rouletteAnimTimer) {
            clearTimeout(rouletteAnimTimer);
            rouletteAnimTimer = null;
        }
        if (rouletteRafId) {
            cancelAnimationFrame(rouletteRafId);
            rouletteRafId = null;
        }
        rouletteAnimActive = false;
        suppressTurnReveal = false;
        if (bombLaserSvg) bombLaserSvg.style.display = 'none';
        if (bombCrosshairLock) {
            bombCrosshairLock.style.display = 'none';
            bombCrosshairLock.classList.remove('locked');
        }
        document.querySelectorAll('#bomb-arena-players .arena-player-slot').forEach(el => {
            el.classList.remove('roulette-highlight');
        });
        if (bombFloatingToken) {
            bombFloatingToken.style.transform = 'scale(1)';
            bombFloatingToken.style.transition = '';
            bombFloatingToken.classList.remove('charging');
        }
        switchCoreMode('normal');
    }

    function isBombPlayerAlive(userId) {
        const h = (window.bombHearts && window.bombHearts[userId] !== undefined) ? window.bombHearts[userId] : bombMaxHearts;
        return h > 0;
    }

    // 첫 폭탄 대상 추첨 연출: 레이저 스캔(감속) -> 록온 -> 고공 곡사포 낙하. 총 길이는 durationMs와 정확히 일치
    function playLockOnMortarRoulette(targetId, durationMs, onComplete) {
        stopLockOnMortarRoulette();
        rouletteAnimActive = true;
        suppressTurnReveal = true;

        const arenaEl = document.getElementById('bomb-arena');
        const w = arenaEl ? arenaEl.clientWidth : 1100;
        const h = arenaEl ? arenaEl.clientHeight : 520;
        const cx = w / 2;
        const cy = (h / 2) + 4;

        switchCoreMode('targeting');
        if (bombFloatingToken) {
            bombFloatingToken.style.transition = 'none';
            bombFloatingToken.style.left = `${cx}px`;
            bombFloatingToken.style.top = `${cy}px`;
            bombFloatingToken.style.transform = 'scale(1)';
            bombFloatingToken.style.opacity = '0';
        }

        const users = (currentBombUsers && currentBombUsers.length > 0) ? currentBombUsers : (window.roomPlayers || []);
        const ordered = getOrderedUsersForArena(users);
        let candidates = ordered.map((u, idx) => ({ u, idx })).filter(x => isBombPlayerAlive(x.u.id));
        if (candidates.length === 0) candidates = ordered.map((u, idx) => ({ u, idx }));
        if (candidates.length === 0) {
            stopLockOnMortarRoulette();
            if (onComplete) onComplete();
            return;
        }

        const n = candidates.length;
        let targetCand = candidates.findIndex(x => x.u.id === targetId);
        if (targetCand === -1) targetCand = 0;

        if (bombLaserSvg && bombLaserLine) {
            bombLaserSvg.style.display = 'block';
            bombLaserLine.setAttribute('x1', cx);
            bombLaserLine.setAttribute('y1', cy);
            bombLaserLine.setAttribute('x2', cx);
            bombLaserLine.setAttribute('y2', cy);
            bombLaserLine.setAttribute('stroke-width', '3');
        }

        flashCoreLabel('폭탄 대상 추첨 중', durationMs);
        const targetSubReset = document.querySelector('.bomb-core-targeting-sub');
        if (targetSubReset) {
            targetSubReset.textContent = '첫 차례 고르는 중...';
            targetSubReset.style.color = '';
        }

        // 시간 배분: 스캔(감속) / 록온 정지 / 낙하
        const launchMs = Math.max(600, Math.round(durationMs * 0.2));
        const lockMs = 380;
        const scanMs = Math.max(900, durationMs - launchMs - lockMs);

        // 스캔 스텝 시각표: 간격이 100ms에서 440ms까지 제곱 곡선으로 늘어남
        const A = 100;
        const B = 440;
        const times = [];
        let t = 0;
        while (t < scanMs - 150) {
            times.push(t);
            t += A + (B - A) * Math.pow(t / scanMs, 2);
        }
        if (times.length === 0) times.push(0);
        const steps = times.length;
        // 마지막 스텝이 정확히 타깃에 떨어지도록 시작 위치를 역산
        const startCand = (((targetCand - (steps - 1)) % n) + n) % n;

        const startTime = performance.now();
        let stepIdx = 0;

        function scanStep() {
            if (!rouletteAnimActive) return;
            const cand = candidates[(startCand + stepIdx) % n];
            const pos = getUserArenaPos(cand.u.id) || getArenaGeometry(cand.idx, ordered.length);
            if (bombLaserLine) {
                // 레이저가 코어 텍스트를 가로지르지 않고 코어 외곽 테두리에서 타깃으로 뻗어나가도록 시작점 산출
                const dx = pos.x - cx;
                const dy = pos.y - cy;
                const dist = Math.hypot(dx, dy) || 1;
                const coreRadius = 95;
                bombLaserLine.setAttribute('x1', cx + (dx / dist) * coreRadius);
                bombLaserLine.setAttribute('y1', cy + (dy / dist) * coreRadius);
                bombLaserLine.setAttribute('x2', pos.x);
                bombLaserLine.setAttribute('y2', pos.y);
            }
            document.querySelectorAll('#bomb-arena-players .arena-player-slot').forEach(el => el.classList.remove('roulette-highlight'));
            const slot = document.querySelector(`#bomb-arena-players .arena-player-slot[data-player-id="${cand.u.id}"]`);
            if (slot) slot.classList.add('roulette-highlight');

            // 룰렛 스캔음 재생 (묵직한 기계 래칫)
            if (window.soundManager && typeof window.soundManager.playSfx === 'function') {
                window.soundManager.playSfx('bombRouletteTick');
            }

            stepIdx++;
            if (stepIdx < steps) {
                rouletteAnimTimer = setTimeout(scanStep, Math.max(0, startTime + times[stepIdx] - performance.now()));
            } else {
                rouletteAnimTimer = setTimeout(lockOn, Math.max(0, startTime + scanMs - performance.now()));
            }
        }

        const finalCand = candidates[targetCand];
        const finalPos = getUserArenaPos(finalCand.u.id) || getArenaGeometry(finalCand.idx, ordered.length);

        function lockOn() {
            if (!rouletteAnimActive) return;
            if (bombLaserLine) {
                const dx = finalPos.x - cx;
                const dy = finalPos.y - cy;
                const dist = Math.hypot(dx, dy) || 1;
                const coreRadius = 95;
                bombLaserLine.setAttribute('x1', cx + (dx / dist) * coreRadius);
                bombLaserLine.setAttribute('y1', cy + (dy / dist) * coreRadius);
                bombLaserLine.setAttribute('x2', finalPos.x);
                bombLaserLine.setAttribute('y2', finalPos.y);
                bombLaserLine.setAttribute('stroke-width', '5');
            }
            if (bombCrosshairLock) {
                bombCrosshairLock.style.left = `${finalPos.x}px`;
                bombCrosshairLock.style.top = `${finalPos.y}px`;
                bombCrosshairLock.style.display = 'block';
                bombCrosshairLock.classList.remove('locked');
                void bombCrosshairLock.offsetWidth;
                bombCrosshairLock.classList.add('locked');
            }
            const targetSub = document.querySelector('.bomb-core-targeting-sub');
            if (targetSub) {
                targetSub.textContent = `${finalCand.u.name} 님 선공!`;
                targetSub.style.color = '#FACC15';
                targetSub.style.fontWeight = '900';
            }

            // 밀리터리 록온 사운드 재생
            if (window.soundManager && typeof window.soundManager.playSfx === 'function') {
                window.soundManager.playSfx('bombLockon');
            }

            rouletteAnimTimer = setTimeout(launch, lockMs);
        }

        function launch() {
            if (!rouletteAnimActive) return;
            if (bombLaserSvg) bombLaserSvg.style.display = 'none';
            if (bombFloatingToken) {
                bombFloatingToken.style.opacity = '1';
                bombFloatingToken.classList.remove('charging');
            }

            // 모타르 포격 발사 사운드 재생 (펑-슈우욱)
            if (window.soundManager && typeof window.soundManager.playSfx === 'function') {
                window.soundManager.playSfx('bombLaunch');
            }

            const targetCoords = getBombTokenCoords(finalPos);
            const destX = targetCoords.x;
            const destY = targetCoords.y;
            const launchStart = performance.now();

            function frameArc(now) {
                if (!rouletteAnimActive) return;
                const p = Math.min(1, (now - launchStart) / launchMs);
                const curX = cx + (destX - cx) * p;
                const arcHeight = 190;
                const curY = cy + (destY - cy) * p - (4 * arcHeight * p * (1 - p));
                const scale = 1 + Math.sin(p * Math.PI) * 0.85;
                if (bombFloatingToken) {
                    bombFloatingToken.style.left = `${curX}px`;
                    bombFloatingToken.style.top = `${curY}px`;
                    bombFloatingToken.style.transform = `scale(${scale}) rotate(${p * 540}deg)`;
                }
                if (p < 1) {
                    rouletteRafId = requestAnimationFrame(frameArc);
                } else {
                    rouletteRafId = null;
                    stopLockOnMortarRoulette();
                    positionBombAtPlayer(targetId);

                    // 폭탄 바닥 착지 쿵! 사운드 재생
                    if (window.soundManager && typeof window.soundManager.playSfx === 'function') {
                        window.soundManager.playSfx('bombLand');
                    }

                    if (onComplete) onComplete();
                }
            }
            rouletteRafId = requestAnimationFrame(frameArc);
        }

        scanStep();
    }

    function getBombTokenCoords(pos) {
        const arenaEl = document.getElementById('bomb-arena');
        const scale = Math.max(0.75, Math.min(1.15, (arenaEl ? arenaEl.clientWidth : 960) / 960));
        const cosVal = Math.cos(pos.angle);
        const sinVal = Math.sin(pos.angle);
        const isBottomCenter = (Math.abs(cosVal) < 0.25 && sinVal > 0.35);
        const baseX = isBottomCenter ? 34 : 38;
        const offsetX = Math.round(((Math.abs(cosVal) < 0.25) ? baseX : (cosVal > 0 ? -baseX : baseX)) * scale);
        const offsetY = Math.round((isBottomCenter ? -26 : (sinVal > 0.35 ? -10 : 6)) * scale);
        return { x: pos.x + offsetX, y: pos.y + offsetY };
    }

    function positionBombAtPlayer(turnId) {
        if (!bombFloatingToken) return;
        const arenaEl = document.getElementById('bomb-arena');
        const w = arenaEl ? arenaEl.clientWidth : 1100;
        const h = arenaEl ? arenaEl.clientHeight : 520;

        if (!turnId || !currentBombUsers || currentBombUsers.length === 0) {
            bombFloatingToken.style.left = `${w / 2}px`;
            bombFloatingToken.style.top = `${h / 2}px`;
            return;
        }

        const pos = getUserArenaPos(turnId);
        if (!pos) {
            bombFloatingToken.style.left = `${w / 2}px`;
            bombFloatingToken.style.top = `${h / 2}px`;
            return;
        }

        const coords = getBombTokenCoords(pos);
        bombFloatingToken.style.left = `${coords.x}px`;
        bombFloatingToken.style.top = `${coords.y}px`;
    }


    function getOrderedUsersForArena(users) {
        if (!users || users.length === 0) return [];
        const myIdx = users.findIndex(u => u.id === socket.id);
        if (myIdx <= 0) return users.slice();
        return [...users.slice(myIdx), ...users.slice(0, myIdx)];
    }

    function switchCoreMode(mode) {
        if (!bombCenterCore) return;
        bombCenterCore.classList.remove('impact-normal', 'impact-fast', 'impact-critical');
        bombCenterCore.classList.remove('exploded-mode', 'super-intro-mode', 'targeting-mode');

        if (mode === 'super-intro') {
            bombCenterCore.classList.add('super-intro-mode');
            if (bombCoreNormalView) bombCoreNormalView.style.display = 'none';
            if (bombCoreExplodedView) bombCoreExplodedView.style.display = 'none';
            if (bombCoreSuperView) bombCoreSuperView.style.display = 'flex';
            if (bombCoreTargetingView) bombCoreTargetingView.style.display = 'none';
        } else if (mode === 'exploded') {
            bombCenterCore.classList.add('exploded-mode');
            if (bombCoreNormalView) bombCoreNormalView.style.display = 'none';
            if (bombCoreExplodedView) bombCoreExplodedView.style.display = 'flex';
            if (bombCoreSuperView) bombCoreSuperView.style.display = 'none';
            if (bombCoreTargetingView) bombCoreTargetingView.style.display = 'none';
        } else if (mode === 'targeting') {
            bombCenterCore.classList.add('targeting-mode');
            if (bombCoreNormalView) bombCoreNormalView.style.display = 'none';
            if (bombCoreExplodedView) bombCoreExplodedView.style.display = 'none';
            if (bombCoreSuperView) bombCoreSuperView.style.display = 'none';
            if (bombCoreTargetingView) bombCoreTargetingView.style.display = 'flex';
            const targetSub = document.querySelector('.bomb-core-targeting-sub');
            if (targetSub) {
                targetSub.textContent = '첫 차례 고르는 중...';
                targetSub.style.color = '#cbd5e1';
                targetSub.style.fontWeight = '700';
            }
        } else {
            if (bombCoreNormalView) bombCoreNormalView.style.display = 'flex';
            if (bombCoreExplodedView) bombCoreExplodedView.style.display = 'none';
            if (bombCoreSuperView) bombCoreSuperView.style.display = 'none';
            if (bombCoreTargetingView) bombCoreTargetingView.style.display = 'none';
        }
    }

    // 남은 시간에 비례하여 강화되는 3단계 단어 패스 임팩트 연출
    function triggerWordPassImpact(word, senderName) {
        if (!bombCenterCore || !bombCoreWord) return;
        if (coreImpactTimer) {
            clearTimeout(coreImpactTimer);
            coreImpactTimer = null;
        }

        let level = 'normal';
        if (currentBombPhase === 'danger') {
            level = 'critical';
        } else if (currentBombPhase === 'fast') {
            level = 'fast';
        }

        bombCoreWord.textContent = word;
        bombCoreWord.classList.remove('empty');

        if (bombCoreLabel) {
            bombCoreLabel.classList.remove('pass-normal', 'pass-fast', 'pass-critical');
            const safeSender = senderName || '플레이어';
            bombCoreLabel.textContent = `${safeSender} 통과`;
            bombCoreLabel.classList.add(`pass-${level}`);
        }

        bombCenterCore.classList.remove('impact-normal', 'impact-fast', 'impact-critical');
        void bombCenterCore.offsetWidth;
        bombCenterCore.classList.add(`impact-${level}`);

        if (level === 'critical') {
            const arenaEl = document.getElementById('bomb-arena');
            if (arenaEl) {
                arenaEl.classList.remove('arena-clutch-hit');
                void arenaEl.offsetWidth;
                arenaEl.classList.add('arena-clutch-hit');
            }
        }

        coreImpactTimer = setTimeout(() => {
            if (bombCenterCore) {
                bombCenterCore.classList.remove('impact-normal', 'impact-fast', 'impact-critical');
            }
        }, 700);
    }

    // 코어 상단 라벨 자리를 잠시 알림 용도로 사용 (통과 라벨과 동일한 위치/크기)
    let coreLabelFlashTimer = null;
    function flashCoreLabel(text, ms) {
        if (!bombCoreLabel) return;
        if (coreLabelFlashTimer) clearTimeout(coreLabelFlashTimer);
        bombCoreLabel.classList.remove('pass-normal', 'pass-fast', 'pass-critical');
        bombCoreLabel.classList.add('label-alert');
        bombCoreLabel.textContent = text;
        coreLabelFlashTimer = setTimeout(() => {
            coreLabelFlashTimer = null;
            if (!bombCoreLabel.classList.contains('label-alert')) return;
            bombCoreLabel.classList.remove('label-alert');
            bombCoreLabel.textContent = '방금 통과한 단어';
        }, ms);
    }

    function showCenterReject(text) {
        if (bombCenterCore && !bombCenterCore.classList.contains('exploded-mode')) {
            bombCenterCore.classList.remove('core-reject');
            void bombCenterCore.offsetWidth;
            bombCenterCore.classList.add('core-reject');
            setTimeout(() => bombCenterCore.classList.remove('core-reject'), 450);
        }
        flashCoreLabel(text, 1200);
    }

    // 종료된 연출 클래스를 제거하지 않으면 컨테이너가 다시 표시될 때 CSS 애니메이션이 재생되어 시작 시 폭발이 한 번 더 나타남
    function resetBombEffectClasses() {
        stopLockOnMortarRoulette();
        if (bombExplosionFx) bombExplosionFx.classList.remove('boom');
        const arenaEl = document.getElementById('bomb-arena');
        if (arenaEl) arenaEl.classList.remove('screen-explosion-shake', 'arena-clutch-hit');
    }

    function triggerDockErrorFeedback(reasonText) {
        if (dockErrorTimer) {
            clearTimeout(dockErrorTimer);
            dockErrorTimer = null;
        }
        if (bombDockBox) {
            bombDockBox.classList.remove('dock-error-shake');
            void bombDockBox.offsetWidth;
            bombDockBox.classList.add('dock-error-shake');
        }
        if (bombInputErrorBadge) {
            bombInputErrorBadge.textContent = reasonText || '사용할 수 없는 단어!';
            bombInputErrorBadge.classList.add('show');
        }

        dockErrorTimer = setTimeout(() => {
            if (bombDockBox) bombDockBox.classList.remove('dock-error-shake');
            if (bombInputErrorBadge) bombInputErrorBadge.classList.remove('show');
        }, 1250);
    }

    function refreshBubbleDOM(playerId) {
        const slot = document.querySelector(`#bomb-arena-players .arena-player-slot[data-player-id="${playerId}"]`);
        if (!slot) return;
        const bubbleEl = slot.querySelector('.pod-last-word');
        if (!bubbleEl) return;

        if (rejectState && rejectState.playerId === playerId) {
            bubbleEl.className = 'pod-last-word show rejected';
            bubbleEl.textContent = `${rejectState.word} (오답)`;
        } else if (currentTypingState && currentTypingState.playerId === playerId && currentTypingState.text) {
            bubbleEl.className = 'pod-last-word show typing';
            bubbleEl.textContent = currentTypingState.text;
        } else if (activeBubbleEntry && activeBubbleEntry.playerId === playerId && activeBubbleEntry.word) {
            bubbleEl.className = 'pod-last-word show';
            bubbleEl.textContent = activeBubbleEntry.word;
        } else {
            bubbleEl.className = 'pod-last-word';
            bubbleEl.textContent = '';
        }
        if (bubbleEl.textContent.length >= 8) {
            bubbleEl.classList.add('is-long-word');
        }
    }

    function refreshAllBubbles() {
        const slots = document.querySelectorAll('#bomb-arena-players .arena-player-slot');
        slots.forEach(slot => {
            if (slot.dataset.playerId) {
                refreshBubbleDOM(slot.dataset.playerId);
            }
        });
    }

    window.initBombUI = function (isHost) {
        localIsHost = isHost;
        clearBombVictoryState();
        const setupArea = bombContainer.querySelector('.bomb-setup');
        const waitingArea = bombContainer.querySelector('.bomb-waiting');
        const playerUI = bombContainer.querySelector('.bomb-player-ui');

        window.currentBombTurnId = null;
        prevArenaCoords.clear();
        eliminatedOrder.length = 0;
        burnedOutIds.clear();
        renderEliminatedList();
        const corpseFxLayer = document.getElementById('bomb-arena-corpse-fx');
        if (corpseFxLayer) corpseFxLayer.innerHTML = '';
        activeBubbleEntry = null;
        usedWordsHistory = [];
        currentTypingState = null;
        rejectState = null;
        isCountingDownClient = false;
        if (countdownLockTimer) {
            clearTimeout(countdownLockTimer);
            countdownLockTimer = null;
        }
        switchCoreMode('normal');
        if (bombExplosionFx) {
            bombExplosionFx.style.display = 'none';
            bombExplosionFx.classList.remove('boom');
        }

        if (setupArea) setupArea.style.display = 'none';
        if (waitingArea) waitingArea.style.display = 'none';

        if (window.gameType === 'bomb' && typeof window.returnToWaitingStage === 'function') {
            window.returnToWaitingStage();
        }

        if (playerUI) playerUI.style.display = 'none';

        const sidebar = document.getElementById('right-sidebar');
        if (sidebar) sidebar.classList.remove('bomb-game-active');

        if (bombThemeValue) bombThemeValue.textContent = '--';
        if (bombUsedWordsList) bombUsedWordsList.innerHTML = '';

        updateBombLobbySettingsUI(lastBombSettings);
    };

    window.renderBombUsers = function (users) {
        const rawUsers = (users && users.length > 0) ? users : (window.roomPlayers || []);
        currentBombUsers = rawUsers;
        const arenaPlayers = document.getElementById('bomb-arena-players');
        if (!arenaPlayers) return;
        arenaPlayers.innerHTML = '';

        const ordered = getOrderedUsersForArena(rawUsers);
        const isGameActive = window.currentBombTurnId !== undefined && window.currentBombTurnId !== null;


        // 생존자 2명 시 서든데스: 코어 테두리 톤 변경 + 전환 시 라벨 1회 안내
        let aliveCount = 0;
        ordered.forEach(user => {
            const h = (window.bombHearts && window.bombHearts[user.id] !== undefined) ? window.bombHearts[user.id] : bombMaxHearts;
            if (h > 0) aliveCount++;
        });
        const isSuddenDeath = isGameActive && aliveCount === 2;
        const arenaRoot = document.getElementById('bomb-arena');
        if (arenaRoot) {
            const wasSudden = arenaRoot.classList.contains('sudden-death');
            arenaRoot.classList.toggle('sudden-death', isSuddenDeath);
            if (isSuddenDeath && !wasSudden && bombCenterCore && !bombCenterCore.classList.contains('exploded-mode')) {
                flashCoreLabel('최후의 2인', 2000);
            }
        }

        ordered.forEach((user, index) => {
            const heartCount = (window.bombHearts && window.bombHearts[user.id] !== undefined)
                ? window.bombHearts[user.id]
                : bombMaxHearts;
            const isDead = isGameActive && heartCount <= 0;
            const pos = getArenaGeometry(index, ordered.length, heartCount, isGameActive);
            const prev = prevArenaCoords.get(user.id);

            if (isDead) {
                if (!burnedOutIds.has(user.id)) {
                    burnedOutIds.add(user.id);
                    if (prev && !prev.isDead) {
                        spawnBurningCorpse(user, prev, pos);
                    } else if (!eliminatedOrder.some(e => e.id === user.id)) {
                        eliminatedOrder.push({ id: user.id, name: user.name, color: user.color || '#FC944D' });
                    }
                }
                prevArenaCoords.set(user.id, { x: pos.x, y: pos.y, isDead: true });
                return;
            }

            const slot = document.createElement('div');
            slot.className = 'arena-player-slot';
            slot.dataset.playerId = user.id;
            slot.classList.add(`bubble-${pos.bubbleDir}`);

            const isMe = (user.id === socket.id);
            if (isMe) slot.classList.add('is-me');
            if (isGameActive && !suppressTurnReveal && window.currentBombTurnId === user.id) slot.classList.add('is-turn');
            if (isGameActive && heartCount === 1) slot.classList.add('is-low-hp');
            if (!suppressTurnReveal && justReceivedId === user.id) slot.classList.add('just-received');

            const heartsHtml = isGameActive ? getHeartsSvgHtml(heartCount, bombMaxHearts) : '';
            const userColor = user.color || '#FC944D';
            const moodEntry = activeKnockbackMoodMap[user.id];
            const mascotMood = (moodEntry && moodEntry.until > Date.now()) ? moodEntry.mood : 'normal';
            const mascotHtml = window.buildMascotSvg ? window.buildMascotSvg(userColor, user.costume || [], mascotMood) : '';

            const safeName = window.escapeHtml ? window.escapeHtml(user.name) : user.name;
            if (prev && (Math.abs(prev.x - pos.x) > 1 || Math.abs(prev.y - pos.y) > 1)) {
                slot.style.left = `${prev.x}px`;
                slot.style.top = `${prev.y}px`;
                requestAnimationFrame(() => {
                    slot.style.left = `${pos.x}px`;
                    slot.style.top = `${pos.y}px`;
                });
            } else {
                slot.style.left = `${pos.x}px`;
                slot.style.top = `${pos.y}px`;
            }

            prevArenaCoords.set(user.id, { x: pos.x, y: pos.y, isDead: false });

            slot.innerHTML = `
                <div class="pod-last-word"></div>
                <div class="arena-avatar-wrap">
                    <div class="pod-shockwave"></div>
                    <div class="arena-avatar">${mascotHtml}</div>
                </div>
                <div class="arena-player-name">
                    ${isMe ? '<span class="pod-me-tag">ME</span>' : ''}${safeName}
                </div>
                ${isGameActive ? `<div class="arena-hearts">${heartsHtml}</div>` : ''}
            `;
            arenaPlayers.appendChild(slot);
            refreshBubbleDOM(user.id);
        });

        renderEliminatedList();

        positionBombAtPlayer(suppressTurnReveal ? null : window.currentBombTurnId);
    };

    window.addEventListener('resize', () => {
        const playerUI = bombContainer ? bombContainer.querySelector('.bomb-player-ui') : null;
        if (playerUI && playerUI.style.display !== 'none') {
            window.renderBombUsers(window.roomPlayers);
        }
    });

    if (openSettingsBombBtn) {
        openSettingsBombBtn.addEventListener('click', () => {
            window.openSettingsModal('bomb', (settings) => {
                window.bombSelectedCategories = settings.selectedCategories;
                if (window.showToast) window.showToast('설정이 저장되었습니다.', 'success');
            });
        });
    }

    if (startGameBombBtn) {
        startGameBombBtn.addEventListener('click', () => {
            const hHearts = parseInt(document.getElementById('bomb-hearts')?.value || '3');
            const hSubMode = document.getElementById('bomb-sub-mode')?.value || 'random';
            const hTimerRange = document.getElementById('bomb-timer-range')?.value || 'medium';

            socket.emit('setup bomb game', {
                hearts: hHearts,
                subMode: hSubMode,
                timerRange: hTimerRange,
                selectedCategories: window.bombSelectedCategories || []
            });
        });
    }

    returnLobbyBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            if (window.gameType !== 'bomb') return;
            if (!localIsHost) return;
            socket.emit('return to lobby from bomb');
        });
    });

    if (bombWordInput) {
        // 복사/붙여넣기 및 우클릭 메뉴 원천 차단 (직접 타이핑 강제)
        bombWordInput.addEventListener('paste', (e) => {
            e.preventDefault();
            triggerDockErrorFeedback('직접 타이핑해야 합니다!');
        });
        bombWordInput.addEventListener('contextmenu', (e) => {
            e.preventDefault();
        });

        bombWordInput.addEventListener('keydown', (e) => {
            if (isCountingDownClient || isPassHoldClient) {
                e.preventDefault();
                return;
            }
            if (e.key === 'Enter' && isMyTurn) {
                e.preventDefault();
                const word = bombWordInput.value.trim();
                if (!word) return;

                socket.emit('submit bomb word', word);
                bombWordInput.value = '';
            }
        });

        function handleTypingEvent() {
            if (!isMyTurn) return;
            const rawVal = bombWordInput.value || '';
            const val = rawVal.trim();

            if (val && bombInputErrorBadge) {
                bombInputErrorBadge.classList.remove('show');
            }

            currentTypingState = rawVal ? { playerId: socket.id, text: rawVal } : null;
            if (rejectState && rejectState.playerId === socket.id) rejectState = null;
            refreshBubbleDOM(socket.id);

            const now = Date.now();
            if (!rawVal || now - lastTypingEmitTime >= 60) {
                lastTypingEmitTime = now;
                socket.emit('bomb typing', rawVal);
            }
        }

        bombWordInput.addEventListener('input', handleTypingEvent);
        bombWordInput.addEventListener('compositionupdate', handleTypingEvent);
        bombWordInput.addEventListener('compositionend', handleTypingEvent);
    }

    function updateCoreDisplay(passedWord, holderId) {
        if (bombCoreLabel) {
            bombCoreLabel.classList.remove('pass-normal', 'pass-fast', 'pass-critical');
            bombCoreLabel.textContent = '방금 통과한 단어';
        }
        if (bombCoreWord) {
            if (passedWord) {
                bombCoreWord.textContent = passedWord;
                bombCoreWord.classList.remove('empty');
                bombCoreWord.classList.toggle('is-long-word', passedWord.length >= 9);
            } else {
                bombCoreWord.textContent = '첫 단어 대기 중';
                bombCoreWord.classList.add('empty');
                bombCoreWord.classList.remove('is-long-word');
            }
        }
    }

    const MAX_RAIL_CHIPS = 9;

    function buildRailChip(word) {
        const chip = document.createElement('span');
        chip.className = 'used-word-chip';
        chip.textContent = word;
        return chip;
    }

    function markLatestChip() {
        if (!bombUsedWordsList) return;
        const chips = bombUsedWordsList.querySelectorAll('.used-word-chip');
        chips.forEach((c, i) => c.classList.toggle('latest', i === 0));
    }

    // 전체 재구성 (복구/초기화용, 애니메이션 없음)
    function updateBombTypeBadge(roundCount, isSuperBomb) {
        if (!bombTypeBadge) return;
        const totalPlayers = (window.roomPlayers || []).length;
        if (totalPlayers < 5) {
            bombTypeBadge.style.display = 'none';
            return;
        }
        bombTypeBadge.style.display = 'inline-flex';
        const curR = roundCount || 1;
        if (isSuperBomb) {
            bombTypeBadge.className = 'bomb-type-badge is-super';
            bombTypeBadge.textContent = '슈퍼 폭탄 라운드';
        } else {
            bombTypeBadge.className = 'bomb-type-badge';
            const rem = (curR >= 13) ? 0 : (3 - (curR % 3));
            bombTypeBadge.textContent = `슈퍼 폭탄까지 ${rem}R`;
        }
    }

    function renderUsedWordChips(words) {
        if (!bombUsedWordsList) return;
        bombUsedWordsList.innerHTML = '';
        const list = (words || []).slice(-MAX_RAIL_CHIPS).reverse();
        if (list.length === 0) {
            const emptySpan = document.createElement('span');
            emptySpan.className = 'used-word-empty';
            emptySpan.textContent = '아직 사용된 단어가 없습니다';
            bombUsedWordsList.appendChild(emptySpan);
            return;
        }
        list.forEach(w => bombUsedWordsList.appendChild(buildRailChip(w)));
        markLatestChip();
    }

    // 새 단어는 왼쪽에서 인입되어 기존 단어를 오른쪽으로 밀어냄
    function pushWordToRail(word) {
        if (!bombUsedWordsList) return;
        const empty = bombUsedWordsList.querySelector('.used-word-empty');
        if (empty) empty.remove();
        const chip = buildRailChip(word);
        chip.classList.add('slide-in');
        bombUsedWordsList.insertBefore(chip, bombUsedWordsList.firstChild);
        while (bombUsedWordsList.children.length > MAX_RAIL_CHIPS) {
            bombUsedWordsList.removeChild(bombUsedWordsList.lastChild);
        }
        markLatestChip();
    }

    function updateTurnInternal(turnId) {
        isMyTurn = (turnId === socket.id);
        const holder = (currentBombUsers || []).find(u => u.id === turnId);
        const holderName = holder ? holder.name : '플레이어';

        if (isCountingDownClient) {
            if (bombDockBox) bombDockBox.classList.remove('my-turn');
            if (bombTurnChip) {
                bombTurnChip.textContent = '준비';
                bombTurnChip.className = 'waiting';
            }
            if (bombWordInput) {
                bombWordInput.disabled = true;
                bombWordInput.value = '';
                bombWordInput.placeholder = '잠시 후 게임이 시작됩니다...';
            }
            return;
        }

        if (isPassHoldClient) {
            if (bombDockBox) bombDockBox.classList.remove('my-turn');
            if (bombTurnChip) {
                bombTurnChip.textContent = `${holderName} 차례`;
                bombTurnChip.className = 'waiting';
            }
            if (bombWordInput) {
                bombWordInput.disabled = true;
                bombWordInput.value = '';
                bombWordInput.placeholder = '폭탄이 넘어가는 중...';
            }
            return;
        }

        if (isMyTurn) {
            if (bombDockBox) bombDockBox.classList.add('my-turn');
            if (bombTurnChip) {
                bombTurnChip.textContent = '내 차례';
                bombTurnChip.className = 'my-turn';
            }
            if (bombWordInput) {
                bombWordInput.disabled = false;
                bombWordInput.value = '';
                bombWordInput.placeholder = '주제에 맞는 단어를 입력 후 Enter';
                bombWordInput.focus();
            }
        } else {
            if (bombDockBox) bombDockBox.classList.remove('my-turn');
            if (bombTurnChip) {
                bombTurnChip.textContent = `${holderName} 차례`;
                bombTurnChip.className = 'waiting';
            }
            if (bombWordInput) {
                bombWordInput.disabled = true;
                bombWordInput.value = '';
                bombWordInput.placeholder = `${holderName} 님이 단어를 입력하고 있습니다...`;
            }
        }
    }

    function applyBombPhaseVisual(phase) {
        if (phase === 'danger' || phase === 'fast' || phase === 'normal') {
            currentBombPhase = phase;
        }
        if (bombFloatingToken) {
            const classes = [];
            if (currentIsSuperBomb) classes.push('is-super');
            if (currentBombPhase === 'danger') classes.push('danger');
            else if (currentBombPhase === 'fast') classes.push('fast');
            bombFloatingToken.className = classes.join(' ');
        }
    }

    socket.on('bomb hearts updated', (data) => {
        window.bombHearts = data.hearts || {};
        bombMaxHearts = data.maxHearts || 3;
        const allAlive = Object.values(window.bombHearts).every(h => h > 0);
        if (allAlive && eliminatedOrder.length > 0) {
            eliminatedOrder.length = 0;
            burnedOutIds.clear();
            renderEliminatedList();
        }
        if (window.renderBombUsers) window.renderBombUsers(window.roomPlayers);
    });

    socket.on('bomb round started', (data) => {
        if (window.soundManager) window.soundManager.playBgm('bomb', 400);
        clearBombVictoryState();
        resetBombEffectClasses();
        if (typeof showContainer === 'function') showContainer('bomb-container');
        const setupArea = bombContainer.querySelector('.bomb-setup');
        const waitingArea = bombContainer.querySelector('.bomb-waiting');
        const playerUI = bombContainer.querySelector('.bomb-player-ui');

        if (setupArea) setupArea.style.display = 'none';
        if (waitingArea) waitingArea.style.display = 'none';
        if (playerUI) playerUI.style.display = 'flex';

        const sidebar = document.getElementById('right-sidebar');
        if (sidebar) sidebar.classList.add('bomb-game-active');

        if (data.hearts) window.bombHearts = data.hearts;
        if (data.maxHearts) bombMaxHearts = data.maxHearts;

        lastSenderId = null;
        activeBubbleEntry = null;
        usedWordsHistory = [];
        currentTypingState = null;
        rejectState = null;
        justReceivedId = data.currentTurnId;

        redThreshold = Math.floor(Math.random() * 4) + 4;
        fastThreshold = Math.floor(Math.random() * 5) + 10;

        currentIsSuperBomb = !!data.isSuperBomb;
        currentBombPhase = data.phase || 'normal';

        switchCoreMode('normal');
        if (bombExplosionFx) {
            bombExplosionFx.style.display = 'none';
            bombExplosionFx.classList.remove('boom');
        }
        if (bombFloatingToken) {
            bombFloatingToken.style.opacity = '1';
            bombFloatingToken.className = currentIsSuperBomb ? 'is-super' : '';
        }
        if (bombThemeValue) bombThemeValue.textContent = data.category || '--';
        updateBombTypeBadge(data.roundCount, currentIsSuperBomb);

        suppressTurnReveal = true;
        window.currentBombTurnId = data.currentTurnId;
        updateCoreDisplay(null, data.currentTurnId);

        if (data.isSuperIntro) {
            flashCoreLabel('슈퍼 폭탄 등장! (폭발 시 하트 -2)', 2000);
        } else if (document.getElementById('bomb-arena')?.classList.contains('sudden-death')) {
            flashCoreLabel('최후의 2인', 2000);
        }

        renderUsedWordChips([]);
        applyBombPhaseVisual(data.phase || 'normal');

        if (countdownLockTimer) {
            clearTimeout(countdownLockTimer);
            countdownLockTimer = null;
        }

        // 연출 종료 전까지 폭탄 대상(턴 강조, 폭탄 위치, 코어 보유자 이름)을 숨김
        isPassHoldClient = false;
        if (passHoldTimer) {
            clearTimeout(passHoldTimer);
            passHoldTimer = null;
        }
        justReceivedId = null;
        if (bombFloatingToken) {
            bombFloatingToken.style.transition = 'none';
            positionBombAtPlayer(null);
            bombFloatingToken.style.opacity = '0';
            void bombFloatingToken.offsetWidth;
            bombFloatingToken.style.transition = '';
        }

        const rDuration = data.rouletteDuration || 3600;
        const revealTarget = () => {
            isCountingDownClient = false;
            justReceivedId = data.currentTurnId;
            if (window.renderBombUsers) window.renderBombUsers(window.roomPlayers);
            updateTurnInternal(window.currentBombTurnId);
        };

        isCountingDownClient = true;
        if (window.renderBombUsers) window.renderBombUsers(window.roomPlayers);
        updateTurnInternal(data.currentTurnId);

        if (data.isSuperIntro) {
            // 슈퍼 폭탄 진입 라운드: 2초간 DANGER 브리핑(폭탄 숨김) 및 사이렌 효과음 재생
            if (window.soundManager && typeof window.soundManager.playSfx === 'function') {
                window.soundManager.playSfx('superBombSiren');
            }
            switchCoreMode('super-intro');
            countdownLockTimer = setTimeout(() => {
                switchCoreMode('normal');
                playLockOnMortarRoulette(data.currentTurnId, rDuration, revealTarget);
            }, 2000);
        } else {
            switchCoreMode('normal');
            playLockOnMortarRoulette(data.currentTurnId, rDuration, revealTarget);
        }
    });

    socket.on('bomb timer tick', (data) => {
        applyBombPhaseVisual(data && data.phase ? data.phase : 'normal');
    });

    socket.on('bomb typing update', (data) => {
        const { playerId, text } = data;
        currentTypingState = text ? { playerId, text } : null;
        if (rejectState && rejectState.playerId === playerId) {
            rejectState = null;
        }
        refreshBubbleDOM(playerId);
    });

    socket.on('bomb word rejected', (data) => {
        const { playerId, word, reason } = data;
        currentTypingState = null;
        rejectState = { playerId, word };
        refreshBubbleDOM(playerId);

        // 오답 거절 효과음 (따딱! 스냅 버저) 재생
        if (window.soundManager && typeof window.soundManager.playSfx === 'function') {
            window.soundManager.playSfx('bombWordReject');
        }

        const shortReason = reason === 'duplicate' ? '이미 사용된 단어!' : '주제에 없는 단어!';
        showCenterReject(shortReason);
        if (playerId === socket.id) {
            triggerDockErrorFeedback(shortReason);
        }

        setTimeout(() => {
            if (rejectState && rejectState.playerId === playerId && rejectState.word === word) {
                rejectState = null;
                refreshBubbleDOM(playerId);
            }
        }, 1200);
    });

    socket.on('bomb invalid word', (msg) => {
        // 클라이언트 단어 검증 오류 시 오답 효과음 재생
        if (window.soundManager && typeof window.soundManager.playSfx === 'function') {
            window.soundManager.playSfx('bombWordReject');
        }

        triggerDockErrorFeedback(msg);
        if (isMyTurn && bombWordInput) {
            bombWordInput.disabled = false;
            bombWordInput.value = '';
            bombWordInput.focus();
        }
    });

    socket.on('bomb word accepted', (data) => {
        const { word, senderId, senderName, reflect } = data;
        currentTypingState = null;
        rejectState = null;

        // 정답 통과 효과음 (크리스탈 벨 하모닉스) 재생
        if (window.soundManager && typeof window.soundManager.playSfx === 'function') {
            window.soundManager.playSfx('bombWordSuccess');
        }

        if (senderId) {
            activeBubbleEntry = { playerId: senderId, word: word };
            refreshAllBubbles();
        }

        if (word && !usedWordsHistory.includes(word)) {
            usedWordsHistory.push(word);
            pushWordToRail(word);
        }

        // 남은 시간에 비례하여 강화되는 3단계 패스 임팩트 실행
        triggerWordPassImpact(word, senderName);

    });

    socket.on('bomb turn changed', (data) => {
        const { nextTurnId, lastSenderId: senderId } = data;
        window.currentBombTurnId = nextTurnId;
        justReceivedId = nextTurnId;
        currentTypingState = null;

        // 서버가 전달한 패스 정지 시간 동안 폭탄 비행 속도를 맞추고 입력을 잠금
        const holdMs = data.holdMs || 0;
        if (passHoldTimer) {
            clearTimeout(passHoldTimer);
            passHoldTimer = null;
        }
        if (holdMs > 0) {
            isPassHoldClient = true;
            if (bombFloatingToken) {
                const ease = 'cubic-bezier(0.22, 1, 0.36, 1)';
                bombFloatingToken.style.transition = `left ${holdMs}ms ${ease}, top ${holdMs}ms ${ease}, opacity 0.2s ease`;
            }
            passHoldTimer = setTimeout(() => {
                passHoldTimer = null;
                isPassHoldClient = false;
                updateTurnInternal(window.currentBombTurnId);
            }, holdMs);
        } else {
            isPassHoldClient = false;
        }

        if (window.renderBombUsers) window.renderBombUsers(window.roomPlayers);
        updateTurnInternal(nextTurnId);
    });

    socket.on('bomb all words used', (data) => {
        // 1. 중앙 코어 긴급 단어 소진 경고
        if (bombCoreLabel) {
            bombCoreLabel.classList.remove('pass-normal', 'pass-fast', 'pass-critical');
            bombCoreLabel.classList.add('label-alert');
            bombCoreLabel.textContent = '비상 경고';
        }
        if (bombCoreWord) {
            bombCoreWord.classList.remove('empty');
            bombCoreWord.textContent = '모든 단어 소진!';
            bombCoreWord.style.color = '#ef4444';
            bombCoreWord.style.textShadow = '0 0 16px rgba(239, 68, 68, 0.8)';
        }

        // 2. 폭탄 구체 초고속 긴급 폭주(Danger) 모드
        if (bombFloatingToken) {
            bombFloatingToken.className = currentIsSuperBomb ? 'is-super danger' : 'danger';
        }

        // 3. 하단 입력창 즉각 잠금 및 DANGER 알림
        if (bombWordInput) {
            bombWordInput.disabled = true;
            bombWordInput.value = '';
            bombWordInput.placeholder = '모든 단어 소진! 곧 폭발합니다.';
        }
        const turnChip = document.getElementById('bomb-turn-chip');
        if (turnChip) {
            turnChip.className = 'waiting';
            turnChip.textContent = 'DANGER';
            turnChip.style.background = '#ef4444';
            turnChip.style.color = '#ffffff';
        }
    });

    socket.on('bomb exploded', (data) => {
        if (window.soundManager) window.soundManager.stopBgm(0);
        stopLockOnMortarRoulette();
        isPassHoldClient = false;
        if (passHoldTimer) {
            clearTimeout(passHoldTimer);
            passHoldTimer = null;
        }
        if (countdownLockTimer) {
            clearTimeout(countdownLockTimer);
            countdownLockTimer = null;
        }
        const { loserName, victimHearts, isGameOver, winner, stats, revealWord } = data;

        currentTypingState = null;
        rejectState = null;
        activeBubbleEntry = null;
        refreshAllBubbles();

        if (bombWordInput) {
            bombWordInput.disabled = true;
            bombWordInput.value = '';
            bombWordInput.placeholder = '폭탄이 터졌습니다!';
        }


        // 1. 폭발 사운드 재생
        if (window.soundManager && typeof window.soundManager.playSfx === 'function') {
            window.soundManager.playSfx('bombExplosion');
        }

        // 2. 아레나 전체 지진 흔들림
        const arenaEl = document.getElementById('bomb-arena');
        if (arenaEl) {
            arenaEl.classList.remove('screen-explosion-shake');
            void arenaEl.offsetWidth;
            arenaEl.classList.add('screen-explosion-shake');
            setTimeout(() => arenaEl.classList.remove('screen-explosion-shake'), 600);
        }

        // 3. 중앙 코어 폭발 충격파 링 발동
        if (bombCenterCore) {
            bombCenterCore.classList.remove('core-exploded-burst');
            void bombCenterCore.offsetWidth;
            bombCenterCore.classList.add('core-exploded-burst');
            setTimeout(() => bombCenterCore.classList.remove('core-exploded-burst'), 800);
        }

        // 4. 피해자 아바타 피격 넉백 & 진동 (+ 넉백/추락 표정 SVG 전환)
        if (data && data.loserId) {
            positionBombAtPlayer(data.loserId);
            const victimMood = (victimHearts <= 0) ? 'fall' : 'knockback';
            activeKnockbackMoodMap[data.loserId] = { mood: victimMood, until: Date.now() + 900 };

            const victimSlot = document.querySelector(`#bomb-arena-players .arena-player-slot[data-player-id="${data.loserId}"]`);
            if (victimSlot) {
                const avatarEl = victimSlot.querySelector('.arena-avatar');
                const victimUser = (window.roomPlayers || []).find(u => u.id === data.loserId);
                if (avatarEl && window.buildMascotSvg && victimUser) {
                    avatarEl.innerHTML = window.buildMascotSvg(victimUser.color || '#FC944D', victimUser.costume || [], victimMood);
                }

                victimSlot.classList.remove('slot-exploded');
                void victimSlot.offsetWidth;
                victimSlot.classList.add('slot-exploded');
                setTimeout(() => {
                    victimSlot.classList.remove('slot-exploded');
                    if (victimHearts > 0 && avatarEl && window.buildMascotSvg && victimUser) {
                        delete activeKnockbackMoodMap[data.loserId];
                        avatarEl.innerHTML = window.buildMascotSvg(victimUser.color || '#FC944D', victimUser.costume || [], 'normal');
                    }
                }, 850);
            }
        }

        // 5. 폭발 순간 플로팅 폭탄 숨김 (폭발 이미지 오버레이 없이 밀려남·추락 모션 유지)
        if (bombFloatingToken) bombFloatingToken.style.opacity = '0';

        switchCoreMode('exploded');
        if (bombExplodedBadge) {
            bombExplodedBadge.style.display = 'none';
        }
        if (bombResultMsg) {
            if (victimHearts <= 0) {
                bombResultMsg.style.display = 'block';
                bombResultMsg.textContent = `${loserName} 님 탈락`;
            } else {
                bombResultMsg.style.display = 'none';
                bombResultMsg.textContent = '';
            }
        }
        if (bombResultHintBox) {
            if (revealWord) {
                const safeReveal = window.escapeHtml ? window.escapeHtml(revealWord) : revealWord;
                bombResultHintBox.style.display = 'block';
                bombResultHintBox.innerHTML = `남아있던 단어: <strong>${safeReveal}</strong>`;
            } else if (victimHearts > 0) {
                bombResultHintBox.style.display = 'block';
                bombResultHintBox.innerHTML = '남은 단어: <strong>없음</strong>';
            } else {
                bombResultHintBox.style.display = 'none';
            }
        }

        if (isGameOver) {
            clearBombVictoryState();
            bombVictoryZoomTimer = setTimeout(() => {
                bombVictoryZoomTimer = null;
                playBombArenaVictory(winner);
            }, 2300);

            bombVictoryModalTimer = setTimeout(() => {
                bombVictoryModalTimer = null;
                const formattedStats = (stats || []).map(s => ({
                    id: s.id,
                    name: s.name,
                    color: s.color || '#FC944D',
                    costume: s.costume || [],
                    stat1: `${s.hearts}개`,
                    stat2: s.isAlive ? `생존 (${s.passCount || 0}회)` : (s.eliminatedRound && s.eliminatedRound !== 999 ? `${s.eliminatedRound}R 탈락 (${s.passCount || 0}회)` : `탈락 (${s.passCount || 0}회)`),
                    isWinner: winner && s.id === winner.id
                }));

                const winnerObj = winner ? {
                    id: winner.id,
                    name: winner.name,
                    color: winner.color || '#FC944D',
                    costume: winner.costume || [],
                    scoreText: '최종 생존 우승'
                } : null;

                window.showGameResultModal({
                    mode: 'bomb',
                    modeName: '폭탄 돌리기',
                    winner: winnerObj,
                    stat1Header: '남은 하트',
                    stat2Header: '생존 결과 (패스 성공)',
                    rules: [
                        '1위: 최종 하트 보유자 (생존 우승)',
                        '동점 시: 더 늦은 라운드까지 생존한 순',
                        '라운드 동일 시: 누적 폭탄 패스(성공) 턴 수 순'
                    ],
                    stats: formattedStats,
                    history: (data && data.history) || [],
                    onConfirm: () => {
                        clearBombVictoryState();
                        socket.emit('confirm result');
                        window.initBombUI(localIsHost);
                    }
                });
            }, 5800);
        }
    });

    socket.on('restore bomb state', (state) => {
        if (!state) return;
        clearBombVictoryState();
        if (window.soundManager) window.soundManager.playBgm('bomb', 400);
        if (typeof showContainer === 'function') showContainer('bomb-container');

        const setupArea = bombContainer.querySelector('.bomb-setup');
        const waitingArea = bombContainer.querySelector('.bomb-waiting');
        const playerUI = bombContainer.querySelector('.bomb-player-ui');

        if (setupArea) setupArea.style.display = 'none';
        if (waitingArea) waitingArea.style.display = 'none';
        if (playerUI) playerUI.style.display = 'flex';

        const sidebar = document.getElementById('right-sidebar');
        if (sidebar) sidebar.classList.add('bomb-game-active');

        window.bombHearts = state.hearts || {};
        bombMaxHearts = state.maxHearts || 3;
        window.currentBombTurnId = state.currentTurnId;
        lastSenderId = state.lastSenderId || null;
        usedWordsHistory = state.usedWords || [];
        activeBubbleEntry = (state.lastSenderId && state.lastPassedWord)
            ? { playerId: state.lastSenderId, word: state.lastPassedWord }
            : null;
        currentTypingState = null;
        rejectState = null;
        justReceivedId = null;
        isCountingDownClient = false;

        currentIsSuperBomb = !!state.isSuperBomb;
        currentBombPhase = state.phase || 'normal';
        if (bombThemeValue) bombThemeValue.textContent = state.category || '--';
        updateBombTypeBadge(state.roundCount, currentIsSuperBomb);
        updateCoreDisplay(state.lastPassedWord, state.currentTurnId);
        renderUsedWordChips(usedWordsHistory);
        applyBombPhaseVisual(state.phase || 'normal');

        if (window.renderBombUsers) window.renderBombUsers(window.roomPlayers);

        if (state.status === 'ROUND_OVER' && state.lastExplosionData) {
            if (bombFloatingToken) bombFloatingToken.style.opacity = '0';
            switchCoreMode('exploded');
            const exp = state.lastExplosionData;
            if (bombExplodedBadge) {
                bombExplodedBadge.style.display = 'none';
            }
            if (bombResultMsg) {
                if (exp.victimHearts <= 0) {
                    bombResultMsg.style.display = 'block';
                    bombResultMsg.textContent = `${exp.loserName} 님 탈락`;
                } else {
                    bombResultMsg.style.display = 'none';
                    bombResultMsg.textContent = '';
                }
            }
            if (bombResultHintBox) {
                if (exp.revealWord) {
                    const safeReveal = window.escapeHtml ? window.escapeHtml(exp.revealWord) : exp.revealWord;
                    bombResultHintBox.style.display = 'block';
                    bombResultHintBox.innerHTML = `남아있던 단어: <strong>${safeReveal}</strong>`;
                } else if (exp.victimHearts > 0) {
                    bombResultHintBox.style.display = 'block';
                    bombResultHintBox.innerHTML = '남은 단어: <strong>없음</strong>';
                } else {
                    bombResultHintBox.style.display = 'none';
                }
            }
            if (bombWordInput) bombWordInput.disabled = true;
        } else {
            switchCoreMode('normal');
            if (bombFloatingToken) bombFloatingToken.style.opacity = '1';
            updateTurnInternal(state.currentTurnId);
        }
    });

    function showSpeechBubble(playerId, text) {
        const playerUI = bombContainer.querySelector('.bomb-player-ui');
        if (!playerUI || playerUI.style.display === 'none') return;

        const slot = document.querySelector(`#bomb-arena-players .arena-player-slot[data-player-id="${playerId}"]`);
        if (!slot) return;

        const existing = slot.querySelector('.speech-bubble');
        if (existing) existing.remove();

        const bubble = document.createElement('div');
        bubble.className = 'speech-bubble';
        bubble.textContent = text.length > 20 ? text.slice(0, 20) + '…' : text;
        slot.appendChild(bubble);

        setTimeout(() => {
            bubble.style.opacity = '0';
            setTimeout(() => { if (bubble.parentNode) bubble.remove(); }, 400);
        }, 3000);
    }

    socket.on('chat message', (data) => {
        if (data.socketId) {
            showSpeechBubble(data.socketId, data.message);
        }
    });

    window.updateBombRoleUI = function (isHost) {
        localIsHost = isHost;
        const setupArea = bombContainer.querySelector('.bomb-setup');
        const waitingArea = bombContainer.querySelector('.bomb-waiting');
        const playerUI = bombContainer.querySelector('.bomb-player-ui');

        if (setupArea) setupArea.style.display = 'none';
        if (waitingArea) waitingArea.style.display = 'none';

        const isGamePlaying = playerUI && playerUI.style.display !== 'none';
        if (!isGamePlaying && window.gameType === 'bomb' && typeof window.returnToWaitingStage === 'function') {
            window.returnToWaitingStage();
        }
    };

    socket.on('game changed', (game) => {
        if (game !== 'bomb' && window.soundManager) {
            window.soundManager.stopBgm(450);
        }
        if (game === 'lobby') {
            window.bombHearts = null;
            window.currentBombTurnId = null;
            window.initBombUI(localIsHost);
        }
    });

    function updateBombLobbySettingsUI(settings) {
        const previewEl = document.getElementById('bomb-lobby-settings-preview');
        const hostPreviewEl = document.getElementById('bomb-host-settings-preview');
        if (!settings) return;


        let timerText = "보통 (25~45초)";
        if (settings.timerRange === 'short') timerText = "짧게 (15~30초)";
        else if (settings.timerRange === 'long') timerText = "길게 (40~65초)";

        const categoriesText = settings.selectedCategories && settings.selectedCategories.length > 0
            ? settings.selectedCategories.join(', ')
            : "전체 랜덤";

        const html = `
            <div class="lobby-settings-title" style="justify-content: center; font-size: 0.95rem; margin-bottom: 14px; color: #fdcb6e; font-weight: 800; border-bottom: 1px solid rgba(253,203,110,0.15); padding-bottom: 6px;">게임 설정</div>
            <div class="lobby-settings-grid">
                <div class="lobby-settings-item">
                    <span class="lobby-settings-label">시작 목숨</span>
                    <span class="lobby-settings-val"><span style="background: rgba(230, 126, 34, 0.12); border: 1px solid rgba(230, 126, 34, 0.3); color: #fdcb6e; padding: 2px 8px; border-radius: 6px; font-size: 0.8rem;">${settings.hearts}개</span></span>
                </div>
                <div class="lobby-settings-item">
                    <span class="lobby-settings-label">폭탄 시간</span>
                    <span class="lobby-settings-val"><span style="background: rgba(230, 126, 34, 0.12); border: 1px solid rgba(230, 126, 34, 0.3); color: #fdcb6e; padding: 2px 8px; border-radius: 6px; font-size: 0.8rem;">${timerText}</span></span>
                </div>
                <div class="lobby-settings-item" style="grid-column: span 2; text-align: center; margin-top: 4px;">
                    <span class="lobby-settings-label" style="margin-bottom: 4px;">선택 카테고리</span>
                    <span class="lobby-settings-val"><span style="background: rgba(230, 126, 34, 0.12); border: 1px solid rgba(230, 126, 34, 0.3); color: #fdcb6e; padding: 4px 12px; border-radius: 8px; font-size: 0.85rem; font-weight: bold; display: inline-block; max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${categoriesText}">${categoriesText}</span></span>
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
        if (data && data.bomb) {
            lastBombSettings = data.bomb;
            updateBombLobbySettingsUI(data.bomb);
        }
    });

})();
