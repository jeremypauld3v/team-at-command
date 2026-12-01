import crypto from 'node:crypto';
import type {
  CodeFile,
  IntegrationProvider,
  ProjectRecord,
  ProjectTask,
  WorkspaceTestSummary,
} from '../../../shared/types.js';

export type FetchLike = typeof fetch;

export interface EventPayload {
  event:
    | 'project.started'
    | 'approval.requested'
    | 'qa.passed'
    | 'qa.failed'
    | 'project.completed'
    | 'github.pr_opened'
    | 'integration.test';
  companyName: string;
  title: string;
  summary: string;
  project?: ProjectRecord | null;
  qaSummary?: WorkspaceTestSummary | null;
  externalUrl?: string;
}

export interface ProviderDispatchResult {
  status: 'ok' | 'error' | 'dry_run';
  summary: string;
  externalUrl?: string;
  payloadPreview?: unknown;
}

export function signWebhookPayload(secret: string, body: string): string {
  const hmac = crypto.createHmac('sha256', secret).update(body).digest('hex');
  return `sha256=${hmac}`;
}

export function buildDiscordEmbed(payload: EventPayload) {
  const colorMap: Record<EventPayload['event'], number> = {
    'project.started': 0x1f6f78,
    'approval.requested': 0xd9822b,
    'qa.passed': 0x2d8a62,
    'qa.failed': 0xc85a32,
    'project.completed': 0x2d8a62,
    'github.pr_opened': 0x1f6f78,
    'integration.test': 0x1f6f78,
  };

  const fields: Array<{ name: string; value: string; inline?: boolean }> = [];
  if (payload.project) {
    fields.push({ name: 'Project', value: payload.project.title.slice(0, 120), inline: false });
    fields.push({
      name: 'API Spend',
      value: `$${payload.project.totalCostUsd.toFixed(4)}`,
      inline: true,
    });
  }
  if (payload.qaSummary) {
    fields.push({
      name: 'QA Suite',
      value: `${payload.qaSummary.passed ? 'PASS' : 'FAIL'} (${payload.qaSummary.passedChecks}/${payload.qaSummary.totalChecks})`,
      inline: true,
    });
  }
  if (payload.externalUrl) {
    fields.push({ name: 'Link', value: payload.externalUrl, inline: false });
  }

  return {
    username: `TeamAtCommand · ${payload.companyName}`,
    embeds: [
      {
        title: payload.title,
        description: payload.summary,
        color: colorMap[payload.event] ?? 0x1f6f78,
        fields,
        footer: { text: `TAC Event · ${payload.event}` },
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

export function buildSlackBlocks(payload: EventPayload) {
  const lines = [`*${payload.title}*`, payload.summary];
  if (payload.qaSummary) {
    lines.push(
      `• *QA:* ${payload.qaSummary.passed ? 'PASS' : 'FAIL'} (${payload.qaSummary.passedChecks}/${payload.qaSummary.totalChecks})`
    );
  }
  if (payload.externalUrl) {
    lines.push(`• *Link:* ${payload.externalUrl}`);
  }
  return {
    text: `[TAC] ${payload.title} — ${payload.summary}`,
    blocks: [
      {
        type: 'section',
        text: { type: 'mrkdwn', text: lines.join('\n') },
      },
      {
        type: 'context',
        elements: [{ type: 'mrkdwn', text: `TeamAtCommand · ${payload.companyName} · \`${payload.event}\`` }],
      },
    ],
  };
}

export async function dispatchDiscord(
  webhookUrl: string,
  payload: EventPayload,
  fetchImpl: FetchLike = fetch
): Promise<ProviderDispatchResult> {
  const body = buildDiscordEmbed(payload);
  if (!webhookUrl) {
    return {
      status: 'dry_run',
      summary: 'Dry-run preview ready (add Discord Webhook URL to deliver live).',
      payloadPreview: body,
    };
  }
  const res = await fetchImpl(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    return { status: 'error', summary: `Discord webhook returned HTTP ${res.status}` };
  }
  return { status: 'ok', summary: `Posted "${payload.title}" to Discord channel.` };
}

export async function dispatchSlack(
  webhookUrl: string,
  payload: EventPayload,
  fetchImpl: FetchLike = fetch
): Promise<ProviderDispatchResult> {
  const body = buildSlackBlocks(payload);
  if (!webhookUrl) {
    return {
      status: 'dry_run',
      summary: 'Dry-run preview ready (add Slack Incoming Webhook URL to deliver live).',
      payloadPreview: body,
    };
  }
  const res = await fetchImpl(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    return { status: 'error', summary: `Slack webhook returned HTTP ${res.status}` };
  }
  return { status: 'ok', summary: `Sent "${payload.title}" to Slack workspace.` };
}

export async function dispatchCustomWebhook(
  webhookUrl: string,
  signingSecret: string,
  payload: EventPayload,
  fetchImpl: FetchLike = fetch
): Promise<ProviderDispatchResult> {
  const bodyObj = {
    source: 'TeamAtCommand',
    timestamp: new Date().toISOString(),
    ...payload,
  };
  const bodyStr = JSON.stringify(bodyObj);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-TAC-Event': payload.event,
  };
  if (signingSecret) {
    headers['X-TAC-Signature'] = signWebhookPayload(signingSecret, bodyStr);
  }
  if (!webhookUrl) {
    return {
      status: 'dry_run',
      summary: 'Dry-run preview ready (add Webhook URL for n8n/Zapier/Make).',
      payloadPreview: { headers, body: bodyObj },
    };
  }
  const res = await fetchImpl(webhookUrl, { method: 'POST', headers, body: bodyStr });
  if (!res.ok) {
    return { status: 'error', summary: `Custom webhook returned HTTP ${res.status}` };
  }
  return { status: 'ok', summary: `Delivered "${payload.event}" webhook (HTTP ${res.status}).` };
}

export async function syncClickUpTasks(
  apiToken: string,
  listId: string,
  project: ProjectRecord,
  tasks: ProjectTask[],
  fetchImpl: FetchLike = fetch
): Promise<ProviderDispatchResult> {
  const body = {
    name: `[TAC] ${project.title}`,
    description: `Goal: ${project.goal}\n\nStages:\n${tasks
      .map((t, i) => `${i + 1}. [${t.status}] ${t.title}`)
      .join('\n')}`,
  };
  if (!apiToken || !listId) {
    return {
      status: 'dry_run',
      summary: 'Dry-run preview ready (add ClickUp API Token & List ID to sync live).',
      payloadPreview: body,
    };
  }
  const res = await fetchImpl(`https://api.clickup.com/api/v2/list/${encodeURIComponent(listId)}/task`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: apiToken,
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { id?: string; url?: string; err?: string };
  if (!res.ok) {
    return { status: 'error', summary: `ClickUp API error (${res.status}): ${data.err || 'Failed'}` };
  }
  return {
    status: 'ok',
    summary: `Synced project "${project.title}" to ClickUp List ${listId}.`,
    externalUrl: data.url,
  };
}

export async function syncTrelloCard(
  apiKey: string,
  apiToken: string,
  listId: string,
  project: ProjectRecord,
  tasks: ProjectTask[],
  fetchImpl: FetchLike = fetch
): Promise<ProviderDispatchResult> {
  const desc = `Goal: ${project.goal}\n\nSprint Stages:\n${tasks
    .map((t, i) => `- (${t.status}) 0${i + 1}. ${t.title}`)
    .join('\n')}`;
  const preview = { idList: listId, name: `[TAC] ${project.title}`, desc };
  if (!apiKey || !apiToken || !listId) {
    return {
      status: 'dry_run',
      summary: 'Dry-run preview ready (add Trello API Key, Token & List ID to sync live).',
      payloadPreview: preview,
    };
  }
  const params = new URLSearchParams({
    key: apiKey,
    token: apiToken,
    idList: listId,
    name: preview.name,
    desc,
  });
  const res = await fetchImpl(`https://api.trello.com/1/cards?${params.toString()}`, {
    method: 'POST',
  });
  const data = (await res.json().catch(() => ({}))) as { shortUrl?: string; url?: string };
  if (!res.ok) {
    return { status: 'error', summary: `Trello API returned HTTP ${res.status}` };
  }
  return {
    status: 'ok',
    summary: `Created Trello card for "${project.title}".`,
    externalUrl: data.shortUrl || data.url,
  };
}

export async function syncLinearIssue(
  apiKey: string,
  teamId: string,
  project: ProjectRecord,
  tasks: ProjectTask[],
  fetchImpl: FetchLike = fetch
): Promise<ProviderDispatchResult> {
  const query = `mutation IssueCreate($input: IssueCreateInput!) {
    issueCreate(input: $input) {
      success
      issue { id identifier url }
    }
  }`;
  const variables = {
    input: {
      teamId,
      title: `[TAC] ${project.title}`,
      description: `**Goal:** ${project.goal}\n\n**Stages:**\n${tasks
        .map((t, i) => `- [${t.status === 'completed' ? 'x' : ' '}] 0${i + 1}. ${t.title}`)
        .join('\n')}`,
    },
  };
  if (!apiKey || !teamId) {
    return {
      status: 'dry_run',
      summary: 'Dry-run preview ready (add Linear API Key & Team ID to sync live).',
      payloadPreview: variables,
    };
  }
  const res = await fetchImpl('https://api.linear.app/graphql', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: apiKey,
    },
    body: JSON.stringify({ query, variables }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    data?: { issueCreate?: { success?: boolean; issue?: { identifier?: string; url?: string } } };
    errors?: Array<{ message?: string }>;
  };
  if (!res.ok || data.errors?.length) {
    return {
      status: 'error',
      summary: `Linear API error: ${data.errors?.[0]?.message || `HTTP ${res.status}`}`,
    };
  }
  const issue = data.data?.issueCreate?.issue;
  return {
    status: 'ok',
    summary: `Created Linear issue ${issue?.identifier || ''} for "${project.title}".`,
    externalUrl: issue?.url,
  };
}

export async function pushWorkspaceToGitHubPR(params: {
  token: string;
  repo: string; // owner/repo
  baseBranch: string;
  project: ProjectRecord;
  files: CodeFile[];
  qaSummary: WorkspaceTestSummary | null;
  fetchImpl?: FetchLike;
}): Promise<ProviderDispatchResult> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const slug =
    params.project.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32) || 'tac-build';
  const branchName = `tac/${slug}-${params.project.id.slice(-4)}`;
  const prBody = [
    `## Autonomous Build by TeamAtCommand (TAC)`,
    `**Project Goal:** ${params.project.goal}`,
    `**Files Included:** ${params.files.map((f) => `\`${f.path}\``).join(', ')}`,
    params.qaSummary
      ? `**QA Suite:** ${params.qaSummary.passed ? 'PASS' : 'FAIL'} (${params.qaSummary.passedChecks}/${params.qaSummary.totalChecks} checks)`
      : '**QA Suite:** Pending',
    `**Estimated API Spend:** $${params.project.totalCostUsd.toFixed(4)}`,
  ].join('\n\n');

  if (!params.token || !params.repo || !params.repo.includes('/')) {
    return {
      status: 'dry_run',
      summary: `Dry-run PR ready for branch "${branchName}" (${params.files.length} files). Add GitHub Repo (owner/repo) & PAT in Connect tab to open a live PR.`,
      payloadPreview: {
        repo: params.repo || 'owner/repo',
        baseBranch: params.baseBranch || 'main',
        headBranch: branchName,
        filesCount: params.files.length,
        prTitle: `[TAC] ${params.project.title}`,
        prBody,
      },
    };
  }

  const [owner, repoName] = params.repo.split('/');
  const base = params.baseBranch || 'main';
  const apiBase = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}`;
  const ghHeaders = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${params.token}`,
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2022-11-28',
  };

  // 1. Get base branch ref SHA
  const refRes = await fetchImpl(`${apiBase}/git/ref/heads/${encodeURIComponent(base)}`, {
    headers: ghHeaders,
  });
  if (!refRes.ok) {
    return { status: 'error', summary: `GitHub could not read branch "${base}" on ${params.repo} (HTTP ${refRes.status}).` };
  }
  const refData = (await refRes.json()) as { object: { sha: string } };
  const baseCommitSha = refData.object.sha;

  // 2. Get base commit tree SHA
  const commitRes = await fetchImpl(`${apiBase}/git/commits/${baseCommitSha}`, { headers: ghHeaders });
  if (!commitRes.ok) {
    return { status: 'error', summary: `GitHub commit lookup failed (HTTP ${commitRes.status}).` };
  }
  const commitData = (await commitRes.json()) as { tree: { sha: string } };

  // 3. Create tree directly with inline UTF-8 content
  const treeEntries = params.files.map((f) => ({
    path: `tac-apps/${slug}/${f.path}`,
    mode: '100644',
    type: 'blob',
    content: f.content,
  }));
  const treeRes = await fetchImpl(`${apiBase}/git/trees`, {
    method: 'POST',
    headers: ghHeaders,
    body: JSON.stringify({ base_tree: commitData.tree.sha, tree: treeEntries }),
  });
  if (!treeRes.ok) {
    return { status: 'error', summary: `GitHub tree creation failed (HTTP ${treeRes.status}).` };
  }
  const treeData = (await treeRes.json()) as { sha: string };

  // 4. Create commit
  const newCommitRes = await fetchImpl(`${apiBase}/git/commits`, {
    method: 'POST',
    headers: ghHeaders,
    body: JSON.stringify({
      message: `feat(tac): ${params.project.title}`,
      tree: treeData.sha,
      parents: [baseCommitSha],
    }),
  });
  if (!newCommitRes.ok) {
    return { status: 'error', summary: `GitHub commit creation failed (HTTP ${newCommitRes.status}).` };
  }
  const newCommit = (await newCommitRes.json()) as { sha: string };

  // 5. Create branch ref
  const newRefRes = await fetchImpl(`${apiBase}/git/refs`, {
    method: 'POST',
    headers: ghHeaders,
    body: JSON.stringify({ ref: `refs/heads/${branchName}`, sha: newCommit.sha }),
  });
  if (!newRefRes.ok) {
    return { status: 'error', summary: `GitHub branch creation failed (HTTP ${newRefRes.status}).` };
  }

  // 6. Open Pull Request
  const prRes = await fetchImpl(`${apiBase}/pulls`, {
    method: 'POST',
    headers: ghHeaders,
    body: JSON.stringify({
      title: `[TAC] ${params.project.title}`,
      head: branchName,
      base,
      body: prBody,
    }),
  });
  const prData = (await prRes.json().catch(() => ({}))) as { html_url?: string; number?: number };
  if (!prRes.ok) {
    return { status: 'error', summary: `GitHub PR creation failed (HTTP ${prRes.status}).` };
  }

  return {
    status: 'ok',
    summary: `Opened GitHub PR #${prData.number ?? ''} on ${params.repo} (${params.files.length} files).`,
    externalUrl: prData.html_url,
  };
}

export const PROVIDER_CATALOG: Record<
  IntegrationProvider,
  {
    label: string;
    category: 'code' | 'pm' | 'chat' | 'automation';
    description: string;
    defaultFields: Record<string, string>;
    secretKeys: string[];
  }
> = {
  github: {
    label: 'GitHub PRs',
    category: 'code',
    description: 'Push real workspace files to a new branch & open Pull Requests (Boss-gated).',
    defaultFields: { repo: '', baseBranch: 'main' },
    secretKeys: ['token'],
  },
  discord: {
    label: 'Discord',
    category: 'chat',
    description: 'Send rich color-coded Embed alerts for Approvals, QA runs, and PRs.',
    defaultFields: { channelLabel: '#tac-office' },
    secretKeys: ['webhookUrl'],
  },
  clickup: {
    label: 'ClickUp',
    category: 'pm',
    description: 'Sync sprint projects and stage checklists into your ClickUp List.',
    defaultFields: { listId: '' },
    secretKeys: ['apiToken'],
  },
  trello: {
    label: 'Trello',
    category: 'pm',
    description: 'Create and sync sprint cards directly into your Trello Board List.',
    defaultFields: { listId: '' },
    secretKeys: ['apiKey', 'apiToken'],
  },
  slack: {
    label: 'Slack',
    category: 'chat',
    description: 'Post Block Kit status updates and approval alerts to Slack.',
    defaultFields: { channelLabel: '#engineering' },
    secretKeys: ['webhookUrl'],
  },
  linear: {
    label: 'Linear',
    category: 'pm',
    description: 'Create tracked Engineering Issues in your Linear Team automatically.',
    defaultFields: { teamId: '' },
    secretKeys: ['apiKey'],
  },
  webhook: {
    label: 'Custom Webhook',
    category: 'automation',
    description: 'Signed JSON events for n8n, Zapier, Make, Notion, or your own API.',
    defaultFields: { targetLabel: 'n8n / Zapier' },
    secretKeys: ['webhookUrl', 'signingSecret'],
  },
};
