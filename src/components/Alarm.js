import { alarmManager } from '../modules/AlarmManager.js';
import { audioManager } from '../utils/AudioManager.js';
import { showModal } from '../utils/modal.js';
import { confirmDelete } from '../utils/notification.js';
import { escapeHtml } from '../utils/sanitize.js';
import { openSoundPicker } from '../utils/SoundPicker.js';
import { openSoundSettingsModal } from '../utils/SoundSettingsModal.js';
import { contextMenu } from '../utils/contextMenu.js';
import { SwipeToDelete } from '../utils/SwipeToDelete.js';
import { formatHHMMParts, formatTime, timeInputLang } from '../utils/time.js';
import { isWindowVisible } from '../utils/visibility.js';

function formatTimeUntil(targetDate, now = new Date()) {
  const diffMs = targetDate.getTime() - now.getTime();
  if (diffMs <= 0) return 'now';
  if (diffMs < 60_000) return 'in < 1 min';

  const totalMinutes = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    const dayText = `in ${days} day${days > 1 ? 's' : ''}`;
    return hours > 0 ? `${dayText} ${hours} hr` : dayText;
  }
  if (hours > 0) {
    return minutes > 0 ? `in ${hours} hr ${minutes} min` : `in ${hours} hr`;
  }
  return `in ${minutes} min`;
}

function formatSkippedDay(skipAt) {
  if (!Number.isFinite(skipAt)) return 'next';
  const d = new Date(skipAt);
  const today = new Date();
  const dayDiff = Math.round(
    (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86_400_000
  );
  if (dayDiff === 0) return 'today';
  if (dayDiff === 1) return 'tomorrow';
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
}

export function Alarm() {
  const container = document.createElement('div');
  container.className = 'view-container';

  let isEditing = false;
  let ignoreNextUpdate = false;
  let toggleRefreshTimeout = null;
  let selectedAlarms = new Set();

  initDelegatedListeners();

  const swipe = new SwipeToDelete({
    container,
    itemSelector: '.alarm-item',
    onDelete: async (item) => {
      const id = Number(item.dataset.alarmId);
      const alarm = alarmManager.getAlarms().find(a => a.id === id);
      await confirmAndDelete(id, alarm);
    },
    isDisabled: () => isEditing
  });

  function render() {
    // Create the static structure only once (Stopwatch pattern)
    if (!container.querySelector('.header')) {
      container.innerHTML = `
        <div class="header">
          <button class="header-btn" id="edit-alarm-btn">Edit</button>
          <h1>Alarm</h1>
          <div class="add-btn-container">
              <button class="header-btn" id="cancel-edit-alarm-btn" style="display: none;">Cancel</button>
              <button class="header-btn" id="audio-settings-btn">Sound</button>
              <button class="header-icon-btn" id="add-alarm-btn" title="New alarm" aria-label="New alarm"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>
          </div>
        </div>
        <div class="alarm-list"></div>
      `;
    }

    // Nothing left to edit: leave edit mode, which hides the + button
    if (isEditing && alarmManager.getAlarms().length === 0) {
      isEditing = false;
      selectedAlarms.clear();
    }

    // Update only the dynamic parts
    updateHeaderState();
    updateAlarmList();
  }

  function updateHeaderState() {
    const editBtn = container.querySelector('#edit-alarm-btn');
    if (editBtn) {
      if (isEditing && selectedAlarms.size > 0) {
        editBtn.textContent = `Delete (${selectedAlarms.size})`;
        editBtn.classList.add('danger');
      } else {
        editBtn.textContent = isEditing ? 'Done' : 'Edit';
        editBtn.classList.remove('danger');
      }
      editBtn.style.visibility = alarmManager.getAlarms().length > 0 ? 'visible' : 'hidden';
    }

    const audioBtn = container.querySelector('#audio-settings-btn');
    const addBtn = container.querySelector('#add-alarm-btn');
    const cancelBtn = container.querySelector('#cancel-edit-alarm-btn');
    if (audioBtn) audioBtn.style.display = isEditing ? 'none' : '';
    if (addBtn) addBtn.style.display = isEditing ? 'none' : '';
    if (cancelBtn) cancelBtn.style.display = isEditing ? '' : 'none';
  }

  function buildAlarmItemHTML(alarm, snoozed, snoozeTimestamps) {
    const isSnoozing = snoozed[alarm.id];
    const snoozeDueAt = snoozeTimestamps[alarm.id];
    let labelText = escapeHtml(alarm.label || 'Alarm');
    let htmlContent = labelText;
    let statusLine = '';

    if (alarm.repeat.length > 0 && !isSnoozing) {
      htmlContent += `, <span style="font-size: 12px; color: var(--text-secondary);">${formatDays(alarm.repeat)}</span>`;
    }

    if (isSnoozing) {
      const remSec = Math.max(0, Math.ceil(((snoozeDueAt || Date.now()) - Date.now()) / 1000));
      statusLine = `<span class="alarm-status alarm-snooze-line" data-alarm-id="${alarm.id}">Snoozing, <span class="snooze-remaining">${formatTime(remSec)}</span> left (until ${isSnoozing}) <button type="button" class="cancel-snooze-btn" data-id="${alarm.id}" title="Cancel Snooze" aria-label="Cancel snooze">✕</button></span>`;
    } else if (alarm.enabled) {
      const nextRing = alarmManager.getNextRingDate(alarm);
      const nextText = nextRing ? formatTimeUntil(nextRing) : '';
      if (alarm.skipOccurrence) {
        const skippedLabel = formatSkippedDay(alarm.skipAt);
        statusLine = `<span class="alarm-status alarm-skip-line" data-alarm-id="${alarm.id}">Skipping ${skippedLabel}${nextText ? `, rings <span class="alarm-countdown-val">${nextText}</span>` : ''} <button type="button" class="cancel-skip-btn" data-id="${alarm.id}">Undo</button></span>`;
      } else if (nextText) {
        statusLine = `<span class="alarm-status alarm-countdown-line" data-alarm-id="${alarm.id}">Rings <span class="alarm-countdown-val">${nextText}</span></span>`;
      }
    }

    const titleText = labelText + (alarm.repeat.length > 0 ? `, ${formatDays(alarm.repeat)}` : '');

    const { time: displayTime, period } = formatHHMMParts(alarm.time);
    const periodHtml = period ? `<span class="time-period">${period}</span>` : '';

    return `
        <div class="alarm-item swipe-container ${selectedAlarms.has(alarm.id) ? 'selected' : ''}" data-alarm-id="${alarm.id}" style="position:relative;">
          <div class="swipe-content">
           ${isEditing ? `<button class="delete-clock-btn" data-id="${alarm.id}">−</button><input type="checkbox" class="select-checkbox" data-id="${alarm.id}" ${selectedAlarms.has(alarm.id) ? 'checked' : ''}>` : ''}
           
            <div class="alarm-info" role="button" tabindex="0" data-id="${alarm.id}" style="padding-left: ${isEditing ? '40px' : '0'}; transition: padding 0.3s; cursor: pointer; width: 100%;">
              <span class="alarm-time ${!alarm.enabled ? 'disabled' : ''}">${displayTime}${periodHtml}</span>
              <span class="alarm-label" title="${titleText}">${htmlContent}</span>
              ${statusLine}
            </div>
            
            ${!isEditing ? `
                <label class="switch">
                <input type="checkbox" class="alarm-toggle" data-id="${alarm.id}" ${alarm.enabled ? 'checked' : ''}>
                <span class="slider round"></span>
                </label>
            ` : `<div style="width: 50px;"></div>`}
          </div>
          <button class="swipe-delete-btn"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg></button>
        </div>
      `;
  }

  function updateAlarmList() {
    const alarmList = container.querySelector('.alarm-list');
    if (!alarmList) return;

    const alarms = alarmManager.getAlarms();
    const snoozed = alarmManager.getSnoozedAlarms();
    const snoozeTimestamps = alarmManager.getSnoozedTimestamps();
    alarms.sort((a, b) => a.time.localeCompare(b.time));

    // Update edit-mode class
    alarmList.classList.toggle('edit-mode', isEditing);

    // Empty state
    const emptyMsg = alarmList.querySelector('.alarm-empty-msg');
    if (alarms.length === 0) {
      // Remove all existing items
      alarmList.querySelectorAll('.alarm-item').forEach(el => el.remove());
      if (!emptyMsg) {
        alarmList.innerHTML = '<p class="alarm-empty-msg" style="text-align:center; color:var(--text-secondary); margin-top:50px;">No alarms yet. Add one with the + button.</p>';
      }
      return;
    }
    // Remove empty message if present
    if (emptyMsg) emptyMsg.remove();

    // Map of existing elements by alarm ID
    const existingItems = new Map();
    alarmList.querySelectorAll('.alarm-item[data-alarm-id]').forEach(el => {
      existingItems.set(Number(el.dataset.alarmId), el);
    });

    // Current alarm IDs to detect removals
    const currentIds = new Set(alarms.map(a => a.id));

    // Remove items that no longer exist
    for (const [id, el] of existingItems) {
      if (!currentIds.has(id)) {
        el.remove();
        existingItems.delete(id);
      }
    }

    // Update or create each item in the correct order
    let previousNode = null;
    for (const alarm of alarms) {
      const existingEl = existingItems.get(alarm.id);
      const newHTML = buildAlarmItemHTML(alarm, snoozed, snoozeTimestamps);

      if (existingEl) {
        // Update the content if it changed
        const temp = document.createElement('div');
        temp.innerHTML = newHTML;
        const newEl = temp.firstElementChild;

        if (existingEl.innerHTML !== newEl.innerHTML ||
          existingEl.className !== newEl.className) {
          existingEl.className = newEl.className;
          existingEl.innerHTML = newEl.innerHTML;
        }

        // Ensure the correct order
        const expectedPrev = previousNode;
        const actualPrev = existingEl.previousElementSibling;
        if (actualPrev !== expectedPrev) {
          if (expectedPrev) {
            expectedPrev.after(existingEl);
          } else {
            alarmList.prepend(existingEl);
          }
        }
        previousNode = existingEl;
      } else {
        // Create new element
        const temp = document.createElement('div');
        temp.innerHTML = newHTML;
        const newEl = temp.firstElementChild;

        if (previousNode) {
          previousNode.after(newEl);
        } else {
          alarmList.prepend(newEl);
        }
        previousNode = newEl;
      }
    }
  }

  function formatDays(days) {
    if (!days || days.length === 0) return '';
    if (days.length === 7) return 'Every day';
    if (days.length === 2 && days.includes(0) && days.includes(6)) return 'Weekends';
    if (days.length === 5 && !days.includes(0) && !days.includes(6)) return 'Weekdays';

    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return days.map(d => dayNames[d]).join(', ');
  }

  function initDelegatedListeners() {
    // Event delegation on the main container
    container.addEventListener('click', async (e) => {
      const target = e.target;

      // Add Alarm
      if (target.closest('#add-alarm-btn')) {
        openAlarmModal();
        return;
      }

      // Audio settings
      if (target.closest('#audio-settings-btn')) {
        openSoundSettingsModal(() => render());
        return;
      }

      // Edit alarms
      if (target.closest('#edit-alarm-btn')) {
        if (isEditing && selectedAlarms.size > 0) {
          // Delete selected alarms
          const count = selectedAlarms.size;
          if (await confirmDelete(`${count} alarm${count > 1 ? 's' : ''}`, 'Selected')) {
            for (const id of selectedAlarms) {
              alarmManager.deleteAlarm(id);
            }
            selectedAlarms.clear();
            render();
          }
        } else {
          isEditing = !isEditing;
          selectedAlarms.clear();
          render();
        }
        return;
      }

      // Cancel editing
      if (target.closest('#cancel-edit-alarm-btn')) {
        isEditing = false;
        selectedAlarms.clear();
        render();
        return;
      }

      // Select checkbox in edit mode
      if (target.classList.contains('select-checkbox')) {
        e.stopPropagation();
        const id = Number(target.dataset.id);
        if (target.checked) {
          selectedAlarms.add(id);
        } else {
          selectedAlarms.delete(id);
        }
        // Update visual state
        const item = target.closest('.alarm-item');
        if (item) item.classList.toggle('selected', target.checked);
        updateHeaderState();
        return;
      }

      // Toggle Alarm (Switch)
      if (target.classList.contains('alarm-toggle')) {
        e.stopPropagation();
        const id = Number(target.dataset.id);

        // Let the switch animate, then refresh the countdown / snooze status line smoothly
        ignoreNextUpdate = true;
        alarmManager.toggleAlarm(id);

        // Granular UI update
        const item = target.closest('.alarm-item');
        const timeDisplay = item ? item.querySelector('.alarm-time') : null;
        if (timeDisplay) {
          timeDisplay.classList.toggle('disabled', !target.checked);
        }
        clearTimeout(toggleRefreshTimeout);
        toggleRefreshTimeout = setTimeout(() => render(), 220);
        return;
      }

      // Cancel Snooze
      if (target.closest('.cancel-snooze-btn')) {
        e.stopPropagation();
        const btn = target.closest('.cancel-snooze-btn');
        const id = Number(btn.dataset.id);
        alarmManager.cancelSnooze(id);
        render();
        return;
      }

      // Undo Skip Next Occurrence
      if (target.closest('.cancel-skip-btn')) {
        e.stopPropagation();
        const btn = target.closest('.cancel-skip-btn');
        const id = Number(btn.dataset.id);
        alarmManager.cancelSkip(id);
        render();
        return;
      }

      // Delete Alarm (Edit Mode)
      if (target.closest('.delete-clock-btn')) {
        e.stopPropagation();
        const btn = target.closest('.delete-clock-btn');
        const id = Number(btn.dataset.id);
        const alarm = alarmManager.getAlarms().find(a => a.id === id);

        await confirmAndDelete(id, alarm);
        return;
      }

      // Edit Alarm (Click on Info)
      const alarmInfo = target.closest('.alarm-info');
      if (alarmInfo) {
        const id = Number(alarmInfo.dataset.id);
        openAlarmModal(id);
      }
    });

    // Context Menu via Delegation
    container.addEventListener('contextmenu', (e) => {
      const alarmInfo = e.target.closest('.alarm-info');
      if (alarmInfo) {
        e.preventDefault();
        const id = Number(alarmInfo.dataset.id);
        const alarm = alarmManager.getAlarms().find(a => a.id === id);

        const menuItems = [
          {
            label: 'Edit',
            primary: true,
            action: () => openAlarmModal(id)
          }
        ];

        if (alarm && alarm.enabled && alarm.repeat.length > 0) {
          if (alarm.skipOccurrence) {
            menuItems.push({
              label: 'Undo skip',
              action: () => alarmManager.cancelSkip(id)
            });
          } else {
            menuItems.push({
              label: 'Skip next',
              action: () => alarmManager.skipNextOccurrence(id)
            });
          }
        }

        menuItems.push(
          {
            label: 'Duplicate',
            action: () => alarmManager.duplicateAlarm(id)
          },
          {
            label: 'Delete',
            danger: true,
            action: () => confirmAndDelete(id, alarm)
          }
        );

        contextMenu.show(e.clientX, e.clientY, menuItems);
      }
    });
  }

  async function confirmAndDelete(id, alarm) {
    const label = alarm && alarm.label ? alarm.label : (alarm ? alarm.time : 'Alarm');
    if (await confirmDelete(label, 'Alarm')) {
      selectedAlarms.delete(id);
      alarmManager.deleteAlarm(id);
      render();
    }
  }

  function openAlarmModal(existingId = null) {
    let alarm = {
      time: '08:00',
      label: '',
      repeat: [],
      sound: audioManager.getLastUsedSound(),
      snoozeEnabled: true,
      snoozeInterval: 5
    };

    if (existingId) {
      const found = alarmManager.getAlarms().find(a => a.id === existingId);
      if (found) alarm = { ...found };
    }

    const days = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const allDaysSelected = days.every((_, i) => alarm.repeat.includes(i));
    const buttonText = allDaysSelected ? 'Clear' : 'Select all';

    const content = `
      <div style="text-align:center; padding: 20px 0;">
                <input type="time" id="modal-time" lang="${timeInputLang()}" value="${alarm.time}" style="font-size: 48px; background: transparent; border: none; color: white; font-family: inherit;">
            </div>
            
            <div class="modal-section alarm-repeat-section">
                <div style="display:flex; justify-content: space-between; align-items: baseline; margin-bottom: 10px;">
                     <span style="font-size: 14px; color: var(--text-secondary);">Repeat</span>
                     <button id="toggle-days-btn" style="background:none; border:none; color:var(--accent-orange); cursor:pointer; font-size:13px;">${buttonText}</button>
                </div>
                <div class="day-selector">
                    ${days.map((d, i) => `
                        <button type="button" class="day-option ${alarm.repeat.includes(i) ? 'selected' : ''}" data-day="${i}" aria-label="${dayNames[i]}" aria-pressed="${alarm.repeat.includes(i)}">${d}</button>
                    `).join('')}
                </div>
            </div>

            <div class="modal-section">
                <div class="modal-row">
                    <span>Label</span>
                    <input type="text" id="modal-label" value="${escapeHtml(alarm.label === 'Alarm' ? '' : alarm.label)}" placeholder="Alarm" maxlength="200">
                </div>
                <div class="modal-row">
                    <span>Sound</span>
                    <button id="modal-sound-trigger" class="sound-select-btn" data-sound="${alarm.sound}" title="${escapeHtml(audioManager.getSoundName(alarm.sound))}">
                        ${escapeHtml(audioManager.getSoundName(alarm.sound))}
                    </button>
                    <input type="hidden" id="modal-sound-value" value="${alarm.sound}">
                </div>
                <div class="modal-row">
                    <span>Snooze</span>
                    <label class="switch">
                        <input type="checkbox" id="modal-snooze" ${alarm.snoozeEnabled ? 'checked' : ''}>
                        <span class="slider round"></span>
                    </label>
                </div>
                <div class="modal-row" id="snooze-duration-row" style="display: ${alarm.snoozeEnabled ? 'flex' : 'none'}; flex-direction: column; align-items: stretch; gap: 10px;">
                    <div style="display:flex; justify-content:space-between;">
                        <span>Snooze for</span>
                        <span id="snooze-val-display" style="color:var(--text-secondary)">${alarm.snoozeInterval} min</span>
                    </div>
                    <input type="range" id="modal-snooze-interval" min="1" max="30" value="${alarm.snoozeInterval}" aria-label="Snooze for, in minutes" style="width: 100%; accent-color: var(--accent-orange);">
                </div>
            </div>
`;

    const overlay = showModal({
      title: existingId ? 'Edit alarm' : 'New alarm',
      content: content,
      onSave: (ov) => {
        const timeInput = ov.querySelector('#modal-time');
        const time = timeInput.value;
        // Empty while a part of it is cleared: such an alarm would never ring
        if (!time) {
          timeInput.focus();
          return false;
        }
        const label = ov.querySelector('#modal-label').value;
        const sound = ov.querySelector('#modal-sound-value').value;
        const snoozeEnabled = ov.querySelector('#modal-snooze').checked;
        const snoozeInterval = Number(ov.querySelector('#modal-snooze-interval').value);

        // Get the selected days
        const selectedDays = [];
        ov.querySelectorAll('.day-option.selected').forEach(el => {
          selectedDays.push(Number(el.dataset.day));
        });

        const data = {
          time,
          label,
          repeat: selectedDays,
          sound,
          snoozeEnabled,
          snoozeInterval
        };

        if (existingId) {
          alarmManager.updateAlarm(existingId, data);
        } else {
          alarmManager.addAlarm(data);
        }
        audioManager.setLastUsedSound(sound);
        render();
      }
    });

    // Modal interactivity — uses direct overlay reference
    const toggleBtn = overlay.querySelector('#toggle-days-btn');
    const dayOptions = overlay.querySelectorAll('.day-option');

    const updateButtonState = () => {
      const allSelected = Array.from(dayOptions).every(opt => opt.classList.contains('selected'));
      toggleBtn.textContent = allSelected ? 'Clear' : 'Select all';
      dayOptions.forEach(opt => opt.setAttribute('aria-pressed', opt.classList.contains('selected')));
    };
    updateButtonState();

    toggleBtn.onclick = () => {
      const allSelected = Array.from(dayOptions).every(opt => opt.classList.contains('selected'));
      dayOptions.forEach(opt => {
        if (allSelected) opt.classList.remove('selected');
        else opt.classList.add('selected');
      });
      updateButtonState();
    };

    dayOptions.forEach(opt => {
      opt.onclick = () => {
        opt.classList.toggle('selected');
        updateButtonState();
      };
    });

    const soundTrigger = overlay.querySelector('#modal-sound-trigger');
    const soundValue = overlay.querySelector('#modal-sound-value');
    if (soundTrigger) {
      soundTrigger.onclick = () => {
        openSoundPicker(soundValue.value, (selectedId) => {
          soundValue.value = selectedId;
          soundTrigger.textContent = audioManager.getSoundName(selectedId);
          audioManager.setLastUsedSound(selectedId);
        });
      };
    }

    const snoozeToggle = overlay.querySelector('#modal-snooze');
    const snoozeRow = overlay.querySelector('#snooze-duration-row');
    const snoozeInput = overlay.querySelector('#modal-snooze-interval');
    const snoozeDisplay = overlay.querySelector('#snooze-val-display');

    snoozeToggle.onchange = (e) => {
      snoozeRow.style.display = e.target.checked ? 'flex' : 'none';
    };

    snoozeInput.oninput = (e) => {
      snoozeDisplay.textContent = `${e.target.value} min`;
    };
  }

  // External updates (e.g. alarm fired and disabled)
  function onAlarmsUpdated() {
    if (ignoreNextUpdate) {
      ignoreNextUpdate = false;
      return;
    }
    render();
  }

  // Keep snooze and "Rings in..." countdowns live without rebuilding alarm rows
  function updateCountdowns() {
    if (!isWindowVisible()) return;
    const now = new Date();
    const nowMs = now.getTime();
    const alarms = alarmManager.getAlarms();
    const snoozeTimestamps = alarmManager.getSnoozedTimestamps();

    container.querySelectorAll('.alarm-snooze-line').forEach(el => {
      const id = Number(el.dataset.alarmId);
      const dueAt = snoozeTimestamps[id];
      const span = el.querySelector('.snooze-remaining');
      if (span && Number.isFinite(dueAt)) {
        const remSec = Math.max(0, Math.ceil((dueAt - nowMs) / 1000));
        const text = formatTime(remSec);
        if (span.textContent !== text) span.textContent = text;
      }
    });

    container.querySelectorAll('.alarm-countdown-line, .alarm-skip-line').forEach(el => {
      const id = Number(el.dataset.alarmId);
      const alarm = alarms.find(a => a.id === id);
      const span = el.querySelector('.alarm-countdown-val');
      if (!alarm || !span) return;
      const nextRing = alarmManager.getNextRingDate(alarm, now);
      const text = nextRing ? formatTimeUntil(nextRing, now) : '';
      if (span.textContent !== text) span.textContent = text;
    });
  }

  document.addEventListener('alarms-updated', onAlarmsUpdated);
  document.addEventListener('window-visibility', updateCountdowns);

  render();
  const countdownInterval = setInterval(updateCountdowns, 1000);

  return {
    element: container,
    cleanup: () => {
      clearInterval(countdownInterval);
      clearTimeout(toggleRefreshTimeout);
      document.removeEventListener('alarms-updated', onAlarmsUpdated);
      document.removeEventListener('window-visibility', updateCountdowns);
      swipe.destroy();
    }
  };
}
