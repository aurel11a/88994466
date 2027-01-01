import { timelessActive, applyTimelessScene, normalizeTimeless } from './timeless.js';
import { timelessSectionsHtml, mountTimelessTabs, selectTimelessTab } from './timeless-ui.js';
import { infoblockTheme, themedInfoblockHeader } from './infoblock-themes.js';
import { observatoryGauge } from './observatory-art.js';
import { mountSecretCarousels } from './secret-pages.js';
import { icon } from './icons.js';
import { isRussianUi, t } from './i18n.js';
import { getContext } from '/scripts/extensions.js';
import { escapeHtml } from './utils.js';
import { applySecretsUpdate, normalizeClock, timeOfDayFromClock } from './state.js';
import { galleryEnabled } from './gallery-data.js';
import { dateFromIso, expandShortYear, formatCalendarDate, isoFromParts } from './calendar.js';
import { nearestStoryPlan } from './prompts.js';
import { upcomingHolidays } from './holidays.js';
import { occasionDetailsHtml } from './occasions.js';
import { displayName, relLevel } from './people.js';

// Режим «инфоблок»: основная модель чата дописывает в конец ответа одну строку
// [MN: ...], мы её разбираем, вырезаем из текста сообщения (в контекст она уже
// не попадёт) и рисуем плашку. Тяжёлые разделы по-прежнему заполняет Extra API.
const TAG = /\[MN:\s*([^\]]*)\]/i;
const SCENE_KEY = 'mnema_scene';

// Инструкция намеренно короткая: длинные схемы ролевые модели игнорируют.
// Состояние и правила поведения идут выше, в блоке памяти, — здесь только
// формат строки, и он стоит последним: ближний к концу контекста выполняется
// заметно надёжнее.
export function infoblockInstruction(settings = {}) {
    return [
        'Add one line in exactly this format at the very end of your reply, listing ONLY the fields whose value actually changed in it:',
        '[MN: clock: HH:MM | location: place | setting: indoors/outdoors | weather: weather and temperature | description: full description of the new location | char_outfit: main character clothing | user_outfit: user character clothing'
            + ((settings.trackCalendar || timelessActive(settings)) ? ' | date: DD.MM.YYYY' : '') + (settings.trackCalendar ? ' | plan: commitment, DD.MM.YYYY HH:MM' : '')
            + (timelessActive(settings) ? ' | jump: controlled/uncontrolled/return/jump | origin_date: DD.MM.YYYY | origin_clock: HH:MM | return_at: established return time | era: historical era' : '')
            + (settings.trackSecrets ? ' | revealed: exact existing secret title' : '') + ']',
        'Mnema merges these changes into the state above and sends the result back next turn.',
        '- Omit unchanged and unknown fields; no placeholders. A missing field keeps its previous value. If nothing changed, omit the whole tag.',
        '- Never invent a replacement fact just to fill the tag, and never repeat unchanged details for bookkeeping. The date may change only if actual narrative evidence establishes the new current day; do not use dates mentioned in plans, memories or dialogue about other days.',
        '- clock is in-story time, never real-world time. Field values must not contain |, [ or ].',
        '- description belongs in the same tag as a location change: the new place exactly as you narrated it. Include char_outfit or user_outfit when clothing is first established or changes, with accessories and condition.',
        settings.trackCalendar ? '- plan only for a new or changed commitment made in this scene; omit an unknown date.' : '- Calendar is off: omit plan.' + (timelessActive(settings) ? '' : ' Omit date.'),
        ...(timelessActive(settings) ? ['- date and clock are the local destination. For a real jump include jump and the arrival date, clock and place if established; use a four-digit year. Never tag a flashback, memory, future plan or letter as a real jump. origin_date and origin_clock are the native timeline only when newly established or changed, return_at only for an explicitly scheduled return. Do not invent these values.'] : []),
        ...(settings.trackSecrets ? ['- revealed only when an existing secret actually became known to both protagonists in this reply, including world secrets. Copy its title exactly, never its contents; suspicion and hints are not disclosure. Repeat the field for several disclosures.'] : []),
        '- Field values in the language of the story, labels in English. Write only the story: never explain, repeat or mention the tag.',
        'Example when only time changed: [MN: clock: 21:40]',
    ].join('\n');
}

function parsePlans(parts, anchorDate) {
    const plans = [];
    for (const part of parts) {
        const match = /^(?:plan|план)\s*:\s*(.+)$/i.exec(part.trim());
        if (!match) continue;
        const body = match[1].trim();
        if (/^[-—–?]*$/.test(body) || /^(?:unchanged|unknown|n\/?a)$/i.test(body)) continue;
        const when = /(\d{1,2})[.\/](\d{1,2})(?:[.\/](\d{2,4}))?(?:\s+(\d{1,2}[:.]\d{2}))?\s*$/.exec(body);
        const title = (when ? body.slice(0, when.index) : body).replace(/[,;]\s*$/, '').trim();
        if (!title) continue;
        let date = null;
        if (when) {
            const year = when[3] ? expandShortYear(when[3], anchorDate) : anchorDate?.getFullYear();
            if (year) date = isoFromParts(year, when[2], when[1]);
        }
        plans.push({ title: title.slice(0, 120), date, time: normalizeClock(when?.[4]) });
    }
    return plans;
}

export function parseSceneTag(text, anchorIso = null) {
    const match = TAG.exec(String(text || ''));
    if (!match) return null;
    const parts = /^unchanged$/i.test(match[1].trim()) ? [] : match[1].split('|').map(part => part.trim());
    const named = /^(?:clock|date|location|setting|weather|description|char_outfit|user_outfit|plan|revealed|jump|origin_date|origin_clock|return_at|era)\s*:/i.test(parts[0] || '');
    const optionalParts = named ? parts : parts.slice(5);
    const value = index => {
        const key = ['clock', 'date', 'location', 'setting', 'weather'][index];
        const field = named ? parts.find(part => new RegExp('^' + key + '\\s*:', 'i').test(part)) : null;
        const raw = named ? (field ? field.slice(field.indexOf(':') + 1).trim() : '') : parts[index] || '';
        return /^[-—–?]*$/.test(raw) || /^(?:n\/?a|unknown|unchanged|неизвестно)$/i.test(raw) ? '' : raw;
    };
    const dateRaw = value(1);
    const dateMatch = /^(\d{1,2})[.\/](\d{1,2})[.\/](\d{1,4})$/.exec(dateRaw);
    const year = dateMatch ? expandShortYear(dateMatch[3], dateFromIso(anchorIso)) : null;
    const indoorRaw = value(3).toLowerCase();
    const weatherRaw = value(4);
    const temperature = /(-?\+?\d{1,2})\s*°?\s*[cс]?\b/.exec(weatherRaw.replace(/^\+/, ''))?.[1];
    const optional = key => {
        const part = optionalParts.find(part => new RegExp('^' + key + '\\s*:', 'i').test(part));
        const raw = part ? part.slice(part.indexOf(':') + 1).trim() : '';
        return /^[-—–?]*$/.test(raw) || /^(?:n\/?a|unknown|unchanged)$/i.test(raw) ? '' : raw;
    };
    const date = dateMatch ? isoFromParts(year, dateMatch[2], dateMatch[1]) : null;

    const originRaw = /^(\d{1,2})[.\/](\d{1,2})[.\/](\d{4})$/.exec(optional('origin_date'));
    return {
        jump: /^(controlled|uncontrolled|return|jump)$/.test(optional('jump').toLowerCase()) ? optional('jump').toLowerCase() : '',
        originDate: originRaw ? isoFromParts(Number(originRaw[3]),originRaw[2],originRaw[1]) : null,
        originClock: normalizeClock(optional('origin_clock')),
        returnAt: optional('return_at').slice(0,120),
        era: optional('era').slice(0,120),
        raw: match[0],
        clock: normalizeClock(value(0)),
        date,
        location: value(2).replace(/^["'«»]|["'«»]$/g, '').slice(0, 120),
        description: optional('description').slice(0, 2400),
        characterOutfit: optional('char_outfit').slice(0, 1200),
        userOutfit: optional('user_outfit').slice(0, 1200),
        indoor: /внутри|indoor|inside|помещен/.test(indoorRaw) ? true : /снаружи|outdoor|outside|улиц/.test(indoorRaw) ? false : null,
        weather: weatherRaw.replace(/,?\s*-?\+?\d{1,2}\s*°?\s*[cс]?\b/i, '').replace(/[,;]\s*$/, '').trim().slice(0, 60),
        temperature: temperature === undefined ? null : Number(temperature),
        plans: parsePlans(optionalParts, dateFromIso(date || anchorIso)),
        revealedSecrets: optionalParts.flatMap(part => {
            const revealed = /^revealed\s*:\s*(.+)$/i.exec(part)?.[1]?.trim();
            return revealed && !/^[-—–?]*$/.test(revealed) && !/^(?:none|unknown|unchanged|n\/?a)$/i.test(revealed) ? [revealed] : [];
        }),
    };
}

// Строка метки вырезается из самого сообщения, а не прячется стилями: так она
// не попадёт ни в следующий запрос, ни в перегенерацию.
export function stripSceneTag(text) {
    return String(text || '').replace(new RegExp(TAG.source, 'gi'), '').replace(/[ \t]+$/gm, '').replace(/\n{3,}$/, '\n').trimEnd();
}

export function hasSceneTag(text) {
    return TAG.test(String(text || ''));
}

// Разбирать только message.mes нельзя: соседние расширения держат свою копию
// ответа (display_text, текущий свайп) и переписывают mes целиком — метка тогда
// остаётся видимой, но до разбора не доходит. Берём первую копию, где она есть.
export function sceneTagSource(message) {
    if (!message) return '';
    const swipe = Array.isArray(message.swipes) && Number.isInteger(message.swipe_id) ? message.swipes[message.swipe_id] : null;
    for (const text of [message.mes, message.extra?.display_text, swipe]) {
        if (hasSceneTag(text)) return String(text);
    }
    return '';
}

// Метка живёт не только в message.mes. ST рисует сообщение из display_text,
// если его выставил перевод или regex-скрипт «только отображение», а в контекст
// уходит текущий свайп — почистить надо все три копии, иначе метка останется
// видимой или вернётся в промпт при свайпе.
export function stripSceneTagFromMessage(message) {
    if (!message) return false;
    const before = message.mes;
    const displayBefore = message.extra?.display_text;
    message.mes = stripSceneTag(message.mes);
    if (Array.isArray(message.swipes) && Number.isInteger(message.swipe_id) && message.swipes.length > message.swipe_id) {
        message.swipes[message.swipe_id] = message.mes;
    }
    if (displayBefore) message.extra.display_text = stripSceneTag(displayBefore);
    // Чужая копия ответа тоже считается изменением: метка могла остаться только
    // в ней, и без перерисовки она так и висела бы в чате.
    return message.mes !== before || message.extra?.display_text !== displayBefore;
}

export function readStoredScene(message) {
    return message?.extra?.[SCENE_KEY] || null;
}

export function storeScene(message, scene) {
    message.extra = message.extra || {};
    message.extra[SCENE_KEY] = scene;
}

// Метка описывает момент сообщения, поэтому в общее состояние попадают только
// поля, которые действительно двигают сцену вперёд.
export function applySceneToState(state, scene, settings, messageIndex) {
    if (!state || !scene) return false;
    let changed = false;
    if (timelessActive(settings)) {
        const before = {date:state.calendar.currentDate,clock:state.world.clock,place:state.world.location};
        const existing = normalizeTimeless(state.timeless);
        if (scene.jump && (existing.at===null || messageIndex>=existing.at) && !existing.jumps.some(j=>j.at===messageIndex)) {
            // Old century weather and time cannot survive an unknown arrival.
            Object.assign(state.world,{clock:'',location:'',description:'',indoor:null,weather:'',temperature:null,clockIndex:messageIndex});
            state.calendar.currentDate=null; state.calendar.sourceMessageIndex=messageIndex;
            changed=true;
        }
        changed = applyTimelessScene(state,scene,messageIndex,before) || changed;
    }
    const setWorld = (key, value) => {
        if (value === null || value === undefined || value === '' || state.world[key] === value) return;
        state.world[key] = value;
        changed = true;
    };
    // Метка описывает конкретное сообщение, поэтому вместе со временем
    // запоминаем его номер: разбор более раннего интервала не должен потом
    // отмотать часы назад.
    if (scene.clock && (state.world.clockIndex === null || messageIndex >= state.world.clockIndex)) {
        if (state.world.clock !== scene.clock) {
            state.world.clock = scene.clock;
            changed = true;
        }
        state.world.clockIndex = messageIndex;
    }
    const timeOfDay = timeOfDayFromClock(state.world.clock);
    if (state.world.timeOfDay !== timeOfDay) { state.world.timeOfDay = timeOfDay; changed = true; }
    if (scene.location && scene.location.toLowerCase() !== String(state.world.location).toLowerCase()) {
        state.world.location = scene.location;
        state.world.description = '';
        state.world.indoor = null;
        changed = true;
    }
    if (typeof scene.indoor === 'boolean') setWorld('indoor', scene.indoor);
    setWorld('description', scene.description);
    setWorld('characterOutfit', scene.characterOutfit);
    setWorld('userOutfit', scene.userOutfit);
    setWorld('weather', scene.weather);
    if (Number.isFinite(scene.temperature)) setWorld('temperature', scene.temperature);
    if (changed) state.world.updatedAt = new Date().toISOString();

    if (settings.trackCalendar || timelessActive(settings)) {
        if (scene.date && scene.date !== state.calendar.currentDate && (!Number.isInteger(state.calendar.sourceMessageIndex) || messageIndex >= state.calendar.sourceMessageIndex)) {
            state.calendar.currentDate = scene.date;
            state.calendar.sourceMessageIndex = messageIndex;
            state.calendar.viewOffsetWeeks = 0;
            changed = true;
        }
        for (const plan of settings.trackCalendar ? (scene.plans || []) : []) {
            const existing = state.calendar.plans.find(item => item.title.toLowerCase() === plan.title.toLowerCase());
            if (existing) {
                if (plan.date) existing.date = plan.date;
                if (plan.time) existing.time = plan.time;
            } else {
                state.calendar.plans.push({ id: `plan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, title: plan.title, date: plan.date, time: plan.time, details: '' });
            }
            changed = true;
        }
    }
    if (settings.trackSecrets && scene.revealedSecrets?.length) {
        const count = state.secrets.unrevealed.length;
        applySecretsUpdate(state, { reveal: scene.revealedSecrets }, settings);
        if (state.secrets.unrevealed.length !== count) changed = true;
    }
    return changed;
}

// badge живёт внутри подписи, а не рядом со значением: в теме «Часы» значение
// поднято над подписью, и значок, привязанный к нему, уезжал бы в отдельную
// строку. При подписи он держится одинаково во всех оформлениях.
function meter(label, value, tone = '', badge = '', dial = false) {
    const percent = Math.max(0, Math.min(100, Number(value) || 0));
    if (dial) return `<div class="mnema-ib-meter mnema-obs-dial ${tone}">
        <div class="mnema-obs-dial-face" role="progressbar" aria-label="${escapeHtml(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}">${observatoryGauge(percent)}<b>${percent}%</b></div>
        <span class="mnema-obs-dial-label">${escapeHtml(label)}${badge}</span>
    </div>`;
    return `<div class="mnema-ib-meter ${tone}"><div><span>${escapeHtml(label)}${badge}</span><b>${percent}%</b></div><div class="mnema-ib-track" role="progressbar" aria-label="${escapeHtml(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><i style="width:${percent}%"></i></div></div>`;
}

const SEVERITY_LABEL = { minor: 'Лёгкая', moderate: 'Средняя', severe: 'Тяжёлая' };

const MOOD_ICON = { positive: 'faceSmile', neutral: 'faceMeh', negative: 'faceFrown' };

// Настроение висело голой строкой крупнее соседнего текста и читалось как
// случайная реплика. Тон модель записывает давно, но инфоблок его не показывал —
// теперь он и даёт значок с цветом, а сама строка становится отдельной меткой.
function moodChip(mood) {
    if (!mood?.label) return '';
    const tone = MOOD_ICON[mood.tone] ? mood.tone : 'neutral';
    return `<p class="mnema-ib-mood" data-tone="${tone}">${icon(MOOD_ICON[tone])}<span>${escapeHtml(mood.label)}</span></p>`;
}

// Травмы были россыпью одинаковых пилюль: тяжесть читалась только по цвету
// рамки, а подробности не показывались вовсе, хотя модель их записывает.
function injuryList(injuries) {
    if (!injuries.length) return '';
    const line = injury => {
        const severity = SEVERITY_LABEL[injury.severity] ? injury.severity : 'minor';
        const meta = [SEVERITY_LABEL[severity], injury.details].filter(Boolean).join(' · ');
        return `<li data-severity="${severity}">${icon('injury')}<div><b>${escapeHtml(injury.name)}</b><small>${escapeHtml(meta)}</small></div></li>`;
    };
    return `<ul class="mnema-ib-injuries">${injuries.map(line).join('')}</ul>`;
}

const RUNG_STATE_LABEL = { passed: 'Пройдено', current: 'Сейчас', ahead: 'Впереди' };

// Дорожка ступеней. Столбиком все ступени сразу занимали в плашке больше места,
// чем всё остальное вместе, а названия здесь длинные и в строку не ложатся —
// поэтому шкала из точек, а под ней одна карточка той ступени, что выбрана.
// Листается стрелками и самими точками, без перерисовки плашки.
//
// Статус считаем так же, как основная панель: ступень выше текущей, но уже
// отмеченная пройденной, — это откат, и гасить её как «впереди» было бы враньём.
function ladderTrail(ladder, current) {
    if (!ladder.length) return '';
    const stateOf = (rung, index) => index === current ? 'current' : (current >= 0 && index < current) || rung.reached ? 'passed' : 'ahead';
    // Открыта та ступень, на которой история стоит; если её нет — первая.
    const focus = current >= 0 ? current : 0;
    const dots = ladder.map((rung, index) => `<button type="button" class="mnema-ib-trail-dot" data-trail-dot="${index}" data-state="${stateOf(rung, index)}"${index === focus ? ' aria-current="step"' : ''}${Math.abs(index - focus) > 1 ? ' hidden' : ''} title="${escapeHtml(rung.title)}" aria-label="${escapeHtml(rung.title)}"></button>`).join('');
    const cards = ladder.map((rung, index) => `<article class="mnema-ib-trail-card" data-state="${stateOf(rung, index)}"${index === focus ? '' : ' hidden'}>
        <small>${RUNG_STATE_LABEL[stateOf(rung, index)]}</small><strong>${escapeHtml(rung.title)}</strong>${rung.note ? `<p>${escapeHtml(rung.note)}</p>` : ''}
    </article>`).join('');
    // Видно всегда ровно три места, и выбранная ступень держится в среднем. На
    // краю лестницы соседа нет — его место занимает пустышка, иначе выбранная
    // точка съезжала бы с центра именно там, где и так не на что смотреть.
    return `<div class="mnema-ib-trail" data-trail-focus="${focus}" data-trail-size="${ladder.length}" aria-label="Ступени отношений">
        <div class="mnema-ib-trail-rail"><span class="mnema-ib-trail-slot" data-trail-edge="start" aria-hidden="true"${focus > 0 ? ' hidden' : ''}></span>${dots}<span class="mnema-ib-trail-slot" data-trail-edge="end" aria-hidden="true"${focus < ladder.length - 1 ? ' hidden' : ''}></span></div>
        <div class="mnema-ib-trail-view">
            <button type="button" class="mnema-ib-trail-nav" data-trail-nav="-1" title="Предыдущая ступень" aria-label="Предыдущая ступень"${focus === 0 ? ' disabled' : ''}>${icon('chevronLeft')}</button>
            <div class="mnema-ib-trail-cards">${cards}</div>
            <button type="button" class="mnema-ib-trail-nav" data-trail-nav="1" title="Следующая ступень" aria-label="Следующая ступень"${focus === ladder.length - 1 ? ' disabled' : ''}>${icon('chevronRight')}</button>
        </div>
    </div>`;
}

// Чужие тайны — спойлер: пока не нажали «показать», видно только счётчик и
// полосу прогресса раскрытия. peek — множество категорий, которые раскрыты
// прямо сейчас: у персонажа и у мира спойлер свой.
// Кто знает и от кого скрыто — одной строкой под сутью секрета.
const secretCircle = secret => [secret.knownBy ? t('Знают: {who}', { who: secret.knownBy }) : '', secret.hiddenFrom ? t('Скрыт от: {who}', { who: secret.hiddenFrom }) : '']
    .filter(Boolean).map(part => `<p class="mnema-ib-secret-from">${escapeHtml(part)}</p>`).join('');

function secretsSection(state, peek, paged = false) {
    const own = owner => [
        ...state.secrets.revealed.filter(item => (item.owner || 'char') === owner).map(item => ({ ...item, revealed: true })),
        ...state.secrets.unrevealed.filter(item => (item.owner || 'char') === owner).map(item => ({ ...item, revealed: false })),
    ];
    const context = getContext();
    const mine = own('user');
    const theirs = own('char');
    // Общеизвестные — отдельным блоком под колонками: в счётчики раскрытия
    // они не входят и спойлером уже не являются.
    const publicSecrets = state.secrets.public || [];
    const line = (secret, pageAttrs = '', publiclyKnown = false) => `<li class="mnema-ib-secret"${pageAttrs}>${icon(publiclyKnown || secret.revealed ? 'lockOpen' : 'lock')}<div><b>${escapeHtml(secret.title)}</b><small>${publiclyKnown ? 'Раскрыт полностью' : secret.revealed ? 'Раскрыт' : secret.owner === 'world' ? 'Тайна мира' : 'Личная тайна'}</small>${secret.summary ? `<p>${escapeHtml(secret.summary)}</p>` : ''}${secretCircle(secret)}</div></li>`;
    // Observatory uses an inline dossier rather than paragraphs: custom chat
    // themes often apply large margins and line heights to every .mes_text p.
    const compactKnowledge = secret => {
        const rows = [
            ['eye', t('Знают'), secret.knownBy],
            ['eyeSlash', t('Скрыт от'), secret.hiddenFrom],
        ].filter(([, , value]) => value);
        return rows.length ? `<div class="mnema-obs-knowledge">${rows.map(([glyph, label, value]) => `<div class="mnema-obs-knowledge-row">
            <span class="mnema-obs-knowledge-icon">${icon(glyph)}</span><div class="mnema-obs-knowledge-copy"><span class="mnema-obs-knowledge-label">${escapeHtml(label)}</span><span class="mnema-obs-knowledge-separator" aria-hidden="true"> · </span><span class="mnema-obs-knowledge-value" data-mnema-story-text>${escapeHtml(value)}</span></div>
        </div>`).join('')}</div>` : '';
    };
    const compactLine = (secret, owner, i, publiclyKnown) => {
        const key = escapeHtml(JSON.stringify([secret.owner || owner, secret.title]));
        const status = publiclyKnown ? 'Раскрыт полностью' : secret.revealed ? 'Раскрыт' : secret.owner === 'world' ? 'Тайна мира' : 'Личная тайна';
        const glyph = icon(publiclyKnown || secret.revealed ? 'lockOpen' : 'lock');
        const detail = `${secret.summary ? `<div class="mnema-obs-secret-description" data-mnema-story-text>${escapeHtml(secret.summary)}</div>` : ''}${compactKnowledge(secret)}`;
        const heading = `<span class="mnema-obs-secret-glyph">${glyph}</span><span class="mnema-obs-secret-copy"><span class="mnema-obs-secret-title"><b>${escapeHtml(secret.title)}</b><small>${status}</small></span>${secret.summary ? `<span class="mnema-obs-secret-preview" aria-hidden="true">${escapeHtml(secret.summary)}</span>` : ''}</span>`;
        // Only the currently visible card may be expanded. Full content is
        // retained; the compact preview never changes the stored memory.
        return `<li class="mnema-ib-secret mnema-obs-secret-entry" data-secret-page="${key}"${i ? ' hidden' : ''}>
            ${detail ? `<details class="mnema-obs-secret-detail" data-mnema-details="secret-${owner}-${key}"><summary>${heading}${icon('chevronDown', 'mnema-ib-chevron')}</summary><div class="mnema-obs-secret-full">${detail}</div></details>` : `<div class="mnema-obs-secret-static">${heading}</div>`}
        </li>`;
    };
    // Render only the already-permitted list, never unrevealed spoiler entries.
    const secretList = (visible, owner, publiclyKnown = false) => {
        if (!visible.length) return '';
        if (!paged) return `<ul class="mnema-ib-list">${visible.map(secret => line(secret, '', publiclyKnown)).join('')}</ul>`;
        const controls = visible.length > 1 ? `<div class="mnema-ib-secret-pager">
            <button type="button" data-secret-nav="-1" aria-label="Предыдущий секрет" title="Предыдущий секрет" disabled>${icon('chevronLeft')}</button>
            <span data-secret-page-count aria-live="polite">1 / ${visible.length}</span>
            <button type="button" data-secret-nav="1" aria-label="Следующий секрет" title="Следующий секрет">${icon('chevronRight')}</button>
        </div>` : '';
        return `<div class="mnema-ib-secret-carousel" data-secret-carousel="${owner}" data-secret-index="0">
            ${controls}<ul class="mnema-ib-list mnema-ib-secret-pages">${visible.map((secret, i) => compactLine(secret, owner, i, publiclyKnown)).join('')}</ul>
        </div>`;
    };
    const column = (secrets, name, glyph, owner) => {
        const hidden = owner !== 'user';
        const open = peek.has(owner);
        const veiled = secrets.filter(secret => !secret.revealed).length;
        const revealed = secrets.filter(secret => secret.revealed).length;
        const percent = secrets.length ? Math.round(revealed / secrets.length * 100) : 0;
        const visible = secrets.filter(secret => !hidden || secret.revealed || open);
        return `<section class="mnema-ib-secret-column"><h6><span>${icon(glyph)} ${escapeHtml(name)}</span><span class="mnema-ib-secret-tools"><button type="button" class="mnema-ib-action mnema-ib-icon" data-mnema-focus="secrets" data-focus-owner="${owner}" title="Придумать секреты" aria-label="Придумать секреты: ${escapeHtml(name)}"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i></button><button type="button" class="mnema-ib-action mnema-ib-icon" data-mnema-ib="add-secret" title="Добавить секрет" aria-label="Добавить секрет: ${escapeHtml(name)}" aria-expanded="false"><i class="fa-solid fa-plus" aria-hidden="true"></i></button></span></h6>
            <form class="mnema-ib-secret-form" data-owner="${owner}" hidden><input name="title" type="text" maxlength="60" required aria-label="Название секрета" placeholder="Название секрета…"><textarea name="summary" rows="3" maxlength="180" aria-label="Суть секрета" placeholder="Что именно скрыто…"></textarea><input name="knownBy" type="text" maxlength="120" aria-label="Кто знает" placeholder="Кто знает…"><input name="hiddenFrom" type="text" maxlength="120" aria-label="От кого скрыт" placeholder="От кого скрыт…"><div><button type="submit" class="mnema-ib-action">Добавить</button><button type="button" class="mnema-ib-action" data-mnema-ib="cancel-secret">Отмена</button></div></form>
            ${secrets.length ? meter(t('Раскрыто {n} из {m}', { n: revealed, m: secrets.length }), percent) : '<p class="mnema-ib-note">Секретов пока нет</p>'}
            ${secretList(visible, owner)}
            ${hidden && veiled ? `<button type="button" class="mnema-ib-action${paged ? ' mnema-obs-peek' : ''}" data-mnema-ib="${open ? 'unpeek' : 'peek'}" data-peek-owner="${owner}" aria-expanded="${open}">${icon(open ? 'eyeSlash' : 'eye')} ${open ? 'Скрыть нераскрытые' : t('Показать нераскрытые ({n})', { n: veiled })}</button>` : ''}
        </section>`;
    };

    return `<section class="mnema-ib-section mnema-ib-secrets-section"><details class="mnema-ib-secrets" data-mnema-details="secrets">
        <summary><span class="mnema-ib-secret-heading">${icon('key')}<span>Секреты<small>Что известно друг о друге</small></span></span>${icon('chevronDown', 'mnema-ib-chevron')}</summary>
        <div class="mnema-ib-secret-columns">${column(mine, context?.name1 || 'Вы', 'user', 'user')}${column(theirs, context?.name2 || 'Персонаж', 'mask', 'char')}${column(own('world'), 'Секреты мира', 'globe', 'world')}</div>
        ${publicSecrets.length ? `<section class="mnema-ib-secret-column mnema-ib-secret-public"><h6><span>${icon('lockOpen')} ${escapeHtml(t('Больше не тайна ({n})', { n: publicSecrets.length }))}</span></h6>${secretList(publicSecrets, 'public', true)}</section>` : ''}
    </details></section>`;
}

// ── Люди: категории и карточки, как в Hearthtide ──────────────────────────
// Над карточками — переключатель категорий: все, родня каждого героя, общая
// семья, остальные. Карточка — буквы имени, кем приходится героям и две
// мини-шкалы «как ладит». Картинок в плашке нет намеренно: портреты тянули
// полноразмерные файлы персонажей, а с ними плашка перерисовывалась вместе со
// всеми картинками чата. Категория и «показать ещё» — обычная перерисовка
// плашки; выбор помнится здесь.
const CAST_TABS = ['all', 'kin_user', 'kin_char', 'kin_both', 'others'];
const CAST_PAGE = 6;
const KIN = ['kin_user', 'kin_char', 'kin_both'];
const GROUP_ORDER = { kin_both: 0, kin_user: 1, kin_char: 2, friend: 3, acquaintance: 4, other: 5 };
const LEVEL_WORDS = { enmity: 'вражда', conflict: 'конфликт', cool: 'прохладно', neutral: 'ровно', warm: 'тепло', close: 'близко' };
const ibView = { castTab: 'all', castLimit: CAST_PAGE };

export function setInfoblockView(patch) { Object.assign(ibView, patch); }

// Общая семья видна и в родне персоны, и в родне персонажа.
const inCastTab = (group, tab) => tab === 'all' || (tab === 'others' ? !KIN.includes(group)
    : (tab === 'kin_user' || tab === 'kin_char') ? group === tab || group === 'kin_both' : group === tab);

const initials = name => String(name || '?').trim().split(/\s+/).slice(0, 2).map(word => word[0] || '').join('').toUpperCase() || '?';
const signed = value => (value > 0 ? `+${value}` : `${value}`);

// Шкала как в «Симс»: от середины вправо — тепло, влево — вражда; цвет плавно
// уходит от красного к зелёному.
function miniBar(who, value, how) {
    const v = Math.max(-100, Math.min(100, value ?? 0));
    const words = how || t(LEVEL_WORDS[relLevel(v)]);
    return `<div class="mnema-ib-mini" title="${escapeHtml(`${who}: ${signed(v)} · ${words}`)}">
        <span class="mnema-ib-mini-row"><span class="mnema-ib-ava mnema-ib-ava-xs">${escapeHtml(initials(who))}</span><b>${signed(v)}</b></span>
        <span class="mnema-ib-mini-bar${v < 0 ? ' negative' : ''}"><i style="width:${Math.abs(v) / 2}%;background:hsl(${Math.round((v + 100) * 0.6)} 60% 46%)"></i></span>
    </div>`;
}

function birthdayIn(member, today) {
    const match = /^(\d{2})\.(\d{2})/.exec(member.birthday || '');
    const anchor = dateFromIso(today);
    if (!match || !anchor) return null;
    for (const year of [anchor.getFullYear(), anchor.getFullYear() + 1]) {
        const day = dateFromIso(isoFromParts(year, match[2], match[1]) || isoFromParts(year, match[2], Number(match[1]) - 1) || '');
        if (day && day >= anchor) return Math.round((day - anchor) / 86400000);
    }
    return null;
}

function castCard(member, names, today) {
    // Имя история ещё не назвала — подписываем по роли.
    const name = member.name || displayName(member);
    const ties = [member.toUser && `${names.user}: ${member.toUser}`, member.toChar && `${names.char}: ${member.toChar}`].filter(Boolean);
    const days = birthdayIn(member, today);
    const near = days !== null && days <= 30 ? (days === 0 ? ' bd-today' : days <= 7 ? ' bd-near' : ' bd-soon') : '';
    const when = days === 0 ? t('сегодня') : days === 1 ? t('завтра') : t('через {n} дн.', { n: days });
    return `<div class="mnema-ib-cc${near}${member.gone ? ' gone' : ''}">
        <span class="mnema-ib-ava mnema-ib-cc-ava">${escapeHtml(initials(name))}</span>
        <b class="mnema-ib-cc-name${member.name ? '' : ' noname'}">${escapeHtml(name)}</b>
        ${ties.length ? `<span class="mnema-ib-cc-role">${ties.map(escapeHtml).join('<br>')}</span>` : ''}
        ${days !== null && days <= 30 ? `<span class="mnema-ib-cc-bd"><i class="fa-solid fa-cake-candles" aria-hidden="true"></i>${escapeHtml(when)}</span>` : ''}
        <div class="mnema-ib-cc-bars">${miniBar(names.user, member.relUser, member.howUser)}${miniBar(names.char, member.relChar, member.howChar)}</div>
        <details class="mnema-ib-cc-status" data-mnema-details="cast-${escapeHtml(member.id)}"><summary>${t('Как ладят')}<i class="fa-solid fa-chevron-down" aria-hidden="true"></i></summary>
            <p><b>${escapeHtml(names.user)}:</b> ${escapeHtml(member.howUser || t(LEVEL_WORDS[relLevel(member.relUser ?? 0)]))}</p>
            <p><b>${escapeHtml(names.char)}:</b> ${escapeHtml(member.howChar || t(LEVEL_WORDS[relLevel(member.relChar ?? 0)]))}</p>
            ${member.role ? `<p>${escapeHtml(member.role)}</p>` : ''}
            ${member.look ? `<p class="mnema-ib-cc-look">${escapeHtml(member.look)}</p>` : ''}
        </details>
    </div>`;
}

function castPanel(state, names) {
    const cast = [...(state.cast || [])].sort((a, b) => (GROUP_ORDER[a.group] ?? 6) - (GROUP_ORDER[b.group] ?? 6) || Number(a.gone) - Number(b.gone));
    const counts = Object.fromEntries(CAST_TABS.map(key => [key, cast.filter(member => inCastTab(member.group, key)).length]));
    // Выбранная категория могла опустеть — тогда показываем всех.
    const tab = CAST_TABS.includes(ibView.castTab) && counts[ibView.castTab] ? ibView.castTab : 'all';
    const label = { all: t('Все'), kin_user: t('Родня · {name}', { name: names.user }), kin_char: t('Родня · {name}', { name: names.char }), kin_both: t('Общая семья'), others: t('Остальные') };
    const subtabs = CAST_TABS.filter(key => key === 'all' || counts[key])
        .map(key => `<button type="button" class="${key === tab ? 'on' : ''}" data-ib-cast-tab="${key}" aria-pressed="${key === tab}">${escapeHtml(label[key])}<em>${counts[key]}</em></button>`).join('');
    const shown = cast.filter(member => inCastTab(member.group, tab));
    const limit = Math.max(CAST_PAGE, ibView.castLimit || CAST_PAGE);
    const rest = shown.length - limit;
    const more = rest > 0
        ? `<button type="button" class="mnema-ib-cc-more" data-ib-cast-more="${limit + CAST_PAGE}"><i class="fa-solid fa-chevron-down" aria-hidden="true"></i>${escapeHtml(t('Показать ещё {n}', { n: Math.min(CAST_PAGE, rest) }))}</button>`
        : limit > CAST_PAGE ? `<button type="button" class="mnema-ib-cc-more" data-ib-cast-more="${CAST_PAGE}"><i class="fa-solid fa-chevron-up" aria-hidden="true"></i>${escapeHtml(t('Свернуть'))}</button>` : '';
    const today = state.calendar?.currentDate;
    // Рисуем всех из категории: на компьютере лишние прячутся до «показать ещё»,
    // а на телефоне галерея листается вбок, и там видны сразу все.
    const cards = shown.map((member, index) => castCard(member, names, today).replace('class="mnema-ib-cc', `class="mnema-ib-cc${index >= limit ? ' over' : ''}`)).join('');
    return `<div class="mnema-ib-subtabs">${subtabs}</div>
        <div class="mnema-ib-gallery">${cards}</div>${more}`;
}

function holidayWhen(daysTo, holiday, dayIndex) {
    if (daysTo > 0) return daysTo === 1 ? t('завтра') : t('через {n} дн.', { n: daysTo });
    return holiday.days > 1 ? t('идёт · день {n} из {total}', { n: dayIndex, total: holiday.days }) : t('сегодня');
}

const OCCASION_CAPTION = { holiday: 'Праздник', birthday: 'День рождения', npc_birthday: 'Приглашение', date: 'Свидание' };

// Ближайший праздник — под ближайшим планом: оба отвечают на «что впереди».
// Если сейчас идёт подготовка, сам день или итог какого-то повода, карточка
// показывает его — с подготовкой, распорядком дня, мыслью персонажа и итогом.
function holidayLine(state, names) {
    const details = occasionDetailsHtml(state, names, state.world.clock);
    let entry;
    if (details.tracked) {
        const { occasion, phase, daysTo, dayIndex } = details.tracked;
        const romantic = occasion.kind !== 'date' || occasion.tone === 'romantic';
        entry = {
            kind: occasion.kind,
            cls: occasion.kind === 'date' ? (romantic ? 'date' : 'date friendly') : occasion.kind === 'holiday' ? '' : 'birthday',
            date: occasion.date,
            title: occasion.kind === 'holiday' || occasion.kind === 'date' ? occasion.title : t('День рождения · {name}', { name: occasion.person }),
            caption: occasion.kind === 'date' && !romantic ? t('Встреча') : t(OCCASION_CAPTION[occasion.kind]),
            when: phase === 'after' ? t('вчера · итог') : holidayWhen(daysTo, occasion, dayIndex),
            meaning: occasion.meaning,
            now: phase === 'today',
            glyph: occasion.kind === 'holiday' ? 'star' : occasion.kind === 'date' ? 'heart' : 'cake',
        };
    } else {
        const next = upcomingHolidays(state.calendar, names)[0];
        if (!next) return '';
        const { holiday, daysTo, dayIndex } = next;
        entry = {
            cls: holiday.birthday ? 'birthday' : '',
            date: holiday.date,
            title: holiday.birthday ? t('День рождения · {name}', { name: holiday.person }) : holiday.title,
            caption: holiday.birthday ? t('День рождения') : t('Праздник'),
            when: holidayWhen(daysTo, holiday, dayIndex),
            meaning: holiday.meaning,
            now: daysTo <= 0,
            glyph: holiday.birthday ? 'cake' : 'star',
        };
    }
    const day = dateFromIso(entry.date);
    return `<div class="mnema-ib-holiday ${entry.cls}${entry.now ? ' now' : ''}">
        <div class="mnema-ib-holiday-tile">${day ? `<b>${day.getDate()}</b><small>${escapeHtml(day.toLocaleDateString(isRussianUi() ? 'ru-RU' : 'en-US', { month: 'short' }))}</small>` : icon(entry.glyph)}</div>
        <div class="mnema-ib-holiday-text">
            <span class="mnema-ib-holiday-cap">${icon(entry.glyph)}${escapeHtml(entry.caption)}<em>${escapeHtml(entry.when)}</em></span>
            <strong>${escapeHtml(entry.title)}</strong>
            ${entry.meaning ? `<p>${escapeHtml(entry.meaning)}</p>` : ''}
            ${details.html ? `<div class="mnema-ib-occ">${details.html}</div>` : ''}
        </div>
    </div>`;
}

function statusRows(state, settings, peek) {
    const rows = [];
    const observatory = infoblockTheme(settings.infoblockTheme) === 'observatory';
    const timeless = infoblockTheme(settings.infoblockTheme) === 'timeless';
    const fold = (key,label,content,preview='') => '<details class="mnema-timeless-fold" data-mnema-details="timeless-'+key+'"><summary><span>'+escapeHtml(t(label))+'</span>'+(preview?'<small data-mnema-story-text>'+escapeHtml(preview)+'</small>':'')+icon('chevronDown','mnema-ib-chevron')+'</summary>'+content+'</details>';
    const names = { char: getContext()?.name2 || t('Персонаж'), user: getContext()?.name1 || t('Персона') };
    const outfits = [[getContext()?.name2 || '{{char}}', state.world.characterOutfit], [getContext()?.name1 || '{{user}}', state.world.userOutfit]].filter(([, outfit]) => outfit);
    if (outfits.length) {
        const content=`<ul class="mnema-ib-list">${outfits.map(([name, outfit]) => `<li><b>${escapeHtml(name)}</b><span>${escapeHtml(outfit)}</span></li>`).join('')}</ul>`;
        rows.push(`<section class="mnema-ib-section mnema-ib-outfits">${timeless ? fold('outfits','Одежда',content) : `<h6>${icon('shirt')} Одежда</h6>${content}`}</section>`);
    }
    if (settings.trackHealth) {
        const health = state.health;
        // Критическое состояние обозначаем значком при подписи, а не строкой
        // словами: фраза занимала целую строку под каждой шкалой и повторяла то,
        // что уже сказано цветом полосы.
        const alarm = `<span class="mnema-ib-alarm" title="Критическое состояние" aria-label="Критическое состояние">${icon('alert')}</span>`;
        const vitals = [['Сытость', health.satiety], ['Энергия', health.energy]]
            .filter(([, vital]) => vital)
            .map(([label, vital]) => `<div class="mnema-ib-vital-card">${meter(label, vital.value, vital.value < 25 ? 'critical' : vital.value < 50 ? 'low' : '', vital.value < 25 ? alarm : '', observatory)}${vital.label ? `<small>${escapeHtml(vital.label)}</small>` : ''}</div>`)
            .join('');
        const injuries = injuryList(health.injuries);
        if (vitals || health.mood || injuries) {
            rows.push(`<section class="mnema-ib-section mnema-ib-vitals"><h6>${icon('pulse')} ${escapeHtml(t('Состояние · {name}', { name: names.char }))}</h6>${moodChip(health.mood)}<div class="mnema-ib-meters">${vitals}</div>${injuries}</section>`);
        }
    }
    if (settings.trackRelationships && state.relationship.updatedAt) {
        const relationship = state.relationship;
        const ladder = relationship.ladder || [];
        const current = ladder.findIndex(rung => rung.id === relationship.phase);
        // Заголовок — ступень, на которой стоим, поэтому в пузырьке рядом место
        // только для той, что впереди: повторять текущую там незачем.
        const ahead = current >= 0 ? ladder[current + 1] : ladder[0];
        rows.push(`<section class="mnema-ib-section mnema-ib-relationship"><details class="mnema-ib-relationship-details" data-mnema-details="relationship">
            <summary title="Подробности отношений"><div class="mnema-ib-relationship-heading">${icon('heart')}<strong>${escapeHtml(relationship.stage || 'Отношения')}</strong>${ahead && !observatory ? `<span class="mnema-ib-tag mnema-ib-ahead" title="Следующая ступень: ${escapeHtml(ahead.title)}${ahead.note ? ` — ${escapeHtml(ahead.note)}` : ''}">${escapeHtml(t('далее · {title}', { title: ahead.title }))}</span>` : ''}${icon('chevronDown', 'mnema-ib-chevron')}</div>${ahead && observatory ? `<div class="mnema-obs-ahead" title="${escapeHtml(ahead.note || ahead.title)}">${icon('arrowRight')}<span>${escapeHtml(t('далее · {title}', { title: ahead.title }))}</span></div>` : ''}${meter('Прогресс фазы', relationship.progress)}</summary>
            <div class="mnema-ib-relationship-content">${relationship.behavior ? (observatory ? `<details class="mnema-obs-behavior" data-mnema-details="relationship-behavior"><summary><span>Отношение персонажа</span>${icon('chevronDown', 'mnema-ib-chevron')}</summary><p class="mnema-ib-note">${escapeHtml(relationship.behavior)}</p></details>` : timeless ? `<details class="mnema-timeless-behavior" data-mnema-details="relationship-behavior"><summary><span>Отношение персонажа</span>${icon('chevronDown', 'mnema-ib-chevron')}</summary><div class="mnema-timeless-behavior-copy" data-mnema-story-text>${escapeHtml(relationship.behavior)}</div></details>` : `<p class="mnema-ib-note">${escapeHtml(relationship.behavior)}</p>`) : ''}
            ${relationship.nextStep ? `<div class="mnema-ib-next-step"><small>${icon('arrowRight')}Следующий шаг</small><p>${escapeHtml(relationship.nextStep)}</p></div>` : ''}
            ${ladderTrail(ladder, current)}
            <div class="mnema-ib-meters">${[['trust', 'Доверие'], ['passion', 'Страсть'], ['devotion', 'Преданность'], ['attachment', 'Привязанность']].map(([key, label]) => meter(label, relationship[key], key)).join('')}</div></div></details></section>`);
    }
    if (settings.trackPeople && state.cast?.length) {
        rows.push(`<section class="mnema-ib-section mnema-ib-people">${timeless ? fold('people','Люди',castPanel(state,names)) : `<h6>${icon('users')} ${escapeHtml(t('Люди'))}</h6>${castPanel(state, names)}`}</section>`);
    }
    if (settings.trackCalendar) {
        const plan = nearestStoryPlan(state.calendar, state.world.clock);
        const date = dateFromIso(plan?.date);
        const heading = `<h6 class="mnema-ib-head-row"><span>${icon('bell')} Ближайший план</span><button type="button" class="mnema-ib-action mnema-ib-icon" data-mnema-focus="plans" title="Придумать поводы пересечься" aria-label="Придумать поводы пересечься"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i></button></h6>`;
        const holiday = holidayLine(state, names);
        // Раздел рисуем и с пустым календарём: кнопка «придумать» нужна ровно
        // тогда, когда планов ещё нет.
        // Заголовок раздела — над всем, план — строкой «плитка с датой | текст»,
        // праздник — отдельной плашкой на всю ширину под ним.
        const planRow = plan
            ? `<div class="mnema-ib-reminder mnema-ib-plan-row"><div class="mnema-ib-date-tile">${date ? `<b>${date.getDate()}</b><small>${escapeHtml(date.toLocaleDateString(isRussianUi() ? 'ru-RU' : 'en-US', { month: 'short' }))}</small>` : icon('calendar')}</div><div><strong>${escapeHtml(plan.title)}</strong><small>${escapeHtml([date ? formatCalendarDate(date) : t('Дата не задана'), plan.time].filter(Boolean).join(' · '))}</small>${plan.details ? `<p class="mnema-ib-note">${escapeHtml(plan.details)}</p>` : ''}</div></div>`
            : '<p class="mnema-ib-note">Планов пока нет</p>';
        rows.push(`<section class="mnema-ib-section mnema-ib-plan-section">${timeless ? fold('plans','Ближайший план',heading+planRow+holiday,plan?.title||'') : heading+planRow+holiday}</section>`);
    }
    if (settings.trackSecrets) rows.push(secretsSection(state, peek, observatory || timeless));
    return rows.join('');
}

function actions(settings, busy = false) {
    const buttons = [];
    const add = (action, icon, label) => {
        const disabled = busy && ['memory', 'item', 'analyze', 'edit'].includes(action);
        const hint = disabled ? `${label} — дождитесь завершения создания` : label;
        buttons.push(`<button type="button" class="mnema-ib-action mnema-ib-icon" data-mnema-ib="${action}" title="${hint}" aria-label="${hint}"${disabled ? ' disabled' : ''}><i class="fa-solid ${icon}" aria-hidden="true"></i></button>`);
    };
    add('edit', 'fa-pen', 'Редактировать');
    if (settings.collectGallery && galleryEnabled(settings, 'memory')) add('memory', 'fa-camera-retro', 'Сохранить воспоминание');
    if (settings.collectGallery && galleryEnabled(settings, 'item')) add('item', 'fa-gem', 'Сохранить предмет');
    add('analyze', 'fa-wand-magic-sparkles', 'Проверить новое, иначе перечитать интервал');
    add('open', 'fa-sliders', 'Открыть Mnema');
    return buttons.join('');
}

export function buildInfoblock({ scene, state, settings, live, busy, peek = new Set() }) {
    if (live && state) scene = { ...scene, ...state.world, date: settings.trackCalendar || timelessActive(settings) ? state.calendar.currentDate : null, timeless: timelessActive(settings) ? state.timeless : undefined };
    if (!scene) {
        scene = { ...(live ? state?.world : {}), date: live && (settings.trackCalendar || timelessActive(settings)) ? state?.calendar?.currentDate : null };
    }
    const date = dateFromIso(scene.date);
    const theme = infoblockTheme(settings.infoblockTheme);
    const head = themedInfoblockHeader(theme, { ...scene, location: scene.location || state?.world?.location }, date ? formatCalendarDate(date, true) : '', Boolean(live && state)) || `<div class="mnema-ib-head">
        <div class="mnema-ib-place">${icon('location')}<div><strong>${escapeHtml(scene.location || state?.world?.location || 'Место не указано')}</strong><small>${escapeHtml([scene.indoor === true ? 'внутри' : scene.indoor === false ? 'снаружи' : '', scene.weather, Number.isFinite(scene.temperature) ? `${scene.temperature}°` : ''].filter(Boolean).join(' · '))}</small></div></div>
        <div class="mnema-ib-time"><strong>${escapeHtml(scene.clock || '··:··')}</strong><small>${escapeHtml(date ? formatCalendarDate(date, true) : '')}</small></div>${live && state ? icon('chevronDown', 'mnema-ib-chevron') : ''}
    </div>`;
    if (!live || !state) return `<div class="mnema-ib" data-ib-theme="${theme}">${head}</div>`;
    return `<div class="mnema-ib mnema-ib-live${busy ? ' busy' : ''}" data-ib-theme="${theme}">
        <details class="mnema-ib-details" data-mnema-details="scene"><summary title="Раскрыть или свернуть состояние сцены">${head}</summary>
            <div class="mnema-ib-actions" role="group" aria-label="Действия Mnema">${busy ? '<span class="mnema-ib-working" role="status">Создаётся…</span>' : ''}${actions(settings, busy)}</div>
            <div class="mnema-ib-body">${timelessActive(settings) ? timelessSectionsHtml(state.timeless) : ''}${statusRows(state, settings, peek)}</div>
        </details>
    </div>`;
}

// Переключение ступени в листалке — чистая работа с DOM: перерисовывать всю
// плашку ради смены видимой карточки незачем, да и нельзя — это сбросило бы
// выбор обратно на текущую ступень.
export function setTrailFocus(trail, step) {
    const size = Number(trail.dataset.trailSize) || 0;
    if (!size) return;
    const focus = Math.max(0, Math.min(size - 1, Number.isFinite(step) ? step : 0));
    trail.dataset.trailFocus = String(focus);
    trail.querySelectorAll('.mnema-ib-trail-card').forEach((card, index) => { card.hidden = index !== focus; });
    trail.querySelectorAll('[data-trail-dot]').forEach((dot, index) => {
        // Окно в три точки: сама выбранная и по одной соседке с каждой стороны.
        dot.hidden = Math.abs(index - focus) > 1;
        if (index === focus) dot.setAttribute('aria-current', 'step');
        else dot.removeAttribute('aria-current');
    });
    const edge = position => trail.querySelector(`[data-trail-edge="${position}"]`);
    if (edge('start')) edge('start').hidden = focus > 0;
    if (edge('end')) edge('end').hidden = focus < size - 1;
    trail.querySelectorAll('[data-trail-nav]').forEach(button => {
        button.disabled = Number(button.dataset.trailNav) < 0 ? focus === 0 : focus === size - 1;
    });
}

// Плашка живёт внутри .mes_text, поэтому вставляем/заменяем только её саму,
// не переписывая остальной HTML сообщения.
export function renderInfoblock(messageId, html) {
    const element = document.querySelector(`.mes[mesid="${messageId}"] .mes_text`);
    if (!element) return;
    const existing = element.querySelector(':scope > .mnema-ib');
    const wrapper = document.createElement('div');
    wrapper.innerHTML = html;
    const block = wrapper.firstElementChild;
    // Плашка перерисовывается целиком, поэтому раскрытые <details> надо перенести
    // руками — иначе любое обновление захлопывает блок под курсором.
    const open = new Map();
    existing?.querySelectorAll('details[data-mnema-details]').forEach(details => open.set(details.dataset.mnemaDetails, details.open));
    block.querySelectorAll('details[data-mnema-details]').forEach(details => {
        if (open.has(details.dataset.mnemaDetails)) details.open = open.get(details.dataset.mnemaDetails);
    });
    // Пролистанная ступень — тоже состояние под курсором. Переносим её, но
    // только пока лестница той же длины: если ступень добавилась, прежний номер
    // указывал бы уже не на то, что человек открыл.
    const previous = existing?.querySelector('.mnema-ib-trail');
    const trail = block.querySelector('.mnema-ib-trail');
    if (previous && trail && previous.dataset.trailSize === trail.dataset.trailSize) {
        setTrailFocus(trail, Number(previous.dataset.trailFocus));
    }
    mountSecretCarousels(block, existing);
    mountTimelessTabs(block,existing);
    const seal = block.querySelector('[data-timeless-seal]');
    if (seal && block.classList.contains('mnema-ib-live')) seal.addEventListener('click', event => {
        event.preventDefault(); event.stopPropagation();
        const scene = block.querySelector('details[data-mnema-details=scene]');
        const journal = block.querySelector('[data-timeless-view]');
        if (scene && journal) {
            const open = !scene.open || journal.dataset.timelessView!=='journal';
            scene.open = true; selectTimelessTab(journal,open?'journal':'');
        }
    });
    if (existing) existing.replaceWith(block);
    else element.prepend(block);
}

export function removeInfoblocks() {
    document.querySelectorAll('.mnema-ib:not(.mnema-offer-panel)').forEach(element => element.remove());
}

export function lastCharacterMessageIndex(chat) {
    for (let index = chat.length - 1; index >= 0; index--) {
        const message = chat[index];
        if (!message.is_user && !message.is_system) return index;
    }
    return -1;
}

export function infoblockContext() {
    const context = getContext();
    return { context, chat: context?.chat || [] };
}
