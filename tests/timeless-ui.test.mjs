import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
// Load the actual renderer without needing a running SillyTavern host.
const source=await readFile(new URL('../modules/timeless-ui.js',import.meta.url),'utf8');
const code=source.replace("import { escapeHtml } from './utils.js';","const escapeHtml=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('\"','&quot;');").replace("import { t, isRussianUi } from './i18n.js';","const t=s=>s;const isRussianUi=()=>false;").replace("'./timeless.js'",JSON.stringify(new URL('../modules/timeless.js',import.meta.url).href));
const {timelessHeader,timelessSectionsHtml,selectTimelessTab,mountTimelessTabs}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
test('header separates long location from weather and keeps the seal accessible',()=>{
 const html=timelessHeader({date:'1998-01-05',location:'Flitwick’s office, third floor, Hogwarts',clock:'13:01',weather:'Overcast winter cloud',temperature:-1},true);
 assert.match(html,/mnema-timeless-local[^>]*>Flitwick’s office, third floor, Hogwarts<\/div>/);
 assert.match(html,/mnema-timeless-weather[^>]*><time>13:01<\/time>/);
 assert.match(html,/data-timeless-seal/);
});
test('compact tabs hide all panels initially; active tab survives a redraw',()=>{
 const html=timelessSectionsHtml(null);
 assert.equal((html.match(/data-timeless-tab=/g)||[]).length,3);
 assert.equal((html.match(/data-timeless-panel="[^"]+" hidden/g)||[]).length,3);
 const keys=['context','journal','ledger'];
 const buttons=keys.map(key=>({dataset:{timelessTab:key},setAttribute(k,v){this[k]=v;},addEventListener(_,fn){this.click=fn;}}));
 const panels=keys.map(key=>({dataset:{timelessPanel:key},hidden:true}));
 const root={dataset:{timelessView:''},querySelectorAll:s=>s.includes('tab')?buttons:panels};
 const block={querySelector:()=>root};
 selectTimelessTab(root,'journal');
 assert.deepEqual(panels.map(p=>p.hidden),[true,false,true]);
 const previous={querySelector:()=>({dataset:{timelessView:'ledger'}})};
 mountTimelessTabs(block,previous);
 assert.deepEqual(panels.map(p=>p.hidden),[true,true,false]);
 buttons[2].click();
 assert.ok(panels.every(p=>p.hidden));
});
test('Timeless uses the paged secret dossier and a collapsed character behavior disclosure',async()=>{
 const infoblock=await readFile(new URL('../modules/infoblock.js',import.meta.url),'utf8');
 const css=await readFile(new URL('../style.css',import.meta.url),'utf8');
 assert.match(infoblock,/secretsSection\(state, peek, observatory \|\| timeless\)/);
 assert.match(infoblock,/timeless \? `<details class="mnema-timeless-behavior" data-mnema-details="relationship-behavior">/);
 assert.match(css,/\[data-ib-theme="timeless"\] \.mnema-ib-secret-pages > li\[hidden\] \{ display:none!important; \}/);
 assert.match(css,/\.mnema-timeless-behavior:not\(\[open\]\) > \.mnema-timeless-behavior-copy \{ display:none!important; \}/);
});
