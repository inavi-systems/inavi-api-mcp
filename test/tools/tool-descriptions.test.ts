import { describe, expect, it, beforeAll } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerSearchPlacesTool } from '@/tools/search/search.tool';
import { registerSearchNearbyCategoryTool } from '@/tools/search/nearby.tool';
import { registerFindEntryPointsTool } from '@/tools/search/entry-points.tool';
import { registerLookupCategoryCodeTool } from '@/tools/lookup/lookup.tool';
import {
  registerGeocodeAddressTool,
  registerReverseGeocodeTool,
} from '@/tools/geocoding/geocoding.tool';
import { registerGetAdminBoundaryTool } from '@/tools/spatial/spatial.tool';
import { registerFindRouteTool } from '@/tools/route/route.tool';
import { registerFindWalkingRouteTool } from '@/tools/route/walking.tool';
import { registerOptimizeWaypointOrderTool } from '@/tools/optimize/optimize.tool';
import { registerGetDistanceMatrixTool } from '@/tools/matrix/matrix.tool';

/**
 * Enforces the rules for strings the model reads.
 *
 * **Write in English.** The model has far more English training data, so tool choice and
 * instruction following are more accurate. **Examples whose value is itself Korean**, such as
 * Korean place or category names, are allowed: "편의점" is one.
 *
 * **Do not use words like "국내" (domestic) that leave the country ambiguous.** The model has no
 * frame of reference.
 */
interface RegisteredTool {
  title?: string;
  description?: string;
  inputSchema?: Record<string, { description?: string }>;
}

const tools = new Map<string, RegisteredTool>();

beforeAll(() => {
  // Intercepts registerTool to collect only the declarations. Handlers are never called.
  const server = {
    registerTool: (name: string, config: RegisteredTool) => {
      tools.set(name, config);
      return { update: () => undefined };
    },
  } as unknown as McpServer;

  registerSearchPlacesTool(server);
  registerSearchNearbyCategoryTool(server);
  registerFindEntryPointsTool(server);
  registerLookupCategoryCodeTool(server);
  registerGeocodeAddressTool(server);
  registerReverseGeocodeTool(server);
  registerGetAdminBoundaryTool(server);
  registerFindRouteTool(server);
  registerFindWalkingRouteTool(server);
  registerOptimizeWaypointOrderTool(server);
  registerGetDistanceMatrixTool(server);
});

/**
 * Korean examples in descriptions go inside quotes. Hangul outside quotes means an unfinished
 * translation.
 */
function outsideQuotes(text: string): string {
  return text.replace(/"[^"]*"/g, '""').replace(/「[^」]*」/g, '');
}

describe('tool declaration spec', () => {
  it('registers all 11 model-visible tools', () => {
    expect(tools.size).toBe(11);
  });

  it('titles and descriptions are in English', () => {
    for (const [name, tool] of tools) {
      expect(tool.title, `${name}.title`).toBeDefined();
      expect(outsideQuotes(tool.title ?? ''), `${name}.title`).not.toMatch(/[가-힣]/);
      expect(outsideQuotes(tool.description ?? ''), `${name}.description`).not.toMatch(/[가-힣]/);
    }
  });

  it('argument descriptions are in English too', () => {
    for (const [name, tool] of tools) {
      for (const [field, schema] of Object.entries(tool.inputSchema ?? {})) {
        const description = (schema as { description?: string }).description ?? '';
        expect(outsideQuotes(description), `${name}.${field}`).not.toMatch(/[가-힣]/);
      }
    }
  });

  it('avoids wording that leaves the country ambiguous', () => {
    // "국내" gives the model no frame of reference. Pin the scope down as South Korea.
    for (const [name, tool] of tools) {
      const text = `${tool.title ?? ''} ${tool.description ?? ''}`;
      expect(text, `${name}`).not.toMatch(/국내|domestic\b/i);
    }
  });

  it('states the geographic scope', () => {
    // This server covers Korea only. The title or description must say so somewhere.
    for (const [name, tool] of tools) {
      const text = `${tool.title ?? ''} ${tool.description ?? ''}`;
      expect(text, `${name}`).toMatch(/South Korea|Korean/);
    }
  });

  it('descriptions stay within the length limit', () => {
    // With 11 tools, total description length is a direct cost. If too long, trim
    // ALTERNATIVES first.
    for (const [name, tool] of tools) {
      expect((tool.description ?? '').length, `${name}.description`).toBeLessThanOrEqual(700);
    }
  });

  it('says when to use another tool', () => {
    // With 11 tools, "when to use another one" is the core of a description.
    // Only local lookup tools with no alternative are exempt.
    for (const [name, tool] of tools) {
      if (name === 'lookup_category_code') continue;
      expect(tool.description, `${name}`).toMatch(/ALTERNATIVES|USE THIS BEFORE/);
    }
  });
});
