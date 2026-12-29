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

// The model must justify a genuinely durable change, rather than recasting an
// event note as a fact. Classification metadata is deliberately not stored.
export const FACT_KINDS = ['identity', 'family', 'relationship', 'permanent_change', 'major_revelation', 'binding_commitment', 'lasting_consequence'];
export const FACT_SCHEMA = [{ key: 'stable_subject_fact_key', text: 'One short established fact', kind: 'identity', lasting_effect: 'Specific enduring continuity error that forgetting this would cause' }];
export const FACT_RULES = [
    'IMPORTANT FACTS is a tiny canonical continuity register, NOT a second event summary, diary, scene recap, calendar, relationship score or archive. It is intentionally sparse. Returning [] in most intervals is correct, even if the register is empty. There is NO minimum and no target to fill. The general instructions to fill unrecorded fields do NOT apply here.',
    'Use the time-skip test: if the story jumped forward months and the entire current arc was over, would forgetting this established information cause a serious contradiction in a later scene? Only save it if the answer is clearly yes and it is not already adequately represented by another live memory section. Being interesting, dramatic, recent, official, repeated or memorable is NOT enough.',
    'Allowed kinds (choose exactly one): ' + FACT_KINDS.join(', ') + '. Examples: established identity or inherent ability; confirmed parentage/adoption/death; a relationship-defining first mutual kiss, explicit admission of love, mutual commitment or confirmed breakup/marriage; permanent relocation, irreversible transformation or loss; a confirmed revelation that changes the canon; a genuinely binding long-term obligation; a major lasting consequence that alters future options or status. Do not copy these examples.',
    'Exclude temporary residence, holiday registers, current schedules, routine warnings/detentions/disciplinary paperwork, conversation details, alibis and cover stories, one-off disputes, apologies, meals, movements, outfits, scene events and temporary plans. Even a major arc outcome is not automatically a fact: retain only its durable consequence, never the chronology or administrative details. A disciplinary event qualifies only if the story establishes a substantial continuing consequence such as permanent expulsion, not just a possible future risk. Keep plans in the calendar and unresolved threads in event notes.',
    'Do not promote a character’s interpretation, suspicion, lie, hypothesis, prediction, unconfirmed power or potential milestone to canon. Explicitly established facts only; preserve knowledge boundaries, and use the separate secrets section for undisclosed secrets. A stable capability is eligible only when actually established, not merely someone’s private theory. Do not assume a proposed action occurred.',
    'For every candidate, provide kind and a specific lasting_effect naming the concrete future contradiction it prevents. If that justification would only say the details are important, useful background, or that someone might refer to the scene, omit it. Return one very short standalone sentence per fact (aim for <= 100 characters, max 260 UTF-8 bytes), with names and only the durable result. Never pack a whole scene into one entry.',
    'Normally return zero; at most 2 exceptionally important new or corrected facts per response. Reuse an existing stable ASCII key for the same subject/property; omit unchanged facts. Correct a fact only when newer explicit evidence establishes a real change. Never duplicate, re-add user-deleted keys or alter locked facts. Metadata is only an eligibility check, not part of the fact.'
].join('\\n');

export const FACT_REVIEW_RULES = [
    'You are a ruthless continuity editor, NOT a summarizer. Apply the following criteria to the supplied candidate facts; return only keys of candidates that clearly fail. When uncertain about a genuinely consequential established fact, retain it.',
    FACT_RULES,
    'Remove transient, routine, speculative, overly scene-specific and redundant entries. Keep the durable core only: if a candidate contains useful permanent information mixed with transient details, keep it for the user rather than deleting the permanent information. Do not invent, rewrite, merge, or add facts. Never remove a locked or protected key. Return precisely {"remove_keys":[]} (an empty array is valid).',
].join('\\n');

export function applyFactUpdates(value, updates, { limit = 2, protectedKeys = new Set() } = {}) {
    const state = normalizeFacts(value);
    if (!Array.isArray(updates)) return state;
    let accepted = 0;
    for (const raw of updates) {
        if (accepted >= limit) break;
        const key = keyOf(raw?.key), text = clean(raw?.text);
        const reason = clean(raw?.lasting_effect);
        if (!FACT_KINDS.includes(raw?.kind) || reason.length < 12 || !validKey(key) || !text || byteLength(text) > 260 || state.banned.includes(key) || protectedKeys.has(key)) continue;
        const i = state.entries.findIndex(entry => entry.key === key);
        if (state.entries[i]?.locked || state.entries.some(entry => entry.key !== key && equivalent(entry.text) === equivalent(text))) continue;
        if (i >= 0 && equivalent(state.entries[i].text) === equivalent(text)) continue;
        const next = [...state.entries];
        if (i < 0) next.push({ key, text, locked: false });
        else next[i] = { ...next[i], text };
        if (fits(next)) { state.entries = next; accepted++; }
    }
    return state;
}

// AI cleanup is distinct from a manual deletion: do not ban a subject forever
// just because an earlier, transient version of its fact was not worth keeping.
export function reviewFactRemovals(value, keys, protectedKeys = new Set()) {
    const state = normalizeFacts(value);
    if (!Array.isArray(keys) || keys.some(key => typeof key !== 'string')) return null;
    const eligible = new Set(state.entries.filter(entry => !entry.locked && !protectedKeys.has(entry.key)).map(entry => entry.key));
    if (keys.some(key => !eligible.has(key))) return null;
    const remove = new Set(keys);
    return { ...state, entries: state.entries.filter(entry => !remove.has(entry.key)) };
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
