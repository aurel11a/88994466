import { ConnectionManagerRequestService } from '/scripts/extensions/shared.js';
import { byteLength } from './request-budget.js';
import { debugLog } from './debug-log.js';

// Базовый адрес API: и запрос генерации, и список моделей растут из него.
function apiBase(value) {
    const url = String(value || '').trim().replace(/\/+$/, '');
    if (!url) return '';
    if (/\/chat\/completions$/i.test(url)) return url.replace(/\/chat\/completions$/i, '');
    return /\/v1$/i.test(url) ? url : `${url}/v1`;
}

function normalizeApiUrl(value) {
    const base = apiBase(value);
    return base ? `${base}/chat/completions` : '';
}

function authHeaders(settings) {
    const key = String(settings.apiKey || '').trim();
    return key ? { Authorization: `Bearer ${key}` } : {};
}

// Список моделей ручного подключения: OpenAI-совместимые отдают {data:[{id}]},
// Ollama — {models:[{name}]}, некоторые прокси — просто массив строк.
export async function fetchModels(settings) {
    const base = apiBase(settings.apiUrl);
    if (!base) throw new Error('Укажите API URL');
    let response;
    try {
        response = await fetch(`${base}/models`, { headers: authHeaders(settings) });
    } catch (error) {
        if (error instanceof TypeError) throw new Error('Не удалось получить список моделей. Проверьте адрес и настройки CORS');
        throw error;
    }
    if (!response.ok) {
        const details = await response.text().catch(() => '');
        throw new Error(`Extra API: HTTP ${response.status}${details ? ` — ${safeDetails(details, settings).slice(0, 180)}` : ''}`);
    }
    const data = await response.json();
    const list = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
    const ids = [...new Set(list
        .map(item => String(typeof item === 'string' ? item : item?.id || item?.name || item?.model || '').trim())
        .filter(Boolean))].sort((a, b) => a.localeCompare(b));
    if (!ids.length) throw new Error('API не вернул ни одной модели');
    return ids;
}

function extractText(value) {
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map(part => extractText(part)).join('');
    if (!value || typeof value !== 'object') return '';
    if (['reasoning', 'thinking', 'redacted_thinking'].includes(value.type) || value.thought === true) return '';
    for (const candidate of [value.content, value.text, value.output_text, value.message, value.output, value.parts, value.results, value.response, value.generated_text, value.completion, value.delta]) {
        const text = extractText(candidate);
        if (text.trim()) return text;
    }
    return '';
}

// Keep truncation distinguishable from HTTP errors, timeouts and malformed JSON.
export class OutputTokenLimitError extends Error {}

export function readModelResponse(data) {
    if (data?.error || data?.errors) {
        const error = data.error || data.errors;
        throw new Error('API error: ' + String(error.message || error.code || (typeof error === 'string' ? error : 'unknown provider error')).slice(0, 300));
    }
    const choice = data?.choices?.[0];
    const reason = choice?.finish_reason || data?.stop_reason || data?.candidates?.[0]?.finishReason;
    if (['length', 'max_tokens', 'MAX_TOKENS'].includes(reason)) throw new OutputTokenLimitError('Ответ обрезан по лимиту выходных токенов (' + reason + ')');
    const text = extractText(choice) || extractText(data?.candidates?.[0]?.content) || extractText(data);
    if (!text.trim()) throw new Error('API вернул пустой текст' + (reason ? ' (' + reason + ')' : ''));
    return text.trim();
}

function safeDetails(value, settings) {
    let details = String(value || '');
    const key = String(settings.apiKey || '');
    if (key) details = details.split(key).join('[redacted]');
    return details.replace(/Bearer\s+[^\s,"]+/gi, 'Bearer [redacted]').slice(0, 500);
}

// Каждый запрос к модели — строка в журнале отладки: кто спросил, сколько
// ждали, чем кончилось. Полный текст промпта и ответа — только по отдельной
// настройке: он большой и содержит историю пользователя.
export async function requestModel(messages, settings, maxTokens = 1000, label = 'model') {
    const started = performance.now();
    // 'provider' omits the extension's cap, rather than serializing null.
    maxTokens = maxTokens === 'provider' ? undefined : Number.isFinite(maxTokens) && maxTokens > 0 ? Math.floor(maxTokens) : 4096;
    const size = byteLength(JSON.stringify(messages));
    debugLog('request', label, `${settings.connectionMode === 'manual' ? `manual: ${settings.model}` : `profile: ${settings.profileId}`} · ${size} bytes · ${maxTokens === undefined ? 'provider output limit (no Mnema cap)' : `max ${maxTokens} tokens`}`, settings.debugPrompts ? messages : undefined);
    try {
        const text = await sendModelRequest(messages, settings, maxTokens);
        debugLog('response', label, `${Math.round(performance.now() - started)} ms · ${text.length} chars`, settings.debugPrompts ? text : undefined);
        return text;
    } catch (error) {
        const detail = safeDetails([error?.message || error, error?.cause?.message].filter(Boolean).join(' — '), settings);
        debugLog('error', label, `${Math.round(performance.now() - started)} ms · ${detail}`);
        if (error instanceof OutputTokenLimitError) throw new OutputTokenLimitError(detail);
        throw new Error(detail);
    }
}

// Only opt-in callers retry; do not silently repeat unrelated failed requests.
// A complete response is still required before anything can be applied.
export async function requestJsonWithOutputRetry(messages, settings, initialTokens, label, canContinue = () => true) {
    const budgets = [...new Set([initialTokens, 8192, 16384].filter(n => n >= initialTokens))];
    for (let i = 0; i < budgets.length; i++) {
        if (!canContinue()) return null;
        try {
            return parseJsonResponse(await requestModel(messages, settings, budgets[i], label));
        } catch (error) {
            if (!(error instanceof OutputTokenLimitError)) throw error;
            if (!canContinue()) return null;
            if (i === budgets.length - 1) {
                throw new OutputTokenLimitError(`${error.message} — повтор до ${budgets[i]} токенов не помог. Проверьте лимит модели или профиля подключения.`);
            }
            debugLog('warn', label, `Output limit reached; retrying only this request: ${budgets[i]} → ${budgets[i + 1]} tokens`);
        }
    }
}

// Arc consolidation is not a fixed-size interval analysis. Let the provider
// choose its output allowance. Some APIs require a numeric allowance or have
// a small default; retry just this request with an adaptive budget in that case.
// Never apply incomplete JSON or retry unrelated errors.
export async function requestArcJson(messages, settings, label = 'arc') {
    const initialBudget = Math.max(8192, Math.ceil(byteLength(JSON.stringify(messages)) / 2));
    let budget = 'provider';
    if (settings.connectionMode === 'profile' && settings.profileId) {
        // Native Claude and text-completion transports require a numeric limit.
        const service = ConnectionManagerRequestService;
        const profile = service.getProfile?.(settings.profileId);
        const api = profile && service.validateProfile?.(profile);
        if (api?.source === 'claude' || api?.selected === 'textgenerationwebui') budget = initialBudget;
    }
    for (let attempt = 0; ; attempt++) {
        try {
            return parseJsonResponse(await requestModel(messages, settings, budget, label));
        } catch (error) {
            const missingBudget = budget === 'provider' &&
                /(?:max[_ ](?:completion[_ ])?tokens|maxOutputTokens|max_new_tokens).{0,80}(?:required|missing|must be (?:provided|specified|set|a positive|an integer))|(?:required|missing).{0,80}(?:max[_ ](?:completion[_ ])?tokens|maxOutputTokens|max_new_tokens)/i.test(error.message);
            if (!(error instanceof OutputTokenLimitError) && !missingBudget) throw error;
            if (attempt >= 2) {
                if (error instanceof OutputTokenLimitError) throw new OutputTokenLimitError(`${error.message} — API не завершил сводку даже после увеличения бюджета до ${budget} токенов. Исходная память сохранена.`);
                throw error;
            }
            const next = budget === 'provider' ? initialBudget : budget * 2;
            debugLog('warn', label, `Provider requested a larger output allowance; retrying only this arc request with ${next} tokens`);
            budget = next;
        }
    }
}

async function sendModelRequest(messages, settings, maxTokens) {
    const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(120000) : undefined;
    if (settings.connectionMode === 'profile') {
        if (!settings.profileId) throw new Error('Выберите профиль подключения SillyTavern');
        const prompt = ConnectionManagerRequestService.constructPrompt(messages, settings.profileId);
        const result = await ConnectionManagerRequestService.sendRequest(
            settings.profileId,
            prompt,
            maxTokens,
            { stream: false, extractData: false, includePreset: false, includeInstruct: false, signal },
        );
        return readModelResponse(result);
    }

    const url = normalizeApiUrl(settings.apiUrl);
    if (!url || !String(settings.model || '').trim()) throw new Error('Укажите API URL и модель');
    let response;
   try {
    const body = {
        model: settings.model.trim(),
        messages,
        stream: false,
    };

    if (Number.isFinite(maxTokens) && maxTokens > 0) {
        body.max_tokens = maxTokens;
    }

    response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(settings) },
        body: JSON.stringify(body),
        signal,
    });
} catch (error) {
    if (error instanceof TypeError) throw new Error('Не удалось обратиться к Extra API. Проверьте адрес и настройки CORS');
    throw error;
}
    const raw = await response.text();
    let data;
    try { data = JSON.parse(raw); } catch { /* HTTP error bodies may be plain text */ }
    if (!response.ok) {
        const detail = data?.error?.message || data?.message || raw;
        throw new Error(`Extra API: HTTP ${response.status} — ${safeDetails(detail, settings)}`);
    }
    if (!data && /^data:/m.test(raw)) {
        const events = raw.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).filter(line => line && line !== '[DONE]');
        const packets = events.map(line => JSON.parse(line));
        const failed = packets.find(packet => packet.error);
        if (failed) return readModelResponse(failed);
        const reason = packets.map(packet => packet?.choices?.[0]?.finish_reason).filter(Boolean).at(-1);
        data = { choices: [{ message: { content: packets.map(packet => extractText(packet?.choices?.[0]?.delta || packet?.choices?.[0]?.message)).join('') }, finish_reason: reason }] };
    }
    if (!data) throw new Error('Extra API вернул не JSON (HTTP ' + response.status + ')');
    return readModelResponse(data);
}

export function parseJsonResponse(text) {
    const cleaned = String(text).replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    const candidates = [cleaned];
    for (const block of cleaned.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) candidates.push(block[1].trim());
    for (const candidate of candidates) {
        try {
            const result = JSON.parse(candidate);
            if (result && typeof result === 'object') return result;
        } catch { /* try a complete JSON object below */ }
    }
    // Scan balanced braces, respecting strings and escaped quotes. Do not repair
    // incomplete JSON: partial updates would corrupt the accumulated memory.
    let start = -1, depth = 0, quote = false, escaped = false;
    for (let i = 0; i < cleaned.length; i++) {
        const c = cleaned[i];
        if (start < 0) { if (c === '{') { start = i; depth = 1; } continue; }
        if (quote) {
            if (escaped) escaped = false;
            else if (c === '\\') escaped = true;
            else if (c === '"') quote = false;
        } else if (c === '"') quote = true;
        else if (c === '{') depth++;
        else if (c === '}' && --depth === 0) {
            try { return JSON.parse(cleaned.slice(start, i + 1)); } catch { start = -1; }
        }
    }
    throw new Error('Модель не вернула полный JSON (возможен лимит выходных токенов)');
}
