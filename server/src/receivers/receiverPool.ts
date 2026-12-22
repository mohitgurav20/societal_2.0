import crypto from 'node:crypto';
import type { DbStore } from '../data/dbStore.js';
import { createSeedFacilities } from '../data/facilities.js';
import type {
  AuditLogEntry,
  BloodGroup,
  CallTranscriptLine,
  FacilityInventory,
  FacilityProfile,
  ResourceType,
} from '../types.js';

export interface ReceiverCheckRequest {
  need: ResourceType;
  bloodGroup?: BloodGroup;
  unitsNeeded: number;
  attempt: number;
}

export interface ReceiverCheckResponse {
  facilityId: string;
  status: 'available' | 'full' | 'out_of_stock' | 'no_answer';
  availableUnits: number;
  summary: string;
  transcript: CallTranscriptLine[];
}

export interface GroundTruthStatus {
  facilityId: string;
  expectedStatus: 'available' | 'full' | 'out_of_stock' | 'no_answer';
  expectedUnits: number;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cloneFacility(f: FacilityProfile): FacilityProfile {
  return {
    ...f,
    coordinates: { ...f.coordinates },
    capabilities: [...f.capabilities],
    inventory: {
      ...f.inventory,
      bloodUnits: { ...f.inventory.bloodUnits },
    },
  };
}

/**
 * Stateful pool of simulated hospital, blood bank, and oxygen supplier
 * receivers (Slide 9 & 10). Exposes ground-truth inspection so the validation
 * suite can rigorously verify Calling Agent accuracy.
 */
export class ReceiverPool {
  private facilities = new Map<string, FacilityProfile>();
  private auditLog: AuditLogEntry[] = [];
  private latencyScale: number;
  private dbStore?: DbStore;

  constructor(latencyScale = 1, seed?: FacilityProfile[], dbStore?: DbStore) {
    this.latencyScale = latencyScale;
    this.dbStore = dbStore;
    const loaded = dbStore?.load();
    if (loaded && loaded.facilities.length > 0 && !seed) {
      for (const f of loaded.facilities) {
        this.facilities.set(f.id, cloneFacility(f));
      }
      // Ensure newly added seed facilities appear even if an older DB file exists
      let merged = false;
      for (const f of createSeedFacilities()) {
        if (!this.facilities.has(f.id)) {
          this.facilities.set(f.id, cloneFacility(f));
          merged = true;
        }
      }
      this.auditLog = loaded.auditLog;
      if (merged) this.persist();
    } else {
      this.reset(seed, 'system_seed');
    }
  }

  reset(seed?: FacilityProfile[], actor = 'admin'): void {
    this.facilities.clear();
    const list = seed ?? createSeedFacilities();
    for (const f of list) {
      this.facilities.set(f.id, cloneFacility(f));
    }
    if (actor !== 'system_seed') {
      this.recordAudit({
        facilityId: 'all',
        facilityName: `All ${list.length} Facilities`,
        action: 'inventory_reset',
        resource: 'seed_inventory',
        beforeValue: 0,
        afterValue: list.length,
        delta: 0,
        actor,
        note: 'Reset all facility inventories to baseline seed counts.',
      });
    } else {
      this.persist();
    }
  }

  getAuditLog(facilityId?: string): AuditLogEntry[] {
    if (!facilityId) return [...this.auditLog];
    return this.auditLog.filter(
      (entry) => entry.facilityId === facilityId || entry.facilityId === 'all',
    );
  }

  private recordAudit(
    entry: Omit<AuditLogEntry, 'id' | 'timestamp'>,
  ): AuditLogEntry {
    const full: AuditLogEntry = {
      ...entry,
      id: `aud-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
    };
    this.auditLog.unshift(full);
    if (this.auditLog.length > 300) {
      this.auditLog.length = 300;
    }
    this.persist();
    return full;
  }

  private persist(): void {
    if (!this.dbStore) return;
    this.dbStore.save(this.listFacilities(), this.auditLog);
  }

  listFacilities(): FacilityProfile[] {
    return Array.from(this.facilities.values()).map(cloneFacility);
  }

  listByCapability(need: ResourceType): FacilityProfile[] {
    return Array.from(this.facilities.values())
      .filter((f) => f.capabilities.includes(need))
      .map(cloneFacility);
  }

  getFacility(id: string): FacilityProfile | undefined {
    const f = this.facilities.get(id);
    return f ? cloneFacility(f) : undefined;
  }

  updateInventory(
    id: string,
    patch: Partial<Pick<FacilityInventory, 'icuBedsAvailable' | 'oxygenCylindersAvailable'>> & {
      bloodUnits?: Partial<Record<BloodGroup, number>>;
      defaultBehavior?: FacilityProfile['defaultBehavior'];
    },
    actor = 'hospital_staff',
  ): FacilityProfile | undefined {
    const f = this.facilities.get(id);
    if (!f) return undefined;

    if (typeof patch.icuBedsAvailable === 'number') {
      const before = f.inventory.icuBedsAvailable;
      const after = Math.max(0, Math.floor(patch.icuBedsAvailable));
      if (after !== before) {
        f.inventory.icuBedsAvailable = after;
        this.recordAudit({
          facilityId: f.id,
          facilityName: f.name,
          action: 'staff_update',
          resource: 'ICU Bed',
          beforeValue: before,
          afterValue: after,
          delta: after - before,
          actor,
          note: `ICU beds adjusted from ${before} to ${after}.`,
        });
      }
    }
    if (typeof patch.oxygenCylindersAvailable === 'number') {
      const before = f.inventory.oxygenCylindersAvailable;
      const after = Math.max(0, Math.floor(patch.oxygenCylindersAvailable));
      if (after !== before) {
        f.inventory.oxygenCylindersAvailable = after;
        this.recordAudit({
          facilityId: f.id,
          facilityName: f.name,
          action: 'staff_update',
          resource: 'Oxygen Cylinder',
          beforeValue: before,
          afterValue: after,
          delta: after - before,
          actor,
          note: `Oxygen cylinders adjusted from ${before} to ${after}.`,
        });
      }
    }
    if (patch.bloodUnits) {
      for (const [group, count] of Object.entries(patch.bloodUnits)) {
        if (typeof count === 'number') {
          const bg = group as BloodGroup;
          const before = f.inventory.bloodUnits[bg] ?? 0;
          const after = Math.max(0, Math.floor(count));
          if (after !== before) {
            f.inventory.bloodUnits[bg] = after;
            this.recordAudit({
              facilityId: f.id,
              facilityName: f.name,
              action: 'staff_update',
              resource: `${bg} Blood`,
              beforeValue: before,
              afterValue: after,
              delta: after - before,
              actor,
              note: `${bg} blood units adjusted from ${before} to ${after}.`,
            });
          }
        }
      }
    }
    if (patch.defaultBehavior && patch.defaultBehavior !== f.defaultBehavior) {
      f.defaultBehavior = patch.defaultBehavior;
      this.persist();
    }

    return cloneFacility(f);
  }

  /**
   * Computes ground-truth availability for a facility without side effects.
   */
  getGroundTruth(
    facilityId: string,
    need: ResourceType,
    bloodGroup: BloodGroup | undefined,
    unitsNeeded: number,
  ): GroundTruthStatus | undefined {
    const f = this.facilities.get(facilityId);
    if (!f) return undefined;

    if (f.defaultBehavior === 'no_answer') {
      return { facilityId, expectedStatus: 'no_answer', expectedUnits: 0 };
    }

    const units = this.readUnits(f, need, bloodGroup);
    if (units >= unitsNeeded) {
      return { facilityId, expectedStatus: 'available', expectedUnits: units };
    }
    return {
      facilityId,
      expectedStatus: need === 'icu_bed' ? 'full' : 'out_of_stock',
      expectedUnits: units,
    };
  }

  /**
   * Simulates an inbound verification phone call answered by a facility desk.
   */
  async receiveCall(
    facilityId: string,
    req: ReceiverCheckRequest,
  ): Promise<ReceiverCheckResponse> {
    const f = this.facilities.get(facilityId);
    if (!f) {
      throw new Error(`Unknown facility id: ${facilityId}`);
    }

    const jitter = 0.8 + Math.random() * 0.4;
    const waitMs = Math.max(10, Math.round(f.baseResponseMs * jitter * this.latencyScale));
    await delay(waitMs);

    const askedAt = new Date().toISOString();
    const askLabel =
      req.need === 'icu_bed'
        ? `${req.unitsNeeded} ICU bed${req.unitsNeeded > 1 ? 's' : ''}`
        : req.need === 'blood'
          ? `${req.unitsNeeded} unit${req.unitsNeeded > 1 ? 's' : ''} of ${req.bloodGroup ?? 'O+'} blood`
          : `${req.unitsNeeded} medical oxygen cylinder${req.unitsNeeded > 1 ? 's' : ''}`;

    const transcript: CallTranscriptLine[] = [
      {
        speaker: 'agent',
        text: `Hello, this is LifeLine AI Emergency Desk. Do you currently have ${askLabel} available right now?`,
        timestamp: askedAt,
      },
    ];

    // Simulate unresponsive / busy line
    if (
      f.defaultBehavior === 'no_answer' ||
      (f.defaultBehavior === 'no_answer_once' && req.attempt === 1)
    ) {
      transcript.push({
        speaker: 'receiver',
        text:
          req.attempt === 1 && f.defaultBehavior === 'no_answer_once'
            ? '[Line busy — ringing timed out, retry eligible]'
            : '[No answer at reception desk]',
        timestamp: new Date().toISOString(),
      });
      return {
        facilityId,
        status: 'no_answer',
        availableUnits: 0,
        summary: 'No answer on desk line',
        transcript,
      };
    }

    const availableUnits = this.readUnits(f, req.need, req.bloodGroup);
    const repliedAt = new Date().toISOString();

    if (availableUnits >= req.unitsNeeded) {
      const resourceWord =
        req.need === 'icu_bed'
          ? `${availableUnits} ICU bed${availableUnits > 1 ? 's' : ''}`
          : req.need === 'blood'
            ? `${availableUnits} unit${availableUnits > 1 ? 's' : ''} of ${req.bloodGroup ?? 'O+'}`
            : `${availableUnits} oxygen cylinder${availableUnits > 1 ? 's' : ''}`;

      transcript.push({
        speaker: 'receiver',
        text: `Yes, confirmed. We currently have ${resourceWord} ready for immediate emergency admission/pickup.`,
        timestamp: repliedAt,
      });

      return {
        facilityId,
        status: 'available',
        availableUnits,
        summary: `${resourceWord} confirmed`,
        transcript,
      };
    }

    if (req.need === 'icu_bed') {
      transcript.push({
        speaker: 'receiver',
        text: 'Sorry, all our ICU beds are currently occupied.',
        timestamp: repliedAt,
      });
      return {
        facilityId,
        status: 'full',
        availableUnits: 0,
        summary: 'ICU full (0 beds free)',
        transcript,
      };
    }

    const shortageText =
      req.need === 'blood'
        ? availableUnits > 0
          ? `Only ${availableUnits} unit(s) of ${req.bloodGroup ?? 'O+'} in stock (need ${req.unitsNeeded}).`
          : `${req.bloodGroup ?? 'O+'} blood is currently out of stock.`
        : 'Medical oxygen cylinders are currently out of stock.';

    transcript.push({
      speaker: 'receiver',
      text: `Sorry, ${shortageText}`,
      timestamp: repliedAt,
    });
    return {
      facilityId,
      status: 'out_of_stock',
      availableUnits,
      summary:
        req.need === 'blood'
          ? availableUnits > 0
            ? `Low stock (${availableUnits}/${req.unitsNeeded})`
            : `${req.bloodGroup ?? 'O+'} out of stock`
          : 'Out of stock',
      transcript,
    };
  }

  /**
   * Atomically holds requested units when the Coordination Agent locks a facility.
   */
  reserveUnits(
    facilityId: string,
    need: ResourceType,
    bloodGroup: BloodGroup | undefined,
    units: number,
    meta?: { actor?: string; emergencyId?: string; reservationId?: string },
  ): { ok: boolean; remaining: number; auditEntry?: AuditLogEntry } {
    const f = this.facilities.get(facilityId);
    if (!f) return { ok: false, remaining: 0 };

    const current = this.readUnits(f, need, bloodGroup);
    if (current < units) {
      return { ok: false, remaining: current };
    }

    const resourceLabel =
      need === 'icu_bed'
        ? 'ICU Bed'
        : need === 'blood'
          ? `${bloodGroup ?? 'O+'} Blood`
          : 'Oxygen Cylinder';

    let remaining = current - units;
    if (need === 'icu_bed') {
      f.inventory.icuBedsAvailable = remaining;
    } else if (need === 'blood') {
      const group = bloodGroup ?? 'O+';
      remaining = (f.inventory.bloodUnits[group] ?? 0) - units;
      f.inventory.bloodUnits[group] = remaining;
    } else {
      f.inventory.oxygenCylindersAvailable = remaining;
    }

    const auditEntry = this.recordAudit({
      facilityId: f.id,
      facilityName: f.name,
      action: 'reservation_hold',
      resource: resourceLabel,
      beforeValue: current,
      afterValue: remaining,
      delta: -units,
      actor: meta?.actor ?? 'patient_selection',
      emergencyId: meta?.emergencyId,
      reservationId: meta?.reservationId,
      note: `Atomic hold ${meta?.reservationId ?? ''} reserved ${units} ${resourceLabel} (${current} → ${remaining}).`,
    });

    return { ok: true, remaining, auditEntry };
  }

  /**
   * Atomically adds blood units donated voluntarily by a registered donor
   * and records an audited DB entry.
   */
  addDonationUnits(
    facilityId: string,
    bloodGroup: BloodGroup,
    units: number,
    donorName: string,
  ): { ok: boolean; afterValue: number; facility?: FacilityProfile } {
    const f = this.facilities.get(facilityId);
    if (!f || !f.capabilities.includes('blood')) {
      return { ok: false, afterValue: 0 };
    }
    const safeUnits = Math.max(1, Math.min(5, Math.floor(units)));
    const before = f.inventory.bloodUnits[bloodGroup] ?? 0;
    const after = before + safeUnits;
    f.inventory.bloodUnits[bloodGroup] = after;

    this.recordAudit({
      facilityId: f.id,
      facilityName: f.name,
      action: 'donor_donation',
      resource: `${bloodGroup} Blood`,
      beforeValue: before,
      afterValue: after,
      delta: safeUnits,
      actor: `${donorName} (donor)`,
      note: `Voluntary donation of ${safeUnits} unit(s) ${bloodGroup} added to live stock.`,
    });

    return { ok: true, afterValue: after, facility: cloneFacility(f) };
  }

  private readUnits(
    f: FacilityProfile,
    need: ResourceType,
    bloodGroup?: BloodGroup,
  ): number {
    if (need === 'icu_bed') return f.inventory.icuBedsAvailable;
    if (need === 'blood') return f.inventory.bloodUnits[bloodGroup ?? 'O+'] ?? 0;
    return f.inventory.oxygenCylindersAvailable;
  }
}
