import { escapeHtml } from './utils.js';
import { t } from './i18n.js';

// Рамки персонажа: что {{char}} знает по своей жизни, чего не знает и не умеет,
// и чего не сделает. Без них модель отвечает за персонажа всем, что знает сама,
// и человек одной профессии рассуждает о чужой как специалист.
//
// Каждую строку пишет модель по карточке и истории — расширение ничего не
// выводит само: оно не знает, кто этот персонаж.

export const BOUNDARY_LISTS = Object.freeze(['expertise', 'unknown', 'limits', 'learned']);
const LIST_LIMIT = 8;
const LEARNED_LIMIT = 12;
const ITEM_LIMIT = 180;

const itemKey = value => String(value || '').normalize('NFKC').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function normalizeList(value, limit) {
    const seen = new Set();
    return (Array.isArray(value) ? value : String(value || '').split('\n'))
        .map(item => String(typeof item === 'object' && item ? item.text ?? '' : item ?? '').trim().slice(0, ITEM_LIMIT))
        .filter(item => {
            const key = itemKey(item);
            if (!key || seen.has(key)) return false;
            seen.add(key);
            return true;
        })
        .slice(-limit);
}

export function normalizeBoundaries(value) {
    const source = value && typeof value === 'object' ? value : {};
    return {
        expertise: normalizeList(source.expertise, LIST_LIMIT),
        unknown: normalizeList(source.unknown, LIST_LIMIT),
        limits: normalizeList(source.limits, LIST_LIMIT),
        // Узнанное по ходу истории копится отдельно: пересборка по карточке его
        // не стирает — это уже факт сюжета, а не профиля.
        learned: normalizeList(source.learned, LEARNED_LIMIT),
        updatedAt: typeof source.updatedAt === 'string' ? source.updatedAt : null,
        // Автоподбор спрашивает один раз на чат, иначе пустой ответ повторялся
        // бы после каждого анализа.
        checked: Boolean(source.checked),
    };
}

export const boundariesEmpty = boundaries => !['expertise', 'unknown', 'limits'].some(key => boundaries?.[key]?.length);

/** Ответ пересборки → в состояние. @returns {number} сколько строк записано */
export function applyBoundaries(state, result) {
    const source = result?.boundaries || result;
    const next = normalizeBoundaries({ ...source, learned: state.boundaries?.learned || [] });
    if (boundariesEmpty(next)) return 0;
    state.boundaries = { ...next, updatedAt: new Date().toISOString(), checked: true };
    return next.expertise.length + next.unknown.length + next.limits.length;
}

/** Анализ: то, чему персонаж по-настоящему научился в истории. @returns {boolean} */
export function applyBoundariesUpdate(state, update) {
    const learned = normalizeList(update?.learned, LEARNED_LIMIT);
    if (!learned.length) return false;
    const before = state.boundaries.learned.length;
    state.boundaries.learned = normalizeList([...state.boundaries.learned, ...learned], LEARNED_LIMIT);
    return state.boundaries.learned.length !== before;
}

// ── Вкладка ───────────────────────────────────────────────────────────────

const BLOCKS = [
    ['expertise', 'fa-graduation-cap', 'Знает хорошо', 'По своей жизни, делу и эпохе'],
    ['unknown', 'fa-circle-question', 'Не знает', 'Знает лишь как посторонний — или не знает вовсе'],
    ['learned', 'fa-book-open-reader', 'Узнал по ходу истории', 'Чему научился уже в сюжете'],
    ['limits', 'fa-hand', 'Ограничения', 'Чего не может или не станет делать'],
];

export function renderBoundaries(state, charName) {
    const box = document.getElementById('mnema_boundaries');
    if (!box) return;
    const boundaries = state?.boundaries;
    $('#mnema_boundaries_title').text(t('Рамки · {name}', { name: charName }));
    if (!boundaries || (boundariesEmpty(boundaries) && !boundaries.learned.length)) {
        box.innerHTML = `<div class="mnema-calendar-empty">${t('Рамок пока нет. Mnema составит их по карточке после анализа — или нажмите кнопку пересборки.')}</div>`;
        return;
    }
    box.innerHTML = BLOCKS.filter(([key]) => boundaries[key].length).map(([key, glyph, title, hint]) => `
        <article class="mnema-glass-card mnema-boundary mnema-boundary-${key}">
            <header><i class="fa-solid ${glyph}" aria-hidden="true"></i><div><strong>${t(title)}</strong><small>${t(hint)}</small></div></header>
            <ul>${boundaries[key].map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
        </article>`).join('');
}
