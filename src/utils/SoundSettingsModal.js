import { audioManager } from './AudioManager.js'; // Same folder
import { showModal } from './modal.js';
import { showAlert, showConfirm, truncate } from './notification.js';
import { LIMITS } from './constants.js';
import { escapeHtml } from './sanitize.js';

export function openSoundSettingsModal(onSave) {
    const volume = audioManager.getVolume();
    const limit = window.electronAPI ? LIMITS.MAX_CUSTOM_SOUNDS_ELECTRON : LIMITS.MAX_CUSTOM_SOUNDS_BROWSER;
    let currentTab = 'pre-installed';

    // Track the audio state locally for the modal
    let playingId = null;

    // Helper to stop the current preview and release the file lock
    const stopPreview = () => {
        const previewAudio = audioManager.getPreviewAudio();
        previewAudio.onended = null;
        previewAudio.ontimeupdate = null;
        previewAudio.onloadedmetadata = null;
        audioManager.stopPreview();
        playingId = null;
    };

    const content = `
      <div class="audio-settings">
        <div class="audio-controls">
          <label for="master-volume">Volume</label>
          <div class="volume-slider-container">
            <span id="vol-low">🔈</span>
            <input type="range" id="master-volume" class="volume-slider" min="0" max="1" step="0.1" value="${volume}">
            <span id="vol-high">🔊</span>
          </div>
        </div>

        <div class="sound-picker-tabs" role="tablist">
          <button type="button" class="picker-tab active" role="tab" aria-selected="true" data-tab="pre-installed">Built-in</button>
          <button type="button" class="picker-tab" role="tab" aria-selected="false" data-tab="custom">Custom (<span id="custom-count">${audioManager.getCustomSounds().length}</span>/${limit})</button>
        </div>

        <div class="sound-picker-list" id="sound-list-container">
          <!-- List items rendered here -->
        </div>

        <div id="upload-section"></div>
      </div>
    `;

    function renderSoundListHTML(sounds, isBuiltIn = false) {
        if (sounds.length === 0) return '<div style="text-align:center; color:#555; padding:10px;">No sounds available</div>';
        return sounds.map(s => `
        <div class="custom-sound-item" id="sound-item-${s.id}">
          <div class="sound-main-info">
            <span class="custom-sound-name" style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${escapeHtml(s.name)}">${escapeHtml(truncate(s.name, 25))}</span>
            <div class="sound-actions">
              <button type="button" class="sound-btn reset-preview" data-id="${s.id}" title="Reset" aria-label="Restart ${escapeHtml(s.name)}">⏮</button>
              <button type="button" class="sound-btn play-preview" data-id="${s.id}" data-name="${escapeHtml(s.name)}" title="Play/Pause" aria-label="Play ${escapeHtml(s.name)}">▶</button>
              ${!isBuiltIn ? `<button type="button" class="sound-btn delete" data-id="${s.id}" title="Delete" aria-label="Delete ${escapeHtml(s.name)}">🗑</button>` : ''}
            </div>
          </div>
          <input type="range" class="seek-bar" data-id="${s.id}" value="0" step="0.1" aria-label="Seek ${escapeHtml(s.name)}">
        </div>
      `).join('');
    }

    const overlay = showModal({
        title: 'Sounds',
        content,
        onSave: () => {
            stopPreview();
            if (onSave) onSave();
        },
        onClose: () => {
            stopPreview();
        }
    });

    overlay.querySelector('.modal-btn.save').textContent = 'Done';
    overlay.querySelector('.modal-btn.cancel').style.display = 'none';

    function renderList() {
        const container = overlay.querySelector('#sound-list-container');
        const uploadSection = overlay.querySelector('#upload-section');
        const sounds = currentTab === 'pre-installed'
            ? audioManager.getBuiltInSounds()
            : audioManager.getCustomSounds();
        const isBuiltIn = currentTab === 'pre-installed';

        container.innerHTML = renderSoundListHTML(sounds, isBuiltIn);

        // Update counter
        const countSpan = overlay.querySelector('#custom-count');
        if (countSpan) {
            countSpan.textContent = audioManager.getCustomSounds().length;
        }

        // Show upload only on the custom tab
        if (currentTab === 'custom') {
            const customSounds = audioManager.getCustomSounds();
            const reached = (window.electronAPI && customSounds.length >= LIMITS.MAX_CUSTOM_SOUNDS_ELECTRON) || (!window.electronAPI && customSounds.length >= LIMITS.MAX_CUSTOM_SOUNDS_BROWSER);

            if (!reached) {
                uploadSection.innerHTML = `
            <div class="file-input-wrapper">
              <button type="button" class="upload-btn" id="sound-upload-btn">Upload Sound (Max ${window.electronAPI ? LIMITS.MAX_FILE_SIZE_MB_ELECTRON + 'MB' : LIMITS.MAX_FILE_SIZE_MB_BROWSER + 'MB'})</button>
              <input type="file" id="sound-upload" accept="audio/*" hidden>
            </div>
          `;
                attachUploadListener();
            } else {
                uploadSection.innerHTML = `<div style="text-align:center; color:var(--accent-red); margin-top: 15px;">Limit reached (${limit}/${limit})</div>`;
            }
        } else {
            uploadSection.innerHTML = '';
        }

        attachListListeners();
        renderAudioState();
    }

    function renderAudioState() {
        const container = overlay.querySelector('#sound-list-container');
        if (!container) return;

        const previewAudio = audioManager.getPreviewAudio();

        container.querySelectorAll('.custom-sound-item').forEach(item => {
            const id = item.id.replace('sound-item-', '');
            const playBtn = item.querySelector('.play-preview');
            const seekBar = item.querySelector('.seek-bar');

            if (id === playingId && previewAudio) {
                const isPlaying = !previewAudio.paused;
                playBtn.textContent = isPlaying ? '⏸' : '▶';
                playBtn.setAttribute('aria-label', `${isPlaying ? 'Pause' : 'Play'} ${playBtn.dataset.name}`);
                seekBar.style.display = 'block';
                if (!isNaN(previewAudio.duration)) {
                    seekBar.max = previewAudio.duration;
                }
                seekBar.value = previewAudio.currentTime;
            } else {
                playBtn.textContent = '▶';
                playBtn.setAttribute('aria-label', `Play ${playBtn.dataset.name}`);
                seekBar.style.display = 'none';
                seekBar.value = 0;
            }
        });
    }

    // Volume slider
    const volumeSlider = overlay.querySelector('#master-volume');
    volumeSlider.oninput = (e) => {
        const newVol = Number(e.target.value);
        audioManager.setVolume(newVol);
    };

    function attachUploadListener() {
        const uploadBtn = overlay.querySelector('#sound-upload-btn');
        const uploadInput = overlay.querySelector('#sound-upload');
        if (!uploadInput) return;

        if (uploadBtn) uploadBtn.onclick = () => uploadInput.click();

        uploadInput.onchange = (e) => {
            const file = e.target.files[0];
            if (!file) return;

            const maxSize = window.electronAPI ? LIMITS.MAX_FILE_SIZE_BYTES_ELECTRON : LIMITS.MAX_FILE_SIZE_BYTES_BROWSER;
            if (file.size > maxSize) {
                showAlert(`File too large (Max ${window.electronAPI ? LIMITS.MAX_FILE_SIZE_MB_ELECTRON + 'MB' : LIMITS.MAX_FILE_SIZE_MB_BROWSER + 'MB'})`, 'Upload Failed');
                return;
            }

            const handleResult = (soundData) => {
                const extensionMatch = file.name.match(/\.[a-z0-9]+$/i);
                const name = extensionMatch ? file.name.slice(0, -extensionMatch[0].length) : file.name;
                stopPreview();
                const success = audioManager.addCustomSound(name, soundData, extensionMatch ? extensionMatch[0].toLowerCase() : '.mp3');
                if (success && success.then) {
                    success.then((res) => { if (res) renderList(); });
                } else if (success) {
                    renderList();
                }
            };

            if (window.electronAPI) {
                // Send the raw bytes; no need to round-trip large files through base64
                file.arrayBuffer().then(buffer => handleResult(new Uint8Array(buffer)));
            } else {
                const reader = new FileReader();
                reader.onload = (loadEvent) => {
                    handleResult(loadEvent.target.result);
                };
                reader.readAsDataURL(file);
            }

            e.target.value = '';
        };
    }

    function attachListListeners() {
        const container = overlay.querySelector('#sound-list-container');
        if (!container) return;

        const previewAudio = audioManager.getPreviewAudio();

        // Play/Pause
        container.querySelectorAll('.play-preview').forEach(btn => {
            btn.onclick = () => {
                const id = btn.dataset.id;

                if (playingId === id) {
                    if (previewAudio.paused) {
                        previewAudio.play();
                    } else {
                        previewAudio.pause();
                    }
                    renderAudioState();
                } else {
                    stopPreview();
                    playingId = id;
                    audioManager.playPreview(id); // AudioManager handles src lookup

                    const currentAudio = audioManager.getPreviewAudio();
                    if (currentAudio) {
                        currentAudio.onended = () => renderAudioState();
                        currentAudio.ontimeupdate = () => renderAudioState();
                        currentAudio.onloadedmetadata = () => renderAudioState();
                    }

                    renderAudioState();
                }
            };
        });

        // Seek
        container.querySelectorAll('.seek-bar').forEach(bar => {
            bar.oninput = (e) => {
                const id = bar.dataset.id;
                const currentAudio = audioManager.getPreviewAudio();
                if (playingId === id && currentAudio) {
                    currentAudio.currentTime = Number(e.target.value);
                }
            };
        });

        // Reset
        container.querySelectorAll('.reset-preview').forEach(btn => {
            btn.onclick = () => {
                const id = btn.dataset.id;
                const currentAudio = audioManager.getPreviewAudio();
                if (playingId === id && currentAudio) {
                    currentAudio.currentTime = 0;
                    if (currentAudio.paused) {
                        currentAudio.play();
                        renderAudioState();
                    }
                }
            };
        });

        // Delete
        container.querySelectorAll('.delete').forEach(btn => {
            btn.onclick = async () => {
                if (await showConfirm('Delete this sound?', 'Delete Sound')) {
                    const id = btn.dataset.id;
                    if (playingId === id) {
                        stopPreview();
                    }

                    const result = audioManager.deleteCustomSound(id);
                    if (result && result.then) {
                        result.then(() => renderList());
                    } else {
                        renderList();
                    }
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
