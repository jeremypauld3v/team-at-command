import type {
  CodeFile,
  GitHubAccountStatus,
  GitHubRepoSummary,
  ProjectGitHubBinding,
} from '../../shared/types';

const GH_TOKEN_KEY = 'tac_github_pat_v1';
const GH_USER_KEY = 'tac_github_user_v1';
const GH_API = 'https://api.github.com';

const SKIP_DIRS = [
  'node_modules/',
  '.git/',
  'dist/',
  'build/',
  '.next/',
  'coverage/',
  'vendor/',
  '.gradle/',
];

const BINARY_EXT = /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|tar|apk|aab|keystore|jks|woff2?|ttf|eot|mp3|mp4|mov|wasm|sqlite3?|db)$/i;

function maskToken(token: string): string {
  const clean = token.trim();
  if (!clean) return '';
  if (clean.length <= 8) return '••••••••';
  return `${clean.slice(0, 4)}••••••${clean.slice(-4)}`;
}

export function inferLanguageFromPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.tsx') || lower.endsWith('.ts')) return 'typescript';
  if (lower.endsWith('.jsx') || lower.endsWith('.js') || lower.endsWith('.mjs')) return 'javascript';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.md')) return 'markdown';
  if (lower.endsWith('.py')) return 'python';
  return 'plaintext';
}

export function getSavedGitHubToken(): string {
  try {
    return (localStorage.getItem(GH_TOKEN_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function saveGitHubToken(token: string): void {
  try {
    const clean = token.trim();
    if (!clean) {
      localStorage.removeItem(GH_TOKEN_KEY);
      localStorage.removeItem(GH_USER_KEY);
    } else {
      localStorage.setItem(GH_TOKEN_KEY, clean);
    }
  } catch {
    // ignore storage errors
  }
}

export const GITHUB_QUICK_AUTH_URL =
  'https://github.com/settings/tokens/new?description=TeamAtCommand%20Mobile&scopes=repo,workflow';

export const GITHUB_NEW_OAUTH_APP_URL = 'https://github.com/settings/applications/new';

const GH_CLIENT_ID_KEY = 'tac_github_oauth_client_id_v1';

export function looksLikeGitHubToken(text: string): boolean {
  const clean = text.trim();
  return /^(ghp_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|gho_[A-Za-z0-9_]{20,}|ghu_[A-Za-z0-9_]{20,})$/.test(
    clean
  );
}

export function getSavedGitHubClientId(): string {
  try {
    return (localStorage.getItem(GH_CLIENT_ID_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function saveGitHubClientId(clientId: string): void {
  try {
    const clean = clientId.trim();
    if (!clean) {
      localStorage.removeItem(GH_CLIENT_ID_KEY);
    } else {
      localStorage.setItem(GH_CLIENT_ID_KEY, clean);
    }
  } catch {
    // ignore storage errors
  }
}

export interface GitHubDeviceFlowChallenge {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

async function postGitHubOAuthJson<T = Record<string, unknown>>(
  url: string,
  proxyPath: string,
  payload: Record<string, string>
): Promise<T> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    return (text ? JSON.parse(text) : {}) as T;
  } catch {
    // Fallback for standard web browsers where github.com/login/device lacks CORS headers
    const proxyRes = await fetch(proxyPath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => null);
    if (proxyRes && proxyRes.ok) {
      return (await proxyRes.json()) as T;
    }
    throw new Error(
      'Browser blocked direct OAuth request (CORS). On web PWA, tap "Sign in on GitHub ↗" + "Paste & Sign In" above (Device Code works natively inside the Android APK!).'
    );
  }
}

export async function startGitHubDeviceFlow(
  clientId: string
): Promise<GitHubDeviceFlowChallenge> {
  const cleanId = clientId.trim();
  if (!cleanId) {
    throw new Error('Enter your GitHub OAuth App Client ID (e.g. Ov23li...) first.');
  }
  saveGitHubClientId(cleanId);

  const data = await postGitHubOAuthJson<{
    device_code?: string;
    user_code?: string;
    verification_uri?: string;
    expires_in?: number;
    interval?: number;
    error?: string;
    error_description?: string;
  }>('https://github.com/login/device/code', '/api/github/device/code', {
    client_id: cleanId,
    scope: 'repo workflow',
  });

  if (data.error || !data.device_code || !data.user_code) {
    throw new Error(
      data.error_description ||
        (data.error === 'device_flow_disabled'
          ? 'Enable "Device Flow" in your GitHub OAuth App settings first.'
          : data.error || 'Could not start GitHub Device Flow.')
    );
  }

  return {
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUri: data.verification_uri || 'https://github.com/login/device',
    expiresIn: data.expires_in || 900,
    interval: Math.max(5, data.interval || 5),
  };
}

export async function pollGitHubDeviceToken(
  clientId: string,
  deviceCode: string
): Promise<
  | { status: 'pending'; interval?: number }
  | { status: 'authorized'; account: GitHubAccountStatus; accessToken: string }
> {
  const data = await postGitHubOAuthJson<{
    access_token?: string;
    error?: string;
    error_description?: string;
    interval?: number;
  }>('https://github.com/login/oauth/access_token', '/api/github/device/token', {
    client_id: clientId.trim(),
    device_code: deviceCode,
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
  });

  if (data.access_token) {
    const account = await verifyGitHubToken(data.access_token);
    return { status: 'authorized', account, accessToken: data.access_token };
  }

  if (data.error === 'authorization_pending') {
    return { status: 'pending' };
  }
  if (data.error === 'slow_down') {
    return { status: 'pending', interval: Math.max(10, data.interval || 10) };
  }
  throw new Error(data.error_description || data.error || 'Device sign-in expired or was denied.');
}

export function getGitHubAccountStatus(): GitHubAccountStatus {
  const token = getSavedGitHubToken();
  if (!token) {
    return { connected: false, login: '', maskedToken: '' };
  }
  try {
    const cached = JSON.parse(localStorage.getItem(GH_USER_KEY) || 'null') as {
      login?: string;
      name?: string;
      avatarUrl?: string;
    } | null;
    return {
      connected: Boolean(cached?.login),
      login: cached?.login || '',
      name: cached?.name,
      avatarUrl: cached?.avatarUrl,
      maskedToken: maskToken(token),
    };
  } catch {
    return { connected: false, login: '', maskedToken: maskToken(token) };
  }
}

async function ghFetch<T = unknown>(
  endpoint: string,
  init: RequestInit = {},
  overrideToken?: string
): Promise<{ ok: boolean; status: number; data: T }> {
  const token = (overrideToken ?? getSavedGitHubToken()).trim();
  if (!token) {
    throw new Error('Sign in to your GitHub account in the Connect tab (or Studio → Set) first.');
  }
  const url = endpoint.startsWith('http') ? endpoint : `${GH_API}${endpoint}`;
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    ...((init.headers as Record<string, string>) || {}),
  };

  const res = await fetch(url, { ...init, headers });
  const text = await res.text();
  let parsed: unknown = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { message: text };
    }
  }
  return { ok: res.ok, status: res.status, data: parsed as T };
}

export async function verifyGitHubToken(overrideToken?: string): Promise<GitHubAccountStatus> {
  const token = (overrideToken ?? getSavedGitHubToken()).trim();
  if (!token) {
    throw new Error('Tap "Sign in on GitHub ↗", copy the generated token, then tap "Paste & Sign In".');
  }
  const res = await ghFetch<{
    login?: string;
    name?: string;
    avatar_url?: string;
    message?: string;
  }>('/user', { method: 'GET' }, token);

  if (!res.ok || !res.data.login) {
    throw new Error(res.data.message || `GitHub authentication failed (HTTP ${res.status}).`);
  }

  saveGitHubToken(token);
  const profile = {
    login: res.data.login,
    name: res.data.name || res.data.login,
    avatarUrl: res.data.avatar_url || '',
  };
  try {
    localStorage.setItem(GH_USER_KEY, JSON.stringify(profile));
  } catch {
    // ignore
  }

  return {
    connected: true,
    login: profile.login,
    name: profile.name,
    avatarUrl: profile.avatarUrl,
    maskedToken: maskToken(token),
  };
}

export async function listGitHubRepos(overrideToken?: string): Promise<GitHubRepoSummary[]> {
  const res = await ghFetch<
    Array<{
      full_name: string;
      name: string;
      private: boolean;
      default_branch: string;
      html_url: string;
      description?: string | null;
      has_pages?: boolean;
      updated_at: string;
      owner?: { login?: string };
    }>
  >(
    '/user/repos?sort=updated&per_page=60&affiliation=owner,collaborator,organization_member',
    { method: 'GET' },
    overrideToken
  );

  if (!res.ok || !Array.isArray(res.data)) {
    const errMsg = (res.data as unknown as { message?: string })?.message;
    throw new Error(errMsg || `Failed to list GitHub repos (HTTP ${res.status}).`);
  }

  return res.data.map((r) => ({
    fullName: r.full_name,
    name: r.name,
    owner: r.owner?.login || r.full_name.split('/')[0] || '',
    private: Boolean(r.private),
    defaultBranch: r.default_branch || 'main',
    htmlUrl: r.html_url,
    description: r.description || undefined,
    hasPages: Boolean(r.has_pages),
    updatedAt: r.updated_at,
  }));
}

export async function createGitHubRepo(
  input: { name: string; description?: string; private?: boolean },
  overrideToken?: string
): Promise<GitHubRepoSummary> {
  const cleanName = input.name
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9._-]/g, '');
  if (!cleanName) {
    throw new Error('Enter a valid repository name.');
  }

  const res = await ghFetch<{
    full_name?: string;
    name?: string;
    private?: boolean;
    default_branch?: string;
    html_url?: string;
    description?: string | null;
    has_pages?: boolean;
    updated_at?: string;
    owner?: { login?: string };
    message?: string;
  }>(
    '/user/repos',
    {
      method: 'POST',
      body: JSON.stringify({
        name: cleanName,
        description: input.description || 'Built & synced with TeamAtCommand (TAC)',
        private: Boolean(input.private),
        auto_init: true,
      }),
    },
    overrideToken
  );

  if (!res.ok || !res.data.full_name) {
    throw new Error(res.data.message || `Could not create repo "${cleanName}" (HTTP ${res.status}).`);
  }

  return {
    fullName: res.data.full_name,
    name: res.data.name || cleanName,
    owner: res.data.owner?.login || res.data.full_name.split('/')[0] || '',
    private: Boolean(res.data.private),
    defaultBranch: res.data.default_branch || 'main',
    htmlUrl: res.data.html_url || `https://github.com/${res.data.full_name}`,
    description: res.data.description || undefined,
    hasPages: Boolean(res.data.has_pages),
    updatedAt: res.data.updated_at || new Date().toISOString(),
  };
}

function decodeBase64Utf8(b64: string): string {
  const clean = b64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export async function pullGitHubRepoFiles(
  repoFullName: string,
  branch?: string,
  subPath?: string,
  overrideToken?: string
): Promise<{
  files: CodeFile[];
  branch: string;
  headSha: string;
  repoFullName: string;
}> {
  const cleanRepo = repoFullName.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
  if (!cleanRepo.includes('/')) {
    throw new Error('Repository must be in "owner/repo" format.');
  }

  let targetBranch = (branch || '').trim();
  if (!targetBranch) {
    const repoInfo = await ghFetch<{ default_branch?: string; message?: string }>(
      `/repos/${cleanRepo}`,
      { method: 'GET' },
      overrideToken
    );
    if (!repoInfo.ok) {
      throw new Error(repoInfo.data.message || `Repo ${cleanRepo} not found.`);
    }
    targetBranch = repoInfo.data.default_branch || 'main';
  }

  const refRes = await ghFetch<{ object?: { sha?: string }; message?: string }>(
    `/repos/${cleanRepo}/git/ref/heads/${encodeURIComponent(targetBranch)}`,
    { method: 'GET' },
    overrideToken
  );
  if (!refRes.ok || !refRes.data.object?.sha) {
    throw new Error(
      refRes.data.message || `Branch "${targetBranch}" not found or repository is empty.`
    );
  }
  const headSha = refRes.data.object.sha;

  const treeRes = await ghFetch<{
    tree?: Array<{ path: string; type: string; sha: string; size?: number }>;
    message?: string;
  }>(
    `/repos/${cleanRepo}/git/trees/${headSha}?recursive=1`,
    { method: 'GET' },
    overrideToken
  );
  if (!treeRes.ok || !Array.isArray(treeRes.data.tree)) {
    throw new Error(treeRes.data.message || 'Could not read repository file tree.');
  }

  const cleanPrefix = (subPath || '').trim().replace(/^\/+|\/+$/g, '');
  const blobs = treeRes.data.tree
    .filter((item) => {
      if (item.type !== 'blob') return false;
      if ((item.size ?? 0) > 250_000) return false;
      if (cleanPrefix && !item.path.startsWith(`${cleanPrefix}/`)) return false;
      const rel = cleanPrefix ? item.path.slice(cleanPrefix.length + 1) : item.path;
      if (!rel || SKIP_DIRS.some((d) => rel.startsWith(d) || rel.includes(`/${d}`))) return false;
      if (BINARY_EXT.test(rel)) return false;
      return true;
    })
    .sort((a, b) => {
      const score = (p: string) =>
        p === 'index.html' ? 0 : /\.(html|tsx?|jsx?|css)$/i.test(p) ? 1 : 2;
      return score(a.path) - score(b.path);
    })
    .slice(0, 60);

  if (blobs.length === 0) {
    throw new Error('No importable source/text files found in that repository path.');
  }

  const files: CodeFile[] = [];
  const batchSize = 6;
  for (let i = 0; i < blobs.length; i += batchSize) {
    const chunk = blobs.slice(i, i + batchSize);
    const loaded = await Promise.all(
      chunk.map(async (b) => {
        const blobRes = await ghFetch<{ content?: string; encoding?: string }>(
          `/repos/${cleanRepo}/git/blobs/${b.sha}`,
          { method: 'GET' },
          overrideToken
        );
        if (!blobRes.ok || typeof blobRes.data.content !== 'string') return null;
        const relPath = cleanPrefix ? b.path.slice(cleanPrefix.length + 1) : b.path;
        const content =
          blobRes.data.encoding === 'base64'
            ? decodeBase64Utf8(blobRes.data.content)
            : blobRes.data.content;
        return {
          path: relPath,
          language: inferLanguageFromPath(relPath),
          content,
        } satisfies CodeFile;
      })
    );
    for (const item of loaded) {
      if (item) files.push(item);
    }
  }

  return { files, branch: targetBranch, headSha, repoFullName: cleanRepo };
}

export async function pushFilesToGitHub(params: {
  binding: ProjectGitHubBinding;
  projectTitle: string;
  projectGoal: string;
  files: CodeFile[];
  commitMessage?: string;
  overrideToken?: string;
}): Promise<{
  ok: boolean;
  mode: 'commit' | 'pr';
  sha: string;
  commitUrl: string;
  prUrl?: string;
  summary: string;
}> {
  const { binding, projectTitle, projectGoal, files, commitMessage, overrideToken } = params;
  const repo = binding.repo.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
  if (!repo.includes('/')) {
    throw new Error('Bind a valid GitHub repository ("owner/repo") first.');
  }
  if (!files.length) {
    throw new Error('Workspace has no files to push yet.');
  }

  const baseBranch = (binding.branch || 'main').trim();
  const prefix = (binding.targetPath || '').trim().replace(/^\/+|\/+$/g, '');

  // 1. Read branch head SHA (or auto-bootstrap if repo is brand-new & empty!)
  let refRes = await ghFetch<{ object?: { sha?: string }; message?: string }>(
    `/repos/${repo}/git/ref/heads/${encodeURIComponent(baseBranch)}`,
    { method: 'GET' },
    overrideToken
  );

  if (!refRes.ok || !refRes.data.object?.sha) {
    // Auto-bootstrap empty repository via Contents API
    const initReadme = `# ${projectTitle}\n\n${projectGoal}\n\n> Synced from TeamAtCommand (TAC).\n`;
    const bootRes = await ghFetch<{ commit?: { sha?: string }; message?: string }>(
      `/repos/${repo}/contents/README.md`,
      {
        method: 'PUT',
        body: JSON.stringify({
          message: `chore: initialize ${projectTitle}`,
          content: encodeBase64Utf8(initReadme),
          branch: baseBranch,
        }),
      },
      overrideToken
    );
    if (!bootRes.ok) {
      throw new Error(
        bootRes.data.message ||
          refRes.data.message ||
          `Could not locate or initialize branch "${baseBranch}" on ${repo}.`
      );
    }
    refRes = await ghFetch<{ object?: { sha?: string }; message?: string }>(
      `/repos/${repo}/git/ref/heads/${encodeURIComponent(baseBranch)}`,
      { method: 'GET' },
      overrideToken
    );
  }

  const baseCommitSha = refRes.data.object?.sha;
  if (!baseCommitSha) {
    throw new Error(`Could not resolve HEAD SHA for ${repo}@${baseBranch}.`);
  }

  // 2. Read base commit tree SHA
  const baseCommitRes = await ghFetch<{ tree?: { sha?: string }; message?: string }>(
    `/repos/${repo}/git/commits/${baseCommitSha}`,
    { method: 'GET' },
    overrideToken
  );
  const baseTreeSha = baseCommitRes.data.tree?.sha;
  if (!baseCommitRes.ok || !baseTreeSha) {
    throw new Error(baseCommitRes.data.message || 'Could not inspect base commit tree.');
  }

  // 3. Create new Git tree with all workspace files inline
  const treeEntries = files.map((f) => {
    const cleanRel = f.path.replace(/^\/+/, '');
    const fullPath = prefix ? `${prefix}/${cleanRel}` : cleanRel;
    return {
      path: fullPath,
      mode: '100644',
      type: 'blob',
      content: f.content,
    };
  });

  const newTreeRes = await ghFetch<{ sha?: string; message?: string }>(
    `/repos/${repo}/git/trees`,
    {
      method: 'POST',
      body: JSON.stringify({
        base_tree: baseTreeSha,
        tree: treeEntries,
      }),
    },
    overrideToken
  );
  if (!newTreeRes.ok || !newTreeRes.data.sha) {
    throw new Error(newTreeRes.data.message || 'Failed to create GitHub file tree.');
  }

  // 4. Create Git commit
  const msg = commitMessage?.trim() || `feat(tac): update ${projectTitle} (${files.length} files)`;
  const commitRes = await ghFetch<{ sha?: string; html_url?: string; message?: string }>(
    `/repos/${repo}/git/commits`,
    {
      method: 'POST',
      body: JSON.stringify({
        message: msg,
        tree: newTreeRes.data.sha,
        parents: [baseCommitSha],
      }),
    },
    overrideToken
  );
  if (!commitRes.ok || !commitRes.data.sha) {
    throw new Error(commitRes.data.message || 'Failed to create GitHub commit.');
  }
  const newCommitSha = commitRes.data.sha;
  const commitUrl = `https://github.com/${repo}/commit/${newCommitSha}`;

  // 5A. Direct Commit to target branch
  if (binding.pushMode === 'commit') {
    const updRef = await ghFetch<{ message?: string }>(
      `/repos/${repo}/git/refs/heads/${encodeURIComponent(baseBranch)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ sha: newCommitSha, force: false }),
      },
      overrideToken
    );
    if (!updRef.ok) {
      throw new Error(updRef.data.message || `Failed to update branch ${baseBranch}.`);
    }
    return {
      ok: true,
      mode: 'commit',
      sha: newCommitSha,
      commitUrl,
      summary: `Committed ${files.length} files to ${repo}@${baseBranch} (${newCommitSha.slice(0, 7)})!`,
    };
  }

  // 5B. Open Pull Request on feature branch
  const slug =
    projectTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 26) || 'update';
  const prBranch = `tac/${slug}-${Date.now().toString(36).slice(-4)}`;

  const branchRes = await ghFetch<{ message?: string }>(
    `/repos/${repo}/git/refs`,
    {
      method: 'POST',
      body: JSON.stringify({
        ref: `refs/heads/${prBranch}`,
        sha: newCommitSha,
      }),
    },
    overrideToken
  );
  if (!branchRes.ok) {
    throw new Error(branchRes.data.message || `Failed to create PR branch ${prBranch}.`);
  }

  const prRes = await ghFetch<{ html_url?: string; number?: number; message?: string }>(
    `/repos/${repo}/pulls`,
    {
      method: 'POST',
      body: JSON.stringify({
        title: `[TAC] ${projectTitle}`,
        head: prBranch,
        base: baseBranch,
        body: `### TeamAtCommand Deliverable\n\n**Goal:** ${projectGoal}\n**Files synced:** ${files.length}\n`,
      }),
    },
    overrideToken
  );
  if (!prRes.ok || !prRes.data.html_url) {
    throw new Error(prRes.data.message || 'Branch pushed, but opening Pull Request failed.');
  }

  return {
    ok: true,
    mode: 'pr',
    sha: newCommitSha,
    commitUrl,
    prUrl: prRes.data.html_url,
    summary: `Opened PR #${prRes.data.number} on ${repo}!`,
  };
}

export async function enableGitHubPages(
  binding: ProjectGitHubBinding,
  overrideToken?: string
): Promise<{ liveUrl: string; summary: string }> {
  const repo = binding.repo.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
  const [owner, repoName] = repo.split('/');
  if (!owner || !repoName) {
    throw new Error('Bind a valid "owner/repo" repository first.');
  }

  const branch = (binding.branch || 'main').trim();
  const cleanTarget = (binding.targetPath || '').trim().replace(/^\/+|\/+$/g, '');
  const pagesSourcePath = cleanTarget === 'docs' ? '/docs' : '/';

  // Check if Pages is already active
  const existing = await ghFetch<{ html_url?: string; message?: string }>(
    `/repos/${repo}/pages`,
    { method: 'GET' },
    overrideToken
  );

  let baseUrl = `https://${owner.toLowerCase()}.github.io/${repoName}/`;
  if (existing.ok && existing.data.html_url) {
    baseUrl = existing.data.html_url.endsWith('/')
      ? existing.data.html_url
      : `${existing.data.html_url}/`;
  } else {
    const createRes = await ghFetch<{ html_url?: string; message?: string }>(
      `/repos/${repo}/pages`,
      {
        method: 'POST',
        body: JSON.stringify({
          source: { branch, path: pagesSourcePath },
        }),
      },
      overrideToken
    );
    if (!createRes.ok && createRes.status !== 409) {
      throw new Error(
        createRes.data.message ||
          `Could not enable GitHub Pages (make sure ${repo} is public or supports Pages).`
      );
    }
    if (createRes.data.html_url) {
      baseUrl = createRes.data.html_url.endsWith('/')
        ? createRes.data.html_url
        : `${createRes.data.html_url}/`;
    }
  }

  const extraSub =
    cleanTarget && cleanTarget !== 'docs' ? `${cleanTarget.replace(/\/+$/, '')}/` : '';
  const liveUrl = `${baseUrl}${extraSub}`;

  return {
    liveUrl,
    summary: `GitHub Pages live site configured at ${liveUrl} (takes ~30-60s to deploy after commit)!`,
  };
}
