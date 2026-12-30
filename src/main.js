import './assets/styles/index.css';
import { Navigation } from './components/Navigation.js';
import { WorldClock } from './components/WorldClock.js';
import { Alarm } from './components/Alarm.js';
import { Stopwatch } from './components/Stopwatch.js';
import { Timer } from './components/Timer.js';
import { Interval, promptSaveInterval } from './components/Interval.js';
import { Settings } from './components/Settings.js';
import { alarmManager } from './modules/AlarmManager.js';
import { timerManager } from './modules/TimerManager.js';
import { intervalTimerManager } from './modules/IntervalTimerManager.js';
import { notificationService, timerDurationLabel } from './services/NotificationService.js';
import { showRingOverlay } from './components/RingOverlay.js';
import { initUpdateBanner } from './components/UpdateBanner.js';
import { truncate } from './utils/notification.js';
import { STORAGE_KEYS } from './utils/constants.js';
import { initShortcuts } from './utils/shortcuts.js';
import { initTaskbar } from './utils/taskbar.js';
import { formatHHMM } from './utils/time.js';

alarmManager.init();

// The ring overlay on screen: { element, type, id }
let currentOverlay = null;

// Remove a ring overlay without stopping its alert (the alert was handled elsewhere)
function dismissOverlayElement(element) {
  if (currentOverlay && currentOverlay.element === element) currentOverlay = null;
  element.dismiss();
}

function dismissOverlay(matches = () => true) {
  if (currentOverlay && matches(currentOverlay)) {
    dismissOverlayElement(currentOverlay.element);
  }
}

const isOverlayFor = (type, id) => (overlay) => overlay.type === type && overlay.id === id;

// 1 -> "1st", 2 -> "2nd", 3 -> "3rd", 4 -> "4th" ... for the repeated-timer title
function ordinal(n) {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const suffix = { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th';
  return `${n}${suffix}`;
}

function onNotificationRing(e) {
  const alert = e.detail;

  // Replace the existing overlay (prevents stacking)
  dismissOverlay();

  let timeDisplay, title, label, actionButton = null, secondaryButton = null, stopLabel;

  if (alert.type === 'alarm') {
    const isSnooze = alert.data.isSnooze;
    timeDisplay = isSnooze ? (alert.title.match(/\((.*?)\)/)?.[1] || formatHHMM(alert.data.alarm.time)) : formatHHMM(alert.data.alarm.time);
    title = isSnooze ? 'Snoozed alarm' : 'Alarm';
    label = truncate(alert.data.alarm.label || '', 60);

    if (alert.snoozeEnabled) {
      actionButton = {
        text: `Snooze for ${alert.data.alarm.snoozeInterval || 9} min`,
        onClick: (ovl) => {
          dismissOverlayElement(ovl);
          alarmManager.snoozeAlarm(alert.id);
        }
      };
    }
  } else if (alert.type === 'timer') {
    // Repeat count lives in the title only; the body shows the label, or the duration when unlabeled
    const duration = timerDurationLabel(alert.data);
    const customLabel = alert.body && alert.body !== 'Time is up!' ? truncate(alert.body, 60) : '';
    title = alert.repeatCount > 0 ? `Timer, ${ordinal(alert.repeatCount + 1)} time` : 'Timer';
    if (customLabel) {
      timeDisplay = customLabel;
      label = duration ? `${duration} timer is up` : 'Time is up';
    } else {
      timeDisplay = duration || 'Time is up';
      label = duration ? 'Time is up' : '';
    }

    actionButton = {
      text: 'Repeat',
      onClick: (ovl) => {
        dismissOverlayElement(ovl);
        timerManager.repeatFromAlert(alert.id);
      }
    };
  } else if (alert.type === 'interval') {
    const { presetLabel, presetId } = alert.data;
    title = 'Interval finished';
    timeDisplay = presetLabel || 'All steps completed';
    label = presetLabel ? 'All steps completed' : '';
    stopLabel = alert.silent ? 'Done' : 'Stop';

    actionButton = {
      text: 'Restart',
      onClick: (ovl) => {
        dismissOverlayElement(ovl);
        intervalTimerManager.restartFromAlert();
      }
    };

    // An interval started from the draft isn't saved yet: offer to keep it
    if (!presetId) {
      secondaryButton = {
        text: 'Save',
        onClick: (ovl) => {
          dismissOverlayElement(ovl);
          notificationService.stopAlert(alert.id);
          promptSaveInterval(alert.data);
        }
      };
    }
  }

  const overlay = showRingOverlay({
    title,
    timeDisplay,
    label,
    actionButton,
    secondaryButton,
    stopLabel,
    type: alert.type,
    silent: alert.silent,
    onStop: () => {
      // Forget this overlay first: stopping can synchronously show the next alert's overlay
      if (currentOverlay && currentOverlay.element === overlay) currentOverlay = null;
      if (alert.type === 'alarm') {
        alarmManager.stopAlarm(alert.id);
      } else {
        notificationService.stopAlert(alert.id);
      }
    }
  });

  currentOverlay = { element: overlay, type: alert.type, id: alert.id };
}

document.addEventListener('notification-ring', onNotificationRing);

// Listeners for alerts handled from the notification popup
document.addEventListener('timer-stop-requested', (e) => dismissOverlay(isOverlayFor('timer', e.detail?.id)));
document.addEventListener('timer-repeat-requested', (e) => dismissOverlay(isOverlayFor('timer', e.detail?.id)));
document.addEventListener('alarm-stop-requested', (e) => dismissOverlay(isOverlayFor('alarm', e.detail.id)));
document.addEventListener('alarm-snooze-requested', (e) => dismissOverlay(isOverlayFor('alarm', e.detail.id)));

// Auto-action for an alert left ringing (see NotificationService): same as clicking its button
document.addEventListener('notification-action', (e) => {
  const { action, id, type } = e.detail;
  dismissOverlay(isOverlayFor(type, id));

  if (type === 'alarm') {
    if (action === 'snooze') alarmManager.snoozeAlarm(id);
    else alarmManager.stopAlarm(id);
  } else if (type === 'interval') {
    if (action === 'repeat') intervalTimerManager.restartFromAlert();
    else notificationService.stopAlert(id);
  } else if (action === 'repeat') {
    timerManager.repeatFromAlert(id);
  } else {
    notificationService.stopAlert(id);
  }
});

document.addEventListener('all-alerts-stopped', () => dismissOverlay());

const app = document.querySelector('#app');

let currentTab = localStorage.getItem(STORAGE_KEYS.ACTIVE_TAB) || 'world-clock';
let activeComponentCleanup = null;
const scrollPositions = {};

function onTabChange(newTab) {
  if (currentTab === newTab) return;

  // Save the scroll position of the current tab before switching
  const contentArea = document.querySelector('#content');
  if (contentArea) {
    scrollPositions[currentTab] = contentArea.scrollTop;
  }

  currentTab = newTab;
  localStorage.setItem(STORAGE_KEYS.ACTIVE_TAB, currentTab);
  updateView();
  updateNav();
}

function render() {
  app.innerHTML = `
    <div class="app-container">
      <div id="title-bar" class="title-bar">
        <div class="title-bar-drag">
          <img class="title-bar-icon" src="icon-64.png" alt="" draggable="false">
          <span class="title-bar-text">Clock App</span>
        </div>
        <div class="title-bar-controls">
          <button id="min-btn" class="title-btn">−</button>
          <button id="max-btn" class="title-btn">▢</button>
          <button id="close-btn" class="title-btn">×</button>
        </div>
      </div>
      <main id="content" class="content-area"></main>
      <footer id="nav-container"></footer>
    </div>
  `;

  // Window Controls Listeners
  const minBtn = app.querySelector('#min-btn');
  const maxBtn = app.querySelector('#max-btn');
  const closeBtn = app.querySelector('#close-btn');

  if (window.electronAPI) {
    if (minBtn) minBtn.onclick = () => window.electronAPI.minimizeWindow();
    if (maxBtn) maxBtn.onclick = () => window.electronAPI.maximizeWindow();
    if (closeBtn) closeBtn.onclick = () => window.electronAPI.closeWindow();

    // Stopwatch shortcuts: system-wide or in-app only, per the Global Shortcuts setting
    window.electronAPI.getSettings().then(settings => initShortcuts(settings.globalShortcuts === true));
  } else {
    initShortcuts(false);
  }

  const navContainer = app.querySelector('#nav-container');

  // Render Navigation
  navContainer.appendChild(Navigation(currentTab, onTabChange));

  updateView({ isFirstView: true });
}

function updateView({ isFirstView = false } = {}) {
  const contentArea = document.querySelector('#content');

  // Clean up previous component
  if (activeComponentCleanup) {
    activeComponentCleanup();
    activeComponentCleanup = null;
  }

  contentArea.innerHTML = ''; // Clear current view
  // At launch the first view appears at once; fading it in would only make the start feel slower
  contentArea.classList.toggle('no-entrance', isFirstView);

  let componentResult;
  switch (currentTab) {
    case 'world-clock': componentResult = WorldClock(); break;
    case 'alarm': componentResult = Alarm(); break;
    case 'stopwatch': componentResult = Stopwatch(); break;
    case 'timer': componentResult = Timer(); break;
    case 'interval': componentResult = Interval(); break;
    case 'settings': componentResult = Settings(); break;
    default: componentResult = WorldClock();
  }

  // Handles both DOM Node and { element, cleanup } returns
  if (componentResult instanceof Node) {
    contentArea.appendChild(componentResult);
  } else if (componentResult && componentResult.element) {
    contentArea.appendChild(componentResult.element);
    if (componentResult.cleanup) {
      activeComponentCleanup = componentResult.cleanup;
    }
  }

  if (isFirstView) return; // Nothing to scroll back to, and resetting it would force an extra layout

  // Restore scroll position
  if (scrollPositions[currentTab] !== undefined) {
    setTimeout(() => {
      contentArea.scrollTop = scrollPositions[currentTab];
    }, 0);
  } else {
    contentArea.scrollTop = 0;
  }
}

function updateNav() {
  const navContainer = document.querySelector('#nav-container');
  const hadFocus = navContainer.contains(document.activeElement);
  navContainer.innerHTML = '';

  navContainer.appendChild(Navigation(currentTab, onTabChange));
  // The bar is rebuilt: keep a keyboard user on the tab they just picked
  if (hadFocus) navContainer.querySelector('.active')?.focus();
}

render();
initTaskbar();
initUpdateBanner();

// Ctrl+1..6 switches directly between tabs when no modal is open
const TAB_ORDER = ['world-clock', 'alarm', 'stopwatch', 'timer', 'interval', 'settings'];
window.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || !e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
  if (document.querySelector('.modal-overlay')) return;
  const idx = Number(e.key) - 1;
  if (Number.isInteger(idx) && idx >= 0 && idx < TAB_ORDER.length) {
    e.preventDefault();
    onTabChange(TAB_ORDER[idx]);
  }
});

// Rows that act as buttons (alarms, timers, saved intervals) answer Enter and Space like real ones
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  if (e.defaultPrevented || e.target.getAttribute?.('role') !== 'button') return;
  e.preventDefault();
  if (!e.repeat) e.target.click();
});

// Offline cache for the browser build only (service workers can't run on Electron's file:// pages)
if (import.meta.env.PROD && 'serviceWorker' in navigator && !window.electronAPI) {
  navigator.serviceWorker.register(`sw.js?v=${__APP_VERSION__}`)
    .catch(err => console.warn('Offline cache unavailable:', err));
}
