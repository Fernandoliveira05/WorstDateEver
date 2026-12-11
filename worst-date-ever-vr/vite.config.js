import { defineConfig } from 'vite';

// In Docker the voice service is reachable by its compose name; running from
// the host keeps the original loopback default.
const proxyTarget = process.env.DATE_SERVER_URL || 'http://127.0.0.1:8787';

// The public tunnel hosts. `allowedHosts` entries starting with a dot also
// allow the bare hostname, so both ngrok domains and quick cloudflared
// tunnels work without editing the config for every new URL.
const allowedHosts = (process.env.APP_ALLOWED_HOSTS ||
  'canon-neuter-venture.ngrok-free.dev,.ngrok-free.app,.ngrok-free.dev,.trycloudflare.com')
  .split(',').map(host => host.trim()).filter(Boolean);

const proxy = {
  '/v1': { target: proxyTarget, ws: true },
  '/api': { target: proxyTarget },
  '/health': { target: proxyTarget }
};

// Relative asset URLs keep dist/ portable when it is served from a subpath
// instead of the domain root.
export default defineConfig({
  base: './',
  server: { allowedHosts, proxy },
  preview: { allowedHosts, proxy },
  // The face debug harness is a standalone multi-page entry so it can be
  // opened on a headset or captured headlessly without booting the game.
  build: { rollupOptions: { input: ['index.html', 'face-debug.html'] } }
});
