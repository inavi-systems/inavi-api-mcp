import { z } from 'zod';

/**
 * Display toggle input shared by tools that use the map.
 *
 * All tools declare `_meta.ui.resourceUri`, so left alone every call would stack another map in
 * the conversation. Just calling search a couple of times to get route coordinates would show
 * several maps.
 *
 * So the default is **hidden**, and the model turns it on only for the final result shown to the
 * user. The value is passed as `showMap` in the tool result (`structuredContent` and `_meta`) and
 * read by the template (ui/src/shared/payload.ts).
 */
export const showMapInputSchema = {
  showMap: z
    .boolean()
    .optional()
    .default(false)
    .describe(
      'Whether to render this result on the in-conversation map (default false). ' +
        'IMPORTANT: leave it off for intermediate lookups — fetching coordinates to feed into ' +
        'routing, or narrowing down candidates. Set it to true only on the single result you are ' +
        'presenting to the user, otherwise maps pile up in the conversation.',
    ),
};
