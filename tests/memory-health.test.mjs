import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectMemory, deduplicateSummary, validCompression } from '../modules/memory-health.js';

const paragraph = 'A substantial and unique paragraph about a decision made in the story. ';
test('only exact substantial repeats within a single summary are removed', () => {
    const result = deduplicateSummary(paragraph + '\n\n' + paragraph + '\n\nDifferent\n\nDifferent');
    assert.equal(result.duplicates, 1);
    assert.equal(result.summary, paragraph.trim() + '\n\nDifferent\n\nDifferent');
});
test('long story with efficiently compressed arcs is healthy', () => {
    const chat = [{mes:'x'.repeat(100000)}];
    const state = {arcs:[{id:'a', summary:'a'.repeat(5000), messageIndices:[0]}]};
    const report = inspectMemory(state, chat);
    assert.equal(report.candidates.length, 0);
    assert.equal(report.tokens, 1250);
});
test('weak compression flagged with valid source only; inactive arcs ignored', () => {
    const chat = [{mes:'x'.repeat(1000)}];
    const state = {arcs:[
        {id:'a', summary:'a'.repeat(650), messageIndices:[0]},
        {id:'b', summary:'b'.repeat(650), messageIndices:[2]},
        {id:'c', summary:'c'.repeat(650), messageIndices:[0], active:false}
    ]};
    assert.deepEqual(inspectMemory(state,chat).candidates.map(x=>x.id), ['a']);
});
test('growth compared to story growth and locked facts excluded', () => {
    const state = { arcs:[{id:'a',summary:'a'.repeat(1000),messageIndices:[0]}],
        importantFacts:{entries:Array.from({length:32},(_,i)=>({key:String(i),locked:i<20}))}};
    const report = inspectMemory(state,[{mes:'x'.repeat(10000)}],{previous:{storyChars:10000,memoryChars:500}});
    assert.equal(report.abnormalGrowth,true);
    assert.equal(report.denseFacts,false);
    assert.equal(report.unlocked,12);
    assert.equal(inspectMemory(state,[{mes:'x'.repeat(20000)}],{previous:{storyChars:10000,memoryChars:500}}).abnormalGrowth,false);
});
test('compression must be nonempty and meaningfully shorter', () => {
    assert.equal(validCompression('1234567890','123456789'),true);
    assert.equal(validCompression('1234567890','1234567890'),false);
    assert.equal(validCompression('1234567890',''),false);
});
