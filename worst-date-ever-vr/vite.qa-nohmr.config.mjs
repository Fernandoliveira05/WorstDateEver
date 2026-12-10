// QA only (not committed): repo config without HMR/file watching.
import base from './vite.config.js';
export default { ...base, server: { ...base.server, hmr: false, watch: null } };
