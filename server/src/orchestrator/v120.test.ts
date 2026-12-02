import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CompanyEngine } from './CompanyEngine.js';

describe('TAC v1.2.0 Import, Project Settings & Version Rollback', () => {
  it('imports files, updates per-project settings/GitHub binding, and rolls back versions non-destructively', async () => {
    const engine = new CompanyEngine('');
    const imported = await engine.importProjectFiles({
      title: 'Kape Tracker v1',
      goal: 'Track daily espresso shots',
      projectRules: 'Vanilla JS, PHP currency',
      files: [
        {
          path: 'index.html',
          language: 'html',
          content: '<!doctype html><html><body><h1>Version One</h1></body></html>',
        },
      ],
    });

    assert.ok(imported.projectId);
    const proj1 = imported.state.projects.find((p) => p.id === imported.projectId);
    assert.equal(proj1?.title, 'Kape Tracker v1');
    assert.equal(proj1?.projectRules, 'Vanilla JS, PHP currency');
    assert.equal(imported.state.workspaces[imported.projectId]?.files.length, 1);

    const v1Art = imported.state.artifacts.find(
      (a) => a.projectId === imported.projectId && a.type === 'code-bundle' && a.version === 1
    );
    assert.ok(v1Art);

    // Update project settings & GitHub binding
    const updatedSnap = engine.updateProjectSettings(imported.projectId, {
      title: 'Kape Tracker Pro',
      projectRules: 'Mobile-first, Taglish UI',
      github: {
        repo: 'jeremypauld3v/kape-tracker',
        branch: 'main',
        targetPath: 'docs',
        pushMode: 'commit',
        livePagesUrl: 'https://jeremypauld3v.github.io/kape-tracker/',
      },
    });
    const proj2 = updatedSnap.projects.find((p) => p.id === imported.projectId);
    assert.equal(proj2?.title, 'Kape Tracker Pro');
    assert.equal(proj2?.projectRules, 'Mobile-first, Taglish UI');
    assert.equal(proj2?.github?.repo, 'jeremypauld3v/kape-tracker');
    assert.equal(proj2?.github?.targetPath, 'docs');
    assert.equal(proj2?.github?.livePagesUrl, 'https://jeremypauld3v.github.io/kape-tracker/');

    // Mutate workspace file, then verify v1 rollback restores original HTML cleanly
    const edited = engine.updateWorkspaceFile(
      imported.projectId,
      'index.html',
      '<!doctype html><html><body><h1>Edited Draft</h1></body></html>'
    );
    assert.ok(edited.workspaces[imported.projectId]?.files[0]?.content.includes('Edited Draft'));

    const restored = await engine.restoreArtifactVersion(imported.projectId, v1Art.id);
    assert.ok(restored.workspaces[imported.projectId]?.files[0]?.content.includes('Version One'));

    // Cleanup test project
    engine.deleteProject(imported.projectId);
  });
});
