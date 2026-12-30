import { audioManager, SILENT_SOUND_ID } from './AudioManager.js';
import { showModal } from './modal.js';
import { escapeHtml } from './sanitize.js';

export function openSoundPicker(currentSoundId, onSelect) {
    const builtInSounds = [
        { id: SILENT_SOUND_ID, name: 'Silent (visual only)', silent: true },
        ...audioManager.getBuiltInSounds()
    ];
    const customSounds = audioManager.getCustomSounds();
    let currentTab = 'pre-installed';
    let playingId = null;

    const overlay = showModal({
        title: 'Choose a sound',
        content: `
            <div class="sound-picker-tabs" role="tablist">
                <button type="button" class="picker-tab active" role="tab" aria-selected="true" data-tab="pre-installed">Built-in</button>
                <button type="button" class="picker-tab" role="tab" aria-selected="false" data-tab="custom">Custom</button>
            </div>
            <div class="sound-picker-list" id="picker-list-container">
                <!-- List items rendered here -->
            </div>
        `,
        onSave: () => {
            stopPreview();
        },
        onClose: () => {
            stopPreview();
        }
    });

    function stopPreview() {
        const previewAudio = audioManager.getPreviewAudio();
        previewAudio.onended = null;
        previewAudio.ontimeupdate = null;
        previewAudio.onloadedmetadata = null;
        audioManager.stopPreview();
        playingId = null;
    }

    function renderList() {
        const container = overlay.querySelector('#picker-list-container');
        const sounds = currentTab === 'pre-installed' ? builtInSounds : customSounds;

        if (sounds.length === 0) {
            container.innerHTML = '<div style="text-align:center; color:var(--text-secondary); padding:20px;">No custom sounds yet. Add one under Sound in the header.</div>';
            return;
        }

        container.innerHTML = sounds.map(s => `
            <div class="picker-item ${s.id === currentSoundId ? 'selected' : ''}" data-id="${s.id}">
                <button type="button" class="picker-item-info" data-id="${s.id}" aria-pressed="${s.id === currentSoundId}">
                    <span class="picker-item-name" title="${escapeHtml(s.name)}">${escapeHtml(s.name)}</span>
                </button>
                ${s.silent ? '' : `<button type="button" class="picker-preview-btn ${playingId === s.id ? 'playing' : ''}" data-id="${s.id}" data-name="${escapeHtml(s.name)}" aria-label="${playingId === s.id ? 'Pause' : 'Preview'} ${escapeHtml(s.name)}">
                    ${playingId === s.id ? '⏸' : '▶'}
                </button>`}
            </div>
        `).join('');

        const setPreviewState = (btn, isPlaying) => {
            btn.textContent = isPlaying ? '⏸' : '▶';
            btn.classList.toggle('playing', isPlaying);
            btn.setAttribute('aria-label', `${isPlaying ? 'Pause' : 'Preview'} ${btn.dataset.name}`);
        };

        // Add listeners (button handles keyboard + click; item click covers the row padding)
        const selectSound = (id) => {
            stopPreview();
            onSelect(id);
            overlay.close();
        };

        container.querySelectorAll('.picker-item-info').forEach(btn => {
            btn.onclick = (e) => {
                e.stopPropagation();
                selectSound(btn.dataset.id);
            };
        });

        container.querySelectorAll('.picker-item').forEach(item => {
            item.onclick = (e) => {
                if (e.target.closest('.picker-preview-btn')) return;
                selectSound(item.dataset.id);
            };
        });

        const previewAudio = audioManager.getPreviewAudio();

        container.querySelectorAll('.picker-preview-btn').forEach(btn => {
            btn.onclick = (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;

                if (playingId === id) {
                    if (previewAudio.paused) {
                        previewAudio.play();
                        setPreviewState(btn, true);
                    } else {
                        previewAudio.pause();
                        setPreviewState(btn, false);
                    }
                } else {
                    stopPreview();
                    playingId = id;
                    audioManager.playPreview(id);
                    setPreviewState(btn, true);

                    // Use the centralized audio instance
                    previewAudio.onended = () => {
                        setPreviewState(btn, false);
                        playingId = null;
                    };

                    // Update all other buttons
                    container.querySelectorAll('.picker-preview-btn').forEach(b => {
                        if (b !== btn) setPreviewState(b, false);
                    });
                }
            };
        });
    }

    // Tab switching (click + Left/Right arrow keys)
    const tabs = [...overlay.querySelectorAll('.picker-tab')];
    const activateTab = (tab) => {
        tabs.forEach(t => { t.classList.remove('active'); t.setAttribute('aria-selected', 'false'); });
        tab.classList.add('active');
        tab.setAttribute('aria-selected', 'true');
        currentTab = tab.dataset.tab;
        stopPreview();
        renderList();
    };
    tabs.forEach((tab, idx) => {
        tab.onclick = () => activateTab(tab);
        tab.onkeydown = (e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            e.preventDefault();
            const next = tabs[(idx + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
            next.focus();
            activateTab(next);
        };
    });

    renderList();
}
