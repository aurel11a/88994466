import { escapeHtml } from './utils.js';
import { t, isRussianUi } from './i18n.js';
import { normalizeTimeless, temporalDate } from './timeless.js';

const e = escapeHtml;
function dateParts(value) {
    const iso=temporalDate(value);
    if (!iso) return {day:'',year:''};
    const date=new Date(iso+'T00:00:00Z');
    return {day:date.toLocaleDateString(isRussianUi()?'ru-RU':'en-GB',{day:'numeric',month:'long',timeZone:'UTC'}),year:iso.slice(0,4)};
}
const fullDate = value => {const d=dateParts(value);return [d.day,d.year].filter(Boolean).join(' ');};
const stamp = value => [fullDate(value?.date),value?.clock,value?.place].filter(Boolean).join(' · ');
const sealArt = '<span class="mnema-timeless-wax" aria-hidden="true"></span>';
export function timelessSample() {
    return '<span class="mnema-timeless-sample-copy"><b>23 June</b><small>1784</small><i></i></span>'+sealArt;
}
export function timelessHeader(scene, live = false) {
    const time=normalizeTimeless(scene.timeless);
    const date=dateParts(time.current.date||scene.date);
    const place=time.current.place||scene.location;
    const clock=time.current.clock||scene.clock;
    const weather=[scene.weather,Number.isFinite(scene.temperature)?scene.temperature+'°':''].filter(Boolean).join(' · ');
    const origin=stamp(time.origin);
    const era=time.context.era;
    // The seal is a real translucent asset; no image contains story text.
    const seal = live ? '<button type="button" class="mnema-timeless-seal" data-timeless-seal title="'+e(t('Журнал путешествий'))+'" aria-label="'+e(t('Журнал путешествий'))+'">'+sealArt+'</button>' : '<span class="mnema-timeless-seal">'+sealArt+'</span>';
    return '<div class="mnema-ib-head mnema-timeless-head"><div class="mnema-timeless-inscription">'+
        '<div class="mnema-timeless-dateline">'+(date.day?'<span class="mnema-timeless-day">'+e(date.day)+'</span><span class="mnema-timeless-year">'+e(date.year)+'</span>':'<span class="mnema-timeless-day">'+e(t('Дата не задана'))+'</span>')+'<span class="mnema-timeless-line" aria-hidden="true"></span></div>'+
        (place?'<div class="mnema-timeless-local" data-mnema-story-text>'+e(place)+'</div>':'')+
        (clock||weather?'<div class="mnema-timeless-weather">'+(clock?'<time>'+e(clock)+'</time>':'')+(weather?'<span data-mnema-story-text>'+e(weather)+'</span>':'')+'</div>':'')+
        (origin||era?'<div class="mnema-timeless-meta">'+(origin?'<span><em>'+e(t('Исходное время'))+':</em> <span data-mnema-story-text>'+e(origin)+'</span></span>':'')+(era?'<span data-mnema-story-text>'+e(era)+'</span>':'')+'</div>':'')+
        (time.returnAt?'<small class="mnema-timeless-return">'+e(t('Возвращение'))+': <span data-mnema-story-text>'+e(time.returnAt)+'</span></small>':'')+
        '</div>'+seal+'</div>';
}
const labels={era:'Эпоха',setting:'Общество',etiquette:'Этикет',fashion:'Одежда',language:'Язык',dailyLife:'Быт',technology:'Технологии',politics:'Исторический фон',currency:'Валюта'};
const types={controlled:'Контролируемый переход',uncontrolled:'Неконтролируемый переход',return:'Возвращение',jump:'Переход'};
const factTypes={knowledge:'Знания',identity:'Личность',object:'Предмет',paradox:'Парадокс',secret:'Тайна'};
function journalEntry(j) {
    return '<li><div class="mnema-timeless-jump-date"><span>'+e(stamp(j.to)||t('Дата не задана'))+'</span><small>'+e(t(types[j.type]))+'</small></div>'+
        (stamp(j.from)?'<span class="mnema-timeless-from">'+e(t('Исходное время'))+': '+e(stamp(j.from))+'</span>':'')+
        (j.note?'<p data-mnema-story-text>'+e(j.note)+'</p>':'')+'</li>';
}
function ledgerEntry(f) {
    return '<li><div class="mnema-timeless-jump-date"><span data-mnema-story-text>'+e(f.title)+'</span><small>'+e(t(factTypes[f.type]))+(f.status==='resolved'?' · '+e(t('Разрешено')):'')+'</small></div>'+
        (f.date?'<span class="mnema-timeless-from">'+e(fullDate(f.date))+'</span>':'')+
        (f.detail?'<p data-mnema-story-text>'+e(f.detail)+'</p>':'')+
        (f.knownBy?'<small>'+e(t('Знают'))+': <span data-mnema-story-text>'+e(f.knownBy)+'</span></small>':'')+
        (f.hiddenFrom?'<small>'+e(t('Скрыт от'))+': <span data-mnema-story-text>'+e(f.hiddenFrom)+'</span></small>':'')+'</li>';
}
export function timelessSectionsHtml(value) {
    const time=normalizeTimeless(value);
    const empty=label=>'<p class="mnema-timeless-empty">'+e(t(label))+'</p>';
    const info=Object.entries(time.context).filter(([k,v])=>labels[k]&&v);
    const tabs=[
        ['context','Исторический контекст',info.length?'<p class="mnema-timeless-hint">'+e(t('Справка от модели, не проверенный источник и не знания персонажей.'))+'</p><dl>'+info.map(([k,v])=>'<dt>'+e(t(labels[k]))+'</dt><dd data-mnema-story-text>'+e(v)+'</dd>').join('')+'</dl>':empty('Исторический контекст появится после анализа.')],
        ['journal','Журнал путешествий',time.jumps.length?'<ol class="mnema-timeless-journal">'+time.jumps.slice().reverse().map(journalEntry).join('')+'</ol>':empty('Переходов пока нет.')],
        ['ledger','Память путешественников',time.facts.length?'<ul class="mnema-timeless-journal">'+time.facts.slice().reverse().map(ledgerEntry).join('')+'</ul>':empty('Темпоральных записей пока нет.')],
    ];
    const short={context:'История',journal:'Переходы',ledger:'Память'};
    return '<section class="mnema-ib-section mnema-timeless-sections" data-timeless-view=""><div class="mnema-timeless-tabs" role="group" aria-label="'+e(t('Журнал путешествий'))+'">'+
        tabs.map(([key,label])=>'<button type="button" class="mnema-timeless-tab" data-timeless-tab="'+key+'" title="'+e(t(label))+'" aria-label="'+e(t(label))+'" aria-expanded="false">'+e(t(short[key]))+'</button>').join('')+'</div>'+
        tabs.map(([key,,body])=>'<div class="mnema-timeless-panel" data-timeless-panel="'+key+'" hidden>'+body+'</div>').join('')+'</section>';
}
export function selectTimelessTab(root,key) {
    if (!root) return;
    const valid=['context','journal','ledger'].includes(key)?key:'';
    root.dataset.timelessView=valid;
    root.querySelectorAll('[data-timeless-tab]').forEach(button=>button.setAttribute('aria-expanded',String(button.dataset.timelessTab===valid)));
    root.querySelectorAll('[data-timeless-panel]').forEach(panel=>panel.hidden=panel.dataset.timelessPanel!==valid);
}
export function mountTimelessTabs(block, previous) {
    const root=block.querySelector('[data-timeless-view]');
    if (!root) return;
    selectTimelessTab(root,previous?.querySelector('[data-timeless-view]')?.dataset.timelessView);
    root.querySelectorAll('[data-timeless-tab]').forEach(button=>button.addEventListener('click',()=>{
        const key=button.dataset.timelessTab;
        selectTimelessTab(root,root.dataset.timelessView===key?'':key);
    }));
}
