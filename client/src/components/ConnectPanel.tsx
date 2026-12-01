import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  ExternalLink,
  KeyRound,
  Plug,
  RefreshCw,
  Server,
  Smartphone,
  XCircle,
} from 'lucide-react';
import type {
  CompanyStateSnapshot,
  ExecutionTargetUpdate,
  IntegrationConfigPublic,
  IntegrationProvider,
  IntegrationUpdateInput,
} from '../../../shared/types';
import { AI_PROVIDERS } from '../../../shared/aiProviders';
import type { RuntimeConnectionMode } from '../api';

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
}) => {
  const exec = state.executionTarget;
  const aiSpec = AI_PROVIDERS[state.settings.aiProvider || 'gemini'];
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

  const [expanded, setExpanded] = useState<IntegrationProvider | null>(null);
  const [fieldDrafts, setFieldDrafts] = useState<Record<string, Record<string, string>>>({});
  const [secretDrafts, setSecretDrafts] = useState<Record<string, Record<string, string>>>({});
  const [busyProvider, setBusyProvider] = useState<string | null>(null);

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

  return (
    <div className="tab-pane">
      {/* -1. MOBILE APP RUNTIME / REMOTE SERVER BRIDGE */}
      <div className="connect-card">
        <div className="connect-card-head">
          <div>
            <span className="eyebrow">MOBILE RUNTIME</span>
            <h4 className="connect-title">On-Device or Remote TAC Server</h4>
          </div>
          <span className={`status-pill ${runtimeMode === 'server' ? 'st-ok' : 'st-idle'}`}>
            {runtimeMode === 'server' ? 'SERVER LIVE' : 'ON-DEVICE'}
          </span>
        </div>

        <p className="panel-hint" style={{ margin: '0 0 8px' }}>
          Runs standalone right on your phone with your AI API keys — or paste your PC/VPS TAC Server URL for full Linux &amp; SSH execution.
        </p>

        <form className="ai-key-row" onSubmit={handleSaveServerUrl}>
          <input
            type="url"
            className="text-input"
            placeholder="Optional TAC Server URL (e.g. http://192.168.1.50:4175)"
            value={serverDraft}
            onChange={(e) => setServerDraft(e.target.value)}
          />
          <button type="submit" className="btn-primary-sm" disabled={connectingServer}>
            <Smartphone size={13} /> {connectingServer ? '...' : 'Connect'}
          </button>
        </form>

        {serverUrl && (
          <div className="connect-row-actions" style={{ marginTop: 6 }}>
            <button type="button" className="btn-secondary-sm" onClick={handleUseStandalone}>
              Switch to On-Device Mode
            </button>
          </div>
        )}

        {serverMsg && (
          <div className="last-msg-line" style={{ marginTop: 6 }}>
            <span>{serverMsg}</span>
          </div>
        )}
      </div>

      {/* 0. AI BRAIN & API KEYS CARD */}
      <div className="connect-card">
        <div className="connect-card-head">
          <div>
            <span className="eyebrow">AI BRAIN & API KEYS</span>
            <h4 className="connect-title">{aiSpec.label}</h4>
          </div>
          <span
            className={`status-pill ${
              state.settings.mode === 'demo'
                ? 'st-idle'
                : state.settings.hasApiKey
                  ? 'st-ok'
                  : 'st-err'
            }`}
          >
            {state.settings.mode === 'demo'
              ? 'DEMO MODE'
              : state.settings.hasApiKey
                ? `${aiSpec.shortLabel} READY`
                : 'KEY NEEDED'}
          </span>
        </div>

        <div className="ai-meta-chips">
          <span className="cap-chip">Fast: {state.settings.fastModel}</span>
          <span className="cap-chip">Pro: {state.settings.proModel}</span>
          <span className="cap-chip">
            Key: {state.settings.hasApiKey ? state.settings.apiKeyMasked : 'Not configured'}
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
            <KeyRound size={14} /> Switch AI & API Keys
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

      {/* 1. EXECUTION TARGET: LOCAL VS REMOTE SSH */}
      <div className="connect-card">
        <div className="connect-card-head">
          <div>
            <span className="eyebrow">EXECUTION ENVIRONMENT</span>
            <h4 className="connect-title">Where Your Bots Code & Run Tests</h4>
          </div>
          <span
            className={`status-pill ${exec.lastTestStatus === 'ok' ? 'st-ok' : exec.lastTestStatus === 'error' ? 'st-err' : 'st-idle'}`}
          >
            {exec.mode === 'local' ? 'LOCAL' : 'REMOTE SSH'}
          </span>
        </div>

        <div className="segmented-2">
          <button
            type="button"
            className={`seg-btn ${exec.mode === 'local' ? 'active' : ''}`}
            onClick={() => handleSwitchMode('local')}
          >
            <Cpu size={14} /> Local Environment
          </button>
          <button
            type="button"
            className={`seg-btn ${exec.mode === 'ssh' ? 'active' : ''}`}
            onClick={() => handleSwitchMode('ssh')}
          >
            <Server size={14} /> Remote SSH (Linux / VPS)
          </button>
        </div>

        <p className="connect-sub">{exec.lastTestMessage}</p>

        {exec.mode === 'ssh' && (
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
                Save SSH Target
              </button>
              <button
                type="button"
                className="btn-secondary-sm"
                disabled={testingExec}
                onClick={handleTestExec}
              >
                <RefreshCw size={13} /> {testingExec ? 'Testing...' : 'Test SSH'}
              </button>
            </div>
          </form>
        )}

        {exec.mode === 'local' && (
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
              <RefreshCw size={13} /> Verify Local
            </button>
          </div>
        )}
      </div>

      {/* 2. DEV & PM INTEGRATIONS HUB */}
      <div className="connect-card">
        <div className="connect-card-head">
          <div>
            <span className="eyebrow">DEV & PM INTEGRATIONS</span>
            <h4 className="connect-title">GitHub, Discord, ClickUp, Trello & More</h4>
          </div>
          <Plug size={16} className="empty-icon" />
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
                        title={cfg.configured ? 'Configured' : 'Dry-run only'}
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
                        {busyProvider === cfg.provider ? 'Testing...' : 'Test / Dry-Run'}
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

      {/* 3. RECENT DELIVERY LOG */}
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
