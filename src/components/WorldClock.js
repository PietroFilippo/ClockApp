import { getTimezones } from '../data/timezones.js';
import { showModal } from '../utils/modal.js';
import { confirmDelete } from '../utils/notification.js';
import { escapeHtml } from '../utils/sanitize.js';
import { contextMenu } from '../utils/contextMenu.js';
import { STORAGE_KEYS } from '../utils/constants.js';
import { loadJSON } from '../utils/storage.js';
import { SwipeToDelete } from '../utils/SwipeToDelete.js';
import { formatClockParts, formatClockString } from '../utils/time.js';
import { isWindowVisible } from '../utils/visibility.js';

export function WorldClock() {
    const container = document.createElement('div');
    container.className = 'view-container world-clock-view';

    // State
    let clocks = (loadJSON(STORAGE_KEYS.WORLD_CLOCKS, null, Array.isArray) || [
        { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, label: 'Local Time' }
    ]).filter(clock => clock?.timezone);
    let isEditing = false;
    let draggedItemIndex = null;
    let selectedClocks = new Set();
    let showScrubber = false;
    let scrubOffsetMinutes = 0; // minutes offset from now while comparing times

    initDelegatedListeners();

    const swipe = new SwipeToDelete({
        container,
        itemSelector: '.clock-card',
        onDelete: async (item) => {
            const index = Number(item.dataset.index);
            const clock = clocks[index];
            if (!clock) return;
            if (await confirmDelete(clock.label, 'Clock')) {
                deleteClock(index);
            }
        },
        isDisabled: () => isEditing
    });

    function getReferenceDate() {
        return scrubOffsetMinutes === 0
            ? new Date()
            : new Date(Date.now() + scrubOffsetMinutes * 60_000);
    }

    function renderClocks() {
        // Create the static structure only once
        if (!container.querySelector('.header')) {
            container.innerHTML = `
          <div class="header">
            <button class="header-btn" id="edit-clock-btn">Edit</button>
            <h1>World Clock</h1>
            <div class="add-btn-container">
              <button class="header-btn" id="cancel-edit-clock-btn" style="display: none;">Cancel</button>
              <button class="header-btn" id="compare-clock-btn" title="Compare times across cities">Compare</button>
              <button class="header-icon-btn" id="add-clock-btn" title="Add city" aria-label="Add city"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>
            </div>
          </div>
          <div id="world-clock-scrubber" class="world-clock-scrubber" style="display: none;"></div>
          <div class="clock-list"></div>
        `;
        }

        // Nothing left to edit: leave edit mode, which hides the + button
        if (isEditing && clocks.length === 0) {
            isEditing = false;
            selectedClocks.clear();
        }

        // Update header
        updateHeaderState();
        renderScrubber();
        // Update the list of clocks
        updateClockList();
    }

    function formatScrubOffset(minutes) {
        if (minutes === 0) return 'Live';
        const sign = minutes > 0 ? '+' : '−';
        const abs = Math.abs(minutes);
        const h = Math.floor(abs / 60);
        const m = abs % 60;
        if (h > 0 && m > 0) return `${sign}${h}h ${m}m`;
        if (h > 0) return `${sign}${h}h`;
        return `${sign}${m}m`;
    }

    function renderScrubber() {
        const el = container.querySelector('#world-clock-scrubber');
        if (!el) return;

        if (!showScrubber || isEditing) {
            el.style.display = 'none';
            return;
        }

        el.style.display = '';
        const refDate = getReferenceDate();
        const refTime = formatClockString(refDate);
        const offsetText = formatScrubOffset(scrubOffsetMinutes);

        if (!el.querySelector('#clock-scrub-range')) {
            el.innerHTML = `
              <div class="scrubber-top">
                <span class="scrubber-status">
                  <span class="scrubber-local-label">Local: <strong id="scrubber-local-time">${refTime}</strong></span>
                  <span class="scrubber-offset-pill ${scrubOffsetMinutes !== 0 ? 'shifted' : ''}" id="scrubber-offset-pill">${offsetText}</span>
                </span>
                <button type="button" class="scrubber-reset-btn" id="scrubber-reset-btn" ${scrubOffsetMinutes === 0 ? 'disabled' : ''}>Now</button>
              </div>
              <input type="range" id="clock-scrub-range" class="scrubber-range" min="-720" max="720" step="15" value="${scrubOffsetMinutes}" aria-label="Compare time offset in minutes">
              <div class="scrubber-ticks" aria-hidden="true">
                <span>−12h</span><span>−6h</span><span>Now</span><span>+6h</span><span>+12h</span>
              </div>
            `;

            const range = el.querySelector('#clock-scrub-range');
            range.oninput = (e) => {
                scrubOffsetMinutes = Number(e.target.value) || 0;
                updateScrubberReadout();
                updateTimes();
            };
            el.querySelector('#scrubber-reset-btn').onclick = () => {
                scrubOffsetMinutes = 0;
                range.value = '0';
                updateScrubberReadout();
                updateTimes();
            };
        } else {
            updateScrubberReadout();
        }
    }

    function updateScrubberReadout() {
        const el = container.querySelector('#world-clock-scrubber');
        if (!el || el.style.display === 'none') return;
        const timeEl = el.querySelector('#scrubber-local-time');
        const pillEl = el.querySelector('#scrubber-offset-pill');
        const resetBtn = el.querySelector('#scrubber-reset-btn');
        if (timeEl) timeEl.textContent = formatClockString(getReferenceDate());
        if (pillEl) {
            pillEl.textContent = formatScrubOffset(scrubOffsetMinutes);
            pillEl.classList.toggle('shifted', scrubOffsetMinutes !== 0);
        }
        if (resetBtn) resetBtn.disabled = scrubOffsetMinutes === 0;
    }

    function updateHeaderState() {
        const editBtn = container.querySelector('#edit-clock-btn');
        if (editBtn) {
            if (isEditing && selectedClocks.size > 0) {
                editBtn.textContent = `Delete (${selectedClocks.size})`;
                editBtn.classList.add('danger');
            } else {
                editBtn.textContent = isEditing ? 'Done' : 'Edit';
                editBtn.classList.remove('danger');
            }
            editBtn.style.visibility = clocks.length > 0 ? 'visible' : 'hidden';
        }

        const addBtn = container.querySelector('#add-clock-btn');
        const compareBtn = container.querySelector('#compare-clock-btn');
        const cancelBtn = container.querySelector('#cancel-edit-clock-btn');
        if (addBtn) addBtn.style.display = isEditing ? 'none' : '';
        if (compareBtn) {
            compareBtn.style.display = isEditing ? 'none' : '';
            compareBtn.textContent = showScrubber ? 'Done' : 'Compare';
        }
        if (cancelBtn) cancelBtn.style.display = isEditing ? '' : 'none';
    }

    function updateClockList() {
        const clockList = container.querySelector('.clock-list');
        if (!clockList) return;

        clockList.classList.toggle('edit-mode', isEditing);

        clockList.querySelector('.clock-empty-msg')?.remove();
        if (clocks.length === 0) {
            clockList.innerHTML = '<p class="clock-empty-msg">No clocks yet. Add a city with the + button.</p>';
            return;
        }

        // Map of existing elements by index
        const existingCards = new Map();
        clockList.querySelectorAll('.clock-card[data-index]').forEach(el => {
            existingCards.set(Number(el.dataset.index), el);
        });

        // Current IDs (indexes)
        const currentIndices = new Set(clocks.map((_, i) => i));

        // Remove cards that no longer exist
        for (const [idx, el] of existingCards) {
            if (!currentIndices.has(idx)) {
                el.remove();
                existingCards.delete(idx);
            }
        }

        // Update or create each card in the correct order
        let previousNode = null;
        for (let i = 0; i < clocks.length; i++) {
            const clock = clocks[i];
            const existingEl = existingCards.get(i);
            const newHTML = createClockHTML(clock, i);

            if (existingEl) {
                // Update content if it changed
                const temp = document.createElement('div');
                temp.innerHTML = newHTML;
                const newEl = temp.firstElementChild;

                if (existingEl.innerHTML !== newEl.innerHTML ||
                    existingEl.className !== newEl.className) {
                    existingEl.className = newEl.className;
                    existingEl.innerHTML = newEl.innerHTML;
                    existingEl.setAttribute('draggable', String(isEditing));
                }

                // Ensure the correct order
                if (existingEl.previousElementSibling !== previousNode) {
                    if (previousNode) {
                        previousNode.after(existingEl);
                    } else {
                        clockList.prepend(existingEl);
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
                    clockList.prepend(newEl);
                }
                previousNode = newEl;
            }
        }
    }

    function formatClockTimeHTML(timezone, date = new Date()) {
        const { time, period } = formatClockParts(date, { timeZone: timezone });
        return period ? `${time}<span class="time-period">${period}</span>` : time;
    }

    // "GMT+5:30", "GMT-3" or "GMT"
    function getGMTOffset(timezone, date = new Date()) {
        try {
            const str = date.toLocaleTimeString('en-US', { timeZone: timezone, timeZoneName: 'shortOffset', hour12: false });
            return str.split(' ').pop();
        } catch (e) {
            return '';
        }
    }

    // Relative calendar day ("Today"/"Tomorrow"/"Yesterday"), hour diff ("+3HRS", "+8:30HRS"), and daytime flag
    function getRelativeCityMeta(timezone, refDate = new Date()) {
        try {
            const parts = new Intl.DateTimeFormat('en-CA', {
                timeZone: timezone,
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                hourCycle: 'h23'
            }).formatToParts(refDate);

            const pick = (type) => Number(parts.find(p => p.type === type)?.value);
            const cityY = pick('year');
            const cityM = pick('month');
            const cityD = pick('day');
            const cityH = pick('hour');
            const cityMin = pick('minute');

            const localDayUTC = Date.UTC(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
            const cityDayUTC = Date.UTC(cityY, cityM - 1, cityD);
            const dayDiff = Math.round((cityDayUTC - localDayUTC) / 86_400_000);
            const dayLabel = dayDiff === 0
                ? 'Today'
                : (dayDiff === 1 ? 'Tomorrow' : (dayDiff === -1 ? 'Yesterday' : `${dayDiff > 0 ? '+' : ''}${dayDiff}d`));

            const cityWallUTC = Date.UTC(cityY, cityM - 1, cityD, cityH, cityMin);
            const localWallUTC = Date.UTC(refDate.getFullYear(), refDate.getMonth(), refDate.getDate(), refDate.getHours(), refDate.getMinutes());
            const diffMin = Math.round((cityWallUTC - localWallUTC) / 60_000);

            let offsetLabel;
            if (diffMin === 0) {
                offsetLabel = '+0HRS';
            } else {
                const sign = diffMin > 0 ? '+' : '-';
                const absMin = Math.abs(diffMin);
                const h = Math.floor(absMin / 60);
                const m = absMin % 60;
                if (m === 0) offsetLabel = `${sign}${h}${h === 1 ? 'HR' : 'HRS'}`;
                else offsetLabel = `${sign}${h}:${String(m).padStart(2, '0')}HRS`;
            }

            return {
                relativeText: `${dayLabel}, ${offsetLabel}`,
                isDay: cityH >= 6 && cityH < 18
            };
        } catch (e) {
            return { relativeText: '', isDay: true };
        }
    }

    function parseOffsetMinutes(offset) {
        const match = offset.match(/GMT([+-])(\d+)(?::(\d+))?/);
        if (!match) return 0;
        const minutes = Number(match[2]) * 60 + Number(match[3] || 0);
        return match[1] === '+' ? minutes : -minutes;
    }

    function createClockHTML(clock, index) {
        const refDate = getReferenceDate();
        const { relativeText, isDay } = getRelativeCityMeta(clock.timezone, refDate);
        const dayIcon = isDay ? '☀️' : '🌙';
        const dayTitle = isDay ? 'Daytime' : 'Nighttime';

        return `
      <div class="clock-card swipe-container ${selectedClocks.has(index) ? 'selected' : ''}" data-index="${index}" draggable="${isEditing}">
        <div class="swipe-content">
          <button class="delete-clock-btn" data-index="${index}">−</button>
          <div class="clock-card-inner">
              <div class="clock-info">
                <span class="clock-relative"><span class="clock-relative-text">${relativeText}</span><span class="clock-day-icon" title="${dayTitle}" aria-label="${dayTitle}">${dayIcon}</span></span>
                <span class="clock-label">${escapeHtml(clock.label)}</span>
                <span class="clock-timezone">${escapeHtml(clock.country || clock.timezone)} <span class="clock-gmt">${getGMTOffset(clock.timezone, refDate)}</span></span>
              </div>
              <div class="clock-time">${formatClockTimeHTML(clock.timezone, refDate)}</div>
          </div>
          ${isEditing ? `<input type="checkbox" class="select-checkbox" data-index="${index}" ${selectedClocks.has(index) ? 'checked' : ''} style="margin-left:12px;">` : ''}
          ${isEditing ? `<div class="drag-handle" draggable="true">≡</div>` : ''}
        </div>
        <button class="swipe-delete-btn"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg></button>
      </div>
    `;
    }

    function initDelegatedListeners() {
        container.addEventListener('click', async (e) => {
            const target = e.target;

            // Header Buttons
            if (target.closest('#add-clock-btn')) {
                openCitySearch();
                return;
            }

            if (target.closest('#compare-clock-btn')) {
                showScrubber = !showScrubber;
                if (!showScrubber) scrubOffsetMinutes = 0;
                renderClocks();
                return;
            }

            if (target.closest('#edit-clock-btn')) {
                if (isEditing && selectedClocks.size > 0) {
                    const count = selectedClocks.size;
                    if (await confirmDelete(`${count} clock${count > 1 ? 's' : ''}`, 'Selected')) {
                        // Delete from highest index to lowest to avoid shifting
                        const indices = [...selectedClocks].sort((a, b) => b - a);
                        for (const idx of indices) {
                            clocks.splice(idx, 1);
                        }
                        selectedClocks.clear();
                        saveClocks();
                        renderClocks();
                    }
                } else {
                    isEditing = !isEditing;
                    selectedClocks.clear();
                    renderClocks();
                }
                return;
            }

            // Cancel editing
            if (target.closest('#cancel-edit-clock-btn')) {
                isEditing = false;
                selectedClocks.clear();
                renderClocks();
                return;
            }

            // Select checkbox in edit mode
            if (target.classList.contains('select-checkbox')) {
                e.stopPropagation();
                const index = Number(target.dataset.index);
                if (target.checked) {
                    selectedClocks.add(index);
                } else {
                    selectedClocks.delete(index);
                }
                updateHeaderState();
                const card = target.closest('.clock-card');
                if (card) card.classList.toggle('selected', target.checked);
                return;
            }

            // Delete Clock button (single)
            if (target.closest('.delete-clock-btn')) {
                const btn = target.closest('.delete-clock-btn');
                const index = Number(btn.dataset.index);
                const clock = clocks[index];
                if (!clock) return;

                if (await confirmDelete(clock.label, 'Clock')) {
                    deleteClock(index);
                }
                return;
            }
        });

        container.addEventListener('contextmenu', (e) => {
            const card = e.target.closest('.clock-card');
            if (card) {
                e.preventDefault();
                const index = Number(card.dataset.index);
                const clock = clocks[index];
                if (!clock) return;

                contextMenu.show(e.clientX, e.clientY, [
                    {
                        label: 'Rename',
                        primary: true,
                        action: () => openRenameModal(index)
                    },
                    {
                        label: 'Delete',
                        danger: true,
                        action: async () => {
                            if (await confirmDelete(clock.label, 'Clock')) {
                                deleteClock(index);
                            }
                        }
                    }
                ]);
            }
        });

        // Drag and Drop Delegation
        container.addEventListener('dragstart', (e) => {
            if (!isEditing) {
                e.preventDefault();
                return;
            }
            const card = e.target.closest('.clock-card');
            if (card) {
                draggedItemIndex = Number(card.dataset.index);
                // setTimeout so the drag ghost is created before hiding the element
                setTimeout(() => card.classList.add('dragging'), 0);
                e.dataTransfer.effectAllowed = 'move';
            }
        });

        container.addEventListener('dragend', (e) => {
            const card = e.target.closest('.clock-card');
            if (card) {
                card.classList.remove('dragging');
                draggedItemIndex = null;
                // Dropped outside the list: put the cards back in their saved order (no-op after a real drop)
                updateClockList();
            }
        });

        // dragover must be on the list container to allow the drop
        container.addEventListener('dragover', (e) => {
            if (!isEditing) return;
            e.preventDefault(); // allows drop

            const list = container.querySelector('.clock-list');
            if (!list) return;

            const afterElement = getDragAfterElement(list, e.clientY);
            const draggable = list.querySelector('.dragging');
            if (!draggable) return;

            if (afterElement == null) {
                list.appendChild(draggable);
            } else {
                list.insertBefore(draggable, afterElement);
            }
        });

        container.addEventListener('drop', (e) => {
            if (!isEditing) return;
            e.preventDefault();
            saveNewOrder();
        });
    }

    function getDragAfterElement(container, y) {
        const draggableElements = [...container.querySelectorAll('.clock-card:not(.dragging)')];

        return draggableElements.reduce((closest, child) => {
            const box = child.getBoundingClientRect();
            const offset = y - box.top - box.height / 2;
            if (offset < 0 && offset > closest.offset) {
                return { offset: offset, element: child };
            } else {
                return closest;
            }
        }, { offset: Number.NEGATIVE_INFINITY }).element;
    }

    function saveNewOrder() {
        const reorderedClocks = [];
        const currentCards = container.querySelectorAll('.clock-card');
        currentCards.forEach(card => {
            const idx = Number(card.dataset.index);
            reorderedClocks.push(clocks[idx]);
        });

        clocks = reorderedClocks;
        saveClocks();
        renderClocks();
    }

    function saveClocks() {
        localStorage.setItem(STORAGE_KEYS.WORLD_CLOCKS, JSON.stringify(clocks));
    }

    function deleteClock(index) {
        clocks.splice(index, 1);
        saveClocks();
        selectedClocks.clear();
        renderClocks();
    }

    function openRenameModal(index) {
        const clock = clocks[index];
        if (!clock) return;

        const overlay = showModal({
            title: 'Rename Clock',
            content: `
              <div class="modal-section">
                <div class="modal-row">
                  <span>Label</span>
                  <input type="text" id="rename-clock-input" value="${escapeHtml(clock.label)}" placeholder="${escapeHtml(clock.timezone)}" maxlength="60">
                </div>
              </div>
            `,
            onSave: (ov) => {
                const newLabel = ov.querySelector('#rename-clock-input').value.trim();
                if (!newLabel) return false;
                clocks[index].label = newLabel;
                saveClocks();
                renderClocks();
            }
        });
        const input = overlay.querySelector('#rename-clock-input');
        if (input) {
            input.focus();
            input.select();
        }
    }

    function updateTimes() {
        // Pause updates during drag to avoid visual glitches
        if (draggedItemIndex !== null || !isWindowVisible()) return;

        const refDate = getReferenceDate();
        updateScrubberReadout();

        container.querySelectorAll('.clock-card').forEach((card, index) => {
            const clock = clocks[index];
            if (!clock) return;

            const timeEl = card.querySelector('.clock-time');
            const html = formatClockTimeHTML(clock.timezone, refDate);
            if (timeEl && timeEl.innerHTML !== html) timeEl.innerHTML = html;

            const { relativeText, isDay } = getRelativeCityMeta(clock.timezone, refDate);
            const relEl = card.querySelector('.clock-relative-text');
            if (relEl && relEl.textContent !== relativeText) relEl.textContent = relativeText;

            const iconEl = card.querySelector('.clock-day-icon');
            const icon = isDay ? '☀️' : '🌙';
            if (iconEl && iconEl.textContent !== icon) {
                iconEl.textContent = icon;
                const title = isDay ? 'Daytime' : 'Nighttime';
                iconEl.title = title;
                iconEl.setAttribute('aria-label', title);
            }

            const gmtEl = card.querySelector('.clock-gmt');
            const gmt = getGMTOffset(clock.timezone, refDate);
            if (gmtEl && gmtEl.textContent !== gmt) gmtEl.textContent = gmt;
        });
    }

    // City search modal
    function openCitySearch() {
        // Filters (reset every time the modal opens)
        let activeSort = 'az';       // 'az' | 'za' | 'gmt+' | 'gmt-'
        let activeContinent = 'All'; // 'All' | continent name
        let activeLetters = new Set(); // Selected letters
        let searchTerm = '';

        let selectedCitiesMap = new Map(); // Stores zone -> { timezone, label, country }

        const continents = ['All', 'Africa', 'Americas', 'Asia', 'Europe', 'Oceania'];
        const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

        // Working out an offset is slow, and there are 400+ of them: do it once per opening
        // instead of again for every keystroke and sort comparison
        const cities = getTimezones().map(tz => {
            const offset = getGMTOffset(tz.zone);
            return { ...tz, offset, offsetMinutes: parseOffsetMinutes(offset) };
        });

        const overlay = showModal({
            title: 'Choose Cities',
            content: `
                <input type="text" id="city-search" class="modal-input" placeholder="Search city or country..." style="width: 100%; margin-bottom: 12px;">
                
                <div class="city-filter-bar">
                    <div class="city-filter-row">
                        <div class="city-sort-dropdown">
                            <select id="city-sort">
                                <option value="az">A → Z</option>
                                <option value="za">Z → A</option>
                                <option value="gmt+">GMT ↑</option>
                                <option value="gmt-">GMT ↓</option>
                            </select>
                        </div>
                        <div class="city-sort-dropdown">
                            <select id="continent-filter">
                                ${continents.map(c => `<option value="${c}">${c === 'All' ? 'All Continents' : c}</option>`).join('')}
                            </select>
                        </div>
                        <button class="city-clear-btn" id="clear-filters" style="display:none;" title="Clear all filters">✕</button>
                    </div>
                    <div class="city-letter-index" id="letter-index">
                        ${letters.map(l => `<button class="letter-btn" data-letter="${l}">${l}</button>`).join('')}
                    </div>
                </div>

                <div id="city-list" class="city-list-container">
                    <!-- populated by JS -->
                </div>
            `,
            onSave: () => {
                selectedCitiesMap.forEach(data => addClock(data));
                selectedCitiesMap.clear();
            }
        });

        const saveBtn = overlay.querySelector('.save');

        const searchInput = overlay.querySelector('#city-search');
        const cityListEl = overlay.querySelector('#city-list');
        const sortSelect = overlay.querySelector('#city-sort');
        const continentSelect = overlay.querySelector('#continent-filter');
        const letterIndexContainer = overlay.querySelector('#letter-index');
        const clearBtn = overlay.querySelector('#clear-filters');

        searchInput.focus();

        function hasActiveFilters() {
            return activeSort !== 'az' || activeContinent !== 'All' || activeLetters.size > 0 || searchTerm !== '';
        }

        function updateClearButton() {
            clearBtn.style.display = hasActiveFilters() ? 'flex' : 'none';
        }

        function updateSaveButton() {
            const count = selectedCitiesMap.size;
            saveBtn.textContent = `Add Selected (${count})`;
            saveBtn.disabled = count === 0;
        }

        const compareCities = {
            'az': (a, b) => a.city.localeCompare(b.city),
            'za': (a, b) => b.city.localeCompare(a.city),
            'gmt+': (a, b) => a.offsetMinutes - b.offsetMinutes,
            'gmt-': (a, b) => b.offsetMinutes - a.offsetMinutes
        };
        const initialOf = (tz) => tz.city.charAt(0).toUpperCase();

        function applyFilters() {
            const term = searchTerm.toLowerCase();
            const matching = cities.filter(tz =>
                (activeContinent === 'All' || tz.continent === activeContinent) &&
                (tz.city.toLowerCase().includes(term) || tz.country.toLowerCase().includes(term))
            );

            // Letters are offered based on the search and continent only, not on the letters already picked
            const availableLetters = new Set(matching.map(initialOf));
            letterIndexContainer.querySelectorAll('.letter-btn').forEach(btn => {
                const letter = btn.dataset.letter;
                btn.classList.toggle('disabled', !availableLetters.has(letter));
                btn.classList.toggle('active', activeLetters.has(letter));
            });
            updateClearButton();

            const shown = activeLetters.size > 0 ? matching.filter(tz => activeLetters.has(initialOf(tz))) : matching;
            cityListEl.innerHTML = renderCityList(shown.sort(compareCities[activeSort]));
        }

        // Search input
        searchInput.oninput = (e) => {
            searchTerm = e.target.value;
            applyFilters();
        };

        // Sort dropdown
        sortSelect.onchange = (e) => {
            activeSort = e.target.value;
            applyFilters();
        };

        // Continent dropdown
        continentSelect.onchange = (e) => {
            activeContinent = e.target.value;
            activeLetters.clear();
            applyFilters();
        };

        // Letter index (multi-select toggle)
        letterIndexContainer.onclick = (e) => {
            const btn = e.target.closest('.letter-btn');
            if (!btn || btn.classList.contains('disabled')) return;

            const letter = btn.dataset.letter;

            // Toggle: add to or remove from the set
            if (activeLetters.has(letter)) {
                activeLetters.delete(letter);
            } else {
                activeLetters.add(letter);
            }

            applyFilters();
        };

        // Clear all filters
        clearBtn.onclick = () => {
            activeSort = 'az';
            activeContinent = 'All';
            activeLetters.clear();
            searchTerm = '';
            searchInput.value = '';
            sortSelect.value = 'az';
            continentSelect.value = 'All';
            applyFilters();
        };

        function renderCityList(list) {
            if (list.length === 0) return '<div style="text-align:center; padding: 20px; color: #8e8e93;">No results</div>';
            return list.map(tz => {
                const isSelected = selectedCitiesMap.has(tz.zone);
                const isAlreadyAdded = clocks.some(c => c.timezone === tz.zone);

                return `
            <button class="city-item-btn ${isSelected ? 'selected' : ''}" 
                data-zone="${tz.zone}" 
                data-city="${escapeHtml(tz.city)}" 
                data-country="${escapeHtml(tz.country)}"
                ${isAlreadyAdded ? 'disabled' : ''}>
                <div class="city-select-wrapper">
                    <input type="checkbox" class="city-select-checkbox" ${isSelected ? 'checked' : ''} ${isAlreadyAdded ? 'disabled' : ''}>
                    <span style="font-weight: 500;">${escapeHtml(tz.city)}</span>
                </div>
                <span class="city-meta">
                    ${escapeHtml(tz.country)} 
                    <span class="city-offset">${tz.offset}</span>
                </span>
            </button>
          `}).join('');
        }

        cityListEl.onclick = (e) => {
            const btn = e.target.closest('.city-item-btn:not(:disabled)');
            if (!btn) return;

            const { zone, city, country } = btn.dataset;
            const isSelected = !selectedCitiesMap.has(zone);
            if (isSelected) {
                selectedCitiesMap.set(zone, { timezone: zone, label: city, country });
            } else {
                selectedCitiesMap.delete(zone);
            }
            btn.classList.toggle('selected', isSelected);
            btn.querySelector('.city-select-checkbox').checked = isSelected;
            updateSaveButton();
        };

        // Initial render
        updateSaveButton();
        applyFilters();
    }

    function addClock(clockData) {
        if (clocks.some(c => c.timezone === clockData.timezone)) {
            return;
        }
        clocks.push(clockData);
        saveClocks();
        renderClocks();
        updateTimes();
    }

    renderClocks();

    const intervalId = setInterval(updateTimes, 1000);
    document.addEventListener('window-visibility', updateTimes);

    return {
        element: container,
        cleanup: () => {
            clearInterval(intervalId);
            document.removeEventListener('window-visibility', updateTimes);
            swipe.destroy();
        }
    };
}
