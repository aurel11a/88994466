import { timelessActive } from './timeless.js';
import { readStoredScene } from './infoblock.js';

// Модель, которая видит дату только в одной строке в конце контекста, легко
// «переезжает» с октября на апрель: в самих сообщениях истории даты нет, и
// держаться ей не за что. Поэтому в запросе (не в чате!) каждое из последних
// сообщений начинается с короткой строки с сюжетной датой и временем.
// Текст сообщений в чате и в сохранённом файле остаётся нетронутым.

export const DATE_PIN_COUNT = 3;
const LABEL = 'Story date and time';
const HEADER_AT_START = new RegExp(`^\\s*\\[${LABEL}:`, 'i');
const PROBE = 60;

function displayDate(iso) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    return match ? `${match[3]}.${match[2]}.${match[1]}` : '';
}

// Что считать датой и временем конкретного сообщения. Общее состояние точнее
// всего знает «сейчас» (в нём и ручные правки, и итоги анализа), но относится
// оно к сообщению, на котором было записано. Для более ранних сообщений берём
// снимок сцены, сохранённый на них самих, и не подсовываем им дату из будущего.
export function storyStampAt(chat, index, state, settings) {
    const stored = readStoredScene(chat[index]);
    const calendar = state?.calendar;
    const world = state?.world;
    const current = recorded => !Number.isInteger(recorded) || index >= recorded;
    if (timelessActive(settings)) {
        const temporal = state?.timeless;
        const stamp = Number.isInteger(temporal?.at) && index >= temporal.at ? temporal.current : stored?.timeless?.current;
        if (stamp) return { date: stamp.date, clock: stamp.clock };
    }
    const date = settings.trackCalendar
        ? (current(calendar?.sourceMessageIndex) ? calendar?.currentDate : stored?.date) || ''
        : '';
    const clock = (current(world?.clockIndex) ? world?.clock : stored?.clock) || '';
    return { date, clock };
}

export function stampHeader({ date, clock }) {
    const parts = [displayDate(date), clock].filter(Boolean);
    return parts.length ? `[${LABEL}: ${parts.join(', ')}]` : '';
}

// Правило для основной модели: строка служебная, её нужно соблюдать, а не писать.
export function datePinInstruction(settings = {}) {
    if (timelessActive(settings)) return 'Recent messages may begin with a Mnema Story date and time header. It is the local destination date and time of THAT message, not the native timeline or actual real-world clock. Read in message order, not date order. Allow backward or forward jumps ONLY when the story actually travels; never confuse a historical reference, flashback, letter or planned trip with the current scene. Never write the header yourself.';
    return `Recent messages begin with a bracketed header "[${LABEL}: DD.MM.YYYY, HH:MM]" added by Mnema. It is the authoritative in-story date and time of that message: keep the story consistent with it, never jump to another month or year unless the story really moves time forward, and never write such a header yourself.`;
}

// Последние сообщения, которые реально войдут в запрос. Скрытые и сводки арок
// в историю как реплики не идут, поэтому их пропускаем.
function candidates(chat) {
    const result = [];
    for (let index = chat.length - 1; index >= 0 && result.length < DATE_PIN_COUNT + 6; index--) {
        const message = chat[index];
        if (!message || message.is_system || message.extra?.mnema_arc_id) continue;
        const text = String(message.mes || '').trim();
        if (text) result.push({ index, text });
    }
    return result;
}

function probes(text) {
    return { head: text.slice(0, PROBE), tail: text.slice(-PROBE) };
}

function insertAt(content, position, header) {
    return `${content.slice(0, position)}${header}\n${content.slice(position)}`;
}

function textOf(entry) {
    if (typeof entry?.content === 'string') return entry.content;
    return null;
}

// Чат-комплишен: массив {role, content}. Соответствие сообщений и записей
// ищем по тексту, снизу вверх: регулярки и макросы могут изменить реплику, но
// начало и конец обычно остаются теми же. Если ни то ни другое не нашлось —
// сообщение не попало в запрос (свайп, продолжение), и мы идём дальше.
export function stampChatCompletion(prompt, chat, state, settings) {
    if (!Array.isArray(prompt) || !Array.isArray(chat)) return 0;
    let cursor = prompt.length - 1;
    let done = 0;
    for (const { index, text } of candidates(chat)) {
        if (done >= DATE_PIN_COUNT) break;
        const { head, tail } = probes(text);
        for (let position = cursor; position >= 0; position--) {
            const entry = prompt[position];
            if (entry?.role !== 'user' && entry?.role !== 'assistant') continue;
            const content = textOf(entry);
            if (!content) continue;
            let at = content.indexOf(head);
            if (at < 0 && content.includes(tail)) at = 0;
            if (at < 0) continue;
            cursor = position - 1;
            done++;
            const header = stampHeader(storyStampAt(chat, index, state, settings));
            if (header && !HEADER_AT_START.test(content.slice(at))) entry.content = insertAt(content, at, header);
            break;
        }
    }
    return done;
}

// Текстовые API: промпт одной строкой, ищем те же реплики с конца строки.
export function stampTextPrompt(prompt, chat, state, settings) {
    if (typeof prompt !== 'string' || !Array.isArray(chat)) return prompt;
    let result = prompt;
    let cursor = result.length;
    let done = 0;
    for (const { index, text } of candidates(chat)) {
        if (done >= DATE_PIN_COUNT) break;
        const at = result.lastIndexOf(probes(text).head, cursor);
        if (at < 0) continue;
        cursor = Math.max(0, at - 1);
        done++;
        const header = stampHeader(storyStampAt(chat, index, state, settings));
        if (header && !HEADER_AT_START.test(result.slice(at))) result = insertAt(result, at, header);
    }
    return result;
}
