import { defineConfig } from 'vite';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
    base: './', // Relative paths, so the build also works from file:// in Electron
    define: {
        __APP_VERSION__: JSON.stringify(pkg.version)
    }
});
