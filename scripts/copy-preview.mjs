import { copyFileSync, lstatSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const runtimeFiles = Object.freeze([
  'index.html',
  'app.js',
  'demo-role.js',
  'look-studio.js',
  'look-studio.css',
  'icons.svg'
]);

export function copyPreviewAssets({
  sourceDir = resolve(projectRoot, 'business-finance-public'),
  destinationDir = resolve(projectRoot, 'dist', 'business-finance-public')
} = {}) {
  const source = resolve(sourceDir);
  const destination = resolve(destinationDir);

  for (const file of runtimeFiles) {
    const sourceFile = join(source, file);
    let metadata;
    try {
      metadata = lstatSync(sourceFile);
    } catch (error) {
      throw new Error(`Missing preview runtime file: ${file}`, { cause: error });
    }
    if (!metadata.isFile()) throw new Error(`Preview runtime path is not a regular file: ${file}`);

    const destinationFile = join(destination, file);
    mkdirSync(dirname(destinationFile), { recursive: true });
    copyFileSync(sourceFile, destinationFile);
  }

  return runtimeFiles.map((file) => join(destination, file));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const copiedFiles = copyPreviewAssets();
  console.log(`Copied ${copiedFiles.length} isolated preview runtime files to dist/business-finance-public/`);
}
