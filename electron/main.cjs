const { app, BrowserWindow, dialog, shell, utilityProcess } = require('electron');
const net = require('node:net');
const path = require('node:path');

let service = null;
let serviceExited = true;
let activePort = 0;
let mainWindow = null;
let isQuitting = false;
let windowCreationPromise = null;
const serviceLogs = [];
const MAX_LOG_LINES = 20;

function recordLog(chunk) {
  const text = String(chunk || '').trim();
  if (!text) return;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    serviceLogs.push(trimmed);
    if (serviceLogs.length > MAX_LOG_LINES) {
      serviceLogs.shift();
    }
  }
}

function getRecentLogsSuffix() {
  if (serviceLogs.length === 0) return '';
  return `\n\nDetails:\n${serviceLogs.slice(-8).join('\n')}`;
}

function isAllowedExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function openExternalSafely(rawUrl) {
  if (isAllowedExternalUrl(rawUrl)) {
    shell.openExternal(rawUrl).catch(() => {});
  }
}

function reservePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close(error => (error ? reject(error) : resolve(port)));
    });
  });
}

async function waitForServer(url) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (serviceExited) {
      throw new Error(`The local application service stopped unexpectedly.${getRecentLogsSuffix()}`);
    }
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error(`The local application service did not become ready within 30 seconds.${getRecentLogsSuffix()}`);
}

async function ensureService(appRoot) {
  if (service && !serviceExited && activePort > 0) {
    await waitForServer(`http://127.0.0.1:${activePort}/api/health`);
    return activePort;
  }

  const port = await reservePort();
  serviceLogs.length = 0;
  serviceExited = false;
  activePort = port;

  const forked = utilityProcess.fork(path.join(appRoot, 'server.bundle.mjs'), [], {
    serviceName: 'VeriStat Lab local service',
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: String(port),
      APP_ROOT: appRoot,
    },
    stdio: 'pipe',
  });
  service = forked;

  forked.stdout?.on('data', recordLog);
  forked.stderr?.on('data', recordLog);

  forked.on('exit', code => {
    if (service === forked) {
      serviceExited = true;
      activePort = 0;
      service = null;
    }
    if (!isQuitting && mainWindow && !mainWindow.isDestroyed() && code !== 0) {
      dialog.showErrorBox(
        'VeriStat Lab service stopped',
        `The local service stopped unexpectedly. Please restart VeriStat Lab.${getRecentLogsSuffix()}`
      );
    }
  });

  await waitForServer(`http://127.0.0.1:${port}/api/health`);
  return port;
}

async function createWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    return;
  }
  if (windowCreationPromise) {
    return windowCreationPromise;
  }

  windowCreationPromise = (async () => {
    const appRoot = app.getAppPath();
    const port = await ensureService(appRoot);
    const appOrigin = `http://127.0.0.1:${port}`;

    const win = new BrowserWindow({
      width: 1440,
      height: 960,
      minWidth: 960,
      minHeight: 680,
      show: false,
      webPreferences: {
        preload: path.join(appRoot, 'electron', 'preload.cjs'),
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });
    mainWindow = win;

    win.webContents.setWindowOpenHandler(({ url }) => {
      openExternalSafely(url);
      return { action: 'deny' };
    });

    win.webContents.on('will-navigate', (event, targetUrl) => {
      try {
        const parsed = new URL(targetUrl);
        if (parsed.origin === appOrigin) return;
      } catch {}
      event.preventDefault();
      openExternalSafely(targetUrl);
    });

    win.on('closed', () => {
      if (mainWindow === win) {
        mainWindow = null;
      }
    });

    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) win.show();
    });

    await win.loadURL(appOrigin);
  })();

  try {
    await windowCreationPromise;
  } finally {
    windowCreationPromise = null;
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    } else if (app.isReady()) {
      createWindow().catch(error =>
        dialog.showErrorBox('Unable to start VeriStat Lab', error?.message || String(error))
      );
    }
  });

  app.whenReady().then(createWindow).catch(error => {
    dialog.showErrorBox('Unable to start VeriStat Lab', error?.message || String(error));
    app.quit();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    if (service && !serviceExited) {
      try {
        service.kill();
      } catch {}
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow().catch(error =>
        dialog.showErrorBox('Unable to start VeriStat Lab', error?.message || String(error))
      );
    }
  });
}
