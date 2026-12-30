const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    // Global shortcuts
    registerGlobalShortcuts: (shortcuts) => ipcRenderer.invoke('register-global-shortcuts', shortcuts),
    unregisterGlobalShortcuts: () => ipcRenderer.send('unregister-global-shortcuts'),
    onGlobalShortcut: (callback) => ipcRenderer.on('global-shortcut-triggered', (event, action) => callback(action)),
    saveFile: (filename, content) => ipcRenderer.invoke('save-file', filename, content),
    deleteFile: (filename) => ipcRenderer.invoke('delete-file', filename),
    // Settings
    getSettings: () => ipcRenderer.invoke('get-settings'),
    saveSetting: (key, value) => ipcRenderer.invoke('save-setting', key, value),
    setPowerBlocker: (enabled, source) => ipcRenderer.invoke('set-power-blocker', enabled, source),
    showCustomNotification: (data) => ipcRenderer.invoke('show-custom-notification', data),
    closeCustomNotification: () => ipcRenderer.invoke('close-custom-notification'),
    onNotificationAction: (callback) => ipcRenderer.on('notification-action', (event, data) => callback(data)),
    exitApp: () => ipcRenderer.invoke('exit-app'),
    minimizeWindow: () => ipcRenderer.send('window-minimize'),
    maximizeWindow: () => ipcRenderer.send('window-maximize'),
    closeWindow: () => ipcRenderer.send('window-close'),
    onWindowVisibility: (callback) => ipcRenderer.on('window-visibility', (event, isVisible) => callback(isVisible)),
    pickCustomPosition: () => ipcRenderer.invoke('pick-custom-notification-position'),

    showWindow: () => ipcRenderer.send('show-window'),
    setTrayTooltip: (text) => ipcRenderer.send('set-tray-tooltip', text),

    // Taskbar progress bar
    setProgressBar: (progress) => ipcRenderer.send('set-progress-bar', progress),

    // Secondary windows API
    moveWindow: (data) => ipcRenderer.send('window-move', data),
    sendNotificationAction: (data) => ipcRenderer.send('notification-action', data),
    saveCustomPosition: () => ipcRenderer.send('save-custom-position'),
    onUpdateContent: (callback) => ipcRenderer.on('update-content', (event, data) => callback(data)),

    // Auto-Update API
    onUpdateAvailable: (callback) => ipcRenderer.on('update-available', (event, data) => callback(data)),
    onUpdateProgress: (callback) => ipcRenderer.on('update-progress', (event, data) => callback(data)),
    onUpdateDownloaded: (callback) => ipcRenderer.on('update-downloaded', () => callback()),
    onUpdateError: (callback) => ipcRenderer.on('update-error', () => callback()),
    startUpdateDownload: () => ipcRenderer.invoke('start-update-download'),
    openExternal: (url) => ipcRenderer.invoke('open-external', url)
});

// Tells the main process that this window has something to show, see showOncePainted() in main.js
new PerformanceObserver((list, observer) => {
    if (list.getEntriesByName('first-contentful-paint').length === 0) return;
    observer.disconnect();
    ipcRenderer.send('content-painted');
}).observe({ type: 'paint', buffered: true });
