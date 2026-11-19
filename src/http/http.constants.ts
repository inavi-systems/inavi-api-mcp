/** The only scope the authorization server grants, and the one every MCP request needs. */
export const MCP_SCOPE = 'mcp';

/** Health check path for the process supervisor and the reverse proxy. Not part of MCP. */
export const HEALTH_PATH = '/healthz';
