import { z } from 'zod';
import { anyObject, openObject, opt } from '@/tools/common/schema/inavi-response.schema';

/**
 * A single POI. Unified search and nearby category search use **the same 38 fields** (no
 * difference found when measured).
 *
 * Coordinates are separate by purpose: `dpx`/`dpy` are for map display (building center),
 * `rpx`/`rpy` and `routepoints[]` are vehicle entrances, and `entrypoint` is the entry point.
 * Passing display coordinates to routing causes needless detours and U-turns.
 */
export const poiSchema = openObject({
  poiid: opt.num('Unique POI id'),
  depth: opt.str('Hierarchy level. 0=facility, 1=sub-facility, 2=lowest-level facility'),

  dpx: opt.str('Display longitude (building centre). Do NOT use this for routing'),
  dpy: opt.str('Display latitude (building centre)'),
  rpx: opt.str('Road-entrance longitude. Use this one for routing'),
  rpy: opt.str('Road-entrance latitude. Use this one for routing'),
  routepoints: z
    .array(openObject({ rpx: opt.str('Longitude'), rpy: opt.str('Latitude') }))
    .optional()
    .describe('Road-entrance coordinates. Large sites such as train stations have several'),
  entrypoint: openObject({ px: opt.str('Longitude'), py: opt.str('Latitude') })
    .optional()
    .describe('Pedestrian entrance coordinate'),

  name1: opt.str('Primary name'),
  name2: opt.str('Short name'),
  name3: opt.str('Alternate name 1'),
  name4: opt.str('Alternate name 2'),

  admcode: opt.str('Administrative district code (legal-dong or administrative-dong)'),
  haengcode: opt.str('Administrative-dong code'),
  address: opt.str('Full address (lot-number based)'),
  address_haeng: opt.str('Address based on the administrative dong'),
  jibun: opt.str('Lot number'),
  roadname: opt.str('Road name'),
  roadjibun: opt.str('Building number on the road'),
  detailaddress: opt.str('Address detail such as floor or unit'),

  catecode: opt.str('Category code. Use lookup_category_code to map names to codes'),
  catename: opt.str('Category name'),
  dp_catecode: opt.str('Display category code'),

  distance: opt.num(
    'Distance from the reference point in metres. Only filled when the search had one',
  ),
  tel: opt.str('Phone number'),

  hasoildata: opt.bool('Whether fuel price data exists (petrol stations)'),
  hasdetailinfo: opt.bool('Whether extended detail exists'),
  hassubpoi: opt.bool('Whether sub-POIs exist'),
  islandmark: opt.bool('Whether this is a landmark'),
  updateTS: opt.str('Last update timestamp of the record'),

  /**
   * `subpoi.poi[]` is a circular reference to itself, so it cannot be declared recursively.
   *
   * Only one level of its shape is declared and the inside is left open (`anyObject`). These
   * tools do not expose a `depth` argument, so there is no way to request sub-facilities, and
   * all three measured fixtures are `{count: 0, poi: []}`.
   */
  subpoi: openObject({
    count: opt.num('Number of sub-POIs'),
    poi: z
      .array(anyObject('A sub-POI, shaped like the parent POI'))
      .optional()
      .describe('Sub-POIs. Always empty unless sub-facilities were requested'),
  })
    .optional()
    .describe('Sub-POI info'),

  externallink: z
    .array(
      openObject({
        Site: opt.str('Linked site'),
        ID: opt.str('Linked id'),
        ExtraInfo1: opt.str('Extra info 1'),
        ExtraInfo2: opt.str('Extra info 2'),
      }),
    )
    .optional()
    .describe('Linked external sites'),

  popularity: opt.bool('Popular flag'),
  pop_tv: opt.bool('Popular on TV'),
  pop_sns: opt.bool('Popular on social media'),
  pop_hot: opt.bool('HOT flag'),
  pop_hit: opt.bool('HIT flag'),
  pop_top: opt.str('TOP ranking label'),
}).describe('A single place (POI)');

/**
 * POI emitted by the unified search tool. A superset that adds the Korean pairs (`*_ko`).
 *
 * One tool calls one of two APIs depending on the language, so one schema covers both.
 * **For languages other than Korean, `haengcode`, `address_haeng` and `externallink` are
 * missing.** These fields are not lost; the user chooses them along with the language.
 */
export const globalPoiSchema = poiSchema
  .extend({
    name1_ko: opt.str('Korean primary name. Use it when chaining into routing or re-search'),
    name2_ko: opt.str('Korean short name'),
    name3_ko: opt.str('Korean alternate name 1'),
    name4_ko: opt.str('Korean alternate name 2'),
    address_ko: opt.str('Korean full address'),
    jibun_ko: opt.str('Korean lot number'),
    roadname_ko: opt.str('Korean road name'),
    roadjibun_ko: opt.str('Korean building number'),
    detailaddress_ko: opt.str('Korean address detail'),
    catename_ko: opt.str('Korean category name'),
  })
  .describe('A single place (POI). The `*_ko` fields are filled only for non-Korean searches');

/**
 * A single address result from unified search.
 *
 * The six administrative breakdown fields (`address_sido` to `haengcode`) come **only for Korean
 * searches**. Multilingual search provides the Korean pairs instead.
 */
export const searchAdmSchema = openObject({
  type: opt.num('Match type. 1=district, 2=lot number, 3=road address'),
  posx: opt.str('Longitude'),
  posy: opt.str('Latitude'),
  admcode: opt.str('Legal district code'),
  address: opt.str('Full address'),
  jibun: opt.str('Lot number'),
  roadname: opt.str('Road name'),
  roadjibun: opt.str('Building number on the road'),
  postcode: opt.str('Postal code'),
  buildname: opt.str('Building name. Provided for road-address matches'),
  accuracy: opt.num(
    'Lot-number accuracy. 0=exact, 1=sub-number widened, 2=main-number widened, 3=district only',
  ),
  distance: opt.num('Distance from the reference point in metres'),

  address_sido: opt.str('Province or metropolitan city. Korean-language searches only'),
  address_gu: opt.str('City, county or district. Korean-language searches only'),
  address_dong: opt.str('Legal dong. Korean-language searches only'),
  address_haeng: opt.str('Address based on the administrative dong. Korean-language searches only'),
  legalcode: opt.str('Legal-dong code. Korean-language searches only'),
  haengcode: opt.str('Administrative-dong code. Korean-language searches only'),
}).describe('A single address match');

/** Address result from multilingual search, with Korean pairs attached. */
export const globalAdmSchema = searchAdmSchema
  .extend({
    address_ko: opt.str('Korean full address'),
    jibun_ko: opt.str('Korean lot number'),
    roadname_ko: opt.str('Korean road name'),
    roadjibun_ko: opt.str('Korean building number'),
    buildname_ko: opt.str('Korean building name'),
  })
  .describe('A single address match. The `*_ko` fields are filled only for non-Korean searches');
