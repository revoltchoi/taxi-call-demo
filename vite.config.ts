import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * 두 가지 빌드 모드를 지원합니다.
 *  - 기본(npm run build): dist/ 에 일반 정적 파일 (GitHub Pages 용, base './')
 *  - 단일 파일(npm run build:single): dist-single/index.html 하나로 인라인 (파일 하나로 열기)
 */
export default defineConfig(() => {
  const single = process.env.SINGLEFILE === 'true';

  return {
    base: './',
    plugins: [react(), ...(single ? [viteSingleFile()] : [])],
    build: single
      ? {
          outDir: 'dist-single',
          emptyOutDir: true,
          target: 'es2020',
          cssCodeSplit: false,
          assetsInlineLimit: 100_000_000,
          chunkSizeWarningLimit: 100_000,
        }
      : {
          outDir: 'dist',
          emptyOutDir: true,
          target: 'es2020',
        },
  };
});
