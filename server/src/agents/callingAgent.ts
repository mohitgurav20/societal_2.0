import type { ReceiverPool } from '../receivers/receiverPool.js';
import type {
  CallResult,
  FacilityProfile,
  StructuredEmergencyRequest,
} from '../types.js';

export interface CallingAgentHooks {
  onCallStarted?: (facility: FacilityProfile, attempt: number) => void;
  onCallRetry?: (facility: FacilityProfile, nextAttempt: number) => void;
  onCallCompleted?: (result: CallResult) => void;
}

export interface CallingAgentOptions {
  timeoutMs: number;
  maxRetries: number;
}

export interface CallingBatchResult {
  results: CallResult[];
  retriesPerformed: number;
  durationMs: number;
}

/**
 * Module 2: Calling Agent
 * Contacts all eligible facilities in parallel using Promise.allSettled,
 * enforces per-call timeouts, and performs automatic retries on busy /
 * no_answer lines ("try next facility / retry" loop from Slide 11).
 */
export class CallingAgent {
  constructor(
    private readonly receiverPool: ReceiverPool,
    private readonly options: CallingAgentOptions,
  ) {}

  async callInParallel(
    facilities: FacilityProfile[],
    request: StructuredEmergencyRequest,
    hooks?: CallingAgentHooks,
  ): Promise<CallingBatchResult> {
    const startedBatch = Date.now();
    let retriesPerformed = 0;

    const tasks = facilities.map(async (facility): Promise<CallResult> => {
      const startedAt = new Date().toISOString();
      const maxAttempts = 1 + Math.max(0, this.options.maxRetries);

      let lastResult: CallResult | null = null;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (attempt === 1) {
          hooks?.onCallStarted?.(facility, attempt);
        } else {
          retriesPerformed += 1;
          hooks?.onCallRetry?.(facility, attempt);
        }

        const attemptStart = Date.now();
        try {
          const response = await this.withTimeout(
            this.receiverPool.receiveCall(facility.id, {
              need: request.need,
              bloodGroup: request.bloodGroup,
              unitsNeeded: request.unitsNeeded,
              attempt,
            }),
            this.options.timeoutMs,
          );

          lastResult = {
            facilityId: facility.id,
            facilityName: facility.name,
            facilityKind: facility.kind,
            area: facility.area,
            phone: facility.phone,
            status: response.status,
            availableUnits: response.availableUnits,
            summary: response.summary,
            attempt,
            latencyMs: Date.now() - attemptStart,
            startedAt,
            answeredAt: new Date().toISOString(),
            transcript: response.transcript,
          };

          // Only retry transient no_answer responses
          if (response.status !== 'no_answer' || attempt === maxAttempts) {
            break;
          }
        } catch (err) {
          const reason = err instanceof Error ? err.message : 'Call failed';
          lastResult = {
            facilityId: facility.id,
            facilityName: facility.name,
            facilityKind: facility.kind,
            area: facility.area,
            phone: facility.phone,
            status: 'no_answer',
            availableUnits: 0,
            summary: reason,
            attempt,
            latencyMs: Date.now() - attemptStart,
            startedAt,
            answeredAt: new Date().toISOString(),
            transcript: [
              {
                speaker: 'agent',
                text: `Dialing ${facility.name} (${facility.phone})...`,
                timestamp: startedAt,
              },
              {
                speaker: 'receiver',
                text: `[${reason}]`,
                timestamp: new Date().toISOString(),
              },
            ],
          };
        }
      }

      const finalResult = lastResult!;
      hooks?.onCallCompleted?.(finalResult);
      return finalResult;
    });

    const settled = await Promise.allSettled(tasks);
    const results: CallResult[] = settled.map((s, idx) => {
      if (s.status === 'fulfilled') return s.value;
      const facility = facilities[idx];
      return {
        facilityId: facility.id,
        facilityName: facility.name,
        facilityKind: facility.kind,
        area: facility.area,
        phone: facility.phone,
        status: 'error',
        availableUnits: 0,
        summary: String(s.reason ?? 'Unexpected error'),
        attempt: 1,
        latencyMs: 0,
        startedAt: new Date().toISOString(),
        transcript: [],
      };
    });

    return {
      results,
      retriesPerformed,
      durationMs: Date.now() - startedBatch,
    };
  }

  private async withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<T>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Call timed out')), timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
