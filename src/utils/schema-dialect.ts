/** Recursively removes `$schema` dialect declarations from a JSON Schema value. */
function deleteSchemaDialect(value: unknown): void {
  if (Array.isArray(value)) {
    value.forEach(deleteSchemaDialect);
    return;
  }
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    delete obj.$schema;
    Object.values(obj).forEach(deleteSchemaDialect);
  }
}

/**
 * Strips the JSON Schema dialect (`$schema`) from tool schemas in outgoing `tools/list` responses.
 *
 * The MCP SDK converts zod schemas with draft-07 fixed and stamps
 * `"$schema": "http://json-schema.org/draft-07/schema#"` on every tool's input/output schema, with
 * no option to turn it off. Hosts that compile these schemas with a draft-2020-12 validator
 * (recent Claude Desktop) fail at compile time with "no schema with ref draft-07", aborting the
 * tool call entirely. The keywords actually used exist in both drafts, so removing just the
 * dialect tag lets them compile on both. Server-side output validation uses zod, so it is
 * unaffected.
 */
export function stripToolSchemaDialect(message: unknown): void {
  if (message === null || typeof message !== 'object') {
    return;
  }
  const result = (message as { result?: { tools?: unknown[] } }).result;
  if (!result || !Array.isArray(result.tools)) {
    return;
  }
  for (const tool of result.tools) {
    const { inputSchema, outputSchema } = tool as { inputSchema?: unknown; outputSchema?: unknown };
    deleteSchemaDialect(inputSchema);
    deleteSchemaDialect(outputSchema);
  }
}
