import { BENGALURU_LOCALITIES } from '../data/facilities.js';
import { haversineKm } from '../data/roadGraph.js';
import type {
  BloodGroup,
  Coordinates,
  ResourceType,
  StructuredEmergencyRequest,
  UrgencyLevel,
} from '../types.js';

export interface VoiceIntakeInput {
  text: string;
  locationOverride?: string;
  coordinatesOverride?: Coordinates;
  needOverride?: ResourceType;
  bloodGroupOverride?: BloodGroup;
  urgencyOverride?: UrgencyLevel;
  unitsOverride?: number;
}

const BLOOD_PATTERNS: Array<{ group: BloodGroup; pattern: RegExp }> = [
  { group: 'AB-', pattern: /\bab\s*(?:-|neg(?:ative)?)\b/i },
  { group: 'AB+', pattern: /\bab\s*(?:\+|pos(?:itive)?)\b/i },
  { group: 'A-', pattern: /\ba\s*(?:-|neg(?:ative)?)\b/i },
  { group: 'A+', pattern: /\ba\s*(?:\+|pos(?:itive)?)\b/i },
  { group: 'B-', pattern: /\bb\s*(?:-|neg(?:ative)?)\b/i },
  { group: 'B+', pattern: /\bb\s*(?:\+|pos(?:itive)?)\b/i },
  { group: 'O-', pattern: /\bo\s*(?:-|neg(?:ative)?)\b/i },
  { group: 'O+', pattern: /\bo\s*(?:\+|pos(?:itive)?)\b/i },
];

const DEFAULT_LOCATION_NAME = 'Yelahanka';
const DEFAULT_COORDS: Coordinates = BENGALURU_LOCALITIES.yelahanka;

/**
 * Module 1: Voice Agent
 * Converts spoken or typed emergency text into a structured request
 * containing resource need, blood group (if applicable), units, location
 * coordinates, and urgency level.
 */
export class VoiceAgent {
  parse(input: VoiceIntakeInput): StructuredEmergencyRequest {
    const raw = input.text.trim();
    const lower = raw.toLowerCase();
    const missingFields: string[] = [];

    // 1. Detect resource need
    let need: ResourceType | undefined = input.needOverride;
    let detectedBloodGroup: BloodGroup | undefined = input.bloodGroupOverride;

    for (const bp of BLOOD_PATTERNS) {
      if (bp.pattern.test(raw)) {
        detectedBloodGroup = detectedBloodGroup ?? bp.group;
        break;
      }
    }

    if (!need) {
      if (/\b(oxygen|o2|cylinder|concentrator|breathing|hypoxia)\b/i.test(lower)) {
        need = 'oxygen';
      } else if (
        detectedBloodGroup ||
        /\b(blood|plasma|platelet|transfusion|donor|rbc|unit[s]?\s+of)\b/i.test(lower)
      ) {
        need = 'blood';
      } else if (
        /\b(icu|bed|ventilator|critical\s*care|intensive\s*care|trauma|ward)\b/i.test(lower)
      ) {
        need = 'icu_bed';
      } else {
        need = 'icu_bed';
        missingFields.push('need');
      }
    }

    if (need === 'blood' && !detectedBloodGroup) {
      missingFields.push('bloodGroup');
      detectedBloodGroup = 'O-';
    }

    // 2. Detect units needed
    let unitsNeeded = input.unitsOverride ?? 1;
    if (!input.unitsOverride) {
      const unitMatch = raw.match(
        /\b(\d+)\s*(?:(?:of|units?|bags?|oxygen|o2|medical|icu|blood)\s+){0,3}(?:units?|bags?|cylinders?|beds?)\b/i,
      );
      if (unitMatch) {
        unitsNeeded = Math.min(10, Math.max(1, Number(unitMatch[1])));
      }
    }

    // 3. Detect urgency level
    let urgency: UrgencyLevel = input.urgencyOverride ?? 'high';
    if (!input.urgencyOverride) {
      if (
        /\b(critical|urgent|urgently|emergency|immediately|right now|asap|accident|bleeding|stroke|heart attack|severe|stat|dying)\b/i.test(
          lower,
        )
      ) {
        urgency = 'critical';
      } else if (/\b(soon|today|within an hour|need fast|high)\b/i.test(lower)) {
        urgency = 'high';
      } else if (/\b(moderate|scheduled|stable|tomorrow|later|non-urgent)\b/i.test(lower)) {
        urgency = 'moderate';
      }
    }

    // 4. Detect location name and resolve Bengaluru coordinates
    let locationName = input.locationOverride?.trim() || '';
    let coordinates: Coordinates | undefined = input.coordinatesOverride;

    if (coordinates && !locationName) {
      // Find nearest named locality when browser live GPS coordinates are provided
      let nearestKey = 'Live GPS';
      let nearestDist = Infinity;
      for (const [key, loc] of Object.entries(BENGALURU_LOCALITIES)) {
        const d = haversineKm(coordinates, loc);
        if (d < nearestDist) {
          nearestDist = d;
          nearestKey = key
            .split(' ')
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' ');
        }
      }
      locationName =
        nearestDist <= 25
          ? `Live GPS (near ${nearestKey})`
          : `Live GPS (${coordinates.lat.toFixed(4)}, ${coordinates.lng.toFixed(4)})`;
    } else if (!locationName) {
      // Check known localities longest-first so "yelahanka" matches before shorter tokens
      const keys = Object.keys(BENGALURU_LOCALITIES).sort((a, b) => b.length - a.length);
      for (const key of keys) {
        if (lower.includes(key)) {
          locationName = key
            .split(' ')
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' ');
          coordinates = coordinates ?? BENGALURU_LOCALITIES[key];
          break;
        }
      }
    } else if (!coordinates) {
      const matched = BENGALURU_LOCALITIES[locationName.toLowerCase()];
      if (matched) coordinates = matched;
    }

    if (!locationName) {
      locationName = DEFAULT_LOCATION_NAME;
      missingFields.push('location');
    }
    if (!coordinates) {
      coordinates = DEFAULT_COORDS;
    }

    const confidence =
      missingFields.length === 0 ? 0.96 : missingFields.length === 1 ? 0.78 : 0.62;

    let followUpQuestion: string | undefined;
    if (missingFields.includes('bloodGroup')) {
      followUpQuestion = 'Which blood group is needed (for example, O-, O+, A+, or B+)?';
    } else if (missingFields.includes('location')) {
      followUpQuestion =
        'I defaulted to Yelahanka — share your exact area if the patient is elsewhere.';
    } else if (missingFields.includes('need')) {
      followUpQuestion =
        'Please confirm whether you need an ICU bed, blood units, or medical oxygen.';
    }

    return {
      need,
      bloodGroup: need === 'blood' ? detectedBloodGroup : undefined,
      unitsNeeded,
      locationName,
      coordinates,
      urgency,
      rawText: raw,
      extractor: 'local_nlu',
      confidence,
      missingFields,
      followUpQuestion,
    };
  }
}
