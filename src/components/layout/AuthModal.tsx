import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ChevronRight, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { evaluateAchievements } from '../../engine/achievements';
import { useGameStore } from '../../store/useGameStore';
import { QUALITY_CONFIGS, QUALITY_MODE_OPTIONS } from '../../types/quality';
import { AchievementsView } from '../profile/AchievementsView';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
}

type GuestTab = 'login' | 'register';

function formatRegisterDate(timestamp: number | null): string {
  if (!timestamp) return '未知';
  const d = new Date(timestamp);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function AuthModal({ open, onClose }: AuthModalProps) {
  const {
    authSession,
    knownAccounts,
    loginAccount,
    registerAccount,
    changeAccountPassword,
    logoutAccount,
    qualityMode,
    effectiveQuality,
    setQualityMode,
    achievementMeta,
    level,
    discoveredSpecialIds,
  } = useGameStore(
    useShallow((s) => ({
      authSession: s.authSession,
      knownAccounts: s.knownAccounts,
      loginAccount: s.loginAccount,
      registerAccount: s.registerAccount,
      changeAccountPassword: s.changeAccountPassword,
      logoutAccount: s.logoutAccount,
      qualityMode: s.qualityMode,
      effectiveQuality: s.effectiveQuality,
      setQualityMode: s.setQualityMode,
      achievementMeta: s.achievementMeta,
      level: s.level,
      discoveredSpecialIds: s.discoveredSpecialIds,
    })),
  );

  const [guestTab, setGuestTab] = useState<GuestTab>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // 已登录个人信息页的修改密码与成就子视图状态
  const [showChangePwd, setShowChangePwd] = useState(false);
  const [showAchievements, setShowAchievements] = useState(false);
  const [oldPwd, setOldPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmNewPwd, setConfirmNewPwd] = useState('');

  const achievementSummary = useMemo(
    () => evaluateAchievements(achievementMeta, level, discoveredSpecialIds),
    [achievementMeta, level, discoveredSpecialIds],
  );

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setPassword('');
    setConfirmPassword('');
    setShowChangePwd(false);
    setShowAchievements(false);
    setOldPwd('');
    setNewPwd('');
    setConfirmNewPwd('');

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleGuestSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErrorMsg(null);
    setStatusMsg(null);

    if (guestTab === 'register' && password !== confirmPassword) {
      setErrorMsg('两次输入的密码不一致');
      return;
    }

    setBusy(true);
    try {
      const res =
        guestTab === 'login'
          ? await loginAccount(username, password)
          : await registerAccount(username, password);
      if (!res.ok) {
        setErrorMsg(res.error ?? '操作失败，请重试');
        return;
      }
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handleChangePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErrorMsg(null);
    setStatusMsg(null);

    if (newPwd !== confirmNewPwd) {
      setErrorMsg('两次输入的新密码不一致');
      return;
    }

    setBusy(true);
    try {
      const res = await changeAccountPassword(oldPwd, newPwd);
      if (!res.ok) {
        setErrorMsg(res.error ?? '修改密码失败');
        return;
      }
      setOldPwd('');
      setNewPwd('');
      setConfirmNewPwd('');
      setShowChangePwd(false);
      setStatusMsg('密码已成功修改');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await logoutAccount();
      setUsername('');
      setPassword('');
      onClose();
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return null;
  }

  return (
    <div
      onClick={onClose}
      data-testid="auth-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={authSession.mode === 'user' ? '个人信息' : '账号登录与注册'}
      className="modal-backdrop-enter font-sans-ui fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 text-white"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        data-testid="auth-modal-panel"
        className="modal-panel-enter w-full max-w-md rounded-[7px] border border-white/18 bg-[#1a1a1a] p-5 text-white shadow-sm"
      >
            <div className="flex items-center justify-between border-b border-white/12 pb-3">
              <h2 className="text-lg font-semibold text-white">
                {authSession.mode === 'user'
                  ? showAchievements
                    ? '成就'
                    : '个人信息'
                  : '账号登录与注册'}
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭弹窗"
                data-testid="auth-close-btn"
                className="cursor-pointer rounded-[7px] border border-white/15 bg-white/8 p-1.5 text-white hover:bg-white/15"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {authSession.mode === 'user' ? (
              showAchievements ? (
                <AchievementsView onBack={() => setShowAchievements(false)} />
              ) : (
              <div className="mt-4 space-y-4" data-testid="user-profile-panel">
                <div className="space-y-3 rounded-[7px] border border-white/12 bg-white/[0.03] p-4">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-neutral-400">玩家 ID</span>
                    <span data-testid="profile-player-id" className="font-medium text-white tabular-nums">
                      {authSession.playerId ?? 'HC-000000'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-neutral-400">注册日期</span>
                    <span data-testid="profile-created-at" className="font-medium text-white tabular-nums">
                      {formatRegisterDate(authSession.createdAt)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-neutral-400">用户名</span>
                    <span
                      data-testid="profile-username"
                      className="font-songti-name text-lg font-bold text-white"
                    >
                      {authSession.username}
                    </span>
                  </div>
                </div>

                {/* 成就入口长条按钮（严格位于个人信息卡片正下方） */}
                <button
                  type="button"
                  onClick={() => setShowAchievements(true)}
                  data-testid="achievements-entry-btn"
                  className="flex w-full cursor-pointer items-center justify-between rounded-[7px] border border-white/18 bg-white/8 px-4 py-2.5 text-sm font-medium text-white hover:bg-white/15"
                >
                  <span className="flex items-center gap-2">
                    <span>成就</span>
                    {achievementSummary.unclaimedCount > 0 && (
                      <span
                        data-testid="achievement-unclaimed-dot"
                        aria-label="有可领取成就奖励"
                        className="inline-block h-2 w-2 rounded-full bg-rose-500"
                      />
                    )}
                  </span>
                  <span className="flex items-center gap-1 text-xs text-neutral-300 tabular-nums">
                    <span data-testid="achievements-entry-count">
                      {achievementSummary.claimedCount}/{achievementSummary.totalCount}
                    </span>
                    <ChevronRight className="h-4 w-4 text-neutral-400" />
                  </span>
                </button>

                {errorMsg && (
                  <p className="rounded-[7px] border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                    {errorMsg}
                  </p>
                )}
                {statusMsg && (
                  <p className="rounded-[7px] border border-emerald-400/40 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-200">
                    {statusMsg}
                  </p>
                )}

                {showChangePwd ? (
                  <form onSubmit={handleChangePasswordSubmit} className="space-y-3 rounded-[7px] border border-white/12 bg-white/[0.03] p-3.5">
                    <div className="text-sm font-medium text-white">修改密码</div>
                    <input
                      type="password"
                      value={oldPwd}
                      onChange={(e) => setOldPwd(e.target.value)}
                      placeholder="请输入原密码"
                      required
                      data-testid="change-pwd-old-input"
                      className="w-full rounded-[7px] border border-white/18 bg-[#121212] px-3 py-2 text-sm text-white placeholder:text-neutral-500 focus:border-white/50 focus:outline-none"
                    />
                    <input
                      type="password"
                      value={newPwd}
                      onChange={(e) => setNewPwd(e.target.value)}
                      placeholder="请输入新密码（至少 4 位）"
                      required
                      data-testid="change-pwd-new-input"
                      className="w-full rounded-[7px] border border-white/18 bg-[#121212] px-3 py-2 text-sm text-white placeholder:text-neutral-500 focus:border-white/50 focus:outline-none"
                    />
                    <input
                      type="password"
                      value={confirmNewPwd}
                      onChange={(e) => setConfirmNewPwd(e.target.value)}
                      placeholder="请再次确认新密码"
                      required
                      data-testid="change-pwd-confirm-input"
                      className="w-full rounded-[7px] border border-white/18 bg-[#121212] px-3 py-2 text-sm text-white placeholder:text-neutral-500 focus:border-white/50 focus:outline-none"
                    />
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={busy}
                        data-testid="change-pwd-submit-btn"
                        className="flex-1 cursor-pointer rounded-[7px] bg-white py-2 text-sm font-semibold text-[#1a1a1a] hover:bg-white/90 disabled:opacity-50"
                      >
                        确认修改
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowChangePwd(false);
                          setErrorMsg(null);
                        }}
                        className="cursor-pointer rounded-[7px] border border-white/18 bg-white/8 px-4 py-2 text-sm text-white hover:bg-white/15"
                      >
                        取消
                      </button>
                    </div>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setShowChangePwd(true);
                      setErrorMsg(null);
                      setStatusMsg(null);
                    }}
                    data-testid="open-change-pwd-btn"
                    className="w-full cursor-pointer rounded-[7px] border border-white/18 bg-white/8 py-2.5 text-sm font-medium text-white hover:bg-white/15"
                  >
                    修改密码
                  </button>
                )}

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleLogout}
                  data-testid="logout-btn"
                  className="w-full cursor-pointer rounded-[7px] border border-rose-400/40 bg-rose-500/15 py-2.5 text-sm font-medium text-rose-100 hover:bg-rose-500/28 disabled:opacity-50"
                >
                  退出登录
                </button>
              </div>
              )
            ) : (
              <div className="mt-4 space-y-4" data-testid="guest-auth-panel">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setGuestTab('login');
                      setErrorMsg(null);
                    }}
                    data-testid="auth-tab-login"
                    className={`cursor-pointer rounded-[7px] border py-2 text-sm font-medium ${
                      guestTab === 'login'
                        ? 'border-white bg-white text-[#1a1a1a]'
                        : 'border-white/15 bg-white/5 text-white/70 hover:text-white'
                    }`}
                  >
                    登录已有账号
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setGuestTab('register');
                      setErrorMsg(null);
                    }}
                    data-testid="auth-tab-register"
                    className={`cursor-pointer rounded-[7px] border py-2 text-sm font-medium ${
                      guestTab === 'register'
                        ? 'border-white bg-white text-[#1a1a1a]'
                        : 'border-white/15 bg-white/5 text-white/70 hover:text-white'
                    }`}
                  >
                    注册新账号
                  </button>
                </div>

                {guestTab === 'register' && (
                  <p className="rounded-[7px] border border-white/15 bg-white/5 px-3 py-2 text-xs leading-relaxed text-neutral-300">
                    注册后将自动无损继承当前本地游客的全部等级、金币、卡包、商店与库存进度。
                  </p>
                )}

                {guestTab === 'login' && knownAccounts.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-xs text-neutral-400">本机曾登录账号（点击填入）：</span>
                    <div className="flex flex-wrap gap-1.5">
                      {knownAccounts.map((accName) => (
                        <button
                          key={accName}
                          type="button"
                          onClick={() => setUsername(accName)}
                          className="cursor-pointer rounded-[7px] border border-white/18 bg-white/8 px-2.5 py-1 text-xs text-white hover:bg-white/16"
                        >
                          {accName}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {errorMsg && (
                  <p
                    data-testid="auth-error-msg"
                    className="rounded-[7px] border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200"
                  >
                    {errorMsg}
                  </p>
                )}

                <form onSubmit={handleGuestSubmit} className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs text-neutral-400">用户名 / 玩家昵称</label>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="2 ~ 20 个字符"
                      required
                      data-testid="auth-username-input"
                      className="w-full rounded-[7px] border border-white/18 bg-[#121212] px-3 py-2 text-sm text-white placeholder:text-neutral-500 focus:border-white/50 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-neutral-400">密码</label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="至少 4 位"
                      required
                      data-testid="auth-password-input"
                      className="w-full rounded-[7px] border border-white/18 bg-[#121212] px-3 py-2 text-sm text-white placeholder:text-neutral-500 focus:border-white/50 focus:outline-none"
                    />
                  </div>

                  {guestTab === 'register' && (
                    <div>
                      <label className="mb-1 block text-xs text-neutral-400">确认密码</label>
                      <input
                        type="password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="再次输入密码"
                        required
                        data-testid="auth-confirm-password-input"
                        className="w-full rounded-[7px] border border-white/18 bg-[#121212] px-3 py-2 text-sm text-white placeholder:text-neutral-500 focus:border-white/50 focus:outline-none"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    data-testid="auth-submit-btn"
                    className="w-full cursor-pointer rounded-[7px] bg-white py-2.5 text-sm font-semibold text-[#1a1a1a] hover:bg-white/90 disabled:opacity-50"
                  >
                    {busy ? '处理中...' : guestTab === 'login' ? '登录' : '注册并继承进度'}
                  </button>
                </form>
              </div>
            )}

            {/* 画质切换选择器（自动 / 流畅 / 均衡 / 极致，仅在主面板展示） */}
            {!showAchievements && (
            <div
              data-testid="quality-settings-section"
              className="mt-4 rounded-[7px] border border-white/12 bg-white/[0.03] p-3"
            >
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-medium text-neutral-300">渲染画质</span>
                <span data-testid="quality-effective-label" className="text-neutral-400">
                  当前：{QUALITY_CONFIGS[effectiveQuality].label}
                  {qualityMode === 'auto' ? '（自动）' : ''}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="渲染画质选择">
                {QUALITY_MODE_OPTIONS.map((opt) => {
                  const isActive = qualityMode === opt.mode;
                  return (
                    <button
                      key={opt.mode}
                      type="button"
                      onClick={() => setQualityMode(opt.mode)}
                      data-testid={`quality-btn-${opt.mode}`}
                      aria-pressed={isActive}
                      className={`cursor-pointer rounded-[7px] border py-1.5 text-xs font-medium transition-colors ${
                        isActive
                          ? 'border-white bg-white text-[#1a1a1a]'
                          : 'border-white/15 bg-white/5 text-white/75 hover:bg-white/12 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
            )}
          </div>
        </div>
  );
}
