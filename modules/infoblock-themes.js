import { timelessHeader, timelessSample } from './timeless-ui.js';
import { escapeHtml } from './utils.js';
import { icon } from './icons.js';
import { observatoryClock } from './observatory-art.js';
import { t } from './i18n.js';

export const INFOBLOCK_THEMES = [
    { id: 'classic', name: 'Компактный', description: 'Ярлык слева, значение справа · одна колонка' },
    { id: 'glass', name: 'Часы', description: 'Крупные цифры · берёт цвет вашей темы' },
    { id: 'frost', name: 'Стекло', description: 'Матовая линза · плитка в две колонки' },
    { id: 'journal', name: 'Дневник', description: 'Тёплая бумага · сплошной текст, всегда в столбец' },
    { id: 'observatory', name: 'Обсерватория', description: 'Астролябия · медная гравировка · без фона' },
    { id: 'timeless', name: 'Timeless', description: 'Восковая печать · путешествия во времени · без фона' },
    { id: 'terminal', name: 'Табло', description: 'Графит и янтарь · сетка данных до трёх колонок' },
];

// Запасной вариант держим тем же, что и в настройках по умолчанию: разойдись
// они — и человек, ни разу не открывавший выбор оформления, видел бы одну тему,
// а переключатель показывал бы другую.
export const infoblockTheme = value => INFOBLOCK_THEMES.some(theme => theme.id === value) ? value : 'glass';

export function infoblockThemesHtml() {
    return `<fieldset class="mnema-ib-theme-picker"><legend>Оформление инфоблока</legend><div class="mnema-ib-theme-options">${INFOBLOCK_THEMES.map(theme => `
        <label class="mnema-ib-theme-option"><input type="radio" name="mnema_infoblock_theme" value="${theme.id}">
            <span class="mnema-ib-theme-card"><span class="mnema-ib-theme-sample" data-theme="${theme.id}" aria-hidden="true">${theme.id === 'timeless' ? timelessSample() : theme.id === 'observatory' ? observatoryClock('11:30') + '<span class="mnema-obs-sample-readout"><b>11:30</b><i></i><i></i></span>' : '<b>11:30</b><i></i><i></i><i></i>'}</span><strong>${theme.name}</strong><small>${theme.description}</small></span>
        </label>`).join('')}</div><p class="mnema-hint">Оформление меняется сразу во всём чате. Раскрытые разделы сохраняются.</p></fieldset>`;
}

export function themedInfoblockHeader(theme, scene, dateText, live = false) {
    if (theme === 'classic') return null;
    if (theme === 'timeless') return timelessHeader(scene,live);
    const clock = escapeHtml(scene.clock || '··:··');
    const place = escapeHtml(scene.location || 'Место не указано');
    const weather = escapeHtml([scene.indoor === true ? t('внутри') : scene.indoor === false ? t('снаружи') : '', scene.weather, Number.isFinite(scene.temperature) ? `${scene.temperature}°` : ''].filter(Boolean).join(' · '));
    const date = escapeHtml(dateText);
    // Часы и дата лежат в общей обёртке: иначе капсула локации, растянутая на
    // всю ширину, раздувает колонки грида и центрировать пару нечем.
    if (theme === 'glass') return `<div class="mnema-ib-head mnema-ib-glass-head"><div class="mnema-ib-glass-time"><div class="mnema-ib-clock-face">${clock}</div><div class="mnema-ib-glass-meta"><span>${date}</span><small>${weather}</small></div></div><div class="mnema-ib-glass-place">${icon('location')}<strong>${place}</strong></div></div>`;
    const weatherContext = scene.indoor === true ? t('внутри') : scene.indoor === false ? t('снаружи') : '';
    const weatherTemperature = Number.isFinite(scene.temperature) ? `${scene.temperature}°` : '';
    const weatherDescription = String(scene.weather || '').trim();
    const weatherRegister = (weatherContext || weatherTemperature || weatherDescription) ? `<div class="mnema-obs-weather-register">
        ${weatherContext ? `<div class="mnema-obs-weather-context"><span>${escapeHtml(weatherContext)}</span></div>` : ''}
        ${weatherTemperature || weatherDescription ? `<div class="mnema-obs-weather-reading${weatherTemperature && weatherDescription ? ' both' : ''}">
            ${weatherTemperature ? `<span class="mnema-obs-weather-temperature">${escapeHtml(weatherTemperature)}</span>` : ''}
            ${weatherDescription ? `<span class="mnema-obs-weather-description" data-mnema-story-text>${escapeHtml(weatherDescription)}</span>` : ''}
        </div>` : ''}
    </div>` : '';
    if (theme === 'observatory') return `<div class="mnema-ib-head mnema-obs-head">
        ${observatoryClock(scene.clock)}
        <div class="mnema-obs-readout">
            <svg class="mnema-obs-frame" viewBox="0 0 200 100" preserveAspectRatio="none" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width=".7" vector-effect="non-scaling-stroke"><path vector-effect="non-scaling-stroke" d="M10 1 H190 L199 10 V90 L190 99 H10 L1 90 V10Z"/><path vector-effect="non-scaling-stroke" opacity=".38" d="M13 5 H187 L194 12 M194 88 L187 95 H13 L6 88 M6 12 L13 5"/><path vector-effect="non-scaling-stroke" opacity=".65" d="M1 43 L5 50 1 57 M199 43 L195 50 199 57"/></g></svg>
            ${date ? `<span class="mnema-obs-date">${date}</span>` : ''}
            <div class="mnema-ib-clock-face">${clock}</div>
            <span class="mnema-obs-place">${place}</span>
            ${weatherRegister}
        </div>
        ${live ? `<span class="mnema-obs-disclosure">${icon('chevronDown', 'mnema-ib-chevron')}</span>` : ''}
    </div>`;
    if (theme === 'frost') return `<div class="mnema-ib-head mnema-ib-frost-head"><div class="mnema-ib-frost-place">${icon('location')}<strong>${place}</strong></div><div class="mnema-ib-clock-face">${clock}</div><div class="mnema-ib-frost-meta"><span>${date}</span><small>${weather}</small></div></div>`;
    if (theme === 'journal') return `<div class="mnema-ib-head mnema-ib-journal-head"><div class="mnema-ib-journal-dateline"><span>${date}</span><span>${clock}</span></div><div class="mnema-ib-journal-place">${place}</div><div class="mnema-ib-journal-footer"><small>${weather}</small></div></div>`;
    return `<div class="mnema-ib-head mnema-ib-terminal-head"><div class="mnema-ib-clock-face">${clock}<small>${date}</small></div><div class="mnema-ib-terminal-place"><strong>${place}</strong><small>${weather}</small></div></div>`;
}
