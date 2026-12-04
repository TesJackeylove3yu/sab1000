import { execFile as execFileCb, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createServer as createViteServer } from 'vite';

const execFile = promisify(execFileCb);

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

function computeSha1Short(buf) {
  return crypto.createHash('sha1').update(buf).digest('hex').slice(0, 8);
}

async function resolveDiskPortraitHashForTemplate(tpl) {
  let targetPath = null;
  if (typeof tpl.portraitPath === 'string' && tpl.portraitPath.trim()) {
    const raw = tpl.portraitPath.trim();
    if (!/^(https?:|data:|blob:)/i.test(raw)) {
      targetPath = resolvePublicFile(raw);
    }
  } else if (typeof tpl.id === 'string') {
    const defaultPath = resolvePortraitFilePath(tpl.id);
    if (defaultPath && existsSync(defaultPath)) {
      targetPath = defaultPath;
    }
  }
  if (!targetPath || !existsSync(targetPath)) {
    return null;
  }
  const bytes = await fs.readFile(targetPath);
  return computeSha1Short(bytes);
}

async function attachPortraitVersions(templates) {
  const result = [];
  for (const tpl of templates) {
    const hash = await resolveDiskPortraitHashForTemplate(tpl);
    if (hash) {
      result.push({ ...tpl, portraitVersion: hash });
    } else if (!tpl.portraitPath && 'portraitVersion' in tpl) {
      const next = { ...tpl };
      delete next.portraitVersion;
      result.push(next);
    } else {
      result.push(tpl);
    }
  }
  return result;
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

const REMOTE_URL_RE = /^(https:\/\/[^\s]+|git@[A-Za-z0-9._-]+:[^\s]+)$/;

async function runGit(args, options = {}) {
  try {
    const res = await execFile('git', args, {
      cwd: ROOT_DIR,
      encoding: 'utf-8',
      timeout: options.timeoutMs ?? 15000,
      windowsHide: options.windowsHide ?? true,
      maxBuffer: 2 * 1024 * 1024,
    });
    return { ok: true, code: 0, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
  } catch (err) {
    return {
      ok: false,
      code: typeof err?.code === 'number' ? err.code : 1,
      stdout: typeof err?.stdout === 'string' ? err.stdout : '',
      stderr: typeof err?.stderr === 'string' ? err.stderr : (err instanceof Error ? err.message : ''),
    };
  }
}

function deriveGitHubLinks(remoteUrl) {
  if (!remoteUrl) return { owner: null, repo: null, repoUrl: null, actionsUrl: null, pagesUrl: null };
  let owner = null;
  let repo = null;

  const httpsMatch = /^https:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/i.exec(remoteUrl);
  const sshMatch = /^git@github\.com:([^/]+)\/([^/]+?)(?:\.git)?$/i.exec(remoteUrl);
  const match = httpsMatch ?? sshMatch;
  if (match) {
    owner = match[1];
    repo = match[2];
  }
  if (!owner || !repo) {
    return { owner: null, repo: null, repoUrl: null, actionsUrl: null, pagesUrl: null };
  }
  const repoUrl = `https://github.com/${owner}/${repo}`;
  const actionsUrl = `${repoUrl}/actions`;
  const pagesUrl =
    repo.toLowerCase() === `${owner.toLowerCase()}.github.io`
      ? `https://${owner}.github.io/`
      : `https://${owner}.github.io/${repo}/`;
  return { owner, repo, repoUrl, actionsUrl, pagesUrl };
}

function classifyGitPushError(stderr) {
  const text = stderr || '';
  if (/Authentication failed|Logon failed|Permission denied|403|could not read Username/i.test(text)) {
    return 'GitHub 鉴权失败或已取消登录，请在弹出的登录窗口完成授权，或检查仓库写入权限。';
  }
  if (/Repository not found|does not appear to be a git repository|404/i.test(text)) {
    return '找不到对应的 GitHub 远程仓库，请检查仓库 URL 是否拼写正确或确认你有权限访问。';
  }
  if (/non-fast-forward|fetch first|rejected/i.test(text)) {
    return '远程仓库有比本地更新的提交，为防止覆盖请先拉取合并后再推送。';
  }
  if (/Could not resolve host|Failed to connect|Connection timed out|unable to access|SSL/i.test(text)) {
    return '连接 GitHub 网络失败，请检查当前网络或代理状态后重试。';
  }
  return '推送到 GitHub 失败，请查看下方详细错误信息。';
}

async function getGitPublishStatus() {
  const versionRes = await runGit(['--version']);
  if (!versionRes.ok || !existsSync(path.join(ROOT_DIR, '.git'))) {
    return {
      hasGit: false,
      branch: null,
      remoteUrl: null,
      hasUpstream: false,
      aheadCount: 0,
      userName: null,
      userEmail: null,
      pendingCardFiles: [],
      otherDirtyCount: 0,
      repoUrl: null,
      actionsUrl: null,
      pagesUrl: null,
    };
  }

  const [branchRes, remoteRes, nameRes, emailRes, cardStatusRes, allStatusRes, upstreamRes] =
    await Promise.all([
      runGit(['rev-parse', '--abbrev-ref', 'HEAD']),
      runGit(['remote', 'get-url', 'origin']),
      runGit(['config', 'user.name']),
      runGit(['config', 'user.email']),
      runGit(['status', '--porcelain', '--', 'public/data/celebrities.json', 'public/assets/celebrities']),
      runGit(['status', '--porcelain']),
      runGit(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']),
    ]);

  const branch = branchRes.ok ? branchRes.stdout.trim() : null;
  const remoteUrl = remoteRes.ok ? remoteRes.stdout.trim() : null;
  const userName = nameRes.ok && nameRes.stdout.trim() ? nameRes.stdout.trim() : null;
  const userEmail = emailRes.ok && emailRes.stdout.trim() ? emailRes.stdout.trim() : null;
  const hasUpstream = upstreamRes.ok;

  let aheadCount = 0;
  if (hasUpstream) {
    const aheadRes = await runGit(['rev-list', '--count', '@{u}..HEAD']);
    if (aheadRes.ok) {
      aheadCount = Number.parseInt(aheadRes.stdout.trim(), 10) || 0;
    }
  }

  const parseLines = (raw) =>
    raw
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter(Boolean);

  const cardLines = parseLines(cardStatusRes.stdout);
  const allLines = parseLines(allStatusRes.stdout);
  const cardLineSet = new Set(cardLines);
  const otherDirtyCount = allLines.filter((line) => !cardLineSet.has(line)).length;
  const links = deriveGitHubLinks(remoteUrl);

  return {
    hasGit: true,
    branch,
    remoteUrl,
    hasUpstream,
    aheadCount,
    userName,
    userEmail,
    pendingCardFiles: cardLines,
    otherDirtyCount,
    repoUrl: links.repoUrl,
    actionsUrl: links.actionsUrl,
    pagesUrl: links.pagesUrl,
  };
}

async function handleApiRequest(req, res, pathname, schemaMod, lookupMod) {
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

    const versionedTemplates = await attachPortraitVersions(cleanedTemplates);
    const formattedJson = `${JSON.stringify(versionedTemplates, null, 2)}\n`;
    await writeFileAtomic(DATA_FILE, formattedJson);

    const portraits = await listPortraits();
    sendJson(res, 200, {
      ok: true,
      templates: versionedTemplates,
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
    const portraitVersion = computeSha1Short(buf);

    try {
      const diskTemplates = await readTemplatesFromDisk();
      if (Array.isArray(diskTemplates) && diskTemplates.some((item) => item && item.id === id)) {
        const nextTemplates = diskTemplates.map((item) =>
          item && item.id === id ? { ...item, portraitVersion } : item,
        );
        await writeFileAtomic(DATA_FILE, `${JSON.stringify(nextTemplates, null, 2)}\n`);
      }
    } catch {
      // 忽略版本戳回写异常，避免阻断单图上传
    }

    const stat = await fs.stat(targetPath);
    sendJson(res, 200, {
      ok: true,
      id,
      url: `assets/celebrities/${id}.webp`,
      size: stat.size,
      updatedAt: Math.round(stat.mtimeMs),
      portraitVersion,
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

  if (req.method === 'GET' && pathname === '/api/editor/git/status') {
    const gitStatus = await getGitPublishStatus();
    sendJson(res, 200, gitStatus);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/editor/git/setup') {
    const body = await readJsonBody(req);
    const rawUrl = typeof body?.remoteUrl === 'string' ? body.remoteUrl.trim() : '';
    const rawName = typeof body?.userName === 'string' ? body.userName.trim() : '';
    const rawEmail = typeof body?.userEmail === 'string' ? body.userEmail.trim() : '';

    if (rawUrl) {
      if (rawUrl.startsWith('-') || !REMOTE_URL_RE.test(rawUrl)) {
        sendJson(res, 400, {
          error: 'GitHub 仓库地址格式不正确，请输入以 https://github.com/... 或 git@github.com:... 开头的地址',
        });
        return true;
      }
      const existingRemote = await runGit(['remote', 'get-url', 'origin']);
      const remoteRes = existingRemote.ok
        ? await runGit(['remote', 'set-url', 'origin', rawUrl])
        : await runGit(['remote', 'add', 'origin', rawUrl]);
      if (!remoteRes.ok) {
        sendJson(res, 500, { error: `绑定远程仓库失败：${remoteRes.stderr || remoteRes.stdout}` });
        return true;
      }
    }

    if (rawName && !rawName.startsWith('-')) {
      const nameRes = await runGit(['config', '--local', 'user.name', rawName]);
      if (!nameRes.ok) {
        sendJson(res, 500, { error: `设置提交昵称失败：${nameRes.stderr}` });
        return true;
      }
    }

    if (rawEmail && !rawEmail.startsWith('-')) {
      const emailRes = await runGit(['config', '--local', 'user.email', rawEmail]);
      if (!emailRes.ok) {
        sendJson(res, 500, { error: `设置提交邮箱失败：${emailRes.stderr}` });
        return true;
      }
    }

    const updated = await getGitPublishStatus();
    sendJson(res, 200, { ok: true, status: updated });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/editor/git/publish') {
    const body = await readJsonBody(req);
    const gitStatus = await getGitPublishStatus();
    if (!gitStatus.hasGit) {
      sendJson(res, 400, { error: '当前目录未初始化 Git 仓库或未检测到 git 命令' });
      return true;
    }
    if (!gitStatus.remoteUrl) {
      sendJson(res, 400, {
        error: '尚未绑定 GitHub 远程仓库地址，请先填写仓库 URL',
        code: 'NO_REMOTE',
      });
      return true;
    }
    if (!gitStatus.branch || gitStatus.branch === 'HEAD') {
      sendJson(res, 400, { error: '当前处于游离分支（HEAD），请先切回 main 或 master 分支' });
      return true;
    }

    // 推送前再次校验磁盘 celebrities.json，避免推送损坏数据到线上
    const diskTemplates = await readTemplatesFromDisk();
    const diskValidation = schemaMod.validateCelebrityLibrary(diskTemplates);
    if (!diskValidation.valid) {
      sendJson(res, 400, {
        error: '本地 celebrities.json 未通过 Schema 校验，已阻止推送',
        issues: diskValidation.issues,
      });
      return true;
    }

    const addRes = await runGit([
      'add',
      '-A',
      '--',
      'public/data/celebrities.json',
      'public/assets/celebrities',
    ]);
    if (!addRes.ok) {
      sendJson(res, 500, {
        error: '暂存卡池文件失败',
        details: addRes.stderr || addRes.stdout,
      });
      return true;
    }

    const diffCached = await runGit([
      'diff',
      '--cached',
      '--quiet',
      '--',
      'public/data/celebrities.json',
      'public/assets/celebrities',
    ]);

    let committed = false;
    let commitHash = null;
    if (diffCached.code !== 0) {
      const rawMsg = typeof body?.commitMessage === 'string' ? body.commitMessage : '';
      const cleanMsg = rawMsg.replace(/[\r\n]+/g, ' ').trim() || 'chore: update celebrity card pool';
      const safeMsg = cleanMsg.startsWith('-') ? `update: ${cleanMsg}` : cleanMsg;

      const commitArgs = [];
      if (!gitStatus.userName) {
        commitArgs.push('-c', 'user.name=Card Editor');
      }
      if (!gitStatus.userEmail) {
        commitArgs.push('-c', 'user.email=editor@local');
      }
      commitArgs.push('commit', '-m', safeMsg, '--', 'public/data/celebrities.json', 'public/assets/celebrities');

      const commitRes = await runGit(commitArgs);
      if (!commitRes.ok) {
        sendJson(res, 500, {
          error: '生成 Git 提交失败',
          details: commitRes.stderr || commitRes.stdout,
        });
        return true;
      }
      committed = true;
      const hashRes = await runGit(['rev-parse', '--short', 'HEAD']);
      commitHash = hashRes.ok ? hashRes.stdout.trim() : null;
    }

    const refreshed = await getGitPublishStatus();
    const headShaRes = await runGit(['rev-parse', 'HEAD']);
    const headSha = headShaRes.ok ? headShaRes.stdout.trim() : null;
    if (!commitHash && headSha) {
      commitHash = headSha.slice(0, 7);
    }

    if (!committed && refreshed.hasUpstream && refreshed.aheadCount === 0) {
      sendJson(res, 200, {
        ok: true,
        committed: false,
        commitHash,
        headSha,
        pushed: false,
        upToDate: true,
        message: '线上 GitHub 仓库与本地卡池已是最新同步状态，无需重复推送。',
        status: refreshed,
      });
      return true;
    }

    const pushArgs = refreshed.hasUpstream
      ? ['push']
      : ['push', '-u', 'origin', refreshed.branch];
    const pushRes = await runGit(pushArgs, { timeoutMs: 60000, windowsHide: false });
    if (!pushRes.ok) {
      sendJson(res, 500, {
        error: classifyGitPushError(pushRes.stderr || pushRes.stdout),
        details: (pushRes.stderr || pushRes.stdout).trim().slice(0, 800),
        committed,
        commitHash,
        headSha,
        status: await getGitPublishStatus(),
      });
      return true;
    }

    const finalStatus = await getGitPublishStatus();
    sendJson(res, 200, {
      ok: true,
      committed,
      commitHash,
      headSha,
      pushed: true,
      upToDate: false,
      message: committed
        ? `已提交并成功推送到 ${finalStatus.branch} 分支，正在等待 GitHub Pages 构建部署...`
        : `已将本地待推送提交同步到 ${finalStatus.branch} 分支，正在等待 GitHub Pages 构建部署...`,
      status: finalStatus,
    });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/editor/git/deploy-status') {
    const reqUrl = new URL(req.url ?? pathname, 'http://127.0.0.1');
    const targetSha = (reqUrl.searchParams.get('sha') || '').trim();
    const gitStatus = await getGitPublishStatus();
    const targetBranch = (reqUrl.searchParams.get('branch') || gitStatus.branch || 'main').trim();
    const links = deriveGitHubLinks(gitStatus.remoteUrl);

    if (!links.owner || !links.repo) {
      sendJson(res, 200, {
        ok: true,
        state: 'unavailable',
        message: '未检测到有效的 GitHub 仓库地址，无法自动查询线上部署状态。',
      });
      return true;
    }

    const ghHeaders = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'human-card-editor',
    };

    try {
      const runsRes = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(links.owner)}/${encodeURIComponent(links.repo)}/actions/runs?branch=${encodeURIComponent(targetBranch)}&per_page=8`,
        { headers: ghHeaders, cache: 'no-store' },
      );
      if (!runsRes.ok) {
        sendJson(res, 200, {
          ok: true,
          state: 'unavailable',
          actionsUrl: links.actionsUrl,
          pagesUrl: links.pagesUrl,
          message: `暂时无法查询 GitHub Actions 状态（HTTP ${runsRes.status}），可点击按钮在网页端查看。`,
        });
        return true;
      }

      const runsData = await runsRes.json();
      const runs = Array.isArray(runsData?.workflow_runs) ? runsData.workflow_runs : [];
      const matchedRun = targetSha
        ? runs.find(
            (r) =>
              typeof r?.head_sha === 'string' &&
              (r.head_sha === targetSha || r.head_sha.startsWith(targetSha)),
          )
        : runs[0];

      if (!matchedRun) {
        sendJson(res, 200, {
          ok: true,
          state: 'waiting_for_workflow',
          branch: targetBranch,
          actionsUrl: links.actionsUrl,
          pagesUrl: links.pagesUrl,
          message: '推送已送达 GitHub，正在等待 Actions 触发部署任务...',
        });
        return true;
      }

      let buildJob = null;
      let deployJob = null;
      if (typeof matchedRun.jobs_url === 'string') {
        try {
          const jobsRes = await fetch(matchedRun.jobs_url, {
            headers: ghHeaders,
            cache: 'no-store',
          });
          if (jobsRes.ok) {
            const jobsData = await jobsRes.json();
            const jobs = Array.isArray(jobsData?.jobs) ? jobsData.jobs : [];
            buildJob = jobs.find((j) => /build/i.test(String(j?.name ?? ''))) ?? null;
            deployJob = jobs.find((j) => /deploy/i.test(String(j?.name ?? ''))) ?? null;
          }
        } catch {
          // 忽略 jobs 子查询错误，退回顶层 run 状态
        }
      }

      if (matchedRun.status !== 'completed') {
        let stepMessage = 'GitHub Actions 正在排队准备构建...';
        if (deployJob?.status === 'in_progress' || (buildJob?.conclusion === 'success' && deployJob)) {
          stepMessage = '构建已通过，正在发布静态文件到 GitHub Pages...';
        } else if (buildJob?.status === 'in_progress' || matchedRun.status === 'in_progress') {
          stepMessage = 'GitHub 正在安装依赖并构建网页（通常约 20~35 秒）...';
        }

        sendJson(res, 200, {
          ok: true,
          state: matchedRun.status === 'queued' ? 'queued' : 'in_progress',
          branch: targetBranch,
          runId: matchedRun.id,
          htmlUrl: matchedRun.html_url ?? links.actionsUrl,
          actionsUrl: links.actionsUrl,
          pagesUrl: links.pagesUrl,
          buildConclusion: buildJob?.conclusion ?? null,
          deployConclusion: deployJob?.conclusion ?? null,
          message: stepMessage,
        });
        return true;
      }

      if (matchedRun.conclusion === 'success') {
        sendJson(res, 200, {
          ok: true,
          state: 'success',
          conclusion: 'success',
          branch: targetBranch,
          runId: matchedRun.id,
          htmlUrl: matchedRun.html_url ?? links.actionsUrl,
          actionsUrl: links.actionsUrl,
          pagesUrl: links.pagesUrl,
          buildConclusion: buildJob?.conclusion ?? 'success',
          deployConclusion: deployJob?.conclusion ?? 'success',
          message: 'GitHub Pages 已部署上线！任意设备刷新或切回游戏网页即可同步最新卡池与立绘。',
        });
        return true;
      }

      const failedJobName =
        deployJob?.conclusion && deployJob.conclusion !== 'success'
          ? String(deployJob.name)
          : buildJob?.conclusion && buildJob.conclusion !== 'success'
            ? String(buildJob.name)
            : null;
      const branchHint =
        failedJobName === 'deploy' && targetBranch !== 'main'
          ? '（当前推送分支不是 main，可能被 GitHub Pages 环境分支保护拦截）'
          : '';

      sendJson(res, 200, {
        ok: true,
        state: 'failure',
        conclusion: matchedRun.conclusion ?? 'failure',
        failedJob: failedJobName,
        branch: targetBranch,
        runId: matchedRun.id,
        htmlUrl: matchedRun.html_url ?? links.actionsUrl,
        actionsUrl: links.actionsUrl,
        pagesUrl: links.pagesUrl,
        message: failedJobName
          ? `线上部署在「${failedJobName}」阶段失败（${matchedRun.conclusion ?? 'failure'}）${branchHint}`
          : `线上构建未通过（${matchedRun.conclusion ?? 'failure'}）`,
      });
      return true;
    } catch {
      sendJson(res, 200, {
        ok: true,
        state: 'unavailable',
        actionsUrl: links.actionsUrl,
        pagesUrl: links.pagesUrl,
        message: '连接 GitHub 查询部署进度超时，请稍后手动点击下方按钮查看状态。',
      });
      return true;
    }
  }

  if (req.method === 'POST' && pathname === '/api/editor/lookup-person') {
    const body = await readJsonBody(req);
    const rawName = typeof body?.name === 'string' ? body.name.trim() : '';
    const rarity = body?.rarity === 'F' ? 'F' : 'S';
    const aiConfig = body?.aiConfig && typeof body.aiConfig === 'object' ? body.aiConfig : null;

    if (!rawName) {
      sendJson(res, 400, { error: '请先输入要搜索的人物中文名字' });
      return true;
    }

    const wikiHeaders = {
      'User-Agent': 'HumanCardEditor/1.0 (local dev tool)',
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    };

    async function fetchJsonWithTimeout(url, init = {}, timeoutMs = 8000) {
      const resp = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      return resp.json();
    }

    async function fetchFromWikipedia(queryName) {
      const searchUrl = `https://zh.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        queryName,
      )}&srlimit=3&format=json&utf8=1`;
      const searchJson = await fetchJsonWithTimeout(searchUrl, { headers: wikiHeaders });
      const hits = Array.isArray(searchJson?.query?.search) ? searchJson.query.search : [];
      if (hits.length === 0) {
        return null;
      }

      const bestTitle = hits[0].title;
      const pageQueryUrl = `https://zh.wikipedia.org/w/api.php?action=query&prop=extracts|pageprops&ppprop=wikibase_item&exintro=1&explaintext=1&redirects=1&variant=zh-cn&titles=${encodeURIComponent(
        bestTitle,
      )}&format=json`;
      const summaryUrl = `https://zh.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
        bestTitle,
      )}`;

      const [pageJson, summaryJson] = await Promise.all([
        fetchJsonWithTimeout(pageQueryUrl, { headers: wikiHeaders }).catch(() => null),
        fetchJsonWithTimeout(summaryUrl, { headers: wikiHeaders }).catch(() => null),
      ]);

      const pagesObj = pageJson?.query?.pages ?? {};
      const firstPage = Object.values(pagesObj)[0] ?? {};
      const resolvedTitle =
        typeof firstPage.title === 'string'
          ? firstPage.title
          : typeof summaryJson?.title === 'string'
            ? summaryJson.title
            : bestTitle;
      const wikibaseItem =
        firstPage?.pageprops?.wikibase_item ?? summaryJson?.wikibase_item ?? null;
      const extract =
        typeof firstPage?.extract === 'string'
          ? firstPage.extract
          : typeof summaryJson?.extract === 'string'
            ? summaryJson.extract
            : '';
      const description =
        typeof summaryJson?.description === 'string' ? summaryJson.description : '';

      const rawPerson = {
        queryName,
        title: resolvedTitle,
        description,
        extract,
        citizenships: [],
        occupations: [],
      };

      if (typeof wikibaseItem === 'string' && /^Q\d+$/.test(wikibaseItem)) {
        const wdUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${wikibaseItem}&props=labels|descriptions|claims&languages=zh-cn|zh-hans|zh|en&format=json`;
        const wdJson = await fetchJsonWithTimeout(wdUrl, { headers: wikiHeaders }).catch(() => null);
        const entity = wdJson?.entities?.[wikibaseItem];
        if (entity) {
          const labels = entity.labels ?? {};
          const zhLabel =
            labels['zh-cn']?.value ?? labels['zh-hans']?.value ?? labels.zh?.value;
          if (zhLabel) rawPerson.title = zhLabel;
          if (labels.en?.value) rawPerson.originalName = labels.en.value;

          const wdDesc =
            entity.descriptions?.['zh-cn']?.value ??
            entity.descriptions?.['zh-hans']?.value ??
            entity.descriptions?.zh?.value;
          if (!rawPerson.description && wdDesc) {
            rawPerson.description = wdDesc;
          }

          const claims = entity.claims ?? {};
          const genderId = claims.P21?.[0]?.mainsnak?.datavalue?.value?.id;
          if (genderId === 'Q6581072') rawPerson.gender = '女';
          else if (genderId === 'Q6581097') rawPerson.gender = '男';

          const birthVal = claims.P569?.[0]?.mainsnak?.datavalue?.value;
          if (birthVal?.time) {
            rawPerson.birthTime = birthVal.time;
            rawPerson.birthPrecision = birthVal.precision ?? 11;
          }
          const deathVal = claims.P570?.[0]?.mainsnak?.datavalue?.value;
          if (deathVal?.time) {
            rawPerson.deathTime = deathVal.time;
            rawPerson.deathPrecision = deathVal.precision ?? 11;
          }

          const p27Ids = (claims.P27 ?? [])
            .map((c) => c?.mainsnak?.datavalue?.value?.id)
            .filter((x) => typeof x === 'string' && /^Q\d+$/.test(x))
            .slice(0, 2);
          const p106Ids = (claims.P106 ?? [])
            .map((c) => c?.mainsnak?.datavalue?.value?.id)
            .filter((x) => typeof x === 'string' && /^Q\d+$/.test(x))
            .slice(0, 6);

          const labelIds = [...new Set([...p27Ids, ...p106Ids])];
          if (labelIds.length > 0) {
            const labelsUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${labelIds.join(
              '|',
            )}&props=labels&languages=zh-cn|zh-hans|zh|en&format=json`;
            const labelsJson = await fetchJsonWithTimeout(labelsUrl, { headers: wikiHeaders }).catch(
              () => null,
            );
            const entMap = labelsJson?.entities ?? {};
            const pickLabel = (qid) => {
              const l = entMap[qid]?.labels;
              return l?.['zh-cn']?.value ?? l?.['zh-hans']?.value ?? l?.zh?.value ?? l?.en?.value ?? '';
            };
            rawPerson.citizenships = p27Ids.map(pickLabel).filter(Boolean);
            rawPerson.occupations = p106Ids.map(pickLabel).filter(Boolean);
          }
        }
      }

      return {
        rawPerson,
        summaryText: extract || description || resolvedTitle,
      };
    }

    let wikiData = null;
    let wikiError = null;
    try {
      wikiData = await fetchFromWikipedia(rawName);
    } catch (err) {
      wikiError = err instanceof Error ? err.message : '百科接口请求失败';
    }

    const fallbackRaw = wikiData?.rawPerson ?? {
      queryName: rawName,
      title: rawName,
      description: '',
      extract: '',
    };
    const baseSuggestion = lookupMod.buildCelebritySuggestionFromEncyclopedia(
      fallbackRaw,
      rarity,
    );

    const apiKey = typeof aiConfig?.apiKey === 'string' ? aiConfig.apiKey.trim() : '';
    const baseUrlRaw =
      typeof aiConfig?.baseUrl === 'string' && aiConfig.baseUrl.trim()
        ? aiConfig.baseUrl.trim()
        : 'https://api.deepseek.com/v1';
    const model =
      typeof aiConfig?.model === 'string' && aiConfig.model.trim()
        ? aiConfig.model.trim()
        : 'deepseek-chat';

    if (apiKey) {
      if (!/^https?:\/\//i.test(baseUrlRaw)) {
        sendJson(res, 400, { error: 'AI 接口地址必须以 http:// 或 https:// 开头' });
        return true;
      }

      const endpoint = `${baseUrlRaw.replace(/\/+$/, '')}/chat/completions`;
      const prompt = [
        `请为人物卡池生成一张「${rarity === 'S' ? 'S（神）' : 'F（区）'}」级人物卡资料，人物中文名为「${rawName}」。`,
        wikiData?.summaryText
          ? `参考百科资料：${wikiData.summaryText.slice(0, 600)}`
          : '请基于客观历史或公开事实准确补全其真实资料。',
        '严格返回单个 JSON 对象（不要任何多余说明），字段要求如下：',
        JSON.stringify({
          id: '小写英文与连字符如 isaac-newton',
          name: rawName,
          originalName: '原语言/英文名',
          gender: '男 或 女',
          era: '如 古代/三国/唐代/近代/现代/当代',
          civilization: '国家或文明如 中国/英国/韩国',
          occupation: '简短职业如 物理学家/职业选手',
          shortBio: '不超过48个汉字的一句话简介，不要带双引号',
          domainName: rarity === 'S' ? 'S卡领域名如 物理学' : undefined,
          domainRank: rarity === 'S' ? 1 : undefined,
          birthDate: '如 1643年1月 或 公元前259年',
          deathDate: '如 1727年3月；若仍在世请设为 null',
          ageDisplay: '卡面巅峰快照年龄如 44岁',
          remainingLifespan: '已故时可选填如 剩余40年；在世时省略',
          stats: {
            physique: 70,
            intellect: 90,
            appearance: 70,
            wealth: 70,
            fame: 95,
            luck: 75,
          },
          talents: [
            { name: '短天赋名1', grade: rarity },
            { name: '短天赋名2', grade: 'A' },
            { name: '短天赋名3', grade: 'B' },
          ],
          totalScore: rarity === 'S' ? 96 : 18,
        }),
      ].join('\n');

      try {
        const aiRes = await fetchJsonWithTimeout(
          endpoint,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
              model,
              temperature: 0.5,
              messages: [
                {
                  role: 'system',
                  content: '你是一个严谨的历史与人物卡牌数值策划，只输出合法 JSON。',
                },
                { role: 'user', content: prompt },
              ],
            }),
          },
          20000,
        );
        const content = aiRes?.choices?.[0]?.message?.content ?? '';
        const jsonMatch = /\{[\s\S]*\}/.exec(String(content));
        if (!jsonMatch) {
          throw new Error('AI 返回内容未包含合法 JSON 对象');
        }
        const parsedAi = JSON.parse(jsonMatch[0]);
        const normalized = lookupMod.normalizeLookupSuggestion(parsedAi, baseSuggestion, rarity);
        sendJson(res, 200, {
          ok: true,
          source: 'ai',
          suggestion: normalized,
          summary: wikiData?.summaryText?.slice(0, 140) || `已通过 ${model} 生成「${normalized.name}」`,
        });
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'AI 接口调用失败';
        sendJson(res, 502, {
          error: `AI 接口调用失败：${msg}`,
        });
        return true;
      }
    }

    if (!wikiData) {
      sendJson(res, wikiError ? 502 : 404, {
        error: wikiError
          ? `无法连接公开维基百科接口（${wikiError}）。可检查网络代理，或在下方展开「AI 接口增强设置」填一次 API Key。`
          : `在中文维基百科未搜索到「${rawName}」，可尝试输入全名或填写 AI 接口增强生成。`,
      });
      return true;
    }

    sendJson(res, 200, {
      ok: true,
      source: 'wikipedia',
      suggestion: baseSuggestion,
      summary: wikiData.summaryText.slice(0, 140),
    });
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
  let vite = null;
  let schemaMod = null;
  let lookupMod = null;

  const server = http.createServer(async (req, res) => {
    const rawUrl = req.url ?? '/';
    const pathname = decodeURIComponent(rawUrl.split('?')[0] || '/');

    try {
      if (pathname.startsWith('/api/editor/')) {
        const handled = await handleApiRequest(req, res, pathname, schemaMod, lookupMod);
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

  vite = await createViteServer({
    root: ROOT_DIR,
    server: {
      middlewareMode: true,
      hmr: SELF_CHECK ? false : { server },
      watch: {
        ignored: ['**/public/data/**', '**/public/assets/celebrities/**'],
      },
    },
    optimizeDeps: SELF_CHECK
      ? { noDiscovery: true }
      : { entries: ['editor.html', 'index.html'] },
    appType: 'custom',
  });

  schemaMod = await vite.ssrLoadModule('/src/services/celebritySchema.ts');
  lookupMod = await vite.ssrLoadModule('/src/services/celebrityLookup.ts');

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
    const resGit = await fetch(`http://127.0.0.1:${port}/api/editor/git/status`);
    const resData = await fetch(`http://127.0.0.1:${port}/data/celebrities.json`);
    console.log(
      `SELF_CHECK editor=${resEditor.status} game=${resGame.status} state=${resState.status} git=${resGit.status} data=${resData.status}`,
    );
    await vite.close();
    server.close();
    if (!resEditor.ok || !resGame.ok || !resState.ok || !resGit.ok || !resData.ok) {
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
