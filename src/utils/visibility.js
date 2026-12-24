// Whether the window can be seen. Electron keeps the page running at full speed in the background so
// alarms stay on time, which also means document.hidden never changes: the main process reports it instead
let visible = true;

export const isWindowVisible = () => visible;

window.electronAPI?.onWindowVisibility((isVisible) => {
    visible = isVisible;
    document.dispatchEvent(new CustomEvent('window-visibility'));
});
