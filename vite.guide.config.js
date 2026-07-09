import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  build: {
    outDir: 'dist-guide',
    rollupOptions: {
      input: {
        guide: resolve(__dirname, 'guide.html')
      }
    }
  }
})
