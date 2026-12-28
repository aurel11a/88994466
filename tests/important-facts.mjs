import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const load = name => readFile(new URL('../' + name, import.meta.url), 'utf8');
const url = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const budgetUrl = url(await load('modules/request-budget.js'));
const { byteLength } = await import(budgetUrl);
const { applyFactUpdates, deleteFact, editFact, factView, normalizeFacts, summarySources, toggleFactLock, FACT_BYTES, FACT_LIMIT } =
    await import(url((await load('modules/important-facts.js')).replace("'./request-budget.js'", JSON.stringify(budgetUrl))));
let facts = normalizeFacts(null);
facts = applyFactUpdates(facts, [
    { key: 'sofia_residence', text: 'София живёт на винодельне деда.' },
    { key: 'father_case', text: 'Дело об отце закрыто.' },
    { key: 'confession', text: 'Оба признались друг другу в любви.' },
]);
assert.equal(facts.entries.length, 3);
const initial = structuredClone(facts);
for (let i = 0; i < 1500; i++) facts = applyFactUpdates(facts, []);
assert.deepEqual(facts, initial);
facts = applyFactUpdates(facts, [{ key: 'sofia_residence', text: 'София переехала в поместье.' }]);
assert.equal(facts.entries.length, 3);
assert.equal(facts.entries[0].text, 'София переехала в поместье.');
facts = applyFactUpdates(facts, [{ key: 'duplicate_residence', text: 'София переехала в поместье.' }]);
assert.equal(facts.entries.length, 3);
facts = editFact(facts, 'sofia_residence', 'София живёт в родовом поместье.');
assert.equal(facts.entries[0].locked, true);
assert.deepEqual(applyFactUpdates(facts, [{ key: 'sofia_residence', text: 'Incorrect' }]), facts);
facts = toggleFactLock(facts, 'sofia_residence');
assert.equal(facts.entries[0].locked, false);
facts = deleteFact(facts, 'father_case');
assert.deepEqual(applyFactUpdates(facts, [{ key: 'father_case', text: 'Дело закрыто.' }]), facts);
assert.equal(editFact(facts, null, '🌙'.repeat(101)), null);
assert.deepEqual(applyFactUpdates(facts, [{ key: 'confession', text: 'Old change' }], { protectedKeys: new Set(['confession']) }), facts);
for (let i = 0; i < 1500; i++) facts = applyFactUpdates(facts, [{ key: 'fact_'+i, text: 'Долгосрочный факт '+i+' '+ 'а'.repeat(90) }]);
assert.ok(facts.entries.length <= FACT_LIMIT);
assert.ok(byteLength(JSON.stringify(factView(facts).facts)) <= FACT_BYTES);
assert.equal(facts.entries[0].key, 'sofia_residence');
assert.equal(facts.entries[1].key, 'confession');
assert.deepEqual(normalizeFacts(JSON.parse(JSON.stringify(facts))), facts);
assert.deepEqual(summarySources({ arcs: [{ range: [0, 5], summary: 'old fallback' }, { range: [6, 9], eventNotes: [{ range: [6, 9], summary: 'saved note' }] }], pending: { eventNotes: [{ range: [10, 12], summary: 'current' }] } }).map(x => x.summary), ['old fallback', 'saved note', 'current']);
const index = await load('index.js'), prompts = await load('modules/prompts.js'), state = await load('modules/state.js');
assert.match(index, /applyFactUpdates\(state\.importantFacts, result\.important_facts\)/);
assert.match(prompts, /schema\.important_facts = FACT_SCHEMA/);
assert.match(prompts, /Established long-term facts/);
assert.match(state, /importantFacts: normalizeFacts\(state\.importantFacts\)/);
assert.match(state, /checkpoint\.value/);
console.log('Important facts: retention over 1500 intervals, corrections, deduplication, deletion, manual locking, budgets, historical scan and wiring passed.');
