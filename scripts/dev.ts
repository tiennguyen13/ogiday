import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const run = (...args: string[]) => spawn(process.execPath, args, { cwd: root, stdio: 'inherit' });

// Vite chỉ nghe trên localhost. Nó chuyển tiếp API từ 127.0.0.1, nên nếu mở ra LAN
// thì mọi máy sẽ bị coi là máy host.
const children = [
  run('--watch', 'src/server/main.ts'),
  run('node_modules/vite/bin/vite.js', '--host', 'localhost', '--strictPort'),
];

const stop = () => children.forEach((child) => child.kill('SIGTERM'));
for (const child of children) child.once('exit', stop);
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
