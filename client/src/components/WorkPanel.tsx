import React, { Suspense, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileDiff,
  FileText,
  FlaskConical,
  FolderKanban,
  GitPullRequest,
  Globe,
  History,
  Inbox,
  Kanban,
  Maximize2,
  Play,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  Square,
  Terminal,
  Trash2,
  UserPlus,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CompanyStateSnapshot,
  ExecutionTargetUpdate,
  IntegrationProvider,
  IntegrationUpdateInput,
  LiveStreamStatus,
  ProjectArtifact,
} from '../../../shared/types';
import { ConnectPanel } from './ConnectPanel';
import { LiveStreamBanner } from './LiveStreamBanner';
import { getSavedServerUrl, type RuntimeConnectionMode } from '../api';

const LazyMarkdownView = React.lazy(() =>
  import('./MarkdownView').then((m) => ({ default: m.MarkdownView }))
);

export type PanelTab = 'inbox' | 'studio' | 'sprint' | 'connect';

interface WorkPanelProps {
  state: CompanyStateSnapshot;
  liveStream?: LiveStreamStatus | null;
  runtimeMode: RuntimeConnectionMode;
  serverUrl: string;
  onChangeServerUrl: (url: string) => Promise<{ ok: boolean; message: string }>;
  activeTab: PanelTab;
  onChangeTab: (tab: PanelTab) => void;
  fullscreenPreview?: boolean;
  onChangeFullscreenPreview?: (open: boolean) => void;
  onSelectProject: (projectId: string) => Promise<void>;
  onOpenProjects: () => void;
  onOpenProjectSettings?: (projectId: string) => void;
  onRestoreVersion?: (projectId: string, artifactId: string) => Promise<void>;
  onPublishPages?: (projectId: string) => Promise<void>;
  onRetryProject?: (projectId: string) => Promise<void>;
  onCancelProject?: (projectId: string) => Promise<void>;
  onAutoFixPreviewErrors?: (projectId: string, errors: string[]) => Promise<void>;
  onResolveApproval: (id: string, decision: 'approve' | 'revise', note?: string) => Promise<void>;
  onSaveWorkspaceFile: (projectId: string, path: string, content: string) => Promise<void>;
  onRunWorkspaceTests: (projectId: string) => Promise<void>;
  onPushGitHubPR: (projectId: string) => Promise<void>;
  onSyncPmTools: (projectId: string) => Promise<void>;
  onOpenAiSettings: () => void;
  onTestAi: () => Promise<{ ok: boolean; message: string }>;
  onUpdateExecution: (patch: ExecutionTargetUpdate) => Promise<void>;
  onTestExecution: () => Promise<void>;
  onUpdateIntegration: (provider: IntegrationProvider, patch: IntegrationUpdateInput) => Promise<void>;
  onTestIntegration: (provider: IntegrationProvider) => Promise<string>;
  onAddPlaybookRule: (rule: string) => Promise<void>;
  onDeletePlaybookRule: (id: string) => Promise<void>;
  onSelectAgent: (agentId: string) => void;
  onOpenHire: () => void;
  storageStats?: {
    blueprintCount: number;
    projectCount: number;
    fileCount: number;
    storageEngine: string;
  };
  onExportBackup?: () => Promise<void>;
  onImportBackup?: (file: File) => Promise<void>;
}

export const WorkPanel: React.FC<WorkPanelProps> = ({
  state,
  liveStream,
  runtimeMode,
  serverUrl,
  onChangeServerUrl,
  activeTab,
  onChangeTab,
  fullscreenPreview: controlledFs,
  onChangeFullscreenPreview,
  onSelectProject,
  onOpenProjects,
  onOpenProjectSettings,
  onRestoreVersion,
  onPublishPages,
  onRetryProject,
  onCancelProject,
  onAutoFixPreviewErrors,
  onResolveApproval,
  onSaveWorkspaceFile,
  onRunWorkspaceTests,
  onPushGitHubPR,
  onSyncPmTools,
  onOpenAiSettings,
  onTestAi,
  onUpdateExecution,
  onTestExecution,
  onUpdateIntegration,
  onTestIntegration,
  onAddPlaybookRule,
  onDeletePlaybookRule,
  onSelectAgent,
  onOpenHire,
  storageStats,
  onExportBackup,
  onImportBackup,
}) => {
  const [inboxMode, setInboxMode] = useState<'approvals' | 'activity'>('approvals');
  const [studioSub, setStudioSub] = useState<'preview' | 'editor' | 'diffs' | 'terminal' | 'docs'>('preview');
  const [sprintSub, setSprintSub] = useState<'board' | 'team' | 'playbook'>('board');
  const [localFs, setLocalFs] = useState(false);
  const fullscreenPreview = controlledFs ?? localFs;
  const setFullscreenPreview = (open: boolean) => {
    setLocalFs(open);
    onChangeFullscreenPreview?.(open);
  };
  const [docRawMode, setDocRawMode] = useState(false);
  const [copiedDoc, setCopiedDoc] = useState(false);

  const [previewErrors, setPreviewErrors] = useState<string[]>([]);
  const [showErrorConsole, setShowErrorConsole] = useState(false);
  const [autoFixingPreview, setAutoFixingPreview] = useState(false);
  const previewIframeRef = useRef<HTMLIFrameElement | null>(null);
  const fsIframeRef = useRef<HTMLIFrameElement | null>(null);

  const [revisionNotes, setRevisionNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null);
  const [selectedFilePath, setSelectedFilePath] = useState<string>('');
  const [draftContent, setDraftContent] = useState<string>('');
  const [isDirty, setIsDirty] = useState(false);
  const [savingFile, setSavingFile] = useState(false);
  const [runningTests, setRunningTests] = useState(false);
  const [pushingPr, setPushingPr] = useState(false);
  const [publishingPages, setPublishingPages] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [syncingPm, setSyncingPm] = useState(false);
  const [newRule, setNewRule] = useState('');

  const activeProject =
    state.projects.find((p) => p.id === state.activeProjectId) ?? state.projects[0] ?? null;
  const workspace = activeProject ? state.workspaces?.[activeProject.id] ?? null : null;
  const workspaceFiles = workspace?.files ?? [];
  const workspaceDiffs = workspace?.diffs ?? [];
  const previewHtml =
    workspace?.previewHtml ??
    state.artifacts.find((a) => (!activeProject || a.projectId === activeProject.id) && a.previewHtml)
      ?.previewHtml ??
    null;

  const projectTasks = activeProject
    ? state.tasks
        .filter((t) => t.projectId === activeProject.id)
        .sort((a, b) => a.stageIndex - b.stageIndex)
    : [];
  const activeRunningTask = projectTasks.find((t) => t.status === 'in_progress') ?? null;
  const activeRunningAgent = activeRunningTask
    ? state.agents.find((a) => a.id === activeRunningTask.assigneeId) ?? null
    : null;
  const projectArtifacts = activeProject
    ? state.artifacts.filter((a) => a.projectId === activeProject.id)
    : state.artifacts;
  const projectTerminalLogs = activeProject
    ? (state.terminalLogs ?? []).filter((l) => l.projectId === activeProject.id)
    : state.terminalLogs ?? [];

  const pendingApprovals = state.approvals.filter((a) => a.status === 'pending');
  const currentArtifact: ProjectArtifact | null =
    projectArtifacts.find((a) => a.id === selectedArtifactId) ?? projectArtifacts[0] ?? null;

  useEffect(() => {
    setIsDirty(false);
    setSelectedArtifactId(null);
    setFullscreenPreview(false);
  }, [activeProject?.id]);

  // Clear captured runtime errors whenever preview HTML reloads or project switches
  useEffect(() => {
    setPreviewErrors([]);
    setShowErrorConsole(false);
  }, [activeProject?.id, previewHtml]);

  // Listen for runtime errors reported by the sandboxed preview iframe bridge
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { type?: string; message?: string; line?: number; source?: string } | null;
      if (!d || d.type !== 'tac-preview-error' || !d.message) return;
      const fromPreview =
        e.source === previewIframeRef.current?.contentWindow ||
        e.source === fsIframeRef.current?.contentWindow;
      if (!fromPreview) return;
      const loc = d.line && d.line > 0 ? ` (line ${d.line})` : '';
      const formatted = `${String(d.message).trim()}${loc}`;
      setPreviewErrors((prev) => {
        if (prev.includes(formatted)) return prev;
        return [...prev, formatted].slice(0, 8);
      });
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (!workspaceFiles.length) {
      setSelectedFilePath('');
      setDraftContent('');
      setIsDirty(false);
      return;
    }
    const current = workspaceFiles.find((f) => f.path === selectedFilePath) ?? workspaceFiles[0];
    if (current.path !== selectedFilePath) {
      setSelectedFilePath(current.path);
      setDraftContent(current.content);
      setIsDirty(false);
    } else if (!isDirty && current.content !== draftContent) {
      setDraftContent(current.content);
    }
  }, [activeProject?.id, workspaceFiles, selectedFilePath, isDirty, draftContent]);

  const handleSelectFile = (path: string) => {
    const file = workspaceFiles.find((f) => f.path === path);
    if (!file) return;
    setSelectedFilePath(file.path);
    setDraftContent(file.content);
    setIsDirty(false);
  };

  const handleSaveFile = async (alsoRunTests = false) => {
    if (!activeProject || !selectedFilePath) return;
    setSavingFile(true);
    try {
      await onSaveWorkspaceFile(activeProject.id, selectedFilePath, draftContent);
      setIsDirty(false);
      if (alsoRunTests) {
        setRunningTests(true);
        await onRunWorkspaceTests(activeProject.id);
      }
    } finally {
      setSavingFile(false);
      setRunningTests(false);
    }
  };

  const handleRunTestsOnly = async () => {
    if (!activeProject || runningTests) return;
    setRunningTests(true);
    try {
      await onRunWorkspaceTests(activeProject.id);
    } finally {
      setRunningTests(false);
    }
  };

  const handlePushPr = async () => {
    if (!activeProject || pushingPr) return;
    setPushingPr(true);
    try {
      await onPushGitHubPR(activeProject.id);
    } finally {
      setPushingPr(false);
    }
  };

  const handleSyncPm = async () => {
    if (!activeProject || syncingPm) return;
    setSyncingPm(true);
    try {
      await onSyncPmTools(activeProject.id);
    } finally {
      setSyncingPm(false);
    }
  };

  const handleDecision = async (id: string, decision: 'approve' | 'revise') => {
    setBusyId(id);
    try {
      await onResolveApproval(id, decision, revisionNotes[id]);
      setRevisionNotes((prev) => ({ ...prev, [id]: '' }));
    } finally {
      setBusyId(null);
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRule.trim()) return;
    await onAddPlaybookRule(newRule.trim());
    setNewRule('');
  };

  const getAgentName = (id: string) => state.agents.find((a) => a.id === id)?.name ?? 'Teammate';

  return (
    <section className="work-panel" aria-label="Pocket CEO Workspace">
      {/* DECLUTTERED 4-TAB NAVIGATION */}
      <nav className="panel-tabs panel-tabs-4" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'inbox'}
          className={`panel-tab ${activeTab === 'inbox' ? 'active' : ''}`}
          onClick={() => onChangeTab('inbox')}
        >
          <Inbox size={15} />
          <span>Inbox</span>
          {pendingApprovals.length > 0 && (
            <span className="tab-badge">{pendingApprovals.length}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'studio'}
          className={`panel-tab ${activeTab === 'studio' ? 'active' : ''}`}
          onClick={() => onChangeTab('studio')}
        >
          <Code2 size={15} />
          <span>Studio</span>
          {workspace?.lastTestRun && (
            <span className={`qa-dot ${workspace.lastTestRun.passed ? 'qa-pass' : 'qa-fail'}`} />
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'sprint'}
          className={`panel-tab ${activeTab === 'sprint' ? 'active' : ''}`}
          onClick={() => onChangeTab('sprint')}
        >
          <Kanban size={15} />
          <span>Sprint</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'connect'}
          className={`panel-tab ${activeTab === 'connect' ? 'active' : ''}`}
          onClick={() => onChangeTab('connect')}
        >
          <Plug size={15} />
          <span>Connect</span>
        </button>
      </nav>

      <div className="panel-body">
        {/* ==================== 1. INBOX TAB (APPROVALS + FEED) ==================== */}
        {activeTab === 'inbox' && (
          <div className="tab-pane">
            <div className="segmented-2">
              <button
                type="button"
                className={`seg-btn ${inboxMode === 'approvals' ? 'active' : ''}`}
                onClick={() => setInboxMode('approvals')}
              >
                Boss Decisions ({pendingApprovals.length})
              </button>
              <button
                type="button"
                className={`seg-btn ${inboxMode === 'activity' ? 'active' : ''}`}
                onClick={() => setInboxMode('activity')}
              >
                Live Activity ({state.activity.length})
              </button>
            </div>

            {inboxMode === 'approvals' ? (
              pendingApprovals.length === 0 ? (
                <div className="empty-state">
                  <CheckCircle2 size={28} className="empty-icon" />
                  <h3>Inbox Clear, Boss</h3>
                  <p>
                    Give your team a goal in the Command Bar below. They will design, write
                    multi-file code, run QA tests, and walk to the CEO Corner when they need your
                    sign-off.
                  </p>
                </div>
              ) : (
                <div className="approval-list">
                  {pendingApprovals.map((appr) => {
                    const linkedArt = state.artifacts.find((a) => a.id === appr.artifactId);
                    const apprProject = state.projects.find((p) => p.id === appr.projectId);
                    const apprWorkspace = state.workspaces?.[appr.projectId] ?? null;
                    const apprHasPreview = Boolean(
                      apprWorkspace?.previewHtml || linkedArt?.previewHtml
                    );
                    return (
                      <article key={appr.id} className="approval-card">
                        <div className="approval-meta">
                          <span className={`pill pill-${appr.type}`}>
                            {appr.type.replace('_', ' ')}
                          </span>
                          {apprProject && (
                            <span className="appr-proj-tag" title={apprProject.title}>
                              {apprProject.title}
                            </span>
                          )}
                          <button
                            type="button"
                            className="link-inline"
                            onClick={() => onSelectAgent(appr.agentId)}
                          >
                            From {getAgentName(appr.agentId)}
                          </button>
                        </div>
                        <h4>{appr.title}</h4>
                        <Suspense fallback={<p className="approval-summary">{appr.summary}</p>}>
                          <LazyMarkdownView
                            content={appr.summary}
                            variant="compact"
                            className="approval-summary"
                          />
                        </Suspense>
                        <div className="approval-links">
                          {linkedArt && (
                            <button
                              type="button"
                              className="btn-ghost-sm"
                              onClick={async () => {
                                if (appr.projectId !== activeProject?.id) {
                                  await onSelectProject(appr.projectId);
                                }
                                setSelectedArtifactId(linkedArt.id);
                                setStudioSub(apprHasPreview ? 'preview' : 'docs');
                                onChangeTab('studio');
                              }}
                            >
                              <ExternalLink size={14} /> Open in Studio (v{linkedArt.version})
                            </button>
                          )}
                          {apprWorkspace?.lastTestRun && (
                            <button
                              type="button"
                              className="btn-ghost-sm"
                              onClick={async () => {
                                if (appr.projectId !== activeProject?.id) {
                                  await onSelectProject(appr.projectId);
                                }
                                setStudioSub('terminal');
                                onChangeTab('studio');
                              }}
                            >
                              <Terminal size={14} /> QA:{' '}
                              {apprWorkspace.lastTestRun.passed
                                ? `${apprWorkspace.lastTestRun.passedChecks}/${apprWorkspace.lastTestRun.totalChecks} Passed`
                                : `${apprWorkspace.lastTestRun.failedChecks} Failed`}
                            </button>
                          )}
                        </div>
                        <textarea
                          className="input-note"
                          rows={2}
                          placeholder="Optional Boss feedback (saved automatically to Company Playbook on Revise)..."
                          value={revisionNotes[appr.id] ?? ''}
                          onChange={(e) =>
                            setRevisionNotes((prev) => ({ ...prev, [appr.id]: e.target.value }))
                          }
                        />
                        <div className="approval-actions">
                          <button
                            type="button"
                            className="btn-approve"
                            disabled={busyId === appr.id}
                            onClick={() => handleDecision(appr.id, 'approve')}
                          >
                            <Check size={16} /> Approve
                          </button>
                          <button
                            type="button"
                            className="btn-revise"
                            disabled={busyId === appr.id}
                            onClick={() => handleDecision(appr.id, 'revise')}
                          >
                            <RotateCcw size={15} /> Revise
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )
            ) : (
              <ul className="feed-list">
                {state.activity.map((evt) => (
                  <li key={evt.id} className={`feed-item feed-${evt.type}`}>
                    <div className="feed-top">
                      <strong>{evt.agentName}</strong>
                      <time>
                        {new Date(evt.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </time>
                    </div>
                    <p>{evt.message}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* ==================== 2. STUDIO TAB (IDE + PREVIEW + DIFFS + TERMINAL + PR) ==================== */}
        {activeTab === 'studio' && (
          <div className="tab-pane vault-pane">
            {activeProject && (
              <>
                <div className="vault-header">
                  <div className="vault-title-block">
                    <span className="eyebrow">
                      {activeProject.github?.repo
                        ? `GITHUB · ${activeProject.github.repo}@${activeProject.github.branch}`
                        : runtimeMode === 'standalone'
                          ? 'ON-DEVICE WORKSPACE'
                          : state.executionTarget.mode === 'ssh'
                            ? 'SSH REMOTE WORKSPACE'
                            : 'LOCAL SERVER WORKSPACE'}
                    </span>
                    <button
                      type="button"
                      className="vault-title-btn"
                      onClick={onOpenProjects}
                      title="Switch or manage projects"
                    >
                      <h3 className="vault-title">{activeProject.title}</h3>
                      <ChevronDown size={15} style={{ flexShrink: 0, opacity: 0.75 }} />
                    </button>
                  </div>
                  <div className="vault-header-actions">
                    {workspace?.lastTestRun && (
                      <button
                        type="button"
                        className={`qa-pill ${workspace.lastTestRun.passed ? 'qa-pill-pass' : 'qa-pill-fail'}`}
                        onClick={() => setStudioSub('terminal')}
                      >
                        {workspace.lastTestRun.passed ? (
                          <CheckCircle2 size={13} />
                        ) : (
                          <XCircle size={13} />
                        )}
                        <span>
                          {workspace.lastTestRun.passedChecks}/{workspace.lastTestRun.totalChecks}
                        </span>
                      </button>
                    )}

                    {onOpenProjectSettings && (
                      <button
                        type="button"
                        className="btn-secondary-sm"
                        data-testid="studio-project-settings-btn"
                        onClick={() => onOpenProjectSettings(activeProject.id)}
                        title="Rename project, set tech stack rules, or bind GitHub repo"
                      >
                        <Settings size={13} /> Set
                      </button>
                    )}

                    {onRestoreVersion &&
                      projectArtifacts.some((a) => a.type === 'code-bundle' && a.files?.length) && (
                        <button
                          type="button"
                          className="btn-secondary-sm"
                          data-testid="studio-history-btn"
                          onClick={() => setShowHistory((v) => !v)}
                          title="View version snapshots & roll back"
                        >
                          <History size={13} /> v
                          {
                            projectArtifacts.filter(
                              (a) => a.type === 'code-bundle' && a.files?.length
                            ).length
                          }
                        </button>
                      )}

                    {workspaceFiles.length > 0 && (
                      <button
                        type="button"
                        className="btn-secondary-sm"
                        data-testid="studio-github-push-btn"
                        disabled={pushingPr}
                        onClick={() => {
                          if (!activeProject.github?.repo && onOpenProjectSettings) {
                            onOpenProjectSettings(activeProject.id);
                            return;
                          }
                          void handlePushPr();
                        }}
                        title={
                          activeProject.github?.repo
                            ? `${activeProject.github.pushMode === 'pr' ? 'Open Pull Request' : 'Direct Commit'} to ${activeProject.github.repo}`
                            : 'Bind a GitHub repository to push code'
                        }
                      >
                        <GitPullRequest size={14} />{' '}
                        {pushingPr
                          ? 'Syncing...'
                          : !activeProject.github?.repo
                            ? 'GitHub'
                            : activeProject.github.pushMode === 'pr'
                              ? 'Open PR'
                              : 'Commit'}
                      </button>
                    )}

                    {activeProject.github?.livePagesUrl ? (
                      <a
                        href={activeProject.github.livePagesUrl}
                        target="_blank"
                        rel="noreferrer"
                        data-testid="studio-live-site-link"
                        className="btn-primary-sm"
                        style={{ textDecoration: 'none' }}
                        title="Open hosted GitHub Pages live site"
                      >
                        <Globe size={13} /> Live Site
                      </a>
                    ) : (
                      activeProject.github?.repo &&
                      workspaceFiles.length > 0 &&
                      onPublishPages && (
                        <button
                          type="button"
                          className="btn-secondary-sm"
                          data-testid="studio-publish-pages-btn"
                          disabled={publishingPages}
                          onClick={async () => {
                            setPublishingPages(true);
                            try {
                              await onPublishPages(activeProject.id);
                            } finally {
                              setPublishingPages(false);
                            }
                          }}
                          title="Enable GitHub Pages live URL for this repo"
                        >
                          <Globe size={13} /> {publishingPages ? 'Publishing...' : 'Pages'}
                        </button>
                      )
                    )}

                    {(workspaceFiles.length > 0 || projectArtifacts.length > 0) && (
                      <button
                        type="button"
                        className="btn-secondary-sm"
                        onClick={async () => {
                          if (runtimeMode === 'server') {
                            const base = getSavedServerUrl();
                            window.open(`${base}/api/projects/${activeProject.id}/zip`, '_blank');
                            return;
                          }
                          const { default: JSZip } = await import('jszip');
                          const zip = new JSZip();
                          for (const f of workspaceFiles) {
                            zip.file(f.path, f.content);
                          }
                          for (const art of projectArtifacts) {
                            const slug = art.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32);
                            zip.file(`docs/${slug}-v${art.version}.md`, art.content);
                          }
                          const blob = await zip.generateAsync({ type: 'blob' });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `${activeProject.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'tac-project'}.zip`;
                          a.click();
                          window.setTimeout(() => URL.revokeObjectURL(url), 1500);
                        }}
                      >
                        <Download size={14} /> ZIP
                      </button>
                    )}
                  </div>
                </div>

                {showHistory && onRestoreVersion && (
                  <div className="version-history-drawer" data-testid="version-history-drawer">
                    <div className="version-history-head">
                      <span>VERSION SNAPSHOTS (NON-DESTRUCTIVE ROLLBACK)</span>
                      <button
                        type="button"
                        className="icon-btn-muted"
                        onClick={() => setShowHistory(false)}
                      >
                        <X size={14} />
                      </button>
                    </div>
                    <div className="version-history-list">
                      {projectArtifacts
                        .filter((a) => a.type === 'code-bundle' && a.files?.length)
                        .map((art) => (
                          <div key={art.id} className="version-history-row">
                            <div className="version-history-info">
                              <strong>
                                v{art.version} · {art.title}
                              </strong>
                              <small>
                                {art.files?.length ?? 0} files ·{' '}
                                {new Date(art.createdAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </small>
                            </div>
                            <button
                              type="button"
                              className="btn-secondary-sm"
                              data-testid={`restore-ver-${art.version}`}
                              disabled={restoringId === art.id}
                              onClick={async () => {
                                setRestoringId(art.id);
                                setIsDirty(false);
                                try {
                                  await onRestoreVersion(activeProject.id, art.id);
                                  setShowHistory(false);
                                } finally {
                                  setRestoringId(null);
                                }
                              }}
                            >
                              <RotateCcw size={12} />{' '}
                              {restoringId === art.id ? 'Restoring...' : `Restore v${art.version}`}
                            </button>
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {activeProject && activeRunningTask && (
              <LiveStreamBanner
                agentName={activeRunningAgent?.name ?? 'Team'}
                speechOrTitle={activeRunningAgent?.speech || activeRunningTask.title}
                stream={liveStream}
                onStop={
                  onCancelProject ? () => void onCancelProject(activeProject.id) : undefined
                }
              />
            )}

            {workspaceFiles.length === 0 && projectArtifacts.length === 0 ? (
              <div className="empty-state">
                <Code2 size={28} className="empty-icon" />
                <h3>Studio IDE is Ready</h3>
                <p>
                  Launch a project to get a live multi-file codebase (`index.html`, `styles.css`,
                  `core.mjs`, `app.js`, `tests/app.test.mjs`), Live Preview, Code Editor, Diffs, and
                  GitHub PR push.
                </p>
              </div>
            ) : (
              <div className="artifact-viewer">
                <div className="viewer-toolbar">
                  <div className="subview-switch">
                    <button
                      type="button"
                      className={`sub-btn ${studioSub === 'preview' ? 'active' : ''}`}
                      onClick={() => setStudioSub('preview')}
                    >
                      <Play size={13} /> Preview
                    </button>
                    <button
                      type="button"
                      className={`sub-btn ${studioSub === 'editor' ? 'active' : ''}`}
                      onClick={() => setStudioSub('editor')}
                    >
                      <Code2 size={13} /> Editor ({workspaceFiles.length})
                    </button>
                    <button
                      type="button"
                      className={`sub-btn ${studioSub === 'diffs' ? 'active' : ''}`}
                      onClick={() => setStudioSub('diffs')}
                    >
                      <FileDiff size={13} /> Diffs ({workspaceDiffs.length})
                    </button>
                    <button
                      type="button"
                      className={`sub-btn ${studioSub === 'terminal' ? 'active' : ''}`}
                      onClick={() => setStudioSub('terminal')}
                    >
                      <Terminal size={13} /> QA
                    </button>
                    <button
                      type="button"
                      className={`sub-btn ${studioSub === 'docs' ? 'active' : ''}`}
                      onClick={() => setStudioSub('docs')}
                    >
                      <FileText size={13} /> Docs
                    </button>
                  </div>
                </div>

                {studioSub === 'preview' &&
                  (previewHtml ? (
                    <div className="preview-frame-wrap">
                      <div className="preview-bar">
                        <span className="eyebrow">LIVE SANDBOX PREVIEW</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          {previewErrors.length > 0 && (
                            <button
                              type="button"
                              className="preview-err-pill"
                              data-testid="preview-error-pill"
                              onClick={() => setShowErrorConsole((v) => !v)}
                            >
                              <AlertTriangle size={12} />
                              <span>
                                {previewErrors.length}{' '}
                                {previewErrors.length === 1 ? 'Error' : 'Errors'}
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn-secondary-sm"
                            style={{ padding: '4px 9px', fontSize: '0.72rem' }}
                            onClick={() => setFullscreenPreview(true)}
                          >
                            <Maximize2 size={12} /> Fullscreen
                          </button>
                        </div>
                      </div>
                      {previewErrors.length > 0 && showErrorConsole && (
                        <div className="preview-error-drawer" data-testid="preview-error-drawer">
                          <div className="preview-error-head">
                            <span>Runtime Errors Captured in Preview</span>
                            {activeProject && onAutoFixPreviewErrors && (
                              <button
                                type="button"
                                className="btn-primary-sm"
                                data-testid="autofix-preview-btn"
                                style={{ padding: '4px 10px', fontSize: '0.72rem' }}
                                disabled={autoFixingPreview || Boolean(activeRunningTask)}
                                onClick={async () => {
                                  setAutoFixingPreview(true);
                                  try {
                                    await onAutoFixPreviewErrors(activeProject.id, previewErrors);
                                  } finally {
                                    setAutoFixingPreview(false);
                                  }
                                }}
                              >
                                <Wrench size={12} />{' '}
                                {autoFixingPreview ? 'Sending to Dev...' : 'Auto-Fix with Dev'}
                              </button>
                            )}
                          </div>
                          <ul className="preview-error-list">
                            {previewErrors.map((err, i) => (
                              <li key={i}>{err}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <iframe
                        ref={previewIframeRef}
                        key={`${activeProject?.id ?? 'none'}-${previewHtml.length}`}
                        title="Workspace Live App Preview"
                        srcDoc={previewHtml}
                        sandbox="allow-scripts"
                        className="preview-iframe"
                      />
                    </div>
                  ) : (
                    <div className="studio-placeholder">
                      Approve the Plan in Inbox so Dev can write the multi-file codebase!
                    </div>
                  ))}

                {studioSub === 'editor' &&
                  (workspaceFiles.length > 0 ? (
                    <div className="code-explorer">
                      <div className="file-tabs">
                        {workspaceFiles.map((f) => (
                          <button
                            key={f.path}
                            type="button"
                            className={`file-tab ${selectedFilePath === f.path ? 'active' : ''}`}
                            onClick={() => handleSelectFile(f.path)}
                          >
                            {f.path}
                          </button>
                        ))}
                      </div>
                      <div className="editor-actions-bar">
                        <span className="editor-path">
                          {selectedFilePath}
                          {isDirty ? ' · Unsaved' : ' · Synced'}
                        </span>
                        <div className="editor-btns">
                          <button
                            type="button"
                            className="btn-secondary-sm"
                            disabled={savingFile || !isDirty}
                            onClick={() => handleSaveFile(false)}
                          >
                            <Save size={13} /> Save
                          </button>
                          <button
                            type="button"
                            className="btn-primary-sm"
                            disabled={savingFile || runningTests}
                            onClick={() => handleSaveFile(true)}
                          >
                            <FlaskConical size={13} /> {runningTests ? 'Testing...' : 'Save & QA'}
                          </button>
                        </div>
                      </div>
                      <textarea
                        aria-label={`Edit ${selectedFilePath}`}
                        className="code-editor-area"
                        spellCheck={false}
                        value={draftContent}
                        onChange={(e) => {
                          setDraftContent(e.target.value);
                          setIsDirty(true);
                        }}
                      />
                    </div>
                  ) : (
                    <div className="studio-placeholder">
                      Files appear here as soon as Dev writes to the workspace.
                    </div>
                  ))}

                {studioSub === 'diffs' &&
                  (workspaceDiffs.length > 0 ? (
                    <div className="diff-stream">
                      {workspaceDiffs.map((diff, idx) => (
                        <div key={`${diff.path}-${idx}`} className="diff-card">
                          <div className="diff-head">
                            <strong>{diff.path}</strong>
                            <span className="diff-meta">
                              by {diff.author} · <em className="d-add">+{diff.added}</em>{' '}
                              <em className="d-del">-{diff.removed}</em>
                            </span>
                          </div>
                          <div className="diff-lines">
                            {diff.lines.map((line, lIdx) => (
                              <div key={lIdx} className={`diff-line diff-${line.type}`}>
                                <span className="diff-gutter">
                                  {line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' '}
                                </span>
                                <span>{line.text}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="studio-placeholder">No diffs recorded yet.</div>
                  ))}

                {studioSub === 'terminal' && (
                  <div className="studio-terminal-pane">
                    <div className="terminal-topbar-inline">
                      <span className="terminal-status-line">
                        {workspace?.lastTestRun ? (
                          workspace.lastTestRun.passed ? (
                            <span className="term-pass-txt">
                              PASS · {workspace.lastTestRun.passedChecks}/
                              {workspace.lastTestRun.totalChecks} green
                            </span>
                          ) : (
                            <span className="term-fail-txt">
                              FAIL · {workspace.lastTestRun.failedChecks} failed
                            </span>
                          )
                        ) : (
                          'Runner Idle'
                        )}
                      </span>
                      {activeProject && workspaceFiles.length > 0 && (
                        <button
                          type="button"
                          className="btn-primary-sm"
                          disabled={runningTests}
                          onClick={handleRunTestsOnly}
                        >
                          <FlaskConical size={13} /> {runningTests ? 'Running...' : 'Run QA Suite'}
                        </button>
                      )}
                    </div>
                    <div className="terminal-console">
                      {projectTerminalLogs.length === 0 ? (
                        <div className="studio-placeholder">
                          Workspace writes, syntax checks, and unit tests stream here.
                        </div>
                      ) : (
                        projectTerminalLogs.map((log) => (
                          <div key={log.id} className={`term-entry term-${log.status}`}>
                            <div className="term-cmd-row">
                              <span className="term-agent">[{log.agentName}]</span>
                              <code className="term-cmd">$ {log.command}</code>
                              <span className={`term-badge badge-${log.status}`}>
                                {log.status.toUpperCase()}
                                {typeof log.durationMs === 'number' ? ` · ${log.durationMs}ms` : ''}
                              </span>
                            </div>
                            <pre className="term-output">{log.output}</pre>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {studioSub === 'docs' && (
                  <div className="docs-view">
                    <div className="artifact-chips docs-chips">
                      {projectArtifacts.map((art) => (
                        <button
                          key={art.id}
                          type="button"
                          className={`artifact-chip ${currentArtifact?.id === art.id ? 'active' : ''}`}
                          onClick={() => setSelectedArtifactId(art.id)}
                        >
                          <span>{art.title}</span>
                          <small>v{art.version}</small>
                        </button>
                      ))}
                    </div>
                    {currentArtifact && (
                      <>
                        <div className="docs-toolbar">
                          <span className="eyebrow">MARKDOWN DOC · V{currentArtifact.version}</span>
                          <div className="docs-toolbar-actions">
                            <div className="cmd-mode-switch" role="group" aria-label="Document View Mode">
                              <button
                                type="button"
                                className={`cmd-mode-btn ${!docRawMode ? 'active' : ''}`}
                                onClick={() => setDocRawMode(false)}
                              >
                                Rendered
                              </button>
                              <button
                                type="button"
                                className={`cmd-mode-btn ${docRawMode ? 'active' : ''}`}
                                onClick={() => setDocRawMode(true)}
                              >
                                Raw
                              </button>
                            </div>
                            <button
                              type="button"
                              className="btn-secondary-sm"
                              style={{ padding: '4px 8px', fontSize: '0.7rem' }}
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(currentArtifact.content);
                                  setCopiedDoc(true);
                                  window.setTimeout(() => setCopiedDoc(false), 1600);
                                } catch {
                                  // ignore
                                }
                              }}
                            >
                              {copiedDoc ? <Check size={12} /> : <Copy size={12} />}
                              <span>{copiedDoc ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>
                        </div>
                        {docRawMode ? (
                          <pre className="doc-viewer doc-raw-viewer">{currentArtifact.content}</pre>
                        ) : (
                          <div className="doc-viewer doc-md-viewer">
                            <Suspense
                              fallback={
                                <pre className="doc-raw-viewer">{currentArtifact.content}</pre>
                              }
                            >
                              <LazyMarkdownView content={currentArtifact.content} variant="doc" />
                            </Suspense>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ==================== 3. SPRINT TAB (BOARD + TEAM + PLAYBOOK) ==================== */}
        {activeTab === 'sprint' && (
          <div className="tab-pane">
            <div className="segmented-3">
              <button
                type="button"
                className={`seg-btn ${sprintSub === 'board' ? 'active' : ''}`}
                onClick={() => setSprintSub('board')}
              >
                Board
              </button>
              <button
                type="button"
                className={`seg-btn ${sprintSub === 'team' ? 'active' : ''}`}
                onClick={() => setSprintSub('team')}
              >
                Team ({state.agents.length})
              </button>
              <button
                type="button"
                className={`seg-btn ${sprintSub === 'playbook' ? 'active' : ''}`}
                onClick={() => setSprintSub('playbook')}
              >
                Playbook ({state.playbook.length})
              </button>
            </div>

            {sprintSub === 'board' && (
              <>
                {activeProject && projectTasks.length > 0 && (
                  <div className="sprint-sync-bar">
                    <button
                      type="button"
                      className="btn-secondary-sm"
                      onClick={onOpenProjects}
                      style={{ padding: '5px 9px', fontSize: '0.72rem' }}
                    >
                      <FolderKanban size={13} /> {activeProject.title.slice(0, 18)} (
                      {projectTasks.filter((t) => t.status === 'completed').length}/
                      {projectTasks.length})
                      <ChevronDown size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn-secondary-sm"
                      disabled={syncingPm}
                      onClick={handleSyncPm}
                    >
                      <RefreshCw size={13} /> {syncingPm ? 'Syncing...' : 'Sync PM'}
                    </button>
                  </div>
                )}
                {projectTasks.length === 0 ? (
                  <div className="empty-state">
                    <Kanban size={26} className="empty-icon" />
                    <h3>No Active Sprint</h3>
                    <p>Command your team below to spawn a structured multi-stage sprint.</p>
                  </div>
                ) : (
                  <div className="kanban-list">
                    {projectTasks.map((task) => {
                      const agent = state.agents.find((a) => a.id === task.assigneeId);
                      return (
                        <div key={task.id} className={`kanban-row status-${task.status}`}>
                          <div className="kanban-stage">0{task.stageIndex + 1}</div>
                          <div className="kanban-info">
                            <h4>{task.title}</h4>
                            <p>{task.description}</p>
                            <div className="kanban-footer">
                              <button
                                type="button"
                                className="link-inline"
                                onClick={() => agent && onSelectAgent(agent.id)}
                              >
                                {agent?.name ?? 'Unassigned'} · {agent?.role}
                              </button>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                {task.status === 'needs_boss_input' && activeProject && onRetryProject && (
                                  <button
                                    type="button"
                                    className="btn-primary-sm"
                                    style={{ padding: '4px 9px', fontSize: '0.7rem' }}
                                    onClick={() => void onRetryProject(activeProject.id)}
                                  >
                                    <RotateCcw size={12} /> Retry
                                  </button>
                                )}
                                {task.status === 'in_progress' && activeProject && onCancelProject && (
                                  <button
                                    type="button"
                                    className="btn-secondary-sm"
                                    style={{ padding: '4px 9px', fontSize: '0.7rem' }}
                                    onClick={() => void onCancelProject(activeProject.id)}
                                  >
                                    <Square size={11} /> Stop
                                  </button>
                                )}
                                <span className={`status-tag tag-${task.status}`}>
                                  {task.status.replace(/_/g, ' ')}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {sprintSub === 'team' && (
              <div className="team-tab-list">
                <div className="sprint-sync-bar">
                  <span className="eyebrow">{state.agents.length}/6 DESKS FILLED</span>
                  <button type="button" className="btn-primary-sm" onClick={onOpenHire}>
                    <UserPlus size={14} /> Hire AI Bot
                  </button>
                </div>
                {state.agents.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className="team-row-card"
                    onClick={() => onSelectAgent(a.id)}
                  >
                    <span
                      className="avatar-dot"
                      style={{ background: a.avatar.shirt, borderColor: a.avatar.accent }}
                    />
                    <div className="team-row-info">
                      <strong>{a.name}</strong>
                      <span>
                        {a.role} · {a.modelTier.toUpperCase()}
                      </span>
                    </div>
                    <span className="status-tag">{a.status.replace('_', ' ')}</span>
                  </button>
                ))}
              </div>
            )}

            {sprintSub === 'playbook' && (
              <>
                <p className="playbook-intro">
                  <BookOpen size={13} /> Every revision note you give is saved here automatically so
                  the whole team gets smarter on future projects.
                </p>
                <form className="playbook-form" onSubmit={handleAddRule}>
                  <input
                    type="text"
                    className="text-input"
                    placeholder="Add a company rule..."
                    value={newRule}
                    onChange={(e) => setNewRule(e.target.value)}
                  />
                  <button type="submit" className="btn-primary-sm">
                    <Plus size={15} /> Add
                  </button>
                </form>
                <ul className="playbook-list">
                  {state.playbook.map((rule) => (
                    <li key={rule.id} className="playbook-item">
                      <div>
                        <span className="rule-source">{rule.source.replace('_', ' ')}</span>
                        <p>{rule.rule}</p>
                      </div>
                      <button
                        type="button"
                        className="icon-btn-muted"
                        title="Delete rule"
                        onClick={() => onDeletePlaybookRule(rule.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}

        {/* ==================== 4. CONNECT TAB (MOBILE RUNTIME + AI BRAIN + LOCAL/SSH + INTEGRATIONS + BACKUP) ==================== */}
        {activeTab === 'connect' && (
          <ConnectPanel
            state={state}
            runtimeMode={runtimeMode}
            serverUrl={serverUrl}
            onChangeServerUrl={onChangeServerUrl}
            onOpenAiSettings={onOpenAiSettings}
            onTestAi={onTestAi}
            onUpdateExecution={onUpdateExecution}
            onTestExecution={onTestExecution}
            onUpdateIntegration={onUpdateIntegration}
            onTestIntegration={onTestIntegration}
            storageStats={storageStats}
            onExportBackup={onExportBackup}
            onImportBackup={onImportBackup}
          />
        )}
      </div>

      {/* FULLSCREEN LIVE PREVIEW OVERLAY */}
      {fullscreenPreview && previewHtml && (
        <div
          className="preview-fullscreen-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Fullscreen Live Preview"
        >
          <div className="preview-fs-bar">
            <div className="preview-fs-title">
              <Play size={14} />
              <span>{activeProject?.title ?? 'Live App Preview'}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {previewErrors.length > 0 && activeProject && onAutoFixPreviewErrors && (
                <button
                  type="button"
                  className="btn-primary-sm"
                  style={{ padding: '4px 10px', fontSize: '0.72rem' }}
                  disabled={autoFixingPreview || Boolean(activeRunningTask)}
                  onClick={async () => {
                    setAutoFixingPreview(true);
                    try {
                      await onAutoFixPreviewErrors(activeProject.id, previewErrors);
                      setFullscreenPreview(false);
                    } finally {
                      setAutoFixingPreview(false);
                    }
                  }}
                >
                  <Wrench size={12} /> Fix {previewErrors.length}{' '}
                  {previewErrors.length === 1 ? 'Error' : 'Errors'}
                </button>
              )}
              <button
                type="button"
                className="btn-secondary-sm"
                onClick={() => setFullscreenPreview(false)}
              >
                <X size={14} /> Close
              </button>
            </div>
          </div>
          <iframe
            ref={fsIframeRef}
            title="Fullscreen Workspace Live App Preview"
            srcDoc={previewHtml}
            sandbox="allow-scripts"
            className="preview-fs-iframe"
          />
        </div>
      )}
    </section>
  );
};
