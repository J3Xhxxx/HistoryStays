import { build } from 'esbuild';

// Match Harness's lazy CommonJS client module protocol; use the host React instance.
await build({
  entryPoints: ['src/client/index.tsx'], bundle: true, format: 'cjs', platform: 'browser',
  jsx: 'automatic', target: 'es2022', outfile: 'dist/client.js', loader: { '.css': 'text' },
  external: ['react', 'react/jsx-runtime', '@deepseek-ai/dsh-client-ui-primitives'],
  banner: { js: 'window.__ModuleLoader__.load({id:"historystays",factory:(require)=>{var module={exports:{}};var exports=module.exports;' },
  footer: { js: 'return module.exports;}});' },
});
