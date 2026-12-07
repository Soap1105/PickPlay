const { AVATARS, getSortedUserList, updateReadyStatus, isRateLimited, sanitizePlainText, sanitizeColor, sanitizeCostume } = require('./utils');
const bingoHelpers = require('./bingoHelpers');
const bingoSocket = require('./bingoSocket');
const themeController = require('../controllers/themeController');
const liarSocket = require('./liarSocket');
const bombSocket = require('./bombSocket');
const devBotManager = require('./devBotManager');

const MAX_PLAYERS = 8;
const COLOR_PRESETS = ['#FC944D', '#EF4444', '#EC4899', '#8B5CF6', '#3B82F6', '#22C55E', '#FACC15', '#B47B56'];

function assignColor(room, requestedColor) {
    const usedColors = new Set(Object.values(room.players).map(p => p.color));
    if (!usedColors.has(requestedColor)) return requestedColor;
    // 중복 시 미사용 색 자동 배정
    return COLOR_PRESETS.find(c => !usedColors.has(c)) || requestedColor;
}

// 닉네임 정제 (잘고 문자, 제어 문자, 특수태그 제거 및 화이트리스트 적용)
function sanitizeNickname(rawName) {
    if (!rawName || typeof rawName !== 'string') return '익명';
    let cleaned = rawName
        .normalize('NFC')
        .replace(/\p{M}/gu, '') // 유니코드 결합 문자(Zalgo) 전면 제거
        .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202F\u2060-\u206F\uFEFF]/g, '') // 제어 및 제로폭 문자 제거
        .replace(/[^가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z0-9_\-\s]/g, '') // 허용 문자 화이트리스트
        .replace(/\s+/g, ' ')
        .trim();
    if (cleaned.length > 10) cleaned = cleaned.substring(0, 10).trim();
    return cleaned || '익명';
}

const kickedSocketIds = new Set();
const explicitLeaveSocketIds = new Set();

function performPlayerExit(io, gameRooms, roomId, socketId, isKick = false) {
    if (!gameRooms || !gameRooms[roomId]) return;
    const room = gameRooms[roomId];
    const player = room.players[socketId];
    if (!player) return;

    // 만약 disconnect 유예 타이머가 걸려 있었다면 즉시 해제
    if (room.disconnectTimeouts && room.disconnectTimeouts[socketId]) {
        clearTimeout(room.disconnectTimeouts[socketId]);
        delete room.disconnectTimeouts[socketId];
        room.pendingDisconnects = Math.max(0, (room.pendingDisconnects || 0) - 1);
    }

    const foundCid = Object.keys(room.clientIds || {}).find(k => room.clientIds[k] === socketId);
    if (foundCid) {
        delete room.clientIds[foundCid];
    }

    const leavingPlayerName = player.name;
    delete room.players[socketId];
    room.joinOrder = room.joinOrder.filter(id => id !== socketId);

    // 고정 슬롯 해제
    if (room.slots) {
        const slotIdx = room.slots.indexOf(socketId);
        if (slotIdx !== -1) room.slots[slotIdx] = null;
    }

    // 메시지 출력: 강퇴면 강퇴 메시지만, 일반 퇴장이면 퇴장 메시지만 단 1회 브로드캐스트
    if (isKick) {
        io.to(roomId).emit('system message', `${leavingPlayerName}님이 강퇴당했습니다.`);
    } else {
        io.to(roomId).emit('system message', `${leavingPlayerName}님이 퇴장하셨습니다.`);
    }

    // 방장 위임 처리 (유저 목록 갱신보다 먼저 수행해 새 방장 역할과 뱃지가 어긋나지 않게 함)
    const botSocketIds = devBotManager.getBotSocketIds(roomId);
    const remainingHumans = (room.slots || [])
        .filter(id => id && room.players[id] && !botSocketIds.has(id));

    if (remainingHumans.length === 0 && (room.pendingDisconnects || 0) === 0) {
        devBotManager.clearBotsInRoom(roomId);
    } else if (socketId === room.hostId && gameRooms[roomId]) {
        if (remainingHumans.length > 0) {
            room.hostId = remainingHumans[0];
            room.hostClientId = null;
            const newHostClientId = Object.keys(room.clientIds || {}).find(cid => room.clientIds[cid] === room.hostId);
            if (newHostClientId) room.hostClientId = newHostClientId;
            io.to(room.hostId).emit('role update', { isHost: true });
            io.to(roomId).emit('system message', `${room.players[room.hostId].name}님으로 방장이 변경되었습니다.`);
        }
    }

    // 클라이언트에 유저 목록 즉시 갱신
    io.to(roomId).emit('update user list', getSortedUserList(room));
    updateReadyStatus(io, room, roomId);

    // 최소 인원 검사 (게임 진행 중이었던 경우)
    const remainingPlayers = Object.keys(room.players);
    if (room.status !== 'WAITING') {
        let isInsufficient = false;
        let minRequired = 2;
        if (room.mode === 'bingo' && remainingPlayers.length < 2) {
            isInsufficient = true; minRequired = 2;
            bingoSocket.clearBingoTimers(room);
        } else if (room.mode === 'liar' && remainingPlayers.length < 3) {
            isInsufficient = true; minRequired = 3;
            if (room.turnTimer) { clearTimeout(room.turnTimer); room.turnTimer = null; }
            liarSocket.clearLiarTimer(io, gameRooms, roomId);
        } else if (room.mode === 'bomb' && remainingPlayers.length < 2) {
            isInsufficient = true; minRequired = 2;
            bombSocket.clearBombTimers(room);
        }

        if (isInsufficient) {
            room.status = 'WAITING';
            io.to(roomId).emit('game status update', { started: false });
            io.to(roomId).emit('system message', `플레이어가 부족하여(${minRequired}명 미만) 게임이 중단되었습니다.`);
            io.to(roomId).emit('game stopped insufficient', { minRequired });
        } else {
            // 인원이 부족하지 않은 경우 개별 게임 업데이트 처리
            if (room.mode === 'bingo') {
                bingoSocket.handleBingoPlayerDisconnect(io, gameRooms, roomId, socketId);
            } else if (room.mode === 'liar') {
                liarSocket.handleLiarPlayerDisconnect(io, gameRooms, roomId, socketId, leavingPlayerName);
            } else if (room.mode === 'bomb') {
                bombSocket.handleBombPlayerDisconnect(io, gameRooms, roomId, socketId, leavingPlayerName);
            }
        }
    }

    // 빈 방 자동 정리
    if (Object.keys(room.players).length === 0 && (room.pendingDisconnects || 0) === 0) {
        if (room.numberInterval) clearInterval(room.numberInterval);
        if (room.voteTimer) clearInterval(room.voteTimer);
        delete gameRooms[roomId];
    }
}

module.exports = (io, socket, gameRooms) => {
    socket.on('join room', (data) => {
        if (!data || typeof data !== 'object') return;
        const roomId = typeof data.roomId === 'string' ? data.roomId.trim() : '';
        // 방 ID 규격 검증 (영문, 숫자, 하이픈, 언더바 1~20자만 허용하여 UUID 무한 증식 및 비정상 방 생성 차단)
        if (!/^[a-zA-Z0-9_-]{1,20}$/.test(roomId)) {
            socket.emit('join failed', '유효하지 않은 방 주소입니다.');
            return;
        }
        const nickname = sanitizeNickname(data.name);
        const rawClientId = typeof data.clientId === 'string' ? data.clientId.trim() : '';
        const clientId = /^c-[a-z0-9]{5,16}$/.test(rawClientId) ? rawClientId : null;

        if (!gameRooms[roomId]) {
            gameRooms[roomId] = {
                hostId: socket.id, players: {}, status: 'WAITING', mode: 'lobby',
                winLines: 3, turnOrderOption: 'host_first', calledNumbers: [], allNumbers: [],
                numberInterval: null, turnOrder: [], currentTurnIndex: 0, joinOrder: [],
                slots: [socket.id, null, null, null, null, null, null, null], // [고정 8칸 슬롯 시스템]
                liarGame: { scores: {}, votes: {}, submissions: {} },
                lobbyVotes: { bingo: 0, liar: 0 }, votedUsers: {},
                clientIds: {}, // clientId → socketId 매핑
                hostClientId: clientId || null, // [Bug Fix] 방장 clientId 보존 (타이머 만료 후 방장 복원용)
                pendingDisconnects: 0, // [Bug Fix] 전원 새로고침 시 방 조기 삭제 방지 카운터
                // 기본 게임 설정값 초기화
                bingoSettings: { winLines: 3, turnOrder: 'host_first', turnTimeLimit: 15, topic: '', useEvents: true },
                liarSettings: { winTarget: 3, descRounds: 2, selectedCategories: [] },
                bombSettings: { hearts: 3, subMode: 'random', showTimer: true, timerRange: 'medium', selectedCategories: [] }
            };
        }

        const room = gameRooms[roomId];
        const color = assignColor(room, sanitizeColor(data.color));

        // clientIds가 없는 기존 방 호환성 처리
        if (!room.clientIds) room.clientIds = {};

        // [Bug Fix] 세션 복구는 status 체크보다 반드시 먼저 실행
        // INPUTTING/PLAYING 중에도 기존 유저의 재접속을 허용해야 유령 방 생성을 막을 수 있음
        if (clientId && room.clientIds[clientId]) {
            const oldSocketId = room.clientIds[clientId];
            const oldPlayer = room.players[oldSocketId];
            if (oldPlayer) {
                // 기존 disconnect 유예 타이머가 있다면 즉시 해제 (새로고침 재접속 성공)
                if (room.disconnectTimeouts && room.disconnectTimeouts[oldSocketId]) {
                    clearTimeout(room.disconnectTimeouts[oldSocketId]);
                    delete room.disconnectTimeouts[oldSocketId];
                    // [Bug Fix] 타이머 취소됐으므로 pendingDisconnects 카운터 감소
                    room.pendingDisconnects = Math.max(0, (room.pendingDisconnects || 0) - 1);
                }

                // 기존 구 소켓이 아직 살아있다면 명시적 정리
                if (oldSocketId !== socket.id) {
                    const oldSocket = io.sockets.sockets.get(oldSocketId);
                    if (oldSocket) {
                        oldSocket.emit('kicked');
                        oldSocket.disconnect(true);
                    }
                }

                // 플레이어 데이터 신규 소켓 ID로 이관
                oldPlayer.name = sanitizeNickname(data.name || oldPlayer.name);
                room.players[socket.id] = oldPlayer;
                room.players[socket.id].id = socket.id;
                // [결과 확인 중 새로고침 대응] 재접속 시 결과 확인 완료 상태로 자동 복원
                room.players[socket.id].confirmedResult = true;
                room.players[socket.id].isCustomizing = false;
                if (oldSocketId !== socket.id) {
                    delete room.players[oldSocketId];
                }

                // clientIds 맵핑 갱신
                room.clientIds[clientId] = socket.id;

                // joinOrder 및 slots에 기록된 소켓 ID 교체
                room.joinOrder = room.joinOrder.map(id => id === oldSocketId ? socket.id : id);
                if (room.slots) {
                    room.slots = room.slots.map(id => id === oldSocketId ? socket.id : id);
                }

                // [Bug Fix] turnOrder에 기록된 소켓 ID도 교체 (PLAYING 중 복구 시 필수)
                if (room.turnOrder && room.turnOrder.length > 0) {
                    room.turnOrder = room.turnOrder.map(id => id === oldSocketId ? socket.id : id);
                }

                // [Liar Bug Fix] 라이어 게임 진행 중 재접속 시 room.liarGame 내 소켓 ID 완전 마이그레이션
                if (room.liarGame) {
                    if (room.liarGame.turnOrder && room.liarGame.turnOrder.length > 0) {
                        room.liarGame.turnOrder = room.liarGame.turnOrder.map(id => id === oldSocketId ? socket.id : id);
                    }
                    if (room.liarGame.liarId === oldSocketId) {
                        room.liarGame.liarId = socket.id;
                    }
                    if (room.liarGame.correctVoteCounts && room.liarGame.correctVoteCounts[oldSocketId] !== undefined) {
                        room.liarGame.correctVoteCounts[socket.id] = room.liarGame.correctVoteCounts[oldSocketId];
                        if (oldSocketId !== socket.id) delete room.liarGame.correctVoteCounts[oldSocketId];
                    }
                    if (room.liarGame.citizenRoundCounts && room.liarGame.citizenRoundCounts[oldSocketId] !== undefined) {
                        room.liarGame.citizenRoundCounts[socket.id] = room.liarGame.citizenRoundCounts[oldSocketId];
                        if (oldSocketId !== socket.id) delete room.liarGame.citizenRoundCounts[oldSocketId];
                    }
                    if (room.liarGame.lastRoundResult && oldSocketId !== socket.id) {
                        const lr = room.liarGame.lastRoundResult;
                        if (lr.turnOrder && Array.isArray(lr.turnOrder)) {
                            lr.turnOrder = lr.turnOrder.map(id => id === oldSocketId ? socket.id : id);
                        }
                        if (lr.playerNames && lr.playerNames[oldSocketId] !== undefined) {
                            lr.playerNames[socket.id] = lr.playerNames[oldSocketId];
                            delete lr.playerNames[oldSocketId];
                        }
                        if (lr.submissions && lr.submissions[oldSocketId] !== undefined) {
                            lr.submissions[socket.id] = lr.submissions[oldSocketId];
                            delete lr.submissions[oldSocketId];
                        }
                        if (lr.submissionsByLap && lr.submissionsByLap[oldSocketId] !== undefined) {
                            lr.submissionsByLap[socket.id] = lr.submissionsByLap[oldSocketId];
                            delete lr.submissionsByLap[oldSocketId];
                        }
                        if (lr.votes) {
                            if (lr.votes[oldSocketId] !== undefined) {
                                lr.votes[socket.id] = lr.votes[oldSocketId];
                                delete lr.votes[oldSocketId];
                            }
                            for (let voter in lr.votes) {
                                if (lr.votes[voter] === oldSocketId) {
                                    lr.votes[voter] = socket.id;
                                }
                            }
                        }
                        if (lr.stats && Array.isArray(lr.stats)) {
                            lr.stats.forEach(s => {
                                if (s.id === oldSocketId) s.id = socket.id;
                            });
                        }
                    }
                    if (room.liarGame.scores && room.liarGame.scores[oldSocketId] !== undefined) {
                        room.liarGame.scores[socket.id] = room.liarGame.scores[oldSocketId];
                        delete room.liarGame.scores[oldSocketId];
                    }
                    if (room.liarGame.submissions && room.liarGame.submissions[oldSocketId] !== undefined) {
                        room.liarGame.submissions[socket.id] = room.liarGame.submissions[oldSocketId];
                        delete room.liarGame.submissions[oldSocketId];
                    }
                    if (room.liarGame.submissionsByLap && room.liarGame.submissionsByLap[oldSocketId] !== undefined) {
                        room.liarGame.submissionsByLap[socket.id] = room.liarGame.submissionsByLap[oldSocketId];
                        delete room.liarGame.submissionsByLap[oldSocketId];
                    }
                    if (room.liarGame.votes) {
                        if (room.liarGame.votes[oldSocketId] !== undefined) {
                            room.liarGame.votes[socket.id] = room.liarGame.votes[oldSocketId];
                            delete room.liarGame.votes[oldSocketId];
                        }
                        for (let voter in room.liarGame.votes) {
                            if (room.liarGame.votes[voter] === oldSocketId) {
                                room.liarGame.votes[voter] = socket.id;
                            }
                        }
                    }
                }

                // [Bomb Bug Fix] 폭탄 돌리기 진행 중 재접속 시 room.bombGame 내 소켓 ID 완전 마이그레이션
                if (room.bombGame) {
                    if (room.bombGame.currentTurnId === oldSocketId) {
                        room.bombGame.currentTurnId = socket.id;
                    }
                    if (room.bombGame.lastSenderId === oldSocketId) {
                        room.bombGame.lastSenderId = socket.id;
                    }
                    if (room.bombGame.lastSuccessPId === oldSocketId) {
                        room.bombGame.lastSuccessPId = socket.id;
                    }
                    if (room.bombGame.hearts && room.bombGame.hearts[oldSocketId] !== undefined) {
                        room.bombGame.hearts[socket.id] = room.bombGame.hearts[oldSocketId];
                        if (oldSocketId !== socket.id) delete room.bombGame.hearts[oldSocketId];
                    }
                    if (room.bombGame.passCounts && room.bombGame.passCounts[oldSocketId] !== undefined) {
                        room.bombGame.passCounts[socket.id] = room.bombGame.passCounts[oldSocketId];
                        if (oldSocketId !== socket.id) delete room.bombGame.passCounts[oldSocketId];
                    }
                    if (room.bombGame.eliminatedRound && room.bombGame.eliminatedRound[oldSocketId] !== undefined) {
                        room.bombGame.eliminatedRound[socket.id] = room.bombGame.eliminatedRound[oldSocketId];
                        if (oldSocketId !== socket.id) delete room.bombGame.eliminatedRound[oldSocketId];
                    }
                    if (room.bombGame.lastWordsByPlayer && room.bombGame.lastWordsByPlayer[oldSocketId] !== undefined) {
                        room.bombGame.lastWordsByPlayer[socket.id] = room.bombGame.lastWordsByPlayer[oldSocketId];
                        if (oldSocketId !== socket.id) delete room.bombGame.lastWordsByPlayer[oldSocketId];
                    }
                }

                // 방장 권한 복구 및 갱신
                if (room.hostId === oldSocketId) {
                    room.hostId = socket.id;
                    room.hostClientId = clientId; // [Bug Fix] hostClientId도 동기화
                }

                socket.join(roomId);
                socket.roomId = roomId;
                socket.clientId = clientId;

                io.to(socket.id).emit('role update', { isHost: socket.id === room.hostId });
                io.to(socket.id).emit('game changed', room.mode);
                io.to(socket.id).emit('lobby settings updated', {
                    bingo: room.bingoSettings || { winLines: 3, turnOrder: 'host_first', turnTimeLimit: 15, topic: '', useEvents: true },
                    liar: room.liarSettings || { winTarget: 3, descRounds: 2, selectedCategories: [] },
                    bomb: room.bombSettings || { hearts: 3, subMode: 'random', showTimer: true, timerRange: 'medium', selectedCategories: [] }
                });
                io.to(socket.id).emit('vote update', room.lobbyVotes);

                // [Bug 1-1 FIX] 투표 진행 중일 때 새로운 참가자에게 타이머 정보 전송
                if (room.voteTimer && room.voteTimeLeft > 0) {
                    io.to(socket.id).emit('vote timer', {
                        status: 'started',
                        timeLeft: room.voteTimeLeft
                    });
                }

                io.to(roomId).emit('update user list', getSortedUserList(room));
                updateReadyStatus(io, room, roomId);
                io.to(roomId).emit('system message', `${oldPlayer.name}님이 재접속했습니다!`);

                // 빙고 게임 진행 중 세션 복구 처리
                if (room.mode === 'bingo') {
                    if (room.status === 'PLAYING') {
                        socket.emit('start theme game', {
                            board: oldPlayer.board || [],
                            winLines: room.winLines || 3,
                            turnOrder: room.turnOrder || [],
                            isReconnect: true
                        });
                        socket.emit('restore called words', {
                            calledNumbers: room.calledNumbers || [],
                            lockedWords: room.lockedWords || {}
                        });
                        if (room.turnOrder && room.turnOrder.length > 0) {
                            const currentTurnId = room.turnOrder[room.currentTurnIndex || 0];
                            const currentTurnPlayer = room.players[currentTurnId];
                            let remainingTurnTime = room.turnTimeLimit || 0;
                            if (room.turnTimeLimit > 0 && room.turnStartTime) {
                                const elapsed = Math.floor((Date.now() - room.turnStartTime) / 1000);
                                remainingTurnTime = Math.max(1, room.turnTimeLimit - elapsed);
                            }
                            socket.emit('turn update', {
                                currentTurnId: currentTurnId,
                                currentTurnName: currentTurnPlayer ? currentTurnPlayer.name : '',
                                turnTimeLimit: remainingTurnTime,
                                turnOrder: room.turnOrder || []
                            });
                        }
                        bingoHelpers.broadcastBingoProgress(io, room, roomId);
                        socket.emit('update user list', getSortedUserList(room));
                    } else if (room.status === 'INPUTTING') {
                        socket.emit('setup theme input', {
                            topic: room.topic || '',
                            winLines: room.winLines || 3,
                            useEvents: room.useEvents !== undefined ? room.useEvents : true,
                            presetWords: room.presetWords || [],
                            isReconnect: true,
                            savedBoard: oldPlayer.board || [],
                            isReady: !!oldPlayer.isReady
                        });
                        socket.emit('update user list', getSortedUserList(room));
                        updateReadyStatus(io, room, roomId);
                    }
                }

                // 라이어 게임 진행 중 세션 복구 처리
                if (room.mode === 'liar' && room.liarGame && room.status !== 'WAITING') {
                    const liarRecoveryData = liarSocket.buildLiarRecoveryData(room, socket.id);
                    if (liarRecoveryData) {
                        socket.emit('restore liar state', liarRecoveryData);
                    }
                    if (room.liarGame.scores) {
                        socket.emit('update scores', room.liarGame.scores, room.liarGameConfig?.winTarget || 3);
                    }
                    socket.emit('update user list', getSortedUserList(room));
                }

                // 폭탄 돌리기 진행 중 세션 복구 처리
                if (room.mode === 'bomb' && room.bombGame && room.status !== 'WAITING') {
                    const bombRecoveryData = bombSocket.buildBombRecoveryData(room, socket.id);
                    if (bombRecoveryData) {
                        socket.emit('restore bomb state', bombRecoveryData);
                    }
                    socket.emit('update user list', getSortedUserList(room));
                }

                // [Bug Fix #7] AI 주제 생성 중 이탈/재입장 시 진행 상황 복구
                if (themeController.ACTIVE_GENERATIONS && themeController.ACTIVE_GENERATIONS[roomId]) {
                    socket.emit('theme progress', themeController.ACTIVE_GENERATIONS[roomId]);
                }
                return;
            }
        }

        // 신규 플레이어만 WAITING 상태 체크 (세션 복구는 위에서 처리됨)
        if (room.status !== 'WAITING') {
            socket.emit('join failed', '이미 게임이 진행 중입니다.');
            return;
        }

        if (Object.keys(room.players).length >= MAX_PLAYERS) {
            socket.emit('room full', '방이 꽉 찼습니다. (최대 8명)');
            return;
        }

        if (clientId) {
            for (const [cid, sid] of Object.entries(room.clientIds)) {
                if (sid === socket.id && cid !== clientId) {
                    delete room.clientIds[cid];
                }
            }
            room.clientIds[clientId] = socket.id;
        }

        socket.join(roomId);
        socket.roomId = roomId;
        socket.clientId = clientId;

        // [Bug Fix] 1.5초 타이머 만료 후 재접속한 기존 방장 복원 (hostClientId 매칭)
        if (clientId && room.hostClientId === clientId) {
            room.hostId = socket.id;
        }

        const costume = sanitizeCostume(data.costume);

        room.players[socket.id] = {
            id: socket.id, board: [], ready: false, name: nickname,
            color: color,
            costume: costume,
            isSkipped: false, skipCount: 0, usedEventCount: 0,
            confirmedResult: true,
            isCustomizing: false
        };

        if (!room.joinOrder.includes(socket.id)) {
            room.joinOrder.push(socket.id);
        }

        // [고정 슬롯 배정]: 비어있는 최소 인덱스(0~7) 슬롯 찾아 점유
        if (!room.slots) room.slots = new Array(8).fill(null);
        let assignedSlotIdx = room.slots.indexOf(socket.id);
        if (assignedSlotIdx === -1) {
            assignedSlotIdx = room.slots.indexOf(null);
            if (assignedSlotIdx !== -1) {
                room.slots[assignedSlotIdx] = socket.id;
            }
        }

        io.to(socket.id).emit('role update', { isHost: socket.id === room.hostId });
        io.to(socket.id).emit('game changed', room.mode); // 접속 시 현재 방의 게임 상태 전달
        // 접속 시 현재 설정값 전달
        io.to(socket.id).emit('lobby settings updated', {
            bingo: room.bingoSettings || { winLines: 3, turnOrder: 'host_first', turnTimeLimit: 15, topic: '', useEvents: true },
            liar: room.liarSettings || { winTarget: 3, selectedCategories: [] },
            bomb: room.bombSettings || { hearts: 3, subMode: 'random', showTimer: true, timerRange: 'medium', selectedCategories: [] }
        });
        io.to(socket.id).emit('vote update', room.lobbyVotes); // 접속 시 투표 현황 전달

        // [Bug 1-1 FIX] 투표 진행 중일 때 새로운 참가자에게 타이머 정보 전송
        if (room.voteTimer && room.voteTimeLeft > 0) {
            io.to(socket.id).emit('vote timer', {
                status: 'started',
                timeLeft: room.voteTimeLeft
            });
        }

        io.to(roomId).emit('update user list', getSortedUserList(room));
        updateReadyStatus(io, room, roomId);
        io.to(roomId).emit('system message', `${nickname}님, 환영합니다!`);

        // [Bug Fix #7] AI 주제 생성 중 이탈/재입장 시 진행 상황 복구
        if (themeController.ACTIVE_GENERATIONS && themeController.ACTIVE_GENERATIONS[roomId]) {
            socket.emit('theme progress', themeController.ACTIVE_GENERATIONS[roomId]);
        }
    });

    // 대기실 색상 변경
    socket.on('change color', (newColor) => {
        if (isRateLimited(socket, 'change_color', 200)) return;
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];
        if (room.status !== 'WAITING') return;
        if (!room.players[socket.id]) return;

        const safeColor = sanitizeColor(newColor);

        // 다른 플레이어가 쓰고 있는지 확인
        const takenByOther = Object.entries(room.players)
            .some(([id, p]) => id !== socket.id && p.color === safeColor);
        if (takenByOther) {
            // 이미 사용 중 → 무시 (클라이언트에서 빗금으로 막음)
            return;
        }

        room.players[socket.id].color = safeColor;
        io.to(roomId).emit('update user list', getSortedUserList(room));
    });

    // 대기실 코스튬(치장 아이템) 변경
    socket.on('change costume', (newCostume) => {
        if (isRateLimited(socket, 'change_costume', 200)) return;
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];
        if (room.status !== 'WAITING') return;
        if (!room.players[socket.id]) return;

        room.players[socket.id].costume = sanitizeCostume(newCostume);
        io.to(roomId).emit('update user list', getSortedUserList(room));
    });

    // 대기실/대기방 마스코트 코디 중 상태 동기화
    socket.on('set customizing status', (isCustomizing) => {
        if (isRateLimited(socket, 'set_customizing', 150)) return;
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];
        if (!room.players[socket.id]) return;

        room.players[socket.id].isCustomizing = !!isCustomizing;
        io.to(roomId).emit('update user list', getSortedUserList(room));
    });

    function sanitizeText(str) {
        if (!str || typeof str !== 'string') return '';
        return str
            .normalize('NFC')
            .replace(/\p{M}/gu, '')
            .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202F\u2060-\u206F\uFEFF]/g, '')
            .slice(0, 200)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    socket.on('chat message', (msgData) => {
        if (isRateLimited(socket, 'chat_message', 250)) return;
        if (!msgData || typeof msgData !== 'object') return;
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        if (typeof msgData.message === 'string' && msgData.message.trim().startsWith('/bot')) {
            devBotManager.handleBotChatCommand(io, socket, gameRooms, msgData.message);
            return;
        }
        const cleanMessage = sanitizeText(msgData.message);
        if (!cleanMessage.trim()) return;
        const serverPlayerName = gameRooms[roomId].players[socket.id]?.name || '익명';
        io.to(roomId).emit('chat message', {
            socketId: socket.id,
            sender: sanitizeText(serverPlayerName),
            message: cleanMessage
        });
    });

    socket.on('kick user', (targetId) => {
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];
        if (socket.id !== room.hostId) return;
        if (room.status !== 'WAITING' && room.status !== 'INPUTTING') return;

        // [근본 해결]: 강퇴는 유예기간 0초로 즉각 슬롯 비우고 1회만 강퇴 처리
        kickedSocketIds.add(targetId);
        io.to(targetId).emit('kicked');
        const targetSocket = io.sockets.sockets.get(targetId);
        if (targetSocket) targetSocket.disconnect(true);

        // 테스트 봇인 경우 봇 매니저에서도 즉시 정리
        if (devBotManager && typeof devBotManager.removeSingleBot === 'function') {
            devBotManager.removeSingleBot(roomId, targetId);
        }

        performPlayerExit(io, gameRooms, roomId, targetId, true);
    });

    // 브라우저 탭/창 종료 또는 명시적 나가기
    socket.on('client closing', () => {
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        explicitLeaveSocketIds.add(socket.id);
        performPlayerExit(io, gameRooms, roomId, socket.id, false);
    });

    // --- 새로운 통합 방 이벤트 ---
    socket.on('host select game', (selectedGame) => {
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];
        if (socket.id !== room.hostId) return;
        if (room.status !== 'WAITING') {
            socket.emit('action failed', '게임 진행 중에는 모드를 변경할 수 없습니다.');
            return;
        }
        if (!['lobby', 'bingo', 'liar', 'bomb'].includes(selectedGame)) return;

        room.mode = selectedGame;
        room.status = 'WAITING'; // 게임 시작 전 준비 상태로 변경

        io.to(roomId).emit('game changed', selectedGame);
        io.to(roomId).emit('lobby settings updated', {
            bingo: room.bingoSettings || { winLines: 3, turnOrder: 'host_first', turnTimeLimit: 15, topic: '', useEvents: true },
            liar: room.liarSettings || { winTarget: 3, selectedCategories: [] },
            bomb: room.bombSettings || { hearts: 3, subMode: 'random', showTimer: true, timerRange: 'medium', selectedCategories: [] }
        });
        io.to(roomId).emit('update user list', getSortedUserList(room));
    });

    socket.on('return to lobby', () => {
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];
        if (socket.id !== room.hostId) return;

        room.mode = 'lobby';
        room.status = 'WAITING';
        room.lobbyVotes = { bingo: 0, liar: 0 };
        room.votedUsers = {};
        room.lockedWords = {};
        room.timeWarpRemaining = 0;
        room.awaitingBlackholeTarget = false;
        if (room.turnTimer) {
            clearTimeout(room.turnTimer);
            room.turnTimer = null;
        }
        if (room.blackholeTimer) {
            clearTimeout(room.blackholeTimer);
            room.blackholeTimer = null;
        }

        // [Bug 1-2 FIX] 대기실 복귀 시 기존 투표 타이머 확실히 중지
        if (room.voteTimer) {
            clearInterval(room.voteTimer);
            room.voteTimer = null;
        }
        room.voteTimeLeft = 0;

        io.to(roomId).emit('game changed', 'lobby');
        io.to(roomId).emit('vote update', room.lobbyVotes);
        io.to(roomId).emit('update user list', getSortedUserList(room));
    });

    socket.on('host start vote', (data) => {
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];
        if (socket.id !== room.hostId) return;
        if (room.mode !== 'lobby') return;
        if (room.voteTimer) return;

        room.lobbyVotes = { bingo: 0, liar: 0 };
        room.votedUsers = {};
        room.lockedWords = {};
        room.timeWarpRemaining = 0;
        room.awaitingBlackholeTarget = false;
        if (room.turnTimer) {
            clearTimeout(room.turnTimer);
            room.turnTimer = null;
        }
        if (room.blackholeTimer) {
            clearTimeout(room.blackholeTimer);
            room.blackholeTimer = null;
        }
        room.voteTimeLeft = Math.min(60, Math.max(10, parseInt(data && data.duration, 10) || 30));

        io.to(roomId).emit('vote timer', { status: 'started', timeLeft: room.voteTimeLeft });
        io.to(roomId).emit('vote update', room.lobbyVotes);
        io.to(roomId).emit('system message', `방장이 게임 투표를 시작했습니다! ${room.voteTimeLeft}초 안에 투표해주세요.`);

        room.voteTimer = setInterval(() => {
            room.voteTimeLeft--;

            if (room.voteTimeLeft <= 0) {
                clearInterval(room.voteTimer);
                room.voteTimer = null;

                let winner = 'tie';
                if (room.lobbyVotes.bingo > room.lobbyVotes.liar) winner = 'bingo';
                else if (room.lobbyVotes.liar > room.lobbyVotes.bingo) winner = 'liar';

                io.to(roomId).emit('vote timer', { status: 'ended', winner });

                if (winner !== 'tie') {
                    // [Refinement] Don't switch game automatically anymore. 
                    // Just show the result in the lobby.
                    const gameName = winner === 'bingo' ? '빙고 게임' : '라이어 게임';
                    io.to(roomId).emit('system message', `투표 결과, ${gameName}이(가) 선택되었습니다! 게임을 시작하려면 방장이 게임을 선택해 주세요.`);
                }
            } else {
                io.to(roomId).emit('vote timer', { status: 'running', timeLeft: room.voteTimeLeft });
            }
        }, 1000);
    });

    socket.on('vote game', (game) => {
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];
        if (room.mode !== 'lobby') return;
        if (room.votedUsers[socket.id] || !room.voteTimer) return;

        if (room.lobbyVotes[game] !== undefined) {
            room.lobbyVotes[game]++;
            room.votedUsers[socket.id] = game;
            socket.emit('voted', game);
            io.to(roomId).emit('vote update', room.lobbyVotes);

            // [Refinement] 전원 투표 완료 시 즉시 종료
            const totalPlayers = Object.keys(room.players).length;
            const votedCount = Object.keys(room.votedUsers).length;
            if (votedCount >= totalPlayers && room.voteTimer) {
                clearInterval(room.voteTimer);
                room.voteTimer = null;

                let winner = 'tie';
                if (room.lobbyVotes.bingo > room.lobbyVotes.liar) winner = 'bingo';
                else if (room.lobbyVotes.liar > room.lobbyVotes.bingo) winner = 'liar';

                io.to(roomId).emit('vote timer', { status: 'ended', winner });

                if (winner !== 'tie') {
                    const gameName = winner === 'bingo' ? '빙고 게임' : '라이어 게임';
                    io.to(roomId).emit('system message', `투표 결과, ${gameName}이(가) 선택되었습니다! 게임을 시작하려면 방장이 게임을 선택해 주세요.`);
                }
            }
        }
    });

    // 실시간 대기방 설정 동기화
    socket.on('update lobby settings', (data) => {
        if (isRateLimited(socket, 'update_lobby_settings', 100)) return;
        if (!data || typeof data !== 'object' || !data.settings || typeof data.settings !== 'object') return;
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];
        if (socket.id !== room.hostId) return; // 방장만 설정 변경 가능

        if (data.game === 'bingo') {
            if (typeof data.settings.topic === 'string') {
                data.settings.topic = sanitizePlainText(data.settings.topic, 30);
            }
            room.bingoSettings = data.settings;
        } else if (data.game === 'liar') {
            room.liarSettings = data.settings;
        } else if (data.game === 'bomb') {
            room.bombSettings = data.settings;
        }

        io.to(roomId).emit('lobby settings updated', {
            bingo: room.bingoSettings,
            liar: room.liarSettings,
            bomb: room.bombSettings
        });
    });

    socket.on('confirm result', () => {
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];

        // confirmedResult = true 상태 업데이트
        if (room.players[socket.id]) {
            room.players[socket.id].confirmedResult = true;
        }

        // 방 전체에 유저 목록 갱신 (확인 중 배지 렌더링을 유도)
        io.to(roomId).emit('update user list', getSortedUserList(room));
    });

    socket.on('disconnect', () => {
        const roomId = socket.roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];
        const cid = socket.clientId;

        // 이미 강퇴 처리되었거나 명시적 종료된 소켓은 중복 처리 방지
        if (kickedSocketIds.has(socket.id)) {
            kickedSocketIds.delete(socket.id);
            return;
        }
        if (explicitLeaveSocketIds.has(socket.id)) {
            explicitLeaveSocketIds.delete(socket.id);
            return;
        }

        // 이 소켓이 이미 다른 소켓으로 교체된 경우 (stale disconnect) -> 무시
        if (cid && room.clientIds && room.clientIds[cid] !== socket.id) {
            return;
        }

        const oldSocketId = socket.id;
        const player = room.players[oldSocketId];
        if (!player) return;

        // [근본 해결]: 5초가 아닌 1.5초(1500ms)만 유예 (새로고침 F5 복구에 충분)
        const gracePeriod = 1500;
        room.pendingDisconnects = (room.pendingDisconnects || 0) + 1;
        if (!room.disconnectTimeouts) room.disconnectTimeouts = {};
        room.disconnectTimeouts[oldSocketId] = setTimeout(() => {
            room.pendingDisconnects = Math.max(0, (room.pendingDisconnects || 0) - 1);
            if (room.disconnectTimeouts) delete room.disconnectTimeouts[oldSocketId];
            performPlayerExit(io, gameRooms, roomId, oldSocketId, false);
        }, gracePeriod);
    });
};
