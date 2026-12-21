const { app, BrowserWindow, dialog, utilityProcess } = require('electron');
const net = require('node:net');
const path = require('node:path');

let service;
let serviceExited = false;
let mainWindow;

function reservePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close(error => error ? reject(error) : resolve(port));
    });
  });
}

async function waitForServer(url) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (serviceExited) throw new Error('The local application service stopped unexpectedly.');
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('The local application service did not become ready within 30 seconds.');
}

async function createWindow() {
  const port = await reservePort();
  const appRoot = app.getAppPath();
  serviceExited = false;
  service = utilityProcess.fork(path.join(appRoot, 'server.bundle.mjs'), [], {
    serviceName: 'VeriStat Lab local service',
    env: { ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(port), APP_ROOT: appRoot },
    stdio: 'pipe'
  });
  service.on('exit', code => {
    serviceExited = true;
    if (mainWindow && !mainWindow.isDestroyed() && code !== 0) {
      dialog.showErrorBox('VeriStat Lab service stopped', 'The local service stopped. Please restart VeriStat Lab.');
    }
  });

  await waitForServer(`http://127.0.0.1:${port}/api/health`);
  mainWindow = new BrowserWindow({
    width: 1440, height: 960, minWidth: 960, minHeight: 680, show: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  await mainWindow.loadURL(`http://127.0.0.1:${port}`);
}

app.whenReady().then(createWindow).catch(error => {
  dialog.showErrorBox('Unable to start VeriStat Lab', error.message || String(error));
  app.quit();
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { if (service && !serviceExited) service.kill(); });
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow().catch(error => dialog.showErrorBox('Unable to start VeriStat Lab', String(error)));
});
