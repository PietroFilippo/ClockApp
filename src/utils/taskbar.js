// Shows the active countdown (or the running stopwatch) in the window title and on the taskbar button,
// so it can be read while the app is minimized
import { timerManager } from '../modules/TimerManager.js';
import { stopwatchManager } from '../modules/StopwatchManager.js';
import { formatTime } from './time.js';

const DEFAULT_TITLE = 'Clock App';
const NO_PROGRESS = -1;

let stopwatchTicker = null;
let lastProgress = null;

function show(title, progress = NO_PROGRESS) {
    // Electron's window title follows document.title
    if (document.title !== title) document.title = title;
    if (window.electronAPI && progress !== lastProgress) window.electronAPI.setProgressBar(progress);
    lastProgress = progress;
}

function update() {
    // Timers already announce every second; a running stopwatch doesn't, so it needs its own tick
    if (stopwatchManager.isRunning && !stopwatchTicker) {
        stopwatchTicker = setInterval(update, 1000);
    } else if (!stopwatchManager.isRunning && stopwatchTicker) {
        clearInterval(stopwatchTicker);
        stopwatchTicker = null;
    }

    const running = timerManager.getAllTimers().filter(t => t.isRunning && !t.isPaused);
    if (running.length > 0) {
        // The timer closest to finishing takes priority over the others and over the stopwatch
        const nearest = running.reduce((a, b) => (a.remainingSeconds < b.remainingSeconds ? a : b));
        const label = nearest.label ? ` — ${nearest.label}` : '';
        // The bar fills up as time passes
        show(`⏱ ${formatTime(nearest.remainingSeconds)}${label}`, 1 - nearest.remainingSeconds / nearest.totalSeconds);
    } else if (stopwatchManager.isRunning) {
        show(`⏱ ${formatTime(Math.floor(stopwatchManager.getElapsed() / 1000))}`);
    } else {
        show(DEFAULT_TITLE);
    }
}

export function initTaskbar() {
    ['timers-tick', 'timer-added', 'timer-removed', 'timer-finished', 'stopwatch-update']
        .forEach(event => document.addEventListener(event, update));
    update();
}
