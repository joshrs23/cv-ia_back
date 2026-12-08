const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const puppeteer = require('puppeteer');
const { Firestore } = require('@google-cloud/firestore');

const projectId = 'demo-cv-ia';
const prefix = 'history_browser_';
const ownerId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const frontDir = path.resolve(__dirname, '../../front');
const publicDir = path.join(frontDir, '.output/public');

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

async function clickButton(page, text) {
  for (const button of await page.$$('button')) {
    if ((await button.evaluate((element) => element.textContent)).trim() === text && await button.isVisible()) {
      await button.click();
      return;
    }
  }
  throw new Error(`Button not found: ${text}`);
}

test('history pages, searches, reloads and deletes with Google authentication', { timeout: 90000 }, async () => {
  assert.equal(process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT, projectId);
  assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^(127\.0\.0\.1|localhost):/);
  assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST || '', /^(127\.0\.0\.1|localhost):/);
  assert.ok(fs.existsSync(path.join(publicDir, 'index.html')), 'Generate the frontend before running this test.');

  const db = new Firestore({ projectId });
  const reservation = http.createServer();
  const backendPort = await listen(reservation);
  await new Promise((resolve) => reservation.close(resolve));

  const batch = db.batch();
  batch.create(db.collection(`${prefix}users`).doc(ownerId), { email: 'qa-owner@gmail.com', name: 'QA Owner', active: true, ftime: false });
  for (let index = 0; index < 25; index++) {
    const id = (index + 1).toString(16).padStart(24, '0');
    const createdAt = new Date(1700000000000 - index * 1000);
    batch.create(db.collection(`${prefix}entries`).doc(id), {
      userId: ownerId, company: index === 22 ? 'Needle Company' : `Company ${String(index).padStart(2, '0')}`,
      position: 'Engineer', jobDescription: 'QA job', resume: { summary: 'QA resume' },
      coverLetter: { body: ['QA letter'] }, cvLanguage: index === 24 ? 'French' : 'English',
      createdAt, historySortAt: createdAt, historyCreatedAtMissing: false
    });
  }
  await batch.commit();

  const child = spawn(process.execPath, ['connection.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, GOOGLE_CLOUD_PROJECT: projectId, FIRESTORE_COLLECTION_PREFIX: prefix,
      LEGACY_FIRESTORE_USER_ID: ownerId, PORT: String(backendPort), OPENAI_API_KEY: 'test-key' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let backendOutput = '';
  child.stderr.on('data', (chunk) => { backendOutput += chunk; });

  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/api/')) {
      const headers = { ...req.headers };
      delete headers.origin;
      const proxy = http.request({ hostname: '127.0.0.1', port: backendPort, path: req.url, method: req.method, headers }, (response) => {
        res.writeHead(response.statusCode, response.headers);
        response.pipe(res);
      });
      proxy.on('error', () => res.writeHead(502).end());
      req.pipe(proxy);
      return;
    }
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname === '/__qa/firebase-app.js' || pathname === '/__qa/firebase-auth.js') {
      const sdkFile = path.join(frontDir, 'node_modules/firebase', path.basename(pathname));
      let code = fs.readFileSync(sdkFile, 'utf8');
      code = code.replace(/https:\/\/www\.gstatic\.com\/firebasejs\/[^/]+\/firebase-app\.js/g, '/__qa/firebase-app.js');
      res.setHeader('Content-Type', 'text/javascript');
      res.end(code);
      return;
    }
    let file = path.join(publicDir, decodeURIComponent(pathname));
    if (!file.startsWith(`${publicDir}${path.sep}`) && file !== publicDir) return res.writeHead(403).end();
    try { if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html'); } catch { file = path.join(publicDir, 'index.html'); }
    const extension = path.extname(file);
    res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' })[extension] || 'application/octet-stream');
    if (extension === '.html') {
      const html = fs.readFileSync(file, 'utf8').replace(/projectId:"my-cv-ai"/g, `projectId:"${projectId}"`);
      res.end(html);
    } else {
      fs.createReadStream(file).on('error', () => res.writeHead(404).end()).pipe(res);
    }
  });
  let browser;
  try {
    const port = await listen(server);
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (child.exitCode !== null) throw new Error(`Backend exited: ${backendOutput}`);
      try { if ((await fetch(`http://127.0.0.1:${backendPort}/health`)).ok) { ready = true; break; } } catch {}
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(ready, `Backend did not start: ${backendOutput}`);

    const windowsChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
    const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH || (fs.existsSync(windowsChrome) ? windowsChrome : undefined);
    browser = await puppeteer.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox'] });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const base = `http://localhost:${port}`;
    await page.goto(`${base}/login`, { waitUntil: 'networkidle2' });
    await page.evaluate(async () => {
      const appModule = await import('/__qa/firebase-app.js');
      const authModule = await import('/__qa/firebase-auth.js');
      const app = appModule.initializeApp(window.__NUXT__.config.public.firebase);
      const auth = authModule.getAuth(app);
      authModule.connectAuthEmulator(auth, 'http://127.0.0.1:19099', { disableWarnings: true });
      const encode = (value) => btoa(JSON.stringify(value)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
      const now = Math.floor(Date.now() / 1000);
      const token = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ iss: 'https://accounts.google.com', aud: 'test', sub: 'history-browser', email: 'qa-owner@gmail.com', email_verified: true, name: 'QA Owner', iat: now, exp: now + 3600 })}.`;
      await authModule.signInWithCredential(auth, authModule.GoogleAuthProvider.credential(token));
    });
    await page.goto(`${base}/generate`, { waitUntil: 'networkidle2' });
    await page.waitForFunction(() => document.querySelectorAll('article').length === 10);
    assert.match(await page.$eval('article', (element) => element.textContent), /Company 00/);
    await clickButton(page, 'Next');
    await page.waitForFunction(() => document.body.innerText.includes('Page 2'));
    assert.match(await page.$eval('article', (element) => element.textContent), /Company 10/);
    await clickButton(page, 'Next');
    await page.waitForFunction(() => document.body.innerText.includes('Page 3'));
    assert.equal((await page.$$('article')).length, 5);
    await clickButton(page, 'Previous');
    await page.waitForFunction(() => document.body.innerText.includes('Page 2'));
    const search = await page.$('input[placeholder="Search by company, position, or language"]');
    await search.type('Needle');
    await page.waitForFunction(() => document.querySelectorAll('article').length === 1 && document.querySelector('article').textContent.includes('Needle Company'));
    await search.click({ clickCount: 3 });
    await page.keyboard.press('Backspace');
    await page.waitForFunction(() => document.querySelectorAll('article').length === 10 && document.querySelector('article').textContent.includes('Company 00'));
    await page.reload({ waitUntil: 'networkidle2' });
    await page.waitForFunction(() => document.querySelectorAll('article').length === 10 && document.querySelector('article').textContent.includes('Company 00'));
    await clickButton(page, 'Delete');
    await clickButton(page, 'Yes, delete');
    await page.waitForFunction(() => document.querySelectorAll('article').length === 10 && document.querySelector('article').textContent.includes('Company 01'));
    assert.deepEqual(errors, []);
  } finally {
    if (browser) await browser.close();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    if (child.exitCode === null) { child.kill(); await once(child, 'exit'); }
    await db.terminate();
  }
});
