// One visible secret per category. Page state lives in the current infoblock,
// not in chat metadata or a global cache; hidden spoilers never enter the list.
export const clampSecretPage = (index, count) => Math.max(0, Math.min(Math.max(0, count - 1), Number.isFinite(index) ? Math.trunc(index) : 0));
export const secretPageIndex = (keys, previousKey) => {
    const index = keys.indexOf(previousKey);
    return index < 0 ? 0 : index;
};
export function secretSwipeDirection(dx, dy) {
    if (Math.abs(dx) < 38 || Math.abs(dx) < Math.abs(dy) * 1.4) return 0;
    return dx < 0 ? 1 : -1;
}

export function setSecretPage(carousel, index) {
    const pages = [...carousel.querySelectorAll('[data-secret-page]')];
    if (!pages.length) return;
    const active = clampSecretPage(index, pages.length);
    carousel.dataset.secretIndex = String(active);
    pages.forEach((page, i) => {
        page.hidden = i !== active;
        // Switching pages should always return the previous card to its
        // compact height, even after the user opened the full description.
        if (page.hidden) {
            const detail = page.querySelector?.('.mnema-obs-secret-detail');
            if (detail) detail.open = false;
        }
    });
    const readout = carousel.querySelector('[data-secret-page-count]');
    if (readout) readout.textContent = `${active + 1} / ${pages.length}`;
    carousel.querySelectorAll('[data-secret-nav]').forEach(button => {
        button.disabled = Number(button.dataset.secretNav) < 0 ? active === 0 : active === pages.length - 1;
    });
}

export function mountSecretCarousels(block, previousBlock) {
    const last = new Map();
    previousBlock?.querySelectorAll('[data-secret-carousel]').forEach(carousel => {
        const pages = [...carousel.querySelectorAll('[data-secret-page]')];
        const page = pages[clampSecretPage(Number(carousel.dataset.secretIndex), pages.length)];
        if (page) last.set(carousel.dataset.secretCarousel, page.dataset.secretPage);
    });
    block.querySelectorAll('[data-secret-carousel]').forEach(carousel => {
        const pages = [...carousel.querySelectorAll('[data-secret-page]')];
        setSecretPage(carousel, secretPageIndex(pages.map(page => page.dataset.secretPage), last.get(carousel.dataset.secretCarousel)));
        carousel.querySelectorAll('[data-secret-nav]').forEach(button => button.addEventListener('click', event => {
            event.preventDefault();
            setSecretPage(carousel, Number(carousel.dataset.secretIndex) + Number(button.dataset.secretNav));
        }));
        const viewport = carousel.querySelector('.mnema-ib-secret-pages');
        if (!viewport || pages.length < 2) return;
        let start = null;
        let suppressClickUntil = 0;
        viewport.addEventListener('pointerdown', event => {
            suppressClickUntil = 0;
            if (!event.isPrimary || !['touch', 'pen'].includes(event.pointerType)) return;
            start = { id: event.pointerId, x: event.clientX, y: event.clientY };
        });
        viewport.addEventListener('pointercancel', () => { start = null; });
        viewport.addEventListener('pointerup', event => {
            if (!start || event.pointerId !== start.id) return;
            const direction = secretSwipeDirection(event.clientX - start.x, event.clientY - start.y);
            start = null;
            if (direction) {
                suppressClickUntil = Date.now() + 350;
                setSecretPage(carousel, Number(carousel.dataset.secretIndex) + direction);
            }
        });
        // Do not let a synthetic click following a swipe open the new card.
        // Keyboard activation (detail=0) and the next deliberate tap still work.
        viewport.addEventListener('click', event => {
            if (event.detail > 0 && Date.now() < suppressClickUntil) {
                event.preventDefault();
                event.stopPropagation();
            }
        }, true);
    });
}
