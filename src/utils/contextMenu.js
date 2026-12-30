export class ContextMenu {
    constructor() {
        this.element = null;
        this.active = false;

        // Close the menu when clicking elsewhere
        document.addEventListener('click', (e) => {
            if (this.active && !e.target.closest('.context-menu')) {
                this.hide();
            }
        });

        // Close the menu on scroll
        document.addEventListener('scroll', () => {
            if (this.active) this.hide();
        }, true);

        // Escape closes only the menu, not a dialog or view behind it
        window.addEventListener('keydown', (e) => {
            if (!this.active || e.key !== 'Escape') return;
            e.preventDefault();
            e.stopImmediatePropagation();
            this.hide();
        }, true);

        window.addEventListener('blur', () => this.hide());
    }

    show(x, y, items) {
        this.hide();

        this.element = document.createElement('div');
        this.element.className = 'context-menu';

        items.forEach(item => {
            const btn = document.createElement('button');
            btn.className = 'context-menu-item';
            btn.textContent = item.label;

            if (item.danger) {
                btn.classList.add('danger');
            }
            if (item.primary) {
                btn.classList.add('primary');
            }

            btn.onclick = (e) => {
                e.stopPropagation();
                this.hide();
                item.action();
            };

            this.element.appendChild(btn);
        });

        document.body.appendChild(this.element);

        // Position
        const rect = this.element.getBoundingClientRect();
        let finalX = x;
        let finalY = y;

        // Avoid overflow on the right
        if (x + rect.width > window.innerWidth) {
            finalX = x - rect.width;
        }

        // Avoid overflow at the bottom
        if (y + rect.height > window.innerHeight) {
            finalY = y - rect.height;
        }

        // A long menu in a small window must still start on screen
        this.element.style.left = `${Math.max(4, finalX)}px`;
        this.element.style.top = `${Math.max(4, finalY)}px`;

        // Animation
        requestAnimationFrame(() => {
            this.element?.classList.add('visible'); // Already closed again if clicked right away
        });

        this.active = true;
    }

    hide() {
        if (this.element) {
            this.element.remove();
            this.element = null;
        }
        this.active = false;
    }
}

export const contextMenu = new ContextMenu();
