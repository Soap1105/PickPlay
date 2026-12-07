const fs = require('fs');
const path = require('path');
const { getSortedUserList, isRateLimited, sanitizePlainText } = require('./utils');

// 정적 카테고리/단어 DB를 메모리에 로드
let liarWordsData = [];
let liarWordPairsData = [];
try {
    const dataPath = path.join(__dirname, '../data/liarWords.json');
    liarWordsData = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
} catch (error) {
    console.error("liarWords.json 로드 오류. 기본값 적용", error);
    liarWordsData = [{ category: '기본 과일', words: ['사과', '바나나'] }];
}

try {
    const pairsPath = path.join(__dirname, '../data/liarWordPairs.json');
    liarWordPairsData = JSON.parse(fs.readFileSync(pairsPath, 'utf8'));
} catch (error) {
    console.error("liarWordPairs.json 로드 오류. 기본값 적용", error);
    liarWordPairsData = [{ category: '음식', pairs: [['사과', '배']] }];
}

// 타이머 헬퍼 함수
function clearLiarTimer(io, gameRooms, roomId) {
    const room = gameRooms[roomId];
    if (!room || !room.liarGame) return;

    if (room.liarGame.timerInterval) {
        clearInterval(room.liarGame.timerInterval);
        room.liarGame.timerInterval = null;
    }
    if (room.liarGame.transitionTimeout) {
        clearTimeout(room.liarGame.transitionTimeout);
        room.liarGame.transitionTimeout = null;
    }
    if (room.liarGame.showdownTimeout) {
        clearTimeout(room.liarGame.showdownTimeout);
        room.liarGame.showdownTimeout = null;
    }
    if (room.liarGame.revealTimeout) {
        clearTimeout(room.liarGame.revealTimeout);
        room.liarGame.revealTimeout = null;
    }
    io.to(roomId).emit('liar timer clear');
}

function startLiarTimer(io, gameRooms, roomId, phaseName, durationSec, onTimeout, lap = null) {
    const room = gameRooms[roomId];
    if (!room) return;

    clearLiarTimer(io, gameRooms, roomId);

    room.liarGame.timeLeft = durationSec;
    room.liarGame.timerPhase = phaseName;

    io.to(roomId).emit('liar timer tick', { phase: phaseName, timeLeft: room.liarGame.timeLeft, lap: lap });

    room.liarGame.timerInterval = setInterval(() => {
        room.liarGame.timeLeft--;
        if (room.liarGame.timeLeft > 0) {
            io.to(roomId).emit('liar timer tick', { phase: phaseName, timeLeft: room.liarGame.timeLeft, lap: lap });
        } else {
            clearLiarTimer(io, gameRooms, roomId);
            onTimeout();
        }
    }, 1000);
}

// 점수 확인 및 라운드/게임 종료 처리 공통 함수
function handleRoundEnd(io, gameRooms, roomId, resultData) {
    clearLiarTimer(io, gameRooms, roomId); // 만일을 위한 안전장치

    const room = gameRooms[roomId];
    const target = room.liarGameConfig.winTarget;

    // 최신 점수 실시간 브로드캐스트 동기화
    io.to(roomId).emit('update scores', room.liarGame.scores, target);

    // 검거율 및 히스토리 저장을 위한 방 객체 프로퍼티 보장
    if (!room.liarGame.correctVoteCounts) room.liarGame.correctVoteCounts = {};
    if (!room.liarGame.citizenRoundCounts) room.liarGame.citizenRoundCounts = {};
    if (!room.liarGame.roundHistory) room.liarGame.roundHistory = [];

    // 이번 라운드 시민들의 라이어 투표 성공 여부 집계
    const liarId = room.liarGame.liarId;
    if (room.liarGame.votes) {
        for (let voter in room.liarGame.votes) {
            if (voter !== liarId) {
                room.liarGame.citizenRoundCounts[voter] = (room.liarGame.citizenRoundCounts[voter] || 0) + 1;
                if (room.liarGame.votes[voter] === liarId) {
                    room.liarGame.correctVoteCounts[voter] = (room.liarGame.correctVoteCounts[voter] || 0) + 1;
                }
            }
        }
    }

    // 라운드 복기 히스토리 누적
    const roundNum = room.liarGame.roundHistory.length + 1;
    const liarPlayerName = room.players[liarId]?.name || '알 수 없음';
    room.liarGame.roundHistory.push({
        round: `${roundNum}R`,
        tag: resultData.citizensWon ? '시민 승리' : '라이어 승리',
        tagClass: resultData.citizensWon ? 'tag-win' : 'tag-danger',
        topic: `제시어: ${room.liarGame.word || '비공개'} / 라이어: ${liarPlayerName}`,
        desc: resultData.message || (resultData.citizensWon ? '시민들이 라이어를 검거하여 승리했습니다.' : '라이어가 승리했습니다.')
    });

    // 목표 점수 달성자 확인
    let winners = [];
    let finalWinner = null;
    for (let pid in room.liarGame.scores) {
        if (room.liarGame.scores[pid] >= target) {
            winners.push(room.players[pid]?.name);
            if (!finalWinner) {
                finalWinner = {
                    id: pid,
                    name: room.players[pid]?.name,
                    color: room.players[pid]?.color || '#FC944D',
                    costume: room.players[pid]?.costume || []
                };
            }
        }
    }

    if (winners.length > 0) {
        // 게임 최종 종료 (목표 점수 도달)
        resultData.isFinalGameOver = true;
        resultData.finalMessage = `🎉 목표 점수(${target}승) 달성! 🏆 최종 우승자: ${winners.join(', ')}`;
        resultData.winner = finalWinner;
        room.status = 'WAITING'; // 게임 끝나서 다시 셋업 대기

        // 모든 참여자 확인 미완료 상태로 세팅 (결과 확인 중 배지 표시용)
        Object.values(room.players).forEach(p => {
            p.confirmedResult = false;
        });
        io.to(roomId).emit('update user list', getSortedUserList(room));
    } else {
        // 다음 라운드 진행 가능
        resultData.isFinalGameOver = false;
        room.status = 'ROUND_OVER';
    }

    // 결과 통계에 제출 순서 정보 추가 (정답 공개 시 사용)
    resultData.turnOrder = room.liarGame.turnOrder;
    resultData.playerNames = {};
    for (let pid in room.players) {
        resultData.playerNames[pid] = room.players[pid].name;
    }
    resultData.submissions = room.liarGame.submissions;
    resultData.submissionsByLap = room.liarGame.submissionsByLap || {};
    resultData.maxLaps = room.liarGame.maxLaps || 1;
    resultData.subMode = room.liarGame.subMode;
    resultData.liarWord = room.liarGame.liarWord;

    // 결과 모달용 다중 기준 정렬: 1위 우승자 고정 -> 누적 승수 내림차순 -> 검거율 내림차순 -> 검거 성공 횟수 내림차순
    resultData.stats = Object.keys(room.players).map(pid => {
        const p = room.players[pid];
        const score = room.liarGame.scores[pid] || 0;
        const correctCount = room.liarGame.correctVoteCounts[pid] || 0;
        const citizenRounds = room.liarGame.citizenRoundCounts[pid] || 0;
        const rate = citizenRounds > 0 ? Math.round((correctCount / citizenRounds) * 100) : 0;
        return {
            id: pid,
            name: p.name,
            color: p.color || '#FC944D',
            costume: p.costume || [],
            score: score,
            correctCount: correctCount,
            citizenRounds: citizenRounds,
            voteCorrectRate: rate,
            stat2Text: citizenRounds > 0 ? `${rate}% (${correctCount}/${citizenRounds})` : '-',
            isLiar: pid === room.liarGame.liarId
        };
    }).sort((a, b) => {
        if (finalWinner && a.id === finalWinner.id) return -1;
        if (finalWinner && b.id === finalWinner.id) return 1;
        if (b.score !== a.score) return b.score - a.score;
        if (b.voteCorrectRate !== a.voteCorrectRate) return b.voteCorrectRate - a.voteCorrectRate;
        return b.correctCount - a.correctCount;
    });

    resultData.history = room.liarGame.roundHistory;
    room.liarGame.lastRoundResult = resultData; // 새로고침 세션 복구용 저장

    io.to(roomId).emit('round over', resultData);

    // 방장의 수동 "다음 라운드 시작" 버튼 클릭에 의한 진행으로 변경 (자동 다음 라운드 예약 타이머 삭제)
}

function tallyVotesAndProceed(io, gameRooms, roomId) {
    const room = gameRooms[roomId];
    if (!room || !room.liarGame || room.liarGame.isTallying) return;

    // 중복 개표 원천 차단 락 활성화
    room.liarGame.isTallying = true;
    clearLiarTimer(io, gameRooms, roomId);

    // 1. 유효 투표 수 기준으로 순차 쇼다운 대기 시간 계산 (최소 3.6초 ~ 최대 5.6초)
    const votesMap = room.liarGame.votes || {};
    let validVoteCount = 0;
    for (const vId in votesMap) {
        if (votesMap[vId] && votesMap[vId] !== vId) validVoteCount++;
    }
    const showdownMs = Math.max(3600, Math.min(2500 + validVoteCount * 420, 5600));

    io.to(roomId).emit('liar showdown start', { votes: votesMap, showdownMs });

    // 2. 순차 개표 + 체포 영장 도장 연출 감상 후 본 결과 판정 진행
    room.liarGame.showdownTimeout = setTimeout(() => {
        const currentRoom = gameRooms[roomId];
        if (!currentRoom || !currentRoom.liarGame || !currentRoom.liarGame.isTallying) return;
        currentRoom.liarGame.showdownTimeout = null;

        const voteCounts = {};
        for (let v in currentRoom.liarGame.votes) {
            const t = currentRoom.liarGame.votes[v];
            voteCounts[t] = (voteCounts[t] || 0) + 1;
        }

        // 최다 득표자 찾기
        let maxVotes = 0;
        let maxTarget = null;
        let isTie = false;

        for (let t in voteCounts) {
            if (voteCounts[t] > maxVotes) {
                maxVotes = voteCounts[t];
                maxTarget = t;
                isTie = false;
            } else if (voteCounts[t] === maxVotes) {
                isTie = true;
            }
        }

        // 결과 판정 (투표 종료) — 단독 최다 득표 시 보드 위 정체 공개(1.6초) 후 다음 단계로 이동
        const proceedAfterReveal = () => {
            const latest = gameRooms[roomId];
            if (!latest || !latest.liarGame) return;
            latest.liarGame.revealTimeout = null;

            if (isTie || maxTarget !== latest.liarGame.liarId) {
                const targetName = isTie ? '동표' : (latest.players[maxTarget]?.name || '이탈한 유저');
                const resultMsg = isTie
                    ? `투표가 동률로 무효 처리되어 라이어가 생존했습니다.`
                    : `의심받은 ${targetName}님은 선량한 시민이었습니다.`;

                latest.liarGame.scores[latest.liarGame.liarId] = (latest.liarGame.scores[latest.liarGame.liarId] || 0) + 1;

                handleRoundEnd(io, gameRooms, roomId, {
                    message: resultMsg,
                    liarName: latest.players[latest.liarGame.liarId]?.name,
                    word: latest.liarGame.word,
                    citizensWon: false,
                    votes: latest.liarGame.votes
                });
            } else {
                latest.status = 'final_guess';
                io.to(roomId).emit('liar phase transition', { phaseKey: 'final_guess' });
                latest.liarGame.transitionTimeout = setTimeout(() => {
                    const activeRoom = gameRooms[roomId];
                    if (!activeRoom || activeRoom.status !== 'final_guess' || !activeRoom.liarGame) return;
                    activeRoom.liarGame.transitionTimeout = null;

                    io.to(roomId).emit('final guess phase', {
                        liarId: activeRoom.liarGame.liarId,
                        liarName: activeRoom.players[activeRoom.liarGame.liarId]?.name,
                        category: activeRoom.liarGame.category,
                        subMode: activeRoom.liarGame.subMode
                    });

                    startLiarTimer(io, gameRooms, roomId, "최후의 추리", 30, () => {
                        const timedRoom = gameRooms[roomId];
                        if (!timedRoom || timedRoom.status !== 'final_guess') return;

                        for (let voter in timedRoom.liarGame.votes) {
                            if (timedRoom.liarGame.votes[voter] === timedRoom.liarGame.liarId && voter !== timedRoom.liarGame.liarId) {
                                timedRoom.liarGame.scores[voter] = (timedRoom.liarGame.scores[voter] || 0) + 1;
                            }
                        }

                        handleRoundEnd(io, gameRooms, roomId, {
                            message: `라이어가 시간 초과로 추리를 포기했습니다. 시민들이 승리했습니다!`,
                            liarName: timedRoom.players[timedRoom.liarGame.liarId]?.name,
                            word: timedRoom.liarGame.word,
                            citizensWon: true,
                            votes: timedRoom.liarGame.votes
                        });
                    });
                }, 2000);
            }
        };

        if (!isTie && maxTarget) {
            const liarId = currentRoom.liarGame.liarId;
            const isTargetLiar = maxTarget === liarId;
            const targetPlayer = currentRoom.players[maxTarget];
            const liarPlayer = currentRoom.players[liarId];
            io.to(roomId).emit('liar arrest reveal', {
                targetId: maxTarget,
                targetName: targetPlayer?.name || '이탈한 유저',
                targetColor: targetPlayer?.color || '#FC944D',
                targetCostume: targetPlayer?.costume || [],
                isLiar: isTargetLiar,
                liarId: liarId,
                liarName: liarPlayer?.name || '라이어',
                liarColor: liarPlayer?.color || '#FC944D',
                liarCostume: liarPlayer?.costume || []
            });
            currentRoom.liarGame.revealTimeout = setTimeout(proceedAfterReveal, isTargetLiar ? 2200 : 3500);
        } else if (isTie) {
            const liarId = currentRoom.liarGame.liarId;
            const liarPlayer = currentRoom.players[liarId];
            io.to(roomId).emit('liar arrest reveal', {
                isTie: true,
                targetId: null,
                targetName: '동표',
                isLiar: false,
                liarId: liarId,
                liarName: liarPlayer?.name || '라이어',
                liarColor: liarPlayer?.color || '#FC944D',
                liarCostume: liarPlayer?.costume || []
            });
            currentRoom.liarGame.revealTimeout = setTimeout(proceedAfterReveal, 2600);
        } else {
            proceedAfterReveal();
        }
    }, showdownMs);
}

function liarSocketHandler(io, socket, gameRooms) {

    // 카테고리 목록 클라이언트에 반환 (일반 모드 + 라이어 워드 모드 통합)
    socket.on('request liar categories', () => {
        const allCategories = Array.from(new Set([
            ...liarWordsData.map(d => d.category),
            ...liarWordPairsData.map(d => d.category)
        ]));
        socket.emit('liar categories', allCategories);
    });

    // 최초 방 설정 (방장)
    socket.on('setup liar game', (data) => {
        const room = gameRooms[socket.roomId];
        if (!room || room.hostId !== socket.id) return;
        if (room.status !== 'WAITING') {
            socket.emit('action failed', '이미 게임이 진행 중입니다.');
            return;
        }

        // 결과 확인 중인 플레이어가 있는 경우 시작 차단
        const unconfirmed = Object.values(room.players).filter(p => p.confirmedResult === false);
        if (unconfirmed.length > 0) {
            const names = unconfirmed.map(p => p.name).join(', ');
            socket.emit('action failed', `아직 결과 확인 중인 플레이어가 있습니다: ${names}`);
            return;
        }

        const players = Object.keys(room.players);
        if (players.length < 3) {
            socket.emit('system message', '라이어 게임은 최소 3명 이상이어야 시작할 수 있습니다!');
            return;
        }

        const subMode = data.subMode === 'word' ? 'word' : 'classic';
        const descRounds = parseInt(data.descRounds, 10) === 1 ? 1 : 2;
        const validTurnOrders = ['join_asc', 'random', 'join_desc'];
        const turnOrderType = validTurnOrders.includes(data.turnOrderType) ? data.turnOrderType : 'join_asc';

        // 새로 게임을 엎친 것처럼 scores 초기화
        room.liarGameConfig = {
            winTarget: data.winTarget || 3,
            subMode: subMode,
            descRounds: descRounds,
            turnOrderType: turnOrderType,
            allowedCategories: data.categories || []
        };
        if (!room.liarGame) {
            room.liarGame = { scores: {}, votes: {}, submissions: {}, submissionsByLap: {}, liarHistory: [] };
        }
        room.liarGame.scores = {};
        room.liarGame.liarHistory = []; // 셋업 시 최근 라이어 이력 초기화
        for (let pid in room.players) {
            room.liarGame.scores[pid] = 0;
            room.players[pid].confirmedResult = true;
        }

        io.to(socket.roomId).emit('update scores', room.liarGame.scores, room.liarGameConfig.winTarget);
        const modeLabel = subMode === 'word' ? '라이어 워드' : '클래식';
        socket.emit('system message', `게임 모드: ${modeLabel}, 설명: ${descRounds}바퀴, 목표 승수: ${data.winTarget}승으로 설정되었습니다.`);
        
        // 시작 버튼 클릭 후 0.6초 숨고르기 텀 부여 후 첫 라운드 진입
        setTimeout(() => {
            const currentRoom = gameRooms[socket.roomId];
            if (currentRoom) startRound(socket.roomId);
        }, 600);
    });

    // 다음 라운드 시작
    socket.on('next liar round', () => {
        const room = gameRooms[socket.roomId];
        if (!room || room.hostId !== socket.id) return;
        setTimeout(() => {
            const currentRoom = gameRooms[socket.roomId];
            if (currentRoom) startRound(socket.roomId);
        }, 400);
    });

    function startRound(roomId) {
        const room = gameRooms[roomId];
        if (!room) return;

        const players = Object.keys(room.players);
        if (players.length < 3) {
            io.to(room.hostId).emit('system message', '라이어 게임은 최소 3명 이상이어야 시작할 수 있습니다!');
            return;
        }

        clearLiarTimer(io, gameRooms, roomId);

        room.status = 'submission';
        room.liarGame.liarId = null;
        room.liarGame.category = null;
        room.liarGame.word = null;
        room.liarGame.liarWord = null;
        room.liarGame.subMode = room.liarGameConfig?.subMode || 'classic';
        room.liarGame.maxLaps = room.liarGameConfig?.descRounds === 1 ? 1 : 2;
        room.liarGame.currentLap = 1;
        room.liarGame.currentDraft = '';
        room.liarGame.turnStartedAt = Date.now();
        room.liarGame.votes = {};
        room.liarGame.submissions = {};
        room.liarGame.submissionsByLap = {};
        room.liarGame.isTallying = false; // 새 라운드 시작 시 개표 락 완벽 해제
        if (!room.liarGame.liarHistory) {
            room.liarGame.liarHistory = [];
        }

        if (room.liarGame.subMode === 'word') {
            // [라이어 워드 모드] 유사 단어 쌍(Pair) 추첨
            let pool = liarWordPairsData;
            if (room.liarGameConfig && room.liarGameConfig.allowedCategories && room.liarGameConfig.allowedCategories.length > 0) {
                const filteredPool = liarWordPairsData.filter(d => room.liarGameConfig.allowedCategories.includes(d.category));
                if (filteredPool.length > 0) pool = filteredPool;
            }

            const pickedCategoryObj = pool[Math.floor(Math.random() * pool.length)];
            const pickedPair = pickedCategoryObj.pairs[Math.floor(Math.random() * pickedCategoryObj.pairs.length)];
            
            // 50% 확률로 시민 단어와 라이어 단어 셔플
            const isPairReversed = Math.random() < 0.5;
            const citizenWord = isPairReversed ? pickedPair[1] : pickedPair[0];
            const liarWord = isPairReversed ? pickedPair[0] : pickedPair[1];

            room.liarGame.category = pickedCategoryObj.category;
            room.liarGame.word = citizenWord;
            room.liarGame.liarWord = liarWord;
        } else {
            // [일반 라이어 모드] 단일 단어 추첨
            let pool = liarWordsData;
            if (room.liarGameConfig && room.liarGameConfig.allowedCategories && room.liarGameConfig.allowedCategories.length > 0) {
                const filteredPool = liarWordsData.filter(d => room.liarGameConfig.allowedCategories.includes(d.category));
                if (filteredPool.length > 0) pool = filteredPool;
            }

            const pickedCategoryObj = pool[Math.floor(Math.random() * pool.length)];
            const pickedWord = pickedCategoryObj.words[Math.floor(Math.random() * pickedCategoryObj.words.length)];
            
            room.liarGame.category = pickedCategoryObj.category;
            room.liarGame.word = pickedWord;
            room.liarGame.liarWord = null;
        }

        // 1판 기억식 가중치 기반 라이어 선정 시스템
        const immediatePastLiar = room.liarGame.liarHistory[room.liarGame.liarHistory.length - 1] || null;
        
        const weights = players.map(pid => {
            if (pid === immediatePastLiar) {
                return 0.25; // 직전 판 라이어는 가중치 0.25로 감소
            }
            return 1.00; // 걸린 적 없거나 한 판 쉰 유저는 가중치 1.00 유지
        });
        
        const totalWeight = weights.reduce((sum, w) => sum + w, 0);
        let randomVal = Math.random() * totalWeight;
        let selectedLiarId = players[players.length - 1]; // fallback
        
        for (let i = 0; i < players.length; i++) {
            randomVal -= weights[i];
            if (randomVal <= 0) {
                selectedLiarId = players[i];
                break;
            }
        }
        
        room.liarGame.liarId = selectedLiarId;
        room.liarGame.liarHistory.push(selectedLiarId);
        
        // 최근 이력은 5개까지만 안전하게 유지 (메모리 제어)
        if (room.liarGame.liarHistory.length > 5) {
            room.liarGame.liarHistory.shift();
        }

        // [순차 턴제] 설정(입장순 / 랜덤 / 역순)에 따른 순서 결정 (역할 배정 시점부터 확정)
        const turnOrderType = room.liarGameConfig?.turnOrderType || 'join_asc';
        const baseOrder = (room.joinOrder && room.joinOrder.length > 0)
            ? room.joinOrder.filter(id => room.players[id])
            : [...players];
        let turnOrder = [...baseOrder];
        if (turnOrderType === 'random') {
            for (let i = turnOrder.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [turnOrder[i], turnOrder[j]] = [turnOrder[j], turnOrder[i]];
            }
        } else if (turnOrderType === 'join_desc') {
            turnOrder.reverse();
        }
        room.liarGame.turnOrder = turnOrder;
        room.liarGame.currentTurnIndex = 0;
        room.liarGame.anonymousMapping = turnOrder; // 0번 인덱스 -> 'A', ...

        // 역할 확인 완료 맵 초기화 (봇은 자동 확인 처리)
        room.liarGame.isRolePhaseActive = true;
        room.liarGame.roleConfirmedMap = {};
        room.liarGame.speechTimings = {};
        turnOrder.forEach(pid => {
            const p = room.players[pid];
            if (pid.startsWith('devbot_') || p?.isDevBot || p?.clientId?.startsWith('devbot_')) {
                room.liarGame.roleConfirmedMap[pid] = true;
            }
        });

        players.forEach(playerId => {
            const isLiar = (playerId === room.liarGame.liarId);
            const userWord = isLiar 
                ? (room.liarGame.subMode === 'word' ? room.liarGame.liarWord : '?') 
                : room.liarGame.word;

            io.to(playerId).emit('liar role assigned', {
                isLiar: isLiar,
                category: room.liarGame.category,
                word: userWord,
                subMode: room.liarGame.subMode,
                maxLaps: room.liarGame.maxLaps,
                turnOrder: turnOrder
            });
        });

        const initialConfirmedIds = turnOrder.filter(pid => room.liarGame.roleConfirmedMap[pid]);
        io.to(roomId).emit('liar role confirm update', {
            confirmedCount: initialConfirmedIds.length,
            totalCount: turnOrder.length,
            confirmedIds: initialConfirmedIds
        });

        io.to(roomId).emit('update scores', room.liarGame.scores, room.liarGameConfig?.winTarget || 3);
        io.to(roomId).emit('game started');

        // 첫 턴 시작 전에 페이즈 전환 연출 후 12초 동안 각자 역할을 확인할 시간을 줌
        io.to(roomId).emit('liar phase transition', { phaseKey: 'role', turnOrder });
        room.liarGame.transitionTimeout = setTimeout(() => {
            const curRoom = gameRooms[roomId];
            if (!curRoom || curRoom.status !== 'submission' || !curRoom.liarGame.isRolePhaseActive) return;
            curRoom.liarGame.transitionTimeout = null;
            startLiarTimer(io, gameRooms, roomId, "역할 확인", 12, () => {
                sendNextTurn(roomId);
            });
        }, 1200);
    }

    // 설명을 회차별 배열 및 통합 문자열로 기록하는 헬퍼
    function recordPlayerDescription(liarGame, playerId, text) {
        if (!liarGame.submissionsByLap) liarGame.submissionsByLap = {};
        if (!Array.isArray(liarGame.submissionsByLap[playerId])) {
            liarGame.submissionsByLap[playerId] = [];
        }
        liarGame.submissionsByLap[playerId].push(text);
        if ((liarGame.maxLaps || 1) > 1) {
            liarGame.submissions[playerId] = liarGame.submissionsByLap[playerId]
                .map((d, idx) => `${idx + 1}차: ${d}`)
                .join(' / ');
        } else {
            liarGame.submissions[playerId] = text;
        }
        return liarGame.submissionsByLap[playerId];
    }

    function recordSpeechTiming(liarGame, playerId) {
        if (!liarGame.speechTimings) liarGame.speechTimings = {};
        if (!Array.isArray(liarGame.speechTimings[playerId])) {
            liarGame.speechTimings[playerId] = [];
        }
        const elapsedSec = liarGame.turnStartedAt
            ? Math.max(1, Math.round((Date.now() - liarGame.turnStartedAt) / 1000))
            : null;
        liarGame.speechTimings[playerId].push(elapsedSec);
        return { elapsedSec, timings: liarGame.speechTimings[playerId] };
    }

    // 다음 플레이어에게 입력 권한을 넘기는 함수
    function sendNextTurn(roomId, skipTransition = false) {
        const room = gameRooms[roomId];
        if (!room || room.status !== 'submission') return;
        room.liarGame.isRolePhaseActive = false;

        const turnOrder = room.liarGame.turnOrder;
        const maxLaps = room.liarGame.maxLaps || 1;
        const currentLap = room.liarGame.currentLap || 1;

        if (room.liarGame.currentTurnIndex >= turnOrder.length) {
            if (currentLap < maxLaps) {
                room.liarGame.currentLap = currentLap + 1;
                room.liarGame.currentTurnIndex = 0;
            } else {
                // 모든 플레이어가 지정된 바퀴 수만큼 입력을 마침 -> 투표 단계로
                proceedToVotingPhase(roomId);
                return;
            }
        }

        const currentIndex = room.liarGame.currentTurnIndex;
        const activeLap = room.liarGame.currentLap || 1;

        // 각 라운드(1차 설명 / 2차 반론) 첫 번째 턴 진입 시 서류 배치 + 페이즈 전환 연출 재생 후 타이머 시작
        if (currentIndex === 0 && !skipTransition) {
            clearLiarTimer(io, gameRooms, roomId);
            const phaseKey = activeLap === 1 ? 'turn1' : 'turn2';
            const transitionDelayMs = activeLap === 1
                ? Math.min(turnOrder.length * 200 + 1800, 3600)
                : 1800;
            io.to(roomId).emit('liar phase transition', {
                phaseKey,
                turnOrder,
                lap: activeLap,
                maxLaps
            });
            room.liarGame.transitionTimeout = setTimeout(() => {
                const curRoom = gameRooms[roomId];
                if (!curRoom || curRoom.status !== 'submission') return;
                curRoom.liarGame.transitionTimeout = null;
                sendNextTurn(roomId, true);
            }, transitionDelayMs);
            return;
        }

        const currentPId = turnOrder[currentIndex];
        const playerName = room.players[currentPId]?.name || '알수없음';

        // 다음 발언자 식별 (오직 다음 1인만 예고)
        let nextPId = null;
        let nextName = '';
        if (currentIndex + 1 < turnOrder.length) {
            nextPId = turnOrder[currentIndex + 1];
            nextName = room.players[nextPId]?.name || '';
        } else if (activeLap < maxLaps) {
            nextPId = turnOrder[0];
            nextName = room.players[nextPId]?.name || '';
        }

        room.liarGame.currentDraft = '';
        room.liarGame.turnStartedAt = Date.now();

        // 전체 유저에게 발언자 및 다음 1인 예고 알림
        io.to(roomId).emit('liar next turn', {
            playerName: playerName,
            playerId: currentPId,
            nextPlayerId: nextPId,
            nextPlayerName: nextName,
            turnOrder: turnOrder,
            isMyTurn: false,
            lap: activeLap,
            maxLaps: maxLaps
        });

        // 해당 인원에게만 "당신 본인의 차례"임을 알림
        io.to(currentPId).emit('liar next turn', {
            playerName: playerName,
            playerId: currentPId,
            nextPlayerId: nextPId,
            nextPlayerName: nextName,
            turnOrder: turnOrder,
            isMyTurn: true,
            lap: activeLap,
            maxLaps: maxLaps
        });

        const phaseLabel = maxLaps > 1 ? `${activeLap}라운드` : `설명`;

        // 턴별 타이머 (20초)
        startLiarTimer(io, gameRooms, roomId, phaseLabel, 20, () => {
            const currentRoom = gameRooms[roomId];
            if (!currentRoom || currentRoom.status !== 'submission') return;
            if (currentRoom.liarGame.turnOrder[currentRoom.liarGame.currentTurnIndex] !== currentPId) return;

            // 시간 초과 시: 작성 중이던 텍스트가 있으면 그대로 제출, 아무것도 안 쳤으면 " " 제출
            const draft = currentRoom.liarGame.currentDraft || '';
            const finalDesc = draft.trim().length > 0 ? draft.trim() : ' ';
            currentRoom.liarGame.currentDraft = '';

            const lapDescs = recordPlayerDescription(currentRoom.liarGame, currentPId, finalDesc);
            const timingInfo = recordSpeechTiming(currentRoom.liarGame, currentPId);
            io.to(roomId).emit('liar hint received', {
                playerName: playerName,
                playerId: currentPId,
                desc: finalDesc,
                lap: activeLap,
                maxLaps: maxLaps,
                lapDescs: lapDescs,
                elapsedSec: timingInfo.elapsedSec,
                timings: timingInfo.timings
            });

            currentRoom.liarGame.currentTurnIndex++;
            sendNextTurn(roomId);
        });
    }

    // 역할 확인 완료 버튼 (전원 확인 시 12초 타이머 즉시 종료 후 진술 시작)
    socket.on('confirm liar role', () => {
        if (isRateLimited(socket, 'liar_confirm_role', 300)) return;
        const room = gameRooms[socket.roomId];
        if (!room || room.status !== 'submission' || !room.liarGame || !room.liarGame.isRolePhaseActive) return;

        if (!room.liarGame.roleConfirmedMap) room.liarGame.roleConfirmedMap = {};
        room.liarGame.roleConfirmedMap[socket.id] = true;

        const activePlayers = (room.liarGame.turnOrder || []).filter(pid => room.players[pid]);
        const confirmedIds = activePlayers.filter(pid => room.liarGame.roleConfirmedMap[pid]);
        const confirmedCount = confirmedIds.length;
        io.to(socket.roomId).emit('liar role confirm update', {
            confirmedCount,
            totalCount: activePlayers.length,
            confirmedIds
        });

        if (activePlayers.length > 0 && confirmedCount >= activePlayers.length) {
            room.liarGame.isRolePhaseActive = false;
            if (room.liarGame.transitionTimeout) {
                clearTimeout(room.liarGame.transitionTimeout);
                room.liarGame.transitionTimeout = null;
            }
            clearLiarTimer(io, gameRooms, socket.roomId);
            sendNextTurn(socket.roomId);
        }
    });

    // 설명 타이핑 실시간 임시 저장 (타임아웃 시 작성 중이던 내용 자동 제출용 - 40자 일치)
    socket.on('liar desc typing', (draftText) => {
        if (isRateLimited(socket, 'liar_desc_typing', 50)) return;
        const room = gameRooms[socket.roomId];
        if (!room || room.status !== 'submission' || !room.liarGame) return;

        const turnOrder = room.liarGame.turnOrder || [];
        const currentIndex = room.liarGame.currentTurnIndex || 0;
        if (turnOrder[currentIndex] !== socket.id) return;

        room.liarGame.currentDraft = sanitizePlainText(draftText, 40);
    });

    // 설명 제출 (순차 턴제 - 40자 일치)
    socket.on('submit description', (desc) => {
        if (isRateLimited(socket, 'liar_submit_desc', 300)) return;
        const room = gameRooms[socket.roomId];
        if (!room || room.status !== 'submission') return;

        const turnOrder = room.liarGame.turnOrder;
        const currentIndex = room.liarGame.currentTurnIndex;

        // 본인 차례인지 확인
        if (turnOrder[currentIndex] !== socket.id) return;

        const cleanDesc = sanitizePlainText(desc, 40);
        if (!cleanDesc) return;

        const activeLap = room.liarGame.currentLap || 1;
        const maxLaps = room.liarGame.maxLaps || 1;
        room.liarGame.currentDraft = '';

        const lapDescs = recordPlayerDescription(room.liarGame, socket.id, cleanDesc);
        const timingInfo = recordSpeechTiming(room.liarGame, socket.id);
        room.liarGame.turnStartedAt = Date.now();
        const playerName = room.players[socket.id]?.name || '알수없음';

        // 설명 즉시 공개 (실시간 중계)
        io.to(socket.roomId).emit('liar hint received', {
            playerName: playerName,
            playerId: socket.id,
            desc: cleanDesc,
            lap: activeLap,
            maxLaps: maxLaps,
            lapDescs: lapDescs,
            elapsedSec: timingInfo.elapsedSec,
            timings: timingInfo.timings
        });

        clearLiarTimer(io, gameRooms, socket.roomId);
        room.liarGame.currentTurnIndex++;
        sendNextTurn(socket.roomId);
    });

    function proceedToVotingPhase(roomId) {
        const room = gameRooms[roomId];
        if (!room) return;

        clearLiarTimer(io, gameRooms, roomId);
        room.status = 'playing'; // 투표 페이즈 진행
        room.liarGame.isTallying = false; // 투표 개시 시 개표 락 리셋

        // 투표 단계 페이즈 전환 연출(2초) 송출 후 타겟 록온 및 45초 타이머 가동
        io.to(roomId).emit('liar phase transition', { phaseKey: 'voting' });
        room.liarGame.transitionTimeout = setTimeout(() => {
            const curRoom = gameRooms[roomId];
            if (!curRoom || curRoom.status !== 'playing') return;
            curRoom.liarGame.transitionTimeout = null;

            io.to(roomId).emit('liar voting phase start');

            // 투표 시간 45초 제어
            startLiarTimer(io, gameRooms, roomId, "라이어 투표", 45, () => {
                const currentRoom = gameRooms[roomId];
                if (!currentRoom || currentRoom.status !== 'playing') return;

                // 현재 라운드 참여자(turnOrder) 중 아직 방에 남아있는 사람만 추출
                const activeVoters = currentRoom.liarGame.turnOrder.filter(pid => currentRoom.players[pid]);
                let hasForcedVote = false;
                
                for (let pid of activeVoters) {
                    if (!currentRoom.liarGame.votes[pid]) {
                        // 본인을 제외한 무작위 대상 선택
                        const otherPlayers = activeVoters.filter(p => p !== pid);
                        const randomTarget = otherPlayers[Math.floor(Math.random() * otherPlayers.length)] || pid;
                        currentRoom.liarGame.votes[pid] = randomTarget;
                        hasForcedVote = true;
                        io.to(roomId).emit('system message', `${currentRoom.players[pid]?.name || '알수없음'}님이 시간 초과로 강제 기권(무작위 지목) 처리되었습니다.`);
                    }
                }
                
                if (hasForcedVote) {
                    io.to(roomId).emit('vote updated', currentRoom.liarGame.votes);
                }
                tallyVotesAndProceed(io, gameRooms, roomId);
            });
        }, 2000);
    }

    // 라이어 지목(투표)
    socket.on('vote liar', (targetId) => {
        if (isRateLimited(socket, 'liar_vote', 200)) return;
        const room = gameRooms[socket.roomId];
        if (!room || room.status !== 'playing' || !room.liarGame || room.liarGame.isTallying) return;

        if (!targetId || typeof targetId !== 'string' || !room.players[targetId]) return;

        // 본인 투표 방지
        if (targetId === socket.id) {
            socket.emit('system message', '본인에게는 투표할 수 없습니다!');
            return;
        }

        // 투표 기록
        room.liarGame.votes[socket.id] = targetId;
        const voterName = room.players[socket.id]?.name || '알수없음';

        io.to(socket.roomId).emit('liar player voted', socket.id);
        io.to(socket.roomId).emit('vote updated', room.liarGame.votes); // 중간 결과 UI 업데이트용

        // 전원 투표 완료 시 결과 집계
        const activeVoterCount = room.liarGame.turnOrder.filter(pid => room.players[pid]).length;
        if (Object.keys(room.liarGame.votes).length >= activeVoterCount) {
            clearLiarTimer(io, gameRooms, socket.roomId);
            tallyVotesAndProceed(io, gameRooms, socket.roomId);
        }
    });


    // 라이어 최후 변론 실시간 타이핑 중계
    socket.on('final guess typing', (partialWord) => {
        if (isRateLimited(socket, 'liar_final_typing', 60)) return;
        const room = gameRooms[socket.roomId];
        if (!room || room.status !== 'final_guess') return;
        if (socket.id !== room.liarGame.liarId) return;

        const cleanPartial = sanitizePlainText(partialWord, 20);
        // 라이어를 제외한 나머지 사람들에게 브로드캐스트
        socket.to(socket.roomId).emit('final guess typing update', { partialWord: cleanPartial });
    });

    // 라이어 최후 변론 제출
    socket.on('submit final guess', (guessWord) => {
        if (isRateLimited(socket, 'liar_final_submit', 300)) return;
        const room = gameRooms[socket.roomId];
        if (!room || room.status !== 'final_guess') return;
        if (socket.id !== room.liarGame.liarId) return;

        const cleanGuess = sanitizePlainText(guessWord, 20);
        clearLiarTimer(io, gameRooms, socket.roomId); // 정답 제출 완료 시 타이머 즉시 정지
        room.status = 'final_guess_result';

        let citizensWon = false;
        let resultMsg = "";

        // 정답 판정: 유의어/오타 방지를 위해 모든 띄어쓰기(\s)를 지우고 소문자로 변환 후 비교
        const normalizeStr = (str) => typeof str === 'string' ? str.replace(/\s+/g, '').toLowerCase() : "";
        const isCorrect = (normalizeStr(cleanGuess) === normalizeStr(room.liarGame.word));

        if (isCorrect) {
            resultMsg = `라이어가 정답을 맞췄습니다! 라이어의 승리입니다.`;
            // 정답을 맞춘 라이어 1점 획득
            room.liarGame.scores[socket.id] = (room.liarGame.scores[socket.id] || 0) + 1;
        } else {
            resultMsg = `라이어가 오답을 제출했습니다. (정답: ${room.liarGame.word}) 시민들이 승리했습니다!`;
            citizensWon = true;

            // 옵션1 룰: "라이어를 정확히 지목한 유저만 1점 부여"
            for (let voter in room.liarGame.votes) {
                if (room.liarGame.votes[voter] === room.liarGame.liarId && voter !== room.liarGame.liarId) {
                    room.liarGame.scores[voter] = (room.liarGame.scores[voter] || 0) + 1;
                }
            }
        }

        const liarName = room.players[room.liarGame.liarId]?.name || '라이어';
        const realWord = room.liarGame.word;
        const targetRoomId = socket.roomId;

        io.to(targetRoomId).emit('final guess result', {
            guessWord: cleanGuess,
            realWord: realWord,
            isCorrect: isCorrect,
            liarName: liarName
        });

        room.liarGame.revealTimeout = setTimeout(() => {
            const latestRoom = gameRooms[targetRoomId];
            if (!latestRoom || latestRoom.status !== 'final_guess_result' || !latestRoom.liarGame) return;
            latestRoom.liarGame.revealTimeout = null;

            handleRoundEnd(io, gameRooms, targetRoomId, {
                message: resultMsg,
                liarName: latestRoom.players[latestRoom.liarGame.liarId]?.name || liarName,
                word: realWord,
                citizensWon: citizensWon,
                votes: latestRoom.liarGame.votes,
                finalGuess: cleanGuess,
                finalGuessCorrect: isCorrect
            });
        }, 2300);
    });


    socket.on('restart liar game', () => {
        const room = gameRooms[socket.roomId];
        if (!room) return;
        if (room.hostId !== socket.id) return;
        if (room.status !== 'WAITING') return;

        clearLiarTimer(io, gameRooms, socket.roomId); // 재시작 시 기존 타이머 지우기

        // 상태 초기화 (아직 결과 확인 중인 다른 플레이어의 confirmedResult === false는 유지)
        room.status = 'WAITING';
        room.liarGame = {
            scores: {},
            liarId: null, category: null, word: null, votes: {}, submissions: {}, submissionsByLap: {},
            liarHistory: [], // 최근 라이어 이력 완벽 소거
            lastRoundResult: null
        };
        for (let pid in room.players) {
            room.liarGame.scores[pid] = 0;
        }
        if (room.players[socket.id]) {
            room.players[socket.id].confirmedResult = true;
        }

        io.to(socket.roomId).emit('game restarted');
        io.to(socket.roomId).emit('lobby settings updated', {
            bingo: room.bingoSettings || { winLines: 3, turnOrder: 'host_first', turnTimeLimit: 15, topic: '', useEvents: true },
            liar: room.liarSettings || { winTarget: 3, descRounds: 2, selectedCategories: [] },
            bomb: room.bombSettings || { hearts: 3, subMode: 'random', showTimer: true, timerRange: 'medium', selectedCategories: [] }
        });
        io.to(socket.roomId).emit('update scores', room.liarGame.scores, room.liarGameConfig?.winTarget || 3);
        io.to(socket.roomId).emit('system message', '방장이 게임을 완전히 초기화했습니다. 설정을 확인하고 다시 시작해주세요.');
    });

    // (미사용 구형 이모지 리액션 핸들러 제거됨)
}

// ================= 세션 복구 및 예외 방어 외부 노출 헬퍼 =================

// 1. 재접속한 클라이언트를 위한 0초 상태 복원 패킷 빌더
function buildLiarRecoveryData(room, socketId) {
    if (!room || !room.liarGame) return null;

    const lg = room.liarGame;
    const isLiar = (socketId === lg.liarId);
    let myWord = null;

    if (isLiar) {
        if (lg.subMode === 'word') {
            myWord = lg.liarWord;
        } else {
            // 클래식 모드 라이어는 정답 비공개 (단, 라운드 종료 시 공개)
            myWord = (room.status === 'ROUND_OVER') ? lg.word : null;
        }
    } else {
        myWord = lg.word;
    }

    const currentTurnId = (lg.turnOrder && lg.currentTurnIndex !== undefined) ? lg.turnOrder[lg.currentTurnIndex] : null;
    const currentTurnPlayer = currentTurnId ? room.players[currentTurnId] : null;

    return {
        status: room.status,
        isLiar: isLiar,
        word: myWord,
        category: lg.category,
        subMode: lg.subMode || 'classic',
        maxLaps: lg.maxLaps || 1,
        currentLap: lg.currentLap || 1,
        submissions: lg.submissions || {},
        submissionsByLap: lg.submissionsByLap || {},
        turnOrder: lg.turnOrder || [],
        currentTurnIndex: lg.currentTurnIndex || 0,
        currentTurnId: currentTurnId,
        currentTurnName: currentTurnPlayer ? currentTurnPlayer.name : '',
        isMyTurn: (currentTurnId === socketId),
        isRolePhaseActive: !!lg.isRolePhaseActive,
        confirmedIds: lg.confirmedPlayers ? Array.from(lg.confirmedPlayers) : [],
        speechTimings: lg.speechTimings || {},
        votes: lg.votes || {},
        hasVoted: !!(lg.votes && lg.votes[socketId]),
        liarId: (room.status === 'final_guess' || room.status === 'ROUND_OVER') ? lg.liarId : null,
        liarName: (room.status === 'final_guess' || room.status === 'ROUND_OVER') ? (room.players[lg.liarId]?.name || '') : '',
        timeLeft: lg.timeLeft || 0,
        timerPhase: lg.timerPhase || '',
        scores: lg.scores || {},
        winTarget: room.liarGameConfig?.winTarget || 3,
        lastRoundResult: (room.status === 'ROUND_OVER') ? lg.lastRoundResult : null
    };
}

// 2. 라이어 게임 진행 중 플레이어 중도 이탈/탈주 예외 처리기
function handleLiarPlayerDisconnect(io, gameRooms, roomId, leavingSocketId, leavingPlayerName) {
    const room = gameRooms[roomId];
    if (!room || !room.liarGame) return;

    const remainingPlayers = Object.keys(room.players);

    // 1) 최소 인원(3명) 미만 도달 시 게임 안전 종료
    if (remainingPlayers.length < 3) {
        if (room.liarGame.timerInterval) {
            clearInterval(room.liarGame.timerInterval);
            room.liarGame.timerInterval = null;
        }
        if (room.liarGame.transitionTimeout) {
            clearTimeout(room.liarGame.transitionTimeout);
            room.liarGame.transitionTimeout = null;
        }
        if (room.liarGame.showdownTimeout) {
            clearTimeout(room.liarGame.showdownTimeout);
            room.liarGame.showdownTimeout = null;
        }
        if (room.liarGame.revealTimeout) {
            clearTimeout(room.liarGame.revealTimeout);
            room.liarGame.revealTimeout = null;
        }
        io.to(roomId).emit('liar timer clear');

        room.mode = 'lobby';
        room.status = 'WAITING';
        room.lobbyVotes = { bingo: 0, liar: 0 };
        room.votedUsers = {};
        delete room.liarGame;

        io.to(roomId).emit('action failed', `인원이 부족하여 라이어 게임이 종료되었습니다. (최소 3명 필요)`);
        io.to(roomId).emit('game changed', 'lobby');
        io.to(roomId).emit('update user list', getSortedUserList(room));
        return;
    }

    if (room.status === 'WAITING') return;

    // 2) 라이어가 중도 탈주한 경우 -> 시민 즉시 승리 처리
    if (leavingSocketId === room.liarGame.liarId) {
        if (room.liarGame.timerInterval) {
            clearInterval(room.liarGame.timerInterval);
            room.liarGame.timerInterval = null;
        }
        if (room.liarGame.transitionTimeout) {
            clearTimeout(room.liarGame.transitionTimeout);
            room.liarGame.transitionTimeout = null;
        }
        if (room.liarGame.showdownTimeout) {
            clearTimeout(room.liarGame.showdownTimeout);
            room.liarGame.showdownTimeout = null;
        }
        if (room.liarGame.revealTimeout) {
            clearTimeout(room.liarGame.revealTimeout);
            room.liarGame.revealTimeout = null;
        }
        io.to(roomId).emit('liar timer clear');

        io.to(roomId).emit('system message', `라이어였던 ${leavingPlayerName}님이 연결을 종료하여 시민들의 승리로 종료되었습니다.`);

        // 생존 시민 전원에게 1점씩 가산
        for (let pid of remainingPlayers) {
            room.liarGame.scores[pid] = (room.liarGame.scores[pid] || 0) + 1;
        }

        // 라운드 종료 통보 (내부 handleRoundEnd 모사)
        const target = room.liarGameConfig?.winTarget || 3;
        io.to(roomId).emit('update scores', room.liarGame.scores, target);

        let finalWinner = null;
        for (let pid of remainingPlayers) {
            if (room.liarGame.scores[pid] >= target) {
                finalWinner = {
                    id: pid,
                    name: room.players[pid]?.name,
                    color: room.players[pid]?.color || '#FC944D',
                    costume: room.players[pid]?.costume || []
                };
                break;
            }
        }

        const resultData = {
            message: `라이어(${leavingPlayerName})의 연결 종료로 시민들이 승리했습니다!`,
            liarName: leavingPlayerName,
            word: room.liarGame.word,
            citizensWon: true,
            votes: room.liarGame.votes || {},
            isFinalGameOver: !!finalWinner,
            winner: finalWinner,
            turnOrder: room.liarGame.turnOrder,
            playerNames: {},
            submissions: room.liarGame.submissions,
            submissionsByLap: room.liarGame.submissionsByLap || {},
            maxLaps: room.liarGame.maxLaps || 1,
            subMode: room.liarGame.subMode,
            liarWord: room.liarGame.liarWord,
            stats: remainingPlayers.map(pid => ({
                id: pid,
                name: room.players[pid]?.name,
                color: room.players[pid]?.color || '#FC944D',
                costume: room.players[pid]?.costume || [],
                score: room.liarGame.scores[pid] || 0,
                correctCount: 1,
                citizenRounds: 1,
                voteCorrectRate: 100,
                stat2Text: '100% (1/1)',
                isLiar: false
            }))
        };

        room.status = finalWinner ? 'WAITING' : 'ROUND_OVER';
        room.liarGame.lastRoundResult = resultData;
        io.to(roomId).emit('round over', resultData);
        return;
    }

    // 3) 발언 단계('submission')에서 발언자가 이탈한 경우
    if (room.status === 'submission') {
        const turnOrder = room.liarGame.turnOrder || [];
        const currentIndex = room.liarGame.currentTurnIndex || 0;
        const currentTurnId = turnOrder[currentIndex];

        // 턴 오더에서 제거
        room.liarGame.turnOrder = turnOrder.filter(id => id !== leavingSocketId);

        if (currentTurnId === leavingSocketId) {
            // 현재 발언자가 나간 경우: 타이머 리셋 후 턴 자동 승계
            if (room.liarGame.timerInterval) {
                clearInterval(room.liarGame.timerInterval);
                room.liarGame.timerInterval = null;
            }
            io.to(roomId).emit('liar timer clear');
            room.liarGame.currentDraft = '';
        room.liarGame.turnStartedAt = Date.now();
            io.to(roomId).emit('system message', `${leavingPlayerName}님의 이탈로 발언 턴이 다음 사람에게 넘어갑니다.`);

            const maxLaps = room.liarGame.maxLaps || 1;
            const currentLap = room.liarGame.currentLap || 1;

            if (room.liarGame.currentTurnIndex >= room.liarGame.turnOrder.length) {
                if (currentLap < maxLaps && room.liarGame.turnOrder.length > 0) {
                    room.liarGame.currentLap = currentLap + 1;
                    room.liarGame.currentTurnIndex = 0;
                    io.to(roomId).emit('liar phase transition', { phaseKey: 'turn2' });
                } else {
                    // 전원 발언 완료 -> 투표 단계로 진입
                    room.status = 'playing';
                    room.liarGame.isTallying = false;
                    io.to(roomId).emit('liar phase transition', { phaseKey: 'voting' });
                    if (room.liarGame.transitionTimeout) clearTimeout(room.liarGame.transitionTimeout);
                    room.liarGame.transitionTimeout = setTimeout(() => {
                        const curRoom = gameRooms[roomId];
                        if (!curRoom || curRoom.status !== 'playing') return;
                        curRoom.liarGame.transitionTimeout = null;
                        io.to(roomId).emit('liar voting phase start');
                    }, 2000);
                    return;
                }
            }

            const nextId = room.liarGame.turnOrder[room.liarGame.currentTurnIndex];
            const nextPlayer = room.players[nextId];
            const activeLap = room.liarGame.currentLap || 1;
            const nextName = nextPlayer ? nextPlayer.name : '알수없음';

            io.to(roomId).emit('liar next turn', {
                playerId: nextId,
                playerName: nextName,
                isMyTurn: false,
                lap: activeLap,
                maxLaps: maxLaps
            });
            io.to(nextId).emit('liar next turn', {
                playerId: nextId,
                playerName: nextName,
                isMyTurn: true,
                lap: activeLap,
                maxLaps: maxLaps
            });

            // 새 발언자 20초 타이머 가동
            const phaseLabel = maxLaps > 1 ? `${activeLap}차 설명 · ${nextName}` : `${nextName} 설명`;
            room.liarGame.timeLeft = 20;
            room.liarGame.timerPhase = phaseLabel;
            io.to(roomId).emit('liar timer tick', { phase: phaseLabel, timeLeft: 20 });
            room.liarGame.timerInterval = setInterval(() => {
                const curRoom = gameRooms[roomId];
                if (!curRoom || !curRoom.liarGame || curRoom.status !== 'submission') return;
                curRoom.liarGame.timeLeft--;
                if (curRoom.liarGame.timeLeft > 0) {
                    io.to(roomId).emit('liar timer tick', { phase: phaseLabel, timeLeft: curRoom.liarGame.timeLeft });
                } else {
                    clearInterval(curRoom.liarGame.timerInterval);
                    curRoom.liarGame.timerInterval = null;
                    io.to(roomId).emit('liar timer clear');

                    const draft = curRoom.liarGame.currentDraft || '';
                    const finalDesc = draft.trim().length > 0 ? draft.trim() : ' ';
                    curRoom.liarGame.currentDraft = '';
                    if (!curRoom.liarGame.submissionsByLap) curRoom.liarGame.submissionsByLap = {};
                    if (!Array.isArray(curRoom.liarGame.submissionsByLap[nextId])) curRoom.liarGame.submissionsByLap[nextId] = [];
                    curRoom.liarGame.submissionsByLap[nextId].push(finalDesc);
                    curRoom.liarGame.submissions[nextId] = maxLaps > 1
                        ? curRoom.liarGame.submissionsByLap[nextId].map((d, idx) => `${idx + 1}차: ${d}`).join(' / ')
                        : finalDesc;

                    io.to(roomId).emit('liar hint received', {
                        playerName: nextName,
                        playerId: nextId,
                        desc: finalDesc,
                        lap: activeLap,
                        maxLaps: maxLaps,
                        lapDescs: curRoom.liarGame.submissionsByLap[nextId]
                    });
                    curRoom.liarGame.currentTurnIndex++;
                }
            }, 1000);
        } else {
            // 아직 발언 전이거나 이미 발언한 사람이 나간 경우: 인덱스 보정
            const removedIndex = turnOrder.indexOf(leavingSocketId);
            if (removedIndex !== -1 && removedIndex < currentIndex) {
                room.liarGame.currentTurnIndex = Math.max(0, room.liarGame.currentTurnIndex - 1);
            }
        }
    }

    // 4) 투표 단계('playing')에서 유저가 이탈한 경우
    if (room.status === 'playing') {
        if (room.liarGame.votes) {
            delete room.liarGame.votes[leavingSocketId];
        }

        // 남은 유저들이 전원 투표했는지 검사
        const activeVoters = (room.liarGame.turnOrder || []).filter(pid => room.players[pid]);
        const allVoted = activeVoters.length > 0 && activeVoters.every(pid => room.liarGame.votes && room.liarGame.votes[pid]);

        if (allVoted) {
            // 전원 투표 완료 시 개표 즉시 트리거 (중복 방지 락 적용)
            if (!room.liarGame.isTallying) {
                if (room.liarGame.timerInterval) {
                    clearInterval(room.liarGame.timerInterval);
                    room.liarGame.timerInterval = null;
                }
                io.to(roomId).emit('vote updated', room.liarGame.votes);
                io.to(roomId).emit('system message', '모든 생존 플레이어가 투표를 마쳤습니다! 개표를 진행합니다.');
                tallyVotesAndProceed(io, gameRooms, roomId);
            }
        } else {
            io.to(roomId).emit('vote updated', room.liarGame.votes || {});
        }
    }
}

module.exports = function(io, socket, gameRooms) {
    liarSocketHandler(io, socket, gameRooms);
};

module.exports.buildLiarRecoveryData = buildLiarRecoveryData;
module.exports.handleLiarPlayerDisconnect = handleLiarPlayerDisconnect;
module.exports.clearLiarTimer = clearLiarTimer;

