import { escapeHtml } from './utils.js';
import { t } from './i18n.js';
import { dayOfIso, isoOfDay } from './holidays.js';

// Люди истории: все, кроме двух героев, — кто кому кем приходится, когда у кого
// день рождения и как каждый ладит с героями. Без этого модель путает, чья мать
// чья, забывает про брата, о котором говорили сорок сообщений назад, и каждый
// раз заново решает, дружит ли сосед с героиней.
//
// Хранится в state.cast — там же и в той же форме (name, role, relation, knows),
// что и у Хранителя знаний: оба ведут один и тот же список людей.

export const CAST_LIMIT = 40;
export const CAST_GROUPS = Object.freeze(['kin_user', 'kin_char', 'kin_both', 'friend', 'acquaintance', 'other']);
// Перепись — раз в столько разобранных сообщений, а пока людей почти нет — чаще.
export const CENSUS_EVERY = 20;
const CENSUS_EVERY_SPARSE = 8;
export const CENSUS_DEPTH = 40;
export const LOOK_LIMIT = 240;

const nameKey = value => String(value || '').normalize('NFKC').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Один и тот же человек: то же имя или одно имя целиком — первое слово другого («Млада» и «Млада Гордеевна») */
export function samePerson(a, b) {
    const x = nameKey(a), y = nameKey(b);
    if (!x || !y) return false;
    if (x === y) return true;
    const wx = x.split(' '), wy = y.split(' ');
    return wx[0].length >= 3 && wx[0] === wy[0] && (wx.length === 1 || wy.length === 1);
}

// «Мать Алексея», «тёща», «старший брат» — это роль, а не имя. Такого человека
// храним безымянным: имя появится, когда его назовёт история.
const ROLE_WORD = /^(?:(?:мать|мама|матушка|отец|папа|батюшка|брат|сестра|сын|дочь|дочка|жена|муж|тёща|теща|тесть|свекровь|свёкор|свекор|золовка|деверь|шурин|сноха|невестка|зять|дед|дедушка|бабка|бабушка|дядя|тётя|тетя|mother|father|mom|dad|brother|sister|son|daughter|wife|husband|aunt|uncle)(?![\p{L}])|старш|младш|крёстн|крестн|grand)/iu;
const STUB = /^(name|имя|\?+|<.*>|unknown|неизвестно)$/i;
const NO_TIE = /^(никто|никем|нет|не родня|чужой|чужая|none|nobody|no one|no tie|n\/a|—|-)$/i;
const tieOf = value => {
    const text = String(value || '').trim().slice(0, 60);
    return text && !NO_TIE.test(text) && !STUB.test(text) ? text : '';
};
const relOf = value => {
    if (value === null || value === undefined || value === '') return null;
    const number = Math.round(Number(value));
    return Number.isFinite(number) ? Math.max(-100, Math.min(100, number)) : null;
};

/** «21.12», «21.12.1123», «1123-12-21», «12-21» → «21.12» / «21.12.1123» или '' */
export function normalizeBirthday(value) {
    const text = String(value ?? '').trim();
    let day, month, year = null, match;
    if ((match = /^(\d{1,2})[./](\d{1,2})(?:[./](\d{1,4}))?$/.exec(text))) [day, month, year] = [+match[1], +match[2], match[3] ? +match[3] : null];
    else if ((match = /^(\d{1,4})-(\d{1,2})-(\d{1,2})$/.exec(text))) [year, month, day] = [+match[1], +match[2], +match[3]];
    else if ((match = /^(\d{1,2})-(\d{1,2})$/.exec(text))) [month, day] = [+match[1], +match[2]];
    else return '';
    // Проверяем по високосному году: 29 февраля — настоящая дата рождения.
    if (dayOfIso(`2000-${month}-${day}`) === null) return '';
    const base = `${String(day).padStart(2, '0')}.${String(month).padStart(2, '0')}`;
    return year && year >= 1 ? `${base}.${year}` : base;
}

const birthdayParts = text => {
    const match = /^(\d{2})\.(\d{2})(?:\.(\d+))?$/.exec(String(text || ''));
    return match ? { d: +match[1], m: +match[2], y: match[3] ? +match[3] : null } : null;
};
export const birthdayMonthDay = text => {
    const parts = birthdayParts(text);
    return parts ? `${String(parts.m).padStart(2, '0')}-${String(parts.d).padStart(2, '0')}` : '';
};

export function normalizeMember(entry) {
    const source = typeof entry === 'string' ? { name: entry } : (entry || {});
    let name = String(source.name || '').trim().slice(0, 60);
    if (STUB.test(name) || ROLE_WORD.test(name)) name = '';
    const toUser = tieOf(source.toUser), toChar = tieOf(source.toChar);
    if (!name && !toUser && !toChar) return null;
    const group = String(source.group || '').trim();
    return {
        id: String(source.id || `cast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
        name,
        // Поля Хранителя знаний (ветка beta): храним как есть, чтобы списки не разошлись.
        role: String(source.role || '').trim().slice(0, 120),
        // Внешность словами самой истории: без неё модель каждый раз рисует
        // второстепенного человека заново, и у соседки то карие глаза, то серые.
        look: String(source.look || '').trim().slice(0, LOOK_LIMIT),
        relation: String(source.relation || '').trim().slice(0, 160),
        knows: [...new Set((Array.isArray(source.knows) ? source.knows : String(source.knows || '').split('\n'))
            .map(title => String(title || '').trim()).filter(Boolean))].slice(0, 20),
        lastSeen: Number.isInteger(source.lastSeen) ? source.lastSeen : null,
        group: CAST_GROUPS.includes(group) ? group : 'other',
        toUser, toChar,
        birthday: normalizeBirthday(source.birthday),
        relUser: relOf(source.relUser), relChar: relOf(source.relChar),
        howUser: String(source.howUser || '').trim().slice(0, 80),
        howChar: String(source.howChar || '').trim().slice(0, 80),
        gone: Boolean(source.gone),
        edited: Boolean(source.edited),
    };
}

export function normalizeCast(state) {
    const seen = [];
    state.cast = (Array.isArray(state.cast) ? state.cast : []).map(normalizeMember).filter(member => {
        if (!member) return false;
        if (member.name && seen.some(name => samePerson(name, member.name))) return false;
        if (member.name) seen.push(member.name);
        return true;
    }).slice(-CAST_LIMIT);
    state.castMeta ??= {};
    state.castMeta.bans = (Array.isArray(state.castMeta.bans) ? state.castMeta.bans : []).map(String).filter(Boolean);
    state.castMeta.censusAt = Number.isInteger(state.castMeta.censusAt) ? state.castMeta.censusAt : null;
}

export const displayName = member => member.name || [member.toUser, member.toChar].filter(Boolean).join(' / ') || '?';
const banned = (state, name) => Boolean(name) && (state.castMeta?.bans || []).some(item => samePerson(item, name));
// Безымянного узнаём по тому, кем он приходится обоим.
const sameRoles = (a, b) => Boolean(a.toUser || a.toChar) && nameKey(a.toUser) === nameKey(b.toUser) && nameKey(a.toChar) === nameKey(b.toChar);
const findMember = (state, person) => (person.name && state.cast.find(member => samePerson(member.name, person.name)))
    || state.cast.find(member => (!member.name || !person.name) && sameRoles(member, person)) || null;

export function banMember(state, id) {
    const member = state.cast.find(item => item.id === id);
    if (!member) return false;
    if (member.name && !banned(state, member.name)) state.castMeta.bans.push(member.name);
    state.cast = state.cast.filter(item => item !== member);
    return true;
}

// ── Перепись ───────────────────────────────────────────────────────────────

// every — из настроек; 0 значит «только по кнопке».
export function censusDue(state, processedThrough, every = CENSUS_EVERY) {
    if (!(every > 0)) return false;
    const last = state.castMeta?.censusAt ?? -1;
    const gap = processedThrough - last;
    return gap >= every || ((state.cast || []).length < 3 && gap >= Math.min(every, CENSUS_EVERY_SPARSE));
}

/** Ответ переписи → в состояние. @returns {{ added: number, changed: number }} */
export function applyCensus(state, result) {
    let added = 0, changed = 0;
    for (const raw of Array.isArray(result?.people) ? result.people : []) {
        const person = normalizeMember({
            name: raw?.name, group: raw?.group, toUser: raw?.to_user, toChar: raw?.to_char, role: raw?.role, look: raw?.look,
            birthday: raw?.birthday, relUser: raw?.with_user, relChar: raw?.with_char, howUser: raw?.how_user, howChar: raw?.how_char,
        });
        if (!person || banned(state, person.name)) continue;
        const existing = findMember(state, person);
        if (!existing) {
            if (state.cast.length >= CAST_LIMIT) continue;
            state.cast.push(person);
            added++;
            continue;
        }
        let touched = false;
        // Пустую внешность дописываем и после правки руками: это не перезапись,
        // а то, чего пользователь сам не указал.
        if (!existing.look && person.look) { existing.look = person.look; touched = true; }
        // Остальное известного дополняем только пустым: то, что поправил
        // пользователь, перепись не трогает вовсе.
        if (existing.edited) { if (touched) changed++; continue; }
        for (const key of ['name', 'toUser', 'toChar', 'role', 'birthday', 'howUser', 'howChar']) {
            if (!existing[key] && person[key]) { existing[key] = person[key]; touched = true; }
        }
        for (const key of ['relUser', 'relChar']) if (existing[key] === null && person[key] !== null) { existing[key] = person[key]; touched = true; }
        if (person.group !== 'other' && (existing.group === 'other' || (person.group === 'kin_both' && existing.group.startsWith('kin_')))) { existing.group = person.group; touched = true; }
        if (touched) changed++;
    }
    // Отношения меняются по ходу истории — их правит и перепись, и после правки руками.
    for (const raw of Array.isArray(result?.changes) ? result.changes : []) {
        const member = raw?.name && state.cast.find(item => samePerson(item.name, raw.name));
        if (!member) continue;
        if (/^(gone|left|dead)$/i.test(String(raw.status || '').trim())) { member.gone = true; changed++; continue; }
        const before = JSON.stringify([member.relUser, member.relChar, member.howUser, member.howChar, member.look]);
        // Внешность меняется только по истории: шрам, стрижка, отросшая борода.
        if (String(raw.look || '').trim()) member.look = String(raw.look).trim().slice(0, LOOK_LIMIT);
        if (relOf(raw.with_user) !== null) member.relUser = relOf(raw.with_user);
        if (relOf(raw.with_char) !== null) member.relChar = relOf(raw.with_char);
        if (String(raw.how_user || '').trim()) member.howUser = String(raw.how_user).trim().slice(0, 80);
        if (String(raw.how_char || '').trim()) member.howChar = String(raw.how_char).trim().slice(0, 80);
        if (before !== JSON.stringify([member.relUser, member.relChar, member.howUser, member.howChar, member.look])) changed++;
    }
    syncCastBirthdays(state);
    return { added, changed };
}

// Дни рождения людей живут в календаре: оттуда их берут праздники и плашка.
// Записи, заведённые отсюда, помечены и обновляются вслед за человеком; то, что
// календарь знал сам, не трогаем.
export function syncCastBirthdays(state) {
    const birthdays = state.calendar.birthdays;
    for (const member of state.cast) {
        const monthDay = birthdayMonthDay(member.birthday);
        if (!member.name || !monthDay) continue;
        const note = [member.toUser, member.toChar].filter(Boolean).join(' · ');
        const existing = birthdays.find(entry => samePerson(entry.person, member.name));
        if (!existing) birthdays.push({ id: `birthday_${member.id}`, person: member.name, monthDay, note, fromCast: true });
        else if (existing.fromCast) Object.assign(existing, { monthDay, note: existing.note || note });
    }
}

// Кого часто называют в истории — подсказка для переписи. Слово с заглавной
// буквы посреди предложения почти всегда имя; падежи сводим к общей основе.
const NAME_STOP = new Set(['вы', 'вас', 'вам', 'ваш', 'ваша', 'ваше', 'ваши', 'бог', 'бога', 'господь', 'господи', 'боже',
    'god', 'lord', 'sir', 'madam', 'miss', 'mister', 'lady', 'king', 'queen',
    'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
    'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']);
const stemOf = word => {
    const text = String(word || '').toLowerCase().replace(/ё/g, 'е');
    return text.length <= 4 ? text : text.slice(0, Math.min(5, text.length - 1));
};

export function nameCandidates(texts, exclude = [], max = 8, min = 3) {
    const skip = new Set(exclude.flatMap(name => String(name || '').split(/[^\p{L}]+/u)).filter(word => word.length >= 3).map(stemOf));
    const seen = new Map();
    const pattern = /(?<=[\p{Ll}\d,;)]\s{1,3})(\p{Lu}\p{Ll}{2,})(?![\p{L}])/gu;
    for (const text of texts) {
        const clean = String(text || '').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ');
        for (const match of clean.matchAll(pattern)) {
            const word = match[1];
            if (NAME_STOP.has(word.toLowerCase())) continue;
            const stem = stemOf(word);
            if (skip.has(stem)) continue;
            const entry = seen.get(stem) || { n: 0, forms: new Map() };
            entry.n++;
            entry.forms.set(word, (entry.forms.get(word) || 0) + 1);
            seen.set(stem, entry);
        }
    }
    return [...seen.values()].filter(entry => entry.n >= min).sort((a, b) => b.n - a.n).slice(0, max)
        .map(entry => ({ name: [...entry.forms.entries()].sort((a, b) => b[1] - a[1])[0][0], n: entry.n }));
}

// ── Кто сейчас в сцене ────────────────────────────────────────────────────
// В промпт уходит не весь список, а те, чьё имя звучит в последних сообщениях:
// о брате, которого нет рядом, модели в этом ответе знать незачем.
export function presentPeople(cast, recentText) {
    const text = ` ${nameKey(recentText)} `;
    if (!text.trim()) return [];
    const stem = word => word.length >= 6 ? word.slice(0, -2) : word.length >= 4 ? word.slice(0, -1) : word;
    return (cast || []).filter(member => {
        if (member.gone || !member.name) return false;
        return nameKey(member.name).split(' ').filter(word => word.length >= 3).some(word => text.includes(` ${stem(word)}`));
    });
}

export function relLevel(value) {
    if (value === null || value === undefined) return '';
    if (value <= -60) return 'enmity';
    if (value <= -25) return 'conflict';
    if (value < -5) return 'cool';
    if (value <= 10) return 'neutral';
    if (value <= 50) return 'warm';
    return 'close';
}

// ── Вкладка ───────────────────────────────────────────────────────────────

const GROUP_LABELS = {
    kin_user: name => t('Родня · {name}', { name }),
    kin_char: (_, name) => t('Родня · {name}', { name }),
    kin_both: () => t('Общая семья'),
    friend: () => t('Друзья'),
    acquaintance: () => t('Знакомые'),
    other: () => t('Остальные'),
};
const LEVEL_LABELS = { enmity: 'вражда', conflict: 'конфликт', cool: 'прохладно', neutral: 'ровно', warm: 'тепло', close: 'близко' };

function age(member, today) {
    const parts = birthdayParts(member.birthday);
    if (!parts?.y || today === null) return null;
    const now = isoOfDay(today).split('-').map(Number);
    const years = now[0] - parts.y - (now[1] < parts.m || (now[1] === parts.m && now[2] < parts.d) ? 1 : 0);
    return years >= 0 && years < 200 ? years : null;
}

function birthdayIn(member, today) {
    const parts = birthdayParts(member.birthday);
    if (!parts || today === null) return null;
    const year = Number(isoOfDay(today).slice(0, 4));
    for (const y of [year, year + 1]) {
        const day = dayOfIso(`${y}-${parts.m}-${parts.d}`) ?? dayOfIso(`${y}-${parts.m}-${parts.d - 1}`);
        if (day !== null && day >= today) return day - today;
    }
    return null;
}

function relBar(value, how, who) {
    const level = relLevel(value);
    if (!level && !how) return '';
    const width = value === null ? 0 : Math.abs(value) / 2;
    return `<div class="mnema-person-rel ${value !== null && value < 0 ? 'negative' : ''}">
        <span class="mnema-person-rel-who">${escapeHtml(who)}</span>
        <span class="mnema-person-rel-track"><i style="${value !== null && value < 0 ? 'right' : 'left'}: 50%; width: ${width}%"></i></span>
        <small>${escapeHtml([level ? t(LEVEL_LABELS[level]) : '', how].filter(Boolean).join(' · '))}</small>
    </div>`;
}

function personCard(member, names, today) {
    const ties = [
        member.toUser ? `${escapeHtml(names.user)}: ${escapeHtml(member.toUser)}` : '',
        member.toChar ? `${escapeHtml(names.char)}: ${escapeHtml(member.toChar)}` : '',
    ].filter(Boolean).join(' · ');
    const years = age(member, today);
    const until = birthdayIn(member, today);
    const birthday = member.birthday ? `<span class="mnema-person-birthday"><i class="fa-solid fa-cake-candles"></i> ${escapeHtml(member.birthday)}${years !== null ? ` · ${t('{n} лет', { n: years })}` : ''}${until !== null && until <= 14 ? ` · <b>${until === 0 ? t('сегодня') : t('через {n} дн.', { n: until })}</b>` : ''}</span>` : '';
    const initial = (member.name || '?').trim().charAt(0).toUpperCase();
    return `<article class="mnema-person ${member.gone ? 'gone' : ''}">
        <header>
            <span class="mnema-person-avatar">${escapeHtml(initial)}</span>
            <div><strong>${escapeHtml(member.name || t('Имя не названо'))}</strong>${ties ? `<small>${ties}</small>` : ''}</div>
            <button type="button" class="mnema-person-remove" data-person-id="${escapeHtml(member.id)}" title="${t('Убрать человека — перепись его не вернёт')}" aria-label="${t('Убрать человека')}"><i class="fa-solid fa-xmark"></i></button>
        </header>
        ${member.role ? `<p>${escapeHtml(member.role)}</p>` : ''}
        ${member.look ? `<p class="mnema-person-look"><i class="fa-solid fa-eye" aria-hidden="true"></i> ${escapeHtml(member.look)}</p>` : ''}
        ${birthday}
        ${relBar(member.relUser, member.howUser, names.user)}
        ${relBar(member.relChar, member.howChar, names.char)}
        ${member.gone ? `<em class="mnema-person-gone">${t('ушёл из истории')}</em>` : ''}
    </article>`;
}

export function renderPeople(state, names) {
    const box = document.getElementById('mnema_people');
    if (!box) return;
    const cast = state?.cast || [];
    const today = dayOfIso(state?.calendar?.currentDate);
    $('#mnema_people_count').text(cast.length || '');
    if (!cast.length) {
        box.innerHTML = `<div class="mnema-calendar-empty">${t('Людей пока нет. Перепись пройдёт сама после анализа — или нажмите кнопку переписи.')}</div>`;
        return;
    }
    box.innerHTML = CAST_GROUPS.map(group => {
        const members = cast.filter(member => member.group === group);
        if (!members.length) return '';
        return `<section class="mnema-people-group">
            <div class="mnema-calendar-list-title"><span>${escapeHtml(GROUP_LABELS[group](names.user, names.char))}</span><b>${members.length}</b></div>
            <div class="mnema-people-grid">${members.map(member => personCard(member, names, today)).join('')}</div>
        </section>`;
    }).join('');
}
