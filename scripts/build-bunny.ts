import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';

const pkg = JSON.parse(await readFile('package.json', 'utf8')) as { version: string };
const version = process.env.WISHLIST_RELEASE_VERSION || pkg.version;
const commit = process.env.WISHLIST_RELEASE_COMMIT || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version) || !/^[a-f0-9]{40}$/.test(commit)) {
  throw new Error('Release version must be SemVer and commit must be a full Git SHA.');
}
await writeFile('dist/release.json', JSON.stringify({ version, commit, api: 1 }) + '\n');
