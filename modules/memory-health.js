// Local, conservative diagnostics. Size is estimated from Unicode characters,
// not a model's context limit: a long story is not itself a problem.
export const textSize = value => Array.from(String(value || '')).length;
export const estimateTokens = value => Math.ceil(textSize(value) / 4);
const paragraphs = text => String(text || '').split(/\n\s*\n/).map(x => x.trim()).filter(Boolean);

export function deduplicateSummary(text) {
    const seen = new Set();
    let duplicates = 0;
    const retained = paragraphs(text).filter(part => {
        // Only exact, substantial paragraphs in the SAME arc. Never dedupe
        // repeated events across distinct points on the timeline.
        if (part.length < 60) return true;
        const key = part.replace(/\s+/g, ' ');
        if (seen.has(key)) { duplicates++; return false; }
        seen.add(key);
        return true;
    });
    return { duplicates, summary: duplicates ? retained.join('\n\n') : String(text || '') };
}

export function inspectMemory(state, chat, { arcText = arc => arc.summary, factsEnabled = true, liveMemory = '', previous = null } = {}) {
    const active = (state?.arcs || []).filter(arc => arc.active !== false);
    const story = (chat || []).filter(message => !message?.extra?.mnema_arc_id);
    const storyChars = story.reduce((sum, message) => sum + textSize(message?.mes), 0);
    const memoryChars = active.reduce((sum, arc) => sum + textSize(arcText(arc)), 0) + textSize(liveMemory);
    const candidates = active.flatMap(arc => {
        const { duplicates, summary } = deduplicateSummary(arc.summary);
        const indices = [...new Set(arc.messageIndices || [])];
        const source = indices.map(i => chat[i]);
        const complete = source.length && source.every(message => message && !message.extra?.mnema_arc_id);
        const sourceChars = complete ? source.reduce((sum, message) => sum + textSize(message.mes), 0) : 0;
        const chars = textSize(arc.summary);
        // Relative compression and a minimum sample size; no universal token cap.
        const oversized = sourceChars >= 1000 && chars >= 600 && chars / sourceChars >= 0.6;
        return duplicates || oversized ? [{ id: arc.id, title: arc.title, duplicates, summary, oversized, sourceChars, chars }] : [];
    });
    const pending = state?.pending?.eventNotes || [];
    const pendingChars = pending.reduce((sum, note) => sum + textSize(note.summary), 0);
    const facts = factsEnabled ? state?.importantFacts?.entries || [] : [];
    const unlocked = facts.filter(fact => !fact.locked).length;
    // A dense register is a review signal only; not a reason to delete facts.
    const denseFacts = unlocked >= 16;
    const growth = previous?.storyChars > 0 && previous.memoryChars > 0 && storyChars >= previous.storyChars
        ? Math.round((memoryChars / previous.memoryChars - 1) * 100) : null;
    const abnormalGrowth = growth !== null && memoryChars - previous.memoryChars >= 400
        && memoryChars / Math.max(1, storyChars) > 1.5 * (previous.memoryChars / previous.storyChars);
    return { memoryChars, storyChars, tokens: Math.ceil(memoryChars / 4), candidates, pendingChars, unlocked, denseFacts, growth, abnormalGrowth };
}

export function validCompression(before, after) {
    return typeof after === 'string' && after.trim().length > 0
        && textSize(after.trim()) <= textSize(before) * 0.9;
}
