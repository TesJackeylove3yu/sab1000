import { exec, execFile, spawn } from 'node:child_process';
import { createReadStream, existsSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

const BASE_PORT = 4173;
const MAX_PORT_TRIES = 20;
const NO_OPEN = process.argv.includes('--no-open') || process.env.HC_NO_OPEN === '1';
const SELF_CHECK = process.argv.includes('--self-check');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function runBuildSync() {
  return new Promise((resolve, reject) => {
    console.log('未检测到构建产物 dist/，正在首次构建静态网页（约 5 秒）...');
    const cmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const child = spawn(cmd, ['run', 'build'], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`构建失败，退出码: ${code}`));
    });
    child.on('error', reject);
  });
}

function resolveSafeFile(baseDir, reqPathname) {
  const cleanRel = reqPathname.replace(/^\/+/, '');
  const fullPath = path.resolve(baseDir, cleanRel);
  if (!fullPath.startsWith(baseDir + path.sep) && fullPath !== baseDir) {
    return null;
  }
  if (existsSync(fullPath) && statSync(fullPath).isFile()) {
    return fullPath;
  }
  return null;
}

function createStaticServer() {
  return http.createServer((req, res) => {
    const rawUrl = req.url ?? '/';
    const pathname = decodeURIComponent(rawUrl.split('?')[0] || '/');

    let targetFile = null;
    if (pathname.startsWith('/data/') || pathname.startsWith('/assets/')) {
      targetFile = resolveSafeFile(PUBLIC_DIR, pathname);
    }
    if (!targetFile) {
      targetFile = resolveSafeFile(DIST_DIR, pathname === '/' ? 'index.html' : pathname);
    }
    if (!targetFile && !path.extname(pathname)) {
      targetFile = resolveSafeFile(DIST_DIR, 'index.html');
    }

    if (!targetFile) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = path.extname(targetFile).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const headers = { 'Content-Type': contentType };
    if (pathname.startsWith('/data/') || ext === '.html') {
      headers['Cache-Control'] = 'no-store';
    }

    res.writeHead(200, headers);
    createReadStream(targetFile).pipe(res);
  });
}

function listenOnAvailablePort(server, port, remainingTries) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('listening', onListening);
      if (err.code === 'EADDRINUSE' && remainingTries > 0) {
        resolve(listenOnAvailablePort(server, port + 1, remainingTries - 1));
      } else {
        reject(err);
      }
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve(port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

function openDefaultBrowser(url) {
  if (process.platform === 'win32') {
    // 优先使用 PowerShell Start-Process 调用 Windows ShellExecute，若失败回退到 cmd start
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', `Start-Process '${url}'`],
      { windowsHide: true },
      (err) => {
        if (err) {
          exec(`start "" "${url}"`);
        }
      },
    );
  } else if (process.platform === 'darwin') {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
}

async function main() {
  if (!existsSync(path.join(DIST_DIR, 'index.html'))) {
    await runBuildSync();
  }

  const server = createStaticServer();
  const port = await listenOnAvailablePort(server, BASE_PORT, MAX_PORT_TRIES);
  const url = `http://127.0.0.1:${port}/`;

  console.log('');
  console.log('====================================================');
  console.log(`  游戏本地服务已启动：${url}`);
  console.log('  如果浏览器未自动弹出，请复制上方网址到浏览器打开。');
  console.log('  游玩期间请保持本窗口开启；结束后直接关闭本窗口即可。');
  console.log('====================================================');
  console.log('');

  if (SELF_CHECK) {
    const resHome = await fetch(url);
    const resData = await fetch(`${url}data/celebrities.json`);
    console.log(`SELF_CHECK home=${resHome.status} celebrities=${resData.status}`);
    server.close();
    if (!resHome.ok || !resData.ok) {
      process.exitCode = 1;
    }
    return;
  }

  if (!NO_OPEN) {
    openDefaultBrowser(url);
  }
}

main().catch((err) => {
  console.error('启动失败：', err);
  process.exit(1);
});
