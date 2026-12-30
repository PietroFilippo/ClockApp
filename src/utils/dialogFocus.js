// Keyboard focus for dialogs: moves it into the dialog, keeps Tab inside, and gives it back on close.
// Without this the button that opened the dialog stays focused, so Enter or Space would press it again
const FOCUSABLE = 'button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])';

// Call once the overlay is on the page, and the returned function right before removing it
export function holdFocus(overlay) {
    const previous = document.activeElement;
    const content = overlay.querySelector('.modal-content');

    content.setAttribute('role', 'dialog');
    content.setAttribute('aria-modal', 'true');
    content.tabIndex = -1;
    content.focus({ preventScroll: true });

    overlay.addEventListener('keydown', (e) => {
        if (e.key !== 'Tab') return;
        const items = [...overlay.querySelectorAll(FOCUSABLE)].filter(el => !el.disabled && el.offsetParent !== null);
        if (items.length === 0) {
            e.preventDefault();
            return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || active === content)) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && active === last) {
            e.preventDefault();
            first.focus();
        }
    });

    return () => {
        // Another dialog may have opened on top and taken the focus: leave it there
        const active = document.activeElement;
        const isOurs = overlay.contains(active) || active === document.body;
        if (isOurs && previous?.isConnected && previous !== document.body) previous.focus({ preventScroll: true });
    };
}
