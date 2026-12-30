import { escapeHtml } from './utils.js';
import { t, isRussianUi } from './i18n.js';
import { normalizeTimeless, temporalDate } from './timeless.js';
import { clockAngles } from './observatory-art.js';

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
// Tiny outline instruments follow the stored scene rather than the system clock.
const instrument = (kind, body) => '<svg class="mnema-timeless-instrument" data-instrument="'+kind+'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'+body+'</svg>';
function clockIcon(clock) {
    const angles=clockAngles(clock);
    return instrument('clock','<circle cx="12" cy="12" r="9"/><path d="M12 5v1 M19 12h-1 M12 19v-1 M5 12h1"/>'+
        (angles?'<path d="M12 12V7.5" transform="rotate('+angles.hour+' 12 12)"/><path d="M12 12V5.8" transform="rotate('+angles.minute+' 12 12)"/><circle cx="12" cy="12" r=".7" fill="currentColor"/>':''));
}
// The standalone cloud fills the same 18×18 optical bounds as the clock
// (x/y 3–21). Precipitation uses a separate shorter cloud to leave room below.
const cloud = '<path d="M3 11.5C3 9.3 4.7 7.6 6.8 7.4C7.2 4.8 9.2 3 11.8 3C14.3 3 16.5 4.7 17 7.2M7.1 21C4.8 21 3 19.2 3 17C3 14.5 4.9 12.7 7.3 12.7C7.9 9.6 10.1 7.7 13 7.7C16 7.7 18.2 9.9 18.4 12.8C20.1 13.4 21 14.9 21 17C21 19.2 19.2 21 16.9 21Z"/>';
const precipCloud = '<path d="M6.5 15.5C4.4 15.5 3 13.8 3 11.6s1.5-4 3.7-4.2C7.3 4.8 9.5 3 12.2 3c2.9 0 5.3 2 5.8 4.7a4 4 0 0 1-1 7.8Z"/>';
const weatherArt = {
    cloud, rain:precipCloud+'<path d="m8 18-1 3m5-3-1 3m5-3-1 3"/>',
    snow:precipCloud+'<path d="M7 18.5h2m4 0h2m-5 2.5h2"/>',
    storm:precipCloud+'<path d="m12 15.5-2 3.5h3l-2 2"/>',
    fog:'<path d="M3 5h15M6 12h15M3 19h15"/>',
    wind:'<path d="M3 8h13a3 3 0 1 0-3-3M3 12h17M3 16h10a3 3 0 1 1-3 3"/>',
    sun:'<circle cx="12" cy="12" r="4.3"/><path d="M12 3v2m0 14v2M3 12h2m14 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>',
    moon:'<path d="M20 15a9 9 0 1 1-11-11 8 8 0 0 0 11 11Z"/>',
    temperature:'<path d="M10 15V5a2 2 0 0 1 4 0v10a4 4 0 1 1-4 0Zm2-6v8"/>',
};
function weatherIcon(description, clock) {
    const weather=description.toLowerCase();
    const night=/night|moon|ноч|лун/u.test(weather)||((clockAngles(clock)!==null)&&(+clock.split(':')[0]<6||+clock.split(':')[0]>=20));
    const kind=/thunder|lightning|гроза|грозов|молни/u.test(weather)?'storm':
        /snow|sleet|blizzard|снег|снеж|метел/u.test(weather)?'snow':
        /rain|drizzle|shower|дожд|ливен|морос/u.test(weather)?'rain':
        /fog|mist|haze|туман|дымк/u.test(weather)?'fog':
        /cloud|overcast|облач|пасмур|тучи/u.test(weather)?'cloud':
        /wind|breez|ветер|ветрен/u.test(weather)?'wind':
        /sunny|sunshine|солн|солнеч/u.test(weather)?'sun':
        /clear|ясн|moon|night|лун|ноч/u.test(weather)?(night?'moon':'sun'):'temperature';
    return instrument(kind,weatherArt[kind]);
}
function sceneReadings(scene, clock) {
    const condition=String(scene.weather||'').trim();
    const temperature=Number.isFinite(scene.temperature)?String(scene.temperature).replace(/^-/, '−')+'°':'';
    const climate=condition||temperature;
    if (!clock&&!climate) return '';
    return '<div class="mnema-timeless-weather">'+
        (clock?'<span class="mnema-timeless-clock-reading">'+clockIcon(clock)+'<time>'+e(clock)+'</time></span>':'')+
        (climate?'<span class="mnema-timeless-climate">'+weatherIcon(condition,clock)+'<span class="mnema-timeless-climate-copy">'+
            (temperature?'<span class="mnema-timeless-temperature">'+e(temperature)+'</span>':'')+
            (condition?'<span class="mnema-timeless-condition" data-mnema-story-text>'+e(condition)+'</span>':'')+
            '</span></span>':'')+'</div>';
}
export function timelessSample() {
    return sealArt+'<span class="mnema-timeless-sample-copy"><b>23 June</b><small>1784</small><i></i></span>';
}
export function timelessHeader(scene, live = false) {
    const time=normalizeTimeless(scene.timeless);
    const date=dateParts(time.current.date||scene.date);
    const place=time.current.place||scene.location;
    const clock=time.current.clock||scene.clock;
    const origin=stamp(time.origin);
    const era=time.context.era;
    // The seal is a real translucent asset; no image contains story text.
    const seal = live ? '<button type="button" class="mnema-timeless-seal" data-timeless-seal title="'+e(t('Журнал путешествий'))+'" aria-label="'+e(t('Журнал путешествий'))+'">'+sealArt+'</button>' : '<span class="mnema-timeless-seal">'+sealArt+'</span>';
    return '<div class="mnema-ib-head mnema-timeless-head"><div class="mnema-timeless-impression">'+seal+'</div><div class="mnema-timeless-inscription">'+
        '<div class="mnema-timeless-dateline"><span class="mnema-timeless-line mnema-timeless-line-start" aria-hidden="true"></span><span class="mnema-timeless-date-copy"><span class="mnema-timeless-flourish" aria-hidden="true">✣</span>'+(date.day?'<span class="mnema-timeless-day">'+e(date.day)+'</span><span class="mnema-timeless-year">'+e(date.year)+'</span>':'<span class="mnema-timeless-day">'+e(t('Дата не задана'))+'</span>')+'</span><span class="mnema-timeless-line" aria-hidden="true"></span></div>'+
        (place?'<div class="mnema-timeless-local" data-mnema-story-text>'+e(place)+'</div>':'')+
        sceneReadings(scene,clock)+
        (origin||era?'<div class="mnema-timeless-meta">'+(origin?'<span><em>'+e(t('Исходное время'))+':</em> <span data-mnema-story-text>'+e(origin)+'</span></span>':'')+(era?'<span data-mnema-story-text>'+e(era)+'</span>':'')+'</div>':'')+
        (time.returnAt?'<small class="mnema-timeless-return">'+e(t('Возвращение'))+': <span data-mnema-story-text>'+e(time.returnAt)+'</span></small>':'')+
        '</div></div>';
}
const labels={era:'Эпоха',setting:'Общество',etiquette:'Этикет',fashion:'Одежда',language:'Язык',dailyLife:'Быт',technology:'Технологии',politics:'Исторический фон',currency:'Валюта'};
const types={controlled:'Контролируемый переход',uncontrolled:'Неконтролируемый переход',return:'Возвращение',jump:'Переход'};
function journalEntry(j) {
    return '<li><div class="mnema-timeless-jump-date"><span>'+e(stamp(j.to)||t('Дата не задана'))+'</span><small>'+e(t(types[j.type]))+'</small></div>'+
        (stamp(j.from)?'<span class="mnema-timeless-from">'+e(t('Исходное время'))+': '+e(stamp(j.from))+'</span>':'')+
        (j.note?'<p data-mnema-story-text>'+e(j.note)+'</p>':'')+'</li>';
}
export function timelessSectionsHtml(value) {
    const time=normalizeTimeless(value);
    const empty=label=>'<p class="mnema-timeless-empty">'+e(t(label))+'</p>';
    const info=Object.entries(time.context).filter(([k,v])=>labels[k]&&v);
    const tabs=[
        ['context','Исторический контекст',info.length?'<p class="mnema-timeless-hint">'+e(t('Справка от модели, не проверенный источник и не знания персонажей.'))+'</p><dl>'+info.map(([k,v])=>'<dt>'+e(t(labels[k]))+'</dt><dd data-mnema-story-text>'+e(v)+'</dd>').join('')+'</dl>':empty('Исторический контекст появится после анализа.')],
        ['journal','Журнал путешествий',time.jumps.length?'<ol class="mnema-timeless-journal">'+time.jumps.slice().reverse().map(journalEntry).join('')+'</ol>':empty('Переходов пока нет.')],
    ];
    const short={context:'История',journal:'Переходы'};
    return '<section class="mnema-ib-section mnema-timeless-sections" data-timeless-view=""><div class="mnema-timeless-tabs" role="group" aria-label="'+e(t('Журнал путешествий'))+'">'+
        tabs.map(([key,label])=>'<button type="button" class="mnema-timeless-tab" data-timeless-tab="'+key+'" title="'+e(t(label))+'" aria-label="'+e(t(label))+'" aria-expanded="false">'+e(t(short[key]))+'</button>').join('')+'</div>'+
        tabs.map(([key,,body])=>'<div class="mnema-timeless-panel" data-timeless-panel="'+key+'" hidden>'+body+'</div>').join('')+'</section>';
}
export function selectTimelessTab(root,key) {
    if (!root) return;
    const valid=['context','journal'].includes(key)?key:'';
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
