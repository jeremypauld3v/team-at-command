import React, { Suspense, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  ChevronDown,
  Code2,
  FolderKanban,
  ImagePlus,
  Inbox,
  Kanban,
  Mic,
  MicOff,
  Plug,
  Plus,
  Rocket,
  RotateCcw,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import type {
  BlueprintId,
  BuildMode,
  CompanyStateSnapshot,
  ImageAttachment,
  LiveStreamStatus,
} from '../../shared/types';
import {
  detectRuntimeMode,
  getSavedServerUrl,
  getWebSocketUrl,
  pingServerUrl,
  setSavedServerUrl,
  subscribeLiveStreams,
  subscribeStandaloneState,
  tacApi,
  type RuntimeConnectionMode,
} from './api';
import { compressImageFiles, MAX_ATTACHMENTS } from './imageUtils';
import { OfficeCanvas } from './engine/OfficeCanvas';
import { WorkPanel, type PanelTab } from './components/WorkPanel';
import { AgentInspector } from './components/AgentInspector';
import { LiveStreamBanner } from './components/LiveStreamBanner';

const LazyHireAgentModal = React.lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.HireAgentModal }))
);
const LazyProjectsModal = React.lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.ProjectsModal }))
);
const LazySettingsModal = React.lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.SettingsModal }))
);
const LazyStandupModal = React.lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.StandupModal }))
);
const LazyProjectSettingsModal = React.lazy(() =>
  import('./components/ProjectSettingsModal').then((m) => ({
    default: m.ProjectSettingsModal,
  }))
);

export function App() {
  const [state, setState] = useState<CompanyStateSnapshot | null>(null);
  const [liveStreams, setLiveStreams] = useState<Record<string, LiveStreamStatus>>({});
  const [, setConnected] = useState(false);
  const [runtimeMode, setRuntimeMode] = useState<RuntimeConnectionMode>('standalone');
  const [serverUrl, setServerUrl] = useState<string>(() => getSavedServerUrl());
  const [connTick, setConnTick] = useState(0);
  const [goalInput, setGoalInput] = useState('');
  const [commandMode, setCommandMode] = useState<'followup' | 'new'>('new');
  const [buildMode, setBuildMode] = useState<BuildMode>('full');
  const [cmdAttachments, setCmdAttachments] = useState<ImageAttachment[]>([]);
  const [launching, setLaunching] = useState(false);
  const [listening, setListening] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [officeTransition, setOfficeTransition] = useState<string | null>(null);

  const [panelTab, setPanelTab] = useState<PanelTab>('inbox');
  const [mobileView, setMobileView] = useState<'office' | PanelTab>('office');
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [fullscreenPreview, setFullscreenPreview] = useState(false);

  const [showStandup, setShowStandup] = useState(false);
  const [showHire, setShowHire] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showProjects, setShowProjects] = useState(false);
  const [projectSettingsId, setProjectSettingsId] = useState<string | null>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [storageStats, setStorageStats] = useState<{
    blueprintCount: number;
    projectCount: number;
    fileCount: number;
    storageEngine: string;
  }>();

  const prevProjectIdRef = useRef<string | null>(null);
  const cmdFileInputRef = useRef<HTMLInputElement | null>(null);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3600);
  };

  // Subscribe to throttled in-memory AI token & thinking streams
  useEffect(() => {
    return subscribeLiveStreams((streams) => {
      setLiveStreams(streams);
    });
  }, []);

  // Android Hardware Back Button stack handler (Fullscreen Preview -> Modals -> Agent Drawer -> Mobile Tab -> Office root)
  const backStackRef = useRef<() => boolean>(() => false);
  backStackRef.current = () => {
    if (fullscreenPreview) {
      setFullscreenPreview(false);
      return true;
    }
    if (projectSettingsId) {
      setProjectSettingsId(null);
      return true;
    }
    if (showSettings) {
      setShowSettings(false);
      return true;
    }
    if (showProjects) {
      setShowProjects(false);
      return true;
    }
    if (showStandup) {
      setShowStandup(false);
      return true;
    }
    if (showHire) {
      setShowHire(false);
      return true;
    }
    if (selectedAgentId) {
      setSelectedAgentId(null);
      return true;
    }
    if (mobileView !== 'office') {
      setMobileView('office');
      return true;
    }
    return false;
  };

  useEffect(() => {
    const win = window as unknown as { __tacHandleAndroidBack?: () => boolean };
    win.__tacHandleAndroidBack = () => backStackRef.current();
    const onBackEvt = (e: Event) => {
      if (backStackRef.current()) {
        e.preventDefault();
      }
    };
    window.addEventListener('tac-android-back', onBackEvt);
    return () => {
      delete win.__tacHandleAndroidBack;
      window.removeEventListener('tac-android-back', onBackEvt);
    };
  }, []);

  // Hold Screen Wake Lock + Native Android Foreground Keep-Alive Service while any AI stage is running
  const runningStageCount = state?.tasks?.filter((t) => t.status === 'in_progress').length ?? 0;
  const hasRunningStages = runningStageCount > 0;
  useEffect(() => {
    const nativeBridge = (window as unknown as {
      TacNative?: { setKeepAlive?: (active: boolean, statusText: string) => void };
    }).TacNative;

    if (!hasRunningStages) {
      try {
        nativeBridge?.setKeepAlive?.(false, '');
      } catch {
        // ignore
      }
      return;
    }

    try {
      const label =
        runningStageCount > 1
          ? `${runningStageCount} AI teammates working in parallel...`
          : 'AI teammate actively building your project...';
      nativeBridge?.setKeepAlive?.(true, label);
    } catch {
      // ignore
    }

    let sentinel: { release?: () => Promise<void> } | null = null;
    let cancelled = false;
    const requestLock = async () => {
      try {
        const nav = navigator as unknown as {
          wakeLock?: { request: (type: 'screen') => Promise<{ release?: () => Promise<void> }> };
        };
        if (nav.wakeLock?.request && document.visibilityState === 'visible') {
          sentinel = await nav.wakeLock.request('screen');
          if (cancelled && sentinel?.release) {
            await sentinel.release();
          }
        }
      } catch {
        // Wake Lock optional on unsupported environments
      }
    };
    void requestLock();
    const onVis = () => {
      if (document.visibilityState === 'visible' && !cancelled) {
        void requestLock();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      void sentinel?.release?.().catch(() => {});
      try {
        nativeBridge?.setKeepAlive?.(false, '');
      } catch {
        // ignore
      }
    };
  }, [hasRunningStages, runningStageCount]);

  // Keep command bar smartly aligned with active project lifecycle without overriding manual "+ New" clicks
  useEffect(() => {
    const curId = state?.activeProjectId ?? state?.projects?.[0]?.id ?? null;
    if (!curId) {
      prevProjectIdRef.current = null;
      setCommandMode('new');
      return;
    }
    if (prevProjectIdRef.current !== curId) {
      prevProjectIdRef.current = curId;
      setCommandMode('followup');
    }
  }, [state?.activeProjectId, state?.projects?.length]);

  // Keep storage metrics fresh for DATA & BACKUP card
  useEffect(() => {
    if (!state) return;
    let cancelled = false;
    void tacApi
      .getStorageStats()
      .then((stats) => {
        if (!cancelled) setStorageStats(stats);
      })
      .catch(() => {
        // non-critical
      });
    return () => {
      cancelled = true;
    };
  }, [state?.projects?.length, state?.company?.blueprintId, state?.activeProjectId, state?.activity?.length]);

  // Detect mobile soft keyboard via Android native IME bridge + visualViewport so bottom chrome folds cleanly
  useEffect(() => {
    const vv = window.visualViewport;
    let maxHeight = Math.max(window.innerHeight, vv ? vv.height : 0);

    const onResize = () => {
      if (window.innerWidth > 960) {
        setKeyboardOpen(false);
        return;
      }
      const win = window as unknown as { __tacImeOpen?: boolean };
      if (typeof win.__tacImeOpen === 'boolean') {
        setKeyboardOpen(win.__tacImeOpen);
        return;
      }
      const curH = vv ? vv.height : window.innerHeight;
      if (curH > maxHeight) maxHeight = curH;
      setKeyboardOpen(curH < Math.max(440, maxHeight * 0.78));
    };

    const onNativeIme = (e: Event) => {
      const custom = e as CustomEvent<{ open?: boolean }>;
      if (typeof custom.detail?.open === 'boolean') {
        setKeyboardOpen(custom.detail.open);
      }
    };

    vv?.addEventListener('resize', onResize);
    window.addEventListener('resize', onResize);
    window.addEventListener('tac-ime-change', onNativeIme);
    return () => {
      vv?.removeEventListener('resize', onResize);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('tac-ime-change', onNativeIme);
    };
  }, []);

  // Register lightweight PWA service worker safely on http(s) origins
  useEffect(() => {
    if (
      'serviceWorker' in navigator &&
      (window.location.protocol === 'https:' || window.location.protocol === 'http:')
    ) {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // non-critical in dev/native WebView
      });
    }
  }, []);

  // Dual-mode boot: connects to live TAC server if available, or boots On-Device Mobile Engine instantly
  useEffect(() => {
    let ws: WebSocket | null = null;
    let retryTimer: number | undefined;
    let unsubLocal: (() => void) | null = null;
    let closed = false;

    const boot = async () => {
      const mode = await detectRuntimeMode();
      if (closed) return;
      setRuntimeMode(mode);

      const initial = await tacApi.getState();
      if (closed) return;
      setState(initial);

      if (mode === 'standalone') {
        setConnected(true);
        unsubLocal = subscribeStandaloneState((snap) => {
          if (!closed) setState(snap);
        });
        return;
      }

      const connectWs = () => {
        if (closed) return;
        const wsUrl = getWebSocketUrl();
        if (!wsUrl) return;
        ws = new WebSocket(wsUrl);

        ws.onopen = () => setConnected(true);
        ws.onmessage = (event) => {
          try {
            const parsed = JSON.parse(event.data);
            if (parsed.type === 'state' && parsed.payload) {
              setState(parsed.payload as CompanyStateSnapshot);
            }
          } catch {
            // ignore malformed messages
          }
        };
        ws.onclose = () => {
          setConnected(false);
          if (!closed) {
            retryTimer = window.setTimeout(connectWs, 2200);
          }
        };
      };

      connectWs();
    };

    void boot();
    return () => {
      closed = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      unsubLocal?.();
      ws?.close();
    };
  }, [connTick]);

  const handleChangeServerUrl = async (
    nextUrl: string
  ): Promise<{ ok: boolean; message: string }> => {
    const clean = nextUrl.trim().replace(/\/+$/, '');
    if (!clean) {
      setSavedServerUrl('');
      setServerUrl('');
      setConnTick((t) => t + 1);
      const msg = 'Switched to On-Device Standalone Mobile Mode.';
      notify(msg);
      return { ok: true, message: msg };
    }

    const ok = await pingServerUrl(clean);
    if (!ok) {
      const msg = `Could not reach TAC Server at ${clean} (check Wi-Fi/Tailscale & port 4175).`;
      notify(msg);
      return { ok: false, message: msg };
    }

    setSavedServerUrl(clean);
    setServerUrl(clean);
    setConnTick((t) => t + 1);
    const msg = `Connected to TAC Server at ${clean}!`;
    notify(msg);
    return { ok: true, message: msg };
  };

  if (!state) {
    return (
      <div className="loading-screen">
        <div className="loading-card">
          <Building2 size={28} />
          <h1>TeamAtCommand (TAC)</h1>
          <p>Opening your 2.5D virtual studio...</p>
        </div>
      </div>
    );
  }

  const activeProject =
    state.projects.find((p) => p.id === state.activeProjectId) ?? state.projects[0] ?? null;
  const pendingApprovals = state.approvals.filter((a) => a.status === 'pending').length;
  const selectedAgent = state.agents.find((a) => a.id === selectedAgentId) ?? null;
  const allLiveStreamValues = Object.values(liveStreams);
  const activeStream = activeProject
    ? liveStreams[activeProject.id] ??
      allLiveStreamValues
        .filter((s) => s.projectId === activeProject.id)
        .sort((a, b) => b.updatedAt - a.updatedAt)[0] ??
      null
    : null;
  const settingsTargetProject = projectSettingsId
    ? state.projects.find((p) => p.id === projectSettingsId) ?? null
    : null;

  const completedTasks = state.tasks.filter((t) => t.status === 'completed').length;
  const shippedProjects = state.projects.filter((p) => p.status === 'completed').length;

  const effectiveMode: 'followup' | 'new' = activeProject ? commandMode : 'new';

  const activeProjectDotClass = !activeProject
    ? 'proj-st-paused'
    : state.approvals.some((a) => a.projectId === activeProject.id && a.status === 'pending') ||
        activeProject.status === 'paused_approval'
      ? 'proj-st-approval'
      : activeProject.status === 'active'
        ? 'proj-st-running'
        : activeProject.status === 'completed'
          ? 'proj-st-completed'
          : 'proj-st-paused';

  const handlePickCommandImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || !files.length) return;
    try {
      const compressed = await compressImageFiles(files, cmdAttachments.length);
      setCmdAttachments((prev) => [...prev, ...compressed].slice(0, MAX_ATTACHMENTS));
      notify(`Attached ${compressed.length} image(s)`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not attach image');
    } finally {
      e.target.value = '';
    }
  };

  const handleLaunchProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const goal = goalInput.trim();
    if ((!goal && cmdAttachments.length === 0) || launching) return;
    const atts = cmdAttachments.length ? [...cmdAttachments] : undefined;
    setLaunching(true);
    try {
      if (effectiveMode === 'followup' && activeProject) {
        const res = await tacApi.followUpProject(activeProject.id, goal, atts);
        setState(res.state);
        setGoalInput('');
        setCmdAttachments([]);
        notify(`Follow-up sent to ${activeProject.title}! Updating files & running QA...`);
      } else {
        const res = await tacApi.startProject(goal, undefined, {
          buildMode,
          attachments: atts,
        });
        setState(res.state);
        setGoalInput('');
        setCmdAttachments([]);
        setCommandMode('followup');
        setPanelTab('sprint');
        notify(
          buildMode === 'fast'
            ? 'Fast Build launched! Dev & QA are shipping directly to Studio.'
            : 'Project briefed! Watch your team walk to their desks.'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not run command';
      notify(msg);
      if (/api key|ai & keys/i.test(msg)) {
        setShowSettings(true);
      }
    } finally {
      setLaunching(false);
    }
  };

  const handleSelectProject = async (projectId: string) => {
    const snap = await tacApi.selectProject(projectId);
    setState(snap);
    const chosen = snap.projects.find((p) => p.id === projectId);
    if (chosen) notify(`Switched to ${chosen.title}`);
  };

  const handleDeleteProject = async (projectId: string) => {
    const snap = await tacApi.deleteProject(projectId);
    setState(snap);
    notify('Project deleted.');
  };

  const handleRetryProject = async (projectId: string) => {
    try {
      const snap = await tacApi.resumeProject(projectId);
      setState(snap);
      notify('Retrying blocked stage...');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Retry failed');
    }
  };

  const handleCancelProject = async (projectId: string) => {
    try {
      const snap = await tacApi.cancelProject(projectId);
      setState(snap);
      notify('Stopped running stage. Tap Retry anytime to resume.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not stop stage');
    }
  };

  const activeBlockedTask = activeProject
    ? state.tasks.find((t) => t.projectId === activeProject.id && t.status === 'needs_boss_input') ?? null
    : null;
  const activeBlockedMessage = activeBlockedTask
    ? state.activity.find(
        (evt) =>
          evt.type === 'guardrail' &&
          (!activeProject || evt.message.includes(activeProject.title.slice(0, 18)))
      )?.message ?? `Stage "${activeBlockedTask.title}" stopped.`
    : null;

  // Build multi-agent simultaneous live progress list across all parallel tasks & active streams!
  const runningStreamEntries = (() => {
    const entries: Array<{
      key: string;
      projectId: string;
      agentName: string;
      speechOrTitle: string;
      stream: LiveStreamStatus | null;
    }> = [];
    const seenPairs = new Set<string>();

    const sortedInProgress = state.tasks
      .filter((t) => t.status === 'in_progress')
      .sort((a, b) => {
        const aFocus = activeProject && a.projectId === activeProject.id ? 0 : 1;
        const bFocus = activeProject && b.projectId === activeProject.id ? 0 : 1;
        return aFocus - bFocus;
      });

    for (const t of sortedInProgress) {
      const ag = state.agents.find((a) => a.id === t.assigneeId) ?? null;
      const pairKey = `${t.projectId}:${t.assigneeId}`;
      seenPairs.add(pairKey);
      const proj = state.projects.find((p) => p.id === t.projectId);
      const isOtherProj = activeProject && t.projectId !== activeProject.id;
      const baseName = ag?.name ?? 'Teammate';
      const labelName = isOtherProj && proj ? `${baseName} · ${proj.title.slice(0, 12)}` : baseName;
      const matchedStream = liveStreams[pairKey] ?? liveStreams[t.projectId] ?? null;

      entries.push({
        key: `${pairKey}:${t.id}`,
        projectId: t.projectId,
        agentName: labelName,
        speechOrTitle: matchedStream?.taskTitle || ag?.speech || t.title,
        stream: matchedStream,
      });
    }

    // Also surface any auxiliary live stream (e.g. Dev running QA Auto-Fix while Tess owns the QA stage)
    for (const s of allLiveStreamValues) {
      const pairKey = `${s.projectId}:${s.agentId}`;
      if (seenPairs.has(pairKey)) continue;
      if (!state.projects.some((p) => p.id === s.projectId)) continue;
      seenPairs.add(pairKey);
      entries.push({
        key: `aux:${pairKey}`,
        projectId: s.projectId,
        agentName: s.agentName,
        speechOrTitle: s.taskTitle,
        stream: s,
      });
    }

    return entries;
  })();

  const handleExportBackup = async () => {
    const payload = await tacApi.exportBackup();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tac-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    notify('Backup JSON exported!');
  };

  const handleImportBackup = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const snap = await tacApi.importBackup(parsed);
      setState(snap);
      const stats = await tacApi.getStorageStats();
      setStorageStats(stats);
      notify(`Backup restored! ${stats.projectCount} projects across ${stats.blueprintCount} studios.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not import backup JSON.');
    }
  };

  const handleVoiceCommand = () => {
    const SpeechRec =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
    if (!SpeechRec) {
      notify('Voice input is not supported on this browser — type your command below!');
      return;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rec = new (SpeechRec as any)();
    rec.lang = 'en-PH';
    rec.interimResults = false;
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rec.onresult = (ev: any) => {
      const transcript = ev.results?.[0]?.[0]?.transcript ?? '';
      if (transcript) {
        setGoalInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.start();
  };

  const handleSwitchBlueprint = async (bp: BlueprintId) => {
    const labelMap: Record<BlueprintId, string> = {
      'software-dev': 'Entering Dev Studio...',
      'marketing-agency': 'Entering Creative Agency...',
      custom: 'Entering Custom Studio...',
    };
    setOfficeTransition(labelMap[bp]);
    try {
      await new Promise((r) => window.setTimeout(r, 200));
      const snap = await tacApi.switchBlueprint(bp);
      setState(snap);
      setSelectedAgentId(null);
      notify(`Switched to ${snap.company.name} (${snap.projects.length} saved projects)`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Switch failed');
    } finally {
      window.setTimeout(() => setOfficeTransition(null), 320);
    }
  };

  return (
    <div className={`tac-shell ${keyboardOpen ? 'keyboard-open' : ''}`}>
      {/* BLEED-TO-TOP FULLSCREEN DUAL-MODE WORKSPACE (No Solid Top Navbar) */}
      <main className="tac-main">
        {/* LEFT PANE: FULLSCREEN 2.5D PIXEL-ART OFFICE + COMMAND BAR */}
        <section
          className={`office-column ${mobileView === 'office' ? 'mobile-active' : 'mobile-hidden'}`}
          aria-label="Animated 2.5D Isometric Virtual Office"
        >
          <div className="office-stage">
            <OfficeCanvas
              companyName={state.company.name}
              blueprintId={state.company.blueprintId}
              onSwitchBlueprint={(bp) => void handleSwitchBlueprint(bp)}
              transitionLabel={officeTransition}
              agents={state.agents}
              pendingApprovals={pendingApprovals}
              completedStages={completedTasks}
              shippedCount={shippedProjects}
              standupActive={state.standupActive}
              selectedAgentId={selectedAgentId}
              onSelectAgent={(id) => setSelectedAgentId(id)}
              onClickConference={() => setShowStandup(true)}
              onClickCeoDesk={() => {
                setPanelTab('inbox');
                if (mobileView !== 'office') setMobileView('inbox');
              }}
            />

            <div className="roster-strip">
              {state.agents.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className={`roster-chip ${selectedAgentId === a.id ? 'selected' : ''} st-${a.status}`}
                  onClick={() => setSelectedAgentId(a.id)}
                >
                  <span className="roster-swatch" style={{ background: a.avatar.shirt }} />
                  <span className="roster-name">{a.name}</span>
                  <span className="roster-role">{a.role.split(' ')[0]}</span>
                </button>
              ))}
            </div>
            <div className="office-hint-bar">
              Tap teammate to chat · Pinch to zoom · Drag to pan · Tap weather pill to cycle
            </div>
          </div>

          <div className="command-dock">
            {activeProject && activeBlockedTask && (
              <div className="stage-alert-bar" role="alert">
                <div className="stage-alert-text">
                  <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{activeBlockedMessage}</span>
                </div>
                <button
                  type="button"
                  className="btn-primary-sm"
                  style={{ padding: '5px 10px', fontSize: '0.73rem', flexShrink: 0 }}
                  onClick={() => void handleRetryProject(activeProject.id)}
                >
                  <RotateCcw size={13} /> Retry Stage
                </button>
              </div>
            )}

            {runningStreamEntries.length > 0 && (
              <div className="live-streams-stack" data-testid="live-streams-stack">
                {runningStreamEntries.map((item) => (
                  <LiveStreamBanner
                    key={item.key}
                    agentName={item.agentName}
                    speechOrTitle={item.speechOrTitle}
                    stream={item.stream}
                    onStop={() => void handleCancelProject(item.projectId)}
                  />
                ))}
              </div>
            )}

            <div className="command-meta-bar">
              {activeProject ? (
                <button
                  type="button"
                  className="active-proj-pill"
                  data-testid="open-projects-pill"
                  onClick={() => setShowProjects(true)}
                  title="Switch, import, or manage projects"
                >
                  <span className={`proj-status-dot ${activeProjectDotClass}`} />
                  <span className="active-proj-name">{activeProject.title}</span>
                  <small>({state.projects.length})</small>
                  <ChevronDown size={13} style={{ flexShrink: 0, opacity: 0.75 }} />
                </button>
              ) : (
                <button
                  type="button"
                  className="active-proj-pill"
                  data-testid="open-projects-pill"
                  onClick={() => setShowProjects(true)}
                  title="Import existing .ZIP / GitHub repo or manage projects"
                >
                  <FolderKanban size={13} />
                  <span className="active-proj-name">Projects / Import</span>
                  <ChevronDown size={13} style={{ flexShrink: 0, opacity: 0.75 }} />
                </button>
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {effectiveMode === 'new' && (
                  <div className="cmd-mode-switch" role="group" aria-label="Build Speed Mode">
                    <button
                      type="button"
                      className={`cmd-mode-btn ${buildMode === 'full' ? 'active' : ''}`}
                      onClick={() => setBuildMode('full')}
                      title="Full 5-stage Studio (PRD, Architecture, UI Spec, Code, QA)"
                    >
                      Full
                    </button>
                    <button
                      type="button"
                      data-testid="fast-build-toggle"
                      className={`cmd-mode-btn ${buildMode === 'fast' ? 'active' : ''}`}
                      onClick={() => setBuildMode('fast')}
                      title="Fast 2-stage Build (Direct Code + QA Auto-Fix)"
                    >
                      <Zap size={11} /> Fast
                    </button>
                  </div>
                )}

                {activeProject && (
                  <div className="cmd-mode-switch" role="group" aria-label="Command Mode">
                    <button
                      type="button"
                      className={`cmd-mode-btn ${effectiveMode === 'followup' ? 'active' : ''}`}
                      onClick={() => setCommandMode('followup')}
                    >
                      <Sparkles size={11} /> Follow-Up
                    </button>
                    <button
                      type="button"
                      className={`cmd-mode-btn ${effectiveMode === 'new' ? 'active' : ''}`}
                      onClick={() => setCommandMode('new')}
                    >
                      <Plus size={11} /> New
                    </button>
                  </div>
                )}
              </div>
            </div>

            {cmdAttachments.length > 0 && (
              <div className="attachment-strip" data-testid="command-attachment-strip">
                {cmdAttachments.map((att) => (
                  <div key={att.id} className="attachment-chip">
                    <img src={att.dataUrl} alt={att.name} />
                    <span>{att.name.slice(0, 14)}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${att.name}`}
                      onClick={() =>
                        setCmdAttachments((prev) => prev.filter((x) => x.id !== att.id))
                      }
                    >
                      <X size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <form className="command-form" onSubmit={handleLaunchProject}>
              <input
                ref={cmdFileInputRef}
                type="file"
                accept="image/*"
                multiple
                style={{ display: 'none' }}
                data-testid="command-image-input"
                onChange={handlePickCommandImages}
              />
              <button
                type="button"
                className="btn-mic"
                title="Attach screenshot or mockup image (max 3)"
                aria-label="Attach screenshot or image"
                disabled={cmdAttachments.length >= MAX_ATTACHMENTS || launching}
                onClick={() => cmdFileInputRef.current?.click()}
              >
                <ImagePlus size={16} />
              </button>
              <input
                id="boss-goal-input"
                type="text"
                className="command-input"
                placeholder={
                  effectiveMode === 'followup' && activeProject
                    ? `Follow up on "${activeProject.title.slice(0, 22)}"...`
                    : buildMode === 'fast'
                      ? 'Fast build command (or attach mockup)...'
                      : 'Start a new project command...'
                }
                value={goalInput}
                onFocus={() => {
                  if (window.innerWidth <= 960) setKeyboardOpen(true);
                }}
                onBlur={() => {
                  window.setTimeout(() => {
                    const vv = window.visualViewport;
                    if (!vv || vv.height >= window.innerHeight * 0.78) setKeyboardOpen(false);
                  }, 120);
                }}
                onChange={(e) => setGoalInput(e.target.value)}
              />
              <button
                type="button"
                className={`btn-mic ${listening ? 'recording' : ''}`}
                onClick={handleVoiceCommand}
                title="Voice Command (English / Taglish)"
                aria-label="Voice Command"
              >
                {listening ? <MicOff size={16} /> : <Mic size={16} />}
              </button>
              <button
                id="launch-project-btn"
                type="submit"
                className="btn-launch"
                disabled={launching || (!goalInput.trim() && cmdAttachments.length === 0)}
              >
                {effectiveMode === 'followup' && activeProject ? (
                  <Sparkles size={16} />
                ) : buildMode === 'fast' ? (
                  <Zap size={16} />
                ) : (
                  <Rocket size={16} />
                )}
                <span className="launch-label">
                  {launching
                    ? 'Sending...'
                    : effectiveMode === 'followup' && activeProject
                      ? 'Follow-Up'
                      : buildMode === 'fast'
                        ? 'Fast Build'
                        : 'Launch'}
                </span>
              </button>
            </form>
          </div>
        </section>

        {/* RIGHT PANE: DECLUTTERED 4-TAB WORKSPACE */}
        <div
          className={`work-column ${mobileView !== 'office' ? 'mobile-active' : 'mobile-hidden'}`}
        >
          <WorkPanel
            state={state}
            liveStream={activeStream}
            runtimeMode={runtimeMode}
            serverUrl={serverUrl}
            onChangeServerUrl={handleChangeServerUrl}
            activeTab={mobileView !== 'office' ? mobileView : panelTab}
            onChangeTab={(tab) => {
              setPanelTab(tab);
              if (mobileView !== 'office') setMobileView(tab);
            }}
            fullscreenPreview={fullscreenPreview}
            onChangeFullscreenPreview={setFullscreenPreview}
            onSelectProject={handleSelectProject}
            onOpenProjects={() => setShowProjects(true)}
            onOpenProjectSettings={(projectId) => setProjectSettingsId(projectId)}
            onRestoreVersion={async (projectId, artifactId) => {
              const snap = await tacApi.restoreArtifactVersion(projectId, artifactId);
              setState(snap);
              notify('Restored workspace & Live Preview to selected version snapshot!');
            }}
            onPublishPages={async (projectId) => {
              const res = await tacApi.publishGitHubPages(projectId);
              setState(res.state);
              notify(res.summary);
            }}
            onRetryProject={handleRetryProject}
            onCancelProject={handleCancelProject}
            onAutoFixPreviewErrors={async (projectId, errors) => {
              const res = await tacApi.autoFixRuntimeErrors(projectId, errors);
              setState(res.state);
              notify('Sent runtime preview errors to Dev for automatic repair!');
            }}
            onResolveApproval={async (id, decision, note) => {
              const snap = await tacApi.resolveApproval(id, decision, note);
              setState(snap);
              notify(
                decision === 'approve'
                  ? 'Approved! Your team is moving forward.'
                  : 'Revision sent & learned in Company Playbook!'
              );
            }}
            onSaveWorkspaceFile={async (projectId, filePath, content) => {
              const snap = await tacApi.saveWorkspaceFile(projectId, filePath, content);
              setState(snap);
              notify(`Saved ${filePath} & reloaded Live Preview!`);
            }}
            onRunWorkspaceTests={async (projectId) => {
              const snap = await tacApi.runWorkspaceTests(projectId);
              setState(snap);
              const passed = snap.workspaces?.[projectId]?.lastTestRun?.passed;
              notify(passed ? 'QA Suite Passed!' : 'QA found failures — check Studio → QA!');
            }}
            onPushGitHubPR={async (projectId) => {
              try {
                const res = await tacApi.pushGitHubPR(projectId);
                setState(res.state);
                notify(res.result.summary);
              } catch (err) {
                notify(err instanceof Error ? err.message : 'GitHub sync failed');
              }
            }}
            onSyncPmTools={async (projectId) => {
              const res = await tacApi.syncPmTools(projectId);
              setState(res.state);
              notify(
                res.logs.length
                  ? `Synced sprint to ${res.logs.map((l) => l.provider).join(', ')}!`
                  : 'Enable ClickUp, Trello, or Linear in Connect tab first.'
              );
            }}
            onOpenAiSettings={() => setShowSettings(true)}
            onTestAi={async () => {
              const res = await tacApi.testAiConnection();
              setState(res.state);
              notify(res.message);
              return res;
            }}
            onUpdateExecution={async (patch) => {
              const snap = await tacApi.updateExecutionTarget(patch);
              setState(snap);
              notify(`Execution mode: ${snap.executionTarget.mode.toUpperCase()}`);
            }}
            onTestExecution={async () => {
              const snap = await tacApi.testExecutionTarget();
              setState(snap);
              notify(snap.executionTarget.lastTestMessage);
            }}
            onUpdateIntegration={async (provider, patch) => {
              const snap = await tacApi.updateIntegration(provider, patch);
              setState(snap);
              notify(`Updated ${provider.toUpperCase()} settings`);
            }}
            onTestIntegration={async (provider) => {
              const res = await tacApi.testIntegration(provider);
              setState(res.state);
              notify(res.result.summary);
              return res.result.summary;
            }}
            onAddPlaybookRule={async (rule) => {
              const snap = await tacApi.addPlaybookRule(rule);
              setState(snap);
              notify('Saved to Company Playbook!');
            }}
            onDeletePlaybookRule={async (id) => {
              const snap = await tacApi.deletePlaybookRule(id);
              setState(snap);
            }}
            onSelectAgent={(id) => setSelectedAgentId(id)}
            onOpenHire={() => setShowHire(true)}
            storageStats={storageStats}
            onExportBackup={handleExportBackup}
            onImportBackup={handleImportBackup}
          />
        </div>
      </main>

      {/* CLEAN 5-BUTTON MOBILE "POCKET CEO" BOTTOM NAVIGATION */}
      <nav className="mobile-nav" aria-label="Mobile Navigation">
        <button
          type="button"
          className={`mnav-btn ${mobileView === 'office' ? 'active' : ''}`}
          onClick={() => setMobileView('office')}
        >
          <Building2 size={18} />
          <span>Office</span>
        </button>
        <button
          type="button"
          className={`mnav-btn ${mobileView === 'inbox' ? 'active' : ''}`}
          onClick={() => {
            setPanelTab('inbox');
            setMobileView('inbox');
          }}
        >
          <div className="mnav-icon-wrap">
            <Inbox size={18} />
            {pendingApprovals > 0 && <span className="mnav-badge">{pendingApprovals}</span>}
          </div>
          <span>Inbox</span>
        </button>
        <button
          type="button"
          className={`mnav-btn ${mobileView === 'studio' ? 'active' : ''}`}
          onClick={() => {
            setPanelTab('studio');
            setMobileView('studio');
          }}
        >
          <Code2 size={18} />
          <span>Studio</span>
        </button>
        <button
          type="button"
          className={`mnav-btn ${mobileView === 'sprint' ? 'active' : ''}`}
          onClick={() => {
            setPanelTab('sprint');
            setMobileView('sprint');
          }}
        >
          <Kanban size={18} />
          <span>Sprint</span>
        </button>
        <button
          type="button"
          className={`mnav-btn ${mobileView === 'connect' ? 'active' : ''}`}
          onClick={() => {
            setPanelTab('connect');
            setMobileView('connect');
          }}
        >
          <Plug size={18} />
          <span>Connect</span>
        </button>
      </nav>

      {/* AGENT INSPECTOR (CHAT + CUSTOMIZE) */}
      {selectedAgent && (
        <AgentInspector
          agent={selectedAgent}
          companyProvider={state.settings.aiProvider || 'gemini'}
          onClose={() => setSelectedAgentId(null)}
          onSendChat={async (agentId, msg, attachments) => {
            try {
              const res = await tacApi.chatWithAgent(agentId, msg, attachments);
              setState(res.state);
              return res.reply;
            } catch (err) {
              const message = err instanceof Error ? err.message : 'Unable to reply right now.';
              if (/api key|ai & keys/i.test(message)) {
                notify(message);
                setShowSettings(true);
              }
              throw err;
            }
          }}
          onUpdateAgent={async (agentId, patch) => {
            const snap = await tacApi.updateAgent(agentId, patch);
            setState(snap);
            notify('Updated AI employee profile!');
          }}
        />
      )}

      {/* LAZY-LOADED MODALS */}
      <Suspense fallback={null}>
        {showProjects && (
          <LazyProjectsModal
            state={state}
            activeProjectId={activeProject?.id ?? null}
            onSelect={handleSelectProject}
            onDelete={handleDeleteProject}
            onImportFiles={async (input) => {
              const res = await tacApi.importProjectFiles(input);
              setState(res.state);
              setCommandMode('followup');
              setPanelTab('studio');
              setMobileView('studio');
              notify(`Imported "${input.title}" (${input.files.length} files) into Studio!`);
            }}
            onOpenProjectSettings={(projectId) => setProjectSettingsId(projectId)}
            onStartNew={() => {
              setCommandMode('new');
              setMobileView('office');
              window.setTimeout(() => {
                document.getElementById('boss-goal-input')?.focus();
              }, 80);
            }}
            onClose={() => setShowProjects(false)}
          />
        )}

        {settingsTargetProject && (
          <LazyProjectSettingsModal
            project={settingsTargetProject}
            onSave={async (projectId, patch) => {
              const snap = await tacApi.updateProjectSettings(projectId, patch);
              setState(snap);
              notify('Project settings & GitHub binding saved!');
            }}
            onPullFromGitHub={async (projectId) => {
              const res = await tacApi.pullProjectFromGitHub(projectId);
              setState(res.state);
              notify(res.summary);
            }}
            onPublishPages={async (projectId) => {
              const res = await tacApi.publishGitHubPages(projectId);
              setState(res.state);
              notify(res.summary);
            }}
            onClose={() => setProjectSettingsId(null)}
          />
        )}

        {showStandup && (
          <LazyStandupModal
            state={state}
            onStart={async (dir) => {
              try {
                const snap = await tacApi.startStandup(dir);
                setState(snap);
              } catch (err) {
                const msg = err instanceof Error ? err.message : 'Standup failed';
                notify(msg);
                if (/api key|ai & keys/i.test(msg)) {
                  setShowStandup(false);
                  setShowSettings(true);
                }
              }
            }}
            onEnd={async () => {
              const snap = await tacApi.endStandup();
              setState(snap);
            }}
            onClose={() => setShowStandup(false)}
          />
        )}

        {showHire && (
          <LazyHireAgentModal
            onHire={async (input) => {
              const res = await tacApi.hireAgent(input);
              setState(res.state);
              notify(`Welcome aboard, ${input.name}!`);
            }}
            onClose={() => setShowHire(false)}
          />
        )}

        {showSettings && (
          <LazySettingsModal
            settings={state.settings}
            onSave={async (patch) => {
              const snap = await tacApi.updateSettings(patch);
              setState(snap);
              notify('AI Provider & Guardrails saved!');
            }}
            onTestAi={async (override) => {
              const res = await tacApi.testAiConnection(override);
              setState(res.state);
              notify(res.message);
              return res;
            }}
            onClose={() => setShowSettings(false)}
          />
        )}
      </Suspense>

      {toast && (
        <div className="tac-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
