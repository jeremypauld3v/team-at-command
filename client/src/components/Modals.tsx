import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  FolderKanban,
  GitBranch,
  KeyRound,
  Mic,
  MicOff,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AiProviderId,
  CodeFile,
  CompanySettings,
  CompanyStateSnapshot,
  ProjectGitHubBinding,
  ReasoningEffort,
} from '../../../shared/types';
import { AI_PROVIDERS, AI_PROVIDER_LIST, getEffortCapabilities } from '../../../shared/aiProviders';
import { extractCodeFilesFromUpload } from '../archiveImport';
import { pullGitHubRepoFiles } from '../githubClient';
import { MarkdownView } from './MarkdownView';

/* ================= CONFERENCE ROOM STANDUP MODAL ================= */
interface StandupModalProps {
  state: CompanyStateSnapshot;
  onStart: (directive?: string) => Promise<void>;
  onEnd: () => Promise<void>;
  onClose: () => void;
}

export const StandupModal: React.FC<StandupModalProps> = ({
  state,
  onStart,
  onEnd,
  onClose,
}) => {
  const [directive, setDirective] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakAloud, setSpeakAloud] = useState(false);

  useEffect(() => {
    if (!speakAloud || !state.standupMessages.length || !('speechSynthesis' in window)) return;
    const latest = state.standupMessages[state.standupMessages.length - 1];
    if (!latest) return;
    const utter = new SpeechSynthesisUtterance(`${latest.agentName} says: ${latest.message}`);
    utter.rate = 1.05;
    window.speechSynthesis.speak(utter);
  }, [state.standupMessages.length, speakAloud]);

  const toggleVoice = () => {
    const SpeechRec =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;

    if (!SpeechRec) {
      alert('Voice recognition is not supported in this browser — type your directive below!');
      return;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rec = new (SpeechRec as any)();
    rec.lang = 'en-PH';
    rec.interimResults = false;
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rec.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript ?? '';
      if (transcript) setDirective((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.start();
  };

  const handleCall = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await onStart(directive.trim() || undefined);
      setDirective('');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Conference Room Standup">
      <div className="modal-card">
        <div className="modal-head">
          <div className="modal-title-row">
            <Users size={18} />
            <h3>Conference Room · 1-Minute Standup</h3>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <button
              type="button"
              className="btn-secondary-sm"
              onClick={() => {
                if (speakAloud && 'speechSynthesis' in window) window.speechSynthesis.cancel();
                setSpeakAloud((s) => !s);
              }}
              title="Toggle spoken bot voice updates"
            >
              {speakAloud ? <Volume2 size={14} /> : <VolumeX size={14} />}
              <span>{speakAloud ? 'Voice ON' : 'Muted'}</span>
            </button>
            <button type="button" className="icon-btn-muted" onClick={onClose}>
              <X size={18} />
            </button>
          </div>
        </div>

        <p className="modal-sub">
          Gather every AI employee (and your Boss avatar) at the conference table for updates or a
          team-wide Taglish/English directive.
        </p>

        <form className="standup-form" onSubmit={handleCall}>
          <input
            type="text"
            className="text-input"
            placeholder="Optional Boss directive (e.g. Prioritize mobile speed & dark mode)..."
            value={directive}
            onChange={(e) => setDirective(e.target.value)}
          />
          <button
            type="button"
            className={`btn-secondary-sm ${listening ? 'recording' : ''}`}
            onClick={toggleVoice}
            title="Speak directive"
          >
            {listening ? <MicOff size={15} /> : <Mic size={15} />}
          </button>
          <button type="submit" className="btn-primary-sm" disabled={loading}>
            {loading ? 'Gathering...' : 'Call Standup'}
          </button>
        </form>

        <div className="standup-feed">
          {state.standupMessages.length === 0 ? (
            <p className="muted-center">Press "Call Standup" to summon the team to the table.</p>
          ) : (
            state.standupMessages.map((msg, idx) => (
              <div key={idx} className="standup-line">
                <div className="standup-who">
                  <strong>{msg.agentName}</strong>
                  <span>{msg.role}</span>
                </div>
                <MarkdownView content={msg.message} variant="compact" />
              </div>
            ))
          )}
        </div>

        <div className="modal-foot">
          <button
            type="button"
            className="btn-secondary-sm"
            onClick={async () => {
              await onEnd();
              onClose();
            }}
          >
            Dismiss Team Back to Desks
          </button>
        </div>
      </div>
    </div>
  );
};

/* ================= ZERO-CODE HIRE AGENT MODAL ================= */
interface HireModalProps {
  onHire: (input: {
    name: string;
    role: string;
    department: string;
    systemPrompt: string;
    modelTier: 'fast' | 'pro';
  }) => Promise<void>;
  onClose: () => void;
}

export const HireAgentModal: React.FC<HireModalProps> = ({ onHire, onClose }) => {
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [department, setDepartment] = useState('Engineering');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [modelTier, setModelTier] = useState<'fast' | 'pro'>('fast');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !role.trim()) {
      setError('Please enter both a name and a role.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onHire({ name, role, department, systemPrompt, modelTier });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to hire teammate.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Hire AI Employee">
      <div className="modal-card">
        <div className="modal-head">
          <div className="modal-title-row">
            <UserPlus size={18} />
            <h3>Hire New AI Employee</h3>
          </div>
          <button type="button" className="icon-btn-muted" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <form className="stacked-form" onSubmit={handleSubmit}>
          <div className="form-grid-2">
            <label>
              <span>Name</span>
              <input
                type="text"
                className="text-input"
                placeholder="e.g. Marco"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              <span>Role Title</span>
              <input
                type="text"
                className="text-input"
                placeholder="e.g. Mobile Dev / SEO Lead"
                value={role}
                onChange={(e) => setRole(e.target.value)}
              />
            </label>
          </div>
          <div className="form-grid-2">
            <label>
              <span>Department</span>
              <input
                type="text"
                className="text-input"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
              />
            </label>
            <label>
              <span>Model Tier</span>
              <select
                className="text-input"
                value={modelTier}
                onChange={(e) => setModelTier(e.target.value as 'fast' | 'pro')}
              >
                <option value="fast">Fast (Budget-Friendly)</option>
                <option value="pro">Pro (Deep Coding / Strategy)</option>
              </select>
            </label>
          </div>
          <label>
            <span>Specialty & Instructions</span>
            <textarea
              className="input-note"
              rows={3}
              placeholder="Describe how this employee thinks, writes, or codes..."
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
            />
          </label>
          {error && <p className="error-text">{error}</p>}
          <div className="modal-foot">
            <button type="button" className="btn-secondary-sm" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary-sm" disabled={saving}>
              {saving ? 'Onboarding...' : 'Hire & Assign Desk'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* ================= AI PROVIDERS, API KEYS & GOVERNANCE MODAL ================= */
interface SettingsModalProps {
  settings: CompanySettings;
  onSave: (patch: {
    aiProvider?: AiProviderId;
    customBaseUrl?: string;
    apiKey?: string;
    clearApiKey?: boolean;
    fastModel?: string;
    proModel?: string;
    reasoningEffort?: ReasoningEffort;
    budgetCapUsd?: number;
    maxLoopTurns?: number;
    requirePlanApproval?: boolean;
    requireFinalApproval?: boolean;
  }) => Promise<void>;
  onTestAi: (override?: {
    aiProvider?: AiProviderId;
    apiKey?: string;
    customBaseUrl?: string;
    model?: string;
  }) => Promise<{ ok: boolean; message: string }>;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onSave,
  onTestAi,
  onClose,
}) => {
  const [aiProvider, setAiProvider] = useState<AiProviderId>(settings.aiProvider || 'gemini');
  const [apiKey, setApiKey] = useState('');
  const [customBaseUrl, setCustomBaseUrl] = useState(settings.customBaseUrl || '');
  const [fastModel, setFastModel] = useState(settings.fastModel);
  const [proModel, setProModel] = useState(settings.proModel);
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>(
    settings.reasoningEffort || 'auto'
  );
  const [budgetCapUsd, setBudgetCapUsd] = useState(
    settings.budgetCapUsd > 0 ? settings.budgetCapUsd : 2.0
  );
  const [unlimitedBudget, setUnlimitedBudget] = useState(settings.budgetCapUsd <= 0);
  const [maxLoopTurns, setMaxLoopTurns] = useState(settings.maxLoopTurns);
  const [requirePlanApproval, setRequirePlanApproval] = useState(settings.requirePlanApproval);
  const [requireFinalApproval, setRequireFinalApproval] = useState(settings.requireFinalApproval);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testBanner, setTestBanner] = useState<{ ok: boolean; message: string } | null>(
    settings.lastAiTestMessage
      ? { ok: settings.lastAiTestStatus === 'ok', message: settings.lastAiTestMessage }
      : null
  );

  const spec = AI_PROVIDERS[aiProvider];
  const savedProviderKey = settings.providerKeys?.[aiProvider];
  const effortCaps = getEffortCapabilities(aiProvider, fastModel, proModel);

  useEffect(() => {
    if (!effortCaps.supported) {
      if (reasoningEffort !== 'auto') setReasoningEffort('auto');
      return;
    }
    const allowed = new Set(effortCaps.options.map((o) => o.id));
    if (!allowed.has(reasoningEffort)) {
      setReasoningEffort(allowed.has('high') ? 'high' : 'auto');
    }
  }, [aiProvider, fastModel, proModel, effortCaps.supported, reasoningEffort]);

  const handleSelectProvider = (next: AiProviderId) => {
    setAiProvider(next);
    setApiKey('');
    setTestBanner(null);
    const nextSpec = AI_PROVIDERS[next];
    if (next === settings.aiProvider) {
      setFastModel(settings.fastModel);
      setProModel(settings.proModel);
      setCustomBaseUrl(settings.customBaseUrl || '');
    } else {
      setFastModel(nextSpec.defaultFastModel);
      setProModel(nextSpec.defaultProModel);
      setCustomBaseUrl(next === 'ollama' ? nextSpec.defaultBaseUrl : '');
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      const trimmedKey = apiKey.trim();
      const trimmedBase = customBaseUrl.trim();
      const chosenFast = fastModel.trim() || spec.defaultFastModel;
      const chosenPro = proModel.trim() || spec.defaultProModel;
      const res = await onTestAi({
        aiProvider,
        ...(trimmedKey ? { apiKey: trimmedKey } : {}),
        ...(trimmedBase ? { customBaseUrl: trimmedBase } : {}),
        model: chosenFast,
      });
      setTestBanner({ ok: res.ok, message: res.message });
      if (res.ok && trimmedKey) {
        await onSave({
          aiProvider,
          customBaseUrl: trimmedBase,
          apiKey: trimmedKey,
          fastModel: chosenFast,
          proModel: chosenPro,
          reasoningEffort,
          budgetCapUsd: unlimitedBudget ? 0 : Math.max(0, Number(budgetCapUsd) || 0),
          maxLoopTurns: Number(maxLoopTurns) || 2,
          requirePlanApproval,
          requireFinalApproval,
        });
        setApiKey('');
      }
    } catch (err) {
      setTestBanner({
        ok: false,
        message: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleClearKey = async () => {
    setSaving(true);
    try {
      await onSave({ aiProvider, clearApiKey: true });
      setApiKey('');
      setTestBanner({ ok: false, message: `Cleared saved ${spec.label} API key.` });
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        aiProvider,
        customBaseUrl: customBaseUrl.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        fastModel: fastModel.trim() || spec.defaultFastModel,
        proModel: proModel.trim() || spec.defaultProModel,
        reasoningEffort,
        budgetCapUsd: unlimitedBudget ? 0 : Number(budgetCapUsd),
        maxLoopTurns: Number(maxLoopTurns),
        requirePlanApproval,
        requireFinalApproval,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="AI Engine & Keys">
      <div className="modal-card modal-card-lg">
        <div className="modal-head">
          <div className="modal-title-row">
            <KeyRound size={18} />
            <h3>AI Provider, API Keys & Guardrails</h3>
          </div>
          <button type="button" className="icon-btn-muted" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <form className="stacked-form" onSubmit={handleSave}>
          <div className="mini-field">
            <span>Choose AI Provider</span>
            <div className="provider-grid">
              {AI_PROVIDER_LIST.map((p) => {
                const keyInfo = settings.providerKeys?.[p.id];
                const ready = !p.needsApiKey || Boolean(keyInfo?.hasKey);
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`provider-pill-btn ${aiProvider === p.id ? 'active' : ''}`}
                    onClick={() => handleSelectProvider(p.id)}
                  >
                    <span className="provider-pill-top">
                      <strong>{p.shortLabel}</strong>
                      <span
                        className={`mini-dot ${ready ? 'dot-green' : 'dot-amber'}`}
                        title={ready ? 'Ready' : 'API key not set'}
                      />
                    </span>
                    <small>{p.label}</small>
                  </button>
                );
              })}
            </div>
            <p className="connect-sub" style={{ marginTop: 4 }}>
              {spec.note}
            </p>
          </div>

          {spec.needsApiKey ? (
            <label>
              <span>
                {spec.label} API Key{' '}
                {savedProviderKey?.hasKey ? `(Saved: ${savedProviderKey.masked})` : '(Not set yet)'}
              </span>
              <div className="ai-key-row">
                <input
                  type="password"
                  className="text-input"
                  placeholder={
                    savedProviderKey?.hasKey
                      ? `Paste new key to replace (${spec.keyPlaceholder})`
                      : spec.keyPlaceholder
                  }
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                />
                {savedProviderKey?.hasKey && (
                  <button
                    type="button"
                    className="btn-secondary-sm"
                    onClick={handleClearKey}
                    title={`Remove saved ${spec.label} key`}
                    disabled={saving}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </label>
          ) : (
            <label>
              <span>Local Ollama / LM Studio Endpoint (OpenAI-Compatible)</span>
              <input
                type="text"
                className="text-input"
                placeholder={spec.defaultBaseUrl}
                value={customBaseUrl}
                onChange={(e) => setCustomBaseUrl(e.target.value)}
              />
            </label>
          )}

          {spec.needsApiKey && (
            <label>
              <span>Custom Base URL (Optional — leave blank for default)</span>
              <input
                type="text"
                className="text-input"
                placeholder={spec.defaultBaseUrl}
                value={customBaseUrl}
                onChange={(e) => setCustomBaseUrl(e.target.value)}
              />
            </label>
          )}

          <div className="form-grid-2">
            <label>
              <span>Fast Tier Model (PM, QA, Chat)</span>
              <input
                type="text"
                list={`fast-models-${aiProvider}`}
                className="text-input"
                value={fastModel}
                onChange={(e) => setFastModel(e.target.value)}
                placeholder={spec.defaultFastModel}
              />
              <div className="model-presets-row" role="group" aria-label="Fast model presets">
                {spec.fastModels.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`model-preset-chip ${fastModel === m ? 'active' : ''}`}
                    onClick={() => setFastModel(m)}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <datalist id={`fast-models-${aiProvider}`}>
                {spec.fastModels.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </label>
            <label>
              <span>Pro / Coding Model (Dev, Architect)</span>
              <input
                type="text"
                list={`pro-models-${aiProvider}`}
                className="text-input"
                value={proModel}
                onChange={(e) => setProModel(e.target.value)}
                placeholder={spec.defaultProModel}
              />
              <div className="model-presets-row" role="group" aria-label="Pro model presets">
                {spec.proModels.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`model-preset-chip ${proModel === m ? 'active' : ''}`}
                    onClick={() => setProModel(m)}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <datalist id={`pro-models-${aiProvider}`}>
                {spec.proModels.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </label>
          </div>

          <div className="mini-field">
            <span>Reasoning / Thinking Effort</span>
            {effortCaps.supported ? (
              <>
                <div
                  className="effort-grid"
                  data-count={effortCaps.options.length}
                  role="group"
                  aria-label="Reasoning Effort"
                >
                  {effortCaps.options.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`effort-btn ${reasoningEffort === opt.id ? 'active' : ''}`}
                      onClick={() => setReasoningEffort(opt.id)}
                    >
                      <strong>{opt.label}</strong>
                      <small>{opt.hint}</small>
                    </button>
                  ))}
                </div>
                <p className="connect-sub" style={{ marginTop: 3 }}>
                  {effortCaps.description}
                </p>
              </>
            ) : (
              <div className="effort-unsupported-note">{effortCaps.description}</div>
            )}
          </div>

          <div className="ai-test-row">
            <button
              type="button"
              className="btn-secondary-sm"
              disabled={testing}
              onClick={handleTest}
            >
              <RefreshCw size={14} /> {testing ? 'Testing Connection...' : `Test ${spec.shortLabel} Connection`}
            </button>
            <span className="cap-chip">Keys stay private locally (never shared)</span>
          </div>

          {testBanner && (
            <div className={`ai-test-banner ${testBanner.ok ? 'banner-ok' : 'banner-err'}`}>
              {testBanner.ok ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
              <span>{testBanner.message}</span>
            </div>
          )}

          <div className="form-grid-2">
            <label>
              <span className="budget-cap-label">
                <span>Budget Cap (USD)</span>
                <label className="unlim-toggle">
                  <input
                    type="checkbox"
                    checked={unlimitedBudget}
                    onChange={(e) => setUnlimitedBudget(e.target.checked)}
                  />
                  Unlimited
                </label>
              </span>
              <input
                type="number"
                step="any"
                min="0"
                disabled={unlimitedBudget}
                className="text-input"
                value={budgetCapUsd}
                onChange={(e) => setBudgetCapUsd(Number(e.target.value))}
              />
            </label>
            <label>
              <span>Anti-Loop Max Revisions</span>
              <input
                type="number"
                min="1"
                max="5"
                className="text-input"
                value={maxLoopTurns}
                onChange={(e) => setMaxLoopTurns(Number(e.target.value))}
              />
            </label>
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={requirePlanApproval}
              onChange={(e) => setRequirePlanApproval(e.target.checked)}
            />
            <span>Require Boss Approval after Plan / PRD stage</span>
          </label>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={requireFinalApproval}
              onChange={(e) => setRequireFinalApproval(e.target.checked)}
            />
            <span>Require Boss Sign-Off on Final Deliverable</span>
          </label>

          <div className="modal-foot">
            <button type="button" className="btn-secondary-sm" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary-sm" disabled={saving}>
              {saving ? 'Saving...' : 'Save AI & Guardrails'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* ================= MULTI-PROJECT SWITCHER & IMPORT MODAL ================= */
interface ProjectsModalProps {
  state: CompanyStateSnapshot;
  activeProjectId: string | null;
  onSelect: (projectId: string) => Promise<void>;
  onDelete: (projectId: string) => Promise<void>;
  onImportFiles?: (input: {
    title: string;
    goal?: string;
    files: CodeFile[];
    github?: ProjectGitHubBinding;
  }) => Promise<void>;
  onOpenProjectSettings?: (projectId: string) => void;
  onStartNew: () => void;
  onClose: () => void;
}

export const ProjectsModal: React.FC<ProjectsModalProps> = ({
  state,
  activeProjectId,
  onSelect,
  onDelete,
  onImportFiles,
  onOpenProjectSettings,
  onStartNew,
  onClose,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importErr, setImportErr] = useState<string | null>(null);
  const [showGhImport, setShowGhImport] = useState(false);
  const [ghRepoInput, setGhRepoInput] = useState('');
  const [ghBranchInput, setGhBranchInput] = useState('');
  const zipInputRef = useRef<HTMLInputElement | null>(null);

  const handleSelect = async (projectId: string) => {
    setBusyId(projectId);
    try {
      await onSelect(projectId);
      onClose();
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (e: React.MouseEvent, projectId: string) => {
    e.stopPropagation();
    setBusyId(projectId);
    try {
      await onDelete(projectId);
    } finally {
      setBusyId(null);
    }
  };

  const handleUploadArchiveOrFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || !files.length || !onImportFiles) return;
    setImportBusy(true);
    setImportErr(null);
    try {
      const extracted = await extractCodeFilesFromUpload(files);
      await onImportFiles({
        title: extracted.suggestedTitle,
        goal: `Imported ${extracted.files.length} files from local upload`,
        files: extracted.files,
      });
      onClose();
    } catch (err) {
      setImportErr(err instanceof Error ? err.message : 'Could not import selected files.');
    } finally {
      setImportBusy(false);
      e.target.value = '';
    }
  };

  const handleImportFromGitHub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onImportFiles || !ghRepoInput.trim()) return;
    setImportBusy(true);
    setImportErr(null);
    try {
      const pulled = await pullGitHubRepoFiles(ghRepoInput.trim(), ghBranchInput.trim() || undefined);
      const repoShort = pulled.repoFullName.split('/')[1] || pulled.repoFullName;
      await onImportFiles({
        title: repoShort.replace(/[-_]+/g, ' '),
        goal: `Imported from GitHub repository ${pulled.repoFullName} (${pulled.branch})`,
        files: pulled.files,
        github: {
          repo: pulled.repoFullName,
          branch: pulled.branch,
          targetPath: '',
          pushMode: 'commit',
          lastSyncedSha: pulled.headSha,
          lastSyncedAt: new Date().toISOString(),
        },
      });
      onClose();
    } catch (err) {
      setImportErr(err instanceof Error ? err.message : 'GitHub repository import failed.');
    } finally {
      setImportBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Switch Projects">
      <div className="modal-card modal-card-lg">
        <div className="modal-head">
          <div className="modal-title-row">
            <FolderKanban size={18} />
            <h3>
              {state.company.name} · Projects ({state.projects.length})
            </h3>
          </div>
          <button type="button" className="icon-btn-muted" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <p className="modal-sub">
          Switch projects, import an existing <code>.zip</code> or GitHub repo, or configure per-project settings &amp; hosting.
        </p>

        {onImportFiles && (
          <div className="proj-import-bar">
            <input
              ref={zipInputRef}
              type="file"
              accept=".zip,.html,.htm,.css,.js,.mjs,.ts,.tsx,.jsx,.json,.md"
              multiple
              style={{ display: 'none' }}
              data-testid="import-zip-input"
              onChange={handleUploadArchiveOrFiles}
            />
            <button
              type="button"
              className="btn-secondary-sm"
              data-testid="import-zip-btn"
              disabled={importBusy}
              onClick={() => zipInputRef.current?.click()}
            >
              <Upload size={13} /> {importBusy ? 'Importing...' : 'Import .ZIP / Files'}
            </button>
            <button
              type="button"
              className="btn-secondary-sm"
              data-testid="import-gh-toggle-btn"
              disabled={importBusy}
              onClick={() => setShowGhImport((v) => !v)}
            >
              <GitBranch size={13} /> Import GitHub Repo
            </button>
          </div>
        )}

        {showGhImport && (
          <form className="create-repo-box" onSubmit={handleImportFromGitHub}>
            <div className="ai-key-row" style={{ flexWrap: 'wrap' }}>
              <input
                type="text"
                className="text-input"
                placeholder="owner/repo (e.g. jeremypauld3v/my-web-app)"
                value={ghRepoInput}
                onChange={(e) => setGhRepoInput(e.target.value)}
                required
              />
              <input
                type="text"
                className="text-input"
                style={{ maxWidth: 110 }}
                placeholder="main"
                value={ghBranchInput}
                onChange={(e) => setGhBranchInput(e.target.value)}
              />
              <button
                type="submit"
                className="btn-primary-sm"
                disabled={importBusy || !ghRepoInput.trim()}
              >
                {importBusy ? 'Pulling...' : 'Pull Repo'}
              </button>
            </div>
          </form>
        )}

        {importErr && (
          <div className="ai-test-banner banner-err" style={{ marginBottom: 8 }}>
            <XCircle size={14} />
            <span>{importErr}</span>
          </div>
        )}

        {state.projects.length === 0 ? (
          <p className="muted-center">No projects in this studio yet. Start or import one!</p>
        ) : (
          <div className="proj-card-list">
            {state.projects.map((p) => {
              const isSelected = p.id === activeProjectId;
              const tasks = state.tasks.filter((t) => t.projectId === p.id);
              const done = tasks.filter((t) => t.status === 'completed').length;
              const fileCount = state.workspaces?.[p.id]?.files?.length ?? 0;
              const pendingCount = state.approvals.filter(
                (a) => a.projectId === p.id && a.status === 'pending'
              ).length;

              const statusMeta =
                pendingCount > 0 || p.status === 'paused_approval'
                  ? { label: 'Needs Approval', cls: 'proj-st-approval' }
                  : p.status === 'active'
                    ? { label: 'Running', cls: 'proj-st-running' }
                    : p.status === 'completed'
                      ? { label: 'Shipped', cls: 'proj-st-completed' }
                      : { label: 'Paused', cls: 'proj-st-paused' };

              return (
                <div
                  key={p.id}
                  role="button"
                  tabIndex={0}
                  className={`proj-card-item ${isSelected ? 'active' : ''}`}
                  onClick={() => handleSelect(p.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      void handleSelect(p.id);
                    }
                  }}
                >
                  <div className="proj-card-top">
                    <div className="proj-card-title-row">
                      <span className={`proj-status-dot ${statusMeta.cls}`} />
                      <strong>{p.title}</strong>
                    </div>
                    <div className="proj-card-right">
                      <span className={`proj-status-pill ${statusMeta.cls}`}>
                        {statusMeta.label}
                      </span>
                      {onOpenProjectSettings && (
                        <button
                          type="button"
                          className="icon-btn-muted"
                          title="Set Project & GitHub"
                          aria-label={`Settings for ${p.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onClose();
                            onOpenProjectSettings(p.id);
                          }}
                        >
                          <Settings size={14} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="icon-btn-muted"
                        title="Delete project"
                        aria-label={`Delete ${p.title}`}
                        disabled={busyId === p.id}
                        onClick={(e) => void handleDelete(e, p.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  <p className="proj-card-goal">{p.goal}</p>
                  <div className="proj-card-meta">
                    <span>
                      Stages {done}/{tasks.length || 0}
                    </span>
                    <span>{fileCount} files</span>
                    {p.github?.repo && <span>🔗 {p.github.repo}</span>}
                    <span>${(p.totalCostUsd ?? 0).toFixed(4)}</span>
                    {isSelected && <span className="proj-active-badge">ACTIVE</span>}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="modal-foot">
          <button type="button" className="btn-secondary-sm" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="btn-primary-sm"
            onClick={() => {
              onStartNew();
              onClose();
            }}
          >
            <Plus size={14} /> Start New Project
          </button>
        </div>
      </div>
    </div>
  );
};
