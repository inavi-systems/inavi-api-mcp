import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { fileURLToPath } from 'node:url';

/**
 * Strip HTML comments from the build. Minification already removes JS/CSS comments.
 * Keeps dev notes out of the npm package; they stay in the source.
 */
function stripHtmlComments(): Plugin {
  return {
    name: 'strip-html-comments',
    transformIndexHtml: (html) => html.replace(/<!--[\s\S]*?-->\s*/g, ''),
  };
}

// MCP Apps resources must be a single HTML string, so inline all JS/CSS.
export default defineConfig({
  root: 'ui',
  plugins: [stripHtmlComments(), viteSingleFile()],
  build: {
    minify: 'esbuild',
    outDir: '../public/ui',
    emptyOutDir: true,
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    rollupOptions: {
      // Match the file name the server reads (public/ui/map.html).
      input: fileURLToPath(new URL('./ui/map.html', import.meta.url)),
      output: { entryFileNames: '[name].js' },
    },
  },
});
