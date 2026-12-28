// Store only indices and short fingerprints, not a second copy of the user's story.
// The fingerprint detects edited/swiped/deleted messages before a retry can write
// memory for the wrong interval. It is not a cryptographic security primitive.
function fingerprint(message) {
    if (!message || typeof message.mes !== 'string' || !message.mes.trim() || message.extra?.mnema_arc_id) return null;
    const source = JSON.stringify([message.name || '', message.send_date || '', Boolean(message.is_user), message.mes]);
    let hash = 2166136261;
    for (let i = 0; i < source.length; i++) hash = Math.imul(hash ^ source.charCodeAt(i), 16777619);
    return source.length + ':' + (hash >>> 0).toString(16);
}

export function captureInterval(chat, state, indices, options = {}) {
    if (!indices.length || indices.some(index => !Number.isInteger(index) || !fingerprint(chat[index]))) return null;
    const note = Number.isInteger(options.replaceNote) ? state.pending.eventNotes[options.replaceNote] : null;
    return {
        version: 1,
        indices: [...indices],
        fingerprints: indices.map(index => fingerprint(chat[index])),
        note: note ? { createdAt: note.createdAt ?? null, range: [...note.range] } : null,
        detectArcEnd: options.detectArcEnd !== false,
    };
}

// Resolve the exact original selection, independently of newly appended messages
// and of the current analysis interval setting.
export function resolveInterval(chat, state, failed = state?.failedInterval) {
    if (failed?.version !== 1 || !Array.isArray(failed.indices) || !failed.indices.length || !Array.isArray(failed.fingerprints) || failed.fingerprints.length !== failed.indices.length) return null;
    const indices = failed.indices;
    if (indices.some((index, i) => !Number.isInteger(index) || index < 0 || (i > 0 && index <= indices[i - 1]) || fingerprint(chat[index]) !== failed.fingerprints[i] || chat[index]?.is_system)) return null;
    const pending = new Set(state.pending.messageIndices);
    const archived = new Set(state.arcs.flatMap(arc => arc.messageIndices || []));
    if (indices.some(index => archived.has(index))) return null;
    let replaceNote = null;
    if (failed.note) {
        const { range, createdAt } = failed.note;
        if (!Array.isArray(range) || indices.some(index => !pending.has(index))) return null;
        replaceNote = state.pending.eventNotes.findIndex(note => (note.createdAt ?? null) === createdAt && note.range?.[0] === range[0] && note.range?.[1] === range[1]);
        if (replaceNote < 0) return null;
    } else if (indices.some(index => pending.has(index) || (index <= state.processedThrough && !(index === 0 && !chat[index].is_user)))) {
        return null;
    }
    return { indices: [...indices], options: { detectArcEnd: failed.detectArcEnd !== false, ...(replaceNote !== null ? { replaceNote } : {}) } };
}

// Inserting/removing a Mnema summary shifts source indices, but does not change
// the actual message fingerprints. A genuine deletion/edit is checked separately.
export function shiftFailedInterval(state, fromIndex, delta) {
    const failed = state.failedInterval;
    if (!failed || !Array.isArray(failed.indices)) return;
    const shift = index => index >= fromIndex ? index + delta : index;
    failed.indices = failed.indices.map(shift);
    if (Array.isArray(failed.note?.range)) failed.note.range = failed.note.range.map(shift);
}
