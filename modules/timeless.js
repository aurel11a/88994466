// Timeless is an opt-in view and memory mode. Narrative order is message order,
// never the civil calendar. All temporal data belongs to the individual chat.
export const timelessActive = settings => settings?.enabled !== false && Boolean(settings?.infoblock) && settings.infoblockTheme === 'timeless';
const str = (v, max = 240) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const index = v => Number.isInteger(v) && v >= 0 ? v : null;
export function temporalDate(v) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '') || String(v).startsWith('0000-')) return '';
    const d = new Date(v + 'T00:00:00Z');
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : '';
}
const clock = v => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v || '') ? v : '';
const kind = v => ['controlled','uncontrolled','return','jump'].includes(v) ? v : '';
const mode = v => ['native','away'].includes(v) ? v : '';
const fields = ['era','setting','etiquette','fashion','language','dailyLife','technology','politics','currency'];
function context(v) {
    return Object.fromEntries(fields.flatMap(k => str(v?.[k], 320) ? [[k,str(v[k],320)]] : []));
}
function stamp(v) {
    return { date: temporalDate(v?.date), clock: clock(v?.clock), place: str(v?.place,120) };
}
function entry(v) {
    const at = index(v?.at);
    const type = kind(v?.type);
    if (at === null || !type) return null;
    return { at, type, from: stamp(v.from), to: stamp(v.to), note: str(v.note,300) };
}
function fact(v) {
    const at = index(v?.at), title = str(v?.title,120);
    if (at === null || !title) return null;
    return { at, title, type: ['knowledge','identity','object','paradox','secret'].includes(v.type) ? v.type : 'knowledge',
        date: temporalDate(v.date), knownBy: str(v.knownBy,200), hiddenFrom: str(v.hiddenFrom,200), detail: str(v.detail,400),
        status: v.status === 'resolved' ? 'resolved' : 'active' };
}
export function normalizeTimeless(v) {
    const list = (items, parse) => (Array.isArray(items) ? items : []).map(parse).filter(Boolean).sort((a,b)=>a.at-b.at);
    const jumps = new Map(list(v?.jumps,entry).map(j=>[j.at,j]));
    return { at: index(v?.at), liveAt: index(v?.liveAt), origin: stamp(v?.origin), current: stamp(v?.current), mode: mode(v?.mode),
        returnAt: str(v?.returnAt,120), context: context(v?.context), contextAt: index(v?.contextAt),
        jumps: [...jumps.values()], facts: list(v?.facts,fact) };
}
const patchStamp = (old, next) => Object.fromEntries(Object.keys(old).map(k=>[k,next[k] || old[k]]));
export function temporalHeaderView(value) {
    const t=normalizeTimeless(value);
    return {origin:t.origin,current:t.current,mode:t.mode,returnAt:t.returnAt,context:{era:t.context.era||''}};
}
export function temporalView(value) {
    const t = normalizeTimeless(value);
    return { origin:t.origin, current:t.current, mode:t.mode, returnAt:t.returnAt, context:t.context,
        jumps:t.jumps.slice(-6), facts:[...t.facts.filter(f=>f.status==='resolved').slice(-2),...t.facts.filter(f=>f.status!=='resolved').slice(-12)] };
}
// The explicit tag is the live source. Never manufacture a trip from a date
// correction, flashback, letter, future plan or ordinary calendar progression.
export function applyTimelessScene(state, scene, at, before = {}) {
    if (index(at) === null) return false;
    const t = normalizeTimeless(state.timeless);
    const old = JSON.stringify(t);
    if (t.at !== null && at < t.at) return false;
    const previous = patchStamp(stamp(before), t.current);
    const next = stamp({date:scene.date,clock:scene.clock,place:scene.location});
    const type = kind(scene.jump);
    if (type && !t.jumps.some(j=>j.at===at)) {
        t.jumps.push({at,type,from:previous,to:next,note:''});
        t.context = {}; t.contextAt = null; t.returnAt = '';
        if (!t.origin.date && type !== 'return') t.origin = previous;
        t.mode = type === 'return' ? 'native' : 'away';
        // Never carry the previous century's local date/clock/place over a jump.
        t.current = next;
    } else {
        if (next.date && previous.date && next.date.slice(0,4)!==previous.date.slice(0,4)) { t.context={}; t.contextAt=null; }
        t.current = patchStamp(previous,next);
    }
    if (!t.mode && t.current.date) t.mode = 'native';
    if (t.mode === 'native' && t.current.date) t.origin = patchStamp(t.origin,t.current);
    t.origin = patchStamp(t.origin,stamp({date:scene.originDate,clock:scene.originClock}));
    if (scene.returnAt) t.returnAt = str(scene.returnAt,120);
    if (scene.era) t.context.era = str(scene.era,320);
    if (t.current.date || t.origin.date || type) t.at = at;
    if (next.date || type) t.liveAt=at;
    state.timeless = normalizeTimeless(t);
    return JSON.stringify(state.timeless) !== old;
}
export const TIMELESS_SCHEMA = {
    current: {date:'YYYY-MM-DD',clock:'HH:MM',place:'Current scene place'},
    origin: {date:'YYYY-MM-DD',clock:'HH:MM',place:'Native timeline place'},
    mode:'native or away', return_at:'Explicit scheduled return, local time or date/time',
    context: {era:'Historical era',setting:'Place and society',etiquette:'Social rules',fashion:'Clothing',language:'Speech',dailyLife:'Daily life',technology:'Available technology',politics:'Historical background',currency:'Money'},
    jumps:[{at:0,type:'controlled, uncontrolled, return or jump',from:{date:'YYYY-MM-DD',clock:'HH:MM',place:'Departure'},to:{date:'YYYY-MM-DD',clock:'HH:MM',place:'Arrival'},note:'What happened'}],
    facts:[{at:0,type:'knowledge, identity, object, paradox or secret',title:'Stable title',date:'YYYY-MM-DD',knownBy:'Who and which version of them actually knows',hiddenFrom:'Who or which earlier self does not know',detail:'Established fact or unresolved uncertainty',status:'active or resolved'}],
};
export const TIMELESS_RULES = 'Timeless: preserve lived narrative order by message index, even when civil dates move backwards. Native/origin date and destination date are different clocks. Freeze the origin while away except when explicitly established otherwise; update it on actual return. Record every actual time jump in supplied messages (not a flashback, historical reference, plan, imagined event or ordinary date advance), using its exact message index and explicit type. A jump with an unknown date is still a jump; omit unknown dates. Current is the last actual scene, not the latest civil date. Record the scheduled return only when established. For contextual historical guidance, give brief plausible details specific to current place and era, distinguish uncertain estimates and fictional world details; never treat guidance as established story events or character knowledge. Track only meaningful temporal discoveries, identities, objects, unresolved paradoxes and secrets; specify exactly which person/version experienced them, who knows, who does not, and at which civil date. An earlier version of a person does not automatically know what their later self learned. Preserve all known facts and resolved statuses; never infer a trip, paradox, or revelation just because a date changed. Return sparse updates; do not copy schema example values.';
export function applyTimelessUpdate(state, update, indices, last) {
    if (!update || typeof update !== 'object' || index(last) === null) return false;
    const t = normalizeTimeless(state.timeless), old = JSON.stringify(t);
    const allowed = new Set(indices || []);
    const inserted=new Set();
    for (const raw of Array.isArray(update.jumps) ? update.jumps : []) {
        const j = entry(raw);
        if (!j || !allowed.has(j.at)) continue;
        const existing = t.jumps.find(v=>v.at===j.at);
        if (existing) { existing.from=patchStamp(existing.from,j.from); existing.to=patchStamp(existing.to,j.to); existing.note=j.note||existing.note; }
        else {t.jumps.push(j);inserted.add(j.at);}
    }
    t.jumps.sort((a,b)=>a.at-b.at);
    for (const raw of Array.isArray(update.facts) ? update.facts : []) {
        const f = fact(raw);
        if (!f || !allowed.has(f.at)) continue;
        const i=t.facts.findIndex(v=>v.title.toLowerCase()===f.title.toLowerCase() && v.type===f.type && v.date===f.date);
        if (i<0) t.facts.push(f);
        else if (t.facts[i].at<=f.at) t.facts[i]={...t.facts[i],...Object.fromEntries(Object.entries(f).filter(([,v])=>v!==''))};
    }
    if (t.at===null || last>=t.at) {
        const recent=t.jumps.at(-1), newJump=recent && (t.at===null || recent.at>t.at || (inserted.has(recent.at) && recent.at>=t.at));
        if (newJump) {
            t.current=recent.to; t.context={}; t.contextAt=null; t.returnAt='';
            if (!t.origin.date && recent.type!=='return') t.origin=recent.from;
            t.mode=recent.type==='return'?'native':'away';
        }
        const candidate=stamp(update.current);
        const liveWins=last===t.liveAt && !newJump;
        const conflict=liveWins && candidate.date && t.current.date && candidate.date!==t.current.date;
        if (!liveWins && candidate.date && t.current.date && candidate.date.slice(0,4)!==t.current.date.slice(0,4)) { t.context={}; t.contextAt=null; }
        t.current=liveWins ? patchStamp(candidate,t.current) : patchStamp(t.current,candidate);
        t.origin=patchStamp(t.origin,stamp(update.origin));
        t.mode=(liveWins?t.mode:mode(update.mode))||t.mode||(t.current.date?'native':'');
        if (t.mode==='native' && t.current.date) t.origin=patchStamp(t.origin,t.current);
        if (str(update.return_at)) t.returnAt=str(update.return_at,120);
        const info=context(update.context);
        if (!conflict && Object.keys(info).length) { t.context={...t.context,...info}; t.contextAt=last; }
        t.at=last;
    }
    state.timeless=normalizeTimeless(t);
    return JSON.stringify(state.timeless)!==old;
}
export function shiftTimeless(value, map) {
    const t=normalizeTimeless(value);
    t.at=t.at===null?null:map(t.at);
    t.contextAt=t.contextAt===null?null:map(t.contextAt);
    t.liveAt=t.liveAt===null?null:map(t.liveAt);
    t.jumps=t.jumps.flatMap(j=>{const at=map(j.at);return index(at)===null?[]:[{...j,at}];});
    t.facts=t.facts.flatMap(f=>{const at=map(f.at);return index(at)===null?[]:[{...f,at}];});
    return normalizeTimeless(t);
}
export function pruneTimeless(value, length) {
    const t=normalizeTimeless(value);
    if (t.at!==null && t.at>=length) {
        const past=t.jumps.filter(j=>j.at<length);
        const last=past.at(-1);
        t.current=last?.to||stamp(null);
        t.mode=last?(last.type==='return'?'native':'away'):'';
        t.origin=last?(past.find(j=>j.type!=='return')?.from||stamp(null)):stamp(null);
        t.returnAt=''; t.at=last?.at??null;
    }
    if (t.contextAt!==null && t.contextAt>=length) {t.context={};t.contextAt=null;}
    return shiftTimeless(t,i=>i<length?i:null);
}
export function timelessMemoryLines(value) {
    const t=temporalView(value), format=s=>[s.date,s.clock,s.place].filter(Boolean).join(' ');
    const lines=[];
    if (format(t.origin)) lines.push('Native timeline: '+format(t.origin));
    if (format(t.current)) lines.push('Current destination: '+format(t.current));
    if (t.mode) lines.push('Temporal status: '+t.mode);
    if (t.returnAt) lines.push('Scheduled return (as established): '+t.returnAt);
    if (t.jumps.length) lines.push('Recent jumps in experienced order: '+t.jumps.map(j=>[j.type,format(j.from)+' → '+format(j.to),j.note].filter(Boolean).join(' ')).join(' | '));
    if (Object.keys(t.context).length) lines.push('Model-estimated historical context, not character knowledge: '+Object.entries(t.context).map(([k,v])=>k+': '+v).join('; '));
    if (t.facts.length) lines.push('Temporal ledger, keep knowledge version-specific: '+t.facts.slice(-8).map(f=>[f.title,f.status==='resolved'?'resolved':'',f.date,f.detail.slice(0,220),f.knownBy&&'known by '+f.knownBy,f.hiddenFrom&&'hidden from '+f.hiddenFrom].filter(Boolean).join(' — ')).join(' | '));
    return lines;
}
