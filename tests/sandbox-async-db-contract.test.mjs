import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse } from 'acorn';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverRoot = path.join(projectRoot, 'src/sandbox/server');

function javascriptFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory)) {
    const file = path.join(directory, entry);
    if (statSync(file).isDirectory()) files.push(...javascriptFiles(file));
    else if (file.endsWith('.js')) files.push(file);
  }
  return files;
}

function isDatabaseCall(node) {
  if (node?.type !== 'CallExpression' || node.callee?.type !== 'MemberExpression') return false;
  const callee = node.callee;
  if (!['get', 'all'].includes(callee.property?.name)) return false;
  return callee.object?.name === 'db' || callee.object?.property?.name === 'DB';
}

test('server database rows are awaited before property access', () => {
  const violations = [];
  for (const file of javascriptFiles(serverRoot)) {
    const source = readFileSync(file, 'utf8');
    const ast = parse(source, { ecmaVersion: 'latest', sourceType: 'module', allowAwaitOutsideFunction: true });
    function visit(node) {
      if (!node || typeof node !== 'object') return;
      // A correct expression has an AwaitExpression between the call and the
      // property: (await db.get(...))?.count. A direct CallExpression here
      // means the property was read from a Promise (or from a synchronous
      // adapter without the required async contract).
      if (node.type === 'MemberExpression' && isDatabaseCall(node.object)) {
        const line = source.slice(0, node.start).split('\n').length;
        violations.push(`${path.relative(projectRoot, file)}:${line}`);
      }
      for (const [key, value] of Object.entries(node)) {
        if (['start', 'end', 'loc'].includes(key)) continue;
        if (Array.isArray(value)) for (const child of value) visit(child);
        else if (value && typeof value === 'object' && value.type) visit(value);
      }
    }
    visit(ast);
  }
  assert.deepEqual(violations, [], `direct database Promise property access: ${violations.join(', ')}`);
});
