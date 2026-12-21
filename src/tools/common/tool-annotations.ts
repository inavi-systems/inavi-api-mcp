import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';

/**
 * Behaviour hints shared by every tool on this server.
 *
 * Every tool only reads map data: nothing is created, changed or deleted, and calling one again
 * with the same arguments has no further effect. The tools reach the INAVI Maps API only, not an
 * open-ended set of external sources.
 */
export const READ_ONLY_TOOL_ANNOTATIONS: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};
