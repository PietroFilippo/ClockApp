// "Start at login" (packaged app only).
//
// Windows works through the registry's Run key one app at a time, waiting up to 30 seconds for each,
// and only starts once the desktop has settled. With a few startup apps installed, that alone can
// delay this one by more than a minute. A Task Scheduler logon task skips the queue and doesn't need
// admin rights, so that's what is used; the Run key is only the fallback when a task can't be created.
import { app } from 'electron';
import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';

const TASK_VERSION = 1; // Bump when the task definition below changes, so existing installs recreate it
// Task names are shared by every user of the PC. build/installer.nsh deletes this same name on uninstall
const taskName = `Clock App (${process.env.USERNAME})`;

// Identifies the task this version would create, to tell whether the installed one is up to date
const taskSignature = () => `${TASK_VERSION}|${process.execPath}`;

// Run one of Windows' own command line tools. Never rejects: a failure is just { ok: false }
function runSystemTool(name, ...args) {
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', name);
    return new Promise((resolve) => {
        execFile(exe, args, { windowsHide: true }, (error, stdout) => resolve({ ok: !error, stdout: stdout || '' }));
    });
}

const schtasks = async (...args) => (await runSystemTool('schtasks.exe', ...args)).ok;

const escapeXml = (text) => text.replace(/[<>&"']/g, (char) => `&#${char.charCodeAt(0)};`);

// - Delay: lets the taskbar appear first, so the app and the desktop don't fight over the disk
// - Priority 5: tasks default to 7, which means below-normal CPU and low disk priority
// - ExecutionTimeLimit PT0S: tasks are otherwise stopped after three days
function taskDefinition() {
    const user = escapeXml(`${process.env.USERDOMAIN}\\${process.env.USERNAME}`);
    return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Opens Clock App when you log in. Change it in Clock App under Settings, Start at login.</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <UserId>${user}</UserId>
      <Delay>PT3S</Delay>
    </LogonTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>${user}</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>5</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>${escapeXml(process.execPath)}</Command>
    </Exec>
  </Actions>
</Task>`;
}

async function createTask() {
    const xmlPath = path.join(app.getPath('temp'), `clock-app-login-task-${process.pid}.xml`);
    try {
        await fs.promises.writeFile(xmlPath, `\uFEFF${taskDefinition()}`, 'utf16le');
        return await schtasks('/Create', '/TN', taskName, '/XML', xmlPath, '/F');
    } catch (e) {
        console.error('Could not create the login task:', e);
        return false;
    } finally {
        await fs.promises.rm(xmlPath, { force: true }).catch(() => { });
    }
}

// Every Run key entry that starts this app, whatever its name: versions before 1.3 used another one.
// The path is quoted because it contains spaces. Versions up to 3.4.0 wrote it unquoted, and Electron
// only finds an entry when asked for it in the same form
const quotedExe = `"${process.execPath}"`;
const getRunEntries = () => [{}, { path: quotedExe }]
    .flatMap(options => app.getLoginItemSettings(options).launchItems || []);

// Whether a Run key entry is turned off in Task Manager's Startup tab. An odd first byte means off;
// `enabled` alone won't do, as Electron also reports false for "on" values it doesn't know, like 0x06
async function isTurnedOff({ name, enabled }) {
    if (enabled) return false;
    const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run';
    const { stdout } = await runSystemTool('reg.exe', 'query', key, '/v', name);
    const firstByte = stdout.match(/REG_BINARY\s+([0-9A-F]{2})/i)?.[1];
    return !firstByte || parseInt(firstByte, 16) % 2 === 1;
}

function removeRunEntries() {
    getRunEntries().forEach(({ name }) => app.setLoginItemSettings({ openAtLogin: false, name }));
}

async function apply(settings, save) {
    if (process.platform !== 'win32') {
        app.setLoginItemSettings({ openAtLogin: settings.autoLaunch });
        return;
    }

    if (!settings.autoLaunch) {
        if (settings.loginTask) {
            const isGone = await schtasks('/Delete', '/TN', taskName, '/F') || !await schtasks('/Query', '/TN', taskName);
            if (isGone) {
                delete settings.loginTask;
                save();
            }
        }
        removeRunEntries();
        return;
    }

    const isCurrent = settings.loginTask === taskSignature() && await schtasks('/Query', '/TN', taskName);
    if (isCurrent || await createTask()) {
        if (!isCurrent) {
            settings.loginTask = taskSignature();
            save();
        }
        removeRunEntries(); // Left by versions before the task, or by the fallback below
    } else if (getRunEntries().length === 0) {
        app.setLoginItemSettings({ openAtLogin: true, path: quotedExe });
    }
}

// Changes run one after the other, so flipping the switch quickly can't leave the two out of step
let pending = Promise.resolve();
function enqueue(task) {
    if (!app.isPackaged) return pending; // Development builds must not start with Windows
    pending = pending.then(task).catch(e => console.error('Could not update start at login:', e));
    return pending;
}

// After the setting changed
export function applyLoginItem(settings, save) {
    return enqueue(() => apply(settings, save));
}

// At startup: move older installs from the Run key to the task and repair a missing or outdated one
export function syncLoginItem(settings, save) {
    return enqueue(async () => {
        const entries = settings.autoLaunch ? getRunEntries() : [];
        const turnedOff = await Promise.all(entries.map(isTurnedOff));
        // The choice made in Task Manager wins, instead of being switched back on
        if (entries.length > 0 && turnedOff.every(Boolean)) {
            settings.autoLaunch = false;
            save();
        }
        await apply(settings, save);
    });
}
