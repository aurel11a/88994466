import { storyText } from './date-verification.js';
import { escapeHtml, isNativeSystemMessage } from './utils.js';
import { isRussianUi, t } from './i18n.js';
import { isWorldPlan, planKind } from './config.js';
import { holidayIcon, holidaysOnDay, upcomingHolidays } from './holidays.js';
import { getContext } from '/scripts/extensions.js';

const MONTHS = new Map([
    ['январь', 1], ['января', 1], ['янв', 1], ['january', 1], ['jan', 1],
    ['февраль', 2], ['февраля', 2], ['фев', 2], ['february', 2], ['feb', 2],
    ['март', 3], ['марта', 3], ['мар', 3], ['march', 3], ['mar', 3],
    ['апрель', 4], ['апреля', 4], ['апр', 4], ['april', 4], ['apr', 4],
    ['май', 5], ['мая', 5], ['may', 5],
    ['июнь', 6], ['июня', 6], ['июн', 6], ['june', 6], ['jun', 6],
    ['июль', 7], ['июля', 7], ['июл', 7], ['july', 7], ['jul', 7],
    ['август', 8], ['августа', 8], ['авг', 8], ['august', 8], ['aug', 8],
    ['сентябрь', 9], ['сентября', 9], ['сент', 9], ['сен', 9], ['september', 9], ['sep', 9], ['sept', 9],
    ['октябрь', 10], ['октября', 10], ['окт', 10], ['october', 10], ['oct', 10],
    ['ноябрь', 11], ['ноября', 11], ['нояб', 11], ['ноя', 11], ['november', 11], ['nov', 11],
    ['декабрь', 12], ['декабря', 12], ['дек', 12], ['december', 12], ['dec', 12],
]);
const MONTH_PATTERN = [...MONTHS.keys()].sort((a, b) => b.length - a.length).join('|');
const MONTH_LABELS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const WEEKDAY_LABELS_RU = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const WEEKDAY_LABELS_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEKDAY_LABELS = isRussianUi() ? WEEKDAY_LABELS_RU : WEEKDAY_LABELS_EN;
const WEEKDAYS = new Map([['понедельник', 1], ['пн', 1], ['monday', 1], ['mon', 1], ['вторник', 2], ['вт', 2], ['tuesday', 2], ['tue', 2], ['среда', 3], ['ср', 3], ['wednesday', 3], ['wed', 3], ['четверг', 4], ['чт', 4], ['thursday', 4], ['thu', 4], ['пятница', 5], ['пт', 5], ['friday', 5], ['fri', 5], ['суббота', 6], ['сб', 6], ['saturday', 6], ['sat', 6], ['воскресенье', 7], ['вс', 7], ['sunday', 7], ['sun', 7]]);


// Год ставим через setFullYear: конструктор Date читает годы 0–99 как 1900-е, и
// история в 874 году превращалась бы в 1974-й. Годы — любые от первого.
function dateFromParts(year, month, day) {
    if (!(Number(year) >= 1)) return null;
    const date = new Date(2000, 0, 1, 12);
    date.setFullYear(Number(year), Number(month) - 1, Number(day));
    if (date.getFullYear() !== Number(year) || date.getMonth() !== Number(month) - 1 || date.getDate() !== Number(day)) return null;
    return date;
}

// Год всегда четырьмя цифрами: тогда ISO-строки сравниваются как строки, и
// «0874-05-01» не окажется позже «1151-02-05».
function isoDate(date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
    return `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** Дата из частей в ISO, или null, если такого дня нет */
export function isoFromParts(year, month, day) {
    return isoDate(dateFromParts(year, month, day));
}

// Двузначный год из метки («05.03.51») относим к веку сюжетной даты: в истории
// 1151 года это 1151-й, а не 2051-й. Без сюжетной даты — к нашему веку.
export function expandShortYear(year, anchor = null) {
    const text = String(year ?? '');
    if (text.length !== 2) return Number(text) || null;
    const century = anchor ? Math.floor(anchor.getFullYear() / 100) * 100 : 2000;
    return century + Number(text);
}

export function dateFromIso(value) {
    const match = /^(\d{1,4})-(\d{1,2})-(\d{1,2})$/.exec(String(value || '').trim());
    return match ? dateFromParts(match[1], match[2], match[3]) : null;
}

function addDays(date, days) {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
}

function inferYear(month, day, anchor, preferFuture = false) {
    const base = anchor || new Date();
    const candidates = [-1, 0, 1].map(delta => dateFromParts(base.getFullYear() + delta, month, day)).filter(Boolean);
    if (preferFuture) return candidates.filter(date => date >= base).sort((a, b) => a - b)[0] || candidates.at(-1);
    return candidates.sort((a, b) => Math.abs(a - base) - Math.abs(b - base))[0];
}

function extractDateCandidates(text, anchor = null, { preferFuture = false } = {}) {
    const source = String(text || '');
    const candidates = [];
    const push = (match, year, month, day, explicitYear = true) => {
        const date = explicitYear ? dateFromParts(year, month, day) : inferYear(month, day, anchor, preferFuture);
        if (date) candidates.push({ date, index: match.index, raw: match[0].trim(), explicitYear });
    };
    // Числовые даты: год из трёх-четырёх цифр в связке с месяцем и днём уже
    // однозначен, так что годы берём любые — 874-й так же, как 2024-й.
    for (const match of source.matchAll(/\b(\d{3,4})[.\/-](0?[1-9]|1[0-2])[.\/-](0?[1-9]|[12]\d|3[01])\b/g)) push(match, match[1], match[2], match[3]);
    for (const match of source.matchAll(/\b(0?[1-9]|[12]\d|3[01])[.\/-](0?[1-9]|1[0-2])(?:[.\/-](\d{2,4}))?\b/g)) {
        const year = match[3] ? expandShortYear(match[3], anchor) : null;
        push(match, year, match[2], match[1], Boolean(year));
    }
    // После «5 мая» голое число — не обязательно год: «5 мая 200 человек».
    // Поэтому без пометки «года»/AD верим только привычным годам.
    const yearPattern = '(?:1[6-9]|20|21)\\d{2}(?!\\d)|\\d{1,4}\\s*(?:г\\.|год[ауе]?(?!\\p{L})|AD(?!\\p{L})|CE(?!\\p{L})|A\\.D\\.)';
    const yearOf = raw => (raw ? Number.parseInt(raw, 10) : null);
    const dayMonth = new RegExp(`\\b(0?[1-9]|[12]\\d|3[01])(?:-?(?:го|е|ое|st|nd|rd|th))?\\s+(${MONTH_PATTERN})\\.?(?:\\s*,?\\s*(${yearPattern}))?`, 'giu');
    for (const match of source.matchAll(dayMonth)) push(match, yearOf(match[3]), MONTHS.get(match[2].toLowerCase().replace(/\.$/, '')), match[1], Boolean(match[3]));
    const monthDay = new RegExp(`\\b(${MONTH_PATTERN})\\.?\\s+(0?[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)?(?:\\s*,?\\s*(${yearPattern}))?`, 'giu');
    for (const match of source.matchAll(monthDay)) push(match, yearOf(match[3]), MONTHS.get(match[1].toLowerCase().replace(/\.$/, '')), match[2], Boolean(match[3]));
    return candidates.sort((a, b) => a.index - b.index);
}

function parseCalendarDate(value, anchor, { preferFuture = true } = {}) {
    const text = String(value || '').trim().toLowerCase();
    if (!text) return null;
    if (anchor) {
        if (/\b(?:сегодня|today)\b/u.test(text)) return new Date(anchor);
        if (/\b(?:послезавтра|day after tomorrow)\b/u.test(text)) return addDays(anchor, 2);
        if (/\b(?:завтра|tomorrow)\b/u.test(text)) return addDays(anchor, 1);
        const weekdayPattern = [...WEEKDAYS.keys()].sort((a, b) => b.length - a.length).join('|');
        const weekdayMatch = new RegExp(`\\b(${weekdayPattern})\\b`, 'iu').exec(text);
        if (weekdayMatch) {
            const target = WEEKDAYS.get(weekdayMatch[1].toLowerCase());
            const current = anchor.getDay() || 7;
            let delta = (target - current + 7) % 7;
            if (delta === 0 && preferFuture) delta = 7;
            return addDays(anchor, delta);
        }
        const dayOnly = /\b(0?[1-9]|[12]\d|3[01])(?:-?(?:го|е|ое))\b/u.exec(text);
        if (dayOnly) return inferYear(anchor.getMonth() + 1, Number(dayOnly[1]), anchor, preferFuture);
    }
    return extractDateCandidates(text, anchor, { preferFuture })[0]?.date || null;
}

function detectStoryDate(chat, previousDate = null) {
    const anchor = dateFromIso(previousDate);
    let best = null;
    for (let messageIndex = 0; messageIndex < chat.length; messageIndex++) {
        const message = chat[messageIndex];
        // Скрытые сообщения дату всё ещё задают: их спрятали из промпта, но из
        // истории они никуда не делись. Пропускаем только системные.
        if (!message?.mes || message.extra?.mnema_arc_id || isNativeSystemMessage(message)) continue;
        const text = storyText(message.mes);
        for (const candidate of extractDateCandidates(text, anchor)) {
            const nearby = text.slice(Math.max(0, candidate.index - 55), candidate.index + candidate.raw.length + 55).toLowerCase();
            const currentMarker = /(?:сегодня|текущ(?:ая|ую|ей)\s+дат|дата\s*[:—-]|на дворе|настал[оиа]?|утро|вечер|ночь|today|current date|date\s*[:—-])/iu.test(nearby);
            const futureMarker = /(?:день рожд|родил[асься]|план|встреч|заплан|дедлайн|через|завтра|следующ|birthday|meeting|deadline|next)/iu.test(nearby);
            const score = (currentMarker ? 300000 : futureMarker ? 0 : 100000) + (candidate.explicitYear ? 10000 : 0) + messageIndex;
            if (!best || score > best.score) best = { ...candidate, messageIndex, score };
        }
    }
    return best;
}

export function calendarDateCandidate(chat, state) {
    const detected = detectStoryDate(chat, state.calendar.currentDate);
    if (!detected) return null;
    if (Number.isInteger(state.calendar.sourceMessageIndex) && detected.messageIndex < state.calendar.sourceMessageIndex) return null;
    const date = isoDate(detected.date);
    if (date === state.calendar.currentDate) return null;
    return { date, at: detected.messageIndex };
}

export function commitCalendarDate(state, date, at) {
    if (!dateFromIso(date) || (Number.isInteger(state.calendar.sourceMessageIndex) && at < state.calendar.sourceMessageIndex)) return false;
    if (date === state.calendar.currentDate) return false;
    state.calendar.currentDate = date;
    state.calendar.sourceMessageIndex = at;
    state.calendar.viewOffsetWeeks = 0;
    return true;
}

export function applyCalendarUpdates(state, updates, enabled = true, messageIndex = null, { tieWins = true } = {}) {
    if (!enabled || !updates || typeof updates !== 'object') return;
    const currentDate = dateFromIso(updates.current_date ?? updates.currentDate);
    const recorded = state.calendar.sourceMessageIndex;
    const fresher = !state.calendar.currentDate || (Number.isInteger(messageIndex) && (!Number.isInteger(recorded) || (tieWins ? messageIndex >= recorded : messageIndex > recorded)));
    if (currentDate && fresher && isoDate(currentDate) !== state.calendar.currentDate) {
        state.calendar.currentDate = isoDate(currentDate);
        state.calendar.sourceMessageIndex = messageIndex;
        state.calendar.viewOffsetWeeks = 0;
    }
    const anchor = dateFromIso(state.calendar.currentDate);
    for (const item of Array.isArray(updates.birthdays) ? updates.birthdays : []) {
        const person = String(item?.person || item?.name || '').trim();
        const previous = state.calendar.birthdays.find(entry => String(entry.person || '').toLowerCase() === person.toLowerCase());
        const birthdayText = String(item?.date || previous?.monthDay || '');
        const monthDay = /^(\d{2})-(\d{2})$/.exec(birthdayText);
        const date = monthDay ? dateFromParts(2000, monthDay[1], monthDay[2]) : parseCalendarDate(birthdayText, anchor, { preferFuture: false });
        if (!person || !date) continue;
        const birthday = { id: item.id || `birthday_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, person, monthDay: `${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`, note: String(item.note || previous?.note || '').trim() };
        const existing = state.calendar.birthdays.findIndex(entry => String(entry.person || '').toLowerCase() === person.toLowerCase());
        if (existing >= 0) state.calendar.birthdays[existing] = { ...state.calendar.birthdays[existing], ...birthday, id: state.calendar.birthdays[existing].id };
        else state.calendar.birthdays.push(birthday);
    }
    for (const item of Array.isArray(updates.plans) ? updates.plans : []) {
        const title = String(item?.title || item?.plan || '').trim();
        if (!title) continue;
        if (['cancelled', 'completed'].includes(String(item.status || '').toLowerCase())) {
            state.calendar.plans = state.calendar.plans.filter(plan => plan.title.toLowerCase() !== title.toLowerCase());
            continue;
        }
        const existing = state.calendar.plans.findIndex(entry => entry.title.toLowerCase() === title.toLowerCase());
        const previous = existing >= 0 ? state.calendar.plans[existing] : {};
        const date = item.date ? parseCalendarDate(item.date, anchor, { preferFuture: true }) : null;
        const plan = { id: item.id || `plan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, title, date: isoDate(date) || previous.date || null, time: String(item.time || previous.time || '').trim(), details: String(item.details || item.note || previous.details || '').trim(), kind: planKind(item.kind ?? previous.kind) };
        if (existing >= 0) state.calendar.plans[existing] = { ...state.calendar.plans[existing], ...plan, id: state.calendar.plans[existing].id };
        else state.calendar.plans.push(plan);
    }
}


function startOfWeek(date) {
    const day = date.getDay() || 7;
    return addDays(date, 1 - day);
}

const MONTH_LABELS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function formatCalendarDate(date, withYear = false) {
    if (!date) return t('Без даты');
    const year = withYear ? ` ${date.getFullYear()}` : '';
    // Порядок частей у языков разный, поэтому дату собираем, а не переводим.
    return isRussianUi()
        ? `${date.getDate()} ${MONTH_LABELS[date.getMonth()]}${year}`
        : `${MONTH_LABELS_EN[date.getMonth()]} ${date.getDate()}${year}`;
}

function nextBirthdayDate(birthday, anchor) {
    const match = /^(\d{2})-(\d{2})$/.exec(String(birthday?.monthDay || ''));
    if (!match) return null;
    return inferYear(Number(match[1]), Number(match[2]), anchor, true);
}

export function renderCalendar(state) {
    const calendar = state?.calendar || { birthdays: [], plans: [], viewOffsetWeeks: 0 };
    const anchor = dateFromIso(calendar.currentDate);
    const birthdays = [...(calendar.birthdays || [])];
    const upcomingPlans = (calendar.plans || []).filter(plan => {
        const date = dateFromIso(plan.date);
        return !anchor || !date || date >= anchor;
    }).sort((a, b) => (dateFromIso(a.date)?.getTime() ?? Number.MAX_SAFE_INTEGER) - (dateFromIso(b.date)?.getTime() ?? Number.MAX_SAFE_INTEGER));

    $('#mnema_calendar_badge').text(upcomingPlans.length).prop('hidden', upcomingPlans.length === 0);
    $('#mnema_birthday_count').text(birthdays.length);
    $('#mnema_calendar_anchor').text(anchor
        ? t('Сюжетная дата · сообщение #{n}', { n: calendar.sourceMessageIndex })
        : t('Ищу дату в диалоге'));

    if (anchor) {
        const weekStart = addDays(startOfWeek(anchor), (calendar.viewOffsetWeeks || 0) * 7);
        const weekEnd = addDays(weekStart, 6);
        const title = weekStart.getMonth() === weekEnd.getMonth()
            ? (isRussianUi()
                ? `${weekStart.getDate()} — ${weekEnd.getDate()} ${MONTH_LABELS[weekEnd.getMonth()]} · ${weekEnd.getFullYear()}`
                : `${MONTH_LABELS_EN[weekEnd.getMonth()]} ${weekStart.getDate()} — ${weekEnd.getDate()} · ${weekEnd.getFullYear()}`)
            : `${formatCalendarDate(weekStart)} — ${formatCalendarDate(weekEnd)} · ${weekEnd.getFullYear()}`;
        $('#mnema_calendar_week_title').text(title);
        const days = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
        $('#mnema_calendar_week').html(days.map((date, index) => {
            const iso = isoDate(date);
            const plans = upcomingPlans.filter(plan => plan.date === iso);
            const dayBirthdays = birthdays.filter(birthday => {
                const next = nextBirthdayDate(birthday, date);
                return next && next.getMonth() === date.getMonth() && next.getDate() === date.getDate();
            });
            const events = [
                ...holidaysOnDay(calendar, iso).map(item => ({ type: 'holiday', title: item.title })),
                ...dayBirthdays.map(item => ({ type: 'birthday', title: item.person })),
                ...plans.map(item => ({ type: 'plan', title: item.title })),
            ];
            const today = iso === calendar.currentDate;
            return `<div class="mnema-calendar-day ${today ? 'today' : ''} ${events.length ? 'has-events' : ''}" title="${escapeHtml(events.map(event => event.title).join(' · '))}">
                <small>${WEEKDAY_LABELS[index]}</small><strong>${date.getDate()}</strong>
                <div class="mnema-calendar-dots">${events.slice(0, 3).map(event => `<i class="${event.type}"></i>`).join('')}</div>
                <span>${events[0] ? escapeHtml(events[0].title) : ''}</span>
            </div>`;
        }).join(''));
    } else {
        $('#mnema_calendar_week_title').text('Дата не определена');
        $('#mnema_calendar_week').html(WEEKDAY_LABELS.map(label => `<div class="mnema-calendar-day unknown"><small>${label}</small><strong>—</strong><div class="mnema-calendar-dots"></div><span></span></div>`).join(''));
    }

    const sortedBirthdays = birthdays.map(item => ({ item, next: nextBirthdayDate(item, anchor || new Date()) })).filter(entry => entry.next).sort((a, b) => a.next - b.next);
    $('#mnema_birthdays').html(sortedBirthdays.length ? sortedBirthdays.map(({ item, next }) => {
        const daysAway = anchor ? Math.round((next - anchor) / 86400000) : null;
        return `<article class="mnema-birthday-item"><span class="mnema-calendar-item-icon"><i class="fa-solid fa-cake-candles"></i></span><div><strong>${escapeHtml(item.person)}</strong>${item.note ? `<small>${escapeHtml(item.note)}</small>` : ''}</div><time>${formatCalendarDate(next)}</time>${daysAway !== null && daysAway <= 30 ? '<em>скоро</em>' : ''}</article>`;
    }).join('') : '<div class="mnema-calendar-empty">Дни рождения пока не найдены.</div>');

    // Два списка вместо одного: обязательство героев и то, что мир делает сам,
    // читаются по-разному, и сваленные вместе они путают не только модель.
    const planItem = plan => {
        const date = dateFromIso(plan.date);
        return `<article class="mnema-plan-item"><span class="mnema-plan-bar"></span><div><strong>${escapeHtml(plan.title)}</strong>${plan.details || plan.time ? `<small>${escapeHtml([plan.time, plan.details].filter(Boolean).join(' · '))}</small>` : ''}</div><time>${formatCalendarDate(date, date?.getFullYear() !== anchor?.getFullYear())}</time></article>`;
    };
    const personal = upcomingPlans.filter(plan => !isWorldPlan(plan));
    const world = upcomingPlans.filter(isWorldPlan);
    $('#mnema_plan_count').text(personal.length);
    $('#mnema_world_plan_count').text(world.length);
    $('#mnema_plans').html(personal.length ? personal.slice(0, 10).map(planItem).join('')
        : '<div class="mnema-calendar-empty">Личных планов пока нет.</div>');
    $('#mnema_world_plans').html(world.length ? world.slice(0, 10).map(planItem).join('')
        : '<div class="mnema-calendar-empty">Событий мира пока нет.</div>');
    renderHolidays(calendar, anchor);
}

function holidayWhen(entry) {
    if (entry.daysTo > 0) return entry.daysTo === 1 ? t('завтра') : t('через {n} дн.', { n: entry.daysTo });
    return entry.holiday.days > 1 ? t('идёт · день {n} из {total}', { n: entry.dayIndex, total: entry.holiday.days }) : t('сегодня');
}

function renderHolidays(calendar, anchor) {
    const context = getContext();
    const upcoming = upcomingHolidays(calendar, { char: context?.name2, user: context?.name1 });
    $('#mnema_holiday_count').text(upcoming.length);
    $('#mnema_holiday_era').text(calendar.era || '').prop('hidden', !calendar.era);
    if (!anchor) {
        $('#mnema_holidays').html(`<div class="mnema-calendar-empty">${t('Праздники появятся, когда станет известна сюжетная дата.')}</div>`);
        return;
    }
    $('#mnema_holidays').html(upcoming.length ? upcoming.slice(0, 8).map(entry => {
        const { holiday } = entry;
        const date = dateFromIso(holiday.date);
        const span = holiday.days > 1 ? ` — ${formatCalendarDate(addDays(date, holiday.days - 1))}` : '';
        const now = entry.daysTo <= 0;
        const title = holiday.birthday ? t('День рождения · {name}', { name: holiday.person }) : holiday.title;
        // День рождения убирается из своего списка, а не отсюда: здесь он
        // только выведен из даты рождения.
        const remove = holiday.birthday ? ''
            : `<button type="button" class="mnema-holiday-remove" data-mnema-edit="calendar" data-edit-id="${escapeHtml(holiday.id)}" title="${t('Редактировать праздник')}" aria-label="${t('Редактировать праздник')}"><i class="fa-solid fa-pen"></i></button>`
            + `<button type="button" class="mnema-holiday-remove" data-holiday-id="${escapeHtml(holiday.id)}" title="${holiday.custom ? t('Удалить свой праздник') : t('Убрать праздник — больше не предлагать')}" aria-label="${t('Убрать праздник')}"><i class="fa-solid fa-xmark"></i></button>`;
        const own = holiday.custom ? ` <span class="mnema-holiday-tag">${t(holiday.yearly ? 'свой · каждый год' : 'свой')}</span>` : '';
        return `<article class="mnema-holiday-item ${now ? 'now' : ''} ${holiday.birthday ? 'birthday' : ''} ${holiday.whose ? 'own' : ''}">
            <span class="mnema-calendar-item-icon"><i class="fa-solid ${holidayIcon(holiday)}"></i></span>
            <div><strong>${escapeHtml(title)}${own}</strong>${holiday.meaning ? `<small title="${escapeHtml(holiday.meaning)}">${escapeHtml(holiday.meaning)}</small>` : ''}</div>
            <span class="mnema-holiday-when"><time>${formatCalendarDate(date, date?.getFullYear() !== anchor.getFullYear())}${span}</time><em>${holidayWhen(entry)}</em></span>
            ${remove}
        </article>`;
    }).join('') : `<div class="mnema-calendar-empty">${t('Праздников впереди пока нет — Mnema подберёт их после следующего анализа.')}</div>`);
}
