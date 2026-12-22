import crypto from 'node:crypto';
import type { ReceiverPool } from '../receivers/receiverPool.js';
import type {
  RankedOption,
  StructuredEmergencyRequest,
  TransferStage,
  TransferState,
} from '../types.js';

export const TRANSFER_STAGE_ORDER: TransferStage[] = [
  'selected',
  'call_bridge_connected',
  'slot_held',
  'ambulance_dispatched',
  'en_route',
  'patient_received',
  'closed',
];

const STAGE_META: Record<TransferStage, { label: string; detail: string }> = {
  selected: {
    label: 'Facility Selected',
    detail: 'Family confirmed the preferred option from the ranked shortlist.',
  },
  call_bridge_connected: {
    label: 'Call Bridge Connected',
    detail: 'Simulated call bridge linked family directly with the hospital admission desk.',
  },
  slot_held: {
    label: 'Resource Held',
    detail: 'Bed/units atomically reserved in the receiver inventory.',
  },
  ambulance_dispatched: {
    label: 'Ambulance Dispatched',
    detail: 'Emergency transfer notified with destination route and reservation ID.',
  },
  en_route: {
    label: 'En Route',
    detail: 'Patient transport moving along the A* shortest-time corridor.',
  },
  patient_received: {
    label: 'Patient Received',
    detail: 'Facility desk confirmed patient arrival and handoff.',
  },
  closed: {
    label: 'Request Closed',
    detail: 'End-to-end emergency coordination completed successfully.',
  },
};

/**
 * Module 4: Coordination Agent
 * Locks availability at the chosen facility, simulates the family-to-facility
 * call bridge and SMS confirmation notifications, and manages the live
 * transfer lifecycle through closure.
 */
export class CoordinationAgent {
  constructor(private readonly receiverPool: ReceiverPool) {}

  startTransfer(
    request: StructuredEmergencyRequest,
    option: RankedOption,
    familyPhone = '+91-98450-00108',
    meta?: { emergencyId?: string; actor?: string },
  ): TransferState {
    const now = new Date().toISOString();
    const reservationId = `LL-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const resourceSummary =
      request.need === 'icu_bed'
        ? `${request.unitsNeeded} ICU Bed${request.unitsNeeded > 1 ? 's' : ''}`
        : request.need === 'blood'
          ? `${request.unitsNeeded} Unit${request.unitsNeeded > 1 ? 's' : ''} of ${request.bloodGroup ?? 'O+'} Blood`
          : `${request.unitsNeeded} Oxygen Cylinder${request.unitsNeeded > 1 ? 's' : ''}`;

    const reserveResult = this.receiverPool.reserveUnits(
      option.facilityId,
      request.need,
      request.bloodGroup,
      request.unitsNeeded,
      {
        actor: meta?.actor ?? 'patient_selection',
        emergencyId: meta?.emergencyId,
        reservationId,
      },
    );

    const history = [
      {
        stage: 'selected' as TransferStage,
        label: STAGE_META.selected.label,
        detail: `Selected ${option.facilityName} (${option.distanceKm} km, ETA ${option.etaMinutes} min).`,
        timestamp: now,
      },
      {
        stage: 'call_bridge_connected' as TransferStage,
        label: STAGE_META.call_bridge_connected.label,
        detail: `Bridged ${familyPhone} ↔ ${option.phone}.`,
        timestamp: now,
      },
      {
        stage: 'slot_held' as TransferStage,
        label: STAGE_META.slot_held.label,
        detail: reserveResult.ok
          ? `Held ${resourceSummary} (Ref ${reservationId}). ${reserveResult.remaining} remaining at facility.`
          : `Soft-hold created (Ref ${reservationId}); please verify at desk.`,
        timestamp: now,
      },
    ];

    return {
      reservationId,
      facilityId: option.facilityId,
      facilityName: option.facilityName,
      facilityPhone: option.phone,
      resourceSummary,
      heldUnits: reserveResult.ok ? request.unitsNeeded : 0,
      etaMinutes: option.etaMinutes,
      distanceKm: option.distanceKm,
      stage: 'slot_held',
      bridgeStatus: 'connected',
      callBridgeLines: [
        {
          speaker: 'agent',
          text: `Connecting family to ${option.facilityName} emergency desk with reservation ${reservationId} for ${resourceSummary}.`,
          timestamp: now,
        },
        {
          speaker: 'receiver',
          text: `Admission desk here. Hold ${reservationId} is logged for ${resourceSummary}. Our team is standing by — ETA ${option.etaMinutes} minutes.`,
          timestamp: now,
        },
      ],
      smsLog: [
        {
          id: `sms-${crypto.randomBytes(2).toString('hex')}`,
          to: familyPhone,
          body: `LifeLine AI Ref ${reservationId}: ${resourceSummary} held at ${option.facilityName}, ${option.area}. Distance ${option.distanceKm} km | ETA ${option.etaMinutes} min. Desk: ${option.phone}`,
          sentAt: now,
        },
      ],
      history,
    };
  }

  advanceStage(transfer: TransferState, familyPhone = '+91-98450-00108'): TransferState {
    const currentIndex = TRANSFER_STAGE_ORDER.indexOf(transfer.stage);
    if (currentIndex === -1 || currentIndex >= TRANSFER_STAGE_ORDER.length - 1) {
      return transfer;
    }

    const nextStage = TRANSFER_STAGE_ORDER[currentIndex + 1];
    const meta = STAGE_META[nextStage];
    const now = new Date().toISOString();

    const updated: TransferState = {
      ...transfer,
      stage: nextStage,
      bridgeStatus: nextStage === 'closed' || nextStage === 'patient_received' ? 'ended' : 'connected',
      history: [
        ...transfer.history,
        {
          stage: nextStage,
          label: meta.label,
          detail: meta.detail,
          timestamp: now,
        },
      ],
      smsLog: [
        ...transfer.smsLog,
        {
          id: `sms-${crypto.randomBytes(2).toString('hex')}`,
          to: familyPhone,
          body: `LifeLine AI [${transfer.reservationId}] Update: ${meta.label} — ${meta.detail}`,
          sentAt: now,
        },
      ],
      callBridgeLines:
        nextStage === 'patient_received'
          ? [
              ...transfer.callBridgeLines,
              {
                speaker: 'receiver',
                text: `Patient arrived and admitted under ref ${transfer.reservationId}. Transfer handoff complete.`,
                timestamp: now,
              },
            ]
          : transfer.callBridgeLines,
    };

    return updated;
  }
}
