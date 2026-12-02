import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  Database,
  Download,
  ExternalLink,
  GitBranch,
  KeyRound,
  Plug,
  RefreshCw,
  Server,
  Smartphone,
  Upload,
  XCircle,
} from 'lucide-react';
import type {
  CompanyStateSnapshot,
  ExecutionTargetUpdate,
  GitHubAccountStatus,
  IntegrationConfigPublic,
  IntegrationProvider,
  IntegrationUpdateInput,
} from '../../../shared/types';
import { AI_PROVIDERS, getEffortCapabilities } from '../../../shared/aiProviders';
import type { RuntimeConnectionMode } from '../api';
import {
  getGitHubAccountStatus,
  getSavedGitHubClientId,
  GITHUB_NEW_OAUTH_APP_URL,
  GITHUB_QUICK_AUTH_URL,
  looksLikeGitHubToken,
  pollGitHubDeviceToken,
  saveGitHubToken,
  startGitHubDeviceFlow,
  verifyGitHubToken,
  type GitHubDeviceFlowChallenge,
} from '../githubClient';

interface ConnectPanelProps {
  state: CompanyStateSnapshot;
  runtimeMode: RuntimeConnectionMode;
  serverUrl: string;
  onChangeServerUrl: (url: string) => Promise<{ ok: boolean; message: string }>;
  onOpenAiSettings: () => void;
  onTestAi: () => Promise<{ ok: boolean; message: string }>;
  onUpdateExecution: (patch: ExecutionTargetUpdate) => Promise<void>;
  onTestExecution: () => Promise<void>;
  onUpdateIntegration: (provider: IntegrationProvider, patch: IntegrationUpdateInput) => Promise<void>;
  onTestIntegration: (provider: IntegrationProvider) => Promise<string>;
  storageStats?: {
    blueprintCount: number;
    projectCount: number;
    fileCount: number;
    storageEngine: string;
  };
  onExportBackup?: () => Promise<void>;
  onImportBackup?: (file: File) => Promise<void>;
}

const PROVIDER_FORMS: Record<
  IntegrationProvider,
  {
    fields: Array<{ key: string; label: string; placeholder: string }>;
    secrets: Array<{ key: string; label: string; placeholder: string }>;
  }
> = {
  github: {
    fields: [
      { key: 'repo', label: 'Repository (owner/repo)', placeholder: 'username/my-repo' },
      { key: 'baseBranch', label: 'Base Branch', placeholder: 'main' },
    ],
    secrets: [{ key: 'token', label: 'GitHub PAT (repo scope)', placeholder: 'ghp_...' }],
  },
  discord: {
    fields: [{ key: 'channelLabel', label: 'Channel Label', placeholder: '#tac-office' }],
    secrets: [
      { key: 'webhookUrl', label: 'Discord Webhook URL', placeholder: 'https://discord.com/api/webhooks/...' },
    ],
  },
  clickup: {
    fields: [{ key: 'listId', label: 'ClickUp List ID', placeholder: '901234567' }],
    secrets: [{ key: 'apiToken', label: 'ClickUp API Token', placeholder: 'pk_...' }],
  },
  trello: {
    fields: [{ key: 'listId', label: 'Trello Target List ID', placeholder: '65f...' }],
    secrets: [
      { key: 'apiKey', label: 'Trello API Key', placeholder: '32-char key' },
      { key: 'apiToken', label: 'Trello Token', placeholder: 'ATTA...' },
    ],
  },
  slack: {
    fields: [{ key: 'channelLabel', label: 'Channel Label', placeholder: '#engineering' }],
    secrets: [
      { key: 'webhookUrl', label: 'Slack Incoming Webhook', placeholder: 'https://hooks.slack.com/services/...' },
    ],
  },
  linear: {
    fields: [{ key: 'teamId', label: 'Linear Team ID', placeholder: 'team-uuid' }],
    secrets: [{ key: 'apiKey', label: 'Linear API Key', placeholder: 'lin_api_...' }],
  },
  webhook: {
    fields: [{ key: 'targetLabel', label: 'Target Name', placeholder: 'n8n / Zapier / Make' }],
    secrets: [
      { key: 'webhookUrl', label: 'Webhook Endpoint URL', placeholder: 'https://...' },
      { key: 'signingSecret', label: 'Optional HMAC Signing Secret', placeholder: 'whsec_...' },
    ],
  },
};

export const ConnectPanel: React.FC<ConnectPanelProps> = ({
  state,
  runtimeMode,
  serverUrl,
  onChangeServerUrl,
  onOpenAiSettings,
  onTestAi,
  onUpdateExecution,
  onTestExecution,
  onUpdateIntegration,
  onTestIntegration,
  storageStats,
  onExportBackup,
  onImportBackup,
}) => {
  const exec = state.executionTarget;
  const aiSpec = AI_PROVIDERS[state.settings.aiProvider || 'gemini'];
  const [runtimeTab, setRuntimeTab] = useState<'device' | 'server'>(
    runtimeMode === 'server' || Boolean(serverUrl) ? 'server' : 'device'
  );
  const [serverDraft, setServerDraft] = useState(serverUrl);
  const [connectingServer, setConnectingServer] = useState(false);
  const [serverMsg, setServerMsg] = useState('');
  const [sshHost, setSshHost] = useState(exec.sshHost);
  const [sshPort, setSshPort] = useState(exec.sshPort);
  const [sshUser, setSshUser] = useState(exec.sshUser);
  const [sshKeyPath, setSshKeyPath] = useState(exec.sshKeyPath);
  const [remoteBaseDir, setRemoteBaseDir] = useState(exec.remoteBaseDir);
  const [testingExec, setTestingExec] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const [expanded, setExpanded] = useState<IntegrationProvider | null>(null);
  const [fieldDrafts, setFieldDrafts] = useState<Record<string, Record<string, string>>>({});
  const [secretDrafts, setSecretDrafts] = useState<Record<string, Record<string, string>>>({});
  const [busyProvider, setBusyProvider] = useState<string | null>(null);

  const [ghAccount, setGhAccount] = useState<GitHubAccountStatus>(() => getGitHubAccountStatus());
  const [ghTokenDraft, setGhTokenDraft] = useState('');
  const [ghBusy, setGhBusy] = useState(false);
  const [ghMsg, setGhMsg] = useState('');
  const [ghMsgOk, setGhMsgOk] = useState(true);
  const [awaitingGhClipboard, setAwaitingGhClipboard] = useState(false);

  const [showDeviceFlow, setShowDeviceFlow] = useState(false);
  const [oauthClientId, setOauthClientId] = useState<string>(() => getSavedGitHubClientId());
  const [deviceChallenge, setDeviceChallenge] = useState<GitHubDeviceFlowChallenge | null>(null);
  const [devicePolling, setDevicePolling] = useState(false);

  const activeProj =
    state.projects.find((p) => p.id === state.activeProjectId) ?? state.projects[0] ?? null;
  const spentUsd = activeProj?.totalCostUsd ?? 0;
  const budgetCapLabel =
    state.settings.budgetCapUsd <= 0 ? '∞ Unlimited' : `$${state.settings.budgetCapUsd.toFixed(2)}`;

  const finalizeGitHubTokenConnect = async (rawToken?: string) => {
    setGhBusy(true);
    setGhMsg('');
    try {
      const clean = rawToken?.trim() || ghTokenDraft.trim() || undefined;
      const acct = await verifyGitHubToken(clean);
      setGhAccount(acct);
      if (clean) {
        await onUpdateIntegration('github', {
          enabled: true,
          secrets: { token: clean },
        });
        setGhTokenDraft('');
      }
      setAwaitingGhClipboard(false);
      setDeviceChallenge(null);
      setDevicePolling(false);
      setGhMsgOk(true);
      setGhMsg(`Signed in as @${acct.login}! Link repos per project in Studio → ⚙ Set.`);
    } catch (err) {
      setGhMsgOk(false);
      setGhMsg(err instanceof Error ? err.message : 'GitHub sign-in failed');
    } finally {
      setGhBusy(false);
    }
  };

  const handleConnectGitHub = async (e: React.FormEvent) => {
    e.preventDefault();
    await finalizeGitHubTokenConnect();
  };

  const handleOpenGitHubSignIn = () => {
    setAwaitingGhClipboard(true);
    setGhMsgOk(true);
    setGhMsg('Sign in on GitHub, tap green "Generate token" → Copy, then tap "Paste & Sign In"!');
    window.open(GITHUB_QUICK_AUTH_URL, '_blank', 'noopener,noreferrer');
  };

  const handlePasteAndSignIn = async () => {
    setGhMsg('');
    try {
      if (!navigator.clipboard?.readText) {
        throw new Error('Clipboard access unavailable — long-press the box below to paste.');
      }
      const clip = (await navigator.clipboard.readText()).trim();
      if (!clip) {
        throw new Error('Clipboard is empty — copy the token from GitHub first.');
      }
      setGhTokenDraft(clip);
      await finalizeGitHubTokenConnect(clip);
    } catch (err) {
      setGhMsgOk(false);
      setGhMsg(
        err instanceof Error
          ? err.message
          : 'Could not read clipboard — paste into the field below and tap Sign In.'
      );
    }
  };

  // Auto-detect copied GitHub token when returning from GitHub browser tab if clipboard read is allowed
  useEffect(() => {
    if (!awaitingGhClipboard) return;
    const tryAutoClipboard = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const clip = (await navigator.clipboard.readText()).trim();
        if (looksLikeGitHubToken(clip)) {
          await finalizeGitHubTokenConnect(clip);
        }
      } catch {
        // User can tap "Paste & Sign In" explicitly
      }
    };
    window.addEventListener('focus', tryAutoClipboard);
    document.addEventListener('visibilitychange', tryAutoClipboard);
    return () => {
      window.removeEventListener('focus', tryAutoClipboard);
      document.removeEventListener('visibilitychange', tryAutoClipboard);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [awaitingGhClipboard]);

  const handleStartDeviceCode = async () => {
    setGhBusy(true);
    setGhMsg('');
    try {
      const ch = await startGitHubDeviceFlow(oauthClientId);
      setDeviceChallenge(ch);
      setDevicePolling(true);
      try {
        await navigator.clipboard?.writeText(ch.userCode);
      } catch {
        // optional copy
      }
      setGhMsgOk(true);
      setGhMsg(`Code ${ch.userCode} copied! Authorize in browser — waiting automatically...`);
      window.open(ch.verificationUri, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setGhMsgOk(false);
      setGhMsg(err instanceof Error ? err.message : 'Could not start Device Flow.');
    } finally {
      setGhBusy(false);
    }
  };

  useEffect(() => {
    if (!devicePolling || !deviceChallenge || !oauthClientId.trim()) return;
    let stopped = false;
    let timerId: number | undefined;

    const pollOnce = async (delaySec: number) => {
      timerId = window.setTimeout(async () => {
        if (stopped) return;
        try {
          const res = await pollGitHubDeviceToken(oauthClientId, deviceChallenge.deviceCode);
          if (stopped) return;
          if (res.status === 'authorized') {
            setGhAccount(res.account);
            await onUpdateIntegration('github', {
              enabled: true,
              secrets: { token: res.accessToken },
            });
            setDevicePolling(false);
            setDeviceChallenge(null);
            setGhMsgOk(true);
            setGhMsg(`Signed in via GitHub Device Flow as @${res.account.login}!`);
            return;
          }
          void pollOnce(res.interval || deviceChallenge.interval || 5);
        } catch (err) {
          if (stopped) return;
          setDevicePolling(false);
          setGhMsgOk(false);
          setGhMsg(err instanceof Error ? err.message : 'Device sign-in stopped.');
        }
      }, delaySec * 1000);
    };

    void pollOnce(deviceChallenge.interval || 5);
    return () => {
      stopped = true;
      if (timerId) window.clearTimeout(timerId);
    };
  }, [devicePolling, deviceChallenge, oauthClientId, onUpdateIntegration]);

  const handleDisconnectGitHub = () => {
    saveGitHubToken('');
    setGhAccount(getGitHubAccountStatus());
    setDevicePolling(false);
    setDeviceChallenge(null);
    setGhMsgOk(true);
    setGhMsg('Signed out of GitHub on this device.');
  };

  const handleExport = async () => {
    if (!onExportBackup || backupBusy) return;
    setBackupBusy(true);
    try {
      await onExportBackup();
    } finally {
      setBackupBusy(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onImportBackup) return;
    setBackupBusy(true);
    try {
      await onImportBackup(file);
    } finally {
      setBackupBusy(false);
      e.target.value = '';
    }
  };

  const handleSaveServerUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnectingServer(true);
    try {
      const res = await onChangeServerUrl(serverDraft.trim());
      setServerMsg(res.message);
    } finally {
      setConnectingServer(false);
    }
  };

  const handleUseStandalone = async () => {
    setRuntimeTab('device');
    if (runtimeMode === 'standalone' && !serverUrl) return;
    setConnectingServer(true);
    try {
      setServerDraft('');
      const res = await onChangeServerUrl('');
      setServerMsg(res.message);
    } finally {
      setConnectingServer(false);
    }
  };

  const handleQuickTestAi = async () => {
    setTestingAi(true);
    try {
      await onTestAi();
    } finally {
      setTestingAi(false);
    }
  };

  const handleSwitchMode = async (mode: 'local' | 'ssh') => {
    if (mode === 'local') {
      await onUpdateExecution({ mode: 'local' });
    } else {
      await onUpdateExecution({
        mode: 'ssh',
        sshHost: sshHost || '127.0.0.1',
        sshPort: Number(sshPort) || 22,
        sshUser: sshUser || 'ubuntu',
        sshKeyPath,
        remoteBaseDir: remoteBaseDir || '~/tac-workspaces',
      });
    }
  };

  const handleSaveSsh = async (e: React.FormEvent) => {
    e.preventDefault();
    await onUpdateExecution({
      mode: 'ssh',
      sshHost,
      sshPort: Number(sshPort) || 22,
      sshUser,
      sshKeyPath,
      remoteBaseDir,
    });
  };

  const handleTestExec = async () => {
    setTestingExec(true);
    try {
      await onTestExecution();
    } finally {
      setTestingExec(false);
    }
  };

  const openConfig = (cfg: IntegrationConfigPublic) => {
    if (expanded === cfg.provider) {
      setExpanded(null);
      return;
    }
    setFieldDrafts((prev) => ({ ...prev, [cfg.provider]: { ...cfg.fields } }));
    setSecretDrafts((prev) => ({ ...prev, [cfg.provider]: {} }));
    setExpanded(cfg.provider);
  };

  const saveProvider = async (cfg: IntegrationConfigPublic) => {
    setBusyProvider(cfg.provider);
    try {
      await onUpdateIntegration(cfg.provider, {
        enabled: true,
        fields: fieldDrafts[cfg.provider] ?? cfg.fields,
        secrets: secretDrafts[cfg.provider] ?? {},
      });
      setSecretDrafts((prev) => ({ ...prev, [cfg.provider]: {} }));
    } finally {
      setBusyProvider(null);
    }
  };

  const testProvider = async (provider: IntegrationProvider) => {
    setBusyProvider(provider);
    try {
      await onTestIntegration(provider);
    } finally {
      setBusyProvider(null);
    }
  };

  const runtimeBadgeLabel =
    runtimeMode === 'standalone'
      ? 'ON-DEVICE'
      : exec.mode === 'ssh'
        ? 'REMOTE SSH'
        : 'SERVER LIVE';
  const runtimeBadgeClass =
    runtimeMode === 'server'
      ? exec.lastTestStatus === 'error'
        ? 'st-err'
        : 'st-ok'
      : 'st-ok';

  return (
    <div className="tab-pane">
      {/* 1. AI BRAIN & API KEYS CARD (PRIMARY) */}
      <div className="connect-card">
        <div className="connect-card-head">
          <div>
            <span className="eyebrow">AI PROVIDER & API KEYS</span>
            <h4 className="connect-title">{aiSpec.label}</h4>
          </div>
          <span className={`status-pill ${state.settings.hasApiKey ? 'st-ok' : 'st-err'}`}>
            {state.settings.hasApiKey ? `${aiSpec.shortLabel} READY` : 'KEY NEEDED'}
          </span>
        </div>

        <div className="ai-meta-chips">
          <span className="cap-chip">Fast: {state.settings.fastModel}</span>
          <span className="cap-chip">Pro: {state.settings.proModel}</span>
          {getEffortCapabilities(
            state.settings.aiProvider || 'gemini',
            state.settings.fastModel,
            state.settings.proModel
          ).supported && (
            <span className="cap-chip">
              Effort:{' '}
              {state.settings.reasoningEffort === 'xhigh'
                ? 'EXTRA HIGH'
                : (state.settings.reasoningEffort || 'auto').toUpperCase()}
            </span>
          )}
          <span className="cap-chip">
            Key: {state.settings.hasApiKey ? state.settings.apiKeyMasked : 'Not configured'}
          </span>
          <span className="cap-chip">
            Spend: ${spentUsd.toFixed(4)} / {budgetCapLabel}
          </span>
        </div>

        {state.settings.lastAiTestMessage && (
          <div className="last-msg-line">
            {state.settings.lastAiTestStatus === 'ok' ? (
              <CheckCircle2 size={13} className="term-pass-txt" />
            ) : state.settings.lastAiTestStatus === 'error' ? (
              <XCircle size={13} className="term-fail-txt" />
            ) : null}
            <span>{state.settings.lastAiTestMessage}</span>
          </div>
        )}

        <div className="connect-row-actions">
          <button type="button" className="btn-primary-sm" onClick={onOpenAiSettings}>
            <KeyRound size={14} /> Switch AI & Keys
          </button>
          <button
            type="button"
            className="btn-secondary-sm"
            disabled={testingAi}
            onClick={handleQuickTestAi}
          >
            <RefreshCw size={13} /> {testingAi ? 'Testing...' : 'Test AI'}
          </button>
        </div>
      </div>

      {/* 1.5. ON-DEVICE GITHUB SIGN-IN CARD */}
      <div className="connect-card" data-testid="github-account-card">
        <div className="connect-card-head">
          <div>
            <span className="eyebrow">GITHUB SYNC &amp; LIVE PAGES</span>
            <h4 className="connect-title">
              {ghAccount.connected ? `@${ghAccount.login}` : 'Sign in to GitHub'}
            </h4>
          </div>
          <span className={`status-pill ${ghAccount.connected ? 'st-ok' : 'st-warn'}`}>
            {ghAccount.connected ? 'SIGNED IN' : 'NOT SIGNED IN'}
          </span>
        </div>

        <p className="connect-desc">
          Create &amp; browse repos, import codebases, commit or open PRs, and publish live GitHub Pages directly from your phone.
        </p>

        {ghAccount.maskedToken && (
          <div className="ai-meta-chips">
            {ghAccount.name && <span className="cap-chip">Account: {ghAccount.name}</span>}
            <span className="cap-chip">Key: {ghAccount.maskedToken}</span>
          </div>
        )}

        {!ghAccount.connected && (
          <div className="gh-signin-box">
            <div className="connect-row-actions" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-primary-sm"
                data-testid="github-quick-signin-btn"
                disabled={ghBusy}
                onClick={handleOpenGitHubSignIn}
              >
                <ExternalLink size={13} /> Sign in on GitHub ↗
              </button>
              <button
                type="button"
                className="btn-secondary-sm"
                data-testid="github-paste-signin-btn"
                disabled={ghBusy}
                onClick={() => void handlePasteAndSignIn()}
              >
                <Copy size={13} /> {ghBusy ? 'Signing in...' : 'Paste & Sign In'}
              </button>
            </div>
            <p className="gh-signin-steps">
              <strong>2-Tap Sign-In:</strong> 1) Tap <strong>Sign in on GitHub ↗</strong> (auto-checked na ang permissions) → scroll down &amp; tap green <strong>Generate token</strong> → Copy. 2) Balik dito at tap <strong>Paste &amp; Sign In</strong>!
            </p>
          </div>
        )}

        <form className="ssh-form" onSubmit={handleConnectGitHub}>
          <div className="ai-key-row">
            <input
              type="password"
              className="text-input"
              data-testid="github-pat-input"
              placeholder={
                ghAccount.connected
                  ? 'Paste new GitHub token to switch account...'
                  : 'Or paste token manually here (ghp_... / gho_...)'
              }
              value={ghTokenDraft}
              onChange={(e) => setGhTokenDraft(e.target.value)}
            />
            <button
              type="submit"
              className="btn-primary-sm"
              data-testid="github-connect-btn"
              disabled={ghBusy || (!ghTokenDraft.trim() && !ghAccount.maskedToken)}
            >
              <GitBranch size={13} /> {ghBusy ? 'Signing in...' : ghAccount.connected ? 'Verify' : 'Sign In'}
            </button>
          </div>
        </form>

        {!ghAccount.connected && (
          <div className="gh-device-flow-wrap">
            <button
              type="button"
              className="btn-ghost-sm"
              onClick={() => setShowDeviceFlow((v) => !v)}
            >
              {showDeviceFlow ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              <span>Sign in via 8-Digit Browser Code (OAuth Device Flow)</span>
            </button>

            {showDeviceFlow && (
              <div className="gh-device-drawer">
                <p className="gh-signin-steps" style={{ margin: 0 }}>
                  Zero token copying! Paste your public GitHub OAuth App <strong>Client ID</strong> (create free once at{' '}
                  <a href={GITHUB_NEW_OAUTH_APP_URL} target="_blank" rel="noreferrer" className="link-inline">
                    github.com/settings/applications/new
                  </a>{' '}
                  with <em>Enable Device Flow</em> checked):
                </p>
                <div className="ai-key-row">
                  <input
                    type="text"
                    className="text-input"
                    placeholder="Ov23li... (GitHub OAuth Client ID)"
                    value={oauthClientId}
                    onChange={(e) => setOauthClientId(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn-primary-sm"
                    disabled={ghBusy || !oauthClientId.trim()}
                    onClick={() => void handleStartDeviceCode()}
                  >
                    Get Code
                  </button>
                </div>

                {deviceChallenge && (
                  <div className="gh-device-code-card">
                    <div>
                      <span className="eyebrow">ENTER THIS 8-DIGIT CODE ON GITHUB</span>
                      <div className="gh-user-code">{deviceChallenge.userCode}</div>
                    </div>
                    <div className="connect-row-actions" style={{ flexWrap: 'wrap' }}>
                      <a
                        href={deviceChallenge.verificationUri}
                        target="_blank"
                        rel="noreferrer"
                        className="btn-primary-sm"
                        style={{ textDecoration: 'none' }}
                      >
                        <ExternalLink size={13} /> Open github.com/login/device
                      </a>
                      {devicePolling && (
                        <span className="cap-chip">Waiting for browser approval...</span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {ghAccount.maskedToken && (
          <div className="connect-row-actions">
            <button
              type="button"
              className="btn-secondary-sm"
              onClick={handleDisconnectGitHub}
            >
              Sign Out
            </button>
          </div>
        )}

        {ghMsg && (
          <div className="last-msg-line">
            {ghMsgOk ? (
              <CheckCircle2 size={13} className="term-pass-txt" />
            ) : (
              <XCircle size={13} className="term-fail-txt" />
            )}
            <span>{ghMsg}</span>
          </div>
        )}
      </div>

      {/* 2. UNIFIED RUNTIME & EXECUTION CARD (NO REDUNDANCY) */}
      <div className="connect-card">
        <div className="connect-card-head">
          <div>
            <span className="eyebrow">RUNTIME & EXECUTION</span>
            <h4 className="connect-title">Where Your Team Runs Code</h4>
          </div>
          <span className={`status-pill ${runtimeBadgeClass}`}>{runtimeBadgeLabel}</span>
        </div>

        <div className="segmented-2">
          <button
            type="button"
            className={`seg-btn ${runtimeTab === 'device' ? 'active' : ''}`}
            onClick={handleUseStandalone}
          >
            <Smartphone size={13} /> On-Device
          </button>
          <button
            type="button"
            className={`seg-btn ${runtimeTab === 'server' ? 'active' : ''}`}
            onClick={() => setRuntimeTab('server')}
          >
            <Server size={13} /> Server / SSH
          </button>
        </div>

        {runtimeTab === 'device' ? (
          <>
            <p className="connect-sub">
              Runs directly on your phone using your live AI API keys and built-in JS sandbox QA.
            </p>
            <div className="connect-row-actions">
              <span className="cap-chip">
                {exec.capabilities.os} · {exec.capabilities.nodeVersion}
              </span>
              <button
                type="button"
                className="btn-secondary-sm"
                disabled={testingExec}
                onClick={handleTestExec}
              >
                <RefreshCw size={12} /> Verify
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="connect-sub">
              Connect your PC or Ubuntu VPS TAC Server URL for full Linux shell, Git PRs, and optional SSH target execution.
            </p>
            <form className="ai-key-row" onSubmit={handleSaveServerUrl}>
              <input
                type="url"
                className="text-input"
                placeholder="http://192.168.1.50:4175"
                value={serverDraft}
                onChange={(e) => setServerDraft(e.target.value)}
              />
              <button type="submit" className="btn-primary-sm" disabled={connectingServer}>
                {connectingServer ? '...' : 'Connect'}
              </button>
            </form>

            {serverMsg && (
              <div className="last-msg-line">
                <span>{serverMsg}</span>
              </div>
            )}

            {runtimeMode === 'server' && (
              <>
                <div className="segmented-2">
                  <button
                    type="button"
                    className={`seg-btn ${exec.mode === 'local' ? 'active' : ''}`}
                    onClick={() => handleSwitchMode('local')}
                  >
                    <Cpu size={13} /> Server Local
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${exec.mode === 'ssh' ? 'active' : ''}`}
                    onClick={() => handleSwitchMode('ssh')}
                  >
                    <Server size={13} /> Remote SSH
                  </button>
                </div>

                {exec.mode === 'ssh' ? (
                  <form className="ssh-form" onSubmit={handleSaveSsh}>
                    <div className="form-grid-2">
                      <label>
                        <span>Host / IP</span>
                        <input
                          className="text-input"
                          placeholder="100.x.x.x or vps.domain.com"
                          value={sshHost}
                          onChange={(e) => setSshHost(e.target.value)}
                        />
                      </label>
                      <label>
                        <span>Username</span>
                        <input
                          className="text-input"
                          placeholder="ubuntu"
                          value={sshUser}
                          onChange={(e) => setSshUser(e.target.value)}
                        />
                      </label>
                    </div>
                    <div className="form-grid-2">
                      <label>
                        <span>Port</span>
                        <input
                          type="number"
                          className="text-input"
                          value={sshPort}
                          onChange={(e) => setSshPort(Number(e.target.value))}
                        />
                      </label>
                      <label>
                        <span>Remote Workspace Folder</span>
                        <input
                          className="text-input"
                          placeholder="~/tac-workspaces"
                          value={remoteBaseDir}
                          onChange={(e) => setRemoteBaseDir(e.target.value)}
                        />
                      </label>
                    </div>
                    <label>
                      <span>SSH Private Key Path</span>
                      <input
                        className="text-input"
                        placeholder="~/.ssh/id_ed25519"
                        value={sshKeyPath}
                        onChange={(e) => setSshKeyPath(e.target.value)}
                      />
                    </label>
                    <div className="connect-row-actions">
                      <button type="submit" className="btn-primary-sm">
                        Save SSH
                      </button>
                      <button
                        type="button"
                        className="btn-secondary-sm"
                        disabled={testingExec}
                        onClick={handleTestExec}
                      >
                        <RefreshCw size={12} /> {testingExec ? 'Testing...' : 'Test SSH'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="connect-row-actions">
                    <span className="cap-chip">
                      {exec.capabilities.os} · Node {exec.capabilities.nodeVersion}
                    </span>
                    <button
                      type="button"
                      className="btn-secondary-sm"
                      disabled={testingExec}
                      onClick={handleTestExec}
                    >
                      <RefreshCw size={12} /> Verify
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>

      {/* 3. DEV & PM INTEGRATIONS HUB */}
      <div className="connect-card">
        <div className="connect-card-head">
          <div>
            <span className="eyebrow">DEV & PM INTEGRATIONS</span>
            <h4 className="connect-title">GitHub, Discord, ClickUp, Trello & More</h4>
          </div>
          <Plug size={15} className="empty-icon" />
        </div>

        <div className="integration-list">
          {state.integrations.map((cfg) => {
            const isOpen = expanded === cfg.provider;
            const formDef = PROVIDER_FORMS[cfg.provider];
            return (
              <div key={cfg.provider} className="integration-item">
                <div className="integration-top">
                  <div className="integration-info">
                    <div className="integration-title-row">
                      <strong>{cfg.label}</strong>
                      <span
                        className={`mini-dot ${cfg.configured ? 'dot-green' : 'dot-amber'}`}
                        title={cfg.configured ? 'Configured' : 'Not configured'}
                      />
                      <span className="cat-chip">{cfg.category}</span>
                    </div>
                    <p>{cfg.description}</p>
                  </div>
                  <div className="integration-controls">
                    <label className="switch-wrap" title="Enable integration">
                      <input
                        type="checkbox"
                        checked={cfg.enabled}
                        onChange={(e) =>
                          onUpdateIntegration(cfg.provider, { enabled: e.target.checked })
                        }
                      />
                      <span>{cfg.enabled ? 'ON' : 'OFF'}</span>
                    </label>
                    <button
                      type="button"
                      className="btn-secondary-sm"
                      onClick={() => openConfig(cfg)}
                    >
                      {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="integration-drawer">
                    {formDef.fields.map((f) => (
                      <label key={f.key} className="mini-field">
                        <span>{f.label}</span>
                        <input
                          className="text-input"
                          placeholder={f.placeholder}
                          value={fieldDrafts[cfg.provider]?.[f.key] ?? cfg.fields[f.key] ?? ''}
                          onChange={(e) =>
                            setFieldDrafts((prev) => ({
                              ...prev,
                              [cfg.provider]: {
                                ...(prev[cfg.provider] ?? cfg.fields),
                                [f.key]: e.target.value,
                              },
                            }))
                          }
                        />
                      </label>
                    ))}
                    {formDef.secrets.map((s) => (
                      <label key={s.key} className="mini-field">
                        <span>
                          {s.label}{' '}
                          {cfg.maskedSecrets[s.key] ? `(Saved: ${cfg.maskedSecrets[s.key]})` : ''}
                        </span>
                        <input
                          type="password"
                          className="text-input"
                          placeholder={s.placeholder}
                          value={secretDrafts[cfg.provider]?.[s.key] ?? ''}
                          onChange={(e) =>
                            setSecretDrafts((prev) => ({
                              ...prev,
                              [cfg.provider]: {
                                ...(prev[cfg.provider] ?? {}),
                                [s.key]: e.target.value,
                              },
                            }))
                          }
                        />
                      </label>
                    ))}
                    <div className="connect-row-actions">
                      <button
                        type="button"
                        className="btn-primary-sm"
                        disabled={busyProvider === cfg.provider}
                        onClick={() => saveProvider(cfg)}
                      >
                        Save & Enable
                      </button>
                      <button
                        type="button"
                        className="btn-secondary-sm"
                        disabled={busyProvider === cfg.provider}
                        onClick={() => testProvider(cfg.provider)}
                      >
                        {busyProvider === cfg.provider ? 'Testing...' : 'Test Connection'}
                      </button>
                    </div>
                    {cfg.lastMessage && (
                      <div className="last-msg-line">
                        {cfg.lastStatus === 'ok' ? (
                          <CheckCircle2 size={13} className="term-pass-txt" />
                        ) : cfg.lastStatus === 'error' ? (
                          <XCircle size={13} className="term-fail-txt" />
                        ) : null}
                        <span>{cfg.lastMessage}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. DATA & BACKUP (ZERO-LOSS STORAGE) */}
      {(onExportBackup || onImportBackup) && (
        <div className="connect-card">
          <div className="connect-card-head">
            <div>
              <span className="eyebrow">DATA & BACKUP</span>
              <h4 className="connect-title">Auto-Save & Project Backup</h4>
            </div>
            <span className="status-pill st-ok">
              <Database size={11} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              {(storageStats?.storageEngine || 'IndexedDB').toUpperCase()}
            </span>
          </div>
          <p className="connect-sub">
            All studios (Dev, Agency, Custom), projects, code files, and diffs save automatically
            with unlimited IndexedDB storage. Export a JSON snapshot anytime for safekeeping.
          </p>
          {storageStats && (
            <div className="ai-meta-chips">
              <span className="cap-chip">Studios: {storageStats.blueprintCount}</span>
              <span className="cap-chip">Projects: {storageStats.projectCount}</span>
              <span className="cap-chip">Files: {storageStats.fileCount}</span>
            </div>
          )}
          <div className="connect-row-actions backup-actions">
            {onExportBackup && (
              <button
                type="button"
                className="btn-primary-sm"
                disabled={backupBusy}
                onClick={handleExport}
              >
                <Download size={13} /> {backupBusy ? 'Working...' : 'Export Backup (.json)'}
              </button>
            )}
            {onImportBackup && (
              <>
                <input
                  ref={importInputRef}
                  type="file"
                  accept="application/json,.json"
                  style={{ display: 'none' }}
                  onChange={handleImportFile}
                />
                <button
                  type="button"
                  className="btn-secondary-sm"
                  disabled={backupBusy}
                  onClick={() => importInputRef.current?.click()}
                >
                  <Upload size={13} /> Import Backup
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* 5. RECENT DELIVERY LOG */}
      {state.integrationLogs.length > 0 && (
        <div className="connect-card">
          <span className="eyebrow">RECENT SYNC & PR LOG</span>
          <ul className="delivery-list">
            {state.integrationLogs.slice(0, 8).map((log) => (
              <li key={log.id} className="delivery-row">
                <div className="delivery-top">
                  <strong>{log.provider.toUpperCase()}</strong>
                  <span className={`status-pill st-${log.status === 'ok' ? 'ok' : log.status === 'error' ? 'err' : 'idle'}`}>
                    {log.status.replace('_', ' ')}
                  </span>
                </div>
                <p>{log.summary}</p>
                {log.externalUrl && (
                  <a
                    href={log.externalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="link-inline"
                  >
                    <ExternalLink size={12} /> Open Link
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
