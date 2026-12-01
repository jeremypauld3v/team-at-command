import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import type {
  CodeFile,
  FileDiffEntry,
  FileDiffLine,
  TerminalLogEntry,
  WorkspaceTestSummary,
} from '../../../shared/types.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_WORKSPACES_ROOT = path.resolve(__dirname, '../../../workspaces');

function uid(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

export function detectLanguage(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.html':
    case '.htm':
      return 'html';
    case '.css':
      return 'css';
    case '.js':
    case '.mjs':
    case '.cjs':
      return 'javascript';
    case '.ts':
    case '.tsx':
      return 'typescript';
    case '.json':
      return 'json';
    case '.md':
      return 'markdown';
    default:
      return 'text';
  }
}

export function computeLineDiff(
  filePath: string,
  oldText: string | null,
  newText: string,
  author: string
): FileDiffEntry {
  const timestamp = new Date().toISOString();

  if (oldText === null) {
    const newLines = newText.split('\n');
    const previewLines: FileDiffLine[] = newLines.slice(0, 60).map((text) => ({
      type: 'add',
      text,
    }));
    if (newLines.length > 60) {
      previewLines.push({
        type: 'same',
        text: `... (+${newLines.length - 60} more lines)`,
      });
    }
    return {
      path: filePath,
      added: newLines.length,
      removed: 0,
      lines: previewLines,
      timestamp,
      author,
    };
  }

  const a = oldText.split('\n');
  const b = newText.split('\n');

  // Guard LCS matrix size for very large files
  const maxLcs = 400;
  let rawLines: FileDiffLine[] = [];

  if (a.length <= maxLcs && b.length <= maxLcs) {
    const n = a.length;
    const m = b.length;
    const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        if (a[i] === b[j]) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) {
        rawLines.push({ type: 'same', text: a[i] });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        rawLines.push({ type: 'del', text: a[i] });
        i++;
      } else {
        rawLines.push({ type: 'add', text: b[j] });
        j++;
      }
    }
    while (i < n) {
      rawLines.push({ type: 'del', text: a[i++] });
    }
    while (j < m) {
      rawLines.push({ type: 'add', text: b[j++] });
    }
  } else {
    rawLines = [
      ...a.slice(0, 40).map((text): FileDiffLine => ({ type: 'del', text })),
      ...b.slice(0, 40).map((text): FileDiffLine => ({ type: 'add', text })),
    ];
  }

  const added = rawLines.filter((l) => l.type === 'add').length;
  const removed = rawLines.filter((l) => l.type === 'del').length;

  // Keep changed lines + 2 lines of surrounding context
  const keep = new Array(rawLines.length).fill(false);
  for (let idx = 0; idx < rawLines.length; idx++) {
    if (rawLines[idx].type !== 'same') {
      for (let k = Math.max(0, idx - 2); k <= Math.min(rawLines.length - 1, idx + 2); k++) {
        keep[k] = true;
      }
    }
  }

  const compacted: FileDiffLine[] = [];
  let skipping = false;
  for (let idx = 0; idx < rawLines.length; idx++) {
    if (keep[idx]) {
      skipping = false;
      compacted.push(rawLines[idx]);
    } else if (!skipping && compacted.length > 0) {
      skipping = true;
      compacted.push({ type: 'same', text: '···' });
    }
  }

  return {
    path: filePath,
    added,
    removed,
    lines: compacted.slice(0, 120),
    timestamp,
    author,
  };
}

export class WorkspaceManager {
  private workspacesRoot: string;

  constructor(workspacesRoot = DEFAULT_WORKSPACES_ROOT) {
    this.workspacesRoot = path.resolve(workspacesRoot);
    fs.mkdirSync(this.workspacesRoot, { recursive: true });
  }

  getProjectDir(projectId: string): string {
    const safeId = projectId.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeId) throw new Error('Invalid project ID');
    const dir = path.resolve(this.workspacesRoot, safeId);
    if (!dir.startsWith(this.workspacesRoot + path.sep)) {
      throw new Error('Workspace path escape blocked');
    }
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  safeResolveFile(projectId: string, relPath: string): { absPath: string; normalized: string } {
    const clean = relPath.replace(/\\/g, '/').replace(/^\/+/, '').trim();
    if (!clean || clean.includes('\0') || clean.split('/').includes('..')) {
      throw new Error(`Unsafe file path blocked: "${relPath}"`);
    }
    const projectDir = this.getProjectDir(projectId);
    const absPath = path.resolve(projectDir, clean);
    if (absPath !== projectDir && !absPath.startsWith(projectDir + path.sep)) {
      throw new Error(`Path traversal blocked: "${relPath}"`);
    }
    return { absPath, normalized: clean };
  }

  writeProjectFiles(
    projectId: string,
    files: CodeFile[],
    author: string
  ): { rootPath: string; writtenFiles: CodeFile[]; diffs: FileDiffEntry[]; previewHtml: string | null } {
    const rootPath = this.getProjectDir(projectId);
    const diffs: FileDiffEntry[] = [];

    for (const file of files) {
      const { absPath, normalized } = this.safeResolveFile(projectId, file.path);
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      const prevContent = fs.existsSync(absPath) ? fs.readFileSync(absPath, 'utf8') : null;
      const nextContent = file.content;

      if (prevContent !== nextContent) {
        fs.writeFileSync(absPath, nextContent, 'utf8');
        diffs.push(computeLineDiff(normalized, prevContent, nextContent, author));
      }
    }

    const writtenFiles = this.readWorkspaceFiles(projectId);
    const previewHtml = this.buildPreviewHtml(writtenFiles);
    return { rootPath, writtenFiles, diffs, previewHtml };
  }

  updateSingleFile(
    projectId: string,
    filePath: string,
    content: string,
    author = 'Boss'
  ): { rootPath: string; files: CodeFile[]; diff: FileDiffEntry | null; previewHtml: string | null } {
    const rootPath = this.getProjectDir(projectId);
    const { absPath, normalized } = this.safeResolveFile(projectId, filePath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    const prevContent = fs.existsSync(absPath) ? fs.readFileSync(absPath, 'utf8') : null;

    let diff: FileDiffEntry | null = null;
    if (prevContent !== content) {
      fs.writeFileSync(absPath, content, 'utf8');
      diff = computeLineDiff(normalized, prevContent, content, author);
    }

    const files = this.readWorkspaceFiles(projectId);
    const previewHtml = this.buildPreviewHtml(files);
    return { rootPath, files, diff, previewHtml };
  }

  readWorkspaceFiles(projectId: string): CodeFile[] {
    const rootPath = this.getProjectDir(projectId);
    const collected: CodeFile[] = [];

    const walk = (dir: string) => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name === 'node_modules' || entry.name === '.git') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.isFile()) {
          const rel = path.relative(rootPath, full).replace(/\\/g, '/');
          const content = fs.readFileSync(full, 'utf8');
          collected.push({
            path: rel,
            language: detectLanguage(rel),
            content,
          });
        }
      }
    };

    walk(rootPath);
    // Stable ordering: index.html first, then css, js, tests, readme
    const rank = (p: string) => {
      if (p === 'index.html') return 0;
      if (p.endsWith('.css')) return 1;
      if (p === 'core.js' || p === 'core.mjs') return 2;
      if (p.endsWith('.js') && !p.includes('test')) return 3;
      if (p.includes('test')) return 4;
      if (p.endsWith('.md')) return 5;
      return 6;
    };
    return collected.sort((a, b) => rank(a.path) - rank(b.path) || a.path.localeCompare(b.path));
  }

  /**
   * Bundles multi-file HTML/CSS/JS workspace into a single runnable srcDoc for Live Preview.
   * Strips ESM `export` keywords cleanly when inlining browser scripts so dual Browser+Node modules work!
   */
  buildPreviewHtml(files: CodeFile[]): string | null {
    const indexFile = files.find((f) => f.path === 'index.html');
    if (!indexFile) return null;

    const byPath = new Map(files.map((f) => [f.path.replace(/^\.\//, ''), f.content]));
    let html = indexFile.content;

    // Inline local stylesheets: <link rel="stylesheet" href="styles.css">
    html = html.replace(
      /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*\/?>/gi,
      (match, href: string) => {
        const key = href.replace(/^\.\//, '');
        const css = byPath.get(key);
        return css !== undefined ? `<style data-file="${key}">\n${css}\n</style>` : match;
      }
    );

    // Inline local scripts: <script src="app.js"></script>
    html = html.replace(
      /<script\b([^>]*)src=["']([^"']+)["']([^>]*)>\s*<\/script>/gi,
      (match, before: string, src: string, after: string) => {
        const key = src.replace(/^\.\//, '');
        const js = byPath.get(key);
        if (js === undefined) return match;
        const attrs = `${before} ${after}`.toLowerCase();
        // If it's a non-module script or imports local core.js, inline smoothly
        const cleanedJs = js
          .replace(/^\s*import\s+[^;]+from\s+['"]\.\/[^'"]+['"];?\s*$/gm, '')
          .replace(/^\s*export\s+(?=(?:function|const|let|var|class)\b)/gm, '');
        if (attrs.includes('type="module"') || attrs.includes("type='module'")) {
          // Inline core.js before module script if referenced
          const coreMatch = js.match(/from\s+['"]\.\/([^'"]+)['"]/);
          const coreContent = coreMatch?.[1] ? byPath.get(coreMatch[1]) : undefined;
          const coreCleaned = coreContent
            ? coreContent.replace(/^\s*export\s+(?=(?:function|const|let|var|class)\b)/gm, '') + '\n'
            : '';
          return `<script data-file="${key}">\n${coreCleaned}${cleanedJs}\n</script>`;
        }
        return `<script data-file="${key}">\n${cleanedJs}\n</script>`;
      }
    );

    const bridgeScript = `<script data-tac-bridge="1">(function(){function s(m,u,l){try{window.parent.postMessage({type:"tac-preview-error",message:String(m||"Runtime error"),source:String(u||""),line:Number(l||0)},"*");}catch(_e){}}window.addEventListener("error",function(e){s(e.message||(e.error&&e.error.message)||"Uncaught error",e.filename||"",e.lineno||0);});window.addEventListener("unhandledrejection",function(e){var r=e.reason;s("Unhandled Promise rejection: "+(r&&r.message?r.message:String(r)),"",0);});var ce=console.error;console.error=function(){try{var p=[];for(var i=0;i<arguments.length;i++){var a=arguments[i];p.push(a instanceof Error?(a.stack||a.message):typeof a==="object"?JSON.stringify(a):String(a));}s(p.join(" "),"console.error",0);}catch(_e){}if(ce)return ce.apply(console,arguments);};})();</script>`;
    if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head[^>]*>/i, (m) => `${m}\n${bridgeScript}`);
    } else {
      html = `${bridgeScript}\n${html}`;
    }

    return html;
  }

  /**
   * Executes real sandboxed QA verification inside the workspace directory:
   * 1. HTML structure & local asset reference check
   * 2. `node --check` JS/MJS syntax validation on every script
   * 3. `node --test` execution on all `*.test.mjs` / `*.test.js` files
   */
  async runVerification(
    projectId: string,
    agentName = 'Tess'
  ): Promise<{ summary: WorkspaceTestSummary; logs: TerminalLogEntry[] }> {
    const projectDir = this.getProjectDir(projectId);
    const files = this.readWorkspaceFiles(projectId);
    const logs: TerminalLogEntry[] = [];
    const errors: string[] = [];
    let totalChecks = 0;
    let passedChecks = 0;

    // 1. HTML & Mobile Readiness Check
    totalChecks += 1;
    const htmlStart = Date.now();
    const indexFile = files.find((f) => f.path === 'index.html');
    const htmlIssues: string[] = [];
    if (!indexFile) {
      htmlIssues.push('Missing index.html entry point.');
    } else {
      if (!/name=["']viewport["']/i.test(indexFile.content)) {
        htmlIssues.push('Missing <meta name="viewport"> for mobile responsiveness.');
      }
      // Verify local href/src references exist
      const refRegex = /(?:src|href)=["'](\.?\/?[^"':#?]+?\.(?:css|js|mjs))["']/gi;
      let m: RegExpExecArray | null;
      while ((m = refRegex.exec(indexFile.content)) !== null) {
        const refPath = m[1].replace(/^\.\//, '');
        if (!refPath.startsWith('http') && !files.some((f) => f.path === refPath)) {
          htmlIssues.push(`Broken local asset reference in index.html: "${refPath}" not found.`);
        }
      }
    }

    if (htmlIssues.length === 0) {
      passedChecks += 1;
      logs.push({
        id: uid('term'),
        projectId,
        agentName,
        command: 'tac-check html --mobile-viewport --asset-links index.html',
        output: `PASS: index.html verified (${files.length} files in workspace, viewport meta & asset links OK).`,
        status: 'pass',
        durationMs: Date.now() - htmlStart,
        timestamp: new Date().toISOString(),
      });
    } else {
      errors.push(...htmlIssues);
      logs.push({
        id: uid('term'),
        projectId,
        agentName,
        command: 'tac-check html --mobile-viewport --asset-links index.html',
        output: `FAIL:\n- ${htmlIssues.join('\n- ')}`,
        status: 'fail',
        durationMs: Date.now() - htmlStart,
        timestamp: new Date().toISOString(),
      });
    }

    const sandboxEnv: NodeJS.ProcessEnv = {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      LANG: process.env.LANG,
    };

    // 2. Real Node.js syntax checks (`node --check`) on every JS/MJS file
    const jsFiles = files.filter((f) => f.path.endsWith('.js') || f.path.endsWith('.mjs'));
    for (const jf of jsFiles) {
      totalChecks += 1;
      const t0 = Date.now();
      const { absPath } = this.safeResolveFile(projectId, jf.path);
      const looksLikeEsm =
        jf.path.endsWith('.mjs') || /^\s*(?:import|export)\b/m.test(jf.content);
      try {
        if (looksLikeEsm) {
          await this.checkEsmSyntax(jf.content, projectDir, sandboxEnv);
        } else {
          await execFileAsync(process.execPath, ['--check', absPath], {
            cwd: projectDir,
            env: sandboxEnv,
            timeout: 8000,
          });
        }
        passedChecks += 1;
        logs.push({
          id: uid('term'),
          projectId,
          agentName,
          command: looksLikeEsm
            ? `node --input-type=module --check ${jf.path}`
            : `node --check ${jf.path}`,
          output: `PASS: ${jf.path} syntax is valid.`,
          status: 'pass',
          durationMs: Date.now() - t0,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        const stderr =
          (err as { stderr?: string; message?: string })?.stderr?.trim() ||
          (err instanceof Error ? err.message : String(err));
        errors.push(`Syntax error in ${jf.path}: ${stderr}`);
        logs.push({
          id: uid('term'),
          projectId,
          agentName,
          command: looksLikeEsm
            ? `node --input-type=module --check ${jf.path}`
            : `node --check ${jf.path}`,
          output: `FAIL: ${stderr}`,
          status: 'fail',
          durationMs: Date.now() - t0,
          timestamp: new Date().toISOString(),
        });
      }
    }

    // 3. Real Automated Unit Tests (`node --test`)
    const testFiles = files.filter(
      (f) => f.path.endsWith('.test.mjs') || f.path.endsWith('.test.js')
    );
    for (const tf of testFiles) {
      totalChecks += 1;
      const t0 = Date.now();
      const { absPath } = this.safeResolveFile(projectId, tf.path);
      try {
        const { stdout, stderr } = await execFileAsync(process.execPath, ['--test', absPath], {
          cwd: projectDir,
          env: sandboxEnv,
          timeout: 10000,
        });
        const out = [stdout, stderr].filter(Boolean).join('\n').trim();
        const hasTapFailure = /^not ok\s/m.test(out) || /# fail [1-9]/m.test(out);
        if (hasTapFailure) {
          throw Object.assign(new Error('Test assertions failed'), { stdout, stderr });
        }
        passedChecks += 1;
        logs.push({
          id: uid('term'),
          projectId,
          agentName,
          command: `node --test ${tf.path}`,
          output: out.slice(0, 1400) || `PASS: ${tf.path}`,
          status: 'pass',
          durationMs: Date.now() - t0,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        const e = err as { stdout?: string; stderr?: string; message?: string };
        const combined = [e.stdout, e.stderr, e.message].filter(Boolean).join('\n').trim();
        errors.push(`Test failure in ${tf.path}:\n${combined.slice(0, 700)}`);
        logs.push({
          id: uid('term'),
          projectId,
          agentName,
          command: `node --test ${tf.path}`,
          output: combined.slice(0, 1400),
          status: 'fail',
          durationMs: Date.now() - t0,
          timestamp: new Date().toISOString(),
        });
      }
    }

    const summary: WorkspaceTestSummary = {
      passed: errors.length === 0,
      totalChecks,
      passedChecks,
      failedChecks: totalChecks - passedChecks,
      errors,
      ranAt: new Date().toISOString(),
    };

    return { summary, logs };
  }

  private checkEsmSyntax(
    code: string,
    cwd: string,
    env: NodeJS.ProcessEnv
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['--input-type=module', '--check'], {
        cwd,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let stderr = '';
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error('Syntax check timed out after 8s'));
      }, 8000);

      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8');
      });
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', (exitCode) => {
        clearTimeout(timer);
        if (exitCode === 0) resolve();
        else reject(new Error(stderr.trim() || `Exited with code ${exitCode}`));
      });

      child.stdin.write(code);
      child.stdin.end();
    });
  }
}
