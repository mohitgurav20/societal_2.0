export type ResourceType = 'icu_bed' | 'blood' | 'oxygen';

export type BloodGroup = 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-';

export type UrgencyLevel = 'critical' | 'high' | 'moderate';

export type FacilityKind = 'hospital' | 'blood_bank' | 'oxygen_supplier';

export type CallStatus =
  | 'queued'
  | 'ringing'
  | 'available'
  | 'full'
  | 'out_of_stock'
  | 'no_answer'
  | 'error';

export type TransferStage =
  | 'selected'
  | 'call_bridge_connected'
  | 'slot_held'
  | 'ambulance_dispatched'
  | 'en_route'
  | 'patient_received'
  | 'closed';

export type PipelinePhase =
  | 'idle'
  | 'voice_intake'
  | 'calling_parallel'
  | 'ranking'
  | 'awaiting_selection'
  | 'coordinating'
  | 'completed';

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface FacilityInventory {
  icuBedsAvailable: number;
  icuBedsTotal: number;
  bloodUnits: Partial<Record<BloodGroup, number>>;
  oxygenCylindersAvailable: number;
}

export interface FacilityProfile {
  id: string;
  name: string;
  kind: FacilityKind;
  area: string;
  address: string;
  phone: string;
  coordinates: Coordinates;
  capabilities: ResourceType[];
  rating: number;
  /** Simulated call behavior for deterministic testing & demos */
  defaultBehavior: 'responsive' | 'slow' | 'no_answer_once' | 'no_answer';
  baseResponseMs: number;
  inventory: FacilityInventory;
}

export interface StructuredEmergencyRequest {
  need: ResourceType;
  bloodGroup?: BloodGroup;
  unitsNeeded: number;
  locationName: string;
  coordinates: Coordinates;
  urgency: UrgencyLevel;
  rawText: string;
  patientNote?: string;
  extractor: 'local_nlu' | 'llm';
  confidence: number;
  missingFields: string[];
  followUpQuestion?: string;
}

export interface CallTranscriptLine {
  speaker: 'agent' | 'receiver';
  text: string;
  timestamp: string;
}

export interface CallResult {
  facilityId: string;
  facilityName: string;
  facilityKind: FacilityKind;
  area: string;
  phone: string;
  status: CallStatus;
  availableUnits: number;
  summary: string;
  attempt: number;
  latencyMs: number;
  startedAt: string;
  answeredAt?: string;
  transcript: CallTranscriptLine[];
}

export interface RouteWaypoint {
  nodeId: string;
  name: string;
  lat: number;
  lng: number;
}

export interface RankedOption {
  rank: number;
  facilityId: string;
  facilityName: string;
  facilityKind: FacilityKind;
  area: string;
  address: string;
  phone: string;
  coordinates: Coordinates;
  availableUnits: number;
  distanceKm: number;
  etaMinutes: number;
  routingMethod: 'astar_road_graph' | 'haversine_fallback';
  routePath: RouteWaypoint[];
  score: number;
  callLatencyMs: number;
  summary: string;
}

export interface SmsMessage {
  id: string;
  to: string;
  body: string;
  sentAt: string;
}

export interface TransferUpdate {
  stage: TransferStage;
  label: string;
  detail: string;
  timestamp: string;
}

export interface TransferState {
  reservationId: string;
  facilityId: string;
  facilityName: string;
  facilityPhone: string;
  resourceSummary: string;
  heldUnits: number;
  etaMinutes: number;
  distanceKm: number;
  stage: TransferStage;
  bridgeStatus: 'connecting' | 'connected' | 'ended';
  callBridgeLines: CallTranscriptLine[];
  smsLog: SmsMessage[];
  history: TransferUpdate[];
}

export interface EmergencyMetrics {
  facilitiesTargeted: number;
  facilitiesCalledInParallel: number;
  facilitiesResponded: number;
  confirmedAvailableCount: number;
  retriesPerformed: number;
  timeToShortlistMs: number;
  slaTargetMs: number;
  withinSla: boolean;
  statusAccuracyPercent: number;
  mismatchedFacilities: string[];
  transferStagesDelivered: number;
}

export interface AgentEvent {
  id: string;
  emergencyId: string;
  agent: 'orchestrator' | 'voice' | 'calling' | 'ranking' | 'coordination';
  type:
    | 'phase_changed'
    | 'request_parsed'
    | 'call_started'
    | 'call_retry'
    | 'call_completed'
    | 'ranking_completed'
    | 'transfer_updated'
    | 'error';
  message: string;
  timestamp: string;
  payload?: unknown;
}

export interface EmergencySession {
  id: string;
  createdAt: string;
  updatedAt: string;
  phase: PipelinePhase;
  request: StructuredEmergencyRequest;
  calls: CallResult[];
  rankedOptions: RankedOption[];
  transfer: TransferState | null;
  metrics: EmergencyMetrics;
  events: AgentEvent[];
}

export interface ValidationCheckResult {
  name: string;
  method: string;
  target: string;
  measured: string;
  passed: boolean;
  details: string;
}

export interface ValidationReport {
  runAt: string;
  allPassed: boolean;
  durationMs: number;
  checks: ValidationCheckResult[];
  summary: {
    facilitiesCalledAtOnce: number;
    maxTimeToShortlistMs: number;
    statusAccuracyPercent: number;
    transferStagesCovered: number;
  };
}

export type UserRole = 'patient' | 'hospital' | 'donor';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  facilityId?: string;
  facilityName?: string;
  bloodGroup?: BloodGroup;
  referralCode?: string;
  createdAt: string;
}

export interface DonationRecord {
  id: string;
  facilityId: string;
  facilityName: string;
  area: string;
  bloodGroup: BloodGroup;
  units: number;
  pointsEarned: number;
  timestamp: string;
}

export interface ReferralRecord {
  id: string;
  friendName: string;
  friendContact: string;
  pointsEarned: number;
  timestamp: string;
}

export interface DonorCheckpoint {
  id: string;
  title: string;
  description: string;
  target: number;
  current: number;
  metric: 'donations' | 'referrals' | 'points';
  reward: string;
  unlocked: boolean;
}

export interface DonorProfile {
  userId: string;
  name: string;
  email: string;
  bloodGroup: BloodGroup;
  referralCode: string;
  donationsCount: number;
  totalUnitsDonated: number;
  referralsCount: number;
  rewardPoints: number;
  tier: 'Starter' | 'Bronze' | 'Silver' | 'Gold' | 'Platinum';
  livesImpacted: number;
  checkpoints: DonorCheckpoint[];
  donations: DonationRecord[];
  referrals: ReferralRecord[];
}

export interface IncomingCallRecord {
  id: string;
  emergencyId: string;
  facilityId: string;
  facilityName: string;
  need: ResourceType;
  bloodGroup?: BloodGroup;
  unitsNeeded: number;
  urgency: UrgencyLevel;
  patientLocation: string;
  status: CallStatus;
  summary: string;
  attempt: number;
  timestamp: string;
}

export interface CallingAgentTelemetry {
  state: 'active_ready' | 'dialing';
  mode: 'simulated_telephony' | 'twilio_live';
  parallelCapacity: number;
  activeLines: number;
  totalCallsPlaced: number;
  totalCallsCompleted: number;
  totalConfirmedAvailable: number;
  totalRetries: number;
  avgLatencyMs: number;
  lastActivityAt: string | null;
  recentCalls: IncomingCallRecord[];
}

export type AuditAction =
  | 'reservation_hold'
  | 'staff_update'
  | 'donor_donation'
  | 'inventory_reset';

export interface AuditLogEntry {
  id: string;
  facilityId: string;
  facilityName: string;
  action: AuditAction;
  resource: string;
  beforeValue: number;
  afterValue: number;
  delta: number;
  actor: string;
  emergencyId?: string;
  reservationId?: string;
  note: string;
  timestamp: string;
}
