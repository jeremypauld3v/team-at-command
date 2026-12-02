import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { WebSocketServer, WebSocket } from 'ws';
import { CompanyEngine } from './orchestrator/CompanyEngine.js';
import type {
  BlueprintId,
  BuildMode,
  CodeFile,
  ImageAttachment,
  IntegrationProvider,
  ProjectGitHubBinding,
  ProjectSettingsUpdate,
} from '../../shared/types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load root .env if present
import dotenv from 'dotenv';
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const PORT = Number(process.env.PORT || 4175);
const engine = new CompanyEngine(process.env.GEMINI_API_KEY || '');

const app = express();
app.use(cors());
app.use(express.json({ limit: '16mb' }));

// Health & State
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, app: 'TeamAtCommand (TAC)' });
});

app.get('/api/state', (_req, res) => {
  res.json(engine.getSnapshot());
});

// Switch Blueprint
app.post('/api/blueprint', (req, res) => {
  try {
    const { blueprintId } = req.body as { blueprintId: BlueprintId };
    const snap = engine.switchBlueprint(blueprintId);
    res.json(snap);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid blueprint' });
  }
});

// Update Settings
app.post('/api/settings', (req, res) => {
  try {
    const snap = engine.updateSettings(req.body ?? {});
    res.json(snap);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid settings' });
  }
});

// Test AI Provider Connection
app.post('/api/settings/test-ai', async (req, res) => {
  try {
    const result = await engine.testAiConnection(req.body ?? {});
    res.json(result);
  } catch (err) {
    res.status(400).json({
      ok: false,
      message: err instanceof Error ? err.message : 'AI connection test failed',
    });
  }
});

// Hire Custom Agent
app.post('/api/agents/hire', (req, res) => {
  try {
    const agent = engine.hireAgent(req.body ?? {});
    res.json({ agent, state: engine.getSnapshot() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not hire agent' });
  }
});

// Customize Existing Agent
app.put('/api/agents/:id', (req, res) => {
  try {
    res.json(engine.updateAgent(req.params.id, req.body ?? {}));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Update failed' });
  }
});

// Direct 1-on-1 Agent Chat
app.post('/api/agents/:id/chat', async (req, res) => {
  try {
    const { message, attachments } = req.body as {
      message: string;
      attachments?: ImageAttachment[];
    };
    const result = await engine.chatWithAgent(req.params.id, message || '', attachments);
    res.json({ ...result, state: engine.getSnapshot() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Chat failed' });
  }
});

// Launch Project
app.post('/api/projects', async (req, res) => {
  try {
    const { goal, title, buildMode, attachments } = req.body as {
      goal: string;
      title?: string;
      buildMode?: BuildMode;
      attachments?: ImageAttachment[];
    };
    const project = await engine.startProject(goal || '', title, { buildMode, attachments });
    res.json({ project, state: engine.getSnapshot() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to start project' });
  }
});

// Switch Active Project
app.post('/api/projects/:id/select', (req, res) => {
  try {
    res.json(engine.selectActiveProject(req.params.id));
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Project not found' });
  }
});

// Resume Interrupted Project Pipeline
app.post('/api/projects/:id/resume', (req, res) => {
  try {
    res.json(engine.resumeProject(req.params.id));
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Project not found' });
  }
});

// Stop / Cancel Active Stage on Project
app.post('/api/projects/:id/cancel', (req, res) => {
  try {
    res.json(engine.cancelProject(req.params.id));
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Project not found' });
  }
});

// Direct Follow-Up Iteration on Existing Project
app.post('/api/projects/:id/followup', async (req, res) => {
  try {
    const { instruction, attachments } = req.body as {
      instruction: string;
      attachments?: ImageAttachment[];
    };
    const snap = await engine.followUpProject(req.params.id, instruction || '', attachments);
    res.json({ state: snap });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Follow-up failed' });
  }
});

// 1-Tap Live Preview Runtime Error Auto-Fix
app.post('/api/projects/:id/autofix', async (req, res) => {
  try {
    const { errors } = req.body as { errors?: string[] };
    const snap = await engine.autoFixRuntimeErrors(req.params.id, errors ?? []);
    res.json({ state: snap });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Auto-fix failed' });
  }
});

// Delete Saved Project
app.delete('/api/projects/:id', (req, res) => {
  try {
    res.json(engine.deleteProject(req.params.id));
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Delete failed' });
  }
});

// Update Per-Project Settings (Title, Goal, Rules, GitHub Binding)
app.put('/api/projects/:id/settings', (req, res) => {
  try {
    const patch = req.body as ProjectSettingsUpdate;
    res.json(engine.updateProjectSettings(req.params.id, patch));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Settings update failed' });
  }
});

// Import Existing Codebase (.ZIP / Files / GitHub Repo)
app.post('/api/projects/import', async (req, res) => {
  try {
    const body = req.body as {
      title: string;
      goal?: string;
      projectRules?: string;
      files: CodeFile[];
      github?: ProjectGitHubBinding;
    };
    const out = await engine.importProjectFiles(body);
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Import failed' });
  }
});

// Restore Workspace to Previous Code-Bundle Version Snapshot
app.post('/api/projects/:id/restore-version', async (req, res) => {
  try {
    const { artifactId } = req.body as { artifactId: string };
    const snap = await engine.restoreArtifactVersion(req.params.id, artifactId || '');
    res.json(snap);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Version restore failed' });
  }
});

// Boss Direct Code Editor: Save File to Real Workspace
app.put('/api/projects/:id/files', (req, res) => {
  try {
    const { path: filePath, content } = req.body as { path: string; content: string };
    if (!filePath || typeof content !== 'string') {
      res.status(400).json({ error: 'path and content are required' });
      return;
    }
    res.json(engine.updateWorkspaceFile(req.params.id, filePath, content));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Save failed' });
  }
});

// Trigger Real Sandboxed QA Verification Suite on Demand
app.post('/api/projects/:id/test', async (req, res) => {
  try {
    const snap = await engine.runWorkspaceTests(req.params.id);
    res.json(snap);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'QA test run failed' });
  }
});

// Boss-Gated GitHub Branch & Pull Request Push
app.post('/api/projects/:id/github-pr', async (req, res) => {
  try {
    const out = await engine.pushProjectToGitHub(req.params.id);
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'GitHub PR push failed' });
  }
});

// Sync Sprint Cards to Enabled PM Tools (ClickUp, Trello, Linear)
app.post('/api/projects/:id/sync-pm', async (req, res) => {
  try {
    const out = await engine.syncProjectToPmTools(req.params.id);
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'PM sync failed' });
  }
});

// Export Project ZIP
app.get('/api/projects/:id/zip', async (req, res) => {
  try {
    const { filename, buffer } = await engine.exportProjectZip(req.params.id);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Export failed' });
  }
});

// Execution Target (Local vs Remote SSH Linux/VPS)
app.put('/api/execution', (req, res) => {
  try {
    res.json(engine.updateExecutionTarget(req.body ?? {}));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid execution target' });
  }
});

app.post('/api/execution/test', async (_req, res) => {
  try {
    res.json(await engine.testExecutionTarget());
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Execution test failed' });
  }
});

// Phase 3 Integrations Hub
app.put('/api/integrations/:provider', (req, res) => {
  try {
    const provider = req.params.provider as IntegrationProvider;
    res.json(engine.updateIntegration(provider, req.body ?? {}));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Integration update failed' });
  }
});

app.post('/api/integrations/:provider/test', async (req, res) => {
  try {
    const provider = req.params.provider as IntegrationProvider;
    res.json(await engine.testIntegration(provider));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Integration test failed' });
  }
});

// Resolve Boss Approval
app.post('/api/approvals/:id', async (req, res) => {
  try {
    const { decision, bossNote } = req.body as {
      decision: 'approve' | 'revise';
      bossNote?: string;
    };
    const snap = await engine.resolveApproval(req.params.id, decision, bossNote);
    res.json(snap);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Approval error' });
  }
});

// Company Playbook
app.post('/api/playbook', (req, res) => {
  const { rule } = req.body as { rule: string };
  if (!rule?.trim()) {
    res.status(400).json({ error: 'Rule text is required' });
    return;
  }
  engine.addPlaybookRule(rule, 'manual');
  res.json(engine.getSnapshot());
});

app.delete('/api/playbook/:id', (req, res) => {
  engine.deletePlaybookRule(req.params.id);
  res.json(engine.getSnapshot());
});

// Conference Room Standup
app.post('/api/standup/start', async (req, res) => {
  try {
    const { directive } = req.body as { directive?: string };
    const snap = await engine.callStandup(directive);
    res.json(snap);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Standup failed' });
  }
});

app.post('/api/standup/end', (_req, res) => {
  res.json(engine.endStandup());
});

// Stateless GitHub OAuth Device Flow pass-through for web browser CORS compatibility
app.post('/api/github/device/code', async (req, res) => {
  try {
    const r = await fetch('https://github.com/login/device/code', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body ?? {}),
    });
    const data = await r.json().catch(() => ({}));
    res.status(r.status).json(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Device flow request failed' });
  }
});

app.post('/api/github/device/token', async (req, res) => {
  try {
    const r = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body ?? {}),
    });
    const data = await r.json().catch(() => ({}));
    res.status(r.status).json(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Device token poll failed' });
  }
});

// Serve built client static files when available (single-port preview!)
const clientDistDir = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDistDir)) {
  app.use(express.static(clientDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
    res.sendFile(path.join(clientDistDir, 'index.html'));
  });
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  const send = (snapshot: unknown) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'state', payload: snapshot }));
    }
  };
  const unsubscribe = engine.subscribe(send);
  ws.on('close', () => unsubscribe());
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[TeamAtCommand] Server running on http://localhost:${PORT}`);
});
