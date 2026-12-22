import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';

/**
 * Behaviour hints shared by every tool on this server.
 *
 * Every tool only reads map data: nothing is created, changed or deleted, and calling one again
 * with the same arguments has no further effect. The tools reach the INAVI Maps API only, not an
 * open-ended set of external sources.
 */
const READ_ONLY_TOOL_ANNOTATIONS: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

/**
 * Title and annotations of a tool, to spread into its registration.
 *
 * The specification has two places for a title, the tool itself and its annotations, and clients
 * differ in which one they read. Both are filled from one argument, so they cannot drift apart.
 */
export function readOnlyToolInfo(title: string): { title: string; annotations: ToolAnnotations } {
  return { title, annotations: { title, ...READ_ONLY_TOOL_ANNOTATIONS } };
}
