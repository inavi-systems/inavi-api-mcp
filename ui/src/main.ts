import './styles.css';
import { applyHostFonts, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import type { McpUiHostContext } from '@modelcontextprotocol/ext-apps';
import { app } from './host/app-instance';
import { nonEmptyArguments, setLastToolArguments } from './host/tool-context';
import { resolveToolInput } from './host/map-meta';
import { setHostTheme } from './map/theme';
import { applyCoveredArea } from './host/covered-area';
import { noteHostDisplayMode, onDisplayModeSettled } from './host/display-mode';
import { startSizeReports } from './host/frame-size';
import { refreshMapRail } from './rail/map-rail';
import {
  handleToolCancelled,
  handleToolInput,
  handleToolResult,
  setStatus,
  teardownView,
} from './render-host';

/** Applies host theme/style tokens to the document so the UI matches the conversation's look. */
function applyHostTheme(context: McpUiHostContext | undefined): void {
  if (!context) return;
  // Users can also pick the theme themselves, so theme.ts decides precedence.
  setHostTheme(context.theme);
  if (context.styles?.variables) applyHostStyleVariables(context.styles.variables);
  if (context.styles?.css?.fonts) applyHostFonts(context.styles.css.fonts);

  // When the display mode changes, the fullscreen icon must flip too. The host reports it via
  // context later than the request response, so sync once more here (display-mode.ts).
  noteHostDisplayMode((context as { displayMode?: 'inline' | 'fullscreen' | 'pip' }).displayMode);
  applyCoveredArea();
  refreshMapRail();
}

// Responses lack the search conditions. Drawing the radius/area requires the request arguments.
app.ontoolinput = (params) => {
  // An empty or missing set must not erase arguments already taken from a result (tool-context.ts).
  const args = nonEmptyArguments(params.arguments);
  if (args) setLastToolArguments(args);
  // Show that we are waiting for the result. This also shows what a cancel will clear.
  handleToolInput();
};

app.ontoolresult = (params) => {
  // The server echoes the call's arguments here (structuredContent, else _meta). Some hosts never
  // send the tool-input notification, and without arguments re-calls go out empty and no search
  // area is drawn.
  const echoed = resolveToolInput(params.structuredContent, params._meta);
  if (echoed) setLastToolArguments(echoed);

  // All tools reference the same resource, so the template appears even for intermediate lookups.
  // Map data comes from structuredContent, else _meta (some hosts drop _meta).
  void handleToolResult(params);
};

// Our own request and a rotation change what the host covers without a context change.
onDisplayModeSettled(applyCoveredArea);
window.addEventListener('resize', applyCoveredArea);

app.onhostcontextchanged = (context) => applyHostTheme(context);

// If the user stops the tool run, no result arrives. Clear the progress indicator.
app.ontoolcancelled = () => {
  handleToolCancelled();
};

// Cleanup request the host sends before tearing down the template. Release what the map SDK holds.
app.onteardown = () => {
  teardownView();
  return {};
};

app.onerror = () => {
  // The host's raw text is a technical description the user cannot act on.
  setStatus('문제가 생겨 결과를 표시하지 못했습니다. 잠시 뒤 다시 시도해주세요.', 'error');
};

setStatus('도구 결과를 기다리는 중...', 'loading');

app
  .connect()
  .then(() => {
    applyHostTheme(app.getHostContext());
    startSizeReports();
  })
  .catch(() => {
    setStatus('호스트에 연결하지 못했습니다. 잠시 뒤 다시 시도해주세요.', 'error');
  });
