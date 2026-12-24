import { vi } from 'vitest';
import type {
  InaviBounds,
  InaviClusterEvent,
  InaviMap,
  InaviMapMouseEvent,
  InaviNamespace,
  InaviShapeStyle,
  LngLatLike,
  InaviPolylineStyle,
  PositionLike,
} from '../../ui/src/map/inavi';

export interface RecordedPolyline {
  path: LngLatLike[];
  style: InaviPolylineStyle;
  zIndex?: number;
}

export interface RecordedMarker {
  position: PositionLike;
  title?: string;
  icon?: string | HTMLElement;
  attachedToMap: boolean;
}

export interface RecordedShape {
  kind: 'circle' | 'polygon';
  style: InaviShapeStyle;
  /** circle only */
  position?: PositionLike;
  /** circle only. In km. */
  radius?: number;
  /** polygon only */
  path?: LngLatLike[];
}

export const FAKE_BOUNDS: InaviBounds = {
  south: 37.39,
  west: 127.1,
  north: 37.41,
  east: 127.12,
};

/**
 * Test double that mimics the iNavi Web SDK.
 * Records "what the renderer drew" so it can be verified.
 */
export function createFakeInavi() {
  const polylines: RecordedPolyline[] = [];
  const markers: RecordedMarker[] = [];
  const shapes: RecordedShape[] = [];
  const clusterHandlers = new Map<string, (e: InaviClusterEvent) => void>();
  const mapHandlers = new Map<string, (e: InaviMapMouseEvent) => void>();
  /** Map move handlers. They take no arguments, so they are kept apart from click handlers. */
  const moveHandlers = new Set<() => void>();
  /** Other map events (`dragstart`, `zoomstart` …). Several listeners per event are allowed. */
  const eventHandlers = new Map<string, Set<(e: unknown) => void>>();
  const fitCalls: LngLatLike[][] = [];
  const infoWindowContents: string[] = [];
  const infoWindowPositions: PositionLike[] = [];
  const styleUrls: string[] = [];
  /** Center and zoom each map was created with. */
  const mapViews: { center: LngLatLike; zoom: number }[] = [];
  const clustererOptions: unknown[] = [];

  /** The current view. Tests move it with `panTo`. */
  let view: InaviBounds = FAKE_BOUNDS;

  const map = {
    getCenter: () => ({
      lng: (view.west + view.east) / 2,
      lat: (view.south + view.north) / 2,
    }),
    getZoom: () => 13,
    getBounds: () => view,
    setStyle: (url: string) => {
      styleUrls.push(url);
    },
    on: (event: string, handler: (e: InaviMapMouseEvent) => void) => {
      // Map moves take no arguments, so they are kept apart. Several listeners are allowed.
      if (event === 'moveend') {
        moveHandlers.add(handler as unknown as () => void);
        return;
      }
      if (event !== 'click') {
        const handlers = eventHandlers.get(event) ?? new Set();
        handlers.add(handler as (e: unknown) => void);
        eventHandlers.set(event, handlers);
        return;
      }
      mapHandlers.set(event, handler);
    },
    off: (event: string, handler?: (e: InaviMapMouseEvent) => void) => {
      if (event === 'moveend') {
        moveHandlers.delete(handler as unknown as () => void);
        return;
      }
      if (event !== 'click') {
        eventHandlers.get(event)?.delete(handler as (e: unknown) => void);
        return;
      }
      mapHandlers.delete(event);
    },
    flyTo: vi.fn(),
    fitCoordinates: (coordinates: LngLatLike[]) => {
      fitCalls.push(coordinates);
    },
  } as unknown as InaviMap;

  const inavi = {
    maps: {
      Map: class {
        constructor({ center, zoom }: { center: LngLatLike; zoom: number }) {
          mapViews.push({ center, zoom });
          return map;
        }
      },
      Marker: class {
        private readonly at: PositionLike;
        /**
         * Holds its own record. Attaching and detaching must be recorded too, to tell whether
         * it was cleared.
         */
        private readonly record: RecordedMarker;
        constructor(options: {
          map?: InaviMap;
          position: PositionLike;
          title?: string;
          icon?: string | HTMLElement;
        }) {
          this.at = options.position;
          this.record = {
            position: options.position,
            title: options.title,
            icon: options.icon,
            attachedToMap: options.map !== undefined,
          };
          markers.push(this.record);
        }
        getPosition() {
          return this.at;
        }
        setMap(map: InaviMap | null) {
          this.record.attachedToMap = map !== null && map !== undefined;
        }
      },
      Polyline: class {
        constructor(options: { path: LngLatLike[]; style: InaviPolylineStyle; zIndex?: number }) {
          polylines.push({ path: options.path, style: options.style, zIndex: options.zIndex });
        }
        setMap() {}
      },
      Circle: class {
        constructor(options: { position: PositionLike; radius: number; style: InaviShapeStyle }) {
          shapes.push({
            kind: 'circle',
            position: options.position,
            radius: options.radius,
            style: options.style,
          });
        }
        setMap() {}
      },
      Polygon: class {
        constructor(options: { path: LngLatLike[]; style: InaviShapeStyle }) {
          shapes.push({ kind: 'polygon', path: options.path, style: options.style });
        }
        setMap() {}
      },
      InfoWindow: class {
        setPosition(position: PositionLike) {
          infoWindowPositions.push(position);
        }
        setContent(content: string) {
          infoWindowContents.push(content);
        }
        setMap() {}
      },
      MarkerClusterer: class {
        constructor(_map: InaviMap, _markers: unknown[], options?: unknown) {
          clustererOptions.push(options);
        }
        on(event: string, handler: (e: InaviClusterEvent) => void) {
          clusterHandlers.set(event, handler);
        }
      },
    },
  } as unknown as InaviNamespace;

  return {
    inavi,
    map,
    clustererOptions,
    polylines,
    markers,
    shapes,
    clusterHandlers,
    mapHandlers,
    /**
     * Pretends the map finished moving. Given an area, moves there first, then notifies with
     * `payload` (none by default, like a move made by code).
     */
    moveMap: (next?: InaviBounds, payload?: unknown) => {
      if (next) view = next;
      moveHandlers.forEach((handler) => {
        (handler as (e?: unknown) => void)(payload);
      });
    },
    moveHandlers,
    /** Fires a map event other than `click` and `moveend`, the way the SDK would. */
    emit: (event: string, payload: unknown = { target: map }) => {
      eventHandlers.get(event)?.forEach((handler) => {
        handler(payload);
      });
    },
    /** Number of listeners left on map events other than `click` and `moveend`. */
    eventListenerCount: () =>
      [...eventHandlers.values()].reduce((sum, handlers) => sum + handlers.size, 0),
    fitCalls,
    infoWindowContents,
    infoWindowPositions,
    styleUrls,
    mapViews,
  };
}
