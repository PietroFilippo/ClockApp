
import { timerManager } from '../modules/TimerManager.js';
import { audioManager } from '../utils/AudioManager.js';
import { showModal } from '../utils/modal.js';
import { showAlert, confirmDelete } from '../utils/notification.js';
import { escapeHtml } from '../utils/sanitize.js';
import { openSoundPicker } from '../utils/SoundPicker.js';
import { openSoundSettingsModal } from '../utils/SoundSettingsModal.js';
import { contextMenu } from '../utils/contextMenu.js';
import { STORAGE_KEYS, LIMITS } from '../utils/constants.js';
import { SwipeToDelete } from '../utils/SwipeToDelete.js';
import { formatTime, formatClockString, attachTimeInputValidation } from '../utils/time.js';
import { isWindowVisible } from '../utils/visibility.js';

const QUICK_PRESETS = [
    { label: '1m', h: 0, m: 1, s: 0 },
    { label: '5m', h: 0, m: 5, s: 0 },
    { label: '10m', h: 0, m: 10, s: 0 },
    { label: '15m', h: 0, m: 15, s: 0 },
    { label: '30m', h: 0, m: 30, s: 0 },
    { label: '1h', h: 1, m: 0, s: 0 }
];

function formatTimerEndTime(timer) {
    const endMs = (!timer.isPaused && Number.isFinite(timer.endsAt))
        ? timer.endsAt
        : Date.now() + (timer.remainingMs ?? timer.remainingSeconds * 1000);
    return formatClockString(new Date(endMs));
}

function renderQuickPresetsHTML() {
    return `
      <div class="timer-quick-presets" aria-label="Quick durations">
        ${QUICK_PRESETS.map(p =>
            `<button type="button" class="timer-preset-chip" data-h="${p.h}" data-m="${p.m}" data-s="${p.s}">${p.label}</button>`
        ).join('')}
      </div>
    `;
}

export function Timer() {
    const container = document.createElement('div');
    container.className = 'view-container';

    const detailRadius = 140;
    const detailCircumference = detailRadius * 2 * Math.PI;

    // Card ring constants
    const cardRadius = 18;
    const cardCircumference = cardRadius * 2 * Math.PI;

    let isEditing = false;
    let recents = [];
    let savedTimers = [];
    let selectedRecents = new Set();
    let currentMode = null;
    let selectedTimerId = null; // which timer is shown in the detail view
    let activeTab = localStorage.getItem(STORAGE_KEYS.TIMER_ACTIVE_TAB) || 'recents';

    initDelegatedListeners();

    const swipe = new SwipeToDelete({
        container,
        itemSelector: '.alarm-item',
        onDelete: async (item) => {
            const info = item.querySelector('.recent-item-info');
            if (!info) return;
            const id = info.dataset.id;
            const type = info.dataset.type;
            if (type === 'saved') {
                await confirmAndDeleteSaved(id);
            } else {
                await confirmAndDeleteRecent(id);
            }
        },
        isDisabled: () => isEditing
    });

    function loadRecents() {
        recents = timerManager.getRecents();
    }

    function loadSaved() {
        savedTimers = timerManager.getSaved();
    }

    // Main Render
    function render() {
        loadRecents();
        loadSaved();

        // Determine which mode to show
        let newMode;
        if (selectedTimerId && timerManager.getTimer(selectedTimerId)) {
            newMode = 'detail';
        } else {
            if (currentMode === 'detail') {
                selectedTimerId = null;
            }
            newMode = 'list';
        }

        if (newMode !== currentMode) {
            currentMode = newMode;
            if (currentMode === 'detail') {
                initDetailView();
            } else {
                initListView();
            }
        } else {
            if (currentMode === 'detail') {
                updateDetailView();
            } else {
                updateListView();
            }
        }
    }

    // Delegated Listeners
    function initDelegatedListeners() {
        container.addEventListener('click', async (e) => {
            const target = e.target;

            // Tab switching
            if (target.closest('.timer-tab')) {
                const tab = target.closest('.timer-tab');
                const newTab = tab.dataset.tab;
                if (newTab && newTab !== activeTab) {
                    activeTab = newTab;
                    localStorage.setItem(STORAGE_KEYS.TIMER_ACTIVE_TAB, activeTab);
                    isEditing = false;
                    selectedRecents.clear();
                    updateRecentsSection();
                    updateListHeaderState();
                }
                return;
            }

            // Edit Toggle
            if (target.closest('#edit-recents-btn')) {
                if (isEditing && selectedRecents.size > 0) {
                    const count = selectedRecents.size;
                    if (await confirmDelete(`${count} timer${count > 1 ? 's' : ''}`, 'Selected')) {
                        for (const id of selectedRecents) {
                            if (activeTab === 'saved') {
                                timerManager.deleteSavedTimer(id);
                            } else {
                                timerManager.deleteRecentTimer(id);
                            }
                        }
                        selectedRecents.clear();
                        render();
                    }
                } else {
                    isEditing = !isEditing;
                    selectedRecents.clear();
                    updateRecentsSection();
                    updateListHeaderState();
                }
                return;
            }

            // Cancel Edit
            if (target.closest('#cancel-edit-timer-btn')) {
                isEditing = false;
                selectedRecents.clear();
                updateRecentsSection();
                updateListHeaderState();
                return;
            }

            // Checkbox in edit mode
            if (target.classList.contains('select-checkbox')) {
                e.stopPropagation();
                const id = target.dataset.id;
                if (target.checked) {
                    selectedRecents.add(id);
                } else {
                    selectedRecents.delete(id);
                }
                const item = target.closest('.alarm-item');
                if (item) item.classList.toggle('selected', target.checked);
                updateListHeaderState();
                return;
            }

            // Play button on recent/saved item
            if (target.closest('.recent-item-play')) {
                e.stopPropagation();
                const btn = target.closest('.recent-item-play');
                const id = btn.dataset.id;
                const type = btn.dataset.type;
                if (type === 'saved') {
                    startSaved(id);
                } else {
                    startRecent(id);
                }
                return;
            }

            // Save timer button (bookmark)
            if (target.closest('.save-timer-btn')) {
                e.stopPropagation();
                const btn = target.closest('.save-timer-btn');
                const id = btn.dataset.id;
                saveRecentTimer(id);
                return;
            }

            // Delete button (edit mode)
            if (target.closest('.delete-recent-btn')) {
                e.stopPropagation();
                const btn = target.closest('.delete-recent-btn');
                const id = btn.dataset.id;
                if (activeTab === 'saved') {
                    await confirmAndDeleteSaved(id);
                } else {
                    await confirmAndDeleteRecent(id);
                }
                return;
            }

            // Pause/resume button on the card
            if (target.closest('.timer-card-btn.pause-resume')) {
                e.stopPropagation();
                const btn = target.closest('.timer-card-btn.pause-resume');
                const timerId = btn.dataset.timerId;
                const timer = timerManager.getTimer(timerId);
                if (timer) {
                    if (timer.isPaused) {
                        timerManager.resume(timerId);
                    } else {
                        timerManager.pause(timerId);
                    }
                }
                return;
            }

            // Cancel button on the card
            if (target.closest('.timer-card-btn.cancel-timer')) {
                e.stopPropagation();
                const btn = target.closest('.timer-card-btn.cancel-timer');
                const timerId = btn.dataset.timerId;
                timerManager.cancel(timerId);
                return;
            }

            // Go to the detail view
            if (target.closest('.timer-card') && !target.closest('.timer-card-btn')) {
                const card = target.closest('.timer-card');
                const timerId = card.dataset.timerId;
                if (timerId && timerManager.getTimer(timerId)) {
                    selectedTimerId = timerId;
                    currentMode = null; // force re-init
                    render();
                }
                return;
            }

            // Add timer button (+)
            if (target.closest('.add-timer-btn')) {
                e.stopPropagation();
                openAddTimerModal();
                return;
            }

            // Back button (detail view)
            if (target.closest('.timer-back-btn')) {
                selectedTimerId = null;
                currentMode = null; // force re-init
                render();
                return;
            }

            // Cancel button (detail view)
            if (target.closest('#detail-cancel-btn')) {
                const timerId = selectedTimerId;
                selectedTimerId = null;
                currentMode = null;
                timerManager.cancel(timerId);
                render();
                return;
            }

            // Pause/resume button (detail view)
            if (target.closest('#detail-pause-btn')) {
                toggleDetailPause();
                return;
            }

            // Edit active timer button or label (detail view)
            if (target.closest('#edit-active-timer-btn') || target.closest('.timer-detail-label')) {
                if (selectedTimerId) openEditActiveTimerModal(selectedTimerId);
                return;
            }

            // Quick +1 min (detail view)
            if (target.closest('#detail-add-min-btn')) {
                if (selectedTimerId) timerManager.addTime(selectedTimerId, 60);
                return;
            }

            // Quick reset (detail view)
            if (target.closest('#detail-reset-btn')) {
                if (selectedTimerId) timerManager.reset(selectedTimerId);
                return;
            }

            // Click on recent/saved item (edit or start)
            const recentInfo = target.closest('.recent-item-info');
            if (recentInfo) {
                const id = recentInfo.dataset.id;
                const type = recentInfo.dataset.type;
                if (isEditing) {
                    openTimerEditModal(id, type === 'saved' ? 'saved' : 'recent');
                } else {
                    if (type === 'saved') {
                        startSaved(id);
                    } else {
                        startRecent(id);
                    }
                }
            }
        });

        container.addEventListener('contextmenu', (e) => {
            const activeCard = e.target.closest('.timer-card');
            if (activeCard) {
                e.preventDefault();
                const timerId = activeCard.dataset.timerId;
                const timer = timerManager.getTimer(timerId);
                if (!timer) return;

                contextMenu.show(e.clientX, e.clientY, [
                    { label: 'Edit', primary: true, action: () => openEditActiveTimerModal(timerId) },
                    { label: '+1 min', action: () => timerManager.addTime(timerId, 60) },
                    { label: 'Reset', action: () => timerManager.reset(timerId) },
                    {
                        label: timer.isPaused ? 'Resume' : 'Pause',
                        action: () => timer.isPaused ? timerManager.resume(timerId) : timerManager.pause(timerId)
                    },
                    { label: 'Cancel', danger: true, action: () => timerManager.cancel(timerId) }
                ]);
                return;
            }

            const recentInfo = e.target.closest('.recent-item-info');
            if (recentInfo) {
                e.preventDefault();
                const id = recentInfo.dataset.id;
                const type = recentInfo.dataset.type;

                const items = [
                    {
                        label: 'Edit',
                        primary: true,
                        action: () => openTimerEditModal(id, type)
                    },
                    {
                        label: 'Delete',
                        danger: true,
                        action: () => type === 'saved' ? confirmAndDeleteSaved(id) : confirmAndDeleteRecent(id)
                    }
                ];

                if (type === 'recent') {
                    items.splice(1, 0, {
                        label: 'Save',
                        action: () => saveRecentTimer(id)
                    });
                }

                contextMenu.show(e.clientX, e.clientY, items);
            }
        });
    }

    // List View
    function initListView() {
        const activeTimers = timerManager.getAllTimers();
        const canAddMore = activeTimers.length < LIMITS.MAX_ACTIVE_TIMERS;
        const hasListItems = activeTab === 'saved' ? savedTimers.length > 0 : recents.length > 0;

        container.innerHTML = `
      <div class="header">
        <button class="header-btn" id="edit-recents-btn" style="visibility: ${hasListItems ? 'visible' : 'hidden'}">${isEditing ? 'Done' : 'Edit'}</button>
        <h1>Timers</h1>
        <div class="add-btn-container">
          <button class="header-btn" id="cancel-edit-timer-btn" style="display: none;">Cancel</button>
          <button class="header-btn" id="audio-settings-btn">Sound</button>
          <button class="add-timer-btn header-icon-btn" title="New timer" aria-label="New timer" ${!canAddMore ? 'disabled' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>
        </div>
      </div>
      <div class="active-timers-section"></div>
      <div class="recents-container"></div>
    `;

        container.querySelector('#audio-settings-btn').onclick = () => openSoundSettingsModal(() => render());

        renderActiveTimers();
        updateRecentsSection();
        updateListHeaderState();
    }

    function updateListView() {
        renderActiveTimers();
        updateListHeaderState();
    }

    function renderActiveTimers() {
        const section = container.querySelector('.active-timers-section');
        if (!section) return;

        const activeTimers = timerManager.getAllTimers();

        if (activeTimers.length === 0) {
            // Show the inline picker when there are no active timers. If it's already there, leave it
            // alone: it can hold a time that hasn't been started yet
            if (section.querySelector('.timer-picker')) {
                // The chosen sound may have just been deleted in the sound settings
                section.querySelector('#timer-sound-trigger').textContent =
                    audioManager.getSoundName(section.querySelector('#timer-sound-value').value);
                return;
            }
            section.innerHTML = renderInlinePicker();
            setupInlinePickerListeners();
            return;
        }

        section.innerHTML = `
      <div class="active-timers-list">
        ${activeTimers.map(timer => renderTimerCard(timer)).join('')}
      </div>
    `;
    }

    function renderTimerCard(timer) {
        const progress = timer.totalSeconds > 0 ? timer.remainingSeconds / timer.totalSeconds : 0;
        const offset = cardCircumference - progress * cardCircumference;
        const timeStr = formatTime(timer.remainingSeconds);
        const labelStr = escapeHtml(timer.label || 'Timer');
        const endTimeStr = formatTimerEndTime(timer);
        const pausedClass = timer.isPaused ? 'paused' : '';

        return `
      <div class="timer-card ${pausedClass}" role="button" tabindex="0" data-timer-id="${timer.id}">
        <div class="timer-card-ring">
          <svg width="44" height="44">
            <circle
              class="progress-ring__track"
              stroke-width="3"
              fill="transparent"
              r="${cardRadius}"
              cx="22"
              cy="22"
            />
            <circle
              class="card-ring-circle"
              stroke="var(--accent-orange)"
              stroke-width="3"
              stroke-linecap="round"
              fill="transparent"
              r="${cardRadius}"
              cx="22"
              cy="22"
              style="stroke-dasharray: ${cardCircumference} ${cardCircumference}; stroke-dashoffset: ${offset};"
            />
          </svg>
        </div>
        <div class="timer-card-info">
          <span class="timer-card-time">${timeStr}</span>
          <div class="timer-card-meta">
            <span class="timer-card-label" title="${labelStr}">${labelStr}</span>
            <span class="timer-card-end" title="Finishes at ${endTimeStr}"><span aria-hidden="true">🔔</span> <span class="timer-card-end-value">${endTimeStr}</span></span>
          </div>
        </div>
        <div class="timer-card-controls">
          <button class="timer-card-btn pause-resume" data-timer-id="${timer.id}" title="${timer.isPaused ? 'Resume' : 'Pause'}">
            ${timer.isPaused ? '▶' : '⏸'}
          </button>
          <button class="timer-card-btn cancel-timer" data-timer-id="${timer.id}" title="Cancel">✕</button>
        </div>
      </div>
    `;
    }

    function renderInlinePicker() {
        const soundId = localStorage.getItem(STORAGE_KEYS.TIMER_SELECTED_SOUND) || audioManager.getLastUsedSound() || 'default';

        return `
      <div class="timer-picker">
        <div class="picker-col">
           <input type="number" id="hours" class="timer-input" min="0" max="23" value="0">
           <div class="timer-label">hours</div>
        </div>
        <div class="picker-col">
           <input type="number" id="minutes" class="timer-input" min="0" max="59" value="0">
           <div class="timer-label">min</div>
        </div>
        <div class="picker-col">
           <input type="number" id="seconds" class="timer-input" min="0" max="59" value="0">
           <div class="timer-label">sec</div>
        </div>
      </div>

      ${renderQuickPresetsHTML()}

      <div class="modal-section" style="margin: 0 auto 20px;">
          <div class="modal-row">
              <span>Label</span>
              <input type="text" id="timer-label" value="" placeholder="Timer" maxlength="200">
          </div>
          <div class="modal-row">
              <span>When Timer Ends</span>
              <button id="timer-sound-trigger" class="sound-select-btn" data-sound="${soundId}" title="${escapeHtml(audioManager.getSoundName(soundId))}">
                  ${escapeHtml(audioManager.getSoundName(soundId))}
              </button>
              <input type="hidden" id="timer-sound-value" value="${soundId}">
          </div>
      </div>

      <div class="controls" style="justify-content: center;">
        <button class="control-btn start" id="start-btn">Start</button>
      </div>
    `;
    }

    function setupInlinePickerListeners() {
        const startBtn = container.querySelector('#start-btn');
        if (startBtn) startBtn.onclick = startFromInlinePicker;

        const soundTrigger = container.querySelector('#timer-sound-trigger');
        const soundValue = container.querySelector('#timer-sound-value');
        if (soundTrigger) {
            soundTrigger.onclick = () => {
                openSoundPicker(soundValue.value, (selectedId) => {
                    soundValue.value = selectedId;
                    soundTrigger.textContent = audioManager.getSoundName(selectedId);
                    localStorage.setItem(STORAGE_KEYS.TIMER_SELECTED_SOUND, selectedId);
                });
            };
        }

        const hoursInput = container.querySelector('#hours');
        const minutesInput = container.querySelector('#minutes');
        const secondsInput = container.querySelector('#seconds');

        if (hoursInput) attachTimeInputValidation(hoursInput, 23, { maxDigits: 2 });
        if (minutesInput) attachTimeInputValidation(minutesInput, 59, { maxDigits: 2 });
        if (secondsInput) attachTimeInputValidation(secondsInput, 59, { maxDigits: 2 });

        container.querySelectorAll('.timer-preset-chip').forEach(chip => {
            chip.onclick = () => {
                if (hoursInput) hoursInput.value = chip.dataset.h;
                if (minutesInput) minutesInput.value = chip.dataset.m;
                if (secondsInput) secondsInput.value = chip.dataset.s;
            };
        });
    }

    // A timer of 0 seconds can't run: say so rather than closing the dialog as if it had been saved
    function hasDuration(h, m, s) {
        if (h > 0 || m > 0 || s > 0) return true;
        showAlert('Set a time greater than 0.', 'Invalid');
        return false;
    }

    function startTimer({ hours, minutes, seconds, label, soundId }) {
        if (timerManager.getActiveTimerCount() >= LIMITS.MAX_ACTIVE_TIMERS) {
            showAlert(`${LIMITS.MAX_ACTIVE_TIMERS} timers are already running. Cancel one to start another.`, 'Too many timers');
            return;
        }
        timerManager.start(hours, minutes, seconds, label, soundId);
    }

    function startFromInlinePicker() {
        const h = Number(container.querySelector('#hours').value);
        const m = Number(container.querySelector('#minutes').value);
        const s = Number(container.querySelector('#seconds').value);
        const label = container.querySelector('#timer-label').value || '';
        const soundId = container.querySelector('#timer-sound-value').value;

        if (!hasDuration(h, m, s)) return;

        audioManager.setLastUsedSound(soundId);
        timerManager.start(h, m, s, label, soundId);
    }

    function updateListHeaderState() {
        const editBtn = container.querySelector('#edit-recents-btn');
        if (editBtn) {
            if (isEditing && selectedRecents.size > 0) {
                editBtn.textContent = `Delete (${selectedRecents.size})`;
                editBtn.classList.add('danger');
            } else {
                editBtn.textContent = isEditing ? 'Done' : 'Edit';
                editBtn.classList.remove('danger');
            }
            // Only recents and saved timers have an edit mode
            const hasItems = activeTab === 'saved' ? savedTimers.length > 0 : recents.length > 0;
            editBtn.style.visibility = hasItems ? 'visible' : 'hidden';
        }
        const audioBtn = container.querySelector('#audio-settings-btn');
        const cancelBtn = container.querySelector('#cancel-edit-timer-btn');
        if (audioBtn) audioBtn.style.display = isEditing ? 'none' : '';
        if (cancelBtn) cancelBtn.style.display = isEditing ? '' : 'none';

        const addBtn = container.querySelector('.add-timer-btn');
        if (addBtn) {
            const activeTimers = timerManager.getAllTimers();
            addBtn.disabled = activeTimers.length >= LIMITS.MAX_ACTIVE_TIMERS;
            addBtn.style.display = activeTimers.length > 0 ? '' : 'none';
        }
    }

    // Detail View
    function initDetailView() {
        const timer = timerManager.getTimer(selectedTimerId);
        if (!timer) {
            selectedTimerId = null;
            currentMode = null;
            render();
            return;
        }

        const endTimeStr = formatTimerEndTime(timer);
        container.innerHTML = `
      <div class="header">
        <button class="timer-back-btn header-btn"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>Back</button>
        <h1>Timers</h1>
        <div class="add-btn-container">
          <button class="header-btn" id="edit-active-timer-btn">Edit</button>
          <button class="header-btn" id="audio-settings-btn">Sound</button>
        </div>
      </div>
      <button type="button" class="timer-detail-label" title="Click to edit timer">${escapeHtml(timer.label || 'Timer')}</button>
      <div class="timer-display-container">
        <svg class="progress-ring" viewBox="0 0 300 300">
          <circle
            class="progress-ring__track"
            stroke-width="8"
            fill="transparent"
            r="${detailRadius}"
            cx="150"
            cy="150"
          />
          <circle
            class="progress-ring__circle"
            stroke="var(--accent-orange)"
            stroke-width="8"
            stroke-linecap="round"
            fill="transparent"
            r="${detailRadius}"
            cx="150"
            cy="150"
            style="stroke-dasharray: ${detailCircumference} ${detailCircumference}; stroke-dashoffset: ${detailCircumference};"
          />
        </svg>
        <div class="timer-display-center">
          <div class="timer-display-text">${formatTime(timer.remainingSeconds)}</div>
          <div class="timer-end-time ${timer.isPaused ? 'paused' : ''}" title="Finishes at ${endTimeStr}">
            <span aria-hidden="true">🔔</span>
            <span class="timer-end-value">${endTimeStr}</span>
          </div>
        </div>
      </div>
      <div class="timer-detail-quick-actions">
        <button type="button" class="timer-quick-btn" id="detail-add-min-btn">+1 min</button>
        <button type="button" class="timer-quick-btn" id="detail-reset-btn">Reset</button>
      </div>
      <div class="controls">
        <button class="control-btn stop" id="detail-cancel-btn">Cancel</button>
        <button class="control-btn ${timer.isPaused ? 'start' : 'pause'}" id="detail-pause-btn">
          ${timer.isPaused ? 'Resume' : 'Pause'}
        </button>
      </div>
    `;

        updateDetailProgress(timer.remainingSeconds, timer.totalSeconds);
        container.querySelector('#audio-settings-btn').onclick = () => openSoundSettingsModal(() => render());
    }

    function updateDetailView() {
        const timer = timerManager.getTimer(selectedTimerId);
        if (!timer) {
            // Timer was cancelled or finished — return to the list
            selectedTimerId = null;
            currentMode = null;
            render();
            return;
        }

        const labelEl = container.querySelector('.timer-detail-label');
        if (labelEl) labelEl.textContent = timer.label || 'Timer';

        const textDisplay = container.querySelector('.timer-display-text');
        if (textDisplay) textDisplay.textContent = formatTime(timer.remainingSeconds);

        const endTimeStr = formatTimerEndTime(timer);
        const endWrap = container.querySelector('.timer-end-time');
        const endVal = container.querySelector('.timer-end-value');
        if (endWrap) {
            endWrap.classList.toggle('paused', timer.isPaused);
            endWrap.title = `Finishes at ${endTimeStr}`;
        }
        if (endVal) endVal.textContent = endTimeStr;

        updateDetailProgress(timer.remainingSeconds, timer.totalSeconds);

        const pauseBtn = container.querySelector('#detail-pause-btn');
        if (pauseBtn) {
            pauseBtn.textContent = timer.isPaused ? 'Resume' : 'Pause';
            pauseBtn.className = `control-btn ${timer.isPaused ? 'start' : 'pause'}`;
        }
    }

    function updateDetailProgress(remaining, total) {
        const circle = container.querySelector('.progress-ring__circle');
        if (circle) {
            const offset = detailCircumference - (remaining / total) * detailCircumference;
            circle.style.strokeDashoffset = offset;
        }
    }

    function toggleDetailPause() {
        const timer = timerManager.getTimer(selectedTimerId);
        if (!timer) return;

        if (timer.isPaused) {
            timerManager.resume(selectedTimerId);
        } else {
            timerManager.pause(selectedTimerId);
        }
    }

    // Add Timer Modal
    function openAddTimerModal() {
        const soundId = localStorage.getItem(STORAGE_KEYS.TIMER_SELECTED_SOUND) || audioManager.getLastUsedSound() || 'default';

        const content = `
      <div class="timer-picker" style="transform: scale(0.8);">
        <div class="picker-col">
           <input type="number" id="modal-hours" class="timer-input" min="0" max="23" value="0">
           <div class="timer-label">hours</div>
        </div>
        <div class="picker-col">
           <input type="number" id="modal-minutes" class="timer-input" min="0" max="59" value="0">
           <div class="timer-label">min</div>
        </div>
        <div class="picker-col">
           <input type="number" id="modal-seconds" class="timer-input" min="0" max="59" value="0">
           <div class="timer-label">sec</div>
        </div>
      </div>

      ${renderQuickPresetsHTML()}

      <div class="modal-section">
          <div class="modal-row">
              <span>Label</span>
              <input type="text" id="modal-label" value="" placeholder="Timer" maxlength="200">
          </div>
          <div class="modal-row">
              <span>When Timer Ends</span>
              <button id="modal-sound-trigger" class="sound-select-btn" data-sound="${soundId}" title="${escapeHtml(audioManager.getSoundName(soundId))}">
                  ${escapeHtml(audioManager.getSoundName(soundId))}
              </button>
              <input type="hidden" id="modal-sound-value" value="${soundId}">
          </div>
      </div>
    `;

        const overlay = showModal({
            title: 'New Timer',
            content,
            onSave: (ov) => {
                const h = Number(ov.querySelector('#modal-hours').value);
                const m = Number(ov.querySelector('#modal-minutes').value);
                const s = Number(ov.querySelector('#modal-seconds').value);
                const label = ov.querySelector('#modal-label').value || '';
                const soundId = ov.querySelector('#modal-sound-value').value;

                if (!hasDuration(h, m, s)) return false;

                audioManager.setLastUsedSound(soundId);
                localStorage.setItem(STORAGE_KEYS.TIMER_SELECTED_SOUND, soundId);
                timerManager.start(h, m, s, label, soundId);
            }
        });

        ['modal-hours', 'modal-minutes', 'modal-seconds'].forEach(inputId => {
            const input = overlay.querySelector('#' + inputId);
            const max = inputId.includes('hours') ? 23 : 59;
            attachTimeInputValidation(input, max);
        });

        overlay.querySelectorAll('.timer-preset-chip').forEach(chip => {
            chip.onclick = () => {
                overlay.querySelector('#modal-hours').value = chip.dataset.h;
                overlay.querySelector('#modal-minutes').value = chip.dataset.m;
                overlay.querySelector('#modal-seconds').value = chip.dataset.s;
            };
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
    }

    // Edit an ongoing (running or paused) timer
    function openEditActiveTimerModal(timerId) {
        const timer = timerManager.getTimer(timerId);
        if (!timer) return;

        const rem = Math.max(0, timer.remainingSeconds);
        const remH = Math.min(23, Math.floor(rem / 3600));
        const remM = Math.floor((rem % 3600) / 60);
        const remS = rem % 60;
        let timeEdited = false;

        const content = `
      <div class="modal-section">
        <div class="timer-picker" style="transform: scale(0.8);">
            <div class="picker-col">
                <input type="number" id="modal-hours" class="timer-input" min="0" max="23" value="${remH}">
                <div class="timer-label">hours</div>
            </div>
            <div class="picker-col">
                <input type="number" id="modal-minutes" class="timer-input" min="0" max="59" value="${remM}">
                <div class="timer-label">min</div>
            </div>
            <div class="picker-col">
                <input type="number" id="modal-seconds" class="timer-input" min="0" max="59" value="${remS}">
                <div class="timer-label">sec</div>
            </div>
        </div>
      </div>

      <div class="modal-section">
          <div class="modal-row">
              <span>Label</span>
              <input type="text" id="modal-label" value="${escapeHtml(timer.label || '')}" placeholder="Timer" maxlength="200">
          </div>
          <div class="modal-row">
              <span>When Timer Ends</span>
              <button id="modal-sound-trigger" class="sound-select-btn" data-sound="${timer.soundId}" title="${escapeHtml(audioManager.getSoundName(timer.soundId))}">
                  ${escapeHtml(audioManager.getSoundName(timer.soundId))}
              </button>
              <input type="hidden" id="modal-sound-value" value="${timer.soundId}">
          </div>
      </div>
    `;

        const overlay = showModal({
            title: 'Edit Active Timer',
            content,
            onSave: (ov) => {
                const label = ov.querySelector('#modal-label').value;
                const soundId = ov.querySelector('#modal-sound-value').value;
                const updates = { label, soundId };

                if (timeEdited) {
                    const hours = Number(ov.querySelector('#modal-hours').value);
                    const minutes = Number(ov.querySelector('#modal-minutes').value);
                    const seconds = Number(ov.querySelector('#modal-seconds').value);
                    if (!hasDuration(hours, minutes, seconds)) return false;
                    updates.hours = hours;
                    updates.minutes = minutes;
                    updates.seconds = seconds;
                }

                audioManager.setLastUsedSound(soundId);
                if (!timerManager.updateActiveTimer(timerId, updates)) {
                    showAlert('This timer finished while you were editing it.', 'Changes not saved');
                }
            }
        });

        ['modal-hours', 'modal-minutes', 'modal-seconds'].forEach(inputId => {
            const input = overlay.querySelector('#' + inputId);
            const max = inputId.includes('hours') ? 23 : 59;
            attachTimeInputValidation(input, max, { onChange: () => { timeEdited = true; } });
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
    }

    // Recents / Saved
    async function confirmAndDeleteRecent(id) {
        const recent = recents.find(r => r.id === id);
        const label = recent ? (recent.label || 'Timer') : 'this timer';
        if (await confirmDelete(label, 'Recent Timer')) {
            selectedRecents.delete(id);
            timerManager.deleteRecentTimer(id);
            render();
        }
    }

    async function confirmAndDeleteSaved(id) {
        const saved = savedTimers.find(s => s.id === id);
        const label = saved ? (saved.label || 'Timer') : 'this timer';
        if (await confirmDelete(label, 'Saved Timer')) {
            selectedRecents.delete(id);
            timerManager.deleteSavedTimer(id);
            render();
        }
    }

    function saveRecentTimer(id) {
        const recent = recents.find(r => r.id === id);
        if (!recent) return;

        loadSaved();
        if (savedTimers.length >= LIMITS.MAX_TIMER_SAVED) {
            openReplaceModal({
                hours: recent.hours,
                minutes: recent.minutes,
                seconds: recent.seconds,
                label: recent.label,
                soundId: recent.soundId,
            });
            return;
        }

        const result = timerManager.addSavedTimer(recent);
        if (result.success) {
            showAlert('Timer saved!', 'Success');
            render();
        }
    }

    function startSaved(id) {
        const saved = savedTimers.find(s => s.id === id);
        if (saved) {
            startTimer(saved);
        }
    }

    function startRecent(id) {
        const recent = recents.find(r => r.id === id);
        if (recent) {
            startTimer(recent);
        }
    }

    function renderTimerItem(timer, type = 'recent') {
        const totalSecs = (timer.hours || 0) * 3600 + (timer.minutes || 0) * 60 + (timer.seconds || 0);
        const timeString = formatTime(totalSecs);
        const isSaved = type === 'saved';

        return `
          <div class="alarm-item recent-item swipe-container ${selectedRecents.has(timer.id) ? 'selected' : ''}" style="position:relative;">
            <div class="swipe-content">
              ${isEditing ? `<button class="delete-clock-btn delete-recent-btn" data-id="${timer.id}">−</button><input type="checkbox" class="select-checkbox" data-id="${timer.id}" ${selectedRecents.has(timer.id) ? 'checked' : ''}>` : ''}
              <div class="alarm-info recent-item-info" role="button" tabindex="0" data-id="${timer.id}" data-type="${type}" style="padding-left: ${isEditing ? '40px' : '0'}; transition: padding 0.3s; cursor: pointer; width: 100%;">
                <span class="alarm-time" style="font-size: 32px;">${timeString}</span>
                <span class="alarm-label" title="${escapeHtml(timer.label || 'Timer')}">${escapeHtml(timer.label || 'Timer')}</span>
              </div>
              ${!isEditing ? `
                  <div style="display: flex; align-items: center; gap: 6px;">
                    ${!isSaved ? `<button class="save-timer-btn" data-id="${timer.id}" title="Save Timer">★</button>` : ''}
                    <button class="control-btn start recent-item-play" data-id="${timer.id}" data-type="${type}" style="width: 40px; height: 40px; min-width: 40px; padding: 0 0 0 3px; display: flex; align-items: center; justify-content: center;">
                      ▶
                    </button>
                  </div>
              ` : `<div style="width: 40px;"></div>`
            }
            </div>
            <button class="swipe-delete-btn"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg></button>
          </div>
    `;
    }

    function openTimerEditModal(id, type) {
        const isSaved = type === 'saved';
        const timer = isSaved
            ? savedTimers.find(s => s.id === id)
            : recents.find(r => r.id === id);
        if (!timer) return;

        const content = `
      <div class="modal-section">
        <div class="timer-picker" style="transform: scale(0.8);">
            <div class="picker-col">
                <input type="number" id="modal-hours" class="timer-input" min="0" max="23" value="${timer.hours}">
                    <div class="timer-label">hours</div>
            </div>
            <div class="picker-col">
                <input type="number" id="modal-minutes" class="timer-input" min="0" max="59" value="${timer.minutes}">
                    <div class="timer-label">min</div>
            </div>
            <div class="picker-col">
                <input type="number" id="modal-seconds" class="timer-input" min="0" max="59" value="${timer.seconds}">
                    <div class="timer-label">sec</div>
            </div>
        </div>
      </div>

    <div class="modal-section">
        <div class="modal-row">
            <span>Label</span>
            <input type="text" id="modal-label" value="${escapeHtml(timer.label || '')}" placeholder="Timer" maxlength="200">
        </div>
        <div class="modal-row">
            <span>Sound</span>
            <button id="modal-sound-trigger" class="sound-select-btn" data-sound="${timer.soundId}" title="${escapeHtml(audioManager.getSoundName(timer.soundId))}">
                ${escapeHtml(audioManager.getSoundName(timer.soundId))}
            </button>
            <input type="hidden" id="modal-sound-value" value="${timer.soundId}">
        </div>
    </div>
`;

        const overlay = showModal({
            title: isSaved ? 'Edit Saved Timer' : 'Edit Timer',
            content,
            onSave: (ov) => {
                const hours = Number(ov.querySelector('#modal-hours').value);
                const minutes = Number(ov.querySelector('#modal-minutes').value);
                const seconds = Number(ov.querySelector('#modal-seconds').value);
                const label = ov.querySelector('#modal-label').value;
                const soundId = ov.querySelector('#modal-sound-value').value;

                if (!hasDuration(hours, minutes, seconds)) return false;

                if (isSaved) {
                    timerManager.updateSavedTimer(id, { hours, minutes, seconds, label, soundId });
                } else {
                    timerManager.updateRecentTimer(id, { hours, minutes, seconds, label, soundId });
                }
                audioManager.setLastUsedSound(soundId);
                render();
            }
        });

        ['modal-hours', 'modal-minutes', 'modal-seconds'].forEach(inputId => {
            const input = overlay.querySelector('#' + inputId);
            const max = inputId.includes('hours') ? 23 : 59;
            attachTimeInputValidation(input, max);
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
    }

    function openReplaceModal(newTimer) {
        loadSaved();
        const content = `
            <div style="text-align: center; padding: 10px 0;">
                <div style="font-size: 40px; margin-bottom: 10px;">⚠️</div>
                <h3 style="margin-bottom: 10px;">Replace Timer</h3>
                <p style="color: var(--text-secondary); margin-bottom: 20px;">Saved timers are full (${LIMITS.MAX_TIMER_SAVED}/${LIMITS.MAX_TIMER_SAVED}).<br>Choose a timer to replace:</p>
            </div>
            <div class="replace-timer-list" style="max-height: 300px; overflow-y: auto;">
                ${savedTimers.map(s => {
            const totalSecs = (s.hours || 0) * 3600 + (s.minutes || 0) * 60 + (s.seconds || 0);
            return `
                        <div class="replace-item" data-id="${s.id}" style="padding: 12px; margin-bottom: 8px; background: var(--bg-secondary); border-radius: 12px; cursor: pointer;">
                            <div class="alarm-info">
                                <span class="alarm-time" style="font-size: 20px;">${formatTime(totalSecs)}</span>
                                <span class="alarm-label" style="font-size: 14px;">${escapeHtml(s.label || 'Timer')}</span>
                            </div>
                        </div>
                    `;
        }).join('')}
            </div>
        `;

        const overlay = showModal({
            title: 'Replace Saved Timer',
            content,
            onSave: () => { }
        });

        const saveBtn = overlay.querySelector('.save');
        if (saveBtn) saveBtn.style.display = 'none';

        overlay.querySelectorAll('.replace-item').forEach(item => {
            item.onclick = () => {
                const oldId = item.dataset.id;
                timerManager.replaceSavedTimer(oldId, newTimer);
                overlay.close();
                showAlert('Timer replaced!', 'Success');
                render();
            };
        });
    }

    function updateRecentsSection() {
        const recentsContainer = container.querySelector('.recents-container');
        if (!recentsContainer) return;

        loadRecents();
        loadSaved();

        const hasRecents = recents.length > 0;
        const hasSaved = savedTimers.length > 0;

        // Nothing left to edit in this tab: leave edit mode
        if (isEditing && !(activeTab === 'saved' ? hasSaved : hasRecents)) {
            isEditing = false;
            selectedRecents.clear();
            updateListHeaderState();
        }

        if (!hasRecents && !hasSaved) {
            recentsContainer.innerHTML = '';
            return;
        }

        const currentItems = activeTab === 'saved' ? savedTimers : recents;
        const itemType = activeTab === 'saved' ? 'saved' : 'recent';
        const currentItemsHTML = currentItems.length > 0
            ? currentItems.map(item => renderTimerItem(item, itemType)).join('')
            : `<p style="text-align:center; color:var(--text-secondary); margin-top:20px;">${activeTab === 'saved' ? 'No saved timers' : 'No recent timers'}</p>`;

        recentsContainer.innerHTML = `
    <div class="recents-section">
              <div class="timer-tabs">
                  <button class="timer-tab ${activeTab === 'recents' ? 'active' : ''}" data-tab="recents">Recents</button>
                  <button class="timer-tab ${activeTab === 'saved' ? 'active' : ''}" data-tab="saved">Saved${hasSaved ? ` (${savedTimers.length})` : ''}</button>
              </div>
              <div class="alarm-list ${isEditing ? 'edit-mode' : ''}">
                  ${currentItemsHTML}
              </div>
          </div>
    `;
    }

    // Event Listeners
    function onTimersTick() {
        if (currentMode === 'detail') {
            updateDetailView();
        } else if (currentMode === 'list') {
            updateActiveTimerCards();
        }
    }

    function updateActiveTimerCards() {
        const activeTimers = timerManager.getAllTimers();
        const cards = container.querySelectorAll('.timer-card');

        // If the count changed, re-render completely
        if (cards.length !== activeTimers.length) {
            renderActiveTimers();
            updateListHeaderState();
            return;
        }

        // Update each card in place
        for (const timer of activeTimers) {
            const card = container.querySelector(`.timer-card[data-timer-id="${timer.id}"]`);
            if (!card) {
                // Timer not found in the DOM, re-render
                renderActiveTimers();
                updateListHeaderState();
                return;
            }

            const timeEl = card.querySelector('.timer-card-time');
            if (timeEl) timeEl.textContent = formatTime(timer.remainingSeconds);

            const labelEl = card.querySelector('.timer-card-label');
            if (labelEl) {
                const labelText = timer.label || 'Timer';
                if (labelEl.textContent !== labelText) {
                    labelEl.textContent = labelText;
                    labelEl.title = labelText;
                }
            }

            const endTimeStr = formatTimerEndTime(timer);
            const endWrap = card.querySelector('.timer-card-end');
            const endVal = card.querySelector('.timer-card-end-value');
            if (endWrap) endWrap.title = `Finishes at ${endTimeStr}`;
            if (endVal && endVal.textContent !== endTimeStr) endVal.textContent = endTimeStr;

            const ringCircle = card.querySelector('.card-ring-circle');
            if (ringCircle) {
                const progress = timer.totalSeconds > 0 ? timer.remainingSeconds / timer.totalSeconds : 0;
                const offset = cardCircumference - progress * cardCircumference;
                ringCircle.style.strokeDashoffset = offset;
            }

            // Update pause state
            card.classList.toggle('paused', timer.isPaused);
            const pauseBtn = card.querySelector('.pause-resume');
            if (pauseBtn) {
                pauseBtn.innerHTML = timer.isPaused ? '▶' : '⏸';
                pauseBtn.title = timer.isPaused ? 'Resume' : 'Pause';
            }
        }
    }

    function onTimerAdded() {
        render();
    }

    function onTimerRemoved(e) {
        const { timerId } = e.detail;
        if (currentMode === 'detail' && selectedTimerId === timerId) {
            selectedTimerId = null;
            currentMode = null;
        }
        render();
    }

    function onTimerFinished(e) {
        const { timerId } = e.detail;
        if (currentMode === 'detail' && selectedTimerId === timerId) {
            selectedTimerId = null;
            currentMode = null;
        }
        render();
    }

    function onRecentsUpdated() {
        loadRecents();
        updateRecentsSection();
    }

    function onSavedUpdated() {
        loadSaved();
        updateRecentsSection();
    }

    // A paused timer sends no ticks, but the time it would finish at keeps moving
    function updatePausedEndTimes() {
        if (isWindowVisible() && timerManager.getAllTimers().some(timer => timer.isPaused)) onTimersTick();
    }
    const pausedInterval = setInterval(updatePausedEndTimes, 1000);
    document.addEventListener('window-visibility', updatePausedEndTimes);

    // Register events
    document.addEventListener('timers-tick', onTimersTick);
    document.addEventListener('timer-added', onTimerAdded);
    document.addEventListener('timer-removed', onTimerRemoved);
    document.addEventListener('timer-finished', onTimerFinished);
    document.addEventListener('recents-updated', onRecentsUpdated);
    document.addEventListener('saved-updated', onSavedUpdated);

    render();

    return {
        element: container,
        cleanup: () => {
            clearInterval(pausedInterval);
            document.removeEventListener('window-visibility', updatePausedEndTimes);
            document.removeEventListener('timers-tick', onTimersTick);
            document.removeEventListener('timer-added', onTimerAdded);
            document.removeEventListener('timer-removed', onTimerRemoved);
            document.removeEventListener('timer-finished', onTimerFinished);
            document.removeEventListener('recents-updated', onRecentsUpdated);
            document.removeEventListener('saved-updated', onSavedUpdated);
            swipe.destroy();
        }
    };
}
