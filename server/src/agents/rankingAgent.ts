import { computeRoute } from '../data/roadGraph.js';
import type {
  CallResult,
  FacilityProfile,
  RankedOption,
  StructuredEmergencyRequest,
} from '../types.js';

/**
 * Module 3: Ranking Agent
 * Filters confirmed available facilities, computes A* road-graph distance
 * and travel time (ETA), scores each candidate by ETA, distance, urgency,
 * and spare capacity, and returns a ranked shortlist.
 */
export class RankingAgent {
  rank(
    request: StructuredEmergencyRequest,
    calls: CallResult[],
    facilities: FacilityProfile[],
  ): RankedOption[] {
    const facilityMap = new Map(facilities.map((f) => [f.id, f]));

    const confirmed = calls.filter((c) => c.status === 'available');

    const scored = confirmed
      .map((call) => {
        const facility = facilityMap.get(call.facilityId);
        if (!facility) return null;

        const route = computeRoute(
          request.coordinates,
          facility.coordinates,
          request.urgency,
        );

        // Lower score is better: primary weight on ETA, tie-break on distance and stock buffer
        const capacityBonus = Math.min(call.availableUnits, 6) * 0.25;
        const ratingBonus = (facility.rating - 4.0) * 0.4;
        const etaWeight = request.urgency === 'critical' ? 1.3 : 1.0;
        const score = Number(
          (
            route.etaMinutes * etaWeight +
            route.distanceKm * 0.35 -
            capacityBonus -
            ratingBonus
          ).toFixed(2),
        );

        const option: RankedOption = {
          rank: 0,
          facilityId: facility.id,
          facilityName: facility.name,
          facilityKind: facility.kind,
          area: facility.area,
          address: facility.address,
          phone: facility.phone,
          coordinates: facility.coordinates,
          availableUnits: call.availableUnits,
          distanceKm: route.distanceKm,
          etaMinutes: route.etaMinutes,
          routingMethod: route.method,
          routePath: route.path,
          score,
          callLatencyMs: call.latencyMs,
          summary: call.summary,
        };

        return option;
      })
      .filter((x): x is RankedOption => x !== null);

    scored.sort((a, b) => {
      if (a.etaMinutes !== b.etaMinutes) return a.etaMinutes - b.etaMinutes;
      if (a.distanceKm !== b.distanceKm) return a.distanceKm - b.distanceKm;
      return a.score - b.score;
    });

    return scored.map((opt, idx) => ({
      ...opt,
      rank: idx + 1,
    }));
  }
}
