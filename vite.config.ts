import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";

/**
 * Vendor chunk groups (Phase 4c, decision D4). Large libraries get their own
 * long-lived chunks instead of one 590 kB bundle. The warning threshold is
 * deliberately NOT raised.
 */
const VENDOR_GROUPS: [chunk: string, packages: string[]][] = [
  ["vendor-react", ["react", "react-dom", "scheduler"]],
  ["vendor-router", ["react-router", "react-router-dom", "cookie", "set-cookie-parser"]],
  ["vendor-primereact", ["primereact"]],
  ["vendor-zod", ["zod"]],
  ["vendor-icons", ["lucide-react"]],
];

function vendorChunk(id: string): string | undefined {
  if (/\.css($|\?)/.test(id)) return undefined; // stylesheets stay with the entry CSS
  const match = id.match(/[\\/]node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/);
  if (!match) return undefined;
  const pkg = (match[1] ?? "").replace(/\\/g, "/");
  for (const [chunk, packages] of VENDOR_GROUPS) if (packages.includes(pkg)) return chunk;
  return "vendor";
}

// Same plugin setup as nidleweb-react. Port 5174 so it can run next to
// nidleweb-react's dev server (5173).
// `base` comes from VITE_APP_BASE_URL (e.g. "/nidleLineBalancer/" when the app
// is deployed under that sub-path), as in nidleweb-react; "/" when unset.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [react()],
    base: env.VITE_APP_BASE_URL || "/",
    server: {
      host: true,
      port: 5174,
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: vendorChunk,
        },
      },
    },
    worker: {
      format: "es" as const,
    },
  };
});
