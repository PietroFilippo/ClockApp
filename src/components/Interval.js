
import { audioManager } from '../utils/AudioManager.js';
import { showModal } from '../utils/modal.js';
import { showAlert, confirmDelete } from '../utils/notification.js';
import { escapeHtml } from '../utils/sanitize.js';
import { openSoundPicker } from '../utils/SoundPicker.js';
import { openSoundSettingsModal } from '../utils/SoundSettingsModal.js';
import { contextMenu } from '../utils/contextMenu.js';
import { STORAGE_KEYS, LIMITS } from '../utils/constants.js';
import { loadJSON, isPlainObject } from '../utils/storage.js';
import { SwipeToDelete } from '../utils/SwipeToDelete.js';
import { intervalTimerManager } from '../modules/IntervalTimerManager.js';
import { formatTime, attachTimeInputValidation } from '../utils/time.js';

const ROUND_OPTIONS = [
    [1, '1× (Once)'],
    [2, '2×'],
    [3, '3×'],
    [4, '4×'],
    [5, '5×'],
    [6, '6×'],
    [8, '8×'],
    [10, '10×'],
    [0, 'Loop (∞)']
];

function formatRoundsSummary(steps, rounds = 1) {
    const stepCount = steps.length;
    const stepLabel = `${stepCount} step${stepCount !== 1 ? 's' : ''}`;
    const cycleSecs = intervalTimerManager.getTotalTime(steps);
    if (rounds === 0) return `${stepLabel}, ${formatTime(cycleSecs)} per round, repeats until stopped`;
    if (rounds > 1) return `${stepLabel} × ${rounds}, ${formatTime(cycleSecs * rounds)} total`;
    return `${stepLabel}, ${formatTime(cycleSecs)} total`;
}

function renderRoundsOptionsHTML(selectedRounds = 1) {
    const normalized = Number.isInteger(selectedRounds) && selectedRounds >= 0 ? selectedRounds : 1;
    const hasPreset = ROUND_OPTIONS.some(([val]) => val === normalized);
    const options = hasPreset ? ROUND_OPTIONS : [...ROUND_OPTIONS, [normalized, `${normalized}×`]];
    return options.map(([val, label]) =>
        `<option value="${val}" ${normalized === val ? 'selected' : ''}>${label}</option>`
    ).join('');
}

// Inline H:M:S editor for a step's duration (used in both draft list and Edit Interval modal)
function attachInlineStepTimeEditors(rootEl, stepsArray, onCommit) {
    rootEl.querySelectorAll('.interval-step-time-editable').forEach(timeEl => {
        timeEl.onclick = (e) => {
            e.stopPropagation();
            const idx = parseInt(timeEl.dataset.idx ?? timeEl.dataset.stepIndex);
            const step = stepsArray[idx];
            if (!step) return;

            const editor = document.createElement('div');
            editor.className = 'interval-step-time-editor';
            editor.innerHTML = `
                <input type="number" class="step-time-part" data-part="h" min="0" max="23" value="${step.hours || 0}" aria-label="Hours">
                <span>:</span>
                <input type="number" class="step-time-part" data-part="m" min="0" max="59" value="${step.minutes || 0}" aria-label="Minutes">
                <span>:</span>
                <input type="number" class="step-time-part" data-part="s" min="0" max="59" value="${step.seconds || 0}" aria-label="Seconds">
                <button type="button" class="step-time-ok" title="Save time" aria-label="Save time">✓</button>
            `;
            timeEl.replaceWith(editor);

            const hIn = editor.querySelector('[data-part="h"]');
            const mIn = editor.querySelector('[data-part="m"]');
            const sIn = editor.querySelector('[data-part="s"]');
            attachTimeInputValidation(hIn, 23, { maxDigits: 2 });
            attachTimeInputValidation(mIn, 59, { maxDigits: 2 });
            attachTimeInputValidation(sIn, 59, { maxDigits: 2 });

            let finished = false;
            const commit = (cancel = false) => {
                if (finished) return;
                finished = true;
                if (!cancel) {
                    const h = Number(hIn.value) || 0;
                    const m = Number(mIn.value) || 0;
                    const s = Number(sIn.value) || 0;
                    if (h * 3600 + m * 60 + s > 0) {
                        step.hours = h;
                        step.minutes = m;
                        step.seconds = s;
                    }
                }
                onCommit();
            };

            editor.querySelector('.step-time-ok').onclick = (ev) => {
                ev.stopPropagation();
                commit(false);
            };
            editor.addEventListener('focusout', () => {
                // Defer slightly so moving focus between H, M, S, and ✓ stays inside the editor
                setTimeout(() => {
                    if (!editor.contains(document.activeElement)) commit(false);
                }, 0);
            });
            editor.addEventListener('keydown', (ev) => {
                if (ev.key === 'Enter') {
                    ev.preventDefault();
                    ev.stopPropagation();
                    commit(false);
                } else if (ev.key === 'Escape') {
                    ev.preventDefault();
                    ev.stopPropagation();
                    commit(true);
                }
            });

            mIn.focus();
            mIn.select();
        };
    });
}

export function Interval() {
    const container = document.createElement('div');
    container.className = 'view-container';

    const radius = 140;
    const circumference = radius * 2 * Math.PI;

    let isEditing = false;
    let selectedPresets = new Set();
    let currentMode = null; // 'picker' | 'running'
    let lastRenderedPosition = ''; // Round and step the upcoming list was built for

    // Draft state (interval creation)
    let draftSteps = [];
    let draftPickerHours = 0;
    let draftPickerMinutes = 5;
    let draftPickerSeconds = 0;
    let draftLabel = '';
    let draftRounds = 1;

    function loadDraft() {
        const state = loadJSON(STORAGE_KEYS.INTERVAL_DRAFT_STATE, null, isPlainObject);
        if (!state) return;
        draftSteps = Array.isArray(state.steps) ? state.steps.filter(isPlainObject) : [];
        draftPickerHours = Number(state.hours ?? 0);
        draftPickerMinutes = Number(state.minutes ?? 5);
        draftPickerSeconds = Number(state.seconds ?? 0);
        draftLabel = state.label || '';
        draftRounds = Number.isInteger(state.rounds) && state.rounds >= 0 ? state.rounds : 1;
    }

    function saveDraft() {
        const state = {
            steps: draftSteps,
            hours: draftPickerHours,
            minutes: draftPickerMinutes,
            seconds: draftPickerSeconds,
            label: draftLabel,
            rounds: draftRounds
        };
        localStorage.setItem(STORAGE_KEYS.INTERVAL_DRAFT_STATE, JSON.stringify(state));
    }

    // Load the draft before rendering
    loadDraft();

    // Drag-and-drop reorder for steps (WorldClock style — event delegation)
    let draggedStepIdx = null;

    function getDragAfterStepElement(listContainer, y) {
        const items = [...listContainer.querySelectorAll('.interval-step-draggable:not(.dragging)')];
        return items.reduce((closest, child) => {
            const box = child.getBoundingClientRect();
            const offset = y - box.top - box.height / 2;
            if (offset < 0 && offset > closest.offset) {
                return { offset, element: child };
            }
            return closest;
        }, { offset: Number.NEGATIVE_INFINITY }).element;
    }

    // onReorder renders the steps in their array order
    function setupStepDragDelegation(parentEl, listSelector, getSteps, onReorder) {
        parentEl.addEventListener('dragstart', (e) => {
            const handle = e.target.closest('.interval-drag-handle');
            if (!handle) return; // Only drag via the handle
            const item = handle.closest('.interval-step-draggable');
            if (!item) return;
            draggedStepIdx = parseInt(item.dataset.idx ?? item.dataset.stepIndex);
            setTimeout(() => item.classList.add('dragging'), 0);
            e.dataTransfer.effectAllowed = 'move';
        });

        parentEl.addEventListener('dragend', (e) => {
            const item = e.target.closest('.interval-step-draggable');
            if (item) item.classList.remove('dragging');
            // Still set when it wasn't dropped on the list: put the rows back where they were
            if (draggedStepIdx !== null) {
                draggedStepIdx = null;
                onReorder();
            }
        });

        parentEl.addEventListener('dragover', (e) => {
            if (draggedStepIdx === null) return;
            e.preventDefault();
            const list = parentEl.querySelector(listSelector);
            if (!list) return;

            const afterElement = getDragAfterStepElement(list, e.clientY);
            const draggable = list.querySelector('.interval-step-draggable.dragging');
            if (!draggable) return;

            if (afterElement == null) {
                list.appendChild(draggable);
            } else {
                list.insertBefore(draggable, afterElement);
            }
        });

        parentEl.addEventListener('drop', (e) => {
            if (draggedStepIdx === null) return;
            e.preventDefault();

            const list = parentEl.querySelector(listSelector);
            if (!list) return;

            // Rebuild the array order based on the DOM order
            const stepsArray = getSteps();
            const reordered = [];
            list.querySelectorAll('.interval-step-draggable').forEach(item => {
                const idx = parseInt(item.dataset.idx ?? item.dataset.stepIndex);
                reordered.push(stepsArray[idx]);
            });

            // Update the array in place
            stepsArray.length = 0;
            reordered.forEach(s => stepsArray.push(s));

            draggedStepIdx = null;
            onReorder();
        });
    }

    initDelegatedListeners();

    // Drag-and-drop delegated on the container (set up once, works for any re-render)
    setupStepDragDelegation(container, '.alarm-list', () => draftSteps, () => {
        saveDraft();
        renderDraftSteps();
    });

    const swipe = new SwipeToDelete({
        container,
        itemSelector: '.alarm-item',
        onDelete: (item) => {
            const info = item.querySelector('.recent-item-info');
            if (info) {
                const id = info.dataset.id;
                confirmAndDeletePreset(id);
            }
        },
        isDisabled: () => isEditing
    });

    // delegated listeners
    function initDelegatedListeners() {
        container.addEventListener('click', async (e) => {
            const target = e.target;

            // Toggle edit
            if (target.closest('#edit-intervals-btn')) {
                if (isEditing && selectedPresets.size > 0) {
                    const count = selectedPresets.size;
                    if (await confirmDelete(`${count} interval${count > 1 ? 's' : ''}`, 'Selected')) {
                        for (const id of selectedPresets) {
                            intervalTimerManager.deletePreset(id);
                        }
                        selectedPresets.clear();
                        render();
                    }
                } else {
                    isEditing = !isEditing;
                    selectedPresets.clear();
                    render();
                }
                return;
            }

            // Cancel edit
            if (target.closest('#cancel-edit-interval-btn')) {
                isEditing = false;
                selectedPresets.clear();
                render();
                return;
            }

            // Checkbox
            if (target.classList.contains('select-checkbox')) {
                e.stopPropagation();
                const id = target.dataset.id;
                if (target.checked) {
                    selectedPresets.add(id);
                } else {
                    selectedPresets.delete(id);
                }
                const item = target.closest('.alarm-item');
                if (item) item.classList.toggle('selected', target.checked);
                updateHeaderState();
                return;
            }

            // Play button
            if (target.closest('.recent-item-play')) {
                e.stopPropagation();
                const btn = target.closest('.recent-item-play');
                const id = btn.dataset.id;
                startPreset(id);
                return;
            }

            // Delete button (edit mode)
            if (target.closest('.delete-recent-btn')) {
                e.stopPropagation();
                const btn = target.closest('.delete-recent-btn');
                const id = btn.dataset.id;
                await confirmAndDeletePreset(id);
                return;
            }

            // Click on item info (edit or play)
            const itemInfo = target.closest('.recent-item-info');
            if (itemInfo) {
                const id = itemInfo.dataset.id;
                if (isEditing) {
                    openEditModal(id);
                } else {
                    startPreset(id);
                }
            }
        });

        container.addEventListener('contextmenu', (e) => {
            const itemInfo = e.target.closest('.recent-item-info');
            if (itemInfo) {
                e.preventDefault();
                const id = itemInfo.dataset.id;
                contextMenu.show(e.clientX, e.clientY, [
                    { label: 'Edit', primary: true, action: () => openEditModal(id) },
                    { label: 'Delete', danger: true, action: () => confirmAndDeletePreset(id) }
                ]);
            }
        });
    }

    // Core functionality
    function startPreset(id) {
        const presets = intervalTimerManager.getPresets();
        const preset = presets.find(p => p.id === id);
        if (!preset) return;
        intervalTimerManager.start(preset.steps, preset.soundId, preset.label, preset.id, preset.rounds ?? 1);
    }

    async function confirmAndDeletePreset(id) {
        const presets = intervalTimerManager.getPresets();
        const preset = presets.find(p => p.id === id);
        if (!preset) return;
        if (await confirmDelete(preset.label || 'Interval', 'Interval')) {
            selectedPresets.delete(id);
            intervalTimerManager.deletePreset(id);
            render();
        }
    }

    function openEditModal(id) {
        const presets = intervalTimerManager.getPresets();
        const preset = presets.find(p => p.id === id);
        if (!preset) return;

        let editSteps = preset.steps.map(s => ({ ...s }));
        let editRounds = Number.isInteger(preset.rounds) && preset.rounds >= 0 ? preset.rounds : 1;

        function renderEditSteps(overlay) {
            const listEl = overlay.querySelector('#modal-steps-list');
            const totalEl = overlay.querySelector('#modal-steps-total');
            if (!listEl) return;

            listEl.innerHTML = editSteps.map((step, i) => {
                const totalSecs = (step.hours || 0) * 3600 + (step.minutes || 0) * 60 + (step.seconds || 0);
                return `
                    <div class="interval-step-item interval-step-draggable" data-idx="${i}">
                        <span class="interval-step-number">${i + 1}</span>
                        <div class="interval-step-info">
                            <div class="interval-step-label interval-step-label-editable" data-idx="${i}" title="Click to rename">${escapeHtml(step.label || `Step ${i + 1}`)}</div>
                            <button type="button" class="interval-step-time interval-step-time-editable" data-idx="${i}" title="Click to edit duration">${formatTime(totalSecs)}</button>
                        </div>
                        <div class="interval-step-actions">
                            <button class="interval-step-action-btn modal-step-move-up" data-idx="${i}" title="Move up" ${i === 0 ? 'disabled' : ''}>▲</button>
                            <button class="interval-step-action-btn modal-step-move-down" data-idx="${i}" title="Move down" ${i === editSteps.length - 1 ? 'disabled' : ''}>▼</button>
                            <button class="interval-step-action-btn modal-step-copy" data-idx="${i}" title="Duplicate step">⧉</button>
                            <button class="interval-step-delete modal-step-delete" data-idx="${i}" title="Remove step">✕</button>
                        </div>
                        <div class="interval-drag-handle" draggable="true" title="Drag to reorder">≡</div>
                    </div>
                `;
            }).join('');

            if (totalEl) {
                totalEl.textContent = formatRoundsSummary(editSteps, editRounds);
            }

            attachInlineStepTimeEditors(listEl, editSteps, () => renderEditSteps(overlay));

            // Inline label editing
            listEl.querySelectorAll('.interval-step-label-editable').forEach(label => {
                label.onclick = (e) => {
                    e.stopPropagation();
                    const idx = parseInt(label.dataset.idx);
                    const input = document.createElement('input');
                    input.type = 'text';
                    input.className = 'interval-step-label-input';
                    input.value = editSteps[idx].label || '';
                    input.placeholder = `Step ${idx + 1}`;
                    input.maxLength = 200;
                    label.replaceWith(input);
                    input.focus();
                    input.select();

                    const commit = () => {
                        editSteps[idx].label = input.value.trim();
                        renderEditSteps(overlay);
                    };
                    input.addEventListener('blur', commit);
                    input.addEventListener('keydown', (ev) => {
                        if (ev.key === 'Enter') { ev.preventDefault(); input.blur(); }
                        if (ev.key === 'Escape') { ev.preventDefault(); input.value = editSteps[idx].label || ''; input.blur(); }
                    });
                };
            });

            listEl.querySelectorAll('.modal-step-delete').forEach(btn => {
                btn.onclick = (e) => {
                    e.stopPropagation();
                    const idx = parseInt(btn.dataset.idx);
                    editSteps.splice(idx, 1);
                    renderEditSteps(overlay);
                };
            });

            listEl.querySelectorAll('.modal-step-move-up').forEach(btn => {
                btn.onclick = (e) => {
                    e.stopPropagation();
                    const idx = parseInt(btn.dataset.idx);
                    if (idx > 0) {
                        [editSteps[idx - 1], editSteps[idx]] = [editSteps[idx], editSteps[idx - 1]];
                        renderEditSteps(overlay);
                    }
                };
            });

            listEl.querySelectorAll('.modal-step-move-down').forEach(btn => {
                btn.onclick = (e) => {
                    e.stopPropagation();
                    const idx = parseInt(btn.dataset.idx);
                    if (idx < editSteps.length - 1) {
                        [editSteps[idx], editSteps[idx + 1]] = [editSteps[idx + 1], editSteps[idx]];
                        renderEditSteps(overlay);
                    }
                };
            });

            listEl.querySelectorAll('.modal-step-copy').forEach(btn => {
                btn.onclick = (e) => {
                    e.stopPropagation();
                    if (editSteps.length >= LIMITS.MAX_INTERVAL_STEPS) {
                        showAlert(`Maximum of ${LIMITS.MAX_INTERVAL_STEPS} steps.`, 'Limit');
                        return;
                    }
                    const idx = parseInt(btn.dataset.idx);
                    const copy = { ...editSteps[idx] };
                    editSteps.splice(idx + 1, 0, copy);
                    renderEditSteps(overlay);
                };
            });
        }

        const LABEL_MAX = 30;
        const content = `
          <div class="modal-section">
              <div class="modal-row">
                  <span>Name</span>
                  <div class="label-input-wrapper">
                      <input type="text" id="modal-interval-name" value="${escapeHtml(preset.label || '')}" placeholder="Interval name" maxlength="${LABEL_MAX}">
                      <span class="label-char-counter" id="modal-interval-name-counter">${(preset.label || '').length}/${LABEL_MAX}</span>
                  </div>
              </div>
              <div class="modal-row">
                  <span>Sound</span>
                  <button id="modal-sound-trigger" class="sound-select-btn" data-sound="${preset.soundId}" title="${escapeHtml(audioManager.getSoundName(preset.soundId))}">
                      ${escapeHtml(audioManager.getSoundName(preset.soundId))}
                  </button>
                  <input type="hidden" id="modal-sound-value" value="${preset.soundId}">
              </div>
              <div class="modal-row">
                  <span>Repeat</span>
                  <select id="modal-interval-rounds" aria-label="Repeat rounds">
                      ${renderRoundsOptionsHTML(editRounds)}
                  </select>
              </div>
          </div>
          <div class="modal-section interval-modal-section">
              <div class="interval-modal-section-head">
                  <span class="section-title">Steps</span>
                  <span id="modal-steps-total" class="interval-modal-steps-total"></span>
              </div>
              <div id="modal-steps-list" class="interval-modal-steps"></div>
          </div>
          <div class="modal-section interval-modal-section">
              <div class="interval-modal-add-row">
                  <input type="number" id="modal-new-h" class="interval-time-input" min="0" max="23" value="0" placeholder="H" aria-label="Hours">
                  <span>:</span>
                  <input type="number" id="modal-new-m" class="interval-time-input" min="0" max="59" value="5" placeholder="M" aria-label="Minutes">
                  <span>:</span>
                  <input type="number" id="modal-new-s" class="interval-time-input" min="0" max="59" value="0" placeholder="S" aria-label="Seconds">
              </div>
              <div class="interval-modal-label-row">
                  <div class="label-input-wrapper">
                      <input type="text" id="modal-new-label" placeholder="Step name" maxlength="${LABEL_MAX}">
                      <span class="label-char-counter" id="modal-new-label-counter">0/${LABEL_MAX}</span>
                  </div>
                  <button id="modal-add-step-btn" class="interval-modal-add-btn">Add step</button>
              </div>
          </div>
        `;

        const overlay = showModal({
            title: 'Edit interval',
            content,
            onSave: (overlay) => {
                if (editSteps.length === 0) {
                    showAlert('Add at least one step.', 'Invalid Interval');
                    return false;
                }
                const name = overlay.querySelector('#modal-interval-name').value || 'Interval';
                const soundId = overlay.querySelector('#modal-sound-value').value;
                intervalTimerManager.updatePreset(id, { label: name, soundId, steps: editSteps, rounds: editRounds });
                render();
            }
        });

        if (!overlay) return;

        renderEditSteps(overlay);

        const roundsSelect = overlay.querySelector('#modal-interval-rounds');
        if (roundsSelect) {
            roundsSelect.onchange = (e) => {
                editRounds = Number(e.target.value);
                renderEditSteps(overlay);
            };
        }

        const intervalNameInput = overlay.querySelector('#modal-interval-name');
        const intervalNameCounter = overlay.querySelector('#modal-interval-name-counter');
        if (intervalNameInput && intervalNameCounter) {
            intervalNameInput.addEventListener('input', () => {
                const len = intervalNameInput.value.length;
                intervalNameCounter.textContent = `${len}/${LABEL_MAX}`;
                intervalNameCounter.classList.toggle('at-limit', len >= LABEL_MAX);
            });
        }

        const newLabelInput = overlay.querySelector('#modal-new-label');
        const newLabelCounter = overlay.querySelector('#modal-new-label-counter');
        if (newLabelInput && newLabelCounter) {
            newLabelInput.addEventListener('input', () => {
                const len = newLabelInput.value.length;
                newLabelCounter.textContent = `${len}/${LABEL_MAX}`;
                newLabelCounter.classList.toggle('at-limit', len >= LABEL_MAX);
            });
        }

        setupStepDragDelegation(overlay, '#modal-steps-list', () => editSteps, () => {
            renderEditSteps(overlay);
        });
        const soundTrigger = overlay.querySelector('#modal-sound-trigger');
        const soundValue = overlay.querySelector('#modal-sound-value');
        if (soundTrigger) {
            soundTrigger.onclick = () => {
                openSoundPicker(soundValue.value, (selectedId) => {
                    soundValue.value = selectedId;
                    soundTrigger.textContent = audioManager.getSoundName(selectedId);
                });
            };
        }

        const addStepBtn = overlay.querySelector('#modal-add-step-btn');
        if (addStepBtn) {
            addStepBtn.onclick = () => {
                if (editSteps.length >= LIMITS.MAX_INTERVAL_STEPS) {
                    showAlert(`Maximum of ${LIMITS.MAX_INTERVAL_STEPS} steps.`, 'Limit');
                    return;
                }
                const h = Number(overlay.querySelector('#modal-new-h').value);
                const m = Number(overlay.querySelector('#modal-new-m').value);
                const s = Number(overlay.querySelector('#modal-new-s').value);
                if (h * 3600 + m * 60 + s <= 0) {
                    showAlert('Set a time greater than 0.', 'Invalid');
                    return;
                }
                const label = overlay.querySelector('#modal-new-label').value || '';
                editSteps.push({ hours: h, minutes: m, seconds: s, label });
                overlay.querySelector('#modal-new-label').value = '';
                if (newLabelCounter) {
                    newLabelCounter.textContent = `0/${LABEL_MAX}`;
                    newLabelCounter.classList.remove('at-limit');
                }
                renderEditSteps(overlay);
            };
        }
    }

    function openReplaceModal(newPreset) {
        openReplaceIntervalModal(newPreset, () => {
            draftSteps = [];
            draftLabel = '';
            draftRounds = 1;
            saveDraft();
            render();
        });
    }

    // Render
    function render() {
        const state = intervalTimerManager.getState();

        // Nothing left to edit: leave edit mode
        if (isEditing && intervalTimerManager.getPresets().length === 0) {
            isEditing = false;
            selectedPresets.clear();
        }

        let newMode;
        if (state.isRunning || state.isPaused) {
            newMode = 'running';
        } else {
            newMode = 'picker';
        }

        if (newMode !== currentMode) {
            currentMode = newMode;
            if (currentMode === 'running') {
                initRunningView(state);
            } else {
                initPickerView();
            }
        } else {
            if (currentMode === 'running') {
                updateRunningView(state);
            } else {
                updatePickerView();
            }
        }
    }

    // Picker View (creation + preset list)
    function initPickerView() {
        const soundId = localStorage.getItem(STORAGE_KEYS.INTERVAL_SELECTED_SOUND) || audioManager.getLastUsedSound();

        container.innerHTML = `
      <div class="header">
        <button class="header-btn" id="edit-intervals-btn" style="visibility: hidden">${isEditing ? 'Done' : 'Edit'}</button>
        <h1>Intervals</h1>
        <div class="add-btn-container">
          <button class="header-btn" id="cancel-edit-interval-btn" style="display: none;">Cancel</button>
          <button class="header-btn" id="audio-settings-btn">Sound</button>
        </div>
      </div>
      <div class="timer-picker">
        <div class="picker-col">
           <input type="number" id="hours" class="timer-input" min="0" max="23" value="${draftPickerHours}">
           <div class="timer-label">hours</div>
        </div>
        <div class="picker-col">
           <input type="number" id="minutes" class="timer-input" min="0" max="59" value="${draftPickerMinutes}">
           <div class="timer-label">min</div>
        </div>
        <div class="picker-col">
           <input type="number" id="seconds" class="timer-input" min="0" max="59" value="${draftPickerSeconds}">
           <div class="timer-label">sec</div>
        </div>
      </div>

      <div class="modal-section" style="margin: 0 auto 15px;">
          <div class="modal-row">
              <span>Label</span>
              <div class="label-input-wrapper">
                  <input type="text" id="interval-label" value="${escapeHtml(draftLabel)}" placeholder="Step name" maxlength="30">
                  <span class="label-char-counter" id="interval-label-counter">${draftLabel.length}/30</span>
              </div>
          </div>
          <div class="modal-row">
              <span>Sound</span>
              <button id="interval-sound-trigger" class="sound-select-btn" data-sound="${soundId}" title="${escapeHtml(audioManager.getSoundName(soundId))}">
                  ${escapeHtml(audioManager.getSoundName(soundId))}
              </button>
              <input type="hidden" id="interval-sound-value" value="${soundId}">
          </div>
          <div class="modal-row">
              <span>Repeat</span>
              <select id="interval-rounds" aria-label="Repeat rounds">
                  ${renderRoundsOptionsHTML(draftRounds)}
              </select>
          </div>
      </div>

      <div class="interval-draft-actions">
          <button class="control-btn pause" id="add-step-btn">Add step</button>
          <button class="control-btn start" id="start-interval-btn" style="display: none;">Start</button>
          <button class="control-btn save-draft" id="save-interval-btn" style="display: none;">Save</button>
      </div>

      <div class="recents-container"></div>
`;
        // Listeners
        container.querySelector('#audio-settings-btn').onclick = () => openSoundSettingsModal(() => render());

        const soundTrigger = container.querySelector('#interval-sound-trigger');
        const soundValue = container.querySelector('#interval-sound-value');
        if (soundTrigger) {
            soundTrigger.onclick = () => {
                openSoundPicker(soundValue.value, (selectedId) => {
                    soundValue.value = selectedId;
                    soundTrigger.textContent = audioManager.getSoundName(selectedId);
                    localStorage.setItem(STORAGE_KEYS.INTERVAL_SELECTED_SOUND, selectedId);
                });
            };
        }

        const roundsSelect = container.querySelector('#interval-rounds');
        if (roundsSelect) {
            roundsSelect.onchange = (e) => {
                draftRounds = Number(e.target.value);
                saveDraft();
                renderDraftSteps();
            };
        }

        const hoursInput = container.querySelector('#hours');
        const minutesInput = container.querySelector('#minutes');
        const secondsInput = container.querySelector('#seconds');
        const labelInput = container.querySelector('#interval-label');

        const updateDraftState = () => {
            draftPickerHours = Number(hoursInput.value) || 0;
            draftPickerMinutes = Number(minutesInput.value) || 0;
            draftPickerSeconds = Number(secondsInput.value) || 0;
            draftLabel = labelInput.value || '';
            saveDraft();
        };

        if (labelInput) {
            labelInput.addEventListener('input', () => {
                updateDraftState();
                updateLabelCounter();
            });
        }

        attachTimeInputValidation(hoursInput, 23, { maxDigits: 2, onChange: updateDraftState });
        attachTimeInputValidation(minutesInput, 59, { maxDigits: 2, onChange: updateDraftState });
        attachTimeInputValidation(secondsInput, 59, { maxDigits: 2, onChange: updateDraftState });

        // Add step
        const addStepBtn = container.querySelector('#add-step-btn');
        if (addStepBtn) {
            addStepBtn.onclick = () => {
                if (draftSteps.length >= LIMITS.MAX_INTERVAL_STEPS) {
                    showAlert(`Maximum of ${LIMITS.MAX_INTERVAL_STEPS} steps allowed.`, 'Limit Reached');
                    return;
                }
                const h = Number(hoursInput.value);
                const m = Number(minutesInput.value);
                const s = Number(secondsInput.value);
                if (h * 3600 + m * 60 + s <= 0) {
                    showAlert('Set a time greater than 0.', 'Invalid');
                    return;
                }
                const label = container.querySelector('#interval-label').value || '';
                draftSteps.push({ hours: h, minutes: m, seconds: s, label });

                draftPickerHours = h;
                draftPickerMinutes = m;
                draftPickerSeconds = s;
                draftLabel = '';

                saveDraft();
                renderDraftSteps();
            };
        }

        // Start
        const startIntervalBtn = container.querySelector('#start-interval-btn');
        if (startIntervalBtn) {
            startIntervalBtn.onclick = () => {
                if (draftSteps.length === 0) return;
                const soundId = container.querySelector('#interval-sound-value').value;
                intervalTimerManager.start(draftSteps, soundId, '', null, draftRounds);
                draftSteps = [];
                draftLabel = '';
                draftRounds = 1;
                saveDraft();
            };
        }

        // Save
        const saveIntervalBtn = container.querySelector('#save-interval-btn');
        if (saveIntervalBtn) {
            saveIntervalBtn.onclick = () => {
                if (draftSteps.length === 0) return;
                const soundId = container.querySelector('#interval-sound-value').value;

                const saveOverlay = showModal({
                    title: 'Save Interval',
                    content: `
                        <div class="modal-section">
                            <div class="modal-row">
                                <span>Name</span>
                                <div class="label-input-wrapper">
                                    <input type="text" id="interval-preset-name" placeholder="Interval name" maxlength="30">
                                    <span class="label-char-counter" id="interval-preset-name-counter">0/30</span>
                                </div>
                            </div>
                        </div>
                    `,
                    onSave: (overlay) => {
                        const name = overlay.querySelector('#interval-preset-name').value || 'Interval';
                        const presetData = {
                            label: name,
                            soundId,
                            steps: [...draftSteps],
                            rounds: draftRounds
                        };
                        const result = intervalTimerManager.addPreset(presetData);
                        if (result.success) {
                            showAlert('Interval saved!', 'Success');
                            draftSteps = [];
                            draftLabel = '';
                            draftRounds = 1;
                            saveDraft();
                            render();
                        } else {
                            overlay.close();
                            openReplaceModal(presetData);
                        }
                    }
                });

                if (saveOverlay) {
                    const presetNameInput = saveOverlay.querySelector('#interval-preset-name');
                    const presetNameCounter = saveOverlay.querySelector('#interval-preset-name-counter');
                    if (presetNameInput && presetNameCounter) {
                        presetNameInput.addEventListener('input', () => {
                            const len = presetNameInput.value.length;
                            presetNameCounter.textContent = `${len}/30`;
                            presetNameCounter.classList.toggle('at-limit', len >= 30);
                        });
                    }
                }
            };
        }

        renderDraftSteps();
        updatePresetsSection();
        updateHeaderState();
    }

    function updateLabelCounter() {
        const labelInput = container.querySelector('#interval-label');
        const counter = container.querySelector('#interval-label-counter');
        const len = labelInput.value.length;
        counter.textContent = `${len}/30`;
        counter.classList.toggle('at-limit', len >= 30);
    }

    function updatePickerView() {
        const roundsSelect = container.querySelector('#interval-rounds');
        if (roundsSelect && Number(roundsSelect.value) !== draftRounds) {
            roundsSelect.value = String(draftRounds);
        }
        renderDraftSteps();
        updatePresetsSection();
        updateHeaderState();
    }

    // Draft steps (in recents)
    function renderDraftSteps() {
        const recentsContainer = container.querySelector('.recents-container');
        const startIntervalBtn = container.querySelector('#start-interval-btn');
        const saveIntervalBtn = container.querySelector('#save-interval-btn');
        const labelInput = container.querySelector('#interval-label');

        if (!recentsContainer) return;

        // Adding a step or saving the interval clears the label
        if (labelInput && labelInput.value !== draftLabel) {
            labelInput.value = draftLabel;
            updateLabelCounter();
        }

        if (draftSteps.length === 0) {
            if (startIntervalBtn) startIntervalBtn.style.display = 'none';
            if (saveIntervalBtn) saveIntervalBtn.style.display = 'none';
            // Show presets instead of the placeholder if any exist
            updatePresetsSection();
            return;
        }

        const stepsHTML = draftSteps.map((step, i) => {
            const totalSecs = (step.hours || 0) * 3600 + (step.minutes || 0) * 60 + (step.seconds || 0);
            return `
                <div class="interval-step-item interval-step-draggable" data-step-index="${i}">
                    <span class="interval-step-number">${i + 1}</span>
                    <div class="interval-step-info">
                        <div class="interval-step-label interval-step-label-editable" data-step-index="${i}" title="Click to rename">${escapeHtml(step.label || `Step ${i + 1}`)}</div>
                        <button type="button" class="interval-step-time interval-step-time-editable" data-step-index="${i}" title="Click to edit duration">${formatTime(totalSecs)}</button>
                    </div>
                    <div class="interval-step-actions">
                        <button class="interval-step-action-btn draft-step-move-up" data-step-index="${i}" title="Move up" ${i === 0 ? 'disabled' : ''}>▲</button>
                        <button class="interval-step-action-btn draft-step-move-down" data-step-index="${i}" title="Move down" ${i === draftSteps.length - 1 ? 'disabled' : ''}>▼</button>
                        <button class="interval-step-action-btn draft-step-copy" data-step-index="${i}" title="Duplicate step">⧉</button>
                        <button class="interval-step-delete" data-step-index="${i}" title="Remove step">✕</button>
                    </div>
                    <div class="interval-drag-handle" draggable="true" title="Drag to reorder">≡</div>
                </div>
                    `;
        }).join('');

        recentsContainer.innerHTML = `
            <div class="recents-section">
                <div class="interval-total-time" style="text-align: center; padding: 8px 0;">${formatRoundsSummary(draftSteps, draftRounds)}</div>
                <div class="alarm-list">
                    ${stepsHTML}
                </div>
            </div>
        `;

        if (startIntervalBtn) startIntervalBtn.style.display = '';
        if (saveIntervalBtn) saveIntervalBtn.style.display = '';

        attachInlineStepTimeEditors(recentsContainer, draftSteps, () => {
            saveDraft();
            renderDraftSteps();
        });

        // Inline label editing for draft steps
        recentsContainer.querySelectorAll('.interval-step-label-editable').forEach(label => {
            label.onclick = (e) => {
                e.stopPropagation();
                const idx = parseInt(label.dataset.stepIndex);
                const input = document.createElement('input');
                input.type = 'text';
                input.className = 'interval-step-label-input';
                input.value = draftSteps[idx].label || '';
                input.placeholder = `Step ${idx + 1}`;
                input.maxLength = 200;
                label.replaceWith(input);
                input.focus();
                input.select();

                const commit = () => {
                    draftSteps[idx].label = input.value.trim();
                    saveDraft();
                    renderDraftSteps();
                };
                input.addEventListener('blur', commit);
                input.addEventListener('keydown', (ev) => {
                    if (ev.key === 'Enter') { ev.preventDefault(); input.blur(); }
                    if (ev.key === 'Escape') { input.value = draftSteps[idx].label || ''; input.blur(); }
                });
            };
        });

        recentsContainer.querySelectorAll('.interval-step-delete').forEach(btn => {
            btn.onclick = (e) => {
                e.stopPropagation();
                const idx = parseInt(btn.dataset.stepIndex);
                draftSteps.splice(idx, 1);
                saveDraft();
                renderDraftSteps();
            };
        });

        recentsContainer.querySelectorAll('.draft-step-move-up').forEach(btn => {
            btn.onclick = (e) => {
                e.stopPropagation();
                const idx = parseInt(btn.dataset.stepIndex);
                if (idx > 0) {
                    [draftSteps[idx - 1], draftSteps[idx]] = [draftSteps[idx], draftSteps[idx - 1]];
                    saveDraft();
                    renderDraftSteps();
                }
            };
        });

        recentsContainer.querySelectorAll('.draft-step-move-down').forEach(btn => {
            btn.onclick = (e) => {
                e.stopPropagation();
                const idx = parseInt(btn.dataset.stepIndex);
                if (idx < draftSteps.length - 1) {
                    [draftSteps[idx], draftSteps[idx + 1]] = [draftSteps[idx + 1], draftSteps[idx]];
                    saveDraft();
                    renderDraftSteps();
                }
            };
        });

        recentsContainer.querySelectorAll('.draft-step-copy').forEach(btn => {
            btn.onclick = (e) => {
                e.stopPropagation();
                if (draftSteps.length >= LIMITS.MAX_INTERVAL_STEPS) {
                    showAlert(`Maximum of ${LIMITS.MAX_INTERVAL_STEPS} steps allowed.`, 'Limit Reached');
                    return;
                }
                const idx = parseInt(btn.dataset.stepIndex);
                const copy = { ...draftSteps[idx] };
                draftSteps.splice(idx + 1, 0, copy);
                saveDraft();
                renderDraftSteps();
            };
        });
    }

    // Presets section (when there are no draft steps)    
    function updatePresetsSection() {
        const recentsContainer = container.querySelector('.recents-container');
        if (!recentsContainer) return;

        // If there are draft steps, renderDraftSteps handles it
        if (draftSteps.length > 0) return;

        const presets = intervalTimerManager.getPresets();

        if (presets.length === 0) {
            recentsContainer.innerHTML = `
                <div class="recents-section">
                    <p style="text-align:center; color:var(--text-secondary); margin-top:20px;">Set a duration and add your first step.</p>
                </div>
                    `;
            return;
        }

        const presetsHTML = presets.map(preset => renderPresetItem(preset)).join('');

        recentsContainer.innerHTML = `
                <div class="recents-section">
                    <div class="alarm-list ${isEditing ? 'edit-mode' : ''}">
                        ${presetsHTML}
                    </div>
                </div>
                    `;
    }

    function updateHeaderState() {
        const editBtn = container.querySelector('#edit-intervals-btn');
        const audioBtn = container.querySelector('#audio-settings-btn');
        const cancelBtn = container.querySelector('#cancel-edit-interval-btn');

        if (editBtn) {
            const presets = intervalTimerManager.getPresets();
            editBtn.style.visibility = presets.length > 0 ? 'visible' : 'hidden';
            editBtn.textContent = isEditing ? (selectedPresets.size > 0 ? `Delete (${selectedPresets.size})` : 'Done') : 'Edit';
            editBtn.classList.toggle('danger', isEditing && selectedPresets.size > 0);
        }
        if (audioBtn) audioBtn.style.display = isEditing ? 'none' : '';
        if (cancelBtn) cancelBtn.style.display = isEditing ? '' : 'none';
    }

    function renderPresetItem(preset) {
        const summary = formatRoundsSummary(preset.steps, preset.rounds ?? 1);

        return `
            <div class="alarm-item recent-item swipe-container ${selectedPresets.has(preset.id) ? 'selected' : ''}" style="position:relative;">
                <div class="swipe-content">
                    ${isEditing ? `<button class="delete-clock-btn delete-recent-btn" data-id="${preset.id}">−</button><input type="checkbox" class="select-checkbox" data-id="${preset.id}" ${selectedPresets.has(preset.id) ? 'checked' : ''}>` : ''}
                    <div class="alarm-info recent-item-info" role="button" tabindex="0" data-id="${preset.id}" data-type="interval" style="padding-left: ${isEditing ? '40px' : '0'}; transition: padding 0.3s; cursor: pointer; width: 100%;">
                        <span class="alarm-time" style="font-size: 32px;">${escapeHtml(preset.label || 'Interval')}</span>
                        <span class="alarm-label">
                            ${summary}
                        </span>
                    </div>
                    ${!isEditing ? `
                        <div style="display: flex; align-items: center; gap: 6px;">
                            <button class="control-btn start recent-item-play" data-id="${preset.id}" data-type="interval" style="width: 40px; height: 40px; min-width: 40px; padding: 0 0 0 3px; display: flex; align-items: center; justify-content: center;">
                                ▶
                            </button>
                        </div>
                    ` : `<div style="width: 40px;"></div>`}
                </div>
                <button class="swipe-delete-btn"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg></button>
            </div>
        `;
    }

    function formatRunningCounter(state) {
        const step = `${state.currentStepIndex + 1} of ${state.totalStepsCount}`;
        if (state.totalRounds === 1) return `Step ${step}`;
        const round = state.totalRounds === 0 ? state.currentRound : `${state.currentRound} of ${state.totalRounds}`;
        return `Round ${round}, step ${step}`;
    }

    // Running View
    function initRunningView(state) {
        container.innerHTML = `
            <div class="header">
        <button class="header-btn" style="visibility: hidden;" tabindex="-1" aria-hidden="true"></button>
        <h1>Interval</h1>
        <div class="add-btn-container">
          <button class="header-btn" id="audio-settings-btn">Sound</button>
        </div>
    </div>
    <div class="interval-step-progress">
        <div class="step-label" id="interval-step-label">${escapeHtml(state.currentStepLabel || `Step ${state.currentStepIndex + 1}`)}</div>
        <div class="step-counter" id="interval-step-counter">${formatRunningCounter(state)}</div>
    </div>
    <div class="interval-step-dots" id="interval-step-dots">
        ${state.steps.map((_, i) => `<span class="dot ${i < state.currentStepIndex ? 'completed' : ''} ${i === state.currentStepIndex ? 'active' : ''}"></span>`).join('')}
    </div>
    <div class="timer-display-container">
        <svg class="progress-ring" viewBox="0 0 300 300">
          <circle
            class="progress-ring__track"
            stroke-width="8"
            fill="transparent"
            r="${radius}"
            cx="150"
            cy="150"
          />
          <circle
            class="progress-ring__circle"
            stroke="var(--accent-orange)"
            stroke-width="8"
            stroke-linecap="round"
            fill="transparent"
            r="${radius}"
            cx="150"
            cy="150"
            style="stroke-dasharray: ${circumference} ${circumference}; stroke-dashoffset: ${circumference};"
          />
        </svg>
        <div class="timer-display-text">${formatTime(state.remainingSeconds)}</div>
    </div>
    <div class="controls interval-controls">
        <button class="control-btn stop" id="interval-cancel-btn">Cancel</button>
        <button class="control-btn reset interval-step-btn" id="interval-prev-btn" title="Previous step" aria-label="Previous step">⏮</button>
        <button class="control-btn reset interval-step-btn" id="interval-skip-btn" title="Next step" aria-label="Next step">⏭</button>
        <button class="control-btn ${state.isPaused ? 'start' : 'pause'}" id="interval-pause-btn">
          ${state.isPaused ? 'Resume' : 'Pause'}
        </button>
    </div>
    <div class="interval-upcoming" id="interval-upcoming">
        ${renderUpcomingSteps(state)}
    </div>
`;
        container.querySelector('#interval-cancel-btn').onclick = () => {
            // Starting an unsaved interval empties the draft: put its steps back instead of losing them
            const { activePresetId, steps, totalRounds } = intervalTimerManager.getState();
            if (!activePresetId && draftSteps.length === 0) {
                draftSteps = steps.map(step => ({ ...step }));
                draftRounds = totalRounds;
                saveDraft();
            }
            intervalTimerManager.cancel();
        };
        container.querySelector('#interval-prev-btn').onclick = () => intervalTimerManager.previousStep();
        container.querySelector('#interval-skip-btn').onclick = () => intervalTimerManager.skipStep();
        container.querySelector('#interval-pause-btn').onclick = () => {
            if (intervalTimerManager.getState().isPaused) {
                intervalTimerManager.resume();
            } else {
                intervalTimerManager.pause();
            }
        };
        container.querySelector('#audio-settings-btn').onclick = () => openSoundSettingsModal(() => render());

        updateProgress(state.remainingSeconds, state.totalSecondsCurrentStep);
        lastRenderedPosition = positionOf(state);
    }

    const positionOf = (state) => `${state.currentRound}/${state.currentStepIndex}`;

    function updateRunningView(state) {
        const display = container.querySelector('.timer-display-text');
        if (display) display.textContent = formatTime(state.remainingSeconds);

        updateProgress(state.remainingSeconds, state.totalSecondsCurrentStep);

        const stepLabel = container.querySelector('#interval-step-label');
        if (stepLabel) stepLabel.textContent = state.currentStepLabel || `Step ${state.currentStepIndex + 1}`;

        const stepCounter = container.querySelector('#interval-step-counter');
        if (stepCounter) stepCounter.textContent = formatRunningCounter(state);

        const dotsEl = container.querySelector('#interval-step-dots');
        if (dotsEl) {
            const dots = dotsEl.children;
            if (dots.length === state.steps.length) {
                Array.from(dots).forEach((dot, i) => {
                    const isCompleted = i < state.currentStepIndex;
                    const isActive = i === state.currentStepIndex;
                    if (isCompleted && !dot.classList.contains('completed')) dot.classList.add('completed');
                    if (isActive && !dot.classList.contains('active')) dot.classList.add('active');
                    if (!isActive && dot.classList.contains('active')) dot.classList.remove('active');
                    if (!isCompleted && dot.classList.contains('completed')) dot.classList.remove('completed');
                });
            } else {
                dotsEl.innerHTML = state.steps.map((_, i) =>
                    `<span class="dot ${i < state.currentStepIndex ? 'completed' : ''} ${i === state.currentStepIndex ? 'active' : ''}"></span>`
                ).join('');
            }
        }

        const pauseBtn = container.querySelector('#interval-pause-btn');
        if (pauseBtn) {
            pauseBtn.textContent = state.isPaused ? 'Resume' : 'Pause';
            pauseBtn.className = `control-btn ${state.isPaused ? 'start' : 'pause'}`;
        }

        // Only rebuild the upcoming list when the step changes, not on every tick
        if (positionOf(state) !== lastRenderedPosition) {
            const upcomingEl = container.querySelector('#interval-upcoming');
            if (upcomingEl) upcomingEl.innerHTML = renderUpcomingSteps(state);
            lastRenderedPosition = positionOf(state);
        }
    }

    function renderUpcomingSteps(state) {
        // On the last step of a round, what comes next is the following round
        const isLastStep = state.currentStepIndex >= state.totalStepsCount - 1;
        const hasNextRound = state.totalRounds === 0 || state.currentRound < state.totalRounds;
        if (isLastStep && !hasNextRound) return '';

        const firstIndex = isLastStep ? 0 : state.currentStepIndex + 1;
        const upcoming = state.steps.slice(firstIndex);
        return `
                <div class="interval-upcoming-title">${isLastStep ? `Up next, round ${state.currentRound + 1}` : 'Up next'}</div>
                ${upcoming.map((step, i) => {
            const realIndex = firstIndex + i;
            const totalSecs = (step.hours || 0) * 3600 + (step.minutes || 0) * 60 + (step.seconds || 0);
            return `
                    <div class="interval-step-item ${i === 0 ? 'next-step' : ''}">
                        <span class="interval-step-number">${realIndex + 1}</span>
                        <div class="interval-step-info">
                            <div class="interval-step-label">${escapeHtml(step.label || `Step ${realIndex + 1}`)}</div>
                            <div class="interval-step-time">${formatTime(totalSecs)}</div>
                        </div>
                    </div>
                `;
        }).join('')
            }
                    `;
    }

    function updateProgress(remaining, total) {
        const circle = container.querySelector('.progress-ring__circle');
        if (!circle) return;
        const progress = total > 0 ? remaining / total : 0;
        const offset = circumference - (progress * circumference);
        circle.style.strokeDashoffset = offset;
    }

    // Listeners
    function onIntervalUpdated() {
        render();
    }

    function onPresetsUpdated() {
        render();
    }

    document.addEventListener('interval-timer-updated', onIntervalUpdated);
    document.addEventListener('interval-timer-finished', onIntervalUpdated);
    document.addEventListener('interval-presets-updated', onPresetsUpdated);

    render();

    return {
        element: container,
        cleanup: () => {
            document.removeEventListener('interval-timer-updated', onIntervalUpdated);
            document.removeEventListener('interval-timer-finished', onIntervalUpdated);
            document.removeEventListener('interval-presets-updated', onPresetsUpdated);
            swipe.destroy();
        }
    };
}

// Picker shown when the saved intervals are full: replace one of them with newPreset
function openReplaceIntervalModal(newPreset, onReplaced) {
    const presets = intervalTimerManager.getPresets();
    const content = `
        <div class="replace-interval-intro">
            <p>All ${LIMITS.MAX_INTERVAL_PRESETS} saved slots are used. Choose an interval to replace.</p>
        </div>
        <div class="replace-timer-list" style="max-height: 300px; overflow-y: auto;">
            ${presets.map(s => `
                    <div class="replace-item" data-id="${s.id}" style="padding: 12px; margin-bottom: 8px; background: var(--bg-secondary); border-radius: 12px; cursor: pointer;">
                        <div class="alarm-info">
                            <span class="alarm-time" style="font-size: 20px;">${escapeHtml(s.label || 'Interval')}</span>
                            <span class="alarm-label" style="font-size: 14px;">${formatRoundsSummary(s.steps, s.rounds ?? 1)}</span>
                        </div>
                    </div>
                `).join('')}
        </div>
    `;

    const overlay = showModal({
        title: 'Replace a saved interval',
        content,
        onSave: () => { }
    });

    // Use direct overlay reference
    const saveBtn = overlay.querySelector('.save');
    if (saveBtn) saveBtn.style.display = 'none';

    overlay.querySelectorAll('.replace-item').forEach(item => {
        item.onclick = () => {
            intervalTimerManager.replacePreset(item.dataset.id, newPreset);
            overlay.close();
            showAlert('Interval replaced!', 'Success');
            if (onReplaced) onReplaced();
        };
    });
}

// Ask for a name and save a finished interval that wasn't a saved preset (Save in its finish overlay)
export function promptSaveInterval({ steps, soundId, rounds = 1 }) {
    const overlay = showModal({
        title: 'Save Interval',
        content: `
            <div class="modal-section">
                <div class="modal-row">
                    <span>Name</span>
                    <div class="label-input-wrapper">
                        <input type="text" id="finish-interval-name" placeholder="Interval name" maxlength="30">
                        <span class="label-char-counter" id="finish-interval-name-counter">0/30</span>
                    </div>
                </div>
            </div>
        `,
        onSave: (saveOverlay) => {
            const name = saveOverlay.querySelector('#finish-interval-name').value || 'Interval';
            const presetData = { label: name, soundId, steps, rounds };
            const result = intervalTimerManager.addPreset(presetData);
            if (result.success) {
                showAlert('Interval saved!', 'Success');
            } else {
                saveOverlay.close();
                openReplaceIntervalModal(presetData);
            }
        }
    });

    const nameInput = overlay.querySelector('#finish-interval-name');
    const nameCounter = overlay.querySelector('#finish-interval-name-counter');
    nameInput.addEventListener('input', () => {
        const len = nameInput.value.length;
        nameCounter.textContent = `${len}/30`;
        nameCounter.classList.toggle('at-limit', len >= 30);
    });
    nameInput.focus();
}
