import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  DownloadCloud,
  ExternalLink,
  FolderGit2,
  GitBranch,
  Globe,
  Plus,
  RefreshCw,
  Settings,
  X,
} from 'lucide-react';
import type {
  GitHubAccountStatus,
  GitHubRepoSummary,
  ProjectGitHubBinding,
  ProjectRecord,
  ProjectSettingsUpdate,
} from '../../../shared/types';
import {
  createGitHubRepo,
  getGitHubAccountStatus,
  GITHUB_QUICK_AUTH_URL,
  listGitHubRepos,
  verifyGitHubToken,
} from '../githubClient';

interface ProjectSettingsModalProps {
  project: ProjectRecord;
  onSave: (projectId: string, patch: ProjectSettingsUpdate) => Promise<void>;
  onPullFromGitHub?: (projectId: string) => Promise<void>;
  onPublishPages?: (projectId: string) => Promise<void>;
  onClose: () => void;
}

export const ProjectSettingsModal: React.FC<ProjectSettingsModalProps> = ({
  project,
  onSave,
  onPullFromGitHub,
  onPublishPages,
  onClose,
}) => {
  const [title, setTitle] = useState(project.title);
  const [goal, setGoal] = useState(project.goal);
  const [projectRules, setProjectRules] = useState(project.projectRules || '');

  const [repo, setRepo] = useState(project.github?.repo || '');
  const [branch, setBranch] = useState(project.github?.branch || 'main');
  const [targetPath, setTargetPath] = useState(project.github?.targetPath || '');
  const [pushMode, setPushMode] = useState<'commit' | 'pr'>(
    project.github?.pushMode || 'commit'
  );

  const [ghAccount, setGhAccount] = useState<GitHubAccountStatus>(() => getGitHubAccountStatus());
  const [patDraft, setPatDraft] = useState('');
  const [repos, setRepos] = useState<GitHubRepoSummary[]>([]);
  const [loadingRepos, setLoadingRepos] = useState(false);

  const [showCreateRepo, setShowCreateRepo] = useState(false);
  const [newRepoName, setNewRepoName] = useState(() =>
    project.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32) || 'my-tac-app'
  );
  const [newRepoPrivate, setNewRepoPrivate] = useState(false);

  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; msg: string } | null>(null);

  const fetchRepos = async () => {
    setLoadingRepos(true);
    try {
      const list = await listGitHubRepos();
      setRepos(list);
    } catch {
      // ignore until token is connected
    } finally {
      setLoadingRepos(false);
    }
  };

  useEffect(() => {
    if (ghAccount.maskedToken) {
      void fetchRepos();
    }
  }, [ghAccount.maskedToken]);

  const buildBindingPatch = (): ProjectGitHubBinding | null => {
    const cleanRepo = repo.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
    if (!cleanRepo) return null;
    return {
      repo: cleanRepo,
      branch: branch.trim() || 'main',
      targetPath: targetPath.trim().replace(/^\/+|\/+$/g, ''),
      pushMode,
      livePagesUrl: project.github?.livePagesUrl,
      lastSyncedSha: project.github?.lastSyncedSha,
      lastCommitUrl: project.github?.lastCommitUrl,
      lastPrUrl: project.github?.lastPrUrl,
      lastSyncedAt: project.github?.lastSyncedAt,
    };
  };

  const handleQuickConnectPat = async (overrideToken?: string) => {
    const token = (overrideToken ?? patDraft).trim();
    if (!token) return;
    setBusy(true);
    setBanner(null);
    try {
      const acct = await verifyGitHubToken(token);
      setGhAccount(acct);
      setPatDraft('');
      setBanner({ ok: true, msg: `Signed in to GitHub as @${acct.login}!` });
      const list = await listGitHubRepos();
      setRepos(list);
    } catch (err) {
      setBanner({
        ok: false,
        msg: err instanceof Error ? err.message : 'GitHub sign-in failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePasteAndSignIn = async () => {
    try {
      const clip = (await navigator.clipboard.readText()).trim();
      if (!clip) {
        setBanner({ ok: false, msg: 'Clipboard is empty — tap "Sign in on GitHub ↗" and copy the generated token first.' });
        return;
      }
      setPatDraft(clip);
      await handleQuickConnectPat(clip);
    } catch {
      setBanner({ ok: false, msg: 'Long-press the field below to paste your token, then tap Sign In.' });
    }
  };

  const handleCreateRepo = async () => {
    if (!newRepoName.trim()) return;
    setBusy(true);
    setBanner(null);
    try {
      const created = await createGitHubRepo({
        name: newRepoName.trim(),
        description: goal.slice(0, 120),
        private: newRepoPrivate,
      });
      setRepo(created.fullName);
      setBranch(created.defaultBranch || 'main');
      setRepos((prev) => [created, ...prev]);
      setShowCreateRepo(false);
      setBanner({ ok: true, msg: `Created & linked ${created.fullName}!` });
    } catch (err) {
      setBanner({
        ok: false,
        msg: err instanceof Error ? err.message : 'Could not create GitHub repo.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      await onSave(project.id, {
        title: title.trim() || project.title,
        goal: goal.trim() || project.goal,
        projectRules,
        github: buildBindingPatch(),
      });
      onClose();
    } catch (err) {
      setBanner({
        ok: false,
        msg: err instanceof Error ? err.message : 'Failed to save project settings.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePullNow = async () => {
    if (!onPullFromGitHub) return;
    const binding = buildBindingPatch();
    if (!binding) {
      setBanner({ ok: false, msg: 'Select or enter a GitHub repository (owner/repo) first.' });
      return;
    }
    setBusy(true);
    setBanner(null);
    try {
      await onSave(project.id, {
        title: title.trim() || project.title,
        goal: goal.trim() || project.goal,
        projectRules,
        github: binding,
      });
      await onPullFromGitHub(project.id);
      setBanner({ ok: true, msg: `Pulled latest source files from ${binding.repo}!` });
    } catch (err) {
      setBanner({ ok: false, msg: err instanceof Error ? err.message : 'Pull failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handlePublishPagesNow = async () => {
    if (!onPublishPages) return;
    const binding = buildBindingPatch();
    if (!binding) {
      setBanner({ ok: false, msg: 'Bind a GitHub repository first before publishing Pages.' });
      return;
    }
    setBusy(true);
    setBanner(null);
    try {
      await onSave(project.id, {
        title: title.trim() || project.title,
        goal: goal.trim() || project.goal,
        projectRules,
        github: binding,
      });
      await onPublishPages(project.id);
      setBanner({ ok: true, msg: 'GitHub Pages live URL enabled! Check Studio header for 🌐 Live Site.' });
    } catch (err) {
      setBanner({ ok: false, msg: err instanceof Error ? err.message : 'Pages publish failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Project Settings">
      <div className="modal-card modal-card-lg">
        <div className="modal-head">
          <div className="modal-title-row">
            <Settings size={18} />
            <h3>Set Project · {project.title}</h3>
          </div>
          <button type="button" className="icon-btn-muted" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form className="stacked-form" onSubmit={handleSave}>
          <label>
            <span>Project Name</span>
            <input
              type="text"
              className="text-input"
              data-testid="proj-set-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </label>

          <label>
            <span>Project Goal / Brief</span>
            <textarea
              rows={2}
              className="text-input"
              data-testid="proj-set-goal"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              required
            />
          </label>

          <label>
            <span>Per-Project Tech Stack &amp; Rules (Optional)</span>
            <textarea
              rows={2}
              className="text-input"
              data-testid="proj-set-rules"
              placeholder="e.g. Vanilla JS + CSS Grid, mobile-first, Taglish labels, PHP ₱ currency..."
              value={projectRules}
              onChange={(e) => setProjectRules(e.target.value)}
            />
          </label>

          {/* GITHUB REPOSITORY BINDING & LIVE PAGES */}
          <div className="proj-gh-section">
            <div className="proj-gh-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <FolderGit2 size={15} />
                <strong>GitHub Repository &amp; Live Hosting</strong>
              </div>
              <span className={`status-pill ${ghAccount.connected ? 'st-ok' : 'st-warn'}`}>
                {ghAccount.connected ? `@${ghAccount.login}` : 'Not Signed In'}
              </span>
            </div>

            {!ghAccount.connected && (
              <div className="gh-signin-box">
                <div className="connect-row-actions" style={{ flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn-primary-sm"
                    disabled={busy}
                    onClick={() => window.open(GITHUB_QUICK_AUTH_URL, '_blank', 'noopener,noreferrer')}
                  >
                    <ExternalLink size={13} /> Sign in on GitHub ↗
                  </button>
                  <button
                    type="button"
                    className="btn-secondary-sm"
                    disabled={busy}
                    onClick={() => void handlePasteAndSignIn()}
                  >
                    <Copy size={13} /> Paste &amp; Sign In
                  </button>
                </div>
                <div className="ai-key-row">
                  <input
                    type="password"
                    className="text-input"
                    placeholder="Or paste token manually (ghp_... / gho_...)"
                    value={patDraft}
                    onChange={(e) => setPatDraft(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn-secondary-sm"
                    disabled={busy || !patDraft.trim()}
                    onClick={() => void handleQuickConnectPat()}
                  >
                    Sign In
                  </button>
                </div>
              </div>
            )}

            {repos.length > 0 && (
              <label>
                <span>Pick From Your GitHub Repos</span>
                <div className="ai-key-row">
                  <select
                    className="text-input"
                    value={repo}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRepo(val);
                      const match = repos.find((r) => r.fullName === val);
                      if (match?.defaultBranch) setBranch(match.defaultBranch);
                    }}
                  >
                    <option value="">-- Choose a repository --</option>
                    {repos.map((r) => (
                      <option key={r.fullName} value={r.fullName}>
                        {r.fullName} ({r.private ? 'Private' : 'Public'} · {r.defaultBranch})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn-secondary-sm"
                    disabled={loadingRepos}
                    onClick={() => void fetchRepos()}
                    title="Refresh repo list"
                  >
                    <RefreshCw size={13} />
                  </button>
                </div>
              </label>
            )}

            <div className="ai-key-row">
              <input
                type="text"
                className="text-input"
                data-testid="proj-set-repo"
                placeholder="owner/repository (e.g. jeremypauld3v/my-app)"
                value={repo}
                onChange={(e) => setRepo(e.target.value)}
              />
              <button
                type="button"
                className="btn-secondary-sm"
                data-testid="toggle-create-repo-btn"
                onClick={() => setShowCreateRepo((v) => !v)}
              >
                <Plus size={13} /> New Repo
              </button>
            </div>

            {showCreateRepo && (
              <div className="create-repo-box">
                <div className="ai-key-row">
                  <input
                    type="text"
                    className="text-input"
                    data-testid="new-repo-name-input"
                    placeholder="new-repo-name"
                    value={newRepoName}
                    onChange={(e) => setNewRepoName(e.target.value)}
                  />
                  <label className="unlim-toggle" style={{ flexShrink: 0 }}>
                    <input
                      type="checkbox"
                      checked={newRepoPrivate}
                      onChange={(e) => setNewRepoPrivate(e.target.checked)}
                    />
                    <span>Private</span>
                  </label>
                  <button
                    type="button"
                    className="btn-primary-sm"
                    data-testid="confirm-create-repo-btn"
                    disabled={busy || !newRepoName.trim()}
                    onClick={() => void handleCreateRepo()}
                  >
                    Create
                  </button>
                </div>
              </div>
            )}

            <div className="form-row-2">
              <label>
                <span>Branch</span>
                <input
                  type="text"
                  className="text-input"
                  value={branch}
                  placeholder="main"
                  onChange={(e) => setBranch(e.target.value)}
                />
              </label>
              <label>
                <span>Target Folder (/ = root)</span>
                <input
                  type="text"
                  className="text-input"
                  value={targetPath}
                  placeholder="/ (root) or docs"
                  onChange={(e) => setTargetPath(e.target.value)}
                />
              </label>
            </div>

            <div className="mini-field">
              <span>Sync Mode when Tapping GitHub in Studio</span>
              <div className="cmd-mode-switch" style={{ alignSelf: 'flex-start' }}>
                <button
                  type="button"
                  className={`cmd-mode-btn ${pushMode === 'commit' ? 'active' : ''}`}
                  onClick={() => setPushMode('commit')}
                >
                  <GitBranch size={12} /> Direct Commit
                </button>
                <button
                  type="button"
                  className={`cmd-mode-btn ${pushMode === 'pr' ? 'active' : ''}`}
                  onClick={() => setPushMode('pr')}
                >
                  <FolderGit2 size={12} /> Open PR
                </button>
              </div>
            </div>

            {repo.trim() && (
              <div className="connect-row-actions" style={{ flexWrap: 'wrap' }}>
                {onPullFromGitHub && (
                  <button
                    type="button"
                    className="btn-secondary-sm"
                    disabled={busy}
                    onClick={() => void handlePullNow()}
                  >
                    <DownloadCloud size={13} /> Pull Files from Repo
                  </button>
                )}
                {onPublishPages && (
                  <button
                    type="button"
                    className="btn-secondary-sm"
                    data-testid="publish-pages-btn"
                    disabled={busy}
                    onClick={() => void handlePublishPagesNow()}
                  >
                    <Globe size={13} /> Publish Live Site (Pages)
                  </button>
                )}
                {project.github?.livePagesUrl && (
                  <a
                    href={project.github.livePagesUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-primary-sm"
                    style={{ textDecoration: 'none' }}
                  >
                    <ExternalLink size={13} /> Open Live Site
                  </a>
                )}
              </div>
            )}
          </div>

          {banner && (
            <div className={`ai-test-banner ${banner.ok ? 'banner-ok' : 'banner-err'}`}>
              <CheckCircle2 size={15} />
              <span>{banner.msg}</span>
            </div>
          )}

          <div className="modal-foot">
            <button type="button" className="btn-secondary-sm" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn-primary-sm"
              data-testid="save-project-settings-btn"
              disabled={busy}
            >
              {busy ? 'Saving...' : 'Save Project Settings'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
