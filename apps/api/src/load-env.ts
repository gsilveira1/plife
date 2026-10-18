import { loadLocalEnv } from './env';

/** Side-effect import: the first import of every entry point, before any module reads `process.env`. */
loadLocalEnv();
