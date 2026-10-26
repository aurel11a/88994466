// Праздники мира истории: общий календарь, который держит вся страна или весь
// мир — государственные, церковные, народные, сезонные дни. Это не планы героев
// и не события сюжета: такой день наступает сам, и знают о нём все.
//
// Дни считаем номером дня в UTC, а не через локальный Date: ни часовой пояс, ни
// годы до сотого (new Date(874, …) тихо превращает их в 1974-й) счёт не ломают.

export const HOLIDAY_TYPES = Object.freeze(['religious', 'folk', 'seasonal', 'state', 'supernatural', 'fast', 'memorial']);
// Сколько праздников впереди должно быть известно: меньше — подбираем ещё.
export const HOLIDAYS_AHEAD_MIN = 2;
// Прошедшие держим ещё немного — для «вчера был» и итогов, потом убираем.
const HOLIDAY_KEEP_PAST_DAYS = 60;
const HOLIDAY_LIMIT = 24;
// За сколько дней начинают готовиться, если модель не сказала.
const PREP_BY_TYPE = { religious: 3, folk: 2, seasonal: 1, state: 2, supernatural: 2, fast: 1, memorial: 1 };

// Только иконки Font Awesome 6 free.
const ICONS = {
    tree: 'fa-tree', snow: 'fa-snowflake', star: 'fa-star', egg: 'fa-egg', sun: 'fa-sun', heart: 'fa-heart',
    flower: 'fa-seedling', shield: 'fa-shield-halved', flag: 'fa-flag', ghost: 'fa-ghost', moon: 'fa-moon',
    leaf: 'fa-leaf', wheat: 'fa-wheat-awn', fire: 'fa-fire', bell: 'fa-bell', church: 'fa-church', cross: 'fa-cross',
    dove: 'fa-dove', gift: 'fa-gift', glass: 'fa-champagne-glasses', music: 'fa-music', mask: 'fa-masks-theater',
    crown: 'fa-crown', book: 'fa-book', school: 'fa-graduation-cap', candy: 'fa-candy-cane', skull: 'fa-skull',
    feather: 'fa-feather', cookie: 'fa-cookie', cake: 'fa-cake-candles',
};
export const HOLIDAY_ICON_WORDS = Object.freeze(Object.keys(ICONS));

// Модель иконку иногда не даёт или даёт мимо списка — тогда узнаём праздник по
// названию, а уж потом по типу.
const ICON_BY_NAME = [
    [/(нов(ый|ого|ым)\s+год|new\s*year|hogmanay|сочельник)/i, 'tree'],
    [/(рождеств|christmas|xmas|yule|святки)/i, 'star'],
    [/(пасх|easter)/i, 'egg'],
    [/(маслениц|shrovetide|pancake)/i, 'sun'],
    [/(валентин|valentine)/i, 'heart'],
    [/(8\s*марта|женск|women'?s\s*day|день\s*матер|mother'?s\s*day)/i, 'flower'],
    [/(защитник|defender|veteran)/i, 'shield'],
    [/(побед|victory|remembrance)/i, 'star'],
    [/(независим|единств|independence|national|republic|конституц)/i, 'flag'],
    [/(хэллоуин|halloween|самайн|samhain|дзяды|day\s*of\s*the\s*dead)/i, 'ghost'],
    [/(купал|солнцеворот|солнцестоя|midsummer|solstice)/i, 'fire'],
    [/(урожа|жатв|harvest|осенин|покров|thanksgiving)/i, 'wheat'],
    [/(троиц|whitsun|pentecost)/i, 'leaf'],
    [/(знани|school|university)/i, 'school'],
    [/(карнавал|маскарад|carnival|masquerade)/i, 'mask'],
    [/(радониц|родительск|поминал|memorial)/i, 'feather'],
    [/(пост\b|\bfast|lent|рамадан|ramadan)/i, 'moon'],
];
const ICON_BY_TYPE = { religious: 'church', folk: 'wheat', seasonal: 'leaf', state: 'flag', supernatural: 'ghost', fast: 'moon', memorial: 'feather' };

export function holidayIcon(holiday) {
    if (!holiday) return 'fa-calendar-days';
    if (holiday.birthday) return ICONS.cake;
    if (ICONS[holiday.icon]) return ICONS[holiday.icon];
    const text = `${holiday.title || ''} ${holiday.meaning || ''}`;
    for (const [pattern, key] of ICON_BY_NAME) if (pattern.test(text)) return ICONS[key];
    return ICONS[ICON_BY_TYPE[holiday.type]] || 'fa-star';
}

// ── Дни ────────────────────────────────────────────────────────────────────

export function dayOfIso(value) {
    const match = /^(\d{1,4})-(\d{1,2})-(\d{1,2})$/.exec(String(value ?? '').trim());
    if (!match) return null;
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (year < 1) return null;
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return Math.round(date.getTime() / 86400000);
}

export function isoOfDay(dayNumber) {
    const date = new Date(dayNumber * 86400000);
    return `${String(date.getUTCFullYear()).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

// ── Пасха ──────────────────────────────────────────────────────────────────
// Переходящие праздники модель путает чаще всего, поэтому дату Пасхи считаем
// сами и подсказываем: от неё отсчитываются и Масленица, и Троица.
const JDN_EPOCH = 2440588;
function julianDayNumber(year, month, day, julian) {
    const a = Math.floor((14 - month) / 12), y = year + 4800 - a, m = month + 12 * a - 3;
    const base = day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4);
    return julian ? base - 32083 : base - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
}

function orthodoxEaster(year) {
    const a = year % 4, b = year % 7, c = year % 19;
    const d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7;
    const month = Math.floor((d + e + 114) / 31), day = ((d + e + 114) % 31) + 1;
    return { julian: `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, day: julianDayNumber(year, month, day, true) - JDN_EPOCH };
}

function westernEaster(year) {
    const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
    const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
    return dayOfIso(`${year}-${month}-${day}`);
}

export function easterHint(currentIso) {
    const today = dayOfIso(currentIso);
    if (today === null) return '';
    const year = Number(isoOfDay(today).slice(0, 4));
    if (year < 33 || year > 2300) return '';
    const one = y => {
        const orthodox = orthodoxEaster(y);
        if (y < 1583) return `${y}: ${y}-${orthodox.julian} (Julian calendar)`;
        const western = isoOfDay(westernEaster(y)), eastern = isoOfDay(orthodox.day);
        return western === eastern ? `${y}: ${western}, Western and Orthodox alike` : `${y}: Western ${western}, Orthodox ${eastern}`;
    };
    const month = Number(isoOfDay(today).slice(5, 7));
    const years = month >= 10 ? [year, year + 1] : [year];
    return `If Christian feasts belong to this setting, Easter falls on ${years.map(one).join('; ')}; movable feasts count from it.`;
}

// ── Записи ─────────────────────────────────────────────────────────────────

const titleKey = title => String(title || '').toLowerCase().replace(/ё/g, 'е').replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const clampInt = (value, min, max, fallback) => {
    const number = Math.round(Number(value));
    return Number.isFinite(number) && value !== '' && value !== null ? Math.max(min, Math.min(max, number)) : fallback;
};

export function normalizeHoliday(item) {
    const title = String(item?.title || item?.name || '').trim().slice(0, 80);
    const start = dayOfIso(item?.date ?? item?.start);
    if (!title || start === null) return null;
    const type = String(item.type || '').trim().toLowerCase();
    const icon = String(item.icon || '').trim().toLowerCase().replace(/^fa-/, '');
    return {
        id: String(item.id || `holiday_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
        title,
        date: isoOfDay(start),
        days: clampInt(item.days, 1, 60, 1),
        meaning: String(item.meaning || '').trim().slice(0, 240),
        type: HOLIDAY_TYPES.includes(type) ? type : 'folk',
        prep: clampInt(item.prep, 0, 45, null),
        icon: ICONS[icon] ? icon : '',
        // Свой праздник добавил или поправил пользователь: подбор его не
        // перезаписывает, не вытесняет лимитом и не стирает при пересборке.
        custom: Boolean(item.custom),
        // Ежегодный переезжает на следующий год, когда прошёл. Месяц-день
        // помним отдельно: 29 февраля иначе навсегда съехало бы на 28-е.
        yearly: Boolean(item.yearly),
        ...(item.yearly ? { monthDay: yearlyMonthDay(item.monthDay, isoOfDay(start)) } : {}),
    };
}

// Сохранённый месяц-день верен, пока дата не ушла от него дальше, чем на день
// (29 февраля в невисокосный год): иначе дату поправили руками.
function yearlyMonthDay(stored, iso) {
    const own = iso.slice(5);
    if (!/^\d{2}-\d{2}$/.test(stored || '')) return own;
    return stored.slice(0, 2) === own.slice(0, 2) && Math.abs(Number(stored.slice(3)) - Number(own.slice(3))) <= 1 ? stored : own;
}

function rollYearly(holiday, today) {
    if (!holiday.yearly || today === null || holidayEnd(holiday) >= today) return holiday;
    const [month, day] = (holiday.monthDay || holiday.date.slice(5)).split('-');
    const on = year => dayOfIso(`${year}-${month}-${day}`) ?? dayOfIso(`${year}-${month}-${Number(day) - 1}`);
    const current = Number(isoOfDay(today).slice(0, 4));
    for (const year of [current - 1, current, current + 1]) {
        const start = on(year);
        if (start !== null && start + holiday.days - 1 >= today) return { ...holiday, date: isoOfDay(start), monthDay: `${month}-${day}` };
    }
    return holiday;
}

export function normalizeHolidayCalendar(calendar) {
    const today = dayOfIso(calendar.currentDate);
    calendar.holidays = (Array.isArray(calendar.holidays) ? calendar.holidays : []).map(normalizeHoliday).filter(Boolean).map(holiday => rollYearly(holiday, today));
    calendar.holidayBans = (Array.isArray(calendar.holidayBans) ? calendar.holidayBans : []).map(titleKey).filter(Boolean);
    calendar.era = String(calendar.era || '').trim().slice(0, 160);
    calendar.holidaysCheckedFor = typeof calendar.holidaysCheckedFor === 'string' ? calendar.holidaysCheckedFor : null;
}

export const holidayStart = holiday => dayOfIso(holiday.date);
export const holidayEnd = holiday => holidayStart(holiday) + (holiday.days || 1) - 1;
export const prepWindow = holiday => holiday.prep ?? PREP_BY_TYPE[holiday.type] ?? 2;

// Один и тот же праздник: то же название и та же пора года. Пасха прошлого и
// этого года — уже два разных.
function sameHoliday(a, b) {
    return titleKey(a.title) === titleKey(b.title) && Math.abs(holidayStart(a) - holidayStart(b)) <= 45;
}

export const holidayBanned = (calendar, title) => (calendar.holidayBans || []).includes(titleKey(title));

export function banHoliday(calendar, id) {
    const holiday = (calendar.holidays || []).find(item => item.id === id);
    if (!holiday) return false;
    // Свой праздник просто удаляется: запрещать его подбор незачем.
    if (holiday.custom) { calendar.holidays = calendar.holidays.filter(item => item !== holiday); return true; }
    const key = titleKey(holiday.title);
    if (key && !calendar.holidayBans.includes(key)) calendar.holidayBans.push(key);
    calendar.holidays = calendar.holidays.filter(item => titleKey(item.title) !== key);
    return true;
}

export function banHolidayTitle(calendar, title) {
    const key = titleKey(title);
    if (key && !calendar.holidayBans.includes(key)) calendar.holidayBans.push(key);
}

function sortAndPrune(calendar) {
    const today = dayOfIso(calendar.currentDate);
    const sorted = calendar.holidays
        .filter(holiday => today === null || holidayEnd(holiday) >= today - HOLIDAY_KEEP_PAST_DAYS)
        .sort((a, b) => holidayStart(a) - holidayStart(b));
    // Сверх лимита уходят самые ранние из подобранных, свои остаются.
    let excess = sorted.length - HOLIDAY_LIMIT;
    calendar.holidays = sorted.filter(holiday => excess <= 0 || holiday.custom || (excess--, false));
}

/** @returns {number} сколько праздников прибавилось */
export function applyHolidayUpdates(calendar, result, { rebuild = false } = {}) {
    if (!result || typeof result !== 'object') return 0;
    const era = String(result.era || '').trim();
    if (era) calendar.era = era.slice(0, 160);
    const today = dayOfIso(calendar.currentDate);
    const incoming = (Array.isArray(result.holidays) ? result.holidays : [])
        .map(item => normalizeHoliday({ ...item, custom: false, yearly: false }))
        .filter(holiday => holiday && !holidayBanned(calendar, holiday.title) && (today === null || holidayEnd(holiday) >= today));
    // Пересборка заменяет всё подобранное, что ещё впереди; прошедшее — уже
    // история, свои праздники — решение пользователя.
    if (rebuild) calendar.holidays = calendar.holidays.filter(holiday => holiday.custom || (today !== null && holidayEnd(holiday) < today));
    let added = 0;
    for (const holiday of incoming) {
        const existing = calendar.holidays.findIndex(item => sameHoliday(item, holiday));
        if (existing >= 0 && calendar.holidays[existing].custom) continue;
        if (existing >= 0) calendar.holidays[existing] = { ...holiday, id: calendar.holidays[existing].id };
        else { calendar.holidays.push(holiday); added++; }
    }
    sortAndPrune(calendar);
    return added;
}

// ── Дни рождения ───────────────────────────────────────────────────────────
// Дата рождения в календаре лежит без года, а праздником она становится на
// конкретный день: ближайший, начиная с сегодняшнего. Хранить такие праздники
// незачем — их всегда можно вывести заново, и правка дня рождения тогда сразу
// видна и здесь.
//
// Модели день рождения пропускают, если его никто не напомнил, поэтому свой день
// рождения у героев — полноценный праздник со сроком подготовки, а чужой идёт
// фоном: позвать на него — дело приглашений.
const BIRTHDAY_PREP = { protagonist: 3, other: 1 };

function birthdayOccurrence(monthDay, today, fromYear) {
    const match = /^(\d{2})-(\d{2})$/.exec(String(monthDay || ''));
    if (!match) return null;
    // 29 февраля в невисокосный год отмечают 28-го.
    const on = year => dayOfIso(`${year}-${match[1]}-${match[2]}`) ?? dayOfIso(`${year}-${match[1]}-${Number(match[2]) - 1}`);
    for (const year of [fromYear, fromYear + 1]) {
        const day = on(year);
        if (day !== null && day >= today) return day;
    }
    return null;
}

const nameKey = value => String(value || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// «Анна Петровна» в календаре и «Анна» в карточке — один человек: сравниваем
// по первому слову, если целиком не совпало.
function samePerson(person, name) {
    const a = nameKey(person), b = nameKey(name);
    if (!a || !b) return false;
    return a === b || a.split(' ')[0] === b.split(' ')[0];
}

// back — сколько дней назад ещё считать: итог вчерашнего дня рождения пишется
// уже на следующий день.
export function birthdayHolidays(calendar, names = {}, back = 0) {
    const current = dayOfIso(calendar?.currentDate);
    if (current === null) return [];
    const today = current - back;
    const year = Number(isoOfDay(today).slice(0, 4));
    return (calendar.birthdays || []).flatMap(birthday => {
        const day = birthdayOccurrence(birthday.monthDay, today, year);
        if (day === null) return [];
        const whose = samePerson(birthday.person, names.char) ? 'char' : samePerson(birthday.person, names.user) ? 'user' : null;
        return [{
            id: `birthday_${birthday.id || nameKey(birthday.person)}_${isoOfDay(day)}`,
            title: birthday.person,
            person: birthday.person,
            date: isoOfDay(day),
            days: 1,
            meaning: String(birthday.note || '').trim(),
            type: 'birthday',
            prep: whose ? BIRTHDAY_PREP.protagonist : BIRTHDAY_PREP.other,
            icon: 'cake',
            birthday: true,
            whose,
        }];
    });
}

/**
 * Праздники, которые ещё не кончились, с днями до начала.
 * С names к ним примешиваются дни рождения: для показа и промпта, но не для
 * подсчёта «хватает ли праздников мира» — тот должен видеть только их.
 */
// Праздники мира можно выключить в настройках: тогда остаются только дни
// рождения. Флаг держим здесь, чтобы не протаскивать настройки в каждый вызов.
let worldHolidaysOn = true;
export function setWorldHolidays(on) { worldHolidaysOn = on !== false; }
export const worldHolidaysEnabled = () => worldHolidaysOn;

export function upcomingHolidays(calendar, names = null) {
    const today = dayOfIso(calendar?.currentDate);
    if (today === null) return [];
    return [...(calendar.holidays || []).filter(holiday => worldHolidaysOn || holiday.custom), ...(names ? birthdayHolidays(calendar, names) : [])]
        .filter(holiday => holidayEnd(holiday) >= today)
        .map(holiday => ({ holiday, daysTo: holidayStart(holiday) - today, dayIndex: today - holidayStart(holiday) + 1 }))
        // В один день свой день рождения важнее любого праздника мира.
        .sort((a, b) => a.daysTo - b.daysTo || Number(Boolean(b.holiday.whose)) - Number(Boolean(a.holiday.whose)));
}

export function holidaysOnDay(calendar, iso) {
    const day = dayOfIso(iso);
    if (day === null) return [];
    return (calendar?.holidays || []).filter(holiday => (worldHolidaysOn || holiday.custom) && day >= holidayStart(holiday) && day <= holidayEnd(holiday));
}

// Подбирать ли праздники: дата известна, а впереди их меньше двух. На одну и ту
// же дату спрашиваем один раз, иначе пустой ответ модели повторялся бы на каждом
// интервале.
export function holidaysNeeded(calendar) {
    if (!worldHolidaysOn || !calendar?.currentDate || calendar.holidaysCheckedFor === calendar.currentDate) return false;
    return upcomingHolidays(calendar).length < HOLIDAYS_AHEAD_MIN;
}
