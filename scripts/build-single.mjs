/**
 * 단일 HTML 파일 빌드: dist-single/index.html → ../../downloads/taxi-call-demo.html
 * 서버 없이 브라우저에서 바로 열어 테스트할 수 있습니다.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const outFile = resolve(root, 'dist-single/index.html');
const target = resolve(root, '../../downloads/taxi-call-demo.html');

console.log('[build-single] vite build (SINGLEFILE=true)');
execFileSync('npx', ['vite', 'build'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, SINGLEFILE: 'true' },
});

if (!existsSync(outFile)) {
  throw new Error(`빌드 산출물을 찾을 수 없습니다: ${outFile}`);
}

mkdirSync(dirname(target), { recursive: true });
copyFileSync(outFile, target);

const size = (statSync(target).size / 1024).toFixed(0);
console.log(`[build-single] 완료 → ${target} (${size} KB)`);
