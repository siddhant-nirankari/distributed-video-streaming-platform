const { spawn, execSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');

// 1. Start Docker containers
console.log('🐳 Starting Docker containers (mongo, redis, kafka)...');
try {
  execSync('docker start mongo redis kafka', { stdio: 'inherit' });
} catch {
  console.log('⚠️  Docker failed to start containers. Open Docker Desktop first, then re-run.');
  process.exit(1);
}

// 2. Locate the storage-node launcher inside "ourcloud"
function findStorageService() {
  const base = path.join(__dirname, 'ourcloud');
  if (!fs.existsSync(base)) return null;

  const candidates = [
    base,
    ...fs
      .readdirSync(base, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name !== 'node_modules')
      .map((d) => path.join(base, d.name)),
  ];

  for (const dir of candidates) {
    const startNodes = fs.readdirSync(dir).find((f) => /^start-.*\.js$/i.test(f));
    if (startNodes) return { cwd: dir, args: [startNodes] };

    const pkgPath = path.join(dir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (pkg.scripts?.dev) return { cwd: dir, args: [npmCli, 'run', 'dev'] };
      if (pkg.scripts?.start) return { cwd: dir, args: [npmCli, 'start'] };
    }

    if (fs.existsSync(path.join(dir, 'index.js'))) return { cwd: dir, args: ['index.js'] };
  }

  console.warn(`⚠️  Files inside ourcloud: ${fs.readdirSync(base).join(', ')}`);
  return null;
}

const storageSvc = findStorageService();

// 3. Define all services
const services = [
  ...(storageSvc ? [{ name: 'STORAGE ', cwd: storageSvc.cwd, args: storageSvc.args, color: '\x1b[36m' }] : []),
  { name: 'GATEWAY ', cwd: path.join(__dirname, 'gateway'),           args: [npmCli, 'run', 'dev'], color: '\x1b[32m' },
  { name: 'WORKER  ', cwd: path.join(__dirname, 'processing-worker'), args: [npmCli, 'run', 'dev'], color: '\x1b[33m' },
  { name: 'MAINT   ', cwd: path.join(__dirname, 'maintenance'),       args: [npmCli, 'run', 'dev'], color: '\x1b[35m' },
  { name: 'DASH    ', cwd: path.join(__dirname, 'dashboard'),         args: [npmCli, 'run', 'dev'], color: '\x1b[34m' },
  { name: 'DEMO    ', cwd: path.join(__dirname, 'aman-demo'),         args: [npmCli, 'run', 'dev'], color: '\x1b[90m' },
];

const reset = '\x1b[0m';
const children = [];

// 4. Spawn every service with color-coded logs
for (const svc of services) {
  if (!fs.existsSync(svc.cwd)) {
    console.warn(`⚠️  Skipping [${svc.name.trim()}]: folder not found.`);
    continue;
  }

  const child = spawn(process.execPath, svc.args, {
    cwd: svc.cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  child.on('error', (err) => console.error(`❌ [${svc.name.trim()}] failed:`, err.message));

  const prefix = `${svc.color}[${svc.name}]${reset} `;
  child.stdout.on('data', (data) => {
    data.toString().trimEnd().split('\n').forEach((line) => console.log(prefix + line));
  });
  child.stderr.on('data', (data) => {
    data.toString().trimEnd().split('\n').forEach((line) => console.error(prefix + line));
  });

  children.push(child);
}

console.log('\n🚀 All services launching!');
console.log('   → Dashboard: http://localhost:5173');
console.log('   → Demo App:  http://localhost:4000');
console.log('   → Gateway:   http://localhost:3000\n');

// 5. Clean shutdown on Ctrl + C
process.on('SIGINT', () => {
  console.log('\n🛑 Shutting down all services...');
  children.forEach((c) => c.kill());
  process.exit();
});