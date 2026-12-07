const AVATARS = ['🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐨', '🐯', '🦁', '🐮', '🐷', '🐸', '🐵'];

function shuffleArray(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

function sortTurnOrder(room) {
    let order = (room.slots || [])
        .filter(id => id && room.players[id]);
    if (order.length === 0) {
        order = [...room.joinOrder].filter(id => room.players[id]);
    }

    switch (room.turnOrderOption) {
        case 'random': return shuffleArray([...order]);
        case 'join_desc': return [...order].reverse();
        case 'join_asc': return [...order];
        case 'host_first': default:
            order = order.filter(id => id !== room.hostId);
            order.unshift(room.hostId);
            return order;
    }
}

function getSortedUserList(room) {
    if (!room.slots) {
        room.slots = new Array(8).fill(null);
        const pids = Object.keys(room.players || {});
        pids.forEach((pid, idx) => {
            if (idx < 8) room.slots[idx] = pid;
        });
    }

    if ((room.status === 'PLAYING' || room.status === 'INPUTTING') && room.turnOrder && room.turnOrder.length > 0) {
        return room.turnOrder
            .filter(id => room.players[id])
            .map(id => {
                const p = { ...room.players[id] };
                delete p.disconnectTimeout;
                p.slotIndex = room.slots.indexOf(id);
                p.isHost = (id === room.hostId);
                p.isBot = (typeof p.clientId === 'string' && p.clientId.startsWith('devbot_'));
                return p;
            });
    }

    const list = [];
    for (let i = 0; i < 8; i++) {
        const pid = room.slots[i];
        if (pid && room.players[pid]) {
            const p = { ...room.players[pid] };
            delete p.disconnectTimeout;
            p.slotIndex = i;
            p.isHost = (pid === room.hostId);
            p.isBot = (typeof p.clientId === 'string' && p.clientId.startsWith('devbot_'));
            list.push(p);
        }
    }
    return list;
}

function updateReadyStatus(io, room, roomId) {
    const playerList = Object.values(room.players);
    const totalCount = playerList.length;
    const readyCount = playerList.filter(p => p.ready).length;
    io.to(roomId).emit('update ready status', { ready: readyCount, total: totalCount });
}

function isRateLimited(socket, eventKey, minIntervalMs) {
    if (!socket) return false;
    if (!socket._rateLimits) socket._rateLimits = {};
    const now = Date.now();
    const last = socket._rateLimits[eventKey] || 0;
    if (now - last < minIntervalMs) {
        return true;
    }
    socket._rateLimits[eventKey] = now;
    return false;
}

function sanitizePlainText(raw, maxLen = 50) {
    if (raw === null || raw === undefined) return '';
    return String(raw)
        .normalize('NFC')
        .replace(/\p{M}/gu, '')
        .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202F\u2060-\u206F\uFEFF]/g, '')
        .trim()
        .slice(0, maxLen);
}

const LEGACY_COLOR_MAP = {
    '#55B4E0': '#3B82F6',
    '#50C9A0': '#22C55E',
    '#4ADE80': '#22C55E',
    '#A78BFA': '#8B5CF6',
    '#F472B6': '#EC4899',
    '#F87171': '#EF4444',
    '#FBBF24': '#FACC15'
};

function sanitizeColor(raw) {
    if (typeof raw === 'string' && /^#[0-9A-Fa-f]{6}$/.test(raw.trim())) {
        const upper = raw.trim().toUpperCase();
        return LEGACY_COLOR_MAP[upper] || upper;
    }
    return '#FC944D';
}

function sanitizeCostume(raw) {
    if (!Array.isArray(raw)) return [];
    return raw
        .filter(item => typeof item === 'string' && /^[a-zA-Z0-9_-]{1,30}$/.test(item.trim()))
        .map(item => item.trim())
        .slice(0, 10);
}

module.exports = {
    AVATARS,
    shuffleArray,
    sortTurnOrder,
    getSortedUserList,
    updateReadyStatus,
    isRateLimited,
    sanitizePlainText,
    sanitizeColor,
    sanitizeCostume
};
