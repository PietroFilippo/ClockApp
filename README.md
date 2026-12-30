# ⏰ Clock App

A desktop clock app inspired by the iOS Clock app, built with **Electron**, **Vite**, and vanilla **JavaScript**.

[![GitHub Release](https://img.shields.io/github/v/release/PietroFilippo/ClockApp?style=flat-square)](https://github.com/PietroFilippo/ClockApp/releases/latest)
[![Electron](https://img.shields.io/badge/Electron-40-47848F?style=flat-square&logo=electron)](https://www.electronjs.org/)

---

## Features

- **World Clock** — 400+ cities via `Intl.supportedValuesOf('timeZone')` with relative day/hour offsets (`Today, +3HRS`), day/night icons, custom clock renaming, a **Compare** time scrubber (±12 h), continent/letter filters, A–Z / GMT sorting, and drag-to-reorder in Edit mode.
- **Alarms** — Custom labels, weekday repeat schedules, next-ring and live snooze countdowns, one-click skip-next occurrence and duplicate, configurable snooze (1–30 min), optional gentle fade-in, and 13 bundled sounds plus **Silent (visual only)** and custom audio files (falls back to default if a custom file goes missing).
- **Stopwatch** — Hundredths-of-a-second digital and canvas analog views with a blue lap hand (swipe or click dots to switch), live current-lap row with total elapsed times, fastest/slowest lap highlighting with a custom color picker, 1×–2× speed multiplier, customizable shortcuts, and `.txt` export.
- **Timers** — Up to 10 simultaneous countdown cards with finish-time readouts (`🔔 09:15`), a circular progress detail view, live editing of ongoing timers (remaining time, label, sound, `+1 min`, and Reset), quick duration chips, Recents (20) and Saved presets (10, with replace picker), and one-click repeat from alerts.
- **Intervals** — Multi-step cycles (up to 30 steps, 10 saved presets, configurable repeat rounds or `∞` loop) with drag-and-drop and inline name/duration editing, live draft persistence, a separate audio channel for step chimes, and a finish notice (brief chime by default, or ring until stopped via Settings; Restart, Done/Stop, and Save for unsaved runs). Cancelling an unsaved run puts its steps back in the draft.
- **Notifications** — Windows native notifications (click to open the app), custom draggable always-on-top popups (corner or custom screen position, focus toggle, auto-close), and an in-app overlay with optional auto-stop / snooze / repeat timeouts.
- **Desktop Integration & Reliability** — System tray (its tooltip shows the active countdown and next alarm), taskbar countdown title and progress bar (tracks the nearest running timer, running interval, or stopwatch), automatic updates via GitHub Releases, deadline-based timing across sleep/restarts, deferred startup with no blank window flash, local Crashpad dumps (`%APPDATA%\Clock App\Crashpad`), and corrupt-data recovery (`<key>.corrupt`).

*World Clock, Alarms, Timers, and Intervals all support swipe-left to delete, bulk Edit multi-select, and right-click context menus.*

---

## Settings

| Setting | Description |
|---|---|
| **Time format** | 24-hour or 12-hour (AM/PM) across World Clock, Alarms (including the alarm editor), and timer end times |
| **Start at login** | Opens Clock App shortly after Windows login (packaged app; Task Scheduler task with Run-key fallback) |
| **Minimize to tray** | Keeps the app running in the background when closed; turn off to quit on close |
| **Prevent sleep** | Keeps the computer and display awake while a timer or interval is running (paused countdowns don't block sleep) |
| **Notifications take focus** | App popups take keyboard focus when they appear |
| **Notification style** | Windows notification, App popup, Both, or None (sounds and the in-app overlay still work) |
| **Popup position** | Corner presets or Custom via **Choose a spot on screen** |
| **Close popup after** | 5 s – 10 min, Custom (seconds), or Never (0); closing or auto-closing a popup only hides it without stopping the alert |
| **Fade in alarms** | Alarms start quiet and reach full volume within 30 seconds (sooner when **Ring for** is shorter) |
| **Ring when interval finishes** | Keeps ringing when an interval ends instead of playing a brief chime |
| **Ring for** / **Then** | Separate timeouts and actions for timers/ringing intervals (Stop/Repeat) and alarms (Stop/Snooze); Until dismissed (0) disables automatic actions |
| **Global shortcuts** | System-wide stopwatch shortcuts (off on new installs; existing installs keep their setting); conflicts are flagged in Settings and **Shortcuts** |
| **Exit Clock App** | Fully quits the app after confirmation |

---

## Installation & Development

### Download

**[Download latest installer (.exe)](https://github.com/PietroFilippo/ClockApp/releases/latest)**

**Create a desktop icon** is checked by default and optional. Uninstalling removes the desktop shortcut and start-at-login entry; automatic updates keep both. Packaged builds check GitHub Releases for updates shortly after startup and every 6 hours (retrying after 15 minutes on error).

### Run from Source

Requires **Node.js** 20.19+ or 22.12+ (Vite 7) and npm.

```bash
git clone https://github.com/PietroFilippo/ClockApp.git
cd ClockApp
npm install
npm run electron:dev
```

| Script | Description |
|---|---|
| `npm run dev` | Vite dev server (browser frontend only) |
| `npm run build` | Production frontend build (`dist/`) |
| `npm run preview` | Preview built frontend in the browser |
| `npm run electron:dev` | Initial Vite build, then Vite watch + Electron against `dist/` |
| `npm run electron:build` | Production build + Windows NSIS installer in `release/` |
| `npm run electron:publish` | Build and publish to GitHub Releases |

To release a new version, bump `version` in `package.json` (`npm version <x.y.z> --no-git-tag-version`); the version shown in Settings and the browser service-worker cache name follow it.

---

## Shortcuts

| Shortcut | Action |
|---|---|
| `Alt+P` | Start or pause stopwatch* |
| `Alt+L` | Record lap* |
| `Alt+S` | Stop stopwatch* |
| `Alt+R` | Reset and start stopwatch* |
| `Ctrl+1`–`Ctrl+6` | Switch tabs (when no modal is open) |
| `Enter` | Save or confirm the top dialog (on a focused button or row, presses it instead) |
| `Escape` | Close the top dialog or menu, cancel recording a shortcut, or stop an in-app ringing alert |
| `Ctrl+Q` | Fully quit the app (while focused) |
| `Ctrl+R` / `Ctrl+Shift+I` | Reload / DevTools (development only) |

\* Customize in **Stopwatch → Shortcuts**. With **Global shortcuts** off, they work on any tab while the app is focused (except inside inputs, textareas, or selects, or while recording).

---

## Architecture

Electron 40 · Vite 7 · Vanilla ES Modules · Plain CSS · `electron-builder` 26 (NSIS) · `electron-updater` 6

```
clockapp/
├── electron/         # Main process: main.js, loginItem.js, updater.js, preload.js, popup & position picker HTML
├── src/
│   ├── components/   # Views (WorldClock, Alarm, Stopwatch, Timer, Interval, Settings, Navigation, RingOverlay, UpdateBanner)
│   ├── modules/      # State & timing engines (Alarm, Timer, IntervalTimer, Stopwatch managers)
│   ├── services/     # NotificationService (alert stack, auto-actions, native/popup dispatch)
│   ├── utils/        # Audio, shortcuts, swipe-to-delete, color/sound pickers, modals, taskbar, storage, visibility
│   ├── data/         # Lazy-loaded Intl time zone catalog (timezones.js)
│   └── assets/styles/# Theme variables, layout, component, and per-feature CSS
├── public/           # Icons, 13 bundled sounds, PWA manifest & browser service worker
└── build/            # NSIS installer/uninstaller hooks (installer.nsh)
```

- **Storage & IPC**: Renderer data lives in `localStorage` (corrupt values are backed up to `<key>.corrupt`; unusable list items are skipped). Main-process settings live in `settings.json` (falling back to defaults if unreadable) and custom audio files in `%APPDATA%\Clock App\sounds`. IPC uses `contextBridge` (`contextIsolation: true`, `nodeIntegration: false`); `save-setting` validates key names and types, while sender validation on other channels remains incomplete.
- **Startup & Lifecycle**: **Start at login** uses a Task Scheduler logon task (`Clock App (<user>)`, 3 s delay) to skip Windows' sequential Run-key queue without admin rights, falling back to the Run key if needed. Windows open transparent and reveal on first contentful paint (`showOncePainted()`, 5 s fallback). The tray icon, login-task sync (5 s), `electron-updater` import (20 s), and time zone list load after the first screen. Windows shutdown/logoff handlers save window state and flush storage, and renderer crash recovery is capped at 3 attempts per minute.

---

## Known Limitations

- **Browser version**: the alarm editor's time field follows the browser's language, not the **Time format** setting.
- **Closed app, sleep & clock changes**: Alerts cannot fire while the app is closed or the PC is asleep. Timers and intervals catch up on wake or reopen, and missed alarms/snoozes recover within 30 minutes. Because timing relies on the system clock (`Date.now()`), manual clock changes affect active countdowns and stopwatch elapsed time.
- **Intervals**: **Save** is only in the in-app finish notice, and finish notices are not persisted across restarts.
- **Task Manager Startup tab**: Because **Start at login** uses Task Scheduler, the app isn't listed in Task Manager's Startup tab — use **Start at login** in Settings instead.
- **Windows / OS constraints**: Unsigned installers and updates may trigger SmartScreen; custom popups may not appear over Exclusive Fullscreen games; Electron's power-save blocker cannot guarantee staying awake in every situation; Windows doesn't animate minimized taskbar hover previews (the window title and progress bar are used instead).
- **Minor behaviors**: Repeating a finished timer can exceed the 10-timer limit so repeats never fail; automatic update checks are disabled in development builds.
