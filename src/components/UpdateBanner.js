// "A new version is available" banner under the title bar, with download progress
import { escapeHtml } from '../utils/sanitize.js';

function showBanner({ version, releaseUrl }) {
    // Checks repeat every few hours: don't stack banners
    if (document.querySelector('.update-banner')) return;

    const banner = document.createElement('div');
    banner.className = 'update-banner';
    banner.innerHTML = `
      <div class="update-banner-content">
        <span class="update-banner-icon">⬆</span>
        <span class="update-banner-text">Version <strong>${escapeHtml(version)}</strong> is available!</span>
        <div class="update-banner-actions">
          <button class="update-btn update-btn-primary" id="update-now-btn">Update</button>
          <button class="update-btn update-btn-secondary" id="update-view-btn">View Release</button>
          <button class="update-btn update-btn-dismiss" id="update-dismiss-btn" aria-label="Dismiss">✕</button>
        </div>
      </div>
      <div class="update-progress-bar" style="display: none;">
        <div class="update-progress-fill"></div>
      </div>
    `;
    document.querySelector('#content').before(banner);

    const updateBtn = banner.querySelector('#update-now-btn');
    updateBtn.onclick = () => {
        banner.querySelector('.update-banner-text').textContent = 'Downloading update...';
        updateBtn.disabled = true;
        updateBtn.textContent = 'Downloading...';
        banner.querySelector('.update-progress-bar').style.display = 'block';
        window.electronAPI.startUpdateDownload();
    };
    banner.querySelector('#update-view-btn').onclick = () => window.electronAPI.openExternal(releaseUrl);
    banner.querySelector('#update-dismiss-btn').onclick = () => banner.remove();
}

export function initUpdateBanner() {
    if (!window.electronAPI) return;

    window.electronAPI.onUpdateAvailable(showBanner);

    // The banner can be dismissed mid-download, so every update looks it up again
    window.electronAPI.onUpdateProgress(({ percent }) => {
        const banner = document.querySelector('.update-banner');
        if (!banner) return;
        banner.querySelector('.update-progress-fill').style.width = `${percent}%`;
        banner.querySelector('.update-banner-text').textContent = `Downloading update... ${percent}%`;
    });

    window.electronAPI.onUpdateDownloaded(() => {
        const banner = document.querySelector('.update-banner');
        if (!banner) return;
        banner.querySelector('.update-banner-text').textContent = 'Update downloaded! Restarting...';
        banner.querySelector('#update-now-btn').textContent = 'Installing...';
    });

    window.electronAPI.onUpdateError(() => {
        const banner = document.querySelector('.update-banner');
        const updateBtn = banner?.querySelector('#update-now-btn');
        // Only relevant while a download started from the banner is in progress
        if (!updateBtn?.disabled) return;
        banner.querySelector('.update-banner-text').textContent = 'Update failed. Please try again.';
        banner.querySelector('.update-progress-bar').style.display = 'none';
        updateBtn.disabled = false;
        updateBtn.textContent = 'Retry';
    });
}
