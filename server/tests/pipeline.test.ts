import assert from 'node:assert/strict';
import test from 'node:test';
import { TRANSFER_STAGE_ORDER } from '../src/agents/coordinationAgent.js';
import { EmergencyOrchestrator } from '../src/agents/orchestrator.js';
import { VoiceAgent } from '../src/agents/voiceAgent.js';
import { AuthService } from '../src/auth/authService.js';
import { loadConfig } from '../src/config.js';
import { BENGALURU_LOCALITIES } from '../src/data/facilities.js';
import { computeRoute } from '../src/data/roadGraph.js';
import { ReceiverPool } from '../src/receivers/receiverPool.js';

test('VoiceAgent parses ICU, blood, and oxygen requests accurately', () => {
  const voice = new VoiceAgent();

  const icu = voice.parse({ text: 'Need an urgent ICU bed near Yelahanka immediately' });
  assert.equal(icu.need, 'icu_bed');
  assert.equal(icu.locationName, 'Yelahanka');
  assert.equal(icu.urgency, 'critical');
  assert.equal(icu.unitsNeeded, 1);

  const blood = voice.parse({ text: 'Emergency: 2 units of O- blood near Hebbal' });
  assert.equal(blood.need, 'blood');
  assert.equal(blood.bloodGroup, 'O-');
  assert.equal(blood.unitsNeeded, 2);
  assert.equal(blood.locationName, 'Hebbal');
  assert.equal(blood.urgency, 'critical');

  const oxygen = voice.parse({ text: 'Need 3 oxygen cylinders near Jakkur today' });
  assert.equal(oxygen.need, 'oxygen');
  assert.equal(oxygen.unitsNeeded, 3);
  assert.equal(oxygen.locationName, 'Jakkur');
  assert.equal(oxygen.urgency, 'high');
});

test('A* road graph computes positive distance, ETA, and waypoints', () => {
  const origin = BENGALURU_LOCALITIES.bmsit;
  const dest = BENGALURU_LOCALITIES.hebbal;
  const routeCritical = computeRoute(origin, dest, 'critical');
  const routeModerate = computeRoute(origin, dest, 'moderate');

  assert.equal(routeCritical.method, 'astar_road_graph');
  assert.ok(routeCritical.distanceKm > 5);
  assert.ok(routeCritical.path.length >= 3);
  assert.ok(routeCritical.etaMinutes <= routeModerate.etaMinutes);
});

test('Orchestrator calls 20+ ICU receivers in parallel with 100% ground-truth accuracy', async () => {
  const config = { ...loadConfig(), simulatedLatencyScale: 0.05, maxCallRetries: 1 };
  const pool = new ReceiverPool(config.simulatedLatencyScale);
  const orchestrator = new EmergencyOrchestrator(pool, config);

  const session = await orchestrator.createEmergency(
    { text: 'Critical ICU bed near Yelahanka right now' },
    { awaitCompletion: true },
  );

  assert.ok(
    session.metrics.facilitiesCalledInParallel >= 20,
    `Expected >= 20 parallel calls, got ${session.metrics.facilitiesCalledInParallel}`,
  );
  assert.equal(session.metrics.statusAccuracyPercent, 100);
  assert.equal(session.metrics.withinSla, true);
  assert.ok(session.metrics.retriesPerformed >= 1, 'Expected no_answer_once retry to trigger');
  assert.ok(session.rankedOptions.length > 0);
  assert.equal(session.phase, 'awaiting_selection');

  // Verify ranked shortlist is monotonically non-decreasing by ETA
  for (let i = 1; i < session.rankedOptions.length; i++) {
    assert.ok(
      session.rankedOptions[i].etaMinutes >= session.rankedOptions[i - 1].etaMinutes,
      'Shortlist must be sorted by ascending ETA',
    );
  }
});

test('CoordinationAgent holds units and delivers all 7 transfer stages', async () => {
  const config = { ...loadConfig(), simulatedLatencyScale: 0.05, maxCallRetries: 1 };
  const pool = new ReceiverPool(config.simulatedLatencyScale);
  const orchestrator = new EmergencyOrchestrator(pool, config);

  const session = await orchestrator.createEmergency(
    { text: 'Urgent 2 units of O- blood near Hebbal' },
    { awaitCompletion: true },
  );

  const chosen = session.rankedOptions[0];
  assert.ok(chosen, 'Expected at least one confirmed blood bank/hospital');

  const before = pool.getFacility(chosen.facilityId)!.inventory.bloodUnits['O-'] ?? 0;
  orchestrator.selectFacility(session.id, chosen.facilityId);
  const after = pool.getFacility(chosen.facilityId)!.inventory.bloodUnits['O-'] ?? 0;
  assert.equal(after, before - 2, 'Selected facility inventory should decrement atomically');

  for (let i = 0; i < TRANSFER_STAGE_ORDER.length; i++) {
    orchestrator.advanceTransfer(session.id);
  }

  const finalSession = orchestrator.getSession(session.id)!;
  assert.equal(finalSession.phase, 'completed');
  assert.equal(finalSession.transfer?.stage, 'closed');
  assert.equal(finalSession.transfer?.history.length, TRANSFER_STAGE_ORDER.length);
  assert.ok((finalSession.transfer?.smsLog.length ?? 0) >= 5);
});

test('AuthService enforces separate patient and hospital logins', () => {
  const pool = new ReceiverPool(0.05);
  const auth = new AuthService(pool.listFacilities());

  const patient = auth.login({
    email: 'patient@lifeline.ai',
    password: 'password123',
    expectedRole: 'patient',
  });
  assert.equal(patient.user.role, 'patient');
  assert.equal(auth.getUserFromToken(patient.token)?.email, 'patient@lifeline.ai');

  // Patient credentials cannot sign in on the Hospital portal tab
  assert.throws(() =>
    auth.login({
      email: 'patient@lifeline.ai',
      password: 'password123',
      expectedRole: 'hospital',
    }),
  );

  const hospital = auth.login({
    email: 'aster@hospital.ai',
    password: 'password123',
    expectedRole: 'hospital',
  });
  assert.equal(hospital.user.role, 'hospital');
  assert.equal(hospital.user.facilityId, 'fac-01');
});

test('VoiceAgent uses live GPS coordinates and Orchestrator updates Calling telemetry', async () => {
  const config = { ...loadConfig(), simulatedLatencyScale: 0.05, maxCallRetries: 1 };
  const pool = new ReceiverPool(config.simulatedLatencyScale);
  const orchestrator = new EmergencyOrchestrator(pool, config);

  const session = await orchestrator.createEmergency(
    {
      text: 'Urgent ICU bed right now',
      coordinatesOverride: { lat: 13.0545, lng: 77.592 }, // right near Hebbal / Aster CMI
    },
    { awaitCompletion: true },
  );

  assert.match(session.request.locationName, /Live GPS/i);
  assert.equal(session.request.coordinates.lat, 13.0545);

  const telemetry = orchestrator.getCallingTelemetry();
  assert.equal(telemetry.state, 'active_ready');
  assert.ok(telemetry.totalCallsCompleted >= 20);
  assert.ok(telemetry.recentCalls.length > 0);
  assert.ok(telemetry.avgLatencyMs >= 0);

  const overview = orchestrator.getHospitalOverview('fac-01');
  assert.ok(overview.incomingCalls.length >= 1);
});

test('ReceiverPool audits reservation holds and staff blood +/- updates', () => {
  const pool = new ReceiverPool(0.05);
  const before = pool.getFacility('fac-01')!.inventory.bloodUnits['O-'] ?? 0;

  pool.updateInventory('fac-01', { bloodUnits: { 'O-': before + 1 } }, 'Aster Desk');
  pool.updateInventory('fac-01', { bloodUnits: { 'O-': before - 1 } }, 'Aster Desk');
  const after = pool.getFacility('fac-01')!.inventory.bloodUnits['O-'] ?? 0;
  assert.equal(after, before - 1);

  const reserve = pool.reserveUnits('fac-01', 'blood', 'O-', 1, {
    actor: 'patient_selection',
    reservationId: 'LL-TEST01',
  });
  assert.equal(reserve.ok, true);

  const log = pool.getAuditLog('fac-01');
  assert.equal(log.length, 3);
  assert.equal(log[0].action, 'reservation_hold');
  assert.equal(log[0].reservationId, 'LL-TEST01');
  assert.equal(log[0].delta, -1);
});

test('Donor hub records voluntary donations, referrals, rewards, and updates blood bank DB', () => {
  const pool = new ReceiverPool(0.05);
  const auth = new AuthService(pool.listFacilities());

  const login = auth.login({
    email: 'donor@lifeline.ai',
    password: 'password123',
    expectedRole: 'donor',
  });
  assert.equal(login.user.role, 'donor');

  const beforeStock = pool.getFacility('fac-13')!.inventory.bloodUnits['O+'] ?? 0;
  const donation = pool.addDonationUnits('fac-13', 'O+', 1, login.user.name);
  assert.equal(donation.ok, true);
  assert.equal(donation.afterValue, beforeStock + 1);

  const afterProfile = auth.recordDonation(login.user.id, {
    facilityId: 'fac-13',
    facilityName: 'Lions Blood Bank Yelahanka',
    area: 'Yelahanka',
    bloodGroup: 'O+',
    units: 1,
  });
  assert.ok(afterProfile);
  assert.equal(afterProfile!.donationsCount, 2);

  const afterRef = auth.recordReferral(login.user.id, 'Friend A', '+91-90000-11111');
  assert.equal(afterRef!.referralsCount, 2);
  assert.ok(afterRef!.rewardPoints >= 300);
  assert.equal(pool.getAuditLog('fac-13')[0].action, 'donor_donation');
});

test('Transfer tracking enforces Hospital dispatch/transit and Patient final receipt confirmation', async () => {
  const config = { ...loadConfig(), simulatedLatencyScale: 0.05, maxCallRetries: 1 };
  const pool = new ReceiverPool(config.simulatedLatencyScale);
  const orchestrator = new EmergencyOrchestrator(pool, config);

  const session = await orchestrator.createEmergency(
    { text: 'Urgent 1 unit of O+ blood near Avalahalli' },
    { awaitCompletion: true },
  );
  const chosen = session.rankedOptions[0];
  assert.ok(chosen);

  orchestrator.selectFacility(session.id, chosen.facilityId);
  assert.equal(orchestrator.getSession(session.id)!.transfer!.stage, 'slot_held');

  // Patient cannot confirm receipt before hospital dispatches & marks en route
  assert.throws(() => orchestrator.confirmPatientReceived(session.id));

  // Hospital marks Dispatched then En Route
  orchestrator.advanceTransfer(session.id, undefined, { actorRole: 'hospital' });
  assert.equal(
    orchestrator.getSession(session.id)!.transfer!.stage,
    'ambulance_dispatched',
  );
  orchestrator.advanceTransfer(session.id, undefined, { actorRole: 'hospital' });
  assert.equal(orchestrator.getSession(session.id)!.transfer!.stage, 'en_route');

  // Hospital cannot advance past En Route — only the patient confirms received
  assert.throws(() =>
    orchestrator.advanceTransfer(session.id, undefined, { actorRole: 'hospital' }),
  );

  // Patient confirms receipt and closes the emergency report
  orchestrator.confirmPatientReceived(session.id);
  const finalSession = orchestrator.getSession(session.id)!;
  assert.equal(finalSession.transfer!.stage, 'closed');
  assert.equal(finalSession.phase, 'completed');
});
