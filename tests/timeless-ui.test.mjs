import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
// Load the actual renderer without needing a running SillyTavern host.
const source=await readFile(new URL('../modules/timeless-ui.js',import.meta.url),'utf8');
const code=source.replace("import { escapeHtml } from './utils.js';","const escapeHtml=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('\"','&quot;');").replace("import { t, isRussianUi } from './i18n.js';","const t=s=>s;const isRussianUi=()=>false;").replace("'./timeless.js'",JSON.stringify(new URL('../modules/timeless.js',import.meta.url).href)).replace("'./observatory-art.js'",JSON.stringify(new URL('../modules/observatory-art.js',import.meta.url).href));
const {timelessHeader,timelessSectionsHtml,selectTimelessTab,mountTimelessTabs}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
test('header places the seal first, and separates the compact clock and stacked weather readings',()=>{
 const html=timelessHeader({date:'1998-01-05',location:'Flitwick’s office, third floor, Hogwarts',clock:'13:01',weather:'Overcast winter cloud',temperature:-1},true);
 assert.match(html,/mnema-timeless-impression[^>]*><button[^>]*data-timeless-seal/);
 assert.ok(html.indexOf('data-timeless-seal')<html.indexOf('mnema-timeless-dateline'));
 assert.match(html,/mnema-timeless-local[^>]*>Flitwick’s office, third floor, Hogwarts<\/div>/);
 assert.match(html,/data-instrument="clock"[\s\S]*rotate\(30.5 12 12\)[\s\S]*rotate\(6 12 12\)[\s\S]*<time>13:01<\/time>/);
 assert.match(html,/data-instrument="cloud"/);
 assert.match(html,/mnema-timeless-temperature">−1°<\/span><span class="mnema-timeless-condition" data-mnema-story-text>Overcast winter cloud<\/span>/);
});
test('weather icons adapt to known conditions in both UI languages; missing readings are omitted',()=>{
 for (const [weather,kind] of [['Heavy rain','rain'],['Снег','snow'],['Clear','moon'],['Thunderstorm','storm'],['Туман','fog'],['Sunny','sun'],['Strong wind','wind'],['Unknown','temperature']]) {
   assert.match(timelessHeader({clock:'23:00',weather}),new RegExp('data-instrument="'+kind+'"'));
 }
 assert.match(timelessHeader({temperature:0}),/mnema-timeless-temperature">0°/);
 assert.doesNotMatch(timelessHeader({temperature:0}),/data-instrument="clock"|mnema-timeless-condition/);
 assert.doesNotMatch(timelessHeader({}),/mnema-timeless-weather/);
 assert.match(timelessHeader({weather:'<script>'}),/&lt;script&gt;/);
});
test('only History and Journeys are visible; old Memory selection collapses without changing stored facts',()=>{
 const value={facts:[{type:'knowledge',title:'Private fact',detail:'Still available internally',at:1}]};
 const before=JSON.stringify(value);
 const html=timelessSectionsHtml(value);
 assert.equal(JSON.stringify(value),before);
 assert.doesNotMatch(html,/Private fact|data-timeless-tab="ledger"|data-timeless-panel="ledger"/);
 assert.equal((html.match(/data-timeless-tab=/g)||[]).length,2);
 assert.equal((html.match(/data-timeless-panel="[^"]+" hidden/g)||[]).length,2);
 const keys=['context','journal'];
 const buttons=keys.map(key=>({dataset:{timelessTab:key},setAttribute(k,v){this[k]=v;},addEventListener(_,fn){this.click=fn;}}));
 const panels=keys.map(key=>({dataset:{timelessPanel:key},hidden:true}));
 const root={dataset:{timelessView:''},querySelectorAll:s=>s.includes('tab')?buttons:panels};
 const block={querySelector:()=>root};
 selectTimelessTab(root,'journal');
 assert.deepEqual(panels.map(p=>p.hidden),[true,false]);
 mountTimelessTabs(block,{querySelector:()=>({dataset:{timelessView:'journal'}})});
 assert.deepEqual(panels.map(p=>p.hidden),[true,false]);
 buttons[1].click();
 assert.ok(panels.every(p=>p.hidden));
 mountTimelessTabs(block,{querySelector:()=>({dataset:{timelessView:'ledger'}})});
 assert.equal(root.dataset.timelessView,'');
 assert.ok(panels.every(p=>p.hidden));
});
test('Timeless instruments are capped at 15px and the mobile layout remains a fluid inscription',async()=>{
 const css=await readFile(new URL('../style.css',import.meta.url),'utf8');
 assert.match(css,/\.mnema-timeless-instrument\s*\{[^}]*width:15px!important; height:15px!important;/);
 assert.match(css,/\.mnema-timeless-climate-copy\s*\{[^}]*display:grid/);
 assert.match(css,/@container mnemaib \(max-width: 340px\)[\s\S]*?--timeless-seal-size:54px/);
});
test('Timeless uses the paged secret dossier and a collapsed character behavior disclosure',async()=>{
 const infoblock=await readFile(new URL('../modules/infoblock.js',import.meta.url),'utf8');
 const css=await readFile(new URL('../style.css',import.meta.url),'utf8');
 assert.match(infoblock,/secretsSection\(state, peek, observatory \|\| timeless\)/);
 assert.match(infoblock,/timeless \? `<details class="mnema-timeless-behavior" data-mnema-details="relationship-behavior">/);
 assert.match(css,/\[data-ib-theme="timeless"\] \.mnema-ib-secret-pages > li\[hidden\] \{ display:none!important; \}/);
 assert.match(css,/\.mnema-timeless-behavior:not\(\[open\]\) > \.mnema-timeless-behavior-copy \{ display:none!important; \}/);
});
test('the date is flanked by balanced rules and the location and instruments are centered',async()=>{
 const html=timelessHeader({date:'1998-01-05',location:'London',clock:'13:01',weather:'Overcast',temperature:-1},true);
 assert.match(html,/mnema-timeless-line-start" aria-hidden="true"><\/span><span class="mnema-timeless-date-copy">[\s\S]*?<\/span><span class="mnema-timeless-line" aria-hidden="true"><\/span>/);
 const css=await readFile(new URL('../style.css',import.meta.url),'utf8');
 assert.match(css,/\.mnema-timeless-dateline\s*\{[^}]*justify-content:center;[^}]*min-height:var\(--timeless-date-band\)/);
 assert.doesNotMatch(css,/\.mnema-timeless-impression::before/);
 assert.match(css,/\.mnema-timeless-line::before\s*\{[^}]*border-block:1px solid var\(--timeless-wax\)/);
 assert.match(css,/\.mnema-timeless-line-start::before\s*\{[^}]*inset-inline-start:calc\(0px - var\(--timeless-seal-size\) - var\(--timeless-head-gap\)\)/);
 assert.match(css,/\.mnema-timeless-local\s*\{[^}]*text-align:center;/);
 assert.match(css,/\.mnema-timeless-weather\s*\{[^}]*width:fit-content;[^}]*justify-self:center;/);
});

test('clock and standalone cloud share the same 18-unit optical bounds and uniform stroke',()=>{
 const html=timelessHeader({clock:'13:01',weather:'Overcast',temperature:-1});
 const icons=[...html.matchAll(/<svg class="mnema-timeless-instrument"[^>]*>.*?<\/svg>/g)].map(m=>m[0]);
 assert.equal(icons.length,2);
 for (const svg of icons) assert.match(svg,/width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"/);
 assert.match(icons[0],/<circle cx="12" cy="12" r="9"\/>/);
 assert.match(icons[1],/M3 11.5[\s\S]*11.8 3[\s\S]*M7.1 21[\s\S]*21 17[\s\S]*16.9 21Z/);
});
test('the seal moves within the left engraved rule, without moving the date or overflowing narrow screens',async()=>{
 const css=await readFile(new URL('../style.css',import.meta.url),'utf8');
 assert.match(css,/--timeless-seal-shift:clamp\(0px, calc\(66cqi - 161\.7px\), calc\(\.9 \* var\(--timeless-seal-size\)\)\)/);
 assert.match(css,/\.mnema-timeless-impression\s*\{[^}]*transform:translateX\(var\(--timeless-seal-shift\)\) scale\(var\(--timeless-seal-scale\)\); transform-origin:center/);
 assert.match(css,/--timeless-seal-scale:1\.2;/);
 assert.match(css,/\.mnema-timeless-local\s*\{[^}]*padding-inline:var\(--timeless-seal-clearance\)/);
});
