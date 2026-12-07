const { getSortedUserList, updateReadyStatus } = require('./utils');

function checkBingoLines(board, calledNumbers) {
    const normalize = (str) => String(str).replace(/\s+/g, '').trim().toLowerCase();
    const calledSet = new Set(calledNumbers.map(normalize));
    const isLine = (indices) => indices.every(idx => calledSet.has(normalize(board[idx])));
    let lines = 0;
    for (let i = 0; i < 5; i++) if (isLine([i * 5, i * 5 + 1, i * 5 + 2, i * 5 + 3, i * 5 + 4])) lines++;
    for (let i = 0; i < 5; i++) if (isLine([i, i + 5, i + 10, i + 15, i + 20])) lines++;
    if (isLine([0, 6, 12, 18, 24])) lines++;
    if (isLine([4, 8, 12, 16, 20])) lines++;
    return lines;
}

function broadcastBingoProgress(io, room, roomId) {
    const progressMap = {};
    Object.values(room.players).forEach(p => {
        if (p.board) progressMap[p.id] = checkBingoLines(p.board, room.calledNumbers);
    });
    io.to(roomId).emit('bingo progress update', progressMap);
}

function countCheckedCells(board, calledNumbers) {
    if (!Array.isArray(board) || !Array.isArray(calledNumbers)) return 0;
    const normalize = (str) => String(str).replace(/\s+/g, '').trim().toLowerCase();
    const calledSet = new Set(calledNumbers.map(normalize));
    return board.filter(cell => calledSet.has(normalize(cell))).length;
}

function endGame(io, room, roomId, winnerName) {
    if (room.numberInterval) clearInterval(room.numberInterval);
    if (room.turnTimer) clearTimeout(room.turnTimer);
    if (room.blackholeTimer) {
        clearTimeout(room.blackholeTimer);
        room.blackholeTimer = null;
    }
    room.awaitingBlackholeTarget = false;

    const useEvents = room.useEvents !== undefined ? room.useEvents : true;
    const isDraw = (winnerName === '무승부');

    // Collect stats with multi-tier sorting
    const rawStats = Object.values(room.players).map(p => ({
        id: p.id,
        name: p.name,
        color: p.color || '#FC944D',
        costume: p.costume || [],
        bingoCount: checkBingoLines(p.board, room.calledNumbers),
        eventUsed: p.usedEventCount || 0,
        checkedCount: countCheckedCells(p.board, room.calledNumbers)
    })).sort((a, b) => {
        if (!isDraw) {
            if (a.name === winnerName) return -1;
            if (b.name === winnerName) return 1;
        }
        if (b.bingoCount !== a.bingoCount) return b.bingoCount - a.bingoCount;
        if (useEvents) {
            if (a.eventUsed !== b.eventUsed) return a.eventUsed - b.eventUsed;
        }
        if (b.checkedCount !== a.checkedCount) return b.checkedCount - a.checkedCount;
        const orderA = room.joinOrder ? room.joinOrder.indexOf(a.id) : 0;
        const orderB = room.joinOrder ? room.joinOrder.indexOf(b.id) : 0;
        return orderA - orderB;
    });

    // 공동 순위(rank) 및 우승 행 강조(isWinner) 계산
    const isSameScore = (a, b) => {
        if (a.bingoCount !== b.bingoCount) return false;
        return useEvents ? (a.eventUsed === b.eventUsed) : (a.checkedCount === b.checkedCount);
    };

    const stats = [];
    rawStats.forEach((item, idx) => {
        let rank = idx + 1;
        if (idx > 0) {
            const prev = stats[idx - 1];
            // 단독 우승자(idx 0, !isDraw)는 선착순 빙고 달성자이므로 2위와 동점이어도 1위 단독 유지
            const canTieWithPrev = isDraw || idx > 1;
            if (canTieWithPrev && isSameScore(item, prev)) {
                rank = prev.rank;
            }
        }
        const isWinner = isDraw ? (rank === 1) : (item.name === winnerName);
        stats.push({ ...item, rank, isWinner });
    });

    // 우승자 객체 찾기 (무승부일 경우 선두 플레이어의 아바타/색상을 대표로 표시)
    const winnerPlayer = Object.values(room.players).find(p => p.name === winnerName) || stats[0];
    const winnerColor = winnerPlayer ? (winnerPlayer.color || '#FC944D') : '#FC944D';
    const winnerCostume = winnerPlayer ? (winnerPlayer.costume || []) : [];

    io.to(roomId).emit('game over', { 
        winner: { name: winnerName, color: winnerColor, costume: winnerCostume, isDraw }, 
        stats,
        useEvents
    });

    room.gameStarted = false;
    room.status = 'WAITING';
    room.readyCount = 0;
    room.calledNumbers = [];
    room.lockedWords = {};
    room.timeWarpRemaining = 0;
    room.turnTimer = null;

    Object.values(room.players).forEach(p => {
        p.ready = false;
        p.board = [];
        p.isSkipped = false;
        p.skipCount = 0;
        p.usedEventCount = 0;
        p.confirmedResult = false; // [작업 3] 게임 종료 시 모든 참여자 확인 미완료 상태로 세팅
    });

    io.to(roomId).emit('update user list', getSortedUserList(room));
    io.to(roomId).emit('game status update', { started: false });
    updateReadyStatus(io, room, roomId);
}

function resolveFullBoardWinner(room) {
    let maxLines = -1;
    let leaders = [];

    Object.values(room.players).forEach(p => {
        const lines = checkBingoLines(p.board, room.calledNumbers);
        if (lines > maxLines) {
            maxLines = lines;
            leaders = [p.name];
        } else if (lines === maxLines) {
            leaders.push(p.name);
        }
    });

    if (leaders.length === 1) {
        return leaders[0]; // 빙고 줄 수가 가장 많은 단독 1등 승리
    }
    return '무승부'; // 빙고 줄 수가 같은 공동 1등이면 무승부
}

module.exports = {
    checkBingoLines,
    broadcastBingoProgress,
    endGame,
    resolveFullBoardWinner
};
