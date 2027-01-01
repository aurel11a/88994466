import { readDateDialogue } from './date-dialogue.js';
import { escapeHtml } from './utils.js';
import { t, isRussianUi } from './i18n.js';
import { birthdayHolidays, dayOfIso, holidayEnd, holidayStart, isoOfDay, prepWindow, worldHolidaysEnabled } from './holidays.js';
import { samePerson } from './people.js';

// Поводы — то, что история проживает целым днём: праздник мира, день рождения
// героя, принятое приглашение на чужой день рождения, свидание. Отслеживается
// один, самый значимый: к нему готовятся, его проживают по частям дня, после
// него пишется итог. Ведёт это отдельный запрос раз в несколько ответов.
//
// Идея свидания передаётся модели приватно. Карточка появляется только после
// реального приглашения в диалоге; решение остаётся за пользователем.

const AGENT_EVERY = 3;          // ответов между запросами, пока дата не сменилась
export const DATE_COOLDOWN = 12; // ответов после предложенного свидания до следующего броска
const INVITE_AHEAD = 7;         // за сколько дней человек зовёт на свой день рождения
const LIVE_LIMIT = 16;
const DATE_LIMIT = 30;
const DATE_DELTA = { great: 4, good: 2, meh: 0, bad: -3 };
export const DAY_PARTS = ['morning', 'day', 'evening', 'night'];
const PART_LABELS = { morning: 'Утро', day: 'День', evening: 'Вечер', night: 'Ночь' };
const RESULT_LABELS = { great: 'Чудесно', good: 'Хорошо', meh: 'Так себе', bad: 'Не задалось' };

const text = (value, limit) => String(value ?? '').trim().slice(0, limit);
const list = (value, limit, size) => (Array.isArray(value) ? value : []).map(item => text(item, size)).filter(Boolean).slice(0, limit);
const clamp = (value, min, max) => Math.max(min, Math.min(max, Math.round(Number(value) || 0)));

export function normalizeOccasions(state) {
    const source = state.occasions && typeof state.occasions === 'object' ? state.occasions : {};
    state.occasions = {
        turn: Number.isInteger(source.turn) ? source.turn : 0,
        live: source.live && typeof source.live === 'object' ? source.live : {},
        invites: (Array.isArray(source.invites) ? source.invites : []).filter(item => item?.id),
        dates: (Array.isArray(source.dates) ? source.dates : []).filter(item => item?.id).slice(-DATE_LIMIT).map(item => item.status === 'offered' && !item.invitation ? { ...item, status: 'declined' } : item),
        lastDateTurn: Number.isInteger(source.lastDateTurn) ? source.lastDateTurn : -999,
        voice: source.voice && typeof source.voice === 'object' ? source.voice : null,
    };
}

export function dayPart(clock) {
    const match = /^(\d{1,2}):/.exec(String(clock || ''));
    if (!match) return null;
    const hour = Number(match[1]) % 24;
    return hour >= 5 && hour < 11 ? 'morning' : hour >= 11 && hour < 17 ? 'day' : hour >= 17 && hour < 22 ? 'evening' : 'night';
}

// ── Что сейчас в календаре ────────────────────────────────────────────────

function occasionList(state, names) {
    const calendar = state.calendar;
    const occasions = state.occasions;
    const items = [];
    if (worldHolidaysEnabled()) {
        for (const holiday of calendar.holidays || []) {
            items.push({ id: `${holiday.id}@${holiday.date}`, kind: 'holiday', title: holiday.title, date: holiday.date, days: holiday.days, meaning: holiday.meaning, prep: prepWindow(holiday), rank: 3 });
        }
    }
    for (const birthday of birthdayHolidays(calendar, names, 1)) {
        if (birthday.whose) {
            items.push({ id: birthday.id, kind: 'birthday', whose: birthday.whose, person: birthday.person, title: birthday.person, date: birthday.date, days: 1, meaning: birthday.meaning, prep: 3, rank: 1 });
            continue;
        }
        // Чужой день рождения — повод, только если на него позвали и позвали не зря.
        const invite = occasions.invites.find(item => item.status === 'accepted' && item.date === birthday.date && samePerson(item.person, birthday.person));
        if (invite) items.push({ id: invite.id, kind: 'npc_birthday', inviteId: invite.id, castId: invite.castId, person: birthday.person, title: birthday.person, date: birthday.date, days: 1, meaning: birthday.meaning, prep: 1, rank: 2 });
    }
    for (const date of occasions.dates) {
        if (!['scheduled', 'active', 'ended'].includes(date.status) || !date.date) continue;
        items.push({ id: date.id, kind: 'date', dateId: date.id, title: date.title, date: date.date, days: 1, meaning: [date.what, date.where].filter(Boolean).join(' · '), prep: 0, rank: 0, tone: date.tone });
    }
    return items.map(item => ({ ...item, start: holidayStart(item), end: holidayEnd(item) })).filter(item => item.start !== null);
}

/** Самый значимый повод сейчас: идущий, вчерашний без итога или тот, к которому готовятся */
export function trackedOccasion(state, names) {
    const today = dayOfIso(state.calendar?.currentDate);
    if (today === null) return null;
    const items = occasionList(state, names);
    const byRank = (a, b) => a.rank - b.rank || a.start - b.start;
    const live = id => state.occasions.live[id] || {};
    const active = items.filter(item => item.start <= today && item.end >= today).sort(byRank)[0];
    if (active) return { occasion: active, phase: 'today', dayIndex: today - active.start + 1, daysTo: 0 };
    const after = items.filter(item => item.end === today - 1 && !live(item.id).recap).sort(byRank)[0];
    if (after) return { occasion: after, phase: 'after', daysTo: -1 };
    const prep = items.filter(item => item.start > today && item.start - today <= Math.max(item.prep, item.kind === 'date' ? 1 : 0))
        .sort((a, b) => a.start - b.start || a.rank - b.rank)[0];
    if (prep) return { occasion: prep, phase: 'prep', daysTo: prep.start - today };
    return null;
}

// Итог пишется и тогда, когда сегодня уже идёт другой повод: свидание накануне
// дня рождения иначе так и осталось бы без итога и без последствий. Ждём его
// до трёх дней — дольше история уже о другом.
const RECAP_WINDOW = 3;
export function pendingRecap(state, names) {
    const today = dayOfIso(state.calendar?.currentDate);
    if (today === null) return null;
    const live = id => state.occasions.live[id];
    const item = occasionList(state, names)
        .filter(entry => entry.end < today && entry.end >= today - RECAP_WINDOW && !live(entry.id)?.recap)
        // Праздник мира, через который история прошла не глядя, итога не просит;
        // своё — свидание, приглашение, день рождения героя — просит всегда.
        .filter(entry => entry.kind !== 'holiday' || live(entry.id))
        .sort((a, b) => a.rank - b.rank || a.end - b.end)[0];
    return item ? { occasion: item, phase: 'after', daysTo: item.end - today } : null;
}

export function agentDue(state, tracked) {
    if (!tracked) return false;
    const live = state.occasions.live[tracked.occasion.id];
    if (!live) return true;
    if (tracked.phase === 'after') return !live.recap;
    if (live.phase !== tracked.phase || live.date !== state.calendar.currentDate) return true;
    return state.occasions.turn - (live.turn ?? -99) >= AGENT_EVERY;
}

// ── Ответ запроса → в состояние ───────────────────────────────────────────

export function applyOccasionResult(state, tracked, result) {
    const { occasion, phase } = tracked;
    const occasions = state.occasions;
    const live = occasions.live[occasion.id] ||= {};
    Object.assign(live, { phase, date: state.calendar.currentDate, turn: occasions.turn, title: occasion.title });
    if (phase === 'prep') {
        if (Array.isArray(result.prep_done)) live.done = list(result.prep_done, 6, 120);
        if (Array.isArray(result.prep_todo)) live.todo = list(result.prep_todo, 6, 120);
    }
    if (phase === 'today' && Array.isArray(result.routine)) {
        live.routine = result.routine
            .map(item => ({ part: DAY_PARTS.includes(item?.part) ? item.part : null, plan: text(item?.plan, 160), done: Boolean(item?.done) }))
            .filter(item => item.part && item.plan).slice(0, 4);
        live.routineDay = state.calendar.currentDate;
    }
    if (text(result.thought, 200)) live.thought = text(result.thought, 200);
    if (text(result.gift, 120)) live.gift = text(result.gift, 120);
    if (result.gift_given === true) live.giftGiven = true;
    if (['high', 'normal', 'low'].includes(result.care)) live.care = result.care;
    if (occasion.kind === 'date' && phase === 'today') {
        if (Number.isFinite(Number(result.progress))) live.progress = clamp(result.progress, 0, 100);
        if (text(result.mood, 80)) live.mood = text(result.mood, 80);
        const push = (key, value, limit) => {
            const entry = text(value, 140);
            if (entry && !(live[key] ||= []).includes(entry)) live[key] = [...live[key], entry].slice(-limit);
        };
        push('moments', result.moment, 6);
        push('missteps', result.misstep, 4);
        const date = occasions.dates.find(item => item.id === occasion.dateId);
        if (date && date.status === 'scheduled') date.status = 'active';
    }
    if (phase === 'after' && text(result.recap, 600)) {
        live.recap = text(result.recap, 600);
        live.attended = result.attended !== false;
        settle(state, occasion, live, result);
    }
    // Старые записи уходят: итог остаётся в журнале свиданий и в самой истории.
    const keys = Object.keys(occasions.live);
    for (const key of keys.slice(0, Math.max(0, keys.length - LIVE_LIMIT))) delete occasions.live[key];
}

// Последствия итога: свидание двигает отношения, пропущенный чужой праздник обижает.
function settle(state, occasion, live, result) {
    if (occasion.kind === 'date') {
        const date = state.occasions.dates.find(item => item.id === occasion.dateId);
        const verdict = live.attended ? (DATE_DELTA[result.result] !== undefined ? result.result : 'good') : 'bad';
        if (date && date.status !== 'ended') {
            Object.assign(date, { status: 'ended', result: live.attended ? verdict : 'missed', recap: live.recap });
            const delta = live.attended ? DATE_DELTA[verdict] : -2;
            const relationship = state.relationship;
            if (relationship?.updatedAt && delta) {
                const keys = ['trust', 'attachment', ...(date.tone === 'romantic' ? ['passion'] : [])];
                for (const key of keys) relationship[key] = clamp((relationship[key] || 0) + delta, 0, 100);
            }
        }
    }
    if (occasion.kind === 'npc_birthday') {
        const invite = state.occasions.invites.find(item => item.id === occasion.inviteId);
        if (invite) invite.status = live.attended ? 'attended' : 'missed';
        if (!live.attended) {
            const member = (state.cast || []).find(item => item.id === occasion.castId) || (state.cast || []).find(item => samePerson(item.name, occasion.person));
            if (member) {
                member.relUser = clamp((member.relUser ?? 0) - 15, -100, 100);
                member.relChar = clamp((member.relChar ?? 0) - 10, -100, 100);
                member.howUser = text(result.hurt || member.howUser, 80);
            }
        }
    }
}

// История может перепрыгнуть через повод целиком: таймскип на неделю. Тогда
// итог писать не по чему, а повисшее свидание навсегда закрыло бы новые броски.
export function expireOccasions(state) {
    const today = dayOfIso(state.calendar?.currentDate);
    if (today === null) return false;
    let changed = false;
    const past = (iso, slack) => { const day = dayOfIso(iso); return day !== null && day < today - slack; };
    for (const date of state.occasions.dates) {
        if (date.status === 'awaiting_invitation' && state.occasions.turn > date.turn) { date.status = 'declined'; changed = true; }
        if (date.status === 'offered' && past(date.date, 0)) { date.status = 'declined'; changed = true; }
        if (['scheduled', 'active'].includes(date.status) && past(date.date, RECAP_WINDOW)) { Object.assign(date, { status: 'ended', result: 'missed' }); changed = true; }
    }
    for (const invite of state.occasions.invites) {
        if (invite.status === 'offered' && past(invite.date, 0)) { invite.status = 'declined'; changed = true; }
        if (invite.status === 'accepted' && past(invite.date, RECAP_WINDOW)) { invite.status = 'expired'; changed = true; }
    }
    return changed;
}

// ── Приглашения на чужие дни рождения ────────────────────────────────────

/** Новое приглашение, если кто-то из людей скоро празднует. Одно за раз. */
export function maybeInvite(state, names) {
    const occasions = state.occasions;
    if (occasions.invites.some(item => item.status === 'offered')) return null;
    const today = dayOfIso(state.calendar?.currentDate);
    if (today === null) return null;
    for (const birthday of birthdayHolidays(state.calendar, names)) {
        if (birthday.whose) continue;
        const daysTo = holidayStart(birthday) - today;
        if (daysTo < 1 || daysTo > INVITE_AHEAD) continue;
        const member = (state.cast || []).find(item => item.name && !item.gone && samePerson(item.name, birthday.person));
        if (!member) continue;
        const id = `invite_${member.id}_${birthday.date}`;
        if (occasions.invites.some(item => item.id === id)) continue;
        const invite = { id, castId: member.id, person: member.name, date: birthday.date, status: 'offered', turn: occasions.turn };
        occasions.invites.push(invite);
        occasions.invites = occasions.invites.slice(-20);
        return invite;
    }
    return null;
}

// ── Свидания ─────────────────────────────────────────────────────────────

export function dateRollDue(state, settings) {
    const chance = Number(settings.dateChance) || 0;
    if (chance <= 0 || !settings.trackRelationships || !state.relationship?.updatedAt || !state.calendar?.currentDate) return false;
    const occasions = state.occasions;
    if (occasions.dates.some(item => ['offered', 'awaiting_invitation', 'scheduled', 'active'].includes(item.status))) return false;
    if (occasions.turn - occasions.lastDateTurn < DATE_COOLDOWN) return false;
    return Math.random() * 100 < chance;
}

/** Романтика или дружеская встреча — по тому, где стоят отношения */
export const dateTone = relationship => (relationship?.passion || 0) >= 30 || (relationship?.devotion || 0) >= 45 ? 'romantic' : 'friendly';

export function createDateOffer(state, result) {
    const today = dayOfIso(state.calendar.currentDate);
    let day = dayOfIso(result?.date);
    if (day === null || day < today || day > today + 14) day = today + 2;
    const offer = {
        id: `date_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        status: 'awaiting_invitation',
        title: text(result?.title, 80) || t('Свидание'),
        where: text(result?.where, 120),
        what: text(result?.what, 240),
        why: text(result?.why, 200),
        date: isoOfDay(day),
        time: /^\d{1,2}:\d{2}$/.test(String(result?.time || '')) ? result.time : '',
        tone: result?.tone === 'friendly' || result?.tone === 'romantic' ? result.tone : dateTone(state.relationship),
        turn: state.occasions.turn,
    };
    if (!offer.what && !offer.where) return null;
    state.occasions.dates.push(offer);
    state.occasions.voice = { kind: 'date', id: offer.id, turn: state.occasions.turn };
    state.occasions.lastDateTurn = state.occasions.turn;
    return offer;
}

// A spoken invitation supersedes an unspoken, generated suggestion.
export function recordDateDialogue(state, result, messages) {
    const dates = state.occasions.dates;
    const pending = dates.filter(item => item.status === 'offered' && item.invitation);
    const observed = readDateDialogue(result, messages, pending);
    if (!observed) return null;
    const { invitation, response, status } = observed;
    const existing = observed.previous || dates.find(item => item.invitation?.index === invitation.index && item.invitation?.quote === invitation.quote);
    if (existing && existing.status !== 'offered') return existing;
    for (const suggestion of dates.filter(item => ['offered', 'awaiting_invitation'].includes(item.status) && !item.invitation)) suggestion.status = 'declined';
    const date = existing || {
        id: `date_dialogue_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: t(observed.tone === 'romantic' ? 'Свидание' : 'Встреча'),
        invitation, tone: observed.tone, turn: state.occasions.turn,
        what: invitation.quote, where: '', why: '',
    };
    date.date = observed.date && dayOfIso(observed.date) !== null ? observed.date : date.date || null;
    date.time = observed.time || date.time || '';
    if (response) { date.response = response; date.resolvedTurn = state.occasions.turn; }
    date.status = status === 'accepted' ? 'scheduled' : status === 'declined' ? 'declined' : 'offered';
    if (!existing) dates.push(date);
    if (state.occasions.voice?.kind === 'date') state.occasions.voice = null;
    state.occasions.lastDateTurn = state.occasions.turn;
    if (date.status === 'scheduled') scheduleDate(state, date);
    return date;
}

function scheduleDate(state, date) {
    const plans = state.calendar.plans;
    if (!plans.some(plan => plan.dateId === date.id)) plans.push({
        id: `plan_${date.id}`, title: date.title, date: date.date, time: date.time,
        details: [date.what, date.where].filter(Boolean).join(' · '), kind: 'personal', dateId: date.id,
    });
}

// «Принять» для свидания записывает уже озвученное приглашение в календарь.
// Неозвученные идеи никогда не доступны для принятия.
export function decideOffer(state, kind, id, accept) {
    const occasions = state.occasions;
    if (kind === 'date') {
        const date = occasions.dates.find(item => item.id === id && item.status === 'offered');
        if (!date?.invitation || date.invitation.role === 'user') return false;
        date.status = accept ? 'scheduled' : 'declined';
        date.turn = occasions.turn;
        occasions.lastDateTurn = occasions.turn;
        if (accept) scheduleDate(state, date);
        return true;
    }
    const invite = occasions.invites.find(item => item.id === id && item.status === 'offered');
    if (!invite) return false;
    invite.status = accept ? 'accepted' : 'declined';
    if (accept) {
        state.calendar.plans.push({ id: `plan_${invite.id}`, title: t('День рождения · {name}', { name: invite.person }), date: invite.date, time: '', details: '', kind: 'personal', inviteId: invite.id });
        occasions.voice = { kind: 'invite', id, turn: occasions.turn };
    }
    return true;
}

/** Голос «скажи это в сцене» живёт ровно один ответ */
export function consumeVoice(state) {
    const voice = state.occasions.voice;
    if (voice && state.occasions.turn > voice.turn) state.occasions.voice = null;
}

// ── Строки для основной модели ───────────────────────────────────────────

const CHAR = '{{char}}';
const USER = '{{user}}';
const tagDate = iso => (/^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '') || []).slice(1).reverse().join('.');

function occasionName(occasion) {
    if (occasion.kind === 'birthday') return `${occasion.whose === 'user' ? USER : CHAR}'s birthday`;
    if (occasion.kind === 'npc_birthday') return `${occasion.person}'s birthday (${CHAR} and ${USER} accepted the invitation)`;
    if (occasion.kind === 'date') return `the ${occasion.tone === 'romantic' ? 'date' : 'outing'} of ${CHAR} and ${USER}: ${occasion.title}`;
    return occasion.title;
}

export function occasionLines(state, names, clock) {
    const lines = [];
    const rules = [];
    const occasions = state.occasions;
    const voice = occasions.voice;
    if (voice?.kind === 'date') {
        const date = occasions.dates.find(item => item.id === voice.id);
        if (date?.status === 'awaiting_invitation' && !date.invitation) lines.push(`Private idea, not an event or commitment: if the scene naturally allows, ${CHAR} may ask ${USER} ${date.tone === 'romantic' ? 'out on a date' : 'to spend time together'} — ${date.title}${date.what ? `: ${date.what}` : ''}${date.where ? `, at ${date.where}` : ''}, on ${tagDate(date.date)}${date.time ? ` at ${date.time}` : ''}. Let ${CHAR} choose their own words and change the details if the scene calls for it${date.why ? ` — possible motivation: ${date.why}` : ''}. Do not force an invitation if it would be out of character or ill-timed. Never write ${USER}'s answer or treat this as already agreed.`);
    }
    if (voice?.kind === 'invite') {
        const invite = occasions.invites.find(item => item.id === voice.id);
        if (invite) lines.push(`${invite.person} has invited ${CHAR} and ${USER} to ${invite.person}'s birthday on ${tagDate(invite.date)}, and they are going. If the scene allows, let the invitation come up naturally — a call, a note, a word passed on; otherwise leave it.`);
    }
    const tracked = trackedOccasion(state, names);
    if (!tracked || tracked.phase === 'after') return { lines, rules };
    const { occasion, phase, daysTo, dayIndex } = tracked;
    const live = occasions.live[occasion.id] || {};
    const meaning = occasion.meaning && occasion.kind === 'holiday' ? ` (${occasion.meaning})` : '';
    if (phase === 'prep') {
        const parts = [
            live.done?.length ? `done: ${live.done.join('; ')}` : '',
            live.todo?.length ? `still to do: ${live.todo.join('; ')}` : '',
        ].filter(Boolean).join('; ');
        lines.push(`Getting ready for ${occasionName(occasion)} on ${tagDate(occasion.date)}, in ${daysTo} day${daysTo === 1 ? '' : 's'}${meaning}${parts ? ` — ${parts}` : ''}.`);
    } else {
        const now = dayPart(clock);
        const routine = live.routineDay === state.calendar.currentDate ? live.routine || [] : [];
        const plan = routine.map(item => `${item.part}${item.part === now ? ' (now)' : ''} — ${item.plan}${item.done ? ' (done)' : ''}`).join('; ');
        lines.push(`Today: ${occasionName(occasion)}${occasion.days > 1 ? `, day ${dayIndex} of ${occasion.days}` : ''}${meaning}.${plan ? ` The day as planned: ${plan}.` : ''}`);
        if (occasion.kind === 'date') {
            lines.push(`The ${occasion.tone === 'romantic' ? 'date' : 'outing'}: ${occasion.meaning || occasion.title}. So far it is going ${live.progress === undefined ? 'as it starts' : live.progress >= 70 ? 'very well' : live.progress >= 45 ? 'fine' : 'awkwardly'}${live.mood ? ` — ${live.mood}` : ''}.`);
            rules.push(`Date: let it unfold through the scene — small moments, a misstep or two, real reactions; it can go well or badly and nothing is decided in advance. ${occasion.tone === 'romantic' ? 'Romance only as far as the relationship steps already reached allow.' : 'It is a friendly outing: no romantic turn unless the story itself takes one.'} Never decide what ${USER} feels or does.`);
        }
    }
    if (live.thought) lines.push(`${CHAR} about it, privately: "${live.thought}"`);
    if (live.gift && !live.giftGiven) lines.push(`${CHAR}'s gift${occasion.kind === 'birthday' && occasion.whose === 'user' ? ` for ${USER}` : ''}: ${live.gift} — a surprise until it is given; never mention it before then.`);
    rules.push('Occasion: the preparations and the plan for the day are a direction, not a script — the scene may follow them, change them or drop them. Show them through what people do, never as a checklist.');
    return { lines, rules };
}

// ── Плашка ───────────────────────────────────────────────────────────────

const monthShort = date => date.toLocaleDateString(isRussianUi() ? 'ru-RU' : 'en-US', { month: 'short', timeZone: 'UTC' });
const utcDate = iso => { const day = dayOfIso(iso); return day === null ? null : new Date(day * 86400000); };

export function offersHtml(state, names) {
    const occasions = state.occasions;
    const cards = [];
    for (const date of occasions.dates.filter(item => item.invitation && (item.status === 'offered' || (item.response && item.resolvedTurn === occasions.turn)))) {
        const day = utcDate(date.date);
        cards.push(`<div class="mnema-ib-offer ${date.tone}">
            <div class="mnema-ib-offer-head"><i class="fa-solid ${date.tone === 'romantic' ? 'fa-heart' : 'fa-handshake'}" aria-hidden="true"></i><span>${escapeHtml(t('Приглашение в диалоге · {name}', { name: date.invitation.speaker || names.char }))}</span></div>
            <strong>${escapeHtml(date.title)}</strong>
            <small>${escapeHtml([day ? `${day.getUTCDate()} ${monthShort(day)}` : '', date.time, date.where].filter(Boolean).join(' · '))}</small>
            ${date.what ? `<p>${escapeHtml(date.what)}</p>` : ''}
            ${date.invitation && !date.date ? `<small>${escapeHtml(t('Дата не задана'))}</small>` : ''}
            ${date.response ? `<p><b>${escapeHtml(date.response.speaker || '')}: </b>${escapeHtml(date.response.quote)}</p>` : ''}
            ${date.status !== 'offered' || date.invitation?.role === 'user' ? '' : `<div class="mnema-ib-offer-actions"><button type="button" class="mnema-ib-offer-yes" data-mnema-offer="date" data-offer-id="${escapeHtml(date.id)}" data-offer-accept="1"><i class="fa-solid fa-check" aria-hidden="true"></i>${escapeHtml(t('Принять'))}</button><button type="button" class="mnema-ib-offer-no" data-mnema-offer="date" data-offer-id="${escapeHtml(date.id)}" data-offer-accept="0">${escapeHtml(t('Отклонить'))}</button></div>`}
        </div>`);
    }
    for (const invite of occasions.invites.filter(item => item.status === 'offered')) {
        const day = utcDate(invite.date);
        cards.push(`<div class="mnema-ib-offer invite">
            <div class="mnema-ib-offer-head"><i class="fa-solid fa-cake-candles" aria-hidden="true"></i><span>${escapeHtml(t('Приглашение'))}</span></div>
            <strong>${escapeHtml(t('{name} зовёт на свой день рождения', { name: invite.person }))}</strong>
            <small>${escapeHtml(day ? `${day.getUTCDate()} ${monthShort(day)}` : '')}</small>
            <div class="mnema-ib-offer-actions"><button type="button" class="mnema-ib-offer-yes" data-mnema-offer="invite" data-offer-id="${escapeHtml(invite.id)}" data-offer-accept="1"><i class="fa-solid fa-check" aria-hidden="true"></i>${escapeHtml(t('Пойти'))}</button><button type="button" class="mnema-ib-offer-no" data-mnema-offer="invite" data-offer-id="${escapeHtml(invite.id)}" data-offer-accept="0">${escapeHtml(t('Отклонить'))}</button></div>
        </div>`);
    }
    return cards.length ? `<section class="mnema-ib-section mnema-ib-offers">${cards.join('')}</section>` : '';
}

/** Подробности отслеживаемого повода — под его карточкой в «Ближайшем плане» */
export function occasionDetailsHtml(state, names, clock) {
    const tracked = trackedOccasion(state, names);
    if (!tracked) return { id: null, html: '' };
    const { occasion, phase } = tracked;
    const live = state.occasions.live[occasion.id] || {};
    const parts = [];
    if (phase === 'prep' && (live.done?.length || live.todo?.length)) {
        parts.push(`<ul class="mnema-ib-occ-list">${(live.done || []).map(item => `<li class="done"><i class="fa-solid fa-check" aria-hidden="true"></i>${escapeHtml(item)}</li>`).join('')}${(live.todo || []).map(item => `<li><i class="fa-regular fa-circle" aria-hidden="true"></i>${escapeHtml(item)}</li>`).join('')}</ul>`);
    }
    if (phase === 'today') {
        const now = dayPart(clock);
        const routine = live.routineDay === state.calendar.currentDate ? live.routine || [] : [];
        if (routine.length) parts.push(`<ol class="mnema-ib-occ-day">${routine.map(item => `<li class="${item.part === now ? 'now' : ''}${item.done ? ' done' : ''}"><b>${escapeHtml(t(PART_LABELS[item.part]))}</b><span>${escapeHtml(item.plan)}</span></li>`).join('')}</ol>`);
        if (occasion.kind === 'date' && live.progress !== undefined) {
            parts.push(`<div class="mnema-ib-occ-progress"><span>${escapeHtml(t('Как проходит'))}${live.mood ? ` · ${escapeHtml(live.mood)}` : ''}</span><span class="mnema-ib-occ-track"><i style="width:${live.progress}%"></i></span></div>`);
            const chips = [...(live.moments || []).map(item => `<em class="moment">${escapeHtml(item)}</em>`), ...(live.missteps || []).map(item => `<em class="misstep">${escapeHtml(item)}</em>`)];
            if (chips.length) parts.push(`<div class="mnema-ib-occ-chips">${chips.join('')}</div>`);
        }
    }
    if (phase !== 'after' && live.thought) parts.push(`<p class="mnema-ib-occ-thought"><span>${escapeHtml(t('{name} думает', { name: names.char }))}</span>«${escapeHtml(live.thought)}»</p>`);
    if (phase !== 'after' && live.gift) parts.push(`<p class="mnema-ib-occ-gift${live.giftGiven ? ' given' : ''}"><i class="fa-solid ${live.giftGiven ? 'fa-circle-check' : 'fa-gift'}" aria-hidden="true"></i>${escapeHtml(t('Подарок от {name}', { name: names.char }))}: ${escapeHtml(live.gift)}</p>`);
    if (phase === 'after' && live.recap) parts.push(`<p class="mnema-ib-occ-recap"><span>${escapeHtml(t('Итог'))}</span>${escapeHtml(live.recap)}</p>`);
    return { id: occasion.id, tracked, html: parts.join('') };
}

/** Журнал свиданий во вкладке «Отношения» */
export function renderDates(state) {
    const box = document.getElementById('mnema_dates');
    if (!box) return;
    const dates = (state?.occasions?.dates || []).filter(item => item.status !== 'declined' && item.status !== 'offered' && item.status !== 'awaiting_invitation');
    // Ждущие решения — и здесь: без режима инфоблока других кнопок для них нет.
    const pending = [
        ...(state?.occasions?.dates || []).filter(item => item.status === 'offered' && item.invitation).map(item => ({ kind: 'date', id: item.id, icon: item.tone === 'romantic' ? 'fa-heart' : 'fa-handshake', title: item.title, note: [item.what, item.where].filter(Boolean).join(' · '), date: item.date, noActions: item.invitation?.role === 'user', yes: 'Принять' })),
        ...(state?.occasions?.invites || []).filter(item => item.status === 'offered').map(item => ({ kind: 'invite', id: item.id, icon: 'fa-cake-candles', title: t('{name} зовёт на свой день рождения', { name: item.person }), note: '', date: item.date, yes: 'Пойти' })),
    ];
    $('#mnema_dates_block').prop('hidden', !dates.length && !pending.length);
    const offers = pending.map(item => {
        const day = utcDate(item.date);
        return `<article class="mnema-date-item offer">
            <span class="mnema-calendar-item-icon"><i class="fa-solid ${item.icon}"></i></span>
            <div><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml([day ? `${day.getUTCDate()} ${monthShort(day)}` : '', item.note].filter(Boolean).join(' · '))}</small></div>
            ${item.noActions ? '' : `<span class="mnema-date-actions"><button type="button" class="menu_button" data-mnema-offer="${item.kind}" data-offer-id="${escapeHtml(item.id)}" data-offer-accept="1">${escapeHtml(t(item.yes))}</button><button type="button" class="menu_button" data-mnema-offer="${item.kind}" data-offer-id="${escapeHtml(item.id)}" data-offer-accept="0">${escapeHtml(t('Отклонить'))}</button></span>`}
        </article>`;
    }).join('');
    box.innerHTML = offers + [...dates].reverse().map(date => {
        const day = utcDate(date.date);
        const status = date.status === 'ended' ? t(date.result === 'missed' ? 'Не состоялось' : RESULT_LABELS[date.result] || 'Состоялось') : t('Намечено');
        return `<article class="mnema-date-item ${date.tone} ${date.status}">
            <span class="mnema-calendar-item-icon"><i class="fa-solid ${date.tone === 'romantic' ? 'fa-heart' : 'fa-handshake'}"></i></span>
            <div><strong>${escapeHtml(date.title)}</strong><small>${escapeHtml(date.invitation ? [date.invitation.quote, date.response?.quote, date.recap].filter(Boolean).join(' · ') : date.recap || [date.what, date.where].filter(Boolean).join(' · '))}</small></div>
            <span class="mnema-date-when"><time>${day ? `${day.getUTCDate()} ${monthShort(day)}` : ''}</time><em>${escapeHtml(status)}</em></span>
        </article>`;
    }).join('');
}
