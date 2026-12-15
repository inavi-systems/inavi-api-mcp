import { App } from '@modelcontextprotocol/ext-apps';

/** The single App instance shared by the whole template. main.ts calls `connect` exactly once. */
export const app = new App({ name: 'INAVI Maps View', version: '0.1.0' });
