// Bundles the React client into public/ with esbuild.
import { build, context } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';

const watch = process.argv.includes('--watch');
mkdirSync('public/assets', { recursive: true });
copyFileSync('src/client/index.html', 'public/index.html');
copyFileSync('src/client/favicon.svg', 'public/favicon.svg');

const options = {
  entryPoints: { app: 'src/client/main.tsx' },
  outdir: 'public/assets',
  bundle: true,
  format: 'esm',
  target: ['es2022'],
  jsx: 'automatic',
  minify: !watch,
  sourcemap: true,
  loader: { '.css': 'css' },
  define: { 'process.env.NODE_ENV': JSON.stringify(watch ? 'development' : 'production') },
  logLevel: 'info',
};

if (watch) {
  const ctx = await context(options);
  await ctx.watch();
} else {
  await build(options);
}
