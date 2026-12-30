import { showAlert } from './notification.js';
import { STORAGE_KEYS, LIMITS } from './constants.js';
import { loadList } from './storage.js';

export const SILENT_SOUND_ID = 'silent';

const FADE_IN_MS = 30_000;
const FADE_STEP_MS = 200;
const FADE_START = 0.08; // Share of the volume setting an alarm starts at

class AudioManager {
    constructor() {
        this.builtInSounds = [
            { id: 'default', name: 'Radar (Default)', data: 'sounds/radar.mp3' },
            { id: 'bell-notification', name: 'Bell Notification', data: 'sounds/bell-notification.wav' },
            { id: 'correct-answer-tone', name: 'Correct Answer Tone', data: 'sounds/correct-answer-tone.wav' },
            { id: 'eas-alarm', name: 'EAS Alarm', data: 'sounds/eas-alarm.mp3' },
            { id: 'futuristic-dial-tone', name: 'Futuristic Dial Tone', data: 'sounds/futuristic-dial-tone.wav' },
            { id: 'guitar-notification-alert', name: 'Guitar Notification Alert', data: 'sounds/guitar-notification-alert.wav' },
            { id: 'happy-bells-notification', name: 'Happy Bells Notification', data: 'sounds/happy-bells-notification.wav' },
            { id: 'magic-marimba', name: 'Magic Marimba', data: 'sounds/magic-marimba.wav' },
            { id: 'magic-notification-ring', name: 'Magic Notification Ring', data: 'sounds/magic-notification-ring.wav' },
            { id: 'marimba-ringtone', name: 'Marimba Ringtone', data: 'sounds/marimba-ringtone.wav' },
            { id: 'melodical-flute-music-notification', name: 'Melodical Flute Music', data: 'sounds/melodical-flute-music-notification.wav' },
            { id: 'retro-game-emergency-alarm', name: 'Retro Game Emergency', data: 'sounds/retro-game-emergency-alarm.wav' },
            { id: 'sci-fi-confirmation', name: 'Sci-Fi Confirmation', data: 'sounds/sci-fi-confirmation.wav' }
        ];

        this.customSounds = loadList(STORAGE_KEYS.CUSTOM_SOUNDS, sound => sound.id && sound.data);
        const storedVolume = parseFloat(localStorage.getItem(STORAGE_KEYS.ALARM_VOLUME));
        this.volume = Number.isFinite(storedVolume) ? Math.max(0, Math.min(1, storedVolume)) : 1.0;

        // Main audio for alarms and timers
        this.mainAudio = new Audio();
        this.mainAudio.volume = this.volume;
        this.fadeInterval = null;
        this.fadeStartedAt = 0;
        this.fadeDuration = FADE_IN_MS;

        // Interval step chimes get their own channel so they never cut off a ringing alarm
        this.chimeAudio = new Audio();
        this.chimeAudio.volume = this.volume;

        // Audio preview for settings
        this.previewAudio = new Audio();
        this.previewAudio.volume = this.volume;
    }

    getBuiltInSounds() {
        return this.builtInSounds;
    }

    getCustomSounds() {
        return this.customSounds;
    }

    getAllSounds() {
        return [...this.builtInSounds, ...this.customSounds];
    }

    getSoundById(id) {
        return this.getAllSounds().find(s => s.id === id);
    }

    isSilentSound(id) {
        return id === SILENT_SOUND_ID;
    }

    getSoundName(id) {
        if (this.isSilentSound(id)) return 'Silent (visual only)';
        const sound = this.getSoundById(id);
        return sound ? sound.name : 'Radar (Default)';
    }

    getLastUsedSound() {
        return localStorage.getItem(STORAGE_KEYS.LAST_USED_SOUND) || 'default';
    }

    setLastUsedSound(soundId) {
        localStorage.setItem(STORAGE_KEYS.LAST_USED_SOUND, soundId);
    }

    getVolume() {
        return this.volume;
    }

    setVolume(value) {
        this.volume = Math.max(0, Math.min(1, value));
        this._applyAlarmVolume();
        this.chimeAudio.volume = this.volume;
        this.previewAudio.volume = this.volume;
        localStorage.setItem(STORAGE_KEYS.ALARM_VOLUME, this.volume);
    }

    getSoundSrc(soundId) {
        // Fall back to the default if not found
        const sound = this.getSoundById(soundId) || this.builtInSounds[0];
        return sound.data;
    }

    // fadeInFrom: when the alarm started ringing (ms), to raise the volume gradually from that moment.
    // An alarm that was covered by another alert carries on where it was instead of going quiet again
    playAlarm(soundId, { fadeInFrom = null } = {}) {
        this._stopFade();
        if (this.isSilentSound(soundId)) {
            this.stopAlarm();
            return Promise.resolve();
        }
        if (fadeInFrom !== null) {
            this.fadeStartedAt = fadeInFrom;
            this.fadeDuration = FADE_IN_MS;
            this.fadeInterval = setInterval(() => this._applyAlarmVolume(), FADE_STEP_MS);
        }
        this._applyAlarmVolume();
        return this._play(this.mainAudio, this.getSoundSrc(soundId), true);
    }

    isAlarmFadeIn() {
        return localStorage.getItem(STORAGE_KEYS.ALARM_FADE_IN) === 'true';
    }

    setAlarmFadeIn(enabled) {
        localStorage.setItem(STORAGE_KEYS.ALARM_FADE_IN, String(enabled));
    }

    // Reach full volume sooner, for an alarm that stops by itself before the fade would end
    limitFade(ms) {
        this.fadeDuration = Math.min(this.fadeDuration, ms);
    }

    _stopFade() {
        clearInterval(this.fadeInterval);
        this.fadeInterval = null;
    }

    // The volume setting, or the part of it reached so far while fading in
    _applyAlarmVolume() {
        let level = 1;
        if (this.fadeInterval !== null) {
            const progress = Math.max(0, Math.min(1, (Date.now() - this.fadeStartedAt) / this.fadeDuration));
            // Squared, because loudness is heard on a curve: a straight line sounds loud almost at once
            level = FADE_START + (1 - FADE_START) * progress ** 2;
            if (progress >= 1) this._stopFade();
        }
        this.mainAudio.volume = this.volume * level;
    }

    async _play(audio, src, loop = false) {
        audio.src = src;
        audio.loop = loop;
        try {
            await audio.play();
        } catch (e) {
            if (e.name === 'AbortError') return; // Stopped or replaced while it was still loading
            console.error('Audio play failed', e);
            // e.g. a custom sound whose file was deleted: a silent alarm is worse than the wrong sound
            const fallback = this.builtInSounds[0].data;
            if (src !== fallback) await this._play(audio, fallback, loop);
        }
    }

    stopAlarm() {
        this._stopFade();
        this.mainAudio.pause();
        this.mainAudio.currentTime = 0;
    }

    // One-shot chime for interval steps
    playChime(soundId) {
        if (this.isSilentSound(soundId)) {
            this.stopChime();
            return Promise.resolve();
        }
        return this._play(this.chimeAudio, this.getSoundSrc(soundId));
    }

    stopChime() {
        this.chimeAudio.pause();
        this.chimeAudio.currentTime = 0;
    }

    // Preview methods
    playPreview(soundId) {
        this.stopPreview();
        if (this.isSilentSound(soundId)) return Promise.resolve();
        const src = this.getSoundSrc(soundId);
        this.previewAudio.src = src;
        this.previewAudio.loop = false;
        return this.previewAudio.play().catch(e => console.error("Preview play failed", e));
    }

    stopPreview() {
        this.previewAudio.pause();
        this.previewAudio.currentTime = 0;
    }

    getPreviewAudio() {
        return this.previewAudio;
    }

    // Custom sound management
    // data: the file bytes (Uint8Array) in Electron, a data URL in the browser
    async addCustomSound(name, data, extension = '.mp3') {
        const isElectron = !!window.electronAPI;
        const limit = isElectron ? LIMITS.MAX_CUSTOM_SOUNDS_ELECTRON : LIMITS.MAX_CUSTOM_SOUNDS_BROWSER;

        if (this.customSounds.length >= limit) {
            showAlert(`Maximum of ${limit} custom sounds allowed.`, 'Limit Reached');
            return false;
        }

        const id = 'custom_' + Date.now();
        let soundData = data;

        if (isElectron) {
            try {
                // Name the file after the unique id so two sounds with the same name can't overwrite each other
                soundData = await window.electronAPI.saveFile(id + extension, data);
            } catch (err) {
                console.error('Failed to save file natively:', err);
                showAlert('Failed to save sound file.', 'Error');
                return false;
            }
        }

        const newSound = {
            id,
            name: name,
            data: soundData,
            isNative: isElectron
        };

        this.customSounds.push(newSound);
        this.saveCustomSounds();
        return true;
    }

    async deleteCustomSound(id) {
        const sound = this.customSounds.find(s => s.id === id);
        if (!sound) return false;

        if (sound.isNative && window.electronAPI) {
            try {
                await window.electronAPI.deleteFile(sound.data);
            } catch (e) {
                console.warn("Could not delete physical file", e);
            }
        }

        this.customSounds = this.customSounds.filter(s => s.id !== id);
        this.saveCustomSounds();
        return true;
    }

    saveCustomSounds() {
        localStorage.setItem(STORAGE_KEYS.CUSTOM_SOUNDS, JSON.stringify(this.customSounds));
    }
}

export const audioManager = new AudioManager();
