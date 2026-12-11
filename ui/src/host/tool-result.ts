import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

/**
 * Pulls the body out of a server tool result.
 *
 * `structuredContent` is canonical, but some hosts may filter it, so if absent we try parsing
 * the first text block of `content` as JSON. Tools put the body in both (`structuredContent`
 * adds map data on top).
 */
export function readToolBody(result: CallToolResult): unknown {
  if (result.structuredContent !== undefined) return result.structuredContent;

  const text = firstText(result.content);
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Turns a failed tool result into a human-readable sentence. */
export function describeToolError(result: CallToolResult): string {
  return firstText(result.content) ?? '(내용 없음)';
}

function firstText(content: unknown): string | undefined {
  if (!Array.isArray(content)) return undefined;
  for (const block of content) {
    if (typeof block === 'object' && block !== null && 'text' in block) {
      const { text } = block as { text: unknown };
      if (typeof text === 'string') return text;
    }
  }
  return undefined;
}
