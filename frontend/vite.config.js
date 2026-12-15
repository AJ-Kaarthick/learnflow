import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Vite is the dev server + build tool. It compiles JSX, serves the app
// with hot-reload while we work, and bundles everything for production.
// The two plugins below teach it to understand React syntax and to
// process Tailwind's utility classes.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "vendor-react",
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
            },
            {
              name: "vendor-markdown",
              test: /node_modules[\\/](react-markdown|remark-.*|rehype-.*|unified|mdast-.*|hast-.*|micromark.*|unist-.*|vfile.*|property-information|.*-tokens|bail|trough|is-plain-obj|devlop|zwitch|longest-streak|markdown-table|ccount|.*entities.*|html-url-attributes|style-to-.*|inline-style-parser|trim-lines|escape-string-regexp)[\\/]/,
            },
          ],
        },
      },
    },
  },
});
