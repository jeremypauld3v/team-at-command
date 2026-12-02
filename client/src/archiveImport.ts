import type { CodeFile } from '../../shared/types';
import { inferLanguageFromPath } from './githubClient';

const IGNORED_PARTS = ['__MACOSX/', 'node_modules/', '.git/', 'dist/', 'build/', '.DS_Store'];
const BINARY_RE = /\.(png|jpe?g|gif|webp|ico|pdf|apk|aab|woff2?|ttf|eot|mp3|mp4|mov|wasm|sqlite3?|db)$/i;

export async function extractCodeFilesFromUpload(
  inputFiles: FileList | File[]
): Promise<{ files: CodeFile[]; suggestedTitle: string }> {
  const list = Array.from(inputFiles);
  if (!list.length) {
    throw new Error('Select a .zip archive or code files first.');
  }

  const zipFile = list.find((f) => f.name.toLowerCase().endsWith('.zip'));
  if (zipFile) {
    const JSZipMod = await import('jszip');
    const JSZip = JSZipMod.default || JSZipMod;
    const zip = await JSZip.loadAsync(zipFile);
    const rawEntries: Array<{ path: string; entry: import('jszip').JSZipObject }> = [];

    zip.forEach((relPath, entry) => {
      if (entry.dir) return;
      const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
      if (!normalized) return;
      if (IGNORED_PARTS.some((ig) => normalized.includes(ig))) return;
      if (BINARY_RE.test(normalized)) return;
      rawEntries.push({ path: normalized, entry });
    });

    if (!rawEntries.length) {
      throw new Error('No editable code/text files found inside that .zip archive.');
    }

    // Strip common single top-level directory wrapper if all files share one
    const firstSegments = new Set(
      rawEntries.map((r) => (r.path.includes('/') ? r.path.split('/')[0] : ''))
    );
    const sharedRoot =
      firstSegments.size === 1 && !firstSegments.has('')
        ? Array.from(firstSegments)[0]
        : '';

    const out: CodeFile[] = [];
    for (const item of rawEntries.slice(0, 65)) {
      const cleanPath = sharedRoot ? item.path.slice(sharedRoot.length + 1) : item.path;
      if (!cleanPath) continue;
      const content = await item.entry.async('string');
      if (content.length > 320_000) continue;
      out.push({
        path: cleanPath,
        language: inferLanguageFromPath(cleanPath),
        content,
      });
    }

    if (!out.length) {
      throw new Error('Extracted .zip files were empty or exceeded size limits.');
    }

    const baseName = zipFile.name.replace(/\.zip$/i, '').replace(/[-_]+/g, ' ').trim();
    return {
      files: out,
      suggestedTitle: baseName || sharedRoot || 'Imported Project',
    };
  }

  // Direct multi-file code upload
  const out: CodeFile[] = [];
  for (const f of list.slice(0, 50)) {
    if (BINARY_RE.test(f.name) || f.size > 320_000) continue;
    const content = await f.text();
    const rel =
      (f as File & { webkitRelativePath?: string }).webkitRelativePath?.replace(/^[^/]+\//, '') ||
      f.name;
    out.push({
      path: rel,
      language: inferLanguageFromPath(rel),
      content,
    });
  }

  if (!out.length) {
    throw new Error('No supported text/code files selected.');
  }

  const firstBase = list[0].name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
  return {
    files: out,
    suggestedTitle: firstBase && firstBase.toLowerCase() !== 'index' ? firstBase : 'Imported Web App',
  };
}
