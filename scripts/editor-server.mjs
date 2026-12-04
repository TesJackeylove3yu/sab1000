import { spawn } from 'node:child_process';
import { createReadStream, existsSync, statSync } from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_FILE = path.join(PUBLIC_DIR, 'data', 'celebrities.json');
const PORTRAITS_DIR = path.join(PUBLIC_DIR, 'assets', 'celebrities');

const BASE_PORT = 4174;
const MAX_PORT_TRIES = 20;
const MAX_JSON_BODY_BYTES = 8 * 1024 * 1024;
const MAX_WEBP_BYTES = 5 * 1024 * 1024;
const SAFE_ID_RE = /^[a-z0-9-]+$/;

const STATIC_MIME_TYPES = {
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

function resolvePublicFile(reqPathname) {
  const cleanRel = reqPathname.replace(/^\/+/, '');
  const fullPath = path.resolve(PUBLIC_DIR, cleanRel);
  if (!fullPath.startsWith(PUBLIC_DIR + path.sep) && fullPath !== PUBLIC_DIR) {
    return null;
  }
  if (existsSync(fullPath) && statSync(fullPath).isFile()) {
    return fullPath;
  }
  return null;
}

const NO_OPEN = process.argv.includes('--no-open');
const SELF_CHECK = process.argv.includes('--self-check');

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = MAX_JSON_BODY_BYTES) {
  const chunks = [];
  let total = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw Object.assign(new Error('请求体超过大小限制'), { statusCode: 413 });
    }
    chunks.push(buf);
  }

  const rawText = Buffer.concat(chunks).toString('utf-8');
  try {
    return JSON.parse(rawText);
  } catch {
    throw Object.assign(new Error('请求体不是合法 JSON'), { statusCode: 400 });
  }
}

function resolvePortraitFilePath(id) {
  if (typeof id !== 'string' || !SAFE_ID_RE.test(id)) {
    return null;
  }
  const target = path.resolve(PORTRAITS_DIR, `${id}.webp`);
  if (!target.startsWith(PORTRAITS_DIR + path.sep)) {
    return null;
  }
  return target;
}

async function writeFileAtomic(targetPath, data) {
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(tmpPath, data);
  try {
    await fs.rename(tmpPath, targetPath);
  } catch (err) {
    // Windows 下若目标文件被短时占用，回退为直接覆写并清理临时文件
    if (err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EEXIST')) {
      await fs.writeFile(targetPath, data);
      await fs.unlink(tmpPath).catch(() => {});
    } else {
      await fs.unlink(tmpPath).catch(() => {});
      throw err;
    }
  }
}

async function listPortraits() {
  await fs.mkdir(PORTRAITS_DIR, { recursive: true });
  const entries = await fs.readdir(PORTRAITS_DIR, { withFileTypes: true });
  const result = [];

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.webp')) {
      continue;
    }
    const id = entry.name.slice(0, -'.webp'.length);
    if (!SAFE_ID_RE.test(id)) {
      continue;
    }
    const stat = await fs.stat(path.join(PORTRAITS_DIR, entry.name));
    result.push({
      id,
      url: `assets/celebrities/${entry.name}`,
      size: stat.size,
      updatedAt: Math.round(stat.mtimeMs),
    });
  }

  result.sort((a, b) => a.id.localeCompare(b.id));
  return result;
}

async function readTemplatesFromDisk() {
  if (!existsSync(DATA_FILE)) {
    return [];
  }
  const content = await fs.readFile(DATA_FILE, 'utf-8');
  return JSON.parse(content);
}

function isValidWebpBuffer(buf) {
  if (buf.length < 12 || buf.length > MAX_WEBP_BYTES) {
    return false;
  }
  return (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

async function handleApiRequest(req, res, pathname, schemaMod) {
  if (req.method === 'GET' && pathname === '/api/editor/state') {
    const [templates, portraits] = await Promise.all([
      readTemplatesFromDisk(),
      listPortraits(),
    ]);
    sendJson(res, 200, { templates, portraits });
    return true;
  }

  if (req.method === 'PUT' && pathname === '/api/editor/celebrities') {
    const body = await readJsonBody(req);
    if (!body || typeof body !== 'object' || !Array.isArray(body.templates)) {
      sendJson(res, 400, { error: '请求体必须包含 templates 数组' });
      return true;
    }

    const rawValidation = schemaMod.validateCelebrityLibrary(body.templates);
    if (!rawValidation.valid) {
      sendJson(res, 400, {
        error: 'Schema 校验未通过，已拒绝写入 celebrities.json',
        issues: rawValidation.issues,
      });
      return true;
    }

    const cleanedTemplates = body.templates.map((item) =>
      schemaMod.normalizeCelebrityTemplate(item),
    );
    const cleanedValidation = schemaMod.validateCelebrityLibrary(cleanedTemplates);
    if (!cleanedValidation.valid) {
      sendJson(res, 400, {
        error: '规范化后 Schema 校验未通过',
        issues: cleanedValidation.issues,
      });
      return true;
    }

    await fs.mkdir(PORTRAITS_DIR, { recursive: true });

    // 先处理立绘 ID 重命名（旧文件存在且新目标尚不存在时安全迁移）
    if (Array.isArray(body.renamePortraits)) {
      for (const pair of body.renamePortraits) {
        if (!pair || typeof pair !== 'object') continue;
        const fromPath = resolvePortraitFilePath(pair.fromId);
        const toPath = resolvePortraitFilePath(pair.toId);
        if (!fromPath || !toPath || fromPath === toPath) continue;
        if (existsSync(fromPath) && !existsSync(toPath)) {
          await fs.rename(fromPath, toPath);
        }
      }
    }

    // 处理显式勾选删除的旧立绘文件
    if (Array.isArray(body.deletePortraitIds)) {
      for (const targetId of body.deletePortraitIds) {
        const targetPath = resolvePortraitFilePath(targetId);
        if (targetPath && existsSync(targetPath)) {
          await fs.unlink(targetPath);
        }
      }
    }

    const formattedJson = `${JSON.stringify(cleanedTemplates, null, 2)}\n`;
    await writeFileAtomic(DATA_FILE, formattedJson);

    const portraits = await listPortraits();
    sendJson(res, 200, {
      ok: true,
      templates: cleanedTemplates,
      portraits,
    });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/editor/portrait') {
    const body = await readJsonBody(req);
    const id = body?.id;
    const dataUrl = body?.dataUrl;

    const targetPath = resolvePortraitFilePath(id);
    if (!targetPath) {
      sendJson(res, 400, { error: '非法的卡牌 ID，仅允许 ^[a-z0-9-]+$' });
      return true;
    }

    if (typeof dataUrl !== 'string') {
      sendJson(res, 400, { error: '缺少图片 dataUrl 字段' });
      return true;
    }

    const match = /^data:image\/webp;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) {
      sendJson(res, 400, { error: '立绘仅支持 WebP Base64 Data URL 格式' });
      return true;
    }

    const buf = Buffer.from(match[1], 'base64');
    if (!isValidWebpBuffer(buf)) {
      sendJson(res, 400, { error: '图片不是有效 WebP 文件或体积超过 5MB 上限' });
      return true;
    }

    await writeFileAtomic(targetPath, buf);
    const stat = await fs.stat(targetPath);
    sendJson(res, 200, {
      ok: true,
      id,
      url: `assets/celebrities/${id}.webp`,
      size: stat.size,
      updatedAt: Math.round(stat.mtimeMs),
    });
    return true;
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/editor/portrait/')) {
    const id = decodeURIComponent(pathname.slice('/api/editor/portrait/'.length));
    const targetPath = resolvePortraitFilePath(id);
    if (!targetPath) {
      sendJson(res, 400, { error: '非法的卡牌 ID' });
      return true;
    }

    let deleted = false;
    if (existsSync(targetPath)) {
      await fs.unlink(targetPath);
      deleted = true;
    }
    sendJson(res, 200, { ok: true, id, deleted });
    return true;
  }

  return false;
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
    spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  } else if (process.platform === 'darwin') {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
}

async function main() {
  const vite = await createViteServer({
    root: ROOT_DIR,
    server: {
      middlewareMode: true,
      watch: {
        ignored: ['**/public/data/**', '**/public/assets/celebrities/**'],
      },
    },
    optimizeDeps: SELF_CHECK
      ? { noDiscovery: true }
      : { entries: ['editor.html', 'index.html'] },
    appType: 'custom',
  });

  const schemaMod = await vite.ssrLoadModule('/src/services/celebritySchema.ts');

  const server = http.createServer(async (req, res) => {
    const rawUrl = req.url ?? '/';
    const pathname = decodeURIComponent(rawUrl.split('?')[0] || '/');

    try {
      if (pathname.startsWith('/api/editor/')) {
        const handled = await handleApiRequest(req, res, pathname, schemaMod);
        if (!handled) {
          sendJson(res, 404, { error: `未知编辑器 API 路径: ${pathname}` });
        }
        return;
      }

      if (pathname === '/editor') {
        res.writeHead(302, { Location: '/editor.html' });
        res.end();
        return;
      }

      if (req.method === 'GET' && (pathname === '/editor.html' || pathname === '/' || pathname === '/index.html')) {
        const htmlFile = pathname === '/editor.html' ? 'editor.html' : 'index.html';
        const htmlPath = path.join(ROOT_DIR, htmlFile);
        const template = await fs.readFile(htmlPath, 'utf-8');
        const transformed = await vite.transformIndexHtml(rawUrl, template);
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(transformed);
        return;
      }

      if ((req.method === 'GET' || req.method === 'HEAD') && (pathname.startsWith('/data/') || pathname.startsWith('/assets/'))) {
        const publicFile = resolvePublicFile(pathname);
        if (!publicFile) {
          res.writeHead(404, {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          res.end('Not Found');
          return;
        }
        const ext = path.extname(publicFile).toLowerCase();
        res.writeHead(200, {
          'Content-Type': STATIC_MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-store',
        });
        if (req.method === 'HEAD') {
          res.end();
        } else {
          createReadStream(publicFile).pipe(res);
        }
        return;
      }

      vite.middlewares(req, res, (err) => {
        if (err) {
          vite.ssrFixStacktrace(err);
          console.error(err);
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(err.message);
          }
          return;
        }
        if (!res.headersSent) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not Found');
        }
      });
    } catch (err) {
      const status = typeof err?.statusCode === 'number' ? err.statusCode : 500;
      const message = err instanceof Error ? err.message : '服务器内部错误';
      console.error('[editor-server]', err);
      if (!res.headersSent) {
        sendJson(res, status, { error: message });
      }
    }
  });

  const port = await listenOnAvailablePort(server, BASE_PORT, MAX_PORT_TRIES);
  const editorUrl = `http://127.0.0.1:${port}/editor.html`;
  const gameUrl = `http://127.0.0.1:${port}/`;

  console.log('');
  console.log('====================================================');
  console.log(`  S/F 名人卡编辑器已启动：${editorUrl}`);
  console.log(`  同源测试游戏主页：      ${gameUrl}`);
  console.log('  保存修改将直接写入 public/data/celebrities.json 与 public/assets/celebrities/');
  console.log('====================================================');
  console.log('');

  const shutdown = async () => {
    await vite.close();
    server.close(() => process.exit(0));
  };
  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());

  if (SELF_CHECK) {
    const resEditor = await fetch(editorUrl);
    const resGame = await fetch(gameUrl);
    const resState = await fetch(`http://127.0.0.1:${port}/api/editor/state`);
    const resData = await fetch(`http://127.0.0.1:${port}/data/celebrities.json`);
    console.log(
      `SELF_CHECK editor=${resEditor.status} game=${resGame.status} state=${resState.status} data=${resData.status}`,
    );
    await vite.close();
    server.close();
    if (!resEditor.ok || !resGame.ok || !resState.ok || !resData.ok) {
      process.exitCode = 1;
    }
    return;
  }

  if (!NO_OPEN) {
    openDefaultBrowser(editorUrl);
  }
}

main().catch((err) => {
  console.error('编辑器启动失败：', err);
  process.exit(1);
});
