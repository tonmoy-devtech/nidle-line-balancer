import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";

// Same plugin setup as nidleweb-react. Port 5174 so it can run next to
// nidleweb-react's dev server (5173).
export default defineConfig({
  plugins: [react()],
  base: "/",
  server: {
    host: true,
    port: 5174,
  },
});
