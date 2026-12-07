const { shuffleArray, sortTurnOrder, getSortedUserList, updateReadyStatus, isRateLimited, sanitizePlainText } = require('./utils');
const { checkBingoLines, broadcastBingoProgress, endGame, resolveFullBoardWinner } = require('./bingoHelpers');

// [Bug Fix #33] 이벤트 팝업(1.4초) 후 서버 타이머 시작 지연값 (클라이언트 동기화)
const EVENT_POPUP_DELAY_MS = 1600;

module.exports = (io, socket, gameRooms) => {

    function passTurn(room, roomId, delayMs = 0) {
        if (room.mode !== 'bingo') return;

        // [Bug Fix #31, #32] 턴 넘어갈 때 시간 왼곡 잔류 반드시 초기화
        // passTurn()이 직접 호출될 때 timeWarpRemaining이 남아있으면
        // 다음 플레이어의 단어 선택 시 시간 왼곡이 발동되는 버그 방지
        room.timeWarpRemaining = 0;

        // [유령의 장난] lockedWords 턴 카운트 차감
        if (room.lockedWords && Object.keys(room.lockedWords).length > 0) {
            for (const word of Object.keys(room.lockedWords)) {
                room.lockedWords[word]--;
                if (room.lockedWords[word] <= 0) {
                    delete room.lockedWords[word];
                }
            }
            io.to(roomId).emit('locked words updated', room.lockedWords);
        }

        let loopCount = 0;
        const maxLoops = 500; // 스킵 중첩으로 인한 무한 루프 탈출(Halt) 방지

        while (loopCount < maxLoops) {
            room.currentTurnIndex = (room.currentTurnIndex + 1) % room.turnOrder.length;
            const nextId = room.turnOrder[room.currentTurnIndex];

            if (!room.players[nextId]) { loopCount++; continue; }

            if (room.players[nextId].skipCount > 0) {
                room.players[nextId].skipCount -= 1;
                const skippedName = room.players[nextId].name;
                const remain = room.players[nextId].skipCount;

                                io.to(roomId).emit('update user list', getSortedUserList(room));
                loopCount++;
                continue;
            }

            io.to(roomId).emit('turn update', {
                currentTurnId: nextId,
                currentTurnName: room.players[nextId].name,
                turnTimeLimit: room.turnTimeLimit || 0,
                turnOrder: room.turnOrder || [],
                eventDelayMs: delayMs || 0,
                extraTurns: 0
            });
            // [Bug Fix #33] 이벤트 팝업 시간만큼 서버 타이머 지연 (클라이언트 동기화)
            // delayMs 대기 중 새로고침 시 stale nextId 방어: 실행 시점의 최신 턴 유저를 동적으로 참조
            if (delayMs > 0) {
                setTimeout(() => {
                    if (!gameRooms[roomId] || room.status !== 'PLAYING') return;
                    startTurnTimer(room, roomId);
                }, delayMs);
            } else {
                startTurnTimer(room, roomId);
            }
            return;
        }
    }

    function advanceTurnOrConsumeExtra(room, roomId, delayMs = 0) {
        if (room.mode !== 'bingo') return;
        if (room.timeWarpRemaining > 0) {
            room.timeWarpRemaining--;
            const activeId = room.turnOrder && room.turnOrder[room.currentTurnIndex];
            const currentPlayer = activeId ? room.players[activeId] : null;
            if (activeId && currentPlayer) {
                io.to(roomId).emit('time warp next');
                io.to(roomId).emit('turn update', {
                    currentTurnId: activeId,
                    currentTurnName: currentPlayer.name,
                    turnTimeLimit: room.turnTimeLimit || 0,
                    turnOrder: room.turnOrder || [],
                    eventDelayMs: delayMs || 0,
                    isTimeWarp: true,
                    extraTurns: room.timeWarpRemaining
                });
                if (delayMs > 0) {
                    setTimeout(() => {
                        if (!gameRooms[roomId] || room.status !== 'PLAYING') return;
                        startTurnTimer(room, roomId, activeId);
                    }, delayMs);
                } else {
                    startTurnTimer(room, roomId, activeId);
                }
                return;
            }
            room.timeWarpRemaining = 0;
        }
        passTurn(room, roomId, delayMs);
    }

    function startTurnTimer(room, roomId, targetPlayerId = null) {
        if (room.turnTimer) clearTimeout(room.turnTimer);

        // 현재 인덱스의 최신 유효 소켓 ID를 동적으로 추출 (새로고침으로 인한 소켓 ID 변경 완벽 대응)
        const currentId = (room.turnOrder && room.turnOrder[room.currentTurnIndex]) || targetPlayerId;
        if (!currentId) return;

        const player = room.players[currentId];
        // 1차 Null 안전 방어: 플레이어가 교체 중이거나 보드가 없으면 에러 없이 안전 탈출
        if (!player || !player.board) return;

        room.turnStartTime = Date.now();

        // 차례가 와도 누를 단어가 전혀 없다면 즉시 게임 종료
        const uncalledWords = player.board.filter(w => !room.calledNumbers.includes(w));
        if (uncalledWords.length === 0) {
            io.to(roomId).emit('system message', `⏰ ${player.name}님은 더 이상 선택할 단어가 없습니다. 빙고판 완료.`);
            endGame(io, room, roomId, resolveFullBoardWinner(room));
            return;
        }

        if (!room.turnTimeLimit || room.turnTimeLimit <= 0) return;

        room.turnTimer = setTimeout(() => {
            if (room.mode !== 'bingo' || room.status !== 'PLAYING') return;

            // 타이머 만료 시점의 실시간 활성 플레이어 동적 재조회
            const activeId = room.turnOrder && room.turnOrder[room.currentTurnIndex];
            if (!activeId) return;
            const activePlayer = room.players[activeId];

            // 2차 Null 안전 방어
            if (!activePlayer || !activePlayer.board) return;

            // Auto-select a word (유령의 장난으로 잠긴 단어는 자동 선택 후보에서 제외)
            const uncalled = activePlayer.board.filter(w => !room.calledNumbers.includes(w));
            const selectable = uncalled.filter(w => !room.lockedWords || room.lockedWords[w] === undefined);
            if (selectable.length > 0) {
                const randomWord = selectable[Math.floor(Math.random() * selectable.length)];
                room.calledNumbers.push(randomWord);
                io.to(roomId).emit('number called', randomWord);

                broadcastBingoProgress(io, room, roomId);

                // [Full Board Winner Check]
                let anyBoardFull = false;
                Object.values(room.players).forEach(p => { 
                    if (p.board && checkBingoLines(p.board, room.calledNumbers) === 12) anyBoardFull = true; 
                });
                const maxTurns = new Set(Object.values(room.players).map(p => p.board || []).flat()).size;
                if (anyBoardFull || room.calledNumbers.length >= maxTurns) {
                    endGame(io, room, roomId, resolveFullBoardWinner(room));
                    return;
                }

                advanceTurnOrConsumeExtra(room, roomId);
            } else if (uncalled.length > 0) {
                // 미호명 단어가 남아있지만 모두 유령에게 잠긴 상태면 잠긴 단어를 선택하지 않고 턴을 넘김
                advanceTurnOrConsumeExtra(room, roomId);
            } else {
                io.to(roomId).emit('system message', `⏰ ${activePlayer.name}님은 더 이상 선택할 단어가 없습니다. 빙고판 완료.`);
                endGame(io, room, roomId, resolveFullBoardWinner(room));
            }
        }, room.turnTimeLimit * 1000 + 500); // 0.5s buffer
    }

    function checkReadyAndStart(room, roomId) {
        const playerList = Object.values(room.players);
        const totalCount = playerList.length;
        const readyCount = playerList.filter(p => p.ready).length;

        updateReadyStatus(io, room, roomId);

        if (totalCount > 1 && readyCount === totalCount) {
            io.to(room.hostId).emit('all players ready');
        } else {
            // [Refinement] 전원 준비 상태가 아니면 비활성화 유도
            io.to(room.hostId).emit('not all players ready');
        }
    }

    // Classic game event (for backward compatibility before full UI swap)
    socket.on('start classic game', (data) => {
        // We removed classic mode in plan, so we will not include this block.
        socket.emit('action failed', '클래식 모드는 삭제되었습니다.');
    });

    socket.on('init theme mode', (data) => {
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];
        if (socket.id !== room.hostId || room.status !== 'WAITING') return;
        if (Object.keys(room.players).length < 2) {
            socket.emit('action failed', '빙고 게임은 최소 2명 이상이어야 시작할 수 있습니다.');
            return;
        }

        // [작업 3] 아직 결과 확인 중인 플레이어가 있는 경우 방장의 새 게임 생성 차단
        const unconfirmed = Object.values(room.players).filter(p => p.confirmedResult === false);
        if (unconfirmed.length > 0) {
            const names = unconfirmed.map(p => p.name).join(', ');
            socket.emit('action failed', `아직 결과 확인 중인 플레이어가 있습니다: ${names}`);
            return;
        }

        if (!data || typeof data !== 'object') return;
        room.status = 'INPUTTING';
        Object.values(room.players).forEach(p => { if (p) p.isCustomizing = false; });
        room.mode = 'bingo';
        const cleanTopic = sanitizePlainText(data.topic || '', 30);
        room.topic = cleanTopic;
        room.winLines = Math.min(12, Math.max(1, parseInt(data.winLines, 10) || 3));
        room.turnOrderOption = ['host_first', 'random', 'join_asc', 'join_desc'].includes(data.turnOrder) ? data.turnOrder : 'host_first';
        room.turnOrder = sortTurnOrder(room);
        room.turnTimeLimit = Math.min(60, Math.max(0, parseInt(data.turnTimeLimit, 10) || 0));
        room._bingoPassTurn = () => passTurn(room, roomId);
        room._bingoCheckReady = () => checkReadyAndStart(room, roomId);
        room.useEvents = data.useEvents !== undefined ? !!data.useEvents : true;
        room.calledNumbers = [];
        if (room.turnTimer) clearTimeout(room.turnTimer);
        room.turnTimer = null;
        if (room.blackholeTimer) {
            clearTimeout(room.blackholeTimer);
            room.blackholeTimer = null;
        }
        room.awaitingBlackholeTarget = false;
        if (room.eraserTimer) {
            clearTimeout(room.eraserTimer);
            room.eraserTimer = null;
        }
        room.awaitingEraserWord = false;
        room.lockedWords = {};
        room.timeWarpRemaining = 0;
        io.to(roomId).emit('locked words updated', {});

        const presetWords = Array.isArray(data.presetWords)
            ? data.presetWords.map(w => sanitizePlainText(w, 20)).filter(Boolean).slice(0, 60)
            : [];
        Object.values(room.players).forEach(p => {
            p.confirmedResult = true;
            p.ready = false;
            p.usedEventCount = 0;
            p.skipCount = 0;
            io.to(p.id).emit('setup theme input', {
                topic: cleanTopic,
                winLines: room.winLines,
                useEvents: room.useEvents, // [수정] 이벤트 모드 설정값 누락 해결
                presetWords: presetWords
            });
        });
        io.to(roomId).emit('update user list', getSortedUserList(room));
        updateReadyStatus(io, room, roomId);
    });

    socket.on('submit theme board', (data) => {
        if (isRateLimited(socket, 'submit_theme_board', 300)) return;
        if (!data || typeof data !== 'object' || !Array.isArray(data.board) || data.board.length !== 25) return;
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];
        if (room.status !== 'INPUTTING') return;

        if (room.players[socket.id]) {
            const cleanBoard = data.board.map(w => sanitizePlainText(w, 20));
            if (cleanBoard.some(w => !w)) {
                socket.emit('action failed', '빈 칸 없이 25개 단어를 모두 입력해야 합니다.');
                return;
            }
            room.players[socket.id].board = cleanBoard;
            room.players[socket.id].ready = true;
            io.to(roomId).emit('update user list', getSortedUserList(room));
            updateReadyStatus(io, room, roomId);
        }
        checkReadyAndStart(room, roomId);
    });

    // 게임 시작 팝업 애니메이션 지속 시간 (클라이언트와 동기화)
    // bingo.js: popupActive = true → setTimeout 3000ms → false → setTimeout 500ms → processTurnUpdate
    const FIRST_TURN_POPUP_DELAY_MS = 4650;

    socket.on('host manual start bingo', () => {
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];
        if (socket.id !== room.hostId || room.status !== 'INPUTTING') return;

        const playerList = Object.values(room.players);
        if (playerList.every(p => p.ready)) {
            room.status = 'PLAYING';
            room.gameStarted = true;
            io.to(roomId).emit('game status update', { started: true });

            if (!Array.isArray(room.turnOrder) || room.turnOrder.length === 0) {
                room.turnOrder = sortTurnOrder(room);
            } else {
                room.turnOrder = room.turnOrder.filter(id => room.players[id]);
            }
            room.currentTurnIndex = 0;

            room.turnOrder.forEach(socketId => {
                if (room.players[socketId]) {
                    io.to(socketId).emit('start theme game', {
                        board: room.players[socketId].board,
                        winLines: room.winLines,
                        turnOrder: room.turnOrder || []
                    });
                }
            });

            io.to(roomId).emit('update user list', getSortedUserList(room));

            const firstPlayerId = room.turnOrder[0];
            io.to(roomId).emit('turn update', {
                currentTurnId: firstPlayerId,
                currentTurnName: room.players[firstPlayerId].name,
                turnTimeLimit: room.turnTimeLimit || 0,
                turnOrder: room.turnOrder || []
            });

            // 첫 턴만 팝업 지속 시간만큼 타이머 시작을 지연시킵니다.
            // 클라이언트의 '게임 시작!' 팝업이 끝난 직후(3.5초) 서버 자동 체크 타이머가 동작하도록 동기화합니다.
            if (room.turnTimeLimit > 0) {
                setTimeout(() => {
                    // 딜레이 도중 방이 사라지거나 게임이 종료됐을 경우 방어
                    if (!gameRooms[roomId] || room.status !== 'PLAYING') return;
                    startTurnTimer(room, roomId);
                }, FIRST_TURN_POPUP_DELAY_MS);
            } else {
                startTurnTimer(room, roomId);
            }

            broadcastBingoProgress(io, room, roomId);
        }
    });

    socket.on('cancel ready', () => {
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];
        if (room.players[socket.id]) {
            room.players[socket.id].ready = false;
            io.to(roomId).emit('update user list', getSortedUserList(room));
            checkReadyAndStart(room, roomId);
        }
    });

    socket.on('theme word selected', (data) => {
        if (isRateLimited(socket, 'theme_word_selected', 150)) return;
        if (!data || typeof data.word !== 'string') return;
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];

        if (!room || room.status !== 'PLAYING' || room.mode !== 'bingo') return;
        const currentTurnId = room.turnOrder[room.currentTurnIndex];
        if (socket.id !== currentTurnId) return;

        const player = room.players[socket.id];
        if (!player || !Array.isArray(player.board) || !player.board.includes(data.word)) {
            socket.emit('action failed', '본인의 빙고판에 있는 단어만 선택할 수 있습니다.');
            return;
        }

        // [버그 방지] 통신 지연이나 더블 클릭으로 인한 중복 단어 방어
        if (room.calledNumbers.includes(data.word)) {
            socket.emit('action failed', '이미 선택된 단어입니다.');
            return;
        }

        // [유령의 장난] 잠긴 단어 선택 차단
        if (room.lockedWords && room.lockedWords[data.word] !== undefined) {
            socket.emit('action failed', `'${data.word}'은(는) 유령에게 잠겨있습니다! (${room.lockedWords[data.word]}턴 후 해제)`);
            return;
        }

        room.calledNumbers.push(data.word);
        io.to(roomId).emit('number called', data.word);

        if (room.turnTimer) clearTimeout(room.turnTimer);
        broadcastBingoProgress(io, room, roomId);

        // [Full Board Winner Check]
        let anyBoardFull = false;
        Object.values(room.players).forEach(p => { if (checkBingoLines(p.board, room.calledNumbers) === 12) anyBoardFull = true; });
        const maxTurns = new Set(Object.values(room.players).map(p => p.board).flat()).size;
        if (anyBoardFull || room.calledNumbers.length >= maxTurns) {
            endGame(io, room, roomId, resolveFullBoardWinner(room));
            return;
        }

        // [시간 왜곡] 추가 턴 여부에 따라 현재 턴 유지 또는 다음 플레이어로 전환
        advanceTurnOrConsumeExtra(room, roomId);
    });

    socket.on('trigger event', (data) => {
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];

        if (room.status !== 'PLAYING' || room.mode !== 'bingo') return;
        if (!room.useEvents) return; // [수정] 이벤트 모드가 꺼져있으면 실행 불가
        if (room.awaitingEraserWord || room.awaitingBlackholeTarget) return;
        if (socket.id !== room.turnOrder[room.currentTurnIndex]) return;

        const player = room.players[socket.id];
        const currentBingos = checkBingoLines(player.board, room.calledNumbers);
        const maxEvents = Math.max(0, room.winLines - 1);

        if (Math.min(currentBingos, maxEvents) <= player.usedEventCount) {
            socket.emit('action failed', '이벤트를 사용할 수 있는 빙고 횟수가 부족합니다!');
            return;
        }

        const eventType = Math.floor(Math.random() * 4);

        if (room.turnTimer) {
            clearTimeout(room.turnTimer);
            room.turnTimer = null;
        }

        player.usedEventCount++;
        io.to(roomId).emit('update user list', getSortedUserList(room));

        const playerName = player.name;

        if (eventType === 0) {
            // 자리 바꾸기: 발동자 제외 상대 플레이어 판 셔플
            io.to(roomId).emit('event happened', {
                type: 'shuffle', icon: '', title: '자리 바꾸기',
                msg: '상대 빙고판 셔플',
                actorId: socket.id,
                actorName: playerName
            });

            Object.keys(room.players).forEach(pId => {
                if (pId === socket.id) return; // 발동자 본인은 제외
                const newBoard = shuffleArray([...room.players[pId].board]);
                room.players[pId].board = newBoard;
                io.to(pId).emit('update board', newBoard);
            });

            io.to(roomId).emit('update user list', getSortedUserList(room));
            if (room.turnTimer) clearTimeout(room.turnTimer);
            broadcastBingoProgress(io, room, roomId);
            advanceTurnOrConsumeExtra(room, roomId, 3800);

        } else if (eventType === 1) {
            // 야간자율학습: 기존 남은 턴을 소비하지 않고 추가 턴 +1 누적
            room.timeWarpRemaining = (room.timeWarpRemaining || 0) + 1;
            const totalExtra = room.timeWarpRemaining;
            if (room.turnTimer) clearTimeout(room.turnTimer);
            io.to(roomId).emit('event happened', {
                type: 'time-warp', icon: '', title: '야간자율학습',
                msg: totalExtra > 1 ? `추가 턴 +${totalExtra}` : '추가 턴 +1',
                actorId: socket.id,
                actorName: playerName,
                extraTurns: totalExtra
            });
            // 클라이언트 타이머 리셋을 위해 turn update emit (턴은 현재 플레이어 유지)
            io.to(roomId).emit('turn update', {
                currentTurnId: socket.id,
                currentTurnName: playerName,
                turnTimeLimit: room.turnTimeLimit || 0,
                turnOrder: room.turnOrder || [],
                eventDelayMs: 2200,
                extraTurns: totalExtra
            });
            // 문구 연출(2.2초) 종료 후 서버 타이머 시작
            if (room.turnTimeLimit > 0) {
                setTimeout(() => {
                    if (!gameRooms[roomId] || room.status !== 'PLAYING') return;
                    startTurnTimer(room, roomId, socket.id);
                }, 2200);
            } else {
                startTurnTimer(room, roomId, socket.id);
            }

        } else if (eventType === 2) {
            // 결석 처리: 발동자가 직접 타깃 선택 (자기 자신 제외)
            const candidateIds = Object.keys(room.players).filter(id => id !== socket.id);

            if (candidateIds.length === 0) {
                io.to(roomId).emit('event happened', {
                    type: 'none', icon: '', title: '결석 처리 실패', msg: '지목할 대상 없음'
                });
                advanceTurnOrConsumeExtra(room, roomId, EVENT_POPUP_DELAY_MS);
            } else {
                const candidates = candidateIds.map(id => ({ id, name: room.players[id].name }));
                room.awaitingBlackholeTarget = true;
                if (room.turnTimer) {
                    clearTimeout(room.turnTimer);
                    room.turnTimer = null;
                }

                // 1단계: 전원에게 이벤트 선노출
                io.to(roomId).emit('absence checking', { actorId: socket.id, actorName: playerName });

                // 2단계: 1.4초 후 전원에게 학급 출석부 모달 오픈 + 10초 타임아웃 시작
                setTimeout(() => {
                    if (!gameRooms[roomId] || !room.awaitingBlackholeTarget || room.status !== 'PLAYING') return;
                    room.blackholeTimer = setTimeout(() => {
                        if (!gameRooms[roomId] || !room.awaitingBlackholeTarget || room.status !== 'PLAYING') return;
                        room.awaitingBlackholeTarget = false;

                        const aliveCandidates = candidateIds.filter(id => room.players[id]);
                        if (aliveCandidates.length === 0) {
                            advanceTurnOrConsumeExtra(room, roomId, EVENT_POPUP_DELAY_MS);
                            return;
                        }
                        const randomId = aliveCandidates[Math.floor(Math.random() * aliveCandidates.length)];
                        const targetName = room.players[randomId].name;
                        room.players[randomId].skipCount += 1;

                        io.to(roomId).emit('update user list', getSortedUserList(room));
                        io.to(roomId).emit('blackhole target confirmed', { targetId: randomId, targetName, timedOut: true });
                        setTimeout(() => {
                            if (!gameRooms[roomId] || room.status !== 'PLAYING') return;
                            io.to(roomId).emit('event happened', {
                                type: 'bomb', icon: '', title: '결석 처리',
                                msg: `${targetName} 다음 턴 결석`,
                                targetId: randomId,
                                targetName,
                                actorName: playerName
                            });
                            advanceTurnOrConsumeExtra(room, roomId, 3200);
                        }, 550);
                    }, 10000);

                    io.to(roomId).emit('select skip target', {
                        candidates,
                        actorId: socket.id,
                        actorName: playerName
                    });
                }, 1400);
            }

        } else {
            // 칠판 지우개: 먼저 이벤트 알림 노출 후, 내 빙고판의 잠기지 않은 모든 단어 중 1개 선택(10초)
            const availableWords = (player.board || []).filter(
                w => !(room.lockedWords && room.lockedWords[w] !== undefined)
            );
            if (availableWords.length > 0) {
                room.awaitingEraserWord = true;
                if (room.turnTimer) {
                    clearTimeout(room.turnTimer);
                    room.turnTimer = null;
                }

                const applyEraserWord = (targetWord, timedOut = false) => {
                    const idx = room.calledNumbers.indexOf(targetWord);
                    const wasCalled = idx !== -1;
                    if (wasCalled) room.calledNumbers.splice(idx, 1);

                    if (!room.lockedWords) room.lockedWords = {};
                    const activeCount = Math.max(1, (room.turnOrder || []).filter(id => room.players[id] && !room.players[id].isEliminated).length);
                    room.lockedWords[targetWord] = activeCount * 2 + 1;

                    io.to(roomId).emit('event happened', {
                        type: 'eraser',
                        icon: '',
                        title: '칠판 지우개',
                        msg: '단어 1개 2바퀴 잠금',
                        targetWord,
                        actorId: socket.id,
                        actorName: playerName,
                        wasCalled,
                        timedOut
                    });
                    io.to(roomId).emit('locked words updated', room.lockedWords);
                    if (wasCalled) {
                        io.to(roomId).emit('server called numbers', room.calledNumbers);
                        broadcastBingoProgress(io, room, roomId);
                    }
                    advanceTurnOrConsumeExtra(room, roomId, wasCalled ? 3400 : 2700);
                };

                // 1단계: 전원에게 이벤트 발동 알림 먼저 표시 (턴 타이머 정지)
                io.to(roomId).emit('eraser picking', { actorId: socket.id, actorName: playerName });

                // 2단계: 1.4초 후 발동자에게 단어 선택권 부여 + 10초 제한시간 시작
                setTimeout(() => {
                    if (!gameRooms[roomId] || !room.awaitingEraserWord || room.status !== 'PLAYING') return;
                    room.eraserTimer = setTimeout(() => {
                        if (!gameRooms[roomId] || !room.awaitingEraserWord || room.status !== 'PLAYING') return;
                        room.awaitingEraserWord = false;
                        const remainWords = (player.board || []).filter(
                            w => !(room.lockedWords && room.lockedWords[w] !== undefined)
                        );
                        if (remainWords.length > 0) {
                            const randomWord = remainWords[Math.floor(Math.random() * remainWords.length)];
                            applyEraserWord(randomWord, true);
                        } else {
                            advanceTurnOrConsumeExtra(room, roomId, EVENT_POPUP_DELAY_MS);
                        }
                    }, 10000);

                    io.to(socket.id).emit('select erase word', { words: availableWords, durationMs: 10000 });
                }, 1400);
            } else {
                io.to(roomId).emit('event happened', { type: 'none', icon: '', title: '칠판 지우개 실패', msg: '지울 단어 없음' });
                advanceTurnOrConsumeExtra(room, roomId, EVENT_POPUP_DELAY_MS);
            }
        }
    });

    socket.on('erase word selected', (data) => {
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];

        if (!room || room.status !== 'PLAYING' || room.mode !== 'bingo') return;
        if (!room.awaitingEraserWord) return;
        if (socket.id !== room.turnOrder[room.currentTurnIndex]) return;

        const player = room.players[socket.id];
        const targetWord = data && typeof data.word === 'string' ? data.word : '';
        if (!targetWord || !player || !(player.board || []).includes(targetWord) || (room.lockedWords && room.lockedWords[targetWord] !== undefined)) {
            socket.emit('action failed', '지울 수 있는 단어가 아닙니다.');
            return;
        }

        if (room.eraserTimer) {
            clearTimeout(room.eraserTimer);
            room.eraserTimer = null;
        }
        room.awaitingEraserWord = false;

        const idx = room.calledNumbers.indexOf(targetWord);
        const wasCalled = idx !== -1;
        if (wasCalled) room.calledNumbers.splice(idx, 1);

        if (!room.lockedWords) room.lockedWords = {};
        const activeCount = Math.max(1, (room.turnOrder || []).filter(id => room.players[id] && !room.players[id].isEliminated).length);
        room.lockedWords[targetWord] = activeCount * 2 + 1;

        io.to(roomId).emit('event happened', {
            type: 'eraser',
            icon: '',
            title: '칠판 지우개',
            msg: '단어 1개 2바퀴 잠금',
            targetWord,
            actorId: socket.id,
            actorName: player.name,
            wasCalled,
            timedOut: false
        });
        io.to(roomId).emit('locked words updated', room.lockedWords);
        if (wasCalled) {
            io.to(roomId).emit('server called numbers', room.calledNumbers);
            broadcastBingoProgress(io, room, roomId);
        }
        advanceTurnOrConsumeExtra(room, roomId, wasCalled ? 3400 : 2700);
    });

    socket.on('skip target selected', (data) => {
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];

        if (!room || room.status !== 'PLAYING' || room.mode !== 'bingo') return;
        if (!room.awaitingBlackholeTarget) return; // 이미 처리됨(타임아웃 등) 방어
        if (socket.id !== room.turnOrder[room.currentTurnIndex]) return; // 발동자만 처리

        const targetId = data.targetId;
        if (!room.players[targetId] || targetId === socket.id) {
            socket.emit('action failed', '유효하지 않은 타깃입니다.');
            return;
        }

        // 타임아웃 취소
        if (room.blackholeTimer) {
            clearTimeout(room.blackholeTimer);
            room.blackholeTimer = null;
        }
        room.awaitingBlackholeTarget = false;

        const senderName = room.players[socket.id].name;
        const targetName = room.players[targetId].name;
        room.players[targetId].skipCount += 1;

        io.to(roomId).emit('update user list', getSortedUserList(room));
        io.to(roomId).emit('blackhole target confirmed', { targetId, targetName, timedOut: false });
        setTimeout(() => {
            if (!gameRooms[roomId] || room.status !== 'PLAYING') return;
            io.to(roomId).emit('event happened', {
                type: 'bomb', icon: '', title: '결석 처리',
                msg: `${targetName} 다음 턴 결석`,
                targetId,
                targetName,
                actorName: senderName
            });
            advanceTurnOrConsumeExtra(room, roomId, 3200);
        }, 550);
    });

    socket.on('bingo declared', () => {
        if (isRateLimited(socket, 'bingo_declared', 300)) return;
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];
        if (!room || room.status !== 'PLAYING' || room.mode !== 'bingo') return;
        if (!room.players[socket.id]) return;

        if (room.players[socket.id].skipCount > 0) {
            socket.emit('action failed', '결석 상태에서는 빙고를 선언할 수 없습니다.');
            return;
        }

        const playerBoard = room.players[socket.id].board;
        if (checkBingoLines(playerBoard, room.calledNumbers) >= room.winLines) {
            endGame(io, room, roomId, room.players[socket.id].name);
        } else {
            socket.emit('action failed', `아직 ${room.winLines}줄 빙고가 아닙니다!`);
        }
    });

    socket.on('cancel theme generation', () => {
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];
        if (socket.id !== room.hostId) return;
        const themeController = require('../controllers/themeController');
        themeController.cancelRoomGeneration(roomId);
        io.to(roomId).emit('theme progress', { percent: 0, step: '취소됨', canceled: true });
    });
};

/**
 * 빙고 게임 진행/입력 중 플레이어 중도 이탈 시 턴/타이머/이벤트 락을 안전하게 복구한다.
 */
function handleBingoPlayerDisconnect(io, gameRooms, roomId, leavingSocketId) {
    const room = gameRooms[roomId];
    if (!room || room.mode !== 'bingo') return;

    if (room.status === 'INPUTTING') {
        if (typeof room._bingoCheckReady === 'function') {
            room._bingoCheckReady();
        } else {
            updateReadyStatus(io, room, roomId);
        }
        return;
    }

    if (room.status !== 'PLAYING') return;

    const order = room.turnOrder || [];
    const leavingIndex = order.indexOf(leavingSocketId);
    const wasCurrentTurn = leavingIndex !== -1 && leavingIndex === (room.currentTurnIndex || 0);

    room.turnOrder = order.filter(id => id !== leavingSocketId);

    if (room.turnOrder.length === 0) {
        if (room.turnTimer) { clearTimeout(room.turnTimer); room.turnTimer = null; }
        if (room.blackholeTimer) { clearTimeout(room.blackholeTimer); room.blackholeTimer = null; }
        if (room.eraserTimer) { clearTimeout(room.eraserTimer); room.eraserTimer = null; }
        room.awaitingBlackholeTarget = false;
        room.awaitingEraserWord = false;
        room.timeWarpRemaining = 0;
        return;
    }

    // 이탈자 위치에 따라 currentTurnIndex 보정 (다음 사람 턴 스킵 및 OOB 방지)
    if (leavingIndex !== -1 && leavingIndex <= (room.currentTurnIndex || 0)) {
        room.currentTurnIndex = (room.currentTurnIndex || 0) - 1;
    }
    if (room.currentTurnIndex >= room.turnOrder.length) {
        room.currentTurnIndex = room.turnOrder.length - 1;
    }

    if (wasCurrentTurn) {
        if (room.turnTimer) { clearTimeout(room.turnTimer); room.turnTimer = null; }
        if (room.blackholeTimer) { clearTimeout(room.blackholeTimer); room.blackholeTimer = null; }
        if (room.eraserTimer) { clearTimeout(room.eraserTimer); room.eraserTimer = null; }
        room.awaitingBlackholeTarget = false;
        room.awaitingEraserWord = false;
        room.timeWarpRemaining = 0;

        if (typeof room._bingoPassTurn === 'function') {
            room._bingoPassTurn();
        } else {
            room.currentTurnIndex = ((room.currentTurnIndex || 0) + 1) % room.turnOrder.length;
            const nextId = room.turnOrder[room.currentTurnIndex];
            if (nextId && room.players[nextId]) {
                io.to(roomId).emit('turn update', {
                    currentTurnId: nextId,
                    currentTurnName: room.players[nextId].name,
                    turnTimeLimit: room.turnTimeLimit || 0,
                    turnOrder: room.turnOrder,
                    eventDelayMs: 0,
                    extraTurns: 0
                });
            }
        }
    }

    broadcastBingoProgress(io, room, roomId);
}

/**
 * 빙고 방의 진행 타이머 및 이벤트 대기 상태를 일괄 초기화한다.
 */
function clearBingoTimers(room) {
    if (!room) return;
    if (room.numberInterval) { clearInterval(room.numberInterval); room.numberInterval = null; }
    if (room.turnTimer) { clearTimeout(room.turnTimer); room.turnTimer = null; }
    if (room.blackholeTimer) { clearTimeout(room.blackholeTimer); room.blackholeTimer = null; }
    if (room.eraserTimer) { clearTimeout(room.eraserTimer); room.eraserTimer = null; }
    room.awaitingBlackholeTarget = false;
    room.awaitingEraserWord = false;
    room.timeWarpRemaining = 0;
}

module.exports.handleBingoPlayerDisconnect = handleBingoPlayerDisconnect;
module.exports.clearBingoTimers = clearBingoTimers;
