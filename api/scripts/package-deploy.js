/**
 * Builds api/.deploy - a ready-to-run copy of the API (compiled dist-ts + production node_modules)
 * that "Deploy to Web App" uploads as-is. Run automatically by VS Code before every deploy
 * (appService.preDeployTask -> .vscode/tasks.json "package-api"), or by hand: npm run package:deploy
 *
 * Why: letting Azure build (Oryx) meant writing ~16,000 node_modules files onto App Service's
 * network-backed /home on every deploy, which took 15+ minutes. With WEBSITE_RUN_FROM_PACKAGE=1 the
 * uploaded zip is mounted directly, so nothing is installed or extracted on the server.
 *
 * Safe to ship Windows-installed packages to Linux: no dependency has a native (.node) addon, and
 * scripts/start.js starts the app with plain `node` (no node_modules/.bin shims needed).
 * node_modules is only reinstalled when package-lock.json changes, so repeat deploys are quick.
 */
const { execSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.join(root, '.deploy');

// Top-level entries never shipped: build inputs, dev tooling, and the output folder itself.
const SKIP = new Set(['.deploy', 'node_modules', 'src-ts', 'scratch', 'tsconfig.tsbuildinfo', '.gitignore', '.deployment']);

const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: 'inherit' });

console.log('[package] compiling TypeScript (dist-ts)...');
run('npm run build', root);

fs.mkdirSync(out, { recursive: true });

// Fresh copy of the app files; node_modules and the lock hash survive between runs.
for (const entry of fs.readdirSync(out)) {
  if (entry !== 'node_modules' && entry !== '.lockhash') fs.rmSync(path.join(out, entry), { recursive: true, force: true });
}
for (const entry of fs.readdirSync(root)) {
  if (SKIP.has(entry)) continue;
  fs.cpSync(path.join(root, entry), path.join(out, entry), { recursive: true });
}

const lock = fs.readFileSync(path.join(root, 'package-lock.json'));
const hash = crypto.createHash('sha256').update(lock).digest('hex');
const hashFile = path.join(out, '.lockhash');
const previous = fs.existsSync(hashFile) ? fs.readFileSync(hashFile, 'utf8') : '';

if (previous !== hash || !fs.existsSync(path.join(out, 'node_modules'))) {
  console.log('[package] package-lock.json changed - installing production dependencies...');
  fs.rmSync(path.join(out, 'node_modules'), { recursive: true, force: true });
  run('npm ci --omit=dev --ignore-scripts --no-audit --no-fund', out);
  fs.writeFileSync(hashFile, hash);
} else {
  console.log('[package] dependencies unchanged - reusing node_modules');
}

console.log(`[package] ready: ${out}`);
