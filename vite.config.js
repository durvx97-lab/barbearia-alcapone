import { copyFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Demonstração no GitHub Pages: lá não existe redirecionamento, então cada
// endereço ganha a sua cópia da página. O 404 atende /horario/<código>.
const demonstracao = {
  name: "demonstracao",
  transformIndexHtml: html => html.replace("<title>", '<meta name="robots" content="noindex">\n<title>Demonstração: '),
  closeBundle() {
    for (const p of ["painel", "meus-horarios"]) {
      mkdirSync(`dist-demo/${p}`, { recursive: true });
      copyFileSync("dist-demo/index.html", `dist-demo/${p}/index.html`);
    }
    copyFileSync("dist-demo/index.html", "dist-demo/404.html");
  },
};

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), ...(mode === "demo" ? [demonstracao] : [])],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["@electric-sql/pglite"] },
  ...(mode === "demo" && { base: "/barbearia-alcapone/", build: { outDir: "dist-demo", copyPublicDir: true } }),
}));
