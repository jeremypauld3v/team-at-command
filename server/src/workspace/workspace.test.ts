import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WorkspaceManager, computeLineDiff } from './WorkspaceManager.js';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tac-ws-test-'));
const wm = new WorkspaceManager(tmpRoot);

after(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('TAC WorkspaceManager', () => {
  it('blocks path traversal outside project sandbox', () => {
    assert.throws(() => wm.safeResolveFile('proj-1', '../secrets.env'), /Unsafe file path blocked/);
    assert.throws(() => wm.safeResolveFile('proj-1', '../../etc/passwd'), /Unsafe file path blocked/);
  });

  it('writes multi-file project, computes diffs, and bundles live preview', () => {
    const res1 = wm.writeProjectFiles(
      'proj-alpha',
      [
        {
          path: 'index.html',
          language: 'html',
          content:
            '<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="styles.css"></head><body><script src="app.js"></script></body></html>',
        },
        { path: 'styles.css', language: 'css', content: 'body { color: #222; }' },
        { path: 'app.js', language: 'javascript', content: 'const ready = true;\nconsole.log(ready);' },
      ],
      'Dev'
    );

    assert.equal(res1.writtenFiles.length, 3);
    assert.equal(res1.diffs.length, 3);
    assert.ok(res1.previewHtml?.includes('body { color: #222; }'));
    assert.ok(res1.previewHtml?.includes('const ready = true;'));

    const res2 = wm.updateSingleFile('proj-alpha', 'styles.css', 'body { color: #111; background: #fff; }', 'Boss');
    assert.ok(res2.diff);
    assert.equal(res2.diff?.added, 1);
    assert.equal(res2.diff?.removed, 1);
  });

  it('runs real node --check and node --test and catches failures accurately', async () => {
    wm.writeProjectFiles(
      'proj-qa-pass',
      [
        {
          path: 'index.html',
          language: 'html',
          content:
            '<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><script type="module" src="app.js"></script></body></html>',
        },
        { path: 'core.mjs', language: 'javascript', content: 'export function add(a, b) { return a + b; }\n' },
        { path: 'app.js', language: 'javascript', content: 'import { add } from "./core.mjs";\nconsole.log(add(2, 3));\n' },
        {
          path: 'tests/core.test.mjs',
          language: 'javascript',
          content:
            'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { add } from "../core.mjs";\ntest("adds", () => assert.equal(add(2, 3), 5));\n',
        },
      ],
      'Dev'
    );

    const passRun = await wm.runVerification('proj-qa-pass', 'Tess');
    assert.equal(passRun.summary.passed, true);
    assert.equal(passRun.summary.failedChecks, 0);
    assert.ok(passRun.summary.passedChecks >= 4);

    // Introduce a real failing bug & verify Tess catches it
    wm.updateSingleFile('proj-qa-pass', 'core.mjs', 'export function add(a, b) { return a - b; }\n', 'Dev');
    const failRun = await wm.runVerification('proj-qa-pass', 'Tess');
    assert.equal(failRun.summary.passed, false);
    assert.ok(failRun.summary.failedChecks >= 1);
    assert.ok(failRun.summary.errors.some((e) => e.includes('Test failure')));
  });

  it('computes clean line diffs on edits', () => {
    const diff = computeLineDiff('app.js', 'line1\noldLine\nline3', 'line1\nnewLine\nline3', 'Dev');
    assert.equal(diff.added, 1);
    assert.equal(diff.removed, 1);
    assert.ok(diff.lines.some((l) => l.type === 'del' && l.text === 'oldLine'));
    assert.ok(diff.lines.some((l) => l.type === 'add' && l.text === 'newLine'));
  });
});
