import type { Coordinates, RouteWaypoint, UrgencyLevel } from '../types.js';

interface GraphNode extends Coordinates {
  id: string;
  name: string;
}

interface GraphEdge {
  to: string;
  /** Road distance in km */
  distanceKm: number;
  /** Base average speed in km/h for this corridor */
  avgSpeedKmh: number;
}

const EARTH_RADIUS_KM = 6371;

export function haversineKm(a: Coordinates, b: Coordinates): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Simplified North & Central Bengaluru arterial road network for A* routing
 * (referencing Dijkstra [14] and Hart et al. A* [15] from the Literature Survey).
 */
const NODES: GraphNode[] = [
  { id: 'bmsit', name: 'BMSIT / Avalahalli', lat: 13.1338, lng: 77.5681 },
  { id: 'devanahalli', name: 'Devanahalli Hwy', lat: 13.2102, lng: 77.6845 },
  { id: 'bagalur', name: 'Bagalur Cross', lat: 13.1121, lng: 77.6041 },
  { id: 'yelahanka', name: 'Yelahanka Junction', lat: 13.1007, lng: 77.5963 },
  { id: 'yelahanka_nt', name: 'Yelahanka New Town', lat: 13.0992, lng: 77.5765 },
  { id: 'kogilu', name: 'Kogilu Cross', lat: 13.1072, lng: 77.6143 },
  { id: 'vidyaranyapura', name: 'Vidyaranyapura', lat: 13.0785, lng: 77.5588 },
  { id: 'jakkur', name: 'Jakkur Aerodrome', lat: 13.0771, lng: 77.6063 },
  { id: 'thanisandra', name: 'Thanisandra Main', lat: 13.066, lng: 77.631 },
  { id: 'sahakarnagar', name: 'Sahakarnagar', lat: 13.058, lng: 77.5905 },
  { id: 'hebbal', name: 'Hebbal Flyover', lat: 13.0358, lng: 77.597 },
  { id: 'sanjay_nagar', name: 'Sanjay Nagar / BEL Rd', lat: 13.0285, lng: 77.5692 },
  { id: 'yeshwanthpur', name: 'Yeshwanthpur', lat: 13.0258, lng: 77.5474 },
  { id: 'peenya', name: 'Peenya Industrial', lat: 13.0301, lng: 77.5231 },
  { id: 'malleswaram', name: 'Malleswaram', lat: 13.0031, lng: 77.5643 },
  { id: 'rt_nagar', name: 'RT Nagar', lat: 13.0218, lng: 77.5947 },
  { id: 'shivajinagar', name: 'Shivajinagar', lat: 12.9825, lng: 77.6042 },
  { id: 'mg_road', name: 'MG Road / Central', lat: 12.9736, lng: 77.5865 },
];

const UNDIRECTED_EDGES: Array<[string, string, number]> = [
  ['bmsit', 'yelahanka_nt', 34],
  ['bmsit', 'yelahanka', 36],
  ['bmsit', 'bagalur', 38],
  ['devanahalli', 'bagalur', 54],
  ['devanahalli', 'kogilu', 48],
  ['bagalur', 'yelahanka', 35],
  ['bagalur', 'kogilu', 36],
  ['yelahanka', 'yelahanka_nt', 28],
  ['yelahanka', 'kogilu', 32],
  ['yelahanka', 'jakkur', 38],
  ['yelahanka_nt', 'vidyaranyapura', 28],
  ['yelahanka_nt', 'sahakarnagar', 32],
  ['kogilu', 'jakkur', 34],
  ['kogilu', 'thanisandra', 30],
  ['vidyaranyapura', 'sanjay_nagar', 26],
  ['vidyaranyapura', 'yeshwanthpur', 26],
  ['jakkur', 'sahakarnagar', 30],
  ['jakkur', 'hebbal', 38],
  ['jakkur', 'thanisandra', 26],
  ['thanisandra', 'hebbal', 25],
  ['sahakarnagar', 'hebbal', 34],
  ['sahakarnagar', 'sanjay_nagar', 28],
  ['hebbal', 'rt_nagar', 26],
  ['hebbal', 'sanjay_nagar', 28],
  ['sanjay_nagar', 'yeshwanthpur', 26],
  ['sanjay_nagar', 'malleswaram', 25],
  ['yeshwanthpur', 'peenya', 26],
  ['yeshwanthpur', 'malleswaram', 24],
  ['rt_nagar', 'shivajinagar', 22],
  ['malleswaram', 'shivajinagar', 22],
  ['malleswaram', 'mg_road', 23],
  ['shivajinagar', 'mg_road', 24],
];

const NODE_MAP = new Map<string, GraphNode>(NODES.map((n) => [n.id, n]));
const ADJACENCY = new Map<string, GraphEdge[]>();

for (const n of NODES) {
  ADJACENCY.set(n.id, []);
}

for (const [from, to, avgSpeedKmh] of UNDIRECTED_EDGES) {
  const a = NODE_MAP.get(from);
  const b = NODE_MAP.get(to);
  if (!a || !b) continue;
  // Road winding factor ~1.22x over straight-line distance
  const distanceKm = Number((haversineKm(a, b) * 1.22).toFixed(2));
  ADJACENCY.get(from)!.push({ to, distanceKm, avgSpeedKmh });
  ADJACENCY.get(to)!.push({ to: from, distanceKm, avgSpeedKmh });
}

function findNearestNode(point: Coordinates): GraphNode {
  let best = NODES[0];
  let bestDist = Infinity;
  for (const node of NODES) {
    const d = haversineKm(point, node);
    if (d < bestDist) {
      bestDist = d;
      best = node;
    }
  }
  return best;
}

export interface RouteResult {
  distanceKm: number;
  etaMinutes: number;
  method: 'astar_road_graph' | 'haversine_fallback';
  path: RouteWaypoint[];
}

/**
 * Computes shortest travel-time route using A* search over the Bengaluru
 * arterial graph. Urgency applies an emergency-corridor speed factor
 * (ambulance siren vs regular traffic).
 */
export function computeRoute(
  origin: Coordinates,
  destination: Coordinates,
  urgency: UrgencyLevel,
): RouteResult {
  const speedMultiplier =
    urgency === 'critical' ? 1.28 : urgency === 'high' ? 1.12 : 1.0;

  const startNode = findNearestNode(origin);
  const goalNode = findNearestNode(destination);

  const straightKm = haversineKm(origin, destination);
  if (startNode.id === goalNode.id || straightKm < 0.8) {
    const dist = Math.max(0.4, Number((straightKm * 1.28).toFixed(2)));
    const eta = Math.max(2, Math.round((dist / (28 * speedMultiplier)) * 60));
    return {
      distanceKm: dist,
      etaMinutes: eta,
      method: 'haversine_fallback',
      path: [
        { nodeId: 'origin', name: 'Patient Location', lat: origin.lat, lng: origin.lng },
        {
          nodeId: 'destination',
          name: 'Destination Facility',
          lat: destination.lat,
          lng: destination.lng,
        },
      ],
    };
  }

  // Admissible heuristic: straight-line distance / optimistic max speed (55 km/h)
  const heuristicMinutes = (node: GraphNode) =>
    (haversineKm(node, goalNode) / (55 * speedMultiplier)) * 60;

  const openSet = new Set<string>([startNode.id]);
  const cameFrom = new Map<string, string>();
  const gScore = new Map<string, number>([[startNode.id, 0]]);
  const fScore = new Map<string, number>([[startNode.id, heuristicMinutes(startNode)]]);
  const gDist = new Map<string, number>([[startNode.id, 0]]);

  while (openSet.size > 0) {
    let current = '';
    let lowestF = Infinity;
    for (const id of openSet) {
      const score = fScore.get(id) ?? Infinity;
      if (score < lowestF) {
        lowestF = score;
        current = id;
      }
    }

    if (current === goalNode.id) {
      const nodeIds: string[] = [current];
      let cursor = current;
      while (cameFrom.has(cursor)) {
        cursor = cameFrom.get(cursor)!;
        nodeIds.unshift(cursor);
      }

      const startConnectorKm = haversineKm(origin, startNode) * 1.2;
      const endConnectorKm = haversineKm(goalNode, destination) * 1.2;
      const totalDistKm = Number(
        ((gDist.get(goalNode.id) ?? 0) + startConnectorKm + endConnectorKm).toFixed(2),
      );
      const connectorMinutes =
        ((startConnectorKm + endConnectorKm) / (25 * speedMultiplier)) * 60;
      const totalEta = Math.max(
        3,
        Math.round((gScore.get(goalNode.id) ?? 0) + connectorMinutes),
      );

      const path: RouteWaypoint[] = [
        { nodeId: 'origin', name: 'Patient Location', lat: origin.lat, lng: origin.lng },
        ...nodeIds.map((id) => {
          const n = NODE_MAP.get(id)!;
          return { nodeId: n.id, name: n.name, lat: n.lat, lng: n.lng };
        }),
        {
          nodeId: 'destination',
          name: 'Destination Facility',
          lat: destination.lat,
          lng: destination.lng,
        },
      ];

      return {
        distanceKm: totalDistKm,
        etaMinutes: totalEta,
        method: 'astar_road_graph',
        path,
      };
    }

    openSet.delete(current);
    const edges = ADJACENCY.get(current) ?? [];
    for (const edge of edges) {
      const edgeMinutes =
        (edge.distanceKm / (edge.avgSpeedKmh * speedMultiplier)) * 60;
      const tentativeG = (gScore.get(current) ?? Infinity) + edgeMinutes;
      if (tentativeG < (gScore.get(edge.to) ?? Infinity)) {
        cameFrom.set(edge.to, current);
        gScore.set(edge.to, tentativeG);
        gDist.set(edge.to, (gDist.get(current) ?? 0) + edge.distanceKm);
        const neighbor = NODE_MAP.get(edge.to)!;
        fScore.set(edge.to, tentativeG + heuristicMinutes(neighbor));
        openSet.add(edge.to);
      }
    }
  }

  // Fallback if graph were ever disconnected
  const fallbackDist = Number((straightKm * 1.3).toFixed(2));
  return {
    distanceKm: fallbackDist,
    etaMinutes: Math.max(3, Math.round((fallbackDist / (28 * speedMultiplier)) * 60)),
    method: 'haversine_fallback',
    path: [
      { nodeId: 'origin', name: 'Patient Location', lat: origin.lat, lng: origin.lng },
      {
        nodeId: 'destination',
        name: 'Destination Facility',
        lat: destination.lat,
        lng: destination.lng,
      },
    ],
  };
}
