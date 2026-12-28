import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const file = await readFile(new URL('../modules/failed-interval.js', import.meta.url), 'utf8');
const { captureInterval, resolveInterval, shiftFailedInterval } = await import('data:text/javascript;base64,' + Buffer.from(file).toString('base64'));
const chat = Array.from({ length: 1500 }, (_, i) => ({ mes: 'Story message ' + i, name: i % 2 ? 'Character' : 'User', is_user: i % 2 === 0, send_date: String(i) }));
const state = { processedThrough: 1494, pending: { messageIndices: [], eventNotes: [] }, arcs: [] };
const before = structuredClone(state);
const indices = [1495, 1496, 1497, 1498, 1499];
state.failedInterval = captureInterval(chat, state, indices);
assert.deepEqual({ ...state, failedInterval: undefined }, { ...before, failedInterval: undefined });
assert.deepEqual(resolveInterval(chat, state).indices, indices);
assert.ok(!JSON.stringify(state.failedInterval).includes('Story message'));
chat.push({ mes: 'A new message', is_user: true }, { mes: 'Another new message', is_user: false });
assert.deepEqual(resolveInterval(chat, state).indices, indices); // backlog never expands the retry
const restored = JSON.parse(JSON.stringify(state));
assert.deepEqual(resolveInterval(chat, restored).indices, indices); // reload and metadata save
const old = chat[1497];
chat[1497] = { ...old, mes: 'Swiped answer' };
assert.equal(resolveInterval(chat, state), null);
chat[1497] = old;
assert.equal(resolveInterval(chat.slice(0, 1499), state), null); // deleted message
assert.equal(resolveInterval(chat, { ...state, failedInterval: undefined }), null); // unrelated chat

chat.splice(1000, 0, { mes: 'summary', extra: { mnema_arc_id: 'arc' } });
state.processedThrough++;
shiftFailedInterval(state, 1000, 1);
const shifted = indices.map(i => i + 1);
assert.deepEqual(resolveInterval(chat, state).indices, shifted);
chat.splice(1000, 1);
state.processedThrough--;
shiftFailedInterval(state, 1001, -1);
assert.deepEqual(resolveInterval(chat, state).indices, indices);

// Existing pending note: retry must replace the exact old note, not append one.
state.pending.messageIndices = indices;
state.pending.eventNotes = [{ range: [1495, 1499], createdAt: '2026-01-01', summary: 'old summary' }];
state.processedThrough = 1499;
state.failedInterval = captureInterval(chat, state, indices, { replaceNote: 0, detectArcEnd: false });
assert.equal(resolveInterval(chat, state).options.replaceNote, 0);
assert.equal(resolveInterval(chat, state).options.detectArcEnd, false);
state.pending.eventNotes.unshift({ range: [1490, 1494], createdAt: 'earlier' });
assert.equal(resolveInterval(chat, state).options.replaceNote, 1);
state.pending.eventNotes.pop();
assert.equal(resolveInterval(chat, state), null); // the original note was removed

state.pending = { messageIndices: [], eventNotes: [] };
state.processedThrough = 1494;
state.failedInterval = captureInterval(chat, state, indices);
state.pending.messageIndices.push(1495);
assert.equal(resolveInterval(chat, state), null); // no duplicate application to an already processed source
state.pending.messageIndices = [];
state.arcs = [{ messageIndices: [1495] }];
assert.equal(resolveInterval(chat, state), null); // an archived source cannot be retried
console.log('Exact-interval retry regression tests passed (1500 messages, edits, reloads, shifts and duplicate protection).');
