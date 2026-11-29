import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(webRoot, '..', '..');

const candidates = [
  path.join(webRoot, 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs'),
  path.join(repoRoot, 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs'),
];

const source = candidates.find((p) => existsSync(p));
if (!source) {
  throw new Error('Could not find pdfjs-dist/build/pdf.worker.min.mjs');
}

const targetDir = path.join(webRoot, 'public');
mkdirSync(targetDir, { recursive: true });
copyFileSync(source, path.join(targetDir, 'pdf.worker.min.mjs'));
