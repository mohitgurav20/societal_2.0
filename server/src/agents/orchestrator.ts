import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { CallingAgent } from './callingAgent.js';
import { CoordinationAgent } from './coordinationAgent.js';
import { RankingAgent } from './rankingAgent.js';
import { VoiceAgent, type VoiceIntakeInput } from './voiceAgent.js';
import type { ServerConfig } from '../config.js';
import type { ReceiverPool } from '../receivers/receiverPool.js';
import type {
  AgentEvent,
  CallResult,
  CallingAgentTelemetry,
  EmergencySession,
  IncomingCallRecord,
  PipelinePhase,
} from '../types.js';

/**
 * Module 5: Orchestrator
 * Maintains shared context and task state across all four cooperating agents
 * (Voice → Calling → Ranking → Coordination), emits live AgentEvents over
 * EventEmitter for SSE streaming, and measures SLA & ground-truth accuracy.
 */
export class EmergencyOrchestrator {
  private readonly sessions = new Map<string, EmergencySession>();
  private readonly emitter = new EventEmitter();
  private readonly voiceAgent = new VoiceAgent();
  private readonly callingAgent: CallingAgent;
  private readonly rankingAgent = new RankingAgent();
  private readonly coordinationAgent: CoordinationAgent;

  // Live Calling Agent telemetry across all sessions
  private activeLines = 0;
  private totalCallsPlaced = 0;
  private totalCallsCompleted = 0;
  private totalConfirmedAvailable = 0;
  private totalRetries = 0;
  private totalLatencyMs = 0;
  private lastActivityAt: string | null = null;
  private recentCalls: IncomingCallRecord[] = [];

  constructor(
    private readonly receiverPool: ReceiverPool,
    private readonly config: ServerConfig,
  ) {
    this.callingAgent = new CallingAgent(receiverPool, {
      timeoutMs: config.callTimeoutMs,
      maxRetries: config.maxCallRetries,
    });
    this.coordinationAgent = new CoordinationAgent(receiverPool);
    this.emitter.setMaxListeners(100);
  }

  getSession(id: string): EmergencySession | undefined {
    return this.sessions.get(id);
  }

  listSessions(): EmergencySession[] {
    return Array.from(this.sessions.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }

  getCallingTelemetry(): CallingAgentTelemetry {
    return {
      state: this.activeLines > 0 ? 'dialing' : 'active_ready',
      mode: 'simulated_telephony',
      parallelCapacity: this.receiverPool.listFacilities().length,
      activeLines: this.activeLines,
      totalCallsPlaced: this.totalCallsPlaced,
      totalCallsCompleted: this.totalCallsCompleted,
      totalConfirmedAvailable: this.totalConfirmedAvailable,
      totalRetries: this.totalRetries,
      avgLatencyMs:
        this.totalCallsCompleted > 0
          ? Math.round(this.totalLatencyMs / this.totalCallsCompleted)
          : 0,
      lastActivityAt: this.lastActivityAt,
      recentCalls: this.recentCalls.slice(0, 25),
    };
  }

  getHospitalOverview(facilityId: string) {
    const incomingCalls = this.recentCalls.filter((c) => c.facilityId === facilityId);
    const activeHolds = Array.from(this.sessions.values())
      .filter((s) => s.transfer?.facilityId === facilityId)
      .map((s) => ({
        emergencyId: s.id,
        urgency: s.request.urgency,
        patientLocation: s.request.locationName,
        transfer: s.transfer!,
      }));

    return {
      facility: this.receiverPool.getFacility(facilityId),
      incomingCalls,
      activeHolds,
      auditLog: this.receiverPool.getAuditLog(facilityId),
      callingState: this.activeLines > 0 ? 'dialing' : 'active_ready',
    };
  }

  subscribe(emergencyId: string, listener: (event: AgentEvent) => void): () => void {
    const channel = `event:${emergencyId}`;
    this.emitter.on(channel, listener);
    return () => {
      this.emitter.off(channel, listener);
    };
  }

  /**
   * Parses emergency intake without launching calls yet (used by Voice preview).
   */
  previewParse(input: VoiceIntakeInput) {
    return this.voiceAgent.parse(input);
  }

  /**
   * Starts a full emergency workflow: Voice Agent parses request, Calling Agent
   * dials all capable facilities in parallel, and Ranking Agent builds the shortlist.
   * Returns immediately with the session ID while parallel calls execute in background
   * unless `awaitCompletion` is true (handy for tests & validation suite).
   */
  async createEmergency(
    input: VoiceIntakeInput,
    options?: { awaitCompletion?: boolean },
  ): Promise<EmergencySession> {
    const id = `emg-${crypto.randomBytes(4).toString('hex')}`;
    const now = new Date().toISOString();
    const request = this.voiceAgent.parse(input);
    const eligibleFacilities = this.receiverPool.listByCapability(request.need);

    const session: EmergencySession = {
      id,
      createdAt: now,
      updatedAt: now,
      phase: 'voice_intake',
      request,
      calls: eligibleFacilities.map((f) => ({
        facilityId: f.id,
        facilityName: f.name,
        facilityKind: f.kind,
        area: f.area,
        phone: f.phone,
        status: 'queued',
        availableUnits: 0,
        summary: 'Queued for parallel call',
        attempt: 0,
        latencyMs: 0,
        startedAt: now,
        transcript: [],
      })),
      rankedOptions: [],
      transfer: null,
      metrics: {
        facilitiesTargeted: eligibleFacilities.length,
        facilitiesCalledInParallel: 0,
        facilitiesResponded: 0,
        confirmedAvailableCount: 0,
        retriesPerformed: 0,
        timeToShortlistMs: 0,
        slaTargetMs: this.config.slaTargetMs,
        withinSla: true,
        statusAccuracyPercent: 100,
        mismatchedFacilities: [],
        transferStagesDelivered: 0,
      },
      events: [],
    };

    this.sessions.set(id, session);
    this.emit(session, 'voice', 'request_parsed', `Voice Agent parsed: ${this.describeRequest(request)}`, {
      request,
    });

    const pipelinePromise = this.runCallingAndRanking(session, eligibleFacilities);
    if (options?.awaitCompletion) {
      await pipelinePromise;
    } else {
      pipelinePromise.catch((err) => {
        this.emit(
          session,
          'orchestrator',
          'error',
          err instanceof Error ? err.message : 'Pipeline error',
        );
      });
    }

    return session;
  }

  selectFacility(
    emergencyId: string,
    facilityId: string,
    familyPhone?: string,
    actor?: string,
  ): EmergencySession {
    const session = this.sessions.get(emergencyId);
    if (!session) {
      throw new Error(`Emergency session not found: ${emergencyId}`);
    }

    const option = session.rankedOptions.find((o) => o.facilityId === facilityId);
    if (!option) {
      throw new Error(`Facility ${facilityId} is not in the confirmed ranked shortlist`);
    }

    session.transfer = this.coordinationAgent.startTransfer(
      session.request,
      option,
      familyPhone,
      { emergencyId: session.id, actor: actor ?? 'patient_selection' },
    );
    session.metrics.transferStagesDelivered = session.transfer.history.length;
    this.setPhase(session, 'coordinating');
    this.emit(
      session,
      'coordination',
      'transfer_updated',
      `Connected family to ${option.facilityName} (Ref ${session.transfer.reservationId})`,
      { transfer: session.transfer },
    );

    return session;
  }

  advanceTransfer(
    emergencyId: string,
    familyPhone?: string,
    options?: { actorRole?: 'hospital' | 'patient' },
  ): EmergencySession {
    const session = this.sessions.get(emergencyId);
    if (!session) {
      throw new Error(`Emergency session not found: ${emergencyId}`);
    }
    if (!session.transfer) {
      throw new Error('No active transfer to advance');
    }

    const currentStage = session.transfer.stage;
    if (options?.actorRole === 'hospital') {
      if (currentStage !== 'slot_held' && currentStage !== 'ambulance_dispatched') {
        throw new Error(
          currentStage === 'en_route'
            ? 'Resource is already en route. Only the patient can confirm receipt.'
            : `Hospital cannot advance from stage "${currentStage}".`,
        );
      }
    } else if (options?.actorRole === 'patient') {
      if (currentStage !== 'en_route' && currentStage !== 'patient_received') {
        throw new Error(
          'Waiting for the hospital/blood bank to dispatch and mark the resource en route before confirming receipt.',
        );
      }
    }

    const previousStage = session.transfer.stage;
    session.transfer = this.coordinationAgent.advanceStage(
      session.transfer,
      familyPhone,
    );
    session.metrics.transferStagesDelivered = session.transfer.history.length;

    if (session.transfer.stage === 'closed') {
      this.setPhase(session, 'completed');
    } else {
      session.updatedAt = new Date().toISOString();
    }

    if (session.transfer.stage !== previousStage) {
      const latest = session.transfer.history[session.transfer.history.length - 1];
      this.emit(
        session,
        'coordination',
        'transfer_updated',
        `Transfer stage: ${latest.label}`,
        { transfer: session.transfer },
      );
    }

    return session;
  }

  confirmPatientReceived(
    emergencyId: string,
    familyPhone?: string,
  ): EmergencySession {
    const session = this.sessions.get(emergencyId);
    if (!session) {
      throw new Error(`Emergency session not found: ${emergencyId}`);
    }
    if (!session.transfer) {
      throw new Error('No active transfer to confirm');
    }
    if (
      session.transfer.stage !== 'en_route' &&
      session.transfer.stage !== 'patient_received'
    ) {
      throw new Error(
        'Hospital/blood bank must mark the dispatch as en route before you can confirm receipt.',
      );
    }

    if (session.transfer.stage === 'en_route') {
      this.advanceTransfer(emergencyId, familyPhone, { actorRole: 'patient' });
    }
    if (session.transfer.stage === 'patient_received') {
      this.advanceTransfer(emergencyId, familyPhone, { actorRole: 'patient' });
    }
    return session;
  }

  private async runCallingAndRanking(
    session: EmergencySession,
    eligibleFacilities: ReturnType<ReceiverPool['listByCapability']>,
  ): Promise<void> {
    const startedMs = Date.now();

    // Capture ground truth before any reservation mutations happen
    const groundTruthMap = new Map(
      eligibleFacilities.map((f) => [
        f.id,
        this.receiverPool.getGroundTruth(
          f.id,
          session.request.need,
          session.request.bloodGroup,
          session.request.unitsNeeded,
        ),
      ]),
    );

    this.setPhase(session, 'calling_parallel');
    session.metrics.facilitiesCalledInParallel = eligibleFacilities.length;

    const callIndexMap = new Map<string, number>();
    session.calls.forEach((c, idx) => callIndexMap.set(c.facilityId, idx));

    const batch = await this.callingAgent.callInParallel(
      eligibleFacilities,
      session.request,
      {
        onCallStarted: (facility, attempt) => {
          this.activeLines += 1;
          this.totalCallsPlaced += 1;
          this.lastActivityAt = new Date().toISOString();
          const idx = callIndexMap.get(facility.id);
          if (idx !== undefined) {
            session.calls[idx] = {
              ...session.calls[idx],
              status: 'ringing',
              attempt,
              summary: 'Ringing desk...',
            };
          }
          this.emit(
            session,
            'calling',
            'call_started',
            `Dialing ${facility.name} (${facility.area})`,
            { facilityId: facility.id, attempt, status: 'ringing' },
          );
        },
        onCallRetry: (facility, nextAttempt) => {
          this.totalRetries += 1;
          this.lastActivityAt = new Date().toISOString();
          const idx = callIndexMap.get(facility.id);
          if (idx !== undefined) {
            session.calls[idx] = {
              ...session.calls[idx],
              status: 'ringing',
              attempt: nextAttempt,
              summary: `Retrying (attempt ${nextAttempt})...`,
            };
          }
          this.emit(
            session,
            'calling',
            'call_retry',
            `Retrying ${facility.name} after busy line (attempt ${nextAttempt})`,
            { facilityId: facility.id, attempt: nextAttempt, status: 'ringing' },
          );
        },
        onCallCompleted: (result: CallResult) => {
          this.activeLines = Math.max(0, this.activeLines - 1);
          this.totalCallsCompleted += 1;
          this.totalLatencyMs += result.latencyMs;
          this.lastActivityAt = new Date().toISOString();
          if (result.status === 'available') {
            this.totalConfirmedAvailable += 1;
          }
          this.recentCalls.unshift({
            id: `call-${crypto.randomBytes(3).toString('hex')}`,
            emergencyId: session.id,
            facilityId: result.facilityId,
            facilityName: result.facilityName,
            need: session.request.need,
            bloodGroup: session.request.bloodGroup,
            unitsNeeded: session.request.unitsNeeded,
            urgency: session.request.urgency,
            patientLocation: session.request.locationName,
            status: result.status,
            summary: result.summary,
            attempt: result.attempt,
            timestamp: result.answeredAt ?? new Date().toISOString(),
          });
          if (this.recentCalls.length > 200) {
            this.recentCalls.length = 200;
          }
          const idx = callIndexMap.get(result.facilityId);
          if (idx !== undefined) {
            session.calls[idx] = result;
          }
          session.metrics.facilitiesResponded = session.calls.filter(
            (c) => c.status !== 'queued' && c.status !== 'ringing',
          ).length;
          if (result.status === 'available') {
            session.metrics.confirmedAvailableCount += 1;
          }
          this.emit(
            session,
            'calling',
            'call_completed',
            `${result.facilityName}: ${result.summary}`,
            { call: result },
          );
        },
      },
    );

    session.calls = batch.results;
    session.metrics.retriesPerformed = batch.retriesPerformed;

    // Verify Calling Agent responses against ground truth
    const mismatches: string[] = [];
    for (const call of session.calls) {
      const truth = groundTruthMap.get(call.facilityId);
      if (!truth) continue;
      if (call.status !== truth.expectedStatus || call.availableUnits !== truth.expectedUnits) {
        mismatches.push(call.facilityName);
      }
    }
    const accuracy =
      session.calls.length === 0
        ? 100
        : Number(
            (((session.calls.length - mismatches.length) / session.calls.length) * 100).toFixed(
              1,
            ),
          );
    session.metrics.statusAccuracyPercent = accuracy;
    session.metrics.mismatchedFacilities = mismatches;

    // Ranking phase
    this.setPhase(session, 'ranking');
    const ranked = this.rankingAgent.rank(
      session.request,
      session.calls,
      eligibleFacilities,
    );
    session.rankedOptions = ranked;
    session.metrics.timeToShortlistMs = Date.now() - startedMs;
    session.metrics.withinSla =
      session.metrics.timeToShortlistMs <= this.config.slaTargetMs;
    session.metrics.confirmedAvailableCount = ranked.length;

    this.emit(
      session,
      'ranking',
      'ranking_completed',
      `Ranked ${ranked.length} confirmed options in ${(
        session.metrics.timeToShortlistMs / 1000
      ).toFixed(2)}s`,
      { rankedOptions: ranked, metrics: session.metrics },
    );

    this.setPhase(session, 'awaiting_selection');
  }

  private setPhase(session: EmergencySession, phase: PipelinePhase): void {
    session.phase = phase;
    session.updatedAt = new Date().toISOString();
    this.emit(
      session,
      'orchestrator',
      'phase_changed',
      `Phase → ${phase.replace(/_/g, ' ')}`,
      { phase, metrics: session.metrics },
    );
  }

  private emit(
    session: EmergencySession,
    agent: AgentEvent['agent'],
    type: AgentEvent['type'],
    message: string,
    payload?: unknown,
  ): void {
    const event: AgentEvent = {
      id: `evt-${crypto.randomBytes(3).toString('hex')}`,
      emergencyId: session.id,
      agent,
      type,
      message,
      timestamp: new Date().toISOString(),
      payload,
    };
    session.events.push(event);
    session.updatedAt = event.timestamp;
    this.emitter.emit(`event:${session.id}`, event);
  }

  private describeRequest(req: EmergencySession['request']): string {
    const label =
      req.need === 'icu_bed'
        ? `${req.unitsNeeded} ICU bed(s)`
        : req.need === 'blood'
          ? `${req.unitsNeeded} unit(s) ${req.bloodGroup ?? ''} blood`
          : `${req.unitsNeeded} oxygen cylinder(s)`;
    return `${label} near ${req.locationName} (${req.urgency})`;
  }
}
