/**
 * Minimal type declarations for the iNavi Maps Web JS SDK.
 *
 * There is no official types package, so only the surface used by verified examples is copied.
 * (marker-basic · marker-movable · marker-numbering · shapes-polyline · shapes-circle ·
 *  shapes-polygon · infowindow-basic · infowindow-clustered-markers · dynamic-map-type ·
 *  dynamic-map-info · dynamic-distance-calculation)
 *
 * Do not add options not listed here: the iNavi Maps API differs from other map APIs.
 */

export type LngLatLike = [number, number];

/** Shape of coordinates the SDK returns (`getCenter`, an event's `lngLat`). */
export interface InaviLngLat {
  lng: number;
  lat: number;
}

/** Positions are accepted both as arrays and as SDK coordinate objects. */
export type PositionLike = LngLatLike | InaviLngLat;

/** Current view bounds returned by `getBounds()`. */
export interface InaviBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface InaviMapMouseEvent {
  lngLat: InaviLngLat;
  /** The browser event behind it. Optional in the reference. */
  originalEvent?: Event;
}

/**
 * Map events that come from the user's hands, as listed in the SDK reference for `Map#on`.
 * `movestart` and the `*start` events also fire for code-driven moves; tell them apart by
 * `originalEvent`.
 */
export type InaviGestureEventType =
  | 'dragstart'
  | 'drag'
  | 'dragend'
  | 'wheel'
  | 'dblclick'
  | 'touchmove'
  | 'movestart'
  | 'zoomstart'
  | 'rotatestart'
  | 'tiltstart';

/** Callback argument of map events (`EventPayload` in the SDK reference). */
export interface InaviMapEvent {
  /** The browser event behind it. Optional in the reference. */
  originalEvent?: Event;
}

export interface InaviMap {
  getCenter(): InaviLngLat;
  getZoom(): number;
  getBounds(): InaviBounds;
  setStyle(styleUrl: string): void;
  on(event: 'click', handler: (e: InaviMapMouseEvent) => void): void;
  off(event: 'click', handler: (e: InaviMapMouseEvent) => void): void;
  /** After the map finishes moving. Not fired while dragging (unlike `move`). */
  on(event: 'moveend', handler: (e?: InaviMapEvent) => void): void;
  off(event: 'moveend', handler: (e?: InaviMapEvent) => void): void;
  on(event: InaviGestureEventType, handler: (e: InaviMapEvent) => void): void;
  off(event: InaviGestureEventType, handler: (e: InaviMapEvent) => void): void;
  flyTo(center: PositionLike, options?: { zoom?: number; duration?: number }): void;
  fitCoordinates(
    coordinates: LngLatLike[],
    options?: { duration?: number; padding?: FitPadding },
  ): void;
}

/** One number pads all four sides; an object pads per side (SDK `PaddingOptions`). In pixels. */
export type FitPadding = number | { top: number; bottom: number; left: number; right: number };

export interface InaviMarker {
  setMap(map?: InaviMap | null): void;
  getPosition(): InaviLngLat;
}

export interface InaviInfoWindow {
  setPosition(position: PositionLike): void;
  setContent(content: string): void;
  setMap(map?: InaviMap | null): void;
}

export interface InaviClusterEvent {
  target: { id?: string; cluster?: boolean };
  lngLat: InaviLngLat;
}

/** Cluster bubble look. `icons` takes only image URLs, so data URIs are passed (render/pin.ts). */
export interface InaviClustererOptions {
  /** Marker distance (px) at which clustering starts. SDK default 80. */
  gridSize?: number;
  /** No clustering above this zoom level. SDK default 18. */
  maxZoom?: number;
  styles?: {
    steps?: number[];
    icons?: { url: string; size: [number, number]; position: [number, number] }[];
    textColor?: string;
    textSize?: number;
  };
}

export interface InaviMarkerClusterer {
  on(event: 'click' | 'mouseenter' | 'mouseleave', handler: (e: InaviClusterEvent) => void): void;
}

export interface InaviPolylineStyle {
  lineCap: 'round' | 'butt' | 'square';
  lineColor: string;
  lineJoin: 'round' | 'bevel' | 'miter';
  lineWidth: number;
}

/** Shared Circle/Polygon style (shapes-circle / shapes-polygon examples). */
export interface InaviShapeStyle {
  fillOpacity: number;
  fillColor: string;
  fillOutlineColor: string;
}

export interface InaviOverlay {
  setMap(map?: InaviMap | null): void;
}

export interface InaviNamespace {
  maps: {
    Map: new (options: { center: LngLatLike; container: string; zoom: number }) => InaviMap;
    Marker: new (options: {
      map?: InaviMap;
      position: PositionLike;
      icon?: string | HTMLElement;
      title?: string;
    }) => InaviMarker;
    Polyline: new (options: {
      map: InaviMap;
      path: LngLatLike[];
      style: InaviPolylineStyle;
      zIndex?: number;
    }) => InaviOverlay;
    Circle: new (options: {
      map: InaviMap;
      position: PositionLike;
      /** In km. Pass 0.5 to draw 500m. */
      radius: number;
      style: InaviShapeStyle;
    }) => InaviOverlay;
    Polygon: new (options: {
      map: InaviMap;
      path: LngLatLike[];
      style: InaviShapeStyle;
    }) => InaviOverlay;
    InfoWindow: new (options: {
      content: string;
      position?: PositionLike;
      offset?: [number, number];
      zIndexOffSet?: number;
      closeButton?: boolean;
    }) => InaviInfoWindow;
    MarkerClusterer: new (
      map: InaviMap,
      markers: InaviMarker[],
      options?: InaviClustererOptions,
    ) => InaviMarkerClusterer;
  };
}

declare global {
  interface Window {
    inavi?: InaviNamespace;
  }
}
