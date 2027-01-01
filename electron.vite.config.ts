import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [react()],
    // React, three.js and friends are bundled, so their licenses have to travel with them
    build: { license: { fileName: 'licenses.md' } }
  }
})
