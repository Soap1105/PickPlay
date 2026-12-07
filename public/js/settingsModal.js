// public/js/settingsModal.js
// public/js/settingsModal.js
// 게임 설정 통합 모달 컨트롤러

(function () {
    const modal = document.getElementById('settings-modal');
    const modalBody = document.getElementById('settings-modal-body');
    const modalTitle = document.getElementById('settings-modal-title');
    const modalSubtitle = document.getElementById('settings-modal-subtitle');
    const modalIcon = document.getElementById('settings-modal-game-icon');
    const confirmBtn = document.getElementById('settings-modal-confirm');
    const cancelBtn = document.getElementById('settings-modal-cancel');
    const closeBtn = document.getElementById('settings-modal-close');

    let currentGame = null; // 'bingo' | 'liar' | 'bomb'
    let onConfirmCallback = null;

    // ─── 모달 열기 ───────────────────────────────────────────────
    window.openSettingsModal = function (game, onConfirm) {
        currentGame = game;
        onConfirmCallback = onConfirm;

        renderModalContent(game);
        modal.style.display = 'flex';
        document.body.style.overflow = 'hidden';
    };

    // ─── 모달 닫기 ───────────────────────────────────────────────
    function closeModal() {
        modal.style.display = 'none';
        document.body.style.overflow = '';
        currentGame = null;
        onConfirmCallback = null;
    }

    cancelBtn.addEventListener('click', closeModal);
    closeBtn.addEventListener('click', closeModal);

    // ─── 확인(시작) ───────────────────────────────────────────────
    confirmBtn.addEventListener('click', () => {
        const settings = collectSettings(currentGame);
        if (settings === null) return; // 유효성 실패

        // 인-버튼 펠트 피드백
        const originalHtml = confirmBtn.innerHTML;
        confirmBtn.innerHTML = '<i class="fas fa-check"></i> 저장 완료!';
        confirmBtn.style.background = '#3CD070';

        setTimeout(() => {
            confirmBtn.innerHTML = originalHtml;
            confirmBtn.style.background = '';
            if (typeof onConfirmCallback === 'function') {
                onConfirmCallback(settings);
            }

            // 실시간 대기방 설정 동기화
            if (typeof socket !== 'undefined' && socket.emit) {
                socket.emit('update lobby settings', {
                    game: currentGame,
                    settings: settings
                });
            }
            closeModal();
        }, 300);
    });

    // ─── 게임별 설정값 수집 ───────────────────────────────────────
    function collectSettings(game) {
        if (game === 'bingo') {
            const winLines = parseInt(modalBody.querySelector('input[name="modal-win-lines"]:checked')?.value || '3');
            const turnOrder = modalBody.querySelector('input[name="modal-turn-order"]:checked')?.value
                || modalBody.querySelector('#modal-turn-order')?.value
                || 'host_first';
            const turnTimeLimit = parseInt(
                modalBody.querySelector('input[name="modal-turn-time"]:checked')?.value
                ?? modalBody.querySelector('#modal-turn-time')?.value
                ?? '15'
            );
            const topic = modalBody.querySelector('#modal-theme-topic').value.trim();
            const useEvents = modalBody.querySelector('#modal-bingo-use-events').checked;

            // hidden 필드에도 반영
            const hiddenTurnOrder = document.getElementById('turn-order-select');
            const hiddenTurnTime = document.getElementById('turn-time-limit');
            const hiddenTopic = document.getElementById('theme-topic-input');
            const hiddenWinLines = document.getElementById('win-lines-select');
            const hiddenEvents = document.getElementById('bingo-use-events');

            if (hiddenTurnOrder) hiddenTurnOrder.value = turnOrder;
            if (hiddenTurnTime) hiddenTurnTime.value = turnTimeLimit;
            if (hiddenTopic) hiddenTopic.value = topic;
            if (hiddenWinLines) hiddenWinLines.value = winLines;
            if (hiddenEvents) hiddenEvents.value = useEvents;

            return { winLines, turnOrder, turnTimeLimit, topic, useEvents };

        } else if (game === 'liar') {
            const winTarget = parseInt(modalBody.querySelector('input[name="modal-liar-win-target"]:checked')?.value || '3');
            const subMode = modalBody.querySelector('input[name="modal-liar-sub-mode"]:checked')?.value || 'classic';
            const descRounds = parseInt(modalBody.querySelector('input[name="modal-liar-desc-rounds"]:checked')?.value || '2');
            const turnOrderType = modalBody.querySelector('input[name="modal-liar-turn-order"]:checked')?.value || 'join_asc';
            const checkedCbs = modalBody.querySelectorAll('.modal-liar-cat-cb:checked');
            const selectedCategories = Array.from(checkedCbs).map(cb => cb.value);

            if (checkedCbs.length === 0 && modalBody.querySelectorAll('.modal-liar-cat-cb').length > 0) {
                if (window.showToast) window.showToast('최소 1개 이상의 카테고리를 선택해야 합니다!', 'warning');
                return null;
            }

            // hidden 필드에 반영
            const hiddenTarget = document.getElementById('win-target-select');
            const hiddenSubMode = document.getElementById('liar-sub-mode');
            const hiddenDescRounds = document.getElementById('liar-desc-rounds');
            const hiddenTurnOrderType = document.getElementById('liar-turn-order-type');
            if (hiddenTarget) hiddenTarget.value = winTarget;
            if (hiddenSubMode) hiddenSubMode.value = subMode;
            if (hiddenDescRounds) hiddenDescRounds.value = descRounds;
            if (hiddenTurnOrderType) hiddenTurnOrderType.value = turnOrderType;

            return { winTarget, subMode, descRounds, turnOrderType, selectedCategories };

        } else if (game === 'bomb') {
            const hearts = parseInt(modalBody.querySelector('input[name="modal-bomb-hearts"]:checked')?.value || '3');
            const timerRange = modalBody.querySelector('input[name="modal-bomb-timer-range"]:checked')?.value || 'medium';
            const checkedCbs = modalBody.querySelectorAll('.modal-bomb-cat-cb:checked');
            const selectedCategories = Array.from(checkedCbs).map(cb => cb.value);

            if (checkedCbs.length === 0 && modalBody.querySelectorAll('.modal-bomb-cat-cb').length > 0) {
                if (window.showToast) window.showToast('최소 1개 이상의 카테고리를 선택해야 합니다!', 'warning');
                return null;
            }

            // hidden 필드에 반영
            const hiddenHearts = document.getElementById('bomb-hearts');
            const hiddenRange = document.getElementById('bomb-timer-range');
            if (hiddenHearts) hiddenHearts.value = hearts;
            if (hiddenRange) hiddenRange.value = timerRange;

            return { hearts, timerRange, selectedCategories };
        }
        return {};
    }

    // ─── 게임별 모달 콘텐츠 렌더 ─────────────────────────────────
    function renderModalContent(game) {
        modalBody.innerHTML = '';

        const modalCard = modal ? modal.querySelector('.settings-modal-card') : null;
        if (modalCard) {
            modalCard.classList.remove('chalk-theme-bingo', 'interrogation-theme-liar', 'volcano-theme-bomb');
            if (game === 'bingo') modalCard.classList.add('chalk-theme-bingo');
            else if (game === 'liar') modalCard.classList.add('interrogation-theme-liar');
            else if (game === 'bomb') modalCard.classList.add('volcano-theme-bomb');
        }

        if (confirmBtn) {
            confirmBtn.textContent = '규칙 확정';
        }

        if (game === 'bingo') {
            const hWinLines = document.getElementById('win-lines-select')?.value || '3';
            const hTurnOrder = document.getElementById('turn-order-select')?.value || 'host_first';
            const hTurnTime = document.getElementById('turn-time-limit')?.value || '15';
            const hTopic = document.getElementById('theme-topic-input')?.value || '';
            const hUseEvents = document.getElementById('bingo-use-events')?.value === 'true';

            modalTitle.textContent = '빙고 게임 규칙';
            modalBody.innerHTML = `
                <div class="smodal-grid-2col">
                    <!-- 좌측 열: 승리 조건 & 진행 방식 -->
                    <div class="smodal-col">
                        <div class="smodal-section">
                            <label class="smodal-label"><span class="rule-step-badge">1</span> 승리 조건 (빙고 줄 수)</label>
                            <div class="smodal-radio-group smodal-grid-4col">
                                <label class="smodal-radio-card"><input type="radio" name="modal-win-lines" value="2" ${hWinLines === '2' ? 'checked' : ''}> <span>2줄</span></label>
                                <label class="smodal-radio-card"><input type="radio" name="modal-win-lines" value="3" ${hWinLines === '3' ? 'checked' : ''}> <span>3줄</span></label>
                                <label class="smodal-radio-card"><input type="radio" name="modal-win-lines" value="4" ${hWinLines === '4' ? 'checked' : ''}> <span>4줄</span></label>
                                <label class="smodal-radio-card"><input type="radio" name="modal-win-lines" value="5" ${hWinLines === '5' ? 'checked' : ''}> <span>5줄</span></label>
                            </div>
                        </div>
                        <div class="smodal-section">
                            <label class="smodal-label"><span class="rule-step-badge">2</span> 시작 순서</label>
                            <div class="smodal-radio-group smodal-grid-3col">
                                <label class="smodal-radio-card"><input type="radio" name="modal-turn-order" value="host_first" ${hTurnOrder === 'host_first' ? 'checked' : ''}> <span>방장 우선</span></label>
                                <label class="smodal-radio-card"><input type="radio" name="modal-turn-order" value="random" ${hTurnOrder === 'random' ? 'checked' : ''}> <span>랜덤</span></label>
                                <label class="smodal-radio-card"><input type="radio" name="modal-turn-order" value="join_asc" ${hTurnOrder === 'join_asc' ? 'checked' : ''}> <span>입장순</span></label>
                            </div>
                        </div>
                        <div class="smodal-section">
                            <label class="smodal-label"><span class="rule-step-badge">3</span> 턴 제한 시간</label>
                            <div class="smodal-radio-group smodal-grid-5col">
                                <label class="smodal-radio-card"><input type="radio" name="modal-turn-time" value="5" ${hTurnTime === '5' ? 'checked' : ''}> <span>5초</span></label>
                                <label class="smodal-radio-card"><input type="radio" name="modal-turn-time" value="10" ${hTurnTime === '10' ? 'checked' : ''}> <span>10초</span></label>
                                <label class="smodal-radio-card"><input type="radio" name="modal-turn-time" value="15" ${hTurnTime === '15' ? 'checked' : ''}> <span>15초</span></label>
                                <label class="smodal-radio-card"><input type="radio" name="modal-turn-time" value="20" ${hTurnTime === '20' ? 'checked' : ''}> <span>20초</span></label>
                                <label class="smodal-radio-card"><input type="radio" name="modal-turn-time" value="0" ${hTurnTime === '0' ? 'checked' : ''}> <span>무제한</span></label>
                            </div>
                        </div>
                    </div>

                    <!-- 우측 열: 빙고 주제 & 특수 룰 -->
                    <div class="smodal-col">
                        <div class="smodal-section">
                            <label class="smodal-label"><span class="rule-step-badge">4</span> 빙고 주제</label>
                            <input type="text" id="modal-theme-topic" class="smodal-input" placeholder="비워두면 자유 주제 (예: K-POP, 동물)" value="${hTopic}">
                            <div class="smodal-hint" style="margin-top:0.4rem;">원하는 키워드를 적으면 맞춤형 단어판을 생성합니다.</div>
                        </div>
                        <div class="smodal-section" style="margin-top: 1.2rem;">
                            <label class="smodal-label"><span class="rule-step-badge">5</span> 특수 룰</label>
                            <div class="smodal-toggle-card">
                                <div>
                                    <div class="event-title">이벤트 찬스 타일</div>
                                    <div class="event-desc">게임 도중 역전 찬스 타일 활성화</div>
                                </div>
                                <label class="smodal-toggle" style="margin:0;">
                                    <input type="checkbox" id="modal-bingo-use-events" ${hUseEvents ? 'checked' : ''}>
                                    <span class="smodal-toggle-slider"></span>
                                </label>
                            </div>
                        </div>
                    </div>
                </div>
            `;

        } else if (game === 'liar') {
            const hWinTarget = document.getElementById('win-target-select')?.value || '3';
            const hSubMode = document.getElementById('liar-sub-mode')?.value || 'classic';
            const hDescRounds = document.getElementById('liar-desc-rounds')?.value || '2';
            const rawTurnOrder = document.getElementById('liar-turn-order-type')?.value || 'join_asc';
            const hTurnOrderType = (rawTurnOrder === 'sequential') ? 'join_asc' : rawTurnOrder;

            modalTitle.textContent = '라이어 게임 규칙';
            modalBody.innerHTML = `
                <div class="smodal-grid-2col">
                    <!-- 좌측 열: 게임 방식 & 승리 조건 -->
                    <div class="smodal-col">
                        <div class="smodal-section">
                            <label class="smodal-label"><span class="rule-step-badge">1</span> 게임 모드</label>
                            <div class="smodal-radio-group smodal-grid-2col-cards">
                                <label class="smodal-radio-card"><input type="radio" name="modal-liar-sub-mode" value="classic" ${hSubMode === 'classic' ? 'checked' : ''}> <span>클래식</span></label>
                                <label class="smodal-radio-card"><input type="radio" name="modal-liar-sub-mode" value="word" ${hSubMode === 'word' ? 'checked' : ''}> <span>라이어 워드</span></label>
                            </div>
                            <p id="modal-liar-mode-desc" class="smodal-hint smodal-mode-desc">
                                ${hSubMode === 'word'
                    ? '라이어도 유사 단어를 받아 정체를 모른 채 시작합니다.'
                    : '라이어는 제시어를 모른 채 거짓말을 해야 합니다.'}
                            </p>
                        </div>
                        <div class="smodal-section">
                            <label class="smodal-label"><span class="rule-step-badge">2</span> 발언 순서</label>
                            <div class="smodal-radio-group smodal-grid-3col">
                                <label class="smodal-radio-card"><input type="radio" name="modal-liar-turn-order" value="join_asc" ${hTurnOrderType === 'join_asc' ? 'checked' : ''}> <span>입장순</span></label>
                                <label class="smodal-radio-card"><input type="radio" name="modal-liar-turn-order" value="random" ${hTurnOrderType === 'random' ? 'checked' : ''}> <span>랜덤</span></label>
                                <label class="smodal-radio-card"><input type="radio" name="modal-liar-turn-order" value="join_desc" ${hTurnOrderType === 'join_desc' ? 'checked' : ''}> <span>역순</span></label>
                            </div>
                        </div>
                        <div class="smodal-section">
                            <label class="smodal-label"><span class="rule-step-badge">3</span> 설명 횟수 <span class="smodal-hint">(턴당 20초)</span></label>
                            <div class="smodal-radio-group smodal-grid-2col-cards">
                                <label class="smodal-radio-card"><input type="radio" name="modal-liar-desc-rounds" value="1" ${hDescRounds === '1' ? 'checked' : ''}> <span>1바퀴</span></label>
                                <label class="smodal-radio-card"><input type="radio" name="modal-liar-desc-rounds" value="2" ${hDescRounds === '2' ? 'checked' : ''}> <span>2바퀴</span></label>
                            </div>
                        </div>
                        <div class="smodal-section">
                            <label class="smodal-label"><span class="rule-step-badge">4</span> 목표 승수</label>
                            <div class="smodal-radio-group smodal-grid-2col-cards">
                                <label class="smodal-radio-card"><input type="radio" name="modal-liar-win-target" value="2" ${hWinTarget === '2' ? 'checked' : ''}> <span>2승</span></label>
                                <label class="smodal-radio-card"><input type="radio" name="modal-liar-win-target" value="3" ${hWinTarget !== '2' ? 'checked' : ''}> <span>3승</span></label>
                            </div>
                        </div>
                    </div>

                    <!-- 우측 열: 제시어 카테고리 -->
                    <div class="smodal-col smodal-col-cat">
                        <div class="smodal-section smodal-cat-section">
                            <div class="smodal-cat-header">
                                <label class="smodal-label" style="margin:0;"><span class="rule-step-badge">5</span> 제시어 카테고리 <span id="liar-modal-cat-count" class="smodal-cat-count"></span></label>
                                <div class="smodal-cat-actions">
                                    <button type="button" id="liar-modal-all" class="smodal-small-btn smodal-btn-all">모두 선택</button>
                                    <button type="button" id="liar-modal-none" class="smodal-small-btn smodal-btn-none">모두 해제</button>
                                </div>
                            </div>
                            <div id="liar-modal-category-grid" class="smodal-check-grid smodal-cat-grid">
                                <span class="smodal-hint">카테고리를 불러오는 중...</span>
                            </div>
                        </div>
                    </div>
                </div>
            `;

            // 모드 변경 시 설명 문구 동적 반영
            const modeRadios = modalBody.querySelectorAll('input[name="modal-liar-sub-mode"]');
            const modeDesc = document.getElementById('modal-liar-mode-desc');
            if (modeRadios.length && modeDesc) {
                modeRadios.forEach(radio => {
                    radio.addEventListener('change', () => {
                        if (radio.value === 'word' && radio.checked) {
                            modeDesc.textContent = '라이어도 유사 단어를 받아 정체를 모른 채 시작합니다.';
                        } else if (radio.checked) {
                            modeDesc.textContent = '라이어는 제시어를 모른 채 거짓말을 해야 합니다.';
                        }
                    });
                });
            }
            // 카테고리 로드
            socket.emit('request liar categories');
            socket.once('liar categories', (cats) => {
                window.liarTotalCategoryCount = Array.isArray(cats) ? cats.length : 0;
                setupCategoryPicker({
                    gridId: 'liar-modal-category-grid',
                    countId: 'liar-modal-cat-count',
                    allBtnId: 'liar-modal-all',
                    noneBtnId: 'liar-modal-none',
                    cbClass: 'modal-liar-cat-cb',
                    cats,
                    prevSelected: window.liarSelectedCategories
                });
            });

        } else if (game === 'bomb') {
            const hHearts = document.getElementById('bomb-hearts')?.value || '3';
            const hTimerRange = document.getElementById('bomb-timer-range')?.value || 'medium';

            modalTitle.textContent = '폭탄 돌리기 규칙';
            modalBody.innerHTML = `
                <div class="smodal-grid-2col">
                    <!-- 좌측 열: 생존 & 폭탄 규칙 -->
                    <div class="smodal-col">
                        <div class="smodal-section">
                            <label class="smodal-label"><span class="rule-step-badge">1</span> 시작 목숨</label>
                            <div class="smodal-radio-group smodal-grid-3col">
                                <label class="smodal-radio-card"><input type="radio" name="modal-bomb-hearts" value="1" ${hHearts === '1' ? 'checked' : ''}> <span>1개</span></label>
                                <label class="smodal-radio-card"><input type="radio" name="modal-bomb-hearts" value="2" ${hHearts === '2' ? 'checked' : ''}> <span>2개</span></label>
                                <label class="smodal-radio-card"><input type="radio" name="modal-bomb-hearts" value="3" ${hHearts === '3' ? 'checked' : ''}> <span>3개</span></label>
                            </div>
                        </div>
                        <div class="smodal-section">
                            <label class="smodal-label"><span class="rule-step-badge">2</span> 폭탄 길이</label>
                            <div class="smodal-radio-group smodal-grid-3col">
                                <label class="smodal-radio-card"><input type="radio" name="modal-bomb-timer-range" value="short" ${hTimerRange === 'short' ? 'checked' : ''}> <span>짧게 (15~30초)</span></label>
                                <label class="smodal-radio-card"><input type="radio" name="modal-bomb-timer-range" value="medium" ${hTimerRange === 'medium' ? 'checked' : ''}> <span>보통 (25~45초)</span></label>
                                <label class="smodal-radio-card"><input type="radio" name="modal-bomb-timer-range" value="long" ${hTimerRange === 'long' ? 'checked' : ''}> <span>길게 (40~65초)</span></label>
                            </div>
                            <div class="smodal-hint" style="margin-top:0.45rem;">첫 라운드 기준이며 진행될수록 단축됩니다. (5인 이상: 3·6·9·12R 및 13R+ 슈퍼 폭탄)</div>
                        </div>
                    </div>

                    <!-- 우측 열: 제시어 카테고리 -->
                    <div class="smodal-col smodal-col-cat">
                        <div class="smodal-section smodal-cat-section">
                            <div class="smodal-cat-header">
                                <label class="smodal-label" style="margin:0;"><span class="rule-step-badge">3</span> 제시어 카테고리 <span id="bomb-modal-cat-count" class="smodal-cat-count"></span></label>
                                <div class="smodal-cat-actions">
                                    <button type="button" id="bomb-modal-all" class="smodal-small-btn smodal-btn-all">모두 선택</button>
                                    <button type="button" id="bomb-modal-none" class="smodal-small-btn smodal-btn-none">모두 해제</button>
                                </div>
                            </div>
                            <div id="bomb-modal-category-grid" class="smodal-check-grid smodal-cat-grid">
                                <span class="smodal-hint">카테고리를 불러오는 중...</span>
                            </div>
                        </div>
                    </div>
                </div>
            `;
            // 카테고리 로드
            socket.emit('request bomb categories');
            socket.once('bomb categories', (cats) => {
                setupCategoryPicker({
                    gridId: 'bomb-modal-category-grid',
                    countId: 'bomb-modal-cat-count',
                    allBtnId: 'bomb-modal-all',
                    noneBtnId: 'bomb-modal-none',
                    cbClass: 'modal-bomb-cat-cb',
                    cats,
                    prevSelected: window.bombSelectedCategories
                });
            });
        }
    }

    // 카테고리 목록 렌더링 + 선택 카운터 공통 헬퍼
    function setupCategoryPicker({ gridId, countId, allBtnId, noneBtnId, cbClass, cats, prevSelected }) {
        const grid = document.getElementById(gridId);
        if (!grid) return;

        grid.innerHTML = cats.map(cat => {
            const isChecked = prevSelected ? prevSelected.includes(cat) : true;
            return `
            <label class="smodal-check-label" title="${cat}">
                <input type="checkbox" class="${cbClass}" value="${cat}" ${isChecked ? 'checked' : ''}>
                <span>${cat}</span>
            </label>
        `;
        }).join('');

        const countEl = document.getElementById(countId);
        const updateCount = () => {
            if (!countEl) return;
            const total = grid.querySelectorAll(`.${cbClass}`).length;
            const checked = grid.querySelectorAll(`.${cbClass}:checked`).length;
            countEl.textContent = `${checked}/${total}`;
        };
        updateCount();
        grid.addEventListener('change', updateCount);

        const setAllChecked = (checked) => {
            grid.querySelectorAll(`.${cbClass}`).forEach(cb => { cb.checked = checked; });
            updateCount();
        };

        const allBtn = document.getElementById(allBtnId);
        const noneBtn = document.getElementById(noneBtnId);
        if (allBtn) allBtn.onclick = () => setAllChecked(true);
        if (noneBtn) noneBtn.onclick = () => setAllChecked(false);
    }
})();
