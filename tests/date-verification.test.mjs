import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createDateVerifier, dateEvidence, validStoryDate, verifiedDateDecision, storyText } from '../modules/date-verification.js';

const chat = [
    { name:'Rory', is_user:true, mes:'It is the evening of 10 January 1997.' },
    { name:'Corvus', mes:'He checked his watch. "Shall we meet on 17 January?" [MN: date: 17.01.1997]' },
    { name:'Rory', is_user:true, mes:'She agreed to meet him next week.' },
    { name:'Corvus', mes:'The next morning, he walked downstairs.' },
];
test('metadata, native system messages and generated summaries cannot serve as evidence', () => {
    const messages = [...chat,
        { name:'System', is_system:true, extra:{type:'system'}, mes:'Date is 2025-01-01' },
        { extra:{mnema_arc_id:'1'}, mes:'Invented date 2026-01-01' },
        { name:'Corvus', mes:'[Story date and time: 20.01.1997, 09:00] [MN: date: 20.01.1997]' },
    ];
    const evidence = dateEvidence(messages, 6, 0);
    assert.deepEqual(evidence.map(x=>x.index), [0,1,2,3]);
    assert.doesNotMatch(JSON.stringify(evidence), /\[MN:|2025|2026|20\.01/);
    assert.equal(storyText('Text [MN: date: 17.01.1997]'), 'Text');
});
test('only strict affirmative answers with exact, fresh narrative evidence are valid', () => {
    const evidence = dateEvidence(chat, 3, 0);
    assert.equal(verifiedDateDecision({justified:true,index:3,quote:'The next morning'},evidence,0),true);
    assert.equal(verifiedDateDecision({justified:true,index:1,quote:'[MN: date: 17.01.1997]'},evidence,0),false);
    assert.equal(verifiedDateDecision({justified:true,index:3,quote:'One week later'},evidence,0),false);
    assert.equal(verifiedDateDecision({justified:true,index:0,quote:'It is the evening'},evidence,2),false);
    assert.equal(verifiedDateDecision({justified:'true',index:3,quote:'The next morning'},evidence,0),false);
    assert.equal(validStoryDate('1997-02-31'),null);
    assert.equal(validStoryDate('0874-01-01'),'0874-01-01');
});
test('unjustified future appointment is rejected; actual next day is approved; unchanged date needs no request', async () => {
    let calls=0;
    const verify = createDateVerifier(async prompt => {
        calls++;
        const text=prompt[1].content;
        assert.match(text,/A date mentioned in dialogue/);
        assert.match(text,/a different date mentioned by the assistant .* is not sufficient by itself/);
        return text.includes('Proposed current date: 1997-01-11')
            ? {justified:true,index:3,quote:'The next morning'} : {justified:false,reason:'future appointment'};
    });
    const base={chat,through:3,previous:'1997-01-10',previousIndex:0};
    assert.equal(await verify({...base,proposed:'1997-01-10'}),true);
    assert.equal(calls,0);
    const rejected=await Promise.all([verify({...base,proposed:'1997-01-17'}),verify({...base,proposed:'1997-01-17'})]);
    assert.deepEqual(rejected,[false,false]);
    assert.equal(calls,1);
    assert.equal(await verify({...base,proposed:'1997-01-11'}),true);
    assert.equal(calls,2);
});
test('failed verifier, fabricated quote and invalid candidate fail closed', async () => {
    const base={chat,through:3,previous:'1997-01-10',previousIndex:0,proposed:'1997-01-11'};
    const failed=createDateVerifier(async()=>{throw new Error('API unavailable');});
    assert.equal(await failed(base),false);
    const fake=createDateVerifier(async()=>({justified:true,index:3,quote:'They travelled to the year 2000.'}));
    assert.equal(await fake(base),false);
    assert.equal(await fake({...base,proposed:'1997-02-30'}),false);
});
test('Timeless permits an actual narrated backwards jump or unknown arrival', async () => {
    const travel=[...chat,{name:'Corvus',mes:'The portal pulled them backwards into 1784. They arrived on 23 June 1784.'}];
    const verify=createDateVerifier(async prompt=>{
        assert.match(prompt[1].content,/Claimed time travel: uncontrolled/);
        return {justified:true,index:4,quote:'The portal pulled them backwards into 1784'};
    });
    assert.equal(await verify({chat:travel,through:4,previous:'1997-01-11',previousIndex:3,proposed:'1784-06-23',jump:'uncontrolled'}),true);
    assert.equal(await verify({chat:travel,through:4,previous:'1997-01-11',previousIndex:3,proposed:null,jump:'uncontrolled'}),true);
});

test('production date gates wrap the live tag, scan and interval before mutation', async () => {
    const index = await readFile(new URL('../index.js',import.meta.url),'utf8');
    assert.match(index,/await checkDateProposal\(chat, state, candidate.at, candidate.date[\s\S]*?commitCalendarDate\(state, candidate.date/);
    assert.match(index,/await checkDateProposal\(chat, state, messageIndex, scene.date[\s\S]*?scene = \{ \.\.\.reparsed, date: null[\s\S]*?applySceneToState\(state, scene/);
    assert.match(index,/await checkDateProposal\(chat, state, clockIndex, proposed[\s\S]*?delete calendar.current_date[\s\S]*?applyCalendarUpdates\(state, calendar/);
    assert.match(index,/await verifiedTimelessUpdate\(chat, state,[\s\S]*?applyTimelessUpdate\(state,temporalUpdate/);
    assert.match(index,/requestModel\(prompt, settings, 800, 'date:verify'\)/);
    assert.doesNotMatch(index,/\bsyncCalendarDate\(/);
});
