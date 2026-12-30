import { STORAGE_KEYS } from './constants.js';

export function formatTime(totalSeconds) {
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;

    if (h > 0) {
        return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function getTimeFormat() {
    return localStorage.getItem(STORAGE_KEYS.TIME_FORMAT) === '12h' ? '12h' : '24h';
}

export function is12HourFormat() {
    return getTimeFormat() === '12h';
}

export function setTimeFormat(format) {
    const normalized = format === '12h' ? '12h' : '24h';
    localStorage.setItem(STORAGE_KEYS.TIME_FORMAT, normalized);
    document.dispatchEvent(new CustomEvent('time-format-changed', { detail: { format: normalized } }));
}

// The browser's own time fields follow the language of the element, not our setting: give them one
// that uses the chosen format
export function timeInputLang() {
    return is12HourFormat() ? 'en-US' : 'en-GB';
}

// Format a Date into { time, period } respecting the user's 12h/24h preference
export function formatClockParts(date, { timeZone } = {}) {
    const use12h = is12HourFormat();
    const opts = {
        hour: use12h ? 'numeric' : '2-digit',
        minute: '2-digit',
        hourCycle: use12h ? 'h12' : 'h23'
    };
    if (timeZone) opts.timeZone = timeZone;

    try {
        const parts = new Intl.DateTimeFormat('en-US', opts).formatToParts(date);
        const hour = parts.find(p => p.type === 'hour')?.value ?? '--';
        const minute = parts.find(p => p.type === 'minute')?.value ?? '--';
        const period = use12h ? (parts.find(p => p.type === 'dayPeriod')?.value || '').toUpperCase() : '';
        return { time: `${hour}:${minute}`, period };
    } catch (e) {
        return { time: '--:--', period: '' };
    }
}

export function formatClockString(date, options) {
    const { time, period } = formatClockParts(date, options);
    return period ? `${time} ${period}` : time;
}

// Format a stored "HH:MM" (24h) string into { time, period }
export function formatHHMMParts(hhmm) {
    const [hStr, mStr] = String(hhmm || '').split(':');
    const h = Number(hStr);
    const m = Number(mStr);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return { time: String(hhmm || '--:--'), period: '' };

    const mm = String(m).padStart(2, '0');
    if (!is12HourFormat()) {
        return { time: `${String(h).padStart(2, '0')}:${mm}`, period: '' };
    }
    const period = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 || 12;
    return { time: `${h12}:${mm}`, period };
}

export function formatHHMM(hhmm) {
    const { time, period } = formatHHMMParts(hhmm);
    return period ? `${time} ${period}` : time;
}

// Attach oninput validation to a time input element
export function attachTimeInputValidation(input, max, { maxDigits, onChange } = {}) {
    input.oninput = () => {
        let val = parseInt(input.value);
        if (val > max) input.value = max;
        if (val < 0) input.value = 0;
        if (maxDigits && input.value.length > maxDigits) input.value = input.value.slice(0, maxDigits);
        if (onChange) onChange();
    };
}
