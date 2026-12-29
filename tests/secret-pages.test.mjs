import test from 'node:test';
import assert from 'node:assert/strict';
import { clampSecretPage, secretPageIndex, secretSwipeDirection, setSecretPage, mountSecretCarousels } from '../modules/secret-pages.js';

test('pagination clamps independently and recognizes horizontal swipes only', () => {
    assert.equal(clampSecretPage(-3,4),0);
    assert.equal(clampSecretPage(8,4),3);
    assert.equal(clampSecretPage(NaN,4),0);
    assert.equal(secretSwipeDirection(-80,10),1);
    assert.equal(secretSwipeDirection(80,10),-1);
    assert.equal(secretSwipeDirection(-70,80),0);
    assert.equal(secretSwipeDirection(-10,1),0);
});
test('selection follows identity after reordering and falls back when hidden', () => {
    assert.equal(secretPageIndex(['a','c','b'],'b'),2);
    assert.equal(secretPageIndex(['a','c'],'b'),0);
    assert.equal(secretPageIndex([],undefined),0);
});
function mockCarousel(owner, keys) {
    const pages = keys.map(key => ({ dataset:{secretPage:key},hidden:false,detail:{open:false},querySelector(){return this.detail;} }));
    const count = {textContent:''};
    const nav = [-1,1].map(n => ({dataset:{secretNav:String(n)},disabled:false,addEventListener(type,fn){this[type]=fn;}}));
    const viewport = {addEventListener(type,fn){this[type]=fn;}};
    return {
        dataset:{secretCarousel:owner,secretIndex:'0'}, pages, count, nav, viewport,
        querySelectorAll(selector){return selector==='[data-secret-page]' ? pages : selector==='[data-secret-nav]' ? nav : [];},
        querySelector(selector){return selector==='[data-secret-page-count]' ? count : viewport;}
    };
}
test('only one page visible; nav, counts, and category independence', () => {
    const a=mockCarousel('user',['a','b','c']), b=mockCarousel('char',['x','y']);
    setSecretPage(a,2); setSecretPage(b,0);
    assert.deepEqual(a.pages.map(x=>x.hidden),[true,true,false]);
    assert.deepEqual(b.pages.map(x=>x.hidden),[false,true]);
    assert.equal(a.count.textContent,'3 / 3');
    assert.equal(b.count.textContent,'1 / 2');
    assert.equal(a.nav[1].disabled,true);
    assert.equal(b.nav[0].disabled,true);
});
test('render replacement retains visible identity and arrow/swipe operate on only one category', () => {
    const a=mockCarousel('user',['a','b','c']), b=mockCarousel('char',['x','y']);
    setSecretPage(a,1); setSecretPage(b,1);
    const nextA=mockCarousel('user',['c','a','b']), nextB=mockCarousel('char',['x']);
    const block=items=>({querySelectorAll:()=>items});
    mountSecretCarousels(block([nextA,nextB]),block([a,b]));
    assert.equal(nextA.dataset.secretIndex,'2');
    assert.equal(nextB.dataset.secretIndex,'0');
    nextA.nav[0].click({preventDefault(){}});
    assert.equal(nextA.dataset.secretIndex,'1');
    nextA.viewport.pointerdown({isPrimary:true,pointerType:'touch',pointerId:1,clientX:120,clientY:20});
    nextA.viewport.pointerup({pointerId:1,clientX:50,clientY:25});
    assert.equal(nextA.dataset.secretIndex,'2');
    assert.equal(nextB.dataset.secretIndex,'0');
    nextA.viewport.pointerdown({isPrimary:true,pointerType:'touch',pointerId:2,clientX:100,clientY:20});
    nextA.viewport.pointercancel();
    nextA.viewport.pointerup({pointerId:2,clientX:180,clientY:20});
    assert.equal(nextA.dataset.secretIndex,'2');
});

test('leaving an expanded card restores its compact height; a swipe does not trigger a tap', () => {
    const carousel=mockCarousel('user',['a','b']);
    mountSecretCarousels({querySelectorAll:()=>[carousel]});
    carousel.pages[0].detail.open=true;
    carousel.viewport.pointerdown({isPrimary:true,pointerType:'touch',pointerId:1,clientX:120,clientY:20});
    carousel.viewport.pointerup({pointerId:1,clientX:50,clientY:25});
    assert.equal(carousel.pages[0].detail.open,false);
    assert.equal(carousel.pages[1].hidden,false);
    let stopped=false;
    carousel.viewport.click({detail:1,preventDefault(){stopped=true;},stopPropagation(){}});
    assert.equal(stopped,true);
    stopped=false;
    carousel.viewport.pointerdown({isPrimary:true,pointerType:'touch',pointerId:2,clientX:50,clientY:20});
    carousel.viewport.pointerup({pointerId:2,clientX:51,clientY:20});
    carousel.viewport.click({detail:1,preventDefault(){stopped=true;},stopPropagation(){}});
    assert.equal(stopped,false);
});
