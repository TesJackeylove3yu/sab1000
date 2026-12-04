import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Loader2,
  RefreshCw,
  Settings2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  EditorApiError,
  fetchGitDeployStatus,
  fetchGitPublishStatus,
  GitDeployStatus,
  GitPublishResult,
  GitPublishStatus,
  publishCardPoolToGitHub,
  setupGitRemote,
} from './editorApi';

interface GitPublishModalProps {
  open: boolean;
  onClose: () => void;
  onSuccessNotice?: (msg: string) => void;
}

type PublishPhase =
  | 'checking'
  | 'needs-setup'
  | 'pushing'
  | 'success'
  | 'error';

export function GitPublishModal({
  open,
  onClose,
  onSuccessNotice,
}: GitPublishModalProps) {
  const [phase, setPhase] = useState<PublishPhase>('checking');
  const [status, setStatus] = useState<GitPublishStatus | null>(null);
  const [result, setResult] = useState<GitPublishResult | null>(null);
  const [deployStatus, setDeployStatus] = useState<GitDeployStatus | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<string | null>(null);

  const [remoteUrlInput, setRemoteUrlInput] = useState('');
  const [userNameInput, setUserNameInput] = useState('');
  const [userEmailInput, setUserEmailInput] = useState('');
  const [commitMessage, setCommitMessage] = useState('chore: update celebrity card pool');
  const [editingRemote, setEditingRemote] = useState(false);

  const onSuccessNoticeRef = useRef(onSuccessNotice);
  onSuccessNoticeRef.current = onSuccessNotice;

  const runPublish = useCallback(async (msg: string) => {
    setPhase('pushing');
    setDeployStatus(null);
    setErrorMessage(null);
    setErrorDetails(null);
    try {
      const res = await publishCardPoolToGitHub({ commitMessage: msg });
      setResult(res);
      setStatus(res.status);
      setPhase('success');
      onSuccessNoticeRef.current?.(res.message);
    } catch (err) {
      if (err instanceof EditorApiError) {
        if (err.code === 'NO_REMOTE') {
          setPhase('needs-setup');
          setEditingRemote(true);
          return;
        }
        setErrorMessage(err.message);
        setErrorDetails(err.details ?? null);
      } else {
        setErrorMessage(err instanceof Error ? err.message : '推送失败');
      }
      setPhase('error');
    }
  }, []);

  const initAndAutoPublish = useCallback(async () => {
    setPhase('checking');
    setResult(null);
    setDeployStatus(null);
    setErrorMessage(null);
    setErrorDetails(null);
    setEditingRemote(false);

    try {
      const gitStatus = await fetchGitPublishStatus();
      setStatus(gitStatus);
      setRemoteUrlInput(gitStatus.remoteUrl ?? '');
      setUserNameInput(gitStatus.userName ?? '');
      setUserEmailInput(gitStatus.userEmail ?? '');

      if (!gitStatus.hasGit) {
        setErrorMessage('当前目录未检测到 Git 仓库或系统未安装 Git。');
        setPhase('error');
        return;
      }

      if (!gitStatus.remoteUrl) {
        setPhase('needs-setup');
        return;
      }

      // 已经绑定远程仓库：自动立即执行提交并推送（真正一键完成）
      await runPublish('chore: update celebrity card pool');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '无法读取本地 Git 状态');
      setPhase('error');
    }
  }, [runPublish]);

  useEffect(() => {
    if (!open) return;
    void initAndAutoPublish();
  }, [open, initAndAutoPublish]);

  useEffect(() => {
    if (!open || phase !== 'success' || !result || editingRemote) {
      return;
    }

    let cancelled = false;
    let timerId: number | null = null;
    let attempts = 0;
    const MAX_ATTEMPTS = 40;
    const sha = result.headSha ?? result.commitHash ?? undefined;
    const branch = result.status.branch ?? 'main';

    const pollDeploy = async () => {
      if (cancelled) return;
      attempts += 1;
      try {
        const nextStatus = await fetchGitDeployStatus({ sha, branch });
        if (cancelled) return;
        setDeployStatus(nextStatus);

        const isPending =
          nextStatus.state === 'waiting_for_workflow' ||
          nextStatus.state === 'queued' ||
          nextStatus.state === 'in_progress';

        if (isPending && attempts < MAX_ATTEMPTS) {
          timerId = window.setTimeout(() => {
            void pollDeploy();
          }, 3000);
        }
      } catch {
        if (cancelled) return;
        setDeployStatus({
          ok: true,
          state: 'unavailable',
          actionsUrl: result.status.actionsUrl,
          pagesUrl: result.status.pagesUrl,
          message: '可点击下方按钮在浏览器查看 GitHub Actions 构建进度。',
        });
      }
    };

    const initialDelayMs = result.pushed ? 1200 : 150;
    timerId = window.setTimeout(() => {
      void pollDeploy();
    }, initialDelayMs);

    return () => {
      cancelled = true;
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, [open, phase, result, editingRemote]);

  const handleSaveSetupAndPush = async () => {
    const trimmedUrl = remoteUrlInput.trim();
    if (!trimmedUrl) {
      setErrorMessage('请先粘贴 GitHub 仓库地址（例如 https://github.com/用户名/仓库名.git）');
      return;
    }

    setPhase('pushing');
    setErrorMessage(null);
    setErrorDetails(null);
    try {
      const setupRes = await setupGitRemote({
        remoteUrl: trimmedUrl,
        userName: userNameInput.trim() || undefined,
        userEmail: userEmailInput.trim() || undefined,
      });
      setStatus(setupRes.status);
      setEditingRemote(false);
      await runPublish(commitMessage);
    } catch (err) {
      if (err instanceof EditorApiError) {
        setErrorMessage(err.message);
        setErrorDetails(err.details ?? null);
      } else {
        setErrorMessage(err instanceof Error ? err.message : '保存 Git 绑定设置失败');
      }
      setPhase('needs-setup');
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="一键保存并发布到 GitHub"
      data-testid="git-publish-modal"
    >
      <div className="flex max-h-[90vh] w-full max-w-[540px] flex-col overflow-hidden rounded-xl border border-white/15 bg-[#1b1c20] text-white shadow-2xl">
        <header className="flex shrink-0 items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <UploadCloud className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold">一键保存并发布到 GitHub</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={phase === 'pushing'}
            aria-label="关闭发布弹窗"
            className="cursor-pointer rounded-[7px] p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {/* 步骤总览 */}
          <div className="space-y-2 rounded-lg border border-white/10 bg-black/25 p-3">
            <div className="flex items-center gap-2 text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>第 1 步：已将最新名人卡与立绘保存到本地卡池</span>
            </div>

            <div className="flex items-center gap-2">
              {phase === 'checking' || phase === 'pushing' ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-400" />
              ) : phase === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              ) : phase === 'error' ? (
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              ) : (
                <GitBranch className="h-4 w-4 shrink-0 text-amber-300" />
              )}
              <span
                className={
                  phase === 'success'
                    ? 'text-emerald-300'
                    : phase === 'error'
                      ? 'text-rose-300'
                      : 'text-zinc-200'
                }
              >
                {phase === 'checking' && '第 2 步：正在检查本地 Git 与远程仓库状态...'}
                {phase === 'needs-setup' && '第 2 步：首次使用，请先绑定你的 GitHub 仓库地址（只需填一次）'}
                {phase === 'pushing' && '第 2 步：正在自动提交并推送到 GitHub（首次可能需要弹出登录授权）...'}
                {phase === 'success' && '第 2 步：已推送到 GitHub 仓库'}
                {phase === 'error' && '第 2 步：推送遇到问题，请查看下方提示'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {phase !== 'success' ? (
                <GitBranch className="h-4 w-4 shrink-0 text-zinc-500" />
              ) : deployStatus?.state === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              ) : deployStatus?.state === 'failure' ? (
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              ) : deployStatus?.state === 'unavailable' ? (
                <GitBranch className="h-4 w-4 shrink-0 text-zinc-400" />
              ) : (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-400" />
              )}
              <span
                data-testid="git-deploy-step-text"
                className={
                  deployStatus?.state === 'success'
                    ? 'font-medium text-emerald-300'
                    : deployStatus?.state === 'failure'
                      ? 'font-medium text-rose-300'
                      : phase === 'success'
                        ? 'text-sky-200'
                        : 'text-zinc-500'
                }
              >
                {phase !== 'success'
                  ? '第 3 步：推送后自动追踪 GitHub Pages 构建部署状态'
                  : deployStatus
                    ? `第 3 步：${deployStatus.message}`
                    : '第 3 步：正在连接 GitHub 查询线上部署进度...'}
              </span>
            </div>
          </div>

          {/* 当前绑定信息条 */}
          {status?.remoteUrl && !editingRemote && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
              <div className="min-w-0">
                <div className="text-[11px] text-zinc-400">
                  目标分支：<span className="font-mono text-zinc-200">{status.branch ?? 'main'}</span>
                </div>
                <div className="truncate font-mono text-[11px] text-sky-300" title={status.remoteUrl}>
                  {status.remoteUrl}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingRemote(true)}
                disabled={phase === 'pushing'}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-[6px] border border-white/12 bg-white/6 px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-white/12 disabled:opacity-40"
              >
                <Settings2 className="h-3 w-3" />
                <span>更换仓库</span>
              </button>
            </div>
          )}

          {/* 首次绑定或修改远程仓库表单 */}
          {(phase === 'needs-setup' || editingRemote) && (
            <div
              className="space-y-3 rounded-lg border border-amber-400/30 bg-amber-500/8 p-3.5"
              data-testid="git-setup-panel"
            >
              <div>
                <label htmlFor="git-remote-url" className="block text-[11px] font-medium text-zinc-200">
                  GitHub 仓库 HTTPS 地址（必填）
                </label>
                <input
                  id="git-remote-url"
                  type="text"
                  value={remoteUrlInput}
                  onChange={(e) => setRemoteUrlInput(e.target.value)}
                  data-testid="git-remote-url-input"
                  placeholder="例如：https://github.com/你的用户名/你的仓库名.git"
                  className="mt-1 w-full rounded-[7px] border border-white/15 bg-black/40 px-2.5 py-2 font-mono text-xs text-white focus:border-sky-400 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-zinc-400">
                  在 GitHub 网页打开你的仓库 → 点绿色 <code>&lt;&gt; Code</code> 按钮 → 复制 HTTPS 网址粘贴到这里即可。
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label htmlFor="git-user-name" className="block text-[11px] text-zinc-400">
                    提交昵称（选填，留空默认 Card Editor）
                  </label>
                  <input
                    id="git-user-name"
                    type="text"
                    value={userNameInput}
                    onChange={(e) => setUserNameInput(e.target.value)}
                    placeholder="例如：你的 GitHub 昵称"
                    className="mt-1 w-full rounded-[7px] border border-white/12 bg-black/35 px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="git-user-email" className="block text-[11px] text-zinc-400">
                    提交邮箱（选填，留空默认本地标识）
                  </label>
                  <input
                    id="git-user-email"
                    type="text"
                    value={userEmailInput}
                    onChange={(e) => setUserEmailInput(e.target.value)}
                    placeholder="例如：name@example.com"
                    className="mt-1 w-full rounded-[7px] border border-white/12 bg-black/35 px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="git-commit-msg" className="block text-[11px] text-zinc-400">
                  提交备注（默认即可）
                </label>
                <input
                  id="git-commit-msg"
                  type="text"
                  value={commitMessage}
                  onChange={(e) => setCommitMessage(e.target.value)}
                  className="mt-1 w-full rounded-[7px] border border-white/12 bg-black/35 px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
                />
              </div>

              {errorMessage && (
                <p className="rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-300">
                  {errorMessage}
                </p>
              )}

              <div className="flex justify-end gap-2">
                {editingRemote && status?.remoteUrl && (
                  <button
                    type="button"
                    onClick={() => setEditingRemote(false)}
                    className="cursor-pointer rounded-[7px] border border-white/15 px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/10"
                  >
                    取消修改
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleSaveSetupAndPush()}
                  data-testid="git-bind-and-push-btn"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  <span>绑定并立即推送到 GitHub</span>
                </button>
              </div>
            </div>
          )}

          {/* 推送成功 */}
          {phase === 'success' && result && !editingRemote && (
            <div
              className={`space-y-3 rounded-lg border p-3.5 ${
                deployStatus?.state === 'failure'
                  ? 'border-rose-500/40 bg-rose-500/10'
                  : 'border-emerald-500/35 bg-emerald-500/10'
              }`}
              data-testid="git-publish-success"
            >
              <p
                className={`font-medium ${
                  deployStatus?.state === 'failure'
                    ? 'text-rose-200'
                    : 'text-emerald-200'
                }`}
              >
                {deployStatus?.state === 'success'
                  ? '✅ 线上部署已完成！所有设备打开或刷新游戏网页即可同步最新卡池与已持有旧卡。'
                  : deployStatus?.state === 'failure'
                    ? deployStatus.message
                    : result.message}
              </p>
              {result.commitHash && (
                <p className="text-[11px] text-zinc-300">
                  本次提交编号：<code className="text-emerald-300">{result.commitHash}</code>
                </p>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                {(deployStatus?.htmlUrl ?? result.status.actionsUrl) && (
                  <a
                    href={deployStatus?.htmlUrl ?? result.status.actionsUrl ?? undefined}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-[7px] border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>查看 GitHub Pages 构建日志</span>
                  </a>
                )}
                {result.status.pagesUrl && (
                  <a
                    href={result.status.pagesUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-[7px] bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-400"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>
                      {deployStatus?.state === 'success'
                        ? '打开最新线上游戏网址'
                        : '打开线上游戏网址'}
                    </span>
                  </a>
                )}
              </div>
            </div>
          )}

          {/* 推送失败 */}
          {phase === 'error' && !editingRemote && (
            <div
              className="space-y-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3.5"
              data-testid="git-publish-error"
            >
              <p className="font-medium text-rose-200">{errorMessage}</p>
              {errorDetails && (
                <pre className="max-h-[120px] overflow-auto rounded bg-black/45 p-2 font-mono text-[10px] whitespace-pre-wrap text-zinc-300">
                  {errorDetails}
                </pre>
              )}
              <div className="flex flex-wrap justify-end gap-2 pt-1">
                {status?.hasGit && (
                  <button
                    type="button"
                    onClick={() => setEditingRemote(true)}
                    className="cursor-pointer rounded-[7px] border border-white/15 bg-white/8 px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/15"
                  >
                    检查/修改仓库地址
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void runPublish(commitMessage)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-[7px] bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-400"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>重试推送</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-white/10 bg-black/20 px-5 py-3 text-[11px] text-zinc-400">
          <span>仅自动提交名人卡库（celebrities.json 与立绘），不碰其余代码。</span>
          <button
            type="button"
            onClick={onClose}
            disabled={phase === 'pushing'}
            className="shrink-0 cursor-pointer rounded-[7px] border border-white/15 px-3.5 py-1.5 text-xs font-medium whitespace-nowrap text-zinc-200 hover:bg-white/10 disabled:opacity-40"
          >
            {phase === 'success' ? '完成' : '关闭'}
          </button>
        </footer>
      </div>
    </div>
  );
}
