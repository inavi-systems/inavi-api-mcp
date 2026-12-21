import { readFile } from 'node:fs/promises';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerAppResource, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import type { McpUiResourceCsp } from '@modelcontextprotocol/ext-apps';
import { config } from '@/config/env.config';
import { fromProjectRoot } from '@/utils/paths';
import { MAP_UI_URI } from '@/tools/common/ui.constants';

const MAP_UI_HTML_PATH = fromProjectRoot('public/ui/map.html');

/*
 * To load the iNavi Web JS SDK, the view needs the domain and app key in the browser.
 * Do not substitute the app key into the HTML: anyone reading the resource would see the live key.
 * The template fetches them itself by calling `get_map_config` (a template-only tool).
 * (See src/tools/app/app.tool.ts and ui/src/map/inavi-loader.ts.)
 */

/**
 * CSP the host applies to the iframe.
 *
 * Both domains are required (decided by inspecting actual loader and style responses):
 * - API domain: the `/maps?callback=` bootstrap loader script, and the SDK's indoor map GeoJSON
 * - CDN domain: SDK JS and CSS, styleJSON, vector tiles (tile.json/.pbf), sprites, glyphs
 *
 * Without the CDN domain the loader succeeds but the map stays blank.
 */
const CSP: McpUiResourceCsp = {
  // 'data:'/'blob:' are needed because the map SDK inserts its default marker icon as a data URI,
  // and route pins use inline SVG as data URIs. Without them, markers alone disappear entirely.
  // (Per the spec, one resourceDomains list maps to img/script/style/font/media-src together, so
  // it cannot be narrowed further.)
  // blob: also covers the SDK's blob URL web worker, which falls back to script-src.
  resourceDomains: [config.inavi.domain, config.inavi.cdnDomain, 'data:', 'blob:'],
  // fetch/XHR only: style JSON, tile.json, vector tiles, sprites and glyphs from the CDN, and the
  // indoor map GeoJSON from the API domain. data: and blob: URLs are only ever image or worker
  // sources, never fetched, so they are not needed here.
  connectDomains: [config.inavi.domain, config.inavi.cdnDomain],
};

/**
 * Origin the view belongs to, used by ChatGPT for "Open in app" and link handling.
 *
 * Sent only as the `openai/widgetDomain` alias, not as `_meta.ui.domain`: the spec leaves the
 * `ui.domain` format to each host, and other hosts expect their own sandbox origin there.
 * Hosts ignore `openai/*` keys they do not know.
 */
const WIDGET_DOMAIN = 'https://mapsapi.inavisys.com';

/**
 * Ships the CSP in two places.
 *
 * The spec (`McpUiResourceMeta`) and the ext-apps reference host read `_meta.ui.csp`, but
 * MCP Inspector 2.2.0 reads `_meta.csp` (no `ui` nesting). Sending only one leaves the other with
 * an empty CSP and only `script-src 'unsafe-inline'`: inline scripts run but the iNavi SDK load
 * is blocked and the map renders blank. `_meta` is extensible, so sending both is safe.
 */
const UI_META = {
  ui: { csp: CSP },
  csp: CSP,
  'openai/widgetDomain': WIDGET_DOMAIN,
} as const;

export function registerMapUiResource(server: McpServer): void {
  registerAppResource(
    server,
    'INAVI Maps map view',
    MAP_UI_URI,
    {
      description:
        'Interactive map template that renders INAVI Maps API tool results. ' +
        'The display mode follows kind in the result (structuredContent, else _meta).',
      mimeType: RESOURCE_MIME_TYPE,
      _meta: UI_META,
    },
    async () => {
      const html = await loadMapUiHtml();
      return {
        contents: [
          {
            uri: MAP_UI_URI,
            mimeType: RESOURCE_MIME_TYPE,
            text: html,
            _meta: UI_META,
          },
        ],
      };
    },
  );
}

async function loadMapUiHtml(): Promise<string> {
  try {
    return await readFile(MAP_UI_HTML_PATH, 'utf-8');
  } catch {
    throw new Error(
      `Map view build output not found: ${MAP_UI_HTML_PATH}\n` +
        'Run `npm run build:ui` (or `npm run build`) first.',
    );
  }
}
