import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { webDependencyNotices } from '../../scripts/dependency-notices.mjs'

const rootDir = path.dirname(fileURLToPath(import.meta.url))

// /authorize 是服务端渲染页面，这里单独打成一个同源脚本。
export default defineConfig({
  root: rootDir,
  publicDir: false,
  plugins: [webDependencyNotices(path.resolve(rootDir, '../..'))],
  define: { 'process.env.NODE_ENV': '"production"', __VUE_OPTIONS_API__: 'false', __VUE_PROD_DEVTOOLS__: 'false' },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    sourcemap: false,
    lib: { entry: path.resolve(rootDir, 'src/authorize/main.ts'), formats: ['iife'], name: 'FaberAuthorize', fileName: () => 'authorize.js' },
  },
})
