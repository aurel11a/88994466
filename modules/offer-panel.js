// A single chat-level accessory: never store UI markup in a message or its display_text.
export function createOfferPanel({ getView, doc = document, Observer = MutationObserver, schedule = requestAnimationFrame }) {
    let panel = null, view = null, framePending = false, observer = null, observedChat = null, observedParent = null;
    const root = () => doc.getElementById('chat');
    function clear() {
        panel?.remove();
        panel = null;
        view = null;
    }
    function render() {
        const next = getView();
        const chat = root();
        if (!next?.html) { clear(); return; }
        if (view?.chat !== next.chat) clear();
        if (!panel) {
            panel = doc.createElement('div');
            panel.className = 'mnema-ib mnema-offer-panel';
        }
        if (view?.html !== next.html) panel.innerHTML = next.html;
        if (view?.theme !== next.theme) panel.dataset.ibTheme = next.theme;
        view = next;
        // Wait for the chat to be populated after a reload; do not attach to templates.
        if (!chat?.querySelector('.mes[mesid]')) { panel.remove(); return; }
        if (panel.parentNode !== chat || chat.lastElementChild !== panel) chat.append(panel);
    }
    function refresh() {
        if (framePending) return;
        framePending = true;
        schedule(() => { framePending = false; observe(); render(); });
    }
    function observe() {
        const chat = root(), parent = chat?.parentNode;
        if (observer && observedChat === chat && observedParent === parent) return;
        observer?.disconnect();
        observedChat = chat;
        observedParent = parent;
        observer = new Observer(() => {
            // No subtree observation: streaming text, image generation and analysis can
            // produce thousands of mutations without changing the chat-level slot.
            const current = root();
            if (current !== observedChat || (view && (panel?.parentNode !== current || current?.lastElementChild !== panel || !current?.querySelector('.mes[mesid]')))) refresh();
        });
        if (chat) observer.observe(chat, { childList: true });
        if (parent) observer.observe(parent, { childList: true });
    }
    return { render, clear, observe };
}
