# CLAUDE.md

Rules for working in this repository that the code alone does not tell you.

## Public repository

Everything here is public, including commit messages. Never write internal host names, internal
API paths or header names, secrets, or names of internal systems in code, comments, tests, docs or
commits. Deployment-specific values come from environment variables; examples use `example.com`.

Keep the reasoning behind decisions, in general terms. Do not name other companies' products,
internal ids (reviews, design docs, feedback), quotes from user queries or conversations, or
commit hashes.

Strings users see are in Korean (UI text, README).
Everything else is in English: comments, log messages, messages for the model, test titles, this
file and commit messages (Conventional Commits). Korean input examples in tool descriptions stay.

## Server

- **stdout is JSON-RPC only** in stdio mode. No `console.log`; use `logger.log()`.
- **Get the API key from `appKeyContext.current()`**, never from config. stdio sets one default key;
  the HTTP transport scopes a key per request and has no default.
- **Never log the API key.** Pass URLs through `maskAppkey()`. Never put the key in template HTML;
  the template fetches it through the template-only tool `get_map_config`.
- HTTP-only libraries are devDependencies; `build:http` bundles them so the npm package does not grow.

## Tool responses

- One envelope `{ header, data }` (`tools/common/envelope.ts`); normalize upstream shapes there only.
- Route times are ISO strings in Korea time. Never use local-time getters on `Date`.
- The model reads tool descriptions, not output-schema field descriptions. Put meanings it must act
  on in the description.

## Template (ui/)

- Do not change INAVI Maps Web SDK call patterns; they come from verified examples.

## INAVI Maps API pitfalls

- Auth is in the URL path (`/appkeys/{key}/`). Failures return HTTP 200: check `header.isSuccessful`.
- Coordinate types differ per API (strings, numbers, `"x,y"` strings). Use entry coordinates
  (`rpx`/`rpy`, `entrypoint`) for routing, `dpx`/`dpy` for display.
- Search may return both `poi` and `adm`; spatial filters apply to `poi` only.
- Geocoding `admtotalcount` is per page; page with `totalcount`. Reverse geocoding `location.adm` is an
  object.
- `groupByTrafficColor: true` removes `V`/`E` from `point_type`; never enum `point_type`.
- Web SDK assets come from `timbase.inavi.com`; both domains must be in the template CSP.
- Spec examples are often wrong; declare types from captured responses (`test/fixtures/`).

## MCP Apps hosts

- Put CSP in both `_meta.ui.csp` and `_meta.csp`; `resourceDomains` needs `data:` and `blob:`.
- The SDK ready callback must be `window.initMap`.
- MCP Inspector sets `worker-src 'none'`, which blanks the map; check maps in Claude Desktop.
- On theme change, recreate the map, apply the style, then redraw.
