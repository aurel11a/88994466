import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../modules/offer-panel.js', import.meta.url), 'utf8');
const { createOfferPanel } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
// Minimal DOM/observer double. Only childList operations are observed, mirroring
// the controller's actual subscription (not the message's internal markup).
class Node {
    constructor(kind = '') { this.kind = kind; this.children = []; this.parentNode = null; this.dataset = {}; this.writes = 0; }
    get lastElementChild() { return this.children.at(-1); }
    set innerHTML(value) { this.html = value; this.writes++; }
    append(node) { node.remove(); this.children.push(node); node.parentNode = this; }
    remove() { if (this.parentNode) { this.parentNode.children = this.parentNode.children.filter(child => child !== this); this.parentNode = null; } }
    querySelector() { return this.children.find(node => node.kind === 'message'); }
}
let target = new Node('chat'), parent = new Node('parent'); parent.append(target);
let callback, frames = [], observed = [];
class Observer { constructor(fn) { callback = fn; } observe(node, options) { observed.push([node, options]); } disconnect() { observed = []; } }
const doc = { getElementById: () => target, createElement: () => new Node('panel') };
const chat = [], nextChat = [];
let view = { chat, html: '<button>Accept</button>', theme: 'timeless' };
const controller = createOfferPanel({ getView: () => view, doc, Observer, schedule: fn => frames.push(fn) });
const flush = () => { const pending = frames; frames = []; pending.forEach(fn => fn()); };
controller.observe();
const message = new Node('message'); target.append(message);
controller.render();
const panel = target.lastElementChild;
assert.equal(panel.kind, 'panel');
assert.equal(panel.parentNode, target); // not a child of the character message
assert.equal(panel.dataset.ibTheme, 'timeless');
assert.equal(panel.writes, 1);
controller.render(); controller.render();
assert.equal(target.lastElementChild, panel);
assert.equal(panel.writes, 1); // ordinary analysis renders don't destroy buttons
message.innerHTML = 'ExtBlocks generated content';
assert.equal(target.lastElementChild, panel);
// Full message replacement and a new reply keep cards at the end of the chat.
message.remove(); target.append(new Node('message')); callback(); callback();
assert.equal(frames.length, 1); flush(); assert.equal(target.lastElementChild, panel);
// Full chat rerender can remove the slot as well; restore from live state.
for (const child of [...target.children]) child.remove(); callback(); flush();
assert.equal(target.children.length, 0);
target.append(new Node('message')); callback(); flush();
assert.equal(target.lastElementChild, panel);
assert.equal(panel.writes, 1);
// Replaced chat element rebinds the scoped observer.
target.remove(); target = new Node('chat'); parent.append(target); target.append(new Node('message')); callback(); flush();
assert.equal(target.lastElementChild, panel);
assert.equal(observed[0][0], target);
// Switching conversations must not retain old cards or resurrect them.
controller.clear(); view = { chat: nextChat, html: '<button>Other</button>', theme: 'default' }; controller.render();
assert.notEqual(target.lastElementChild, panel);
assert.equal(target.lastElementChild.html, view.html);
view = null; controller.render(); callback(); flush();
assert.equal(target.children.length, 1);
console.log('Offer panel survives ExtBlocks-like message replacements, chat rerender and analysis; no stale cards.');
