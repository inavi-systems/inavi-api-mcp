import { app } from './app-instance';
import type { AddressAdm, EntryPoint, SearchPoi, ToolPayload } from '../shared/payload';
import { describeType } from '../render/entry-points';

/**
 * Tells **only the model** about lookups the template made on its own.
 *
 * Re-search, paging, option changes and category filters bypass the model, so **the model does
 * not know what the user did on the map.** After moving from Pangyo to Gangnam and searching
 * again, asking "which is closest here?" gets an answer based on the Pangyo results.
 *
 * The "to conversation" button sends one item at a time and stays in the conversation. The spec's
 * model context update informs **only the model, leaving nothing in the conversation**.
 *
 * **Being Optional, it is not guaranteed.** The map must keep working on hosts that do not
 * accept it, so failures are swallowed. But silent swallowing hides "why doesn't the model
 * know?", so we return whether it failed.
 */

/** Length of the list sent to the model. It lands in the context, so keep it short. */
const MAX_ITEMS = 5;

/**
 * @returns `true` if it reached the model, `false` if the host does not accept it.
 *
 * **A resolved promise is not trusted as success.** It resolves even when the host silently drops
 * it, so checking only for exceptions counts success and the user gets no notice (measured: after
 * a re-search the model said "map actions are not passed along" and no failure strip appeared).
 * The host declares this capability on connect (`getHostCapabilities().updateModelContext`),
 * **so check that first.**
 *
 * That value is a **list of modalities**, not a boolean: `{ text?, image?, audio?, resource?,
 * structuredContent? }`. Checking only that the object exists lets `{}` (accepted, but with no
 * supported modality) through. We send text blocks, so **check `text`.**
 */
export async function reportToModel(text: string): Promise<boolean> {
  if (!app.getHostCapabilities()?.updateModelContext?.text) return false;

  try {
    await app.updateModelContext({ content: [{ type: 'text', text }] });
    return true;
  } catch {
    return false;
  }
}

/**
 * Turns search results fetched by the template into sentences the model can read.
 *
 * The raw JSON is not sent. The model needs **what was done and what came back**; sending
 * everything would re-inflate what the server already trimmed of coordinates and duplicates.
 */
export function buildSearchReport(action: string, payload: ToolPayload | undefined): string {
  const poi = payload?.data?.poi ?? [];
  const items =
    poi.length > 0
      ? poi.map(describePoi)
      : [
          ...addressCandidates(payload).map(describeAdm),
          ...(payload?.data?.entrypoints ?? []).map(describeEntry),
        ];
  const total = payload?.data?.totalcount ?? items.length;

  const lines = items.slice(0, MAX_ITEMS).map((text, index) => `${index + 1}. ${text}`);

  const head = `사용자가 대화를 거치지 않고 지도에서 직접 ${action}. 결과 ${total}건.`;
  if (lines.length === 0) return `${head} 표시할 장소가 없다.`;

  const tail =
    total > lines.length ? `\n(상위 ${lines.length}건만. 나머지는 지도에 표시돼 있다.)` : '';
  return `${head}\n${lines.join('\n')}${tail}`;
}

function describePoi(item: SearchPoi): string {
  return [item.name1, item.catename, item.roadname ?? item.address].filter(Boolean).join(' · ');
}

/**
 * Geocoding returns **address candidates**, not places (`adm[]`). Reading only `poi` after paging
 * would tell the model "no places to show".
 */
function addressCandidates(payload: ToolPayload | undefined): AddressAdm[] {
  const adm = payload?.data?.adm;
  return Array.isArray(adm) ? adm : [];
}

function describeAdm(adm: AddressAdm): string {
  const road = adm.roadname ? [adm.roadname, adm.roadjibun].filter(Boolean).join(' ') : undefined;
  const lot = [adm.address, adm.jibun].filter(Boolean).join(' ') || undefined;
  return [adm.buildname, road, lot].filter(Boolean).join(' · ');
}

/** Entry points have no name. Type and coordinates are all there is, so write those two. */
function describeEntry(entry: EntryPoint): string {
  const position = entry.x !== undefined && entry.y !== undefined ? `${entry.x}, ${entry.y}` : '';
  return [describeType(entry.type), position].filter(Boolean).join(' · ');
}
