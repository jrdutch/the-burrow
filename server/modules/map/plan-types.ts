/**
 * The shape every house plan has (server/modules/map/plan.ts). The sample house ships in the
 * repository; a family's own house can replace plan.ts at build time (tools/house/build.ts), so
 * code reads the plan through this type and never through one house's room names.
 */
export type PlanPoint = { x: number; y: number };
export type PlanRect = { x: number; y: number; w: number; h: number };
export type PlanFloor = 1 | 2;

export type MapPlanRoom = {
  floor: PlanFloor;
  polygon: readonly PlanPoint[];
  center: PlanPoint;
  crop: PlanRect;
};

export type MapPlanFurniture = {
  id: string;
  kind: string;
  x: number;
  z: number;
  w: number;
  d: number;
  yaw?: number;
  readonly [key: string]: unknown;
};

export type MapPlanOpening = {
  id: string;
  kind: string;
  x: number;
  z: number;
  w: number;
  yaw: number;
  wall?: string;
};

export type MapPlan = {
  /** Plan canvas in pixels; world metres map to it as (x - minX) * scale. */
  canvas: { width: number; height: number; scale: number; minX: number; minZ: number };
  /** One entry per floor the house has: floor 1 always, floor 2 only for a two-storey house. */
  floors: { readonly 1: { image: string }; readonly 2?: { image: string } };
  rooms: Readonly<Record<string, MapPlanRoom>>;
  openings?: { readonly 1?: readonly MapPlanOpening[]; readonly 2?: readonly MapPlanOpening[] };
  furniture: { readonly 1?: readonly MapPlanFurniture[]; readonly 2?: readonly MapPlanFurniture[] };
  readonly [key: string]: unknown;
};

/** The floors this plan has, lowest first. */
export function planFloors(plan: Pick<MapPlan, 'floors'>): PlanFloor[] {
  return plan.floors[2] ? [1, 2] : [1];
}
