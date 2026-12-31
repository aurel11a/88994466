import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Browser modules are .js without package.json. Load the pure modules with a
// data URL and mock only SillyTavern's transport and debug logger.
const src = async name => readFile(new URL('../' + name, import.meta.url), 'utf8');
const moduleUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const budgetUrl = moduleUrl(await src('modules/request-budget.js'));
const { partitionIndices, byteLength, compactJson, recentStoryJson, boundedLines, clipText } = await import(budgetUrl);
const history = Array.from({ length: 1500 }, (_, index) => ({ index, speaker: 'Герой', text: 'Привет, важная реплика. 🌙 '.repeat(40) }));
const before = JSON.stringify(history);
const batches = partitionIndices(history.map(m => m.index), index => byteLength(JSON.stringify(history[index])));
assert.deepEqual(batches.flat(), history.map(m => m.index));
assert.ok(batches.every(batch => batch.length <= 20 && batch.reduce((sum, i) => sum + byteLength(JSON.stringify(history[i])), 0) <= 16000));
const memory = { calendar: history, gallery: history, secrets: history };
assert.ok(byteLength(compactJson(memory, 14000)) <= 14000);
assert.ok(JSON.parse(compactJson(memory, 14000)).calendar.length > 0);
const sample = JSON.parse(recentStoryJson(history));
assert.equal(sample.at(-1).index, 1499);
assert.ok(byteLength(JSON.stringify(sample)) <= 16000);
assert.ok(byteLength(boundedLines(history.map(m => m.text), 10000).join('\n')) <= 10000);
assert.equal(JSON.stringify(history), before);
assert.ok(byteLength(clipText('🌙'.repeat(100), 37)) <= 37);

globalThis.profileTransport = async () => ({ choices: [{ message: { content: '{"ok":true}' } }] });
const modelCode = (await src('modules/model-api.js'))
    .replace("import { ConnectionManagerRequestService } from '/scripts/extensions/shared.js';", 'const ConnectionManagerRequestService = { constructPrompt: x => x, sendRequest: (...args) => globalThis.profileTransport(...args), getProfile: () => globalThis.testProfile, validateProfile: x => x };')
    .replace("'./request-budget.js'", JSON.stringify(budgetUrl))
    .replace("import { debugLog } from './debug-log.js';", 'const debugLog = () => {};');
const { requestModel, readModelResponse, parseJsonResponse, requestJsonWithOutputRetry, requestArcJson, OutputTokenLimitError } = await import(moduleUrl(modelCode));
assert.equal(readModelResponse({ choices: [{ message: { content: [{ type: 'text', text: 'hello' }] } }] }), 'hello');
assert.equal(readModelResponse({ content: [{ type: 'thinking', thinking: 'hidden' }, { type: 'text', text: 'answer' }] }), 'answer');
assert.equal(readModelResponse({ results: [{ text: 'answer' }] }), 'answer');
assert.throws(() => readModelResponse({ choices: [{ message: { reasoning_content: 'hidden' }, finish_reason: 'length' }] }), /лимиту/);
assert.throws(() => readModelResponse({ error: { message: 'context length exceeded' } }), /context length/);
assert.deepEqual(parseJsonResponse('prefix {not json} next {"a":"}"} tail'), { a: '}' });
assert.deepEqual(parseJsonResponse('<think>noise {}</think>\n```json\n{"a":1}\n```'), { a: 1 });
assert.throws(() => parseJsonResponse('{"a":1'), /полный JSON/);
const messages = [{ role: 'user', content: 'Test' }];
const manual = { connectionMode: 'manual', apiUrl: 'https://example.test/v1', model: 'test', apiKey: 'secret-key' };
globalThis.fetch = async (_, options) => {
    assert.equal(JSON.parse(options.body).max_tokens, 4096);
    return new Response(JSON.stringify({ error: { message: 'context length exceeded' } }), { status: 400 });
};
await assert.rejects(requestModel(messages, manual, null), /HTTP 400.*context length exceeded/);
globalThis.fetch = async () => new Response('data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n');
assert.equal(await requestModel(messages, manual), 'hi');
globalThis.profileTransport = async (_, __, maxTokens) => {
    assert.equal(maxTokens, 4096);
    return { choices: [{ message: { content: '{"ok":true}' } }] };
};
assert.equal(await requestModel(messages, { connectionMode: 'profile', profileId: 'test' }, null), '{"ok":true}');
console.log('Long-chat and API regression tests passed (1500 messages).');

const profile = { connectionMode: 'profile', profileId: 'test' };
const response = (content, finish_reason) => ({ choices: [{ message: { content }, finish_reason }] });
let attempts = [];
globalThis.profileTransport = async (_, __, maxTokens) => {
    attempts.push(maxTokens);
    return attempts.length < 3 ? response('{"important_facts":', 'length') : response('{"important_facts":[]}', 'stop');
};
assert.deepEqual(await requestJsonWithOutputRetry(messages, profile, 3072, 'backfill'), { important_facts: [] });
assert.deepEqual(attempts, [3072, 8192, 16384]);

attempts = [];
globalThis.fetch = async (_, options) => {
    attempts.push(JSON.parse(options.body).max_tokens);
    return new Response(JSON.stringify(attempts.length === 1
        ? { candidates: [{ finishReason: 'MAX_TOKENS' }] }
        : response('{"remove_keys":[]}', 'stop')));
};
assert.deepEqual(await requestJsonWithOutputRetry(messages, manual, 2048, 'review'), { remove_keys: [] });
assert.deepEqual(attempts, [2048, 8192]);

attempts = [];
globalThis.profileTransport = async (_, __, maxTokens) => {
    attempts.push(maxTokens);
    return response('{"remove_keys":[]}', 'stop');
};
assert.deepEqual(await requestJsonWithOutputRetry(messages, profile, 2048, 'review'), { remove_keys: [] });
assert.deepEqual(attempts, [2048]);

attempts = [];
globalThis.profileTransport = async (_, __, maxTokens) => {
    attempts.push(maxTokens);
    return { stop_reason: 'max_tokens' };
};
assert.equal(await requestJsonWithOutputRetry(messages, profile, 2048, 'review', () => attempts.length === 0), null);
assert.deepEqual(attempts, [2048]);

attempts = [];
await assert.rejects(requestJsonWithOutputRetry(messages, profile, 2048, 'review'), error =>
    error instanceof OutputTokenLimitError && /16384/.test(error.message));
assert.deepEqual(attempts, [2048, 8192, 16384]);

attempts = [];
globalThis.fetch = async (_, options) => {
    attempts.push(JSON.parse(options.body).max_tokens);
    return new Response(JSON.stringify({ error: { message: 'context length exceeded' } }), { status: 400 });
};
await assert.rejects(requestJsonWithOutputRetry(messages, manual, 3072, 'backfill'), /HTTP 400/);
assert.deepEqual(attempts, [3072]);

attempts = [];
globalThis.profileTransport = async (_, __, maxTokens) => {
    attempts.push(maxTokens);
    return response('{"important_facts":', 'stop');
};
await assert.rejects(requestJsonWithOutputRetry(messages, profile, 3072, 'backfill'), /полный JSON/);
assert.deepEqual(attempts, [3072]);
console.log('Output budget retry tests passed (profile/manual, cancellation, exhaustion, unrelated errors).');


// Arc-specific regression: both transport paths omit the extension cap. A
// provider-side truncation retries with a larger allowance, not 2400 again.
attempts = [];
globalThis.profileTransport = async (_, __, maxTokens) => {
    attempts.push(maxTokens);
    return attempts.length < 3 ? response('{"summary":', 'length') : response('{"summary":"complete arc"}', 'stop');
};
assert.deepEqual(await requestArcJson(messages, profile, 'arc'), { summary: 'complete arc' });
assert.deepEqual(attempts, [undefined, 8192, 16384]);

attempts = [];
globalThis.fetch = async (_, options) => {
    const body = JSON.parse(options.body);
    attempts.push(Object.hasOwn(body, 'max_tokens'));
    return new Response(JSON.stringify(response('{"summary":"complete arc"}', 'stop')));
};
assert.deepEqual(await requestArcJson(messages, manual, 'arc:part'), { summary: 'complete arc' });
assert.deepEqual(attempts, [false]);

attempts = [];
globalThis.fetch = async (_, options) => {
    const body = JSON.parse(options.body);
    attempts.push(body.max_tokens);
    if (attempts.length === 1) return new Response(JSON.stringify({ error: { message: 'max_tokens is required' } }), { status: 400 });
    return new Response(JSON.stringify(response('{"summary":"complete arc"}', 'stop')));
};
assert.deepEqual(await requestArcJson(messages, manual), { summary: 'complete arc' });
assert.deepEqual(attempts, [undefined, 8192]);

attempts = [];
globalThis.profileTransport = async (_, __, maxTokens) => {
    attempts.push(maxTokens);
    return response('{"summary":', 'stop');
};
await assert.rejects(requestArcJson(messages, profile), /полный JSON/);
assert.deepEqual(attempts, [undefined]);

globalThis.testProfile = { source: 'claude', selected: 'openai' };
attempts = [];
globalThis.profileTransport = async (_, __, maxTokens) => {
    attempts.push(maxTokens);
    return response('{"summary":"complete arc"}', 'stop');
};
assert.deepEqual(await requestArcJson(messages, profile), { summary: 'complete arc' });
assert.deepEqual(attempts, [8192]);
delete globalThis.testProfile;

attempts = [];
globalThis.profileTransport = async (_, __, maxTokens) => {
    attempts.push(maxTokens);
    return response('{"summary":', 'length');
};
await assert.rejects(requestArcJson(messages, profile), OutputTokenLimitError);
assert.deepEqual(attempts, [undefined, 8192, 16384]);

const indexSource = await src('index.js');
assert.match(indexSource, /requestArcJson\(buildArcPrompt\(.+?'arc:part'\)/);
assert.match(indexSource, /requestArcJson\(messages, settings, 'arc'\)/);
console.log('Arc output allowance regression tests passed.');
