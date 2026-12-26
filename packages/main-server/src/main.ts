import { MAIN_SERVER_PORT } from '@wiz/protocol';
import { LobbyDirectory } from './LobbyDirectory.js';
import { createMainServer } from './http.js';

/**
 * Main server. Settings (environment):
 *   PORT        8786
 *   SERVER_KEY  what game servers must present; required when NODE_ENV=production
 */
const port = Number(process.env.PORT ?? MAIN_SERVER_PORT);
const key = process.env.SERVER_KEY ?? 'dev';
if (process.env.NODE_ENV === 'production' && key === 'dev') throw new Error('set SERVER_KEY in production');

createMainServer(new LobbyDirectory(), key).listen(port, () => console.log(`[main] main server on http://localhost:${port}`));
