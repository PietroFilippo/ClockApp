// Shows the active countdown (timer, interval, or running stopwatch) in the window title and on the
// taskbar button, so it can be read while the app is minimized. The tray icon's tooltip has it too,
// along with the next alarm
import { alarmManager } from '../modules/AlarmManager.js';
import { timerManager } from '../modules/TimerManager.js';
import { intervalTimerManager } from '../modules/IntervalTimerManager.js';
import { stopwatchManager } from '../modules/StopwatchManager.js';
import { formatTime, formatClockString } from './time.js';
import { truncate } from './notification.js';

const DEFAULT_TITLE = 'Clock App';
const NO_PROGRESS = -1;

let stopwatchTicker = null;
let lastProgress = null;
let lastTooltip = null;
let nextAlarmText = '';

function show(title, progress = NO_PROGRESS) {
    // Electron's window title follows document.title
    if (document.title !== title) document.title = title;
    if (window.electronAPI && progress !== lastProgress) window.electronAPI.setProgressBar(progress);
    lastProgress = progress;

    // Windows cuts tooltips at 127 characters: a long label must not push the alarm out
    const tooltip = [truncate(title, 70), nextAlarmText].filter(Boolean).join('\n');
    if (window.electronAPI && tooltip !== lastTooltip) window.electronAPI.setTrayTooltip(tooltip);
    lastTooltip = tooltip;
}

// "Next alarm: 07:30", "Next alarm: tomorrow 07:30" or "Next alarm: Fri 07:30"
function updateNextAlarm() {
    const next = alarmManager.getNextRing();
    nextAlarmText = '';
    if (next) {
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        let day = '';
        if (next.toDateString() === tomorrow.toDateString()) day = 'tomorrow ';
        else if (next.toDateString() !== new Date().toDateString()) day = `${next.toLocaleDateString('en-US', { weekday: 'short' })} `;
        nextAlarmText = `Next alarm: ${day}${formatClockString(next)}`;
    }
    update();
}

function update() {
    // Timers and intervals already announce every second; a running stopwatch doesn't, so it needs its own tick
    if (stopwatchManager.isRunning && !stopwatchTicker) {
        stopwatchTicker = setInterval(update, 1000);
    } else if (!stopwatchManager.isRunning && stopwatchTicker) {
        clearInterval(stopwatchTicker);
        stopwatchTicker = null;
    }

    const running = timerManager.getAllTimers().filter(t => t.isRunning && !t.isPaused);
    const intervalState = intervalTimerManager.getState();

    if (running.length > 0) {
        // The timer closest to finishing takes priority over the others and over the stopwatch
        const nearest = running.reduce((a, b) => (a.remainingSeconds < b.remainingSeconds ? a : b));
        const label = nearest.label ? ` — ${nearest.label}` : '';
        // The bar fills up as time passes
        show(`⏱ ${formatTime(nearest.remainingSeconds)}${label}`, 1 - nearest.remainingSeconds / nearest.totalSeconds);
    } else if (intervalState.isRunning && !intervalState.isPaused) {
        const stepLabel = intervalState.currentStepLabel || `Step ${intervalState.currentStepIndex + 1}`;
        const stepPos = `(${intervalState.currentStepIndex + 1}/${intervalState.totalStepsCount})`;
        const progress = intervalState.totalSecondsCurrentStep > 0
            ? 1 - intervalState.remainingSeconds / intervalState.totalSecondsCurrentStep
            : NO_PROGRESS;
        show(`⏱ ${formatTime(intervalState.remainingSeconds)} — ${stepLabel} ${stepPos}`, progress);
    } else if (stopwatchManager.isRunning) {
        show(`⏱ ${formatTime(Math.floor(stopwatchManager.getElapsed() / 1000))}`);
    } else {
        show(DEFAULT_TITLE);
    }
}

export function initTaskbar() {
    [
        'timers-tick', 'timer-added', 'timer-removed', 'timer-finished',
        'interval-timer-updated', 'interval-timer-finished',
        'stopwatch-update'
    ].forEach(event => document.addEventListener(event, update));

    ['alarms-updated', 'time-format-changed'].forEach(event => document.addEventListener(event, updateNextAlarm));
    setInterval(updateNextAlarm, 60_000); // "tomorrow" turns into today at midnight
    updateNextAlarm();
}
