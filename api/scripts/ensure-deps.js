/**
 * Runs before `npm start` (the "prestart" script). Azure App Service's deploy-time build (Oryx)
 * has been skipping `npm install`, which leaves the container without node_modules and crashes
 * startup with "cross-env: not found" (exit 127). If any runtime dependency is missing, this
 * installs the production dependencies in place; when everything is already there (local dev,
 * or a restart after a good install) it does nothing and adds no startup time.
 *
 * Dev dependencies are skipped on purpose: dist-ts/ is compiled locally and shipped in the
 * deploy zip, so the server never needs TypeScript.
 */
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const pkg = require(path.join(root, 'package.json'));

// Checks the folder on disk rather than require.resolve: packages with an "exports" map (cross-env)
// refuse to resolve "<name>/package.json" even when they are installed.
const missing = Object.keys(pkg.dependencies || {}).filter(
  (name) => !fs.existsSync(path.join(root, 'node_modules', name, 'package.json')),
);

if (missing.length === 0) {
  console.log('[ensure-deps] all dependencies present');
} else {
  console.log(`[ensure-deps] ${missing.length} dependencies missing (${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ', ...' : ''}) - running npm install --omit=dev`);
  execSync('npm install --omit=dev --no-audit --no-fund', { cwd: root, stdio: 'inherit' });
  console.log('[ensure-deps] install finished');
}
