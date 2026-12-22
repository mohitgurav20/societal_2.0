import { Router } from 'express';
import type { EmergencyOrchestrator } from '../agents/orchestrator.js';
import type { AuthService } from '../auth/authService.js';
import type { ServerConfig } from '../config.js';
import { BENGALURU_LOCALITIES } from '../data/facilities.js';
import type { ReceiverPool } from '../receivers/receiverPool.js';
import {
  isTwilioConfigured,
  placeTwilioTestCall,
} from '../telephony/twilioClient.js';
import type { UserRole } from '../types.js';
import { runValidationSuite } from '../validation/suite.js';

function readBearerToken(authHeader?: string): string | undefined {
  if (!authHeader) return undefined;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim();
}

export function createApiRouter(
  orchestrator: EmergencyOrchestrator,
  receiverPool: ReceiverPool,
  authService: AuthService,
  config: ServerConfig,
): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'lifeline-ai',
      facilitiesCount: receiverPool.listFacilities().length,
      llmMode: config.llmProvider === 'none' ? 'local_nlu' : config.llmProvider,
      slaTargetMs: config.slaTargetMs,
      timestamp: new Date().toISOString(),
    });
  });

  // --- Separate Patient, Hospital & Donor Authentication ---
  router.post('/auth/register', (req, res) => {
    try {
      const role: UserRole =
        req.body?.role === 'hospital'
          ? 'hospital'
          : req.body?.role === 'donor'
            ? 'donor'
            : 'patient';
      let facilityName: string | undefined;
      if (role === 'hospital' && typeof req.body?.facilityId === 'string') {
        const fac = receiverPool.getFacility(req.body.facilityId);
        if (!fac) {
          res.status(400).json({ error: 'Selected hospital facility was not found' });
          return;
        }
        facilityName = fac.name;
      }

      const result = authService.register({
        name: String(req.body?.name ?? ''),
        email: String(req.body?.email ?? ''),
        phone: typeof req.body?.phone === 'string' ? req.body.phone : undefined,
        password: String(req.body?.password ?? ''),
        role,
        facilityId: typeof req.body?.facilityId === 'string' ? req.body.facilityId : undefined,
        facilityName,
        bloodGroup: typeof req.body?.bloodGroup === 'string' ? req.body.bloodGroup : undefined,
        referredByCode:
          typeof req.body?.referredByCode === 'string' ? req.body.referredByCode : undefined,
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Registration failed',
      });
    }
  });

  router.post('/auth/login', (req, res) => {
    try {
      const expectedRole: UserRole | undefined =
        req.body?.role === 'hospital'
          ? 'hospital'
          : req.body?.role === 'donor'
            ? 'donor'
            : req.body?.role === 'patient'
              ? 'patient'
              : undefined;
      const result = authService.login({
        email: String(req.body?.email ?? ''),
        password: String(req.body?.password ?? ''),
        expectedRole,
      });
      res.json(result);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Invalid credentials',
      });
    }
  });

  router.get('/auth/me', (req, res) => {
    const token = readBearerToken(req.headers.authorization);
    const user = authService.getUserFromToken(token);
    if (!user) {
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }
    res.json({ user });
  });

  router.post('/auth/logout', (req, res) => {
    authService.logout(readBearerToken(req.headers.authorization));
    res.json({ ok: true });
  });

  const twilioCallLog: Array<{
    id: string;
    to: string;
    facilityName?: string;
    mode: string;
    status: string;
    callSid?: string;
    message: string;
    timestamp: string;
  }> = [];

  // --- Active Calling Agent Telemetry ---
  router.get('/calling/status', (_req, res) => {
    const telemetry = orchestrator.getCallingTelemetry();
    res.json({
      telemetry: {
        ...telemetry,
        mode: isTwilioConfigured(config) ? 'twilio_live' : 'simulated_telephony',
      },
      twilioConfigured: isTwilioConfigured(config),
      twilioCallLog: twilioCallLog.slice(0, 15),
    });
  });

  // --- Place a real outbound test call (Twilio) to user's or facility's phone ---
  router.post('/calling/test-call', async (req, res) => {
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const facilityName =
      typeof req.body?.facilityName === 'string' ? req.body.facilityName.trim() : undefined;
    const message =
      typeof req.body?.message === 'string' && req.body.message.trim()
        ? req.body.message.trim()
        : facilityName
          ? `Hello ${facilityName}, this is LifeLine AI Emergency Desk confirming an emergency reservation. Please prepare the requested resource immediately.`
          : 'Hello! This is LifeLine AI Emergency Desk calling to verify live ICU bed, blood, and oxygen availability. Your test call connected successfully.';

    if (!phone) {
      res.status(400).json({ error: 'Phone number is required (e.g., +919845000108)' });
      return;
    }

    try {
      const result = await placeTwilioTestCall(config, phone, message);
      twilioCallLog.unshift({
        id: `tw-${Date.now()}`,
        to: result.to,
        facilityName,
        mode: result.mode,
        status: result.status,
        callSid: result.callSid,
        message: result.message,
        timestamp: new Date().toISOString(),
      });
      res.json(result);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Test call failed';
      twilioCallLog.unshift({
        id: `tw-${Date.now()}`,
        to: phone,
        facilityName,
        mode: 'twilio_live',
        status: 'failed',
        message: errMsg,
        timestamp: new Date().toISOString(),
      });
      res.status(400).json({ error: errMsg });
    }
  });

  // --- Volunteer Donor Hub (profile, donations, referrals, checkpoints) ---
  router.get('/donor/profile', (req, res) => {
    const user = authService.getUserFromToken(readBearerToken(req.headers.authorization));
    if (!user || user.role !== 'donor') {
      res.status(401).json({ error: 'Sign in with a donor account to view donor rewards' });
      return;
    }
    const profile = authService.getDonorProfile(user.id);
    res.json({ profile });
  });

  router.post('/donor/donate', (req, res) => {
    const user = authService.getUserFromToken(readBearerToken(req.headers.authorization));
    if (!user || user.role !== 'donor') {
      res.status(401).json({ error: 'Sign in with a donor account to donate blood' });
      return;
    }
    const facilityId = typeof req.body?.facilityId === 'string' ? req.body.facilityId : '';
    const units = Math.max(1, Math.min(3, Number(req.body?.units ?? 1)));
    const bloodGroup = req.body?.bloodGroup ?? user.bloodGroup ?? 'O+';

    const result = receiverPool.addDonationUnits(facilityId, bloodGroup, units, user.name);
    if (!result.ok || !result.facility) {
      res.status(400).json({ error: 'Selected facility does not accept blood donations' });
      return;
    }

    const profile = authService.recordDonation(user.id, {
      facilityId: result.facility.id,
      facilityName: result.facility.name,
      area: result.facility.area,
      bloodGroup,
      units,
    });
    res.json({ profile, facility: result.facility });
  });

  router.post('/donor/refer', (req, res) => {
    const user = authService.getUserFromToken(readBearerToken(req.headers.authorization));
    if (!user || user.role !== 'donor') {
      res.status(401).json({ error: 'Sign in with a donor account to refer friends' });
      return;
    }
    const friendName = typeof req.body?.friendName === 'string' ? req.body.friendName.trim() : '';
    const friendContact =
      typeof req.body?.friendContact === 'string' ? req.body.friendContact.trim() : '';
    if (!friendName || !friendContact) {
      res.status(400).json({ error: 'Friend name and phone/email are required' });
      return;
    }
    const profile = authService.recordReferral(user.id, friendName, friendContact);
    res.json({ profile });
  });

  // --- Hospital Portal Overview (live incoming calls + holds for their facility) ---
  router.get('/hospital/overview', (req, res) => {
    const token = readBearerToken(req.headers.authorization);
    const user = authService.getUserFromToken(token);
    const requestedFacilityId =
      typeof req.query.facilityId === 'string' ? req.query.facilityId : undefined;
    const facilityId = user?.role === 'hospital' ? user.facilityId : requestedFacilityId;

    if (!facilityId) {
      res.status(400).json({ error: 'Sign in as hospital staff or provide facilityId' });
      return;
    }

    const overview = orchestrator.getHospitalOverview(facilityId);
    if (!overview.facility) {
      res.status(404).json({ error: 'Facility not found' });
      return;
    }

    res.json(overview);
  });

  router.get('/localities', (_req, res) => {
    res.json({ localities: BENGALURU_LOCALITIES });
  });

  router.get('/audit', (req, res) => {
    const facilityId =
      typeof req.query.facilityId === 'string' ? req.query.facilityId : undefined;
    res.json({ auditLog: receiverPool.getAuditLog(facilityId) });
  });

  router.get('/facilities', (_req, res) => {
    res.json({ facilities: receiverPool.listFacilities() });
  });

  router.patch('/facilities/:id', (req, res) => {
    const user = authService.getUserFromToken(readBearerToken(req.headers.authorization));
    const actor = user ? `${user.name} (${user.role})` : 'staff_console';
    const updated = receiverPool.updateInventory(req.params.id, req.body ?? {}, actor);
    if (!updated) {
      res.status(404).json({ error: 'Facility not found' });
      return;
    }
    res.json({ facility: updated });
  });

  router.post('/receivers/reset', (req, res) => {
    const user = authService.getUserFromToken(readBearerToken(req.headers.authorization));
    receiverPool.reset(undefined, user ? user.name : 'admin');
    res.json({ ok: true, facilities: receiverPool.listFacilities() });
  });

  router.post('/voice/parse', (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text : '';
    if (!text.trim()) {
      res.status(400).json({ error: 'Request text is required' });
      return;
    }
    const parsed = orchestrator.previewParse({
      text,
      locationOverride: req.body?.locationOverride,
      coordinatesOverride: req.body?.coordinatesOverride,
      needOverride: req.body?.needOverride,
      bloodGroupOverride: req.body?.bloodGroupOverride,
      urgencyOverride: req.body?.urgencyOverride,
      unitsOverride: req.body?.unitsOverride,
    });
    res.json({ parsed });
  });

  router.get('/emergencies', (_req, res) => {
    res.json({ sessions: orchestrator.listSessions() });
  });

  router.post('/emergencies', async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text : '';
    if (!text.trim()) {
      res.status(400).json({ error: 'Emergency request text is required' });
      return;
    }
    const session = await orchestrator.createEmergency(
      {
        text,
        locationOverride: req.body?.locationOverride,
        coordinatesOverride: req.body?.coordinatesOverride,
        needOverride: req.body?.needOverride,
        bloodGroupOverride: req.body?.bloodGroupOverride,
        urgencyOverride: req.body?.urgencyOverride,
        unitsOverride: req.body?.unitsOverride,
      },
      { awaitCompletion: Boolean(req.body?.sync) },
    );
    res.status(201).json({ session });
  });

  router.get('/emergencies/:id', (req, res) => {
    const session = orchestrator.getSession(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Emergency session not found' });
      return;
    }
    res.json({ session });
  });

  router.get('/emergencies/:id/stream', (req, res) => {
    const session = orchestrator.getSession(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Emergency session not found' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const send = (event: string, data: unknown) => {
      res.write(`event: ${event}\n`);
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    send('snapshot', session);

    const unsubscribe = orchestrator.subscribe(session.id, (agentEvent) => {
      send('agent_event', {
        event: agentEvent,
        session: orchestrator.getSession(session.id),
      });
    });

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
      res.end();
    });
  });

  router.post('/emergencies/:id/select', (req, res) => {
    const facilityId =
      typeof req.body?.facilityId === 'string' ? req.body.facilityId : '';
    const familyPhone =
      typeof req.body?.familyPhone === 'string' ? req.body.familyPhone : undefined;
    if (!facilityId) {
      res.status(400).json({ error: 'facilityId is required' });
      return;
    }
    try {
      const user = authService.getUserFromToken(readBearerToken(req.headers.authorization));
      const actor = user ? `${user.name} (${user.role})` : 'patient_guest';
      const session = orchestrator.selectFacility(
        req.params.id,
        facilityId,
        familyPhone ?? user?.phone,
        actor,
      );
      res.json({ session });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Could not select facility',
      });
    }
  });

  router.post('/emergencies/:id/advance', (req, res) => {
    const user = authService.getUserFromToken(readBearerToken(req.headers.authorization));
    if (!user || user.role !== 'hospital') {
      res.status(403).json({
        error:
          'Dispatch and transit updates must be performed by the logged-in Hospital / Blood Bank Desk.',
      });
      return;
    }

    const existing = orchestrator.getSession(req.params.id);
    if (!existing || !existing.transfer) {
      res.status(404).json({ error: 'Active transfer not found' });
      return;
    }
    if (user.facilityId && existing.transfer.facilityId !== user.facilityId) {
      res.status(403).json({
        error: 'You can only update dispatch status for reservations assigned to your facility.',
      });
      return;
    }

    const familyPhone =
      typeof req.body?.familyPhone === 'string' ? req.body.familyPhone : undefined;
    try {
      const session = orchestrator.advanceTransfer(req.params.id, familyPhone, {
        actorRole: 'hospital',
      });
      res.json({ session });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Could not advance transfer',
      });
    }
  });

  router.post('/emergencies/:id/confirm-received', (req, res) => {
    const user = authService.getUserFromToken(readBearerToken(req.headers.authorization));
    if (user && user.role === 'hospital') {
      res.status(403).json({
        error: 'Only the patient/family can confirm final receipt and close the report.',
      });
      return;
    }
    const familyPhone =
      typeof req.body?.familyPhone === 'string' ? req.body.familyPhone : user?.phone;
    try {
      const session = orchestrator.confirmPatientReceived(req.params.id, familyPhone);
      res.json({ session });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Could not confirm receipt',
      });
    }
  });

  router.post('/validation/run', async (_req, res) => {
    try {
      const report = await runValidationSuite();
      res.json({ report });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Validation failed',
      });
    }
  });

  return router;
}
