// Automatic updates from GitHub Releases (packaged app only).
//
// electron-updater pulls in ~150 files, which used to hold up every launch before a window could
// even be created. It's now loaded for the first check, well after the app is up.
import { app } from 'electron';

const FIRST_CHECK_DELAY_MS = 20 * 1000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // The app usually lives in the tray for days
const RETRY_DELAY_MS = 15 * 60 * 1000; // The network often isn't up yet right after logging in
const INSTALL_DELAY_MS = 1500; // Leaves "Restarting..." on screen for a moment

let updaterPromise = null;
let checkTimer = null;
let sendToWindow = () => { };
let canInstall = () => true;

function loadUpdater() {
    updaterPromise ??= import('electron-updater').then(({ default: { autoUpdater } }) => {
        autoUpdater.autoDownload = false;
        autoUpdater.autoInstallOnAppQuit = false;

        autoUpdater.on('update-available', ({ version }) => {
            sendToWindow('update-available', {
                version,
                releaseUrl: `https://github.com/PietroFilippo/ClockApp/releases/tag/v${version}`
            });
        });
        autoUpdater.on('download-progress', ({ percent }) => {
            sendToWindow('update-progress', { percent: Math.round(percent) });
        });
        autoUpdater.on('update-downloaded', () => {
            sendToWindow('update-downloaded');
            setTimeout(() => {
                if (canInstall()) autoUpdater.quitAndInstall(false, true);
            }, INSTALL_DELAY_MS);
        });
        autoUpdater.on('error', (err) => {
            console.error('Auto-updater error:', err?.message || err);
            sendToWindow('update-error');
        });

        return autoUpdater;
    });
    return updaterPromise;
}

async function check() {
    let nextCheck = CHECK_INTERVAL_MS;
    try {
        const autoUpdater = await loadUpdater();
        await autoUpdater.checkForUpdates();
    } catch (err) {
        console.log('Update check failed:', err.message);
        nextCheck = RETRY_DELAY_MS;
    }
    scheduleUpdateCheck(nextCheck);
}

// Only one check is ever pending. Called again when the page reloads, which drops the update banner
export function scheduleUpdateCheck(delay = FIRST_CHECK_DELAY_MS) {
    if (!app.isPackaged) return;
    clearTimeout(checkTimer);
    checkTimer = setTimeout(check, delay);
}

// send(channel, data): deliver a message to the main window. mayInstall(): false while Windows is shutting down
export function initUpdater({ send, mayInstall }) {
    sendToWindow = send;
    canInstall = mayInstall;
}

export async function downloadUpdate() {
    try {
        const autoUpdater = await loadUpdater();
        await autoUpdater.downloadUpdate();
    } catch (err) {
        console.error('Download update failed:', err.message);
    }
}
