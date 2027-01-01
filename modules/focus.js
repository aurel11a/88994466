import { secretSlots } from './secrets.js';
import { getContext } from '/scripts/extensions.js';
import { getCurrentChatId } from '/script.js';
import { parseJsonResponse, requestModel } from './model-api.js';
import { participantContext } from './analysis.js';
import { gallerySceneMessages } from './gallery-data.js';
import { buildBoundariesPrompt, buildCensusPrompt, buildDatePlanPrompt, buildFocusPrompt, buildHolidayPrompt, buildOccasionPrompt, buildRelationshipPrompt } from './prompts.js';
import { applyCensus, CENSUS_DEPTH, nameCandidates } from './people.js';
import { applyHolidayUpdates, upcomingHolidays } from './holidays.js';
import { applyRelationshipUpdate, applySecretsUpdate, normalizeRelationship } from './state.js';
import { applyCalendarUpdates } from './calendar.js';
import { applyBoundaries } from './boundaries.js';
import { notify } from './utils.js';
import { t } from './i18n.js';

// Фокусная генерация одного раздела по кнопке: анализ читает историю и
// записывает только доказанное, а здесь пользователь прямо просит придумать —
// секреты персонажа или ближайшие поводы пересечься.
const CONTEXT_MESSAGES = 20;
// Пересборка отношений — единственная кнопка, которой нужна вся история: шаг,
// пройденный сорок сообщений назад, для лестницы так же важен, как вчерашний.
const RELATIONSHIP_CONTEXT_MESSAGES = 60;

// Хвост диалога плюс все сводки арок: сводки стоят в ленте вместо свёрнутых
// сообщений, так что через них в запрос попадает и начало истории, которого в
// хвосте уже нет.
function relationshipStoryMessages(chat, count = RELATIONSHIP_CONTEXT_MESSAGES) {
    const visible = chat.map((message, index) => ({ ...message, index }))
        .filter(message => !message.is_system && String(message.mes || '').trim());
    const arcs = visible.filter(message => message.extra?.mnema_arc_id);
    const tail = visible.filter(message => !message.extra?.mnema_arc_id).slice(-count);
    return [...arcs, ...tail].sort((a, b) => a.index - b.index)
        .map(message => ({ index: message.index, speaker: message.name || (message.is_user ? 'User' : 'Character'), role: message.is_user ? 'user' : 'assistant', text: String(message.mes) }));
}

// Раздел пересобирается целиком, поэтому патч ложится не поверх записанного, а
// на пустое место: иначе mergeLadder сохранил бы старые ступени, ради избавления
// от которых кнопку и нажали.
function applyRelationship(state, result, settings) {
    const update = result?.relationship_update || result?.relationship || result;
    if (!update || typeof update !== 'object') throw new Error('Модель вернула пустой раздел отношений');
    const previous = state.relationship;
    state.relationship = normalizeRelationship({});
    applyRelationshipUpdate(state, update, settings);
    if (!state.relationship.updatedAt || !state.relationship.ladder.length) {
        state.relationship = previous;
        throw new Error('Модель не вернула ни одной ступени отношений');
    }
    // Лестница, обрывающаяся на текущей ступени, бесполезна: она показывает, где
    // история побывала, вместо того чтобы показать, куда идёт. Молча принять
    // такой ответ значит оставить раздел без следующего шага и без цели, поэтому
    // пересборка считается неудавшейся и раздел остаётся прежним.
    if (state.relationship.ladder.every(rung => rung.reached)) {
        state.relationship = previous;
        throw new Error('Модель не оставила ни одной ступени впереди — нажмите пересборку ещё раз');
    }
    // Стрелки роста считаются от предыдущего значения, а здесь предыдущего нет —
    // после пересборки они показывали бы рост с нуля по всем шкалам.
    state.relationship.trends = {};
    return state.relationship.ladder.length;
}

function applySecrets(state, result, settings, owner) {
    const list = Array.isArray(result?.secrets) ? result.secrets : Array.isArray(result) ? result : [];
    const before = state.secrets.unrevealed.length;
    // owner берём из кнопки, а не из ответа: колонка уже сказала, чьи секреты
    // просили, и промахнуться здесь модели незачем.
    applySecretsUpdate(state, { new_unrevealed: list.map(item => ({ ...item, owner })) }, settings);
    return state.secrets.unrevealed.length - before;
}

function applyPlans(state, result, settings, kind) {
    const list = Array.isArray(result?.plans) ? result.plans : Array.isArray(result) ? result : [];
    const before = state.calendar.plans.length;
    // Статусы вырезаем: эта кнопка только предлагает новое и не имеет права
    // удалить план, который чат уже согласовал. Род берём из кнопки, а не из
    // ответа: нажавший уже сказал, что именно просит придумать.
    applyCalendarUpdates(state, { plans: list.map(item => ({ ...item, status: undefined, kind })) }, settings.trackCalendar);
    return state.calendar.plans.length - before;
}

// Общий для кнопки и для автоподбора после анализа: читает последние сообщения
// и дописывает праздники в календарь состояния. Сохранять чат — дело вызывающего.
export async function requestHolidays({ context, state, settings, rebuild = false }) {
    const messages = buildHolidayPrompt({
        state,
        participants: participantContext(context),
        messages: gallerySceneMessages(context.chat, CONTEXT_MESSAGES),
        characterName: context.name2,
        userName: context.name1,
        rebuild,
        eraMode: settings.eraMode,
    });
    return parseJsonResponse(await requestModel(messages, settings, 1600, rebuild ? 'focus:holidays' : 'holidays'));
}

// Повод дня: подготовка, распорядок, итог. Хвоста из дюжины сообщений хватает —
// всё, что было раньше, уже лежит в записанном о поводе.
export async function requestOccasion({ context, state, settings, tracked }) {
    const prompt = buildOccasionPrompt({
        tracked, state,
        live: state.occasions.live[tracked.occasion.id] || {},
        participants: participantContext(context),
        messages: gallerySceneMessages(context.chat, 12),
        characterName: context.name2,
        userName: context.name1,
    });
    return parseJsonResponse(await requestModel(prompt, settings, 1200, `occasion:${tracked.phase}`));
}

export async function requestDatePlan({ context, state, settings, tone, allowSuggestion = false }) {
    const messages = gallerySceneMessages(context.chat, 16);
    const prompt = buildDatePlanPrompt({
        state, tone, allowSuggestion,
        participants: participantContext(context),
        messages,
        characterName: context.name2,
        userName: context.name1,
    });
    return { result: parseJsonResponse(await requestModel(prompt, settings, 1000, 'date-plan')), messages };
}

// Рамки персонажа: по кнопке — пересборка, после первого анализа — один раз.
export async function requestBoundaries({ context, state, settings, focus = false }) {
    const prompt = buildBoundariesPrompt({
        state,
        participants: participantContext(context),
        messages: relationshipStoryMessages(context.chat, 30),
        characterName: context.name2,
        userName: context.name1,
    });
    return parseJsonResponse(await requestModel(prompt, settings, 1600, focus ? 'focus:boundaries' : 'boundaries'));
}

// Перепись людей: по кнопке — полная, после анализа — обычная. Окно большое:
// брата, о котором говорили сорок сообщений назад, тоже надо застать.
export async function requestCensus({ context, state, settings, full = false }) {
    const messages = relationshipStoryMessages(context.chat, CENSUS_DEPTH);
    const known = (state.cast || []).flatMap(member => [member.name, member.toUser, member.toChar]);
    const hints = nameCandidates(messages.map(message => message.text), [...known, context.name1, context.name2, ...(state.castMeta?.bans || [])]);
    const prompt = buildCensusPrompt({
        state, hints, full, messages,
        participants: participantContext(context),
        characterName: context.name2,
        userName: context.name1,
    });
    return parseJsonResponse(await requestModel(prompt, settings, 2400, full ? 'focus:people' : 'census'));
}

export function createFocusController({ getState, getSettings, onChanged, isProcessing, onRelationshipRebuilt = async () => false }) {
    let busy = null;
    const status = () => ({ busy });

    async function generate(kind, owner = 'char') {
        if (busy || isProcessing()) return;
        const settings = structuredClone(getSettings());
        const secrets = kind === 'secrets';
        const relationship = kind === 'relationship';
        if (secrets && !settings.trackSecrets) return notify('Раздел «Секреты» выключен в настройках', 'info');
        if (relationship && !settings.trackRelationships) return notify('Раздел «Отношения» выключен в настройках', 'info');
        if (kind === 'people' && !settings.trackPeople) return notify('Раздел «Люди» выключен в настройках', 'info');
        if (kind === 'boundaries' && !settings.trackBoundaries) return notify('Раздел «Рамки» выключен в настройках', 'info');
        if (!secrets && !relationship && kind !== 'people' && kind !== 'boundaries' && !settings.trackCalendar) return notify('Раздел «Календарь» выключен в настройках', 'info');
        const context = getContext();
        const chatId = getCurrentChatId();
        const state = getState();
        if (!state || !context.chat?.length) return notify('Откройте чат', 'error');
        if (secrets && !secretSlots(state, settings, owner)) return notify('Достигнут лимит секретов в этой категории', 'info');
        const current = () => getCurrentChatId() === chatId && getContext()?.chat === context.chat && getState({ create: false }) === state;
        if (kind === 'holidays' && !state.calendar.currentDate) return notify('Сначала нужна сюжетная дата — без неё праздники не к чему привязать', 'info');

        busy = { kind, owner };
        onChanged();
        if (kind === 'people') {
            try {
                const result = await requestCensus({ context, state, settings, full: true });
                if (!current()) return;
                const rollback = structuredClone({ cast: state.cast, birthdays: state.calendar.birthdays, censusAt: state.castMeta.censusAt });
                const { added, changed } = applyCensus(state, result);
                state.castMeta.censusAt = context.chat.length - 1;
                try {
                    await context.saveChat();
                } catch (error) {
                    state.cast = rollback.cast;
                    state.calendar.birthdays = rollback.birthdays;
                    state.castMeta.censusAt = rollback.censusAt;
                    throw error;
                }
                onChanged();
                notify(t('Перепись: новых {added}, обновлено {changed}', { added, changed }), added || changed ? 'success' : 'info');
            } catch (error) {
                if (current()) notify(error.message || String(error), 'error');
            } finally {
                busy = null;
                onChanged();
            }
            return;
        }
        if (kind === 'boundaries') {
            try {
                const result = await requestBoundaries({ context, state, settings, focus: true });
                if (!current()) return;
                const rollback = structuredClone(state.boundaries);
                const count = applyBoundaries(state, result);
                try {
                    if (!count) throw new Error('Модель не вернула ни одной рамки');
                    await context.saveChat();
                } catch (error) {
                    state.boundaries = rollback;
                    throw error;
                }
                onChanged();
                notify(t('Рамки персонажа пересобраны · строк: {n}', { n: count }), 'success');
            } catch (error) {
                if (current()) notify(error.message || String(error), 'error');
            } finally {
                busy = null;
                onChanged();
            }
            return;
        }
        if (kind === 'holidays') {
            try {
                // Кнопка — это пересборка: пользователь нажал её, потому что
                // подобранное его не устроило.
                const result = await requestHolidays({ context, state, settings, rebuild: true });
                if (!current()) return;
                const rollback = structuredClone(state.calendar);
                applyHolidayUpdates(state.calendar, result, { rebuild: true });
                state.calendar.holidaysCheckedFor = state.calendar.currentDate;
                const count = upcomingHolidays(state.calendar).length;
                try {
                    if (!(Array.isArray(result?.holidays) && result.holidays.length)) throw new Error('Модель не предложила ни одного праздника');
                    await context.saveChat();
                } catch (error) {
                    state.calendar = rollback;
                    throw error;
                }
                onChanged();
                notify(t('Праздники подобраны заново · впереди: {n}', { n: count }), 'success');
            } catch (error) {
                if (current()) notify(error.message || String(error), 'error');
            } finally {
                busy = null;
                onChanged();
            }
            return;
        }
        try {
            const messages = relationship
                ? buildRelationshipPrompt({
                    participants: participantContext(context),
                    messages: relationshipStoryMessages(context.chat),
                    characterName: context.name2,
                    userName: context.name1,
                })
                : buildFocusPrompt({
                    kind, owner, state, settings,
                    participants: participantContext(context),
                    messages: gallerySceneMessages(context.chat, CONTEXT_MESSAGES),
                    characterName: context.name2,
                    userName: context.name1,
                });
            // Лестница с заметками к каждой ступени в ответ не укладывается в
            // бюджет остальных кнопок.
            const result = parseJsonResponse(await requestModel(messages, settings, relationship ? 3000 : 1600, `focus:${kind}`));
            if (!current()) return;
            // Откат держим наготове: раздел уже изменён, а saveChat ещё может
            // упасть — иначе в памяти осталось бы то, чего нет в файле чата.
            const rollback = structuredClone(relationship ? state.relationship : secrets ? state.secrets : state.calendar.plans);
            const restore = () => {
                if (relationship) state.relationship = rollback;
                else if (secrets) state.secrets = rollback;
                else state.calendar.plans = rollback;
            };
            let added = 0;
            try {
                added = relationship ? applyRelationship(state, result, settings)
                    : secrets ? applySecrets(state, result, settings, owner)
                    : applyPlans(state, result, settings, kind === 'events' ? 'world' : 'personal');
                // Ответ мог оказаться пересказом уже записанного: правки в
                // существующие записи тогда уже внесены, а сохранять их незачем.
                if (!added) throw new Error(secrets ? 'Модель не предложила ни одного нового секрета'
                    : kind === 'events' ? 'Модель не предложила ни одного нового события'
                    : 'Модель не предложила ни одного нового плана');
                await context.saveChat();
            } catch (error) {
                restore();
                throw error;
            }
            // Пересборка стирает поведение вместе со всем разделом: пишем его
            // заново по новым уровням, пока кнопка ещё занята.
            if (relationship && current() && await onRelationshipRebuilt(context.chat, state) && current()) await context.saveChat();
            onChanged();
            notify(t(relationship ? 'Раздел отношений пересобран · ступеней: {n}'
                : secrets ? 'Добавлено секретов: {n}'
                : kind === 'events' ? 'Добавлено событий: {n}'
                : 'Добавлено планов: {n}', { n: added }), 'success');
        } catch (error) {
            if (current()) notify(error.message || String(error), 'error');
        } finally {
            busy = null;
            onChanged();
        }
    }

    return { status, generate };
}
