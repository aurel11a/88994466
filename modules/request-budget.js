// Budgets are UTF-8 bytes, not JS code units or a claim about a model's tokenizer.
// Only working copies are reduced; the stored chat and memory are never trimmed.
const encoder = new TextEncoder();
export const byteLength = value => encoder.encode(String(value ?? '')).length;
export const STORY_BYTES = 16000;

export function clipText(value, limit) {
    const text = String(value ?? '');
    if (byteLength(text) <= limit) return text;
    const chars = Array.from(text);
    let lo = 0, hi = chars.length;
    while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (byteLength(chars.slice(0, mid).join('')) <= limit - 3) lo = mid;
        else hi = mid - 1;
    }
    return chars.slice(0, lo).join('') + '…';
}

// Keep recent entries and compact long fields. Each selected entry remains valid
// JSON with its identifiers intact; callers must never treat absence as deletion.
export function compactJson(value, limit = 12000, { recent = true } = {}) {
    const json = JSON.stringify(value);
    if (byteLength(json) <= limit) return json;
    const shrink = (item, depth, width, count) => {
        if (typeof item === 'string') return clipText(item, width);
        if (Array.isArray(item)) {
            const selected = recent ? item.slice(-count) : item.slice(0, count);
            return selected.map(entry => shrink(entry, depth + 1, width, count));
        }
        if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item).map(([key, entry]) => [key, shrink(entry, depth + 1, width, count)]));
        return item;
    };
    for (const [width, count] of [[1200, 40], [600, 24], [300, 12], [160, 6], [80, 3], [40, 1]]) {
        const reduced = JSON.stringify(shrink(value, 0, width, count));
        if (byteLength(reduced) <= limit) return reduced;
    }
    // A pathological object still must not produce invalid JSON or a huge request.
    return Array.isArray(value) ? '[]' : '{}';
}

// No source messages are skipped: each belongs to one chronological chunk.
export function partitionIndices(indices, measure, maxBytes = STORY_BYTES, maxCount = 20) {
    const batches = [];
    let batch = [], size = 0;
    for (const index of indices) {
        const cost = measure(index);
        if (batch.length && (size + cost > maxBytes || batch.length >= maxCount)) {
            batches.push(batch); batch = []; size = 0;
        }
        batch.push(index); size += cost;
    }
    if (batch.length) batches.push(batch);
    return batches;
}

// For auxiliary prompts which intentionally use a history sample, retain recent
// dialogue under the budget, without changing the original stored history.
export function recentStoryJson(messages, limit = STORY_BYTES) {
    const selected = [];
    let remaining = limit - 2;
    for (let i = messages.length - 1; i >= 0; i--) {
        const m = messages[i];
        const full = JSON.stringify(m);
        if (byteLength(full) + 1 <= remaining) {
            selected.unshift(m); remaining -= byteLength(full) + 1;
        } else if (!selected.length && m && typeof m === 'object') {
            const shortened = { ...m, text: clipText(m.text, Math.floor(limit / 2)) };
            if (byteLength(JSON.stringify(shortened)) + 1 <= remaining) selected.unshift(shortened);
        } else break;
    }
    return JSON.stringify(selected);
}

// Use complete lines where possible; preserve the enclosing markup and rules.
export function boundedLines(lines, limit) {
    const result = [];
    let remaining = limit;
    for (const line of lines.filter(Boolean)) {
        if (remaining < 100) break;
        const text = clipText(line, Math.min(remaining - 1, 1800));
        result.push(text);
        remaining -= byteLength(text) + 1;
    }
    return result;
}
