import { holdFocus } from './dialogFocus.js';

export function truncate(text, limit = 60) {
    if (!text) return '';
    return text.length > limit ? text.substring(0, limit) + '...' : text;
}

function createModalBase(title, message, buttons) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.style.zIndex = '3000';

    const buttonsHtml = buttons.map(btn =>
        `<button class="modal-btn ${btn.className}" id="${btn.id}">${btn.label}</button>`
    ).join('');

    overlay.innerHTML = `
        <div class="modal-content notification-modal animate-pop">
            <h2 style="margin-bottom: 10px;"></h2>
            <div class="notification-body" style="text-align: center; color: var(--text-primary); margin: 15px 0; font-size: 16px; line-height: 1.4;">
            </div>
            <div class="modal-actions">
                ${buttonsHtml}
            </div>
        </div>
    `;

    const titleEl = overlay.querySelector('h2');
    titleEl.textContent = title;
    titleEl.title = title;

    const bodyEl = overlay.querySelector('.notification-body');
    if (message instanceof Node) {
        bodyEl.innerHTML = '';
        bodyEl.appendChild(message);
    } else if (typeof message === 'string' && message.trim().startsWith('<')) {
        bodyEl.innerHTML = message;
    } else {
        bodyEl.textContent = message;
    }

    document.body.appendChild(overlay);
    overlay.releaseFocus = holdFocus(overlay);
    return overlay;
}

// Only the dialog on top reacts to the keyboard when several are stacked
function isTopmost(overlay) {
    const overlays = document.querySelectorAll('.modal-overlay');
    return overlays[overlays.length - 1] === overlay;
}

// Enter answers the dialog, unless a button in it has the focus: then Enter presses that button
// (on Cancel it must not confirm). preventDefault() keeps it from pressing anything behind the dialog
function isAnswerKey(e, overlay) {
    if (e.key !== 'Enter' || e.repeat) return false;
    if (overlay.contains(e.target) && e.target.closest('button')) return false;
    e.preventDefault();
    return true;
}

function cleanup(overlay, handleKey) {
    overlay.releaseFocus();
    if (document.body.contains(overlay)) {
        document.body.removeChild(overlay);
    }
    if (handleKey) window.removeEventListener('keydown', handleKey);
}

export function showAlert(message, title = 'Notification') {
    return new Promise((resolve) => {
        const isSuccess = title.toLowerCase() === 'success';
        const content = isSuccess ? `
            <div style="text-align: center; padding: 10px 0;">
                <div style="font-size: 40px; margin-bottom: 15px;">✅</div>
                <h3 style="margin-bottom: 10px; font-weight: 600;">${title}</h3>
                <div style="color: var(--text-secondary); margin-bottom: 5px;">${message}</div>
            </div>
        ` : message;

        const overlay = createModalBase(isSuccess ? '' : title, content, [
            { label: 'OK', className: 'save', id: 'notif-ok' }
        ]);

        // Close handler (no specific return value beyond void/undefined)
        const close = () => {
            cleanup(overlay, handleKey);
            resolve();
        };

        const handleKey = (e) => {
            if (!isTopmost(overlay)) return;
            if (e.key === 'Escape' || isAnswerKey(e, overlay)) close();
        };
        window.addEventListener('keydown', handleKey);

        overlay.querySelector('#notif-ok').onclick = close;
        overlay.onclick = (e) => {
            if (e.target === overlay) close();
        };
    });
}

export function showConfirm(message, title = 'Confirm', confirmLabel = 'OK') {
    return new Promise((resolve) => {
        const overlay = createModalBase(title, message, [
            { label: 'Cancel', className: 'cancel', id: 'notif-cancel' },
            { label: confirmLabel, className: 'save', id: 'notif-confirm' }
        ]);

        const handleResult = (result) => {
            cleanup(overlay, handleKey);
            resolve(result);
        };

        const handleKey = (e) => {
            if (!isTopmost(overlay)) return;
            if (e.key === 'Escape') handleResult(false);
            else if (isAnswerKey(e, overlay)) handleResult(true);
        };
        window.addEventListener('keydown', handleKey);

        overlay.querySelector('#notif-cancel').onclick = () => handleResult(false);
        overlay.querySelector('#notif-confirm').onclick = () => handleResult(true);
        overlay.onclick = (e) => {
            if (e.target === overlay) handleResult(false);
        };
    });
}

export async function confirmDelete(label, context = 'Item') {
    const container = document.createElement('span');
    container.textContent = `Delete "`;

    const labelSpan = document.createElement('span');
    labelSpan.textContent = truncate(label, 60);
    labelSpan.title = label; // Tooltip with the full text
    labelSpan.style.fontWeight = 'bold';
    labelSpan.style.color = 'var(--text-primary)';

    container.appendChild(labelSpan);
    container.appendChild(document.createTextNode(`"?`));

    return await showConfirm(container, `Delete ${context.toLowerCase()}?`, 'Delete');
}
