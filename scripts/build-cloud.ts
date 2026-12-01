import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const source = join(root, 'cloud');
const target = join(root, 'tgcloud');
const generatedMarker = '.wishlist-generated';
const sources = new Map<string, string>();

async function collect(directory: string) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await collect(path);
    else if (entry.isFile() && path.endsWith('.ts') && !path.endsWith('.d.ts')) {
      sources.set(relative(source, path).replaceAll('\\', '/').replace(/\.ts$/, '.js'), path);
    }
  }
}

function checkImports(file: string, code: string) {
  const ast = ts.createSourceFile(file, code, ts.ScriptTarget.ES2022, false, ts.ScriptKind.JS);
  for (const node of ast.statements) {
    if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue;
    const specifier = node.moduleSpecifier;
    if (!specifier || !ts.isStringLiteral(specifier)) continue;
    const location = specifier.text;
    if (['sdk', 'sdk/db', 'sdk/api', 'sdk/fetch'].includes(location)) continue;
    const dependency = relative(target, resolve(target, dirname(file), location)).replaceAll('\\', '/');
    if (!location.startsWith('.') || !location.endsWith('.js') || !sources.has(dependency)) {
      throw new Error(`${file}: import outside Telegram modules: ${location}`);
    }
  }
}

await collect(source);
const endpoints = ['schema.js', 'endpoints/wishlist.js', 'endpoints/wishlistPreview.js', 'endpoints/wishlistAppearance.js'];
for (const path of endpoints) {
  if (!sources.has(path)) throw new Error(`Required Telegram module missing: ${path}`);
}
for (const path of sources.keys()) {
  if (!/^(schema\.js|(?:endpoints|handlers)\/[\w-]+\.js|lib\/(?:[\w-]+\/)*[\w-]+\.js)$/.test(path)) {
    throw new Error(`Unsupported Telegram module path: ${path}`);
  }
}
const sharedSources = {
  'lib/demo.js': 'src/features/wishlists/demo.ts',
  'lib/calendar.js': 'src/shared/calendar.ts',
  'lib/wish-order.js': 'src/shared/wish-order.ts',
};
for (const [module, path] of Object.entries(sharedSources)) {
  if (sources.has(module)) sources.set(module, join(root, path));
}

try {
  await stat(target);
  await readFile(join(target, generatedMarker)).catch(() => {
    throw new Error('The tgcloud directory contains user-managed files. Move it before generating the build.');
  });
} catch (error) {
  if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
}

const packageInfo: { version: string } = JSON.parse(await readFile('package.json', 'utf-8'));
const version = process.env.WISHLIST_RELEASE_VERSION || packageInfo.version;
const commit = process.env.WISHLIST_RELEASE_COMMIT || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf-8' }).trim();
if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version) || !/^[a-f0-9]{40}$/.test(commit)) {
  throw new Error('Release version must be SemVer and commit must be a full Git SHA.');
}
const staging = await mkdtemp(join(root, '.tgcloud-build-'));
try {
  for (const [file, path] of sources) {
    const text = await readFile(path, 'utf-8');
    const output = ts.transpileModule(text, {
      fileName: path, reportDiagnostics: true,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        rewriteRelativeImportExtensions: true,
        verbatimModuleSyntax: true,
        removeComments: true,
      },
    });
    if (output.diagnostics?.some(item => item.category === ts.DiagnosticCategory.Error)) {
      throw new Error(output.diagnostics.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));
    }
    checkImports(file, output.outputText);
    const destination = join(staging, file);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, output.outputText);
  }
  await writeFile(join(staging, generatedMarker), 'Generated from cloud/ by npm run build:cloud.\n');
  await rm(target, { recursive: true, force: true });
  await rename(staging, target);
  await writeFile('dist/release.json', JSON.stringify({ version, commit, api: 1 }) + '\n');
  console.log(`Telegram Serverless artifact ready: ${version} (${commit.slice(0, 12)}), ${sources.size} modules.`);
} finally {
  await rm(staging, { recursive: true, force: true });
}
