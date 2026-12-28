import { byteLength, clipText } from './request-budget.js';

export const FACT_LIMIT = 32;
export const FACT_BYTES = 6500;
export const FACT_TEXT_BYTES = 400;
const BAN_LIMIT = 80;
const keyOf = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const validKey = key => /^[a-z0-9][a-z0-9_-]{0,59}$/.test(key);
const clean = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
const equivalent = text => clean(text).toLowerCase().replace(/[\p{P}\p{S}]/gu, '').trim();
const projection = entries => entries.map(({ key, text, locked }) => ({ key, text, ...(locked ? { locked: true } : {}) }));
const fits = entries => entries.length <= FACT_LIMIT && byteLength(JSON.stringify(projection(entries))) <= FACT_BYTES;

export function normalizeFacts(value) {
    const entries = [];
    const banned = [...new Set((Array.isArray(value?.banned) ? value.banned : []).map(keyOf).filter(validKey))].slice(-BAN_LIMIT);
    for (const raw of Array.isArray(value?.entries) ? value.entries : []) {
        const key = keyOf(raw?.key), text = clipText(clean(raw?.text), FACT_TEXT_BYTES);
        if (!validKey(key) || !text || banned.includes(key) || entries.some(item => item.key === key || equivalent(item.text) === equivalent(text))) continue;
        const entry = { key, text, locked: raw.locked === true };
        if (fits([...entries, entry])) entries.push(entry);
    }
    return { entries, banned };
}

export function factView(value) {
    const { entries, banned } = normalizeFacts(value);
    return { facts: projection(entries), deleted_keys: banned };
}

export const FACT_SCHEMA = [{ key: 'stable_subject_fact_key', text: 'Concise established fact' }];
export const FACT_RULES = 'Important facts are durable story continuity, independent of arc summaries. Extract only established facts that will still matter much later: lasting residence, family status, resolved investigations, major decisions and life events, mutual confessions or commitments, exact established relationship milestones. Ignore fleeting moods, outfits, scene location, routine actions, speculation, possible future milestones, and undisclosed secrets (use the separate secrets section). Preserve who knows a fact; do not make a character omniscient. Explicitly check the new story and event summary against the previous facts and established relationship milestones; never infer that a possible next step happened. Use short standalone facts in the story language, with names, no pronouns without antecedents. At most 3 new or corrected facts per response during normal analysis; omit unchanged facts. Reuse the exact existing key for the same subject and property even if the wording changed; correct outdated current facts only when the story establishes a change. New keys are short stable ASCII slugs like person_residence. Do not re-add deleted keys, duplicate existing facts, change locked facts, or remove facts simply because they are old. Do not copy examples.';

export function applyFactUpdates(value, updates, { limit = 3, protectedKeys = new Set() } = {}) {
    const state = normalizeFacts(value);
    if (!Array.isArray(updates)) return state;
    for (const raw of updates.slice(0, limit)) {
        const key = keyOf(raw?.key), text = clean(raw?.text);
        if (!validKey(key) || !text || byteLength(text) > FACT_TEXT_BYTES || state.banned.includes(key) || protectedKeys.has(key)) continue;
        const i = state.entries.findIndex(entry => entry.key === key);
        if (state.entries[i]?.locked || state.entries.some(entry => entry.key !== key && equivalent(entry.text) === equivalent(text))) continue;
        const next = [...state.entries];
        if (i < 0) next.push({ key, text, locked: false });
        else next[i] = { ...next[i], text };
        if (fits(next)) state.entries = next;
    }
    return state;
}

export function editFact(value, key, input) {
    const state = normalizeFacts(value);
    const text = clean(input);
    if (!text || byteLength(text) > FACT_TEXT_BYTES) return null;
    const i = key ? state.entries.findIndex(entry => entry.key === key) : -1;
    if (key && i < 0) return null;
    if (state.entries.some(entry => entry.key !== key && equivalent(entry.text) === equivalent(text))) return null;
    if (i >= 0) state.entries[i] = { key, text, locked: true };
    else {
        // Stable key remains unchanged through manual edits; models must reuse it.
        const newKey = 'manual_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
        state.entries.push({ key: newKey, text, locked: true });
    }
    return fits(state.entries) ? state : null;
}

export function deleteFact(value, key) {
    const state = normalizeFacts(value);
    if (!state.entries.some(entry => entry.key === key)) return null;
    state.entries = state.entries.filter(entry => entry.key !== key);
    state.banned = [...state.banned.filter(item => item !== key), key].slice(-BAN_LIMIT);
    return state;
}

export function toggleFactLock(value, key) {
    const state = normalizeFacts(value);
    const entry = state.entries.find(item => item.key === key);
    if (!entry) return null;
    entry.locked = !entry.locked;
    return fits(state.entries) ? state : null;
}

// Use granular saved notes where available, not only the already compressed
// arc text. Sort by source position; archived/inactive summaries still happened.
export function summarySources(state) {
    const rows = [];
    for (const arc of state?.arcs || []) {
        if (arc.eventNotes?.length) rows.push(...arc.eventNotes);
        else rows.push({ range: arc.range, summary: arc.summary });
    }
    rows.push(...(state?.pending?.eventNotes || []));
    return rows.filter(row => clean(row?.summary)).sort((a, b) => (a.range?.[0] ?? 0) - (b.range?.[0] ?? 0))
        .map(row => ({ summary: clipText(clean(row.summary), 8000) }));
}
