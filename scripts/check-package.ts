import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

interface PackResult {
  name: string;
  version: string;
  files: { path: string }[];
}

const ROOT_FILES = ['package.json', 'README.md', 'LICENSE', 'THIRD_PARTY_NOTICES'];
const REQUIRED_FILES = [...ROOT_FILES, 'dist/index.js'];

const output = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
  encoding: 'utf8',
});
const [pack] = JSON.parse(output) as PackResult[];
if (!pack) throw new Error('npm pack returned no result');

const files = pack.files.map(file => file.path);
const errors: string[] = [];

for (const file of REQUIRED_FILES) {
  if (!files.includes(file)) errors.push(`missing ${file}`);
}
for (const file of files) {
  if (!file.startsWith('dist/') && !ROOT_FILES.includes(file)) errors.push(`unexpected ${file}`);
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { bin: Record<string, string> };
for (const binPath of Object.values(pkg.bin)) {
  const normalized = binPath.replace(/^\.\//, '');
  if (!files.includes(normalized)) {
    errors.push(`bin ${binPath} not in package`);
  } else if (!readFileSync(normalized, 'utf8').startsWith('#!/usr/bin/env node\n')) {
    errors.push(`bin ${binPath} has no node shebang`);
  }
}

const notices = readFileSync('THIRD_PARTY_NOTICES', 'utf8');
const runtimeDeps = execFileSync('npm', ['ls', '--omit=dev', '--all', '--parseable'], {
  encoding: 'utf8',
})
  .trim()
  .split('\n')
  .slice(1)
  .map(dir => (JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')) as { name: string }).name);
for (const dep of new Set(runtimeDeps)) {
  if (!notices.includes(dep))
    errors.push(`runtime dependency ${dep} missing from THIRD_PARTY_NOTICES`);
}

if (errors.length > 0) {
  process.stderr.write(`Package check failed for ${pack.name}@${pack.version}:\n`);
  for (const error of errors) process.stderr.write(`- ${error}\n`);
  process.exit(1);
}
process.stdout.write(`${pack.name}@${pack.version}: ${files.length} files OK\n`);
