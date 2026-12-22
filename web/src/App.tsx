import {
  Activity,
  ArrowRight,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Droplet,
  HeartPulse,
  LocateFixed,
  LogOut,
  Mic,
  MicOff,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  Timer,
  User,
  XCircle,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, getStoredToken, setStoredToken } from './api';
import { AuthModal } from './components/AuthModal';
import { BookingConfirmation } from './components/BookingConfirmation';
import { DonorPortal } from './components/DonorPortal';
import { HospitalPortal } from './components/HospitalPortal';
import { RouteMap } from './components/RouteMap';
import type {
  AgentEvent,
  AuditLogEntry,
  AuthUser,
  BloodGroup,
  CallingAgentTelemetry,
  CallResult,
  Coordinates,
  EmergencySession,
  FacilityProfile,
  ResourceType,
  UserRole,
  ValidationReport,
} from './types';

type Tab = 'dispatch' | 'hospital' | 'donor' | 'receivers' | 'validation';

const SAMPLE_PROMPTS = [
  'Urgent ICU bed needed near Yelahanka right now',
  'Emergency: 2 units of O- blood near Hebbal',
  'Need 2 oxygen cylinders near Jakkur today',
];

const BLOOD_GROUPS: BloodGroup[] = ['O-', 'O+', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];

function statusBadge(status: CallResult['status']) {
  switch (status) {
    case 'available':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'ringing':
      return 'bg-amber-50 text-amber-700 border-amber-200 animate-pulse';
    case 'queued':
      return 'bg-slate-100 text-slate-600 border-slate-200';
    case 'full':
    case 'out_of_stock':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    default:
      return 'bg-slate-100 text-slate-500 border-slate-200';
  }
}

function statusLabel(status: CallResult['status']) {
  if (status === 'out_of_stock') return 'Out of stock';
  if (status === 'no_answer') return 'No answer';
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export default function App() {
  const [tab, setTab] = useState<Tab>('dispatch');
  const [inputText, setInputText] = useState(SAMPLE_PROMPTS[0]);
  const [locationOverride, setLocationOverride] = useState('');
  const [needOverride, setNeedOverride] = useState<ResourceType | ''>('');
  const [bloodGroupOverride, setBloodGroupOverride] = useState<BloodGroup>('O-');
  const [isListening, setIsListening] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [session, setSession] = useState<EmergencySession | null>(null);
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [activeTranscript, setActiveTranscript] = useState<CallResult | null>(null);
  const [selectedMapFacilityId, setSelectedMapFacilityId] = useState<string | undefined>();

  const [facilities, setFacilities] = useState<FacilityProfile[]>([]);
  const [auditLog, setAuditLog] = useState<AuditLogEntry[]>([]);
  const [validationReport, setValidationReport] = useState<ValidationReport | null>(null);
  const [runningValidation, setRunningValidation] = useState(false);

  // Separate Patient & Hospital Auth state
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authModalRole, setAuthModalRole] = useState<UserRole | null>(null);

  // Live Browser GPS state
  const [liveCoords, setLiveCoords] = useState<Coordinates | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);

  // Active Calling Agent live telemetry
  const [callingTelemetry, setCallingTelemetry] = useState<CallingAgentTelemetry | null>(null);
  const [twilioConfigured, setTwilioConfigured] = useState(false);

  // Guided Emergency Report preferences
  const [prefNeed, setPrefNeed] = useState<ResourceType>('icu_bed');
  const [prefUrgency, setPrefUrgency] = useState<'critical' | 'high' | 'moderate'>('critical');
  const [prefUnits, setPrefUnits] = useState(1);

  // Separate Twilio Call button controls on nearby ranked banks
  const [dialTargetMode, setDialTargetMode] = useState<'bank' | 'custom'>('bank');
  const [customDialNumber, setCustomDialNumber] = useState('+919483949737');
  const [callingFacilityId, setCallingFacilityId] = useState<string | null>(null);
  const [shortlistCallNotice, setShortlistCallNotice] = useState<{
    ok: boolean;
    facilityName: string;
    to: string;
    text: string;
  } | null>(null);

  const eventSourceRef = useRef<EventSource | null>(null);
  const intakeRef = useRef<HTMLElement | null>(null);
  const confirmationRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    api
      .listFacilities()
      .then((res) => setFacilities(res.facilities))
      .catch(() => undefined);
    api
      .auditLog()
      .then((res) => setAuditLog(res.auditLog))
      .catch(() => undefined);

    if (getStoredToken()) {
      api
        .me()
        .then((res) => {
          setAuthUser(res.user);
          if (res.user.role === 'hospital') setTab('hospital');
          else if (res.user.role === 'donor') setTab('donor');
        })
        .catch(() => setStoredToken(null));
    }

    const fetchTelemetry = () => {
      api
        .callingStatus()
        .then((res) => {
          setCallingTelemetry(res.telemetry);
          setTwilioConfigured(Boolean(res.twilioConfigured));
        })
        .catch(() => undefined);
    };
    fetchTelemetry();
    const timer = setInterval(fetchTelemetry, 2000);

    return () => {
      clearInterval(timer);
      eventSourceRef.current?.close();
    };
  }, []);

  const networkStats = useMemo(() => {
    const icuFree = facilities.reduce((s, f) => s + f.inventory.icuBedsAvailable, 0);
    const icuTotal = facilities.reduce((s, f) => s + f.inventory.icuBedsTotal, 0);
    const oNegUnits = facilities.reduce((s, f) => s + (f.inventory.bloodUnits['O-'] ?? 0), 0);
    const oxygenCyl = facilities.reduce((s, f) => s + f.inventory.oxygenCylindersAvailable, 0);
    const previewFacilities = facilities
      .filter((f) => f.kind === 'hospital' && f.inventory.icuBedsAvailable > 0)
      .slice(0, 3);
    return { icuFree, icuTotal, oNegUnits, oxygenCyl, previewFacilities };
  }, [facilities]);

  function attachStream(emergencyId: string) {
    eventSourceRef.current?.close();
    const es = new EventSource(`/api/emergencies/${emergencyId}/stream`);
    eventSourceRef.current = es;

    es.addEventListener('snapshot', (e) => {
      const data = JSON.parse((e as MessageEvent).data) as EmergencySession;
      setSession(data);
      setEvents(data.events);
    });

    es.addEventListener('agent_event', (e) => {
      const data = JSON.parse((e as MessageEvent).data) as {
        event: AgentEvent;
        session: EmergencySession;
      };
      setSession(data.session);
      setEvents(data.session.events);
      if (data.session.rankedOptions.length > 0 && !selectedMapFacilityId) {
        setSelectedMapFacilityId(data.session.rankedOptions[0].facilityId);
      }
    });

    es.onerror = () => {
      es.close();
    };
  }

  async function handleDispatch(
    e?: React.FormEvent,
    customPrompt?: string,
    overrides?: {
      need?: ResourceType;
      urgency?: 'critical' | 'high' | 'moderate';
      units?: number;
      bloodGroup?: BloodGroup;
    },
  ) {
    e?.preventDefault();
    const activeNeed = overrides?.need ?? (needOverride || undefined);
    const activeUrgency = overrides?.urgency;
    const activeUnits = overrides?.units;
    const activeBlood =
      overrides?.bloodGroup ??
      (activeNeed === 'blood' ? bloodGroupOverride : undefined);

    const prompt = (customPrompt ?? inputText).trim();
    if (!prompt) return;
    setError(null);
    setSubmitting(true);
    setActiveTranscript(null);
    setSelectedMapFacilityId(undefined);

    try {
      const { session: created } = await api.createEmergency({
        text: prompt,
        locationOverride: locationOverride.trim() || undefined,
        coordinatesOverride: liveCoords ?? undefined,
        needOverride: activeNeed,
        bloodGroupOverride: activeBlood,
        urgencyOverride: activeUrgency,
        unitsOverride: activeUnits,
      });
      setSession(created);
      setEvents(created.events);
      attachStream(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start emergency search');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGuidedDispatch() {
    const needText =
      prefNeed === 'icu_bed'
        ? `${prefUnits} ICU bed${prefUnits > 1 ? 's' : ''}`
        : prefNeed === 'blood'
          ? `${prefUnits} unit${prefUnits > 1 ? 's' : ''} of ${bloodGroupOverride} blood`
          : `${prefUnits} oxygen cylinder${prefUnits > 1 ? 's' : ''}`;
    const where =
      locationOverride.trim() || (liveCoords ? 'my live GPS location' : 'Yelahanka');
    const prompt = `${prefUrgency.toUpperCase()} emergency: need ${needText} near ${where}`;
    setInputText(prompt);
    await handleDispatch(undefined, prompt, {
      need: prefNeed,
      urgency: prefUrgency,
      units: prefUnits,
      bloodGroup: prefNeed === 'blood' ? bloodGroupOverride : undefined,
    });
  }

  function handleFetchLiveLocation() {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by this browser.');
      return;
    }
    setError(null);
    setGpsLoading(true);
    setGpsStatus('Fetching GPS…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = {
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
        };
        setLiveCoords(coords);
        setLocationOverride('');
        setGpsStatus(`Live GPS: ${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`);
        setGpsLoading(false);
      },
      (err) => {
        setGpsLoading(false);
        setGpsStatus(null);
        setError(`Could not read live location (${err.message}). Allow location access or type a locality.`);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 },
    );
  }

  async function handleLogout() {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setStoredToken(null);
    setAuthUser(null);
    setTab('dispatch');
  }

  function toggleVoiceMic() {
    const SpeechRec =
      (
        window as unknown as {
          SpeechRecognition?: new () => unknown;
          webkitSpeechRecognition?: new () => unknown;
        }
      ).SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => unknown })
        .webkitSpeechRecognition;

    if (!SpeechRec) {
      setError('Browser SpeechRecognition unavailable — type or pick a sample prompt instead.');
      return;
    }

    if (isListening) {
      setIsListening(false);
      return;
    }

    try {
      const rec = new SpeechRec() as {
        lang: string;
        interimResults: boolean;
        onresult: (evt: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
      rec.lang = 'en-IN';
      rec.interimResults = false;
      rec.onresult = (evt) => {
        const transcript = evt.results[0]?.[0]?.transcript ?? '';
        if (transcript) setInputText(transcript);
      };
      rec.onerror = () => setIsListening(false);
      rec.onend = () => setIsListening(false);
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
    }
  }

  async function handleSelectOption(facilityId: string) {
    if (!session) return;
    setSelectedMapFacilityId(facilityId);
    try {
      const { session: updated } = await api.selectFacility(session.id, facilityId);
      setSession(updated);
      setEvents(updated.events);
      api.listFacilities().then((r) => setFacilities(r.facilities)).catch(() => undefined);
      api.auditLog().then((r) => setAuditLog(r.auditLog)).catch(() => undefined);
      setTimeout(() => {
        confirmationRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not select facility');
    }
  }

  // Live poll active emergency session so Hospital Desk dispatch updates appear automatically for Patient
  useEffect(() => {
    if (!session?.id || !session.transfer || session.transfer.stage === 'closed') {
      return;
    }
    const timer = setInterval(() => {
      api
        .getEmergency(session.id)
        .then((res) => {
          setSession(res.session);
          setEvents(res.session.events);
        })
        .catch(() => undefined);
    }, 2500);
    return () => clearInterval(timer);
  }, [session?.id, session?.transfer?.stage]);

  async function handleConfirmReceived() {
    if (!session) return;
    try {
      const { session: updated } = await api.confirmReceived(session.id);
      setSession(updated);
      setEvents(updated.events);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not confirm receipt');
    }
  }

  async function handleCallRankedOption(opt: {
    facilityId: string;
    facilityName: string;
    phone: string;
    etaMinutes: number;
    summary: string;
  }) {
    setCallingFacilityId(opt.facilityId);
    setShortlistCallNotice(null);
    const rawTarget =
      dialTargetMode === 'custom' && customDialNumber.trim()
        ? customDialNumber.trim()
        : opt.phone;
    const cleaned = rawTarget.replace(/[^+\d]/g, '');
    const e164 = cleaned.startsWith('+') ? cleaned : `+${cleaned}`;

    try {
      const res = await api.testCall(
        e164,
        `Hello ${opt.facilityName}. This is LifeLine AI Emergency Desk checking live availability for an emergency request. ${opt.summary}. Patient ETA is ${opt.etaMinutes} minutes.`,
        opt.facilityName,
      );
      setShortlistCallNotice({
        ok: res.mode === 'twilio_live',
        facilityName: opt.facilityName,
        to: res.to,
        text: res.message,
      });
    } catch (err) {
      setShortlistCallNotice({
        ok: false,
        facilityName: opt.facilityName,
        to: e164,
        text: err instanceof Error ? err.message : 'Twilio call failed',
      });
    } finally {
      setCallingFacilityId(null);
    }
  }

  async function handleRunValidation() {
    setRunningValidation(true);
    try {
      const { report } = await api.runValidation();
      setValidationReport(report);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Validation run failed');
    } finally {
      setRunningValidation(false);
    }
  }

  async function handleAdjustBeds(fac: FacilityProfile, delta: number) {
    try {
      await api.updateFacility(fac.id, {
        icuBedsAvailable: Math.max(0, fac.inventory.icuBedsAvailable + delta),
      });
      const r = await api.listFacilities();
      setFacilities(r.facilities);
      api.auditLog().then((a) => setAuditLog(a.auditLog)).catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  }

  async function handleResetReceivers() {
    try {
      const r = await api.resetReceivers();
      setFacilities(r.facilities);
      api.auditLog().then((a) => setAuditLog(a.auditLog)).catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed');
    }
  }

  const navTabs = useMemo(() => {
    if (authUser?.role === 'hospital') {
      return [['hospital', 'Hospital Desk']] as const;
    }
    if (authUser?.role === 'donor') {
      return [['donor', 'Donor Hub']] as const;
    }
    return [
      ['dispatch', 'Find resources'],
      ['receivers', `Receivers (${facilities.length})`],
      ['validation', 'Validation'],
    ] as const;
  }, [authUser, facilities.length]);

  const respondedPct =
    session && session.metrics.facilitiesTargeted > 0
      ? Math.round(
          (session.metrics.facilitiesResponded / session.metrics.facilitiesTargeted) * 100,
        )
      : 0;

  return (
    <div className="bg-lifeline-grid min-h-screen text-[#0f172a]">
      {/* Clean White Sticky Navbar matching VoltSlot aesthetic */}
      <header className="sticky top-0 z-20 border-b border-emerald-950/8 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() =>
                setTab(
                  authUser?.role === 'hospital'
                    ? 'hospital'
                    : authUser?.role === 'donor'
                      ? 'donor'
                      : 'dispatch',
                )
              }
              className="flex items-center gap-2.5 text-left"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm shadow-emerald-600/30">
                <HeartPulse className="h-5 w-5" />
              </span>
              <span className="text-[19px] font-bold tracking-tight text-slate-900">
                LifeLine<span className="text-emerald-600">AI</span>
              </span>
            </button>

            <nav className="hidden items-center gap-1 md:flex">
              {navTabs.map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setTab(id)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    tab === id
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {authUser ? (
              <div className="flex items-center gap-2">
                <span
                  className={`hidden items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold sm:inline-flex ${
                    authUser.role === 'hospital'
                      ? 'bg-[#064e3b] text-white'
                      : authUser.role === 'donor'
                        ? 'bg-rose-600 text-white'
                        : 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                  }`}
                >
                  {authUser.role === 'hospital' ? (
                    <Building2 className="h-3.5 w-3.5" />
                  ) : authUser.role === 'donor' ? (
                    <Droplet className="h-3.5 w-3.5" />
                  ) : (
                    <User className="h-3.5 w-3.5" />
                  )}
                  {authUser.name}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setAuthModalRole('patient')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition hover:border-emerald-300 hover:bg-emerald-50/50"
                >
                  <User className="h-3.5 w-3.5 text-emerald-600" />
                  Patient
                </button>
                <button
                  type="button"
                  onClick={() => setAuthModalRole('donor')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
                >
                  <Droplet className="h-3.5 w-3.5" />
                  Donor
                </button>
                <button
                  type="button"
                  onClick={() => setAuthModalRole('hospital')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#064e3b] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-900"
                >
                  <Building2 className="h-3.5 w-3.5 text-emerald-300" />
                  Hospital
                </button>
              </>
            )}
          </div>
        </div>

        {/* Mobile nav strip */}
        <div className="flex items-center gap-1 border-t border-emerald-950/5 px-4 py-2 md:hidden">
          {navTabs.map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-medium ${
                tab === id
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {error && (
          <div className="mb-5 flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 shadow-sm">
            <span>{error}</span>
            <button
              onClick={() => setError(null)}
              className="text-xs font-semibold text-rose-700 underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Active Calling Agent Live Status Strip — visible only to Patient / Guest views */}
        {authUser?.role !== 'hospital' && authUser?.role !== 'donor' && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200/80 bg-white px-4 py-3 shadow-xs">
          <div className="flex items-center gap-3">
            <span
              className={`inline-flex h-8 w-8 items-center justify-center rounded-xl ${
                callingTelemetry?.state === 'dialing'
                  ? 'bg-amber-100 text-amber-700 animate-pulse'
                  : 'bg-emerald-100 text-emerald-700'
              }`}
            >
              <PhoneCall className="h-4 w-4" />
            </span>
            <div>
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <span>Calling Agent</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                    callingTelemetry?.state === 'dialing'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                  }`}
                >
                  {callingTelemetry?.state === 'dialing'
                    ? `Dialing (${callingTelemetry.activeLines} live)`
                    : 'Active & Ready'}
                </span>
              </div>
              <div className="text-[11px] text-slate-500">
                {callingTelemetry?.parallelCapacity ?? facilities.length} parallel lines ·{' '}
                {callingTelemetry?.totalCallsCompleted ?? 0} calls completed ·{' '}
                {callingTelemetry?.totalRetries ?? 0} retries · avg{' '}
                {callingTelemetry?.avgLatencyMs ?? 0} ms
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {gpsStatus && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                <LocateFixed className="h-3 w-3" />
                {gpsStatus}
              </span>
            )}
            <button
              type="button"
              onClick={handleFetchLiveLocation}
              disabled={gpsLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-[#f9fcfa] px-3 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-emerald-400 hover:text-emerald-700"
            >
              <LocateFixed className="h-3.5 w-3.5 text-emerald-600" />
              {gpsLoading ? 'Locating…' : liveCoords ? 'Refresh GPS' : 'Use Live GPS'}
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('dispatch');
                handleDispatch(undefined, inputText || SAMPLE_PROMPTS[0]);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-emerald-700"
            >
              <PhoneCall className="h-3 w-3" />
              Run Live Call Sweep
            </button>
          </div>
        </div>
        )}

        {tab === 'dispatch' && (
          <div className="space-y-8">
            {/* Booking Confirmation & Live Report Status (shown immediately after selecting a facility) */}
            {session?.transfer && (
              <div ref={confirmationRef}>
                <BookingConfirmation
                  session={session}
                  onConfirmReceived={handleConfirmReceived}
                />
              </div>
            )}

            {/* Guided Emergency Report Card — clear 3-step flow on first open */}
            <section className="card-elevated rounded-2xl border-emerald-200 bg-white p-5 sm:p-6">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="mb-1 inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-rose-700 ring-1 ring-rose-200">
                    <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                    Emergency Report — Quick Start
                  </div>
                  <h2 className="text-xl font-extrabold tracking-tight text-slate-900">
                    Report a medical emergency in 3 steps
                  </h2>
                  <p className="text-xs text-slate-500">
                    Tap GPS for your live location, pick what you need &amp; urgency, or
                    use the Panic Voice Agent to speak directly.
                  </p>
                </div>

                {/* One-tap Panic Voice button */}
                <button
                  type="button"
                  onClick={toggleVoiceMic}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold shadow-sm transition ${
                    isListening
                      ? 'bg-rose-600 text-white animate-pulse'
                      : 'bg-rose-50 text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100'
                  }`}
                >
                  {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  {isListening ? 'Listening… Speak now' : 'Panic Voice Agent'}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                {/* Step 1: Live GPS */}
                <div className="rounded-xl border border-slate-200 bg-[#f9fcfa] p-4 lg:col-span-4">
                  <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Step 1 · Live Location
                  </div>
                  <button
                    type="button"
                    onClick={handleFetchLiveLocation}
                    disabled={gpsLoading}
                    className={`flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold transition ${
                      liveCoords
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'bg-[#064e3b] text-white hover:bg-emerald-900'
                    }`}
                  >
                    <LocateFixed className="h-4 w-4" />
                    {gpsLoading
                      ? 'Fetching Live GPS…'
                      : liveCoords
                        ? 'Live GPS Locked (Refresh)'
                        : 'Use Live GPS Location'}
                  </button>
                  <div className="mt-2 text-[11px] text-slate-600">
                    {liveCoords ? (
                      <span className="font-mono text-emerald-700">
                        {liveCoords.lat.toFixed(4)}, {liveCoords.lng.toFixed(4)}
                      </span>
                    ) : (
                      'Or type an area below:'
                    )}
                  </div>
                  <input
                    value={locationOverride}
                    onChange={(e) => setLocationOverride(e.target.value)}
                    placeholder="e.g., Yelahanka, Hebbal, Jakkur"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 outline-none focus:border-emerald-500"
                  />
                </div>

                {/* Step 2: Preferences (Need, Blood Group, Urgency, Units) */}
                <div className="rounded-xl border border-slate-200 bg-[#f9fcfa] p-4 lg:col-span-5">
                  <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Step 2 · What You Need &amp; Urgency
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ['icu_bed', 'ICU Bed'],
                        ['blood', 'Blood'],
                        ['oxygen', 'Oxygen'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setPrefNeed(id)}
                        className={`rounded-lg py-2 text-xs font-semibold transition ${
                          prefNeed === id
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : 'border border-slate-200 bg-white text-slate-700 hover:border-emerald-300'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {prefNeed === 'blood' && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {BLOOD_GROUPS.map((bg) => (
                        <button
                          key={bg}
                          type="button"
                          onClick={() => setBloodGroupOverride(bg)}
                          className={`rounded-md px-2 py-1 text-[10px] font-bold transition ${
                            bloodGroupOverride === bg
                              ? 'bg-rose-600 text-white'
                              : 'border border-slate-200 bg-white text-slate-600 hover:border-rose-300'
                          }`}
                        >
                          {bg}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex gap-1">
                      {(
                        [
                          ['critical', 'Critical'],
                          ['high', 'Urgent'],
                          ['moderate', 'Moderate'],
                        ] as const
                      ).map(([u, label]) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => setPrefUrgency(u)}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                            prefUrgency === u
                              ? u === 'critical'
                                ? 'bg-rose-600 text-white'
                                : 'bg-amber-500 text-white'
                              : 'border border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="text-[11px] font-semibold text-slate-500">Qty:</span>
                      <button
                        type="button"
                        onClick={() => setPrefUnits((v) => Math.max(1, v - 1))}
                        className="h-6 w-6 rounded-md border border-slate-200 bg-white font-bold text-slate-700"
                      >
                        -
                      </button>
                      <span className="w-5 text-center font-bold text-slate-900">
                        {prefUnits}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPrefUnits((v) => Math.min(10, v + 1))}
                        className="h-6 w-6 rounded-md border border-slate-200 bg-white font-bold text-slate-700"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>

                {/* Step 3: Find & Verify */}
                <div className="flex flex-col justify-between rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 lg:col-span-3">
                  <div>
                    <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-emerald-800">
                      Step 3 · Verify Now
                    </div>
                    <p className="text-[11px] text-emerald-900/80">
                      Calling Agent dials 20+ matching facilities in parallel and ranks by
                      real A* ETA.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleGuidedDispatch}
                    className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white shadow-sm shadow-emerald-600/25 transition hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <Activity className="h-4 w-4" />
                    {submitting ? 'Calling 20+…' : 'Find & Call Now'}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Clear Calling Agent & Transfer Workflow Banner */}
              <div className="mt-4 rounded-xl border border-emerald-200/80 bg-[#f9fcfa] px-4 py-3.5">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <PhoneCall className="h-4 w-4 text-emerald-600" />
                    How LifeLine AI Calls &amp; Tracks Your Emergency
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        twilioConfigured
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {twilioConfigured ? 'Twilio Ready for Facility Calls' : 'Simulation Mode'}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-2 text-[11px] sm:grid-cols-4">
                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                    <span className="font-bold text-emerald-700">1. Patient Reports</span>
                    <div className="text-slate-500">Pick GPS, blood/ICU/O₂ &amp; urgency.</div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                    <span className="font-bold text-emerald-700">2. Agent Calls Banks</span>
                    <div className="text-slate-500">Calls hospitals &amp; blood bank desks directly.</div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                    <span className="font-bold text-emerald-700">3. Hospital Dispatches</span>
                    <div className="text-slate-500">Hospital Desk marks Dispatched &amp; En Route.</div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                    <span className="font-bold text-emerald-700">4. Patient Confirms</span>
                    <div className="text-slate-500">Only patient confirms Received &amp; closes.</div>
                  </div>
                </div>
              </div>
            </section>

            {/* Hero Section — matching the clean split VoltSlot layout */}
            <section className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-emerald-800">
                  <Database className="h-3.5 w-3.5" />
                  4 AI Agents · A* Routing · Parallel Calls
                </div>

                <h1 className="text-4xl font-extrabold leading-[1.06] tracking-tight text-slate-900 sm:text-5xl lg:text-[54px]">
                  Skip the calling.
                  <br />
                  Confirm care
                  <br />
                  <span className="bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-700 bg-clip-text text-transparent">
                    before you leave
                  </span>
                  .
                </h1>

                <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-slate-600">
                  LifeLine AI dials 20+ hospitals, blood banks, and oxygen suppliers in
                  parallel, verifies live stock against reception desks, ranks confirmed
                  options by A* travel time, and coordinates the transfer end to end.
                </p>

                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      handleDispatch(undefined, 'Urgent ICU bed needed near Yelahanka right now')
                    }
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-emerald-600/20 transition hover:bg-emerald-700"
                  >
                    Find ICU beds &amp; blood
                    <ArrowRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('receivers')}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-800 shadow-sm transition hover:border-emerald-300 hover:bg-emerald-50/40"
                  >
                    Inspect live receivers
                  </button>
                </div>

                <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    Ground-truth verified
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Zap className="h-4 w-4 text-emerald-600" />
                    Parallel calling (20+ lines)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <ClipboardCheck className="h-4 w-4 text-emerald-600" />
                    Atomic slot holds &amp; SMS log
                  </span>
                </div>
              </div>

              {/* Floating Live Availability Card (mirrors VoltSlot right panel) */}
              <div className="relative lg:col-span-5">
                <div className="card-elevated rounded-2xl p-5">
                  <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.08em] text-slate-800">
                      <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 ring-4 ring-emerald-500/20" />
                      Live Availability
                    </div>
                    <span className="font-mono text-[11px] text-slate-400">
                      bengaluru_net
                    </span>
                  </div>

                  <div className="space-y-3">
                    {(networkStats.previewFacilities.length > 0
                      ? networkStats.previewFacilities
                      : facilities.slice(0, 3)
                    ).map((fac) => (
                      <div
                        key={fac.id}
                        className="flex items-center justify-between rounded-xl border border-slate-100 bg-[#f9fcfa] px-3.5 py-2.5"
                      >
                        <div className="flex items-center gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100">
                            <Building2 className="h-4 w-4" />
                          </span>
                          <div>
                            <div className="text-sm font-semibold text-slate-900">
                              {fac.name}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {fac.area} · {fac.kind.replace('_', ' ')}
                            </div>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-base font-bold text-emerald-600">
                            {fac.inventory.icuBedsAvailable}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            /{fac.inventory.icuBedsTotal || 1} beds
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-end gap-2 pt-2">
                    <span className="rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-emerald-700 ring-1 ring-emerald-100">
                      {networkStats.icuFree} ICU Beds Free
                    </span>
                    <span className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-slate-600">
                      {facilities.length} Facilities
                    </span>
                  </div>
                </div>

                {/* Deep Forest Emerald Floating Stat Pill */}
                <div className="mt-3 inline-flex items-center gap-3 rounded-2xl bg-[#064e3b] px-5 py-3.5 text-white shadow-xl shadow-emerald-950/25 sm:absolute sm:-bottom-5 sm:-left-6 sm:mt-0">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300">
                    <Zap className="h-5 w-5" />
                  </span>
                  <div>
                    <div className="text-lg font-extrabold leading-tight">
                      {session && session.metrics.timeToShortlistMs > 0
                        ? `${(session.metrics.timeToShortlistMs / 1000).toFixed(2)}s`
                        : '≤ 5 min'}
                    </div>
                    <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-emerald-200">
                      {session ? 'Time to shortlist' : 'Target SLA shortlist'}
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* 4 Clean White Stat Cards (exact VoltSlot bottom strip) */}
            <section className="grid grid-cols-2 gap-4 pt-2 lg:grid-cols-4">
              <div className="card-elevated rounded-2xl p-5">
                <div className="text-3xl font-extrabold tracking-tight text-slate-900">
                  {session ? session.metrics.facilitiesCalledInParallel : facilities.length}
                </div>
                <div className="mt-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                  {session ? 'Called in Parallel' : 'Active Facilities'}
                </div>
              </div>

              <div className="card-elevated rounded-2xl p-5">
                <div className="text-3xl font-extrabold tracking-tight text-emerald-600">
                  {session ? session.rankedOptions.length : networkStats.icuFree}
                </div>
                <div className="mt-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                  {session ? 'Confirmed Available' : 'ICU Beds Free Now'}
                </div>
              </div>

              <div className="card-elevated rounded-2xl p-5">
                <div className="text-3xl font-extrabold tracking-tight text-slate-900">
                  {session
                    ? `${session.metrics.statusAccuracyPercent}%`
                    : networkStats.oNegUnits}
                </div>
                <div className="mt-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                  {session ? 'Ground-Truth Accuracy' : 'O- Blood Units'}
                </div>
              </div>

              <div className="card-elevated rounded-2xl p-5">
                <div className="text-3xl font-extrabold tracking-tight text-slate-900">
                  {session
                    ? `${session.metrics.transferStagesDelivered}/7`
                    : networkStats.oxygenCyl}
                </div>
                <div className="mt-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                  {session ? 'Transfer Stages' : 'O2 Cylinders Ready'}
                </div>
              </div>
            </section>

            {/* Voice Agent Intake Panel */}
            <section ref={intakeRef} className="card-elevated rounded-2xl p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    1. Voice Agent — Emergency Intake
                  </h2>
                  <p className="text-xs text-slate-500">
                    Speak or type the patient&apos;s need, blood group, locality, and urgency.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {SAMPLE_PROMPTS.map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => setInputText(sample)}
                      className="rounded-full border border-emerald-200 bg-emerald-50/70 px-3 py-1 text-[11px] font-medium text-emerald-800 transition hover:border-emerald-400 hover:bg-emerald-100/70"
                    >
                      {sample.length > 36 ? `${sample.slice(0, 36)}…` : sample}
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleDispatch} className="space-y-3">
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <div className="flex flex-1 gap-2">
                    <button
                      type="button"
                      onClick={toggleVoiceMic}
                      title="Speak emergency request"
                      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border transition ${
                        isListening
                          ? 'border-rose-400 bg-rose-50 text-rose-600 animate-pulse'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-700'
                      }`}
                    >
                      {isListening ? (
                        <MicOff className="h-5 w-5" />
                      ) : (
                        <Mic className="h-5 w-5" />
                      )}
                    </button>
                    <input
                      value={inputText}
                      onChange={(e) => setInputText(e.target.value)}
                      placeholder="e.g., Urgent ICU bed near Yelahanka right now"
                      className="h-12 flex-1 rounded-xl border border-slate-200 bg-[#f9fcfa] px-4 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-emerald-500 focus:bg-white focus:ring-2 focus:ring-emerald-500/15"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white shadow-sm shadow-emerald-600/25 transition hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <Activity className="h-4 w-4" />
                    {submitting ? 'Dispatching…' : 'Dispatch 4 Agents'}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <select
                    value={needOverride}
                    onChange={(e) => setNeedOverride(e.target.value as ResourceType | '')}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 outline-none focus:border-emerald-500"
                  >
                    <option value="">Need: Auto-detect from voice</option>
                    <option value="icu_bed">ICU Bed</option>
                    <option value="blood">Blood Units</option>
                    <option value="oxygen">Medical Oxygen</option>
                  </select>

                  {needOverride === 'blood' ? (
                    <select
                      value={bloodGroupOverride}
                      onChange={(e) => setBloodGroupOverride(e.target.value as BloodGroup)}
                      className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 outline-none focus:border-emerald-500"
                    >
                      {BLOOD_GROUPS.map((bg) => (
                        <option key={bg} value={bg}>
                          Blood Group: {bg}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      value={locationOverride}
                      onChange={(e) => setLocationOverride(e.target.value)}
                      placeholder="Optional locality override (e.g., Hebbal)"
                      className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-700 placeholder-slate-400 outline-none focus:border-emerald-500"
                    />
                  )}

                  {session && (
                    <div className="flex items-center justify-start gap-2 text-xs sm:justify-end">
                      <span className="rounded-full bg-emerald-50 px-3 py-1 font-semibold capitalize text-emerald-700 ring-1 ring-emerald-200">
                        {session.phase.replace(/_/g, ' ')}
                      </span>
                      <span className="font-mono text-slate-400">{session.id}</span>
                    </div>
                  )}
                </div>
              </form>
            </section>

            {/* Main Grid: Map + Calling Board | Ranked Shortlist + Transfer Tracker */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-6 lg:col-span-7">
                <RouteMap
                  origin={session?.request.coordinates}
                  locationLabel={session?.request.locationName}
                  calls={session?.calls ?? []}
                  rankedOptions={session?.rankedOptions ?? []}
                  selectedFacilityId={
                    session?.transfer?.facilityId ?? selectedMapFacilityId
                  }
                  onSelectFacility={(id) => setSelectedMapFacilityId(id)}
                />

                {/* Module 2: Parallel Calling Board */}
                <section className="card-elevated rounded-2xl p-5">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        2. Calling Agent — Parallel Verification (
                        {session?.metrics.facilitiesResponded ?? 0}/
                        {session?.metrics.facilitiesTargeted ?? 0} answered)
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Click any facility row to inspect the live simulated call transcript.
                      </p>
                    </div>
                    <div className="w-28 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-2 rounded-full bg-emerald-500 transition-all duration-300"
                        style={{ width: `${respondedPct}%` }}
                      />
                    </div>
                  </div>

                  {!session ? (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-[#f9fcfa] py-10 text-center text-xs text-slate-500">
                      No active search yet. Dispatch an emergency request above to dial 20+
                      facilities simultaneously.
                    </div>
                  ) : (
                    <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                      {session.calls.map((call) => (
                        <button
                          key={call.facilityId}
                          onClick={() => setActiveTranscript(call)}
                          className="flex w-full items-center justify-between rounded-xl border border-slate-100 bg-[#f9fcfa] px-3.5 py-2.5 text-left text-xs transition hover:border-emerald-300 hover:bg-emerald-50/40"
                        >
                          <div className="min-w-0 pr-3">
                            <div className="truncate font-semibold text-slate-800">
                              {call.facilityName}
                              {call.attempt > 1 && (
                                <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                  retry #{call.attempt}
                                </span>
                              )}
                            </div>
                            <div className="truncate text-[11px] text-slate-500">
                              {call.area} · {call.phone}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="hidden text-[11px] text-slate-500 sm:inline">
                              {call.summary}
                            </span>
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${statusBadge(
                                call.status,
                              )}`}
                            >
                              {statusLabel(call.status)}
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {activeTranscript && (
                    <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5">
                      <div className="mb-2 flex items-center justify-between text-xs">
                        <span className="font-bold text-emerald-900">
                          Transcript: {activeTranscript.facilityName} (
                          {activeTranscript.latencyMs} ms)
                        </span>
                        <button
                          onClick={() => setActiveTranscript(null)}
                          className="font-semibold text-slate-500 hover:text-slate-900"
                        >
                          Close
                        </button>
                      </div>
                      <div className="space-y-1.5 text-xs">
                        {activeTranscript.transcript.map((line, idx) => (
                          <div
                            key={idx}
                            className={`rounded-lg px-3 py-2 ${
                              line.speaker === 'agent'
                                ? 'bg-emerald-600 text-white'
                                : 'border border-slate-200 bg-white text-slate-800'
                            }`}
                          >
                            <span
                              className={`mr-1.5 text-[10px] font-bold uppercase ${
                                line.speaker === 'agent'
                                  ? 'text-emerald-100'
                                  : 'text-slate-400'
                              }`}
                            >
                              {line.speaker}:
                            </span>
                            {line.text}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              </div>

              {/* Right Column: Ranking + Coordination + Stream */}
              <div className="space-y-6 lg:col-span-5">
                <section className="card-elevated rounded-2xl p-5">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      3. Ranking Agent — Confirmed Shortlist
                    </h3>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        twilioConfigured
                          ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                          : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                      }`}
                    >
                      {twilioConfigured ? 'Twilio Live' : 'Twilio Setup Needed'}
                    </span>
                  </div>
                  <p className="mb-3 text-[11px] text-slate-500">
                    Sorted by A* ETA. Use <strong>Call (Twilio)</strong> to ring the bank directly (or your test number) before selecting.
                  </p>

                  {/* Dial Target Toggle: Bank Number vs My Number */}
                  <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-[#f9fcfa] px-3 py-2 text-[11px]">
                    <span className="font-semibold text-slate-600">Call target:</span>
                    <div className="flex rounded-lg bg-slate-200/70 p-0.5">
                      <button
                        type="button"
                        onClick={() => setDialTargetMode('bank')}
                        className={`rounded-md px-2.5 py-1 font-semibold transition ${
                          dialTargetMode === 'bank'
                            ? 'bg-white text-emerald-800 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        Bank&apos;s Number
                      </button>
                      <button
                        type="button"
                        onClick={() => setDialTargetMode('custom')}
                        className={`rounded-md px-2.5 py-1 font-semibold transition ${
                          dialTargetMode === 'custom'
                            ? 'bg-white text-amber-800 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        My Number
                      </button>
                    </div>
                    {dialTargetMode === 'custom' && (
                      <input
                        value={customDialNumber}
                        onChange={(e) => setCustomDialNumber(e.target.value)}
                        placeholder="+919483949737"
                        className="w-36 rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-900 outline-none focus:border-emerald-500"
                      />
                    )}
                  </div>

                  {shortlistCallNotice && (
                    <div
                      className={`mb-3 rounded-xl border px-3 py-2 text-[11px] font-medium ${
                        shortlistCallNotice.ok
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                          : 'border-rose-200 bg-rose-50 text-rose-800'
                      }`}
                    >
                      <strong>
                        {shortlistCallNotice.ok ? 'Twilio Calling' : 'Twilio Failed'} ({shortlistCallNotice.facilityName} → {shortlistCallNotice.to}):
                      </strong>{' '}
                      {shortlistCallNotice.text}
                    </div>
                  )}

                  {!session || session.rankedOptions.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-[#f9fcfa] py-8 text-center text-xs text-slate-500">
                      {session?.phase === 'calling_parallel'
                        ? 'Verifying availability in parallel…'
                        : 'Confirmed options will appear here once calls complete.'}
                    </div>
                  ) : (
                    <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
                      {session.rankedOptions.slice(0, 6).map((opt) => {
                        const isChosen = session.transfer?.facilityId === opt.facilityId;
                        const isCallingThis = callingFacilityId === opt.facilityId;
                        return (
                          <div
                            key={opt.facilityId}
                            onMouseEnter={() => setSelectedMapFacilityId(opt.facilityId)}
                            className={`rounded-xl border p-3.5 transition ${
                              isChosen
                                ? 'border-emerald-500 bg-emerald-50/70 shadow-sm'
                                : 'border-slate-200 bg-white hover:border-emerald-300'
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-bold text-white">
                                    {opt.rank}
                                  </span>
                                  <span className="truncate">{opt.facilityName}</span>
                                </div>
                                <div className="mt-1 text-[11px] text-slate-500">
                                  {opt.area} · {opt.distanceKm} km ·{' '}
                                  <strong className="text-emerald-700">
                                    {opt.etaMinutes} min ETA
                                  </strong>
                                </div>
                                <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                                  {opt.phone}
                                </div>
                                <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                                  <CheckCircle2 className="h-3 w-3" />
                                  {opt.summary}
                                </div>
                              </div>

                              <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
                                <button
                                  type="button"
                                  disabled={isCallingThis}
                                  onClick={() => handleCallRankedOption(opt)}
                                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-amber-400 px-3 py-1.5 text-[11px] font-bold text-slate-950 transition hover:bg-amber-300 disabled:opacity-60"
                                >
                                  <PhoneCall className="h-3 w-3" />
                                  {isCallingThis ? 'Calling…' : 'Call (Twilio)'}
                                </button>
                                <button
                                  onClick={() => handleSelectOption(opt.facilityId)}
                                  disabled={Boolean(session.transfer)}
                                  className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-500"
                                >
                                  {isChosen ? 'Selected' : 'Select'}
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="card-elevated rounded-2xl p-5">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      4. Coordination Agent — Transfer Tracker
                    </h3>
                    {session?.transfer &&
                      (session.transfer.stage === 'en_route' ||
                      session.transfer.stage === 'patient_received' ? (
                        <button
                          onClick={handleConfirmReceived}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-emerald-700"
                        >
                          Confirm Received
                        </button>
                      ) : session.transfer.stage === 'closed' ? (
                        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                          Closed
                        </span>
                      ) : (
                        <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-bold text-amber-800 ring-1 ring-amber-200">
                          Hospital Tracking
                        </span>
                      ))}
                  </div>

                  {!session?.transfer ? (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-[#f9fcfa] py-6 text-center text-xs text-slate-500">
                      Select a facility from the shortlist to hold the slot, bridge the call,
                      and track the transfer end to end.
                    </div>
                  ) : (
                    <div className="space-y-3 text-xs">
                      <div className="rounded-xl bg-[#064e3b] p-3.5 text-white">
                        <div className="font-bold">
                          Hold {session.transfer.reservationId} ·{' '}
                          {session.transfer.resourceSummary}
                        </div>
                        <div className="mt-0.5 text-[11px] text-emerald-200">
                          {session.transfer.facilityName} · Bridge:{' '}
                          <span className="capitalize">{session.transfer.bridgeStatus}</span>
                        </div>
                      </div>

                      <ol className="space-y-1.5">
                        {session.transfer.history.map((h, i) => (
                          <li
                            key={i}
                            className="flex items-start gap-2 rounded-lg border border-slate-100 bg-[#f9fcfa] px-3 py-2"
                          >
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                            <div>
                              <div className="font-semibold text-slate-800">{h.label}</div>
                              <div className="text-[11px] text-slate-500">{h.detail}</div>
                            </div>
                          </li>
                        ))}
                      </ol>

                      <div className="rounded-xl border border-slate-200 bg-white p-3">
                        <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Family SMS Log ({session.transfer.smsLog.length})
                        </div>
                        <div className="max-h-24 space-y-1 overflow-y-auto text-[11px] text-slate-600">
                          {session.transfer.smsLog.map((sms) => (
                            <div
                              key={sms.id}
                              className="border-b border-slate-100 pb-1 last:border-0"
                            >
                              {sms.body}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </section>

                {events.length > 0 && (
                  <section className="card-elevated rounded-2xl p-4">
                    <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-slate-500">
                      <Timer className="h-3.5 w-3.5 text-emerald-600" />
                      Orchestrator Stream ({events.length} events)
                    </h3>
                    <div className="max-h-40 space-y-1 overflow-y-auto font-mono text-[11px]">
                      {[...events]
                        .reverse()
                        .slice(0, 15)
                        .map((ev) => (
                          <div key={ev.id} className="truncate text-slate-600">
                            <span className="font-semibold text-emerald-700">
                              [{ev.agent}]
                            </span>{' '}
                            {ev.message}
                          </div>
                        ))}
                    </div>
                  </section>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'hospital' && authUser?.role === 'hospital' && (
          <HospitalPortal
            user={authUser}
            onInventoryChanged={() => {
              api.listFacilities().then((r) => setFacilities(r.facilities)).catch(() => undefined);
              api.auditLog().then((r) => setAuditLog(r.auditLog)).catch(() => undefined);
            }}
          />
        )}

        {tab === 'donor' && authUser?.role === 'donor' && (
          <DonorPortal
            facilities={facilities}
            onDonated={() => {
              api.listFacilities().then((r) => setFacilities(r.facilities)).catch(() => undefined);
              api.auditLog().then((r) => setAuditLog(r.auditLog)).catch(() => undefined);
            }}
          />
        )}

        {tab === 'receivers' && (
          <div className="space-y-6">
          <section className="card-elevated rounded-2xl p-6">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Simulated Receivers Pool ({facilities.length} Bengaluru Facilities)
                </h2>
                <p className="text-xs text-slate-500">
                  Adjust live ICU bed stock before dispatching a search to verify real-time
                  ground-truth accuracy.
                </p>
              </div>
              <button
                onClick={handleResetReceivers}
                className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 shadow-sm transition hover:bg-emerald-50"
              >
                <RefreshCw className="h-3.5 w-3.5 text-emerald-600" />
                Reset Seed Inventory
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="py-2.5 pr-3">Facility</th>
                    <th className="py-2.5 pr-3">Kind</th>
                    <th className="py-2.5 pr-3">Area</th>
                    <th className="py-2.5 pr-3">ICU Beds</th>
                    <th className="py-2.5 pr-3">O- Blood</th>
                    <th className="py-2.5 pr-3">Oxygen</th>
                    <th className="py-2.5">Behavior</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {facilities.map((f) => (
                    <tr key={f.id} className="hover:bg-emerald-50/40">
                      <td className="py-3 pr-3 font-semibold text-slate-900">{f.name}</td>
                      <td className="py-3 pr-3 capitalize text-slate-500">
                        {f.kind.replace('_', ' ')}
                      </td>
                      <td className="py-3 pr-3 text-slate-600">{f.area}</td>
                      <td className="py-3 pr-3">
                        {f.capabilities.includes('icu_bed') ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => handleAdjustBeds(f, -1)}
                              className="h-6 w-6 rounded-lg border border-slate-200 bg-white text-slate-700 hover:border-emerald-400"
                            >
                              -
                            </button>
                            <span
                              className={`w-6 text-center font-bold ${
                                f.inventory.icuBedsAvailable > 0
                                  ? 'text-emerald-600'
                                  : 'text-rose-600'
                              }`}
                            >
                              {f.inventory.icuBedsAvailable}
                            </span>
                            <button
                              onClick={() => handleAdjustBeds(f, 1)}
                              className="h-6 w-6 rounded-lg border border-slate-200 bg-white text-slate-700 hover:border-emerald-400"
                            >
                              +
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className="py-3 pr-3 font-medium text-slate-700">
                        {f.capabilities.includes('blood')
                          ? `${f.inventory.bloodUnits['O-'] ?? 0} u`
                          : '—'}
                      </td>
                      <td className="py-3 pr-3 font-medium text-slate-700">
                        {f.capabilities.includes('oxygen')
                          ? `${f.inventory.oxygenCylindersAvailable} cyl`
                          : '—'}
                      </td>
                      <td className="py-3">
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-semibold text-slate-600">
                          {f.defaultBehavior}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card-elevated rounded-2xl p-6">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Persistent Hospital DB Audit Log ({auditLog.length} entries)
                </h3>
                <p className="text-xs text-slate-500">
                  Immutable record persisted to <code className="font-mono text-[11px]">server/data/lifeline-db.json</code> — tracks every reservation hold, staff adjustment, and reset.
                </p>
              </div>
              <button
                onClick={() => api.auditLog().then((r) => setAuditLog(r.auditLog)).catch(() => undefined)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-emerald-50"
              >
                Refresh Log
              </button>
            </div>

            {auditLog.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-[#f9fcfa] py-8 text-center text-xs text-slate-500">
                No audit entries yet. Select a hospital from a shortlist or adjust bed/blood stock to create an audited DB entry.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Time</th>
                      <th className="py-2 pr-3">Facility</th>
                      <th className="py-2 pr-3">Action</th>
                      <th className="py-2 pr-3">Resource</th>
                      <th className="py-2 pr-3">Change</th>
                      <th className="py-2 pr-3">Actor</th>
                      <th className="py-2">Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditLog.slice(0, 40).map((entry) => (
                      <tr key={entry.id} className="hover:bg-emerald-50/40">
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-500">
                          {new Date(entry.timestamp).toLocaleTimeString()}
                        </td>
                        <td className="py-2.5 pr-3 font-semibold text-slate-900">
                          {entry.facilityName}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              entry.action === 'reservation_hold'
                                ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                                : entry.action === 'staff_update'
                                  ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                                  : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {entry.action.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-slate-700">{entry.resource}</td>
                        <td className="py-2.5 pr-3 font-mono font-bold">
                          {entry.beforeValue} → {entry.afterValue}{' '}
                          <span
                            className={
                              entry.delta < 0 ? 'text-rose-600' : 'text-emerald-600'
                            }
                          >
                            ({entry.delta > 0 ? `+${entry.delta}` : entry.delta})
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-slate-600">{entry.actor}</td>
                        <td className="py-2.5 text-slate-500">{entry.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          </div>
        )}

        {tab === 'validation' && (
          <section className="card-elevated rounded-2xl p-6">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Testing &amp; Validation Suite (Review-2 Measured Metrics)
                </h2>
                <p className="text-xs text-slate-500">
                  Runs all 6 verification checks across ICU bed, O- blood, and oxygen
                  scenarios against ground truth.
                </p>
              </div>
              <button
                onClick={handleRunValidation}
                disabled={runningValidation}
                className="flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white shadow-sm shadow-emerald-600/25 transition hover:bg-emerald-700 disabled:opacity-60"
              >
                <ClipboardCheck className="h-4 w-4" />
                {runningValidation ? 'Running Suite…' : 'Run Validation Suite'}
              </button>
            </div>

            {!validationReport ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-[#f9fcfa] py-12 text-center text-sm text-slate-500">
                Click &ldquo;Run Validation Suite&rdquo; to generate live measured results for
                all 6 PPT validation criteria.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#064e3b] px-5 py-3.5 text-xs text-white">
                  <span className="font-bold">
                    {validationReport.allPassed ? 'ALL 6 CHECKS PASSED' : 'FAILURES DETECTED'}{' '}
                    · {validationReport.durationMs} ms total runtime
                  </span>
                  <span className="text-emerald-200">
                    Max shortlist:{' '}
                    {(validationReport.summary.maxTimeToShortlistMs / 1000).toFixed(2)}s ·
                    Parallel calls: {validationReport.summary.facilitiesCalledAtOnce} ·
                    Accuracy: {validationReport.summary.statusAccuracyPercent}%
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="py-2.5 pr-3">Status</th>
                        <th className="py-2.5 pr-3">Test</th>
                        <th className="py-2.5 pr-3">Method</th>
                        <th className="py-2.5 pr-3">Target</th>
                        <th className="py-2.5 pr-3">Measured</th>
                        <th className="py-2.5">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {validationReport.checks.map((c) => (
                        <tr key={c.name} className="hover:bg-emerald-50/40">
                          <td className="py-3 pr-3">
                            {c.passed ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                                <CheckCircle2 className="h-3 w-3" /> PASS
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[10px] font-bold text-rose-700">
                                <XCircle className="h-3 w-3" /> FAIL
                              </span>
                            )}
                          </td>
                          <td className="py-3 pr-3 font-semibold text-slate-900">{c.name}</td>
                          <td className="py-3 pr-3 text-slate-500">{c.method}</td>
                          <td className="py-3 pr-3 text-slate-600">{c.target}</td>
                          <td className="py-3 pr-3 font-bold text-emerald-700">
                            {c.measured}
                          </td>
                          <td className="py-3 text-slate-500">{c.details}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        )}
      </main>

      {authModalRole && (
        <AuthModal
          initialRole={authModalRole}
          facilities={facilities}
          onClose={() => setAuthModalRole(null)}
          onAuthenticated={(user) => {
            setAuthUser(user);
            setAuthModalRole(null);
            setTab(
              user.role === 'hospital'
                ? 'hospital'
                : user.role === 'donor'
                  ? 'donor'
                  : 'dispatch',
            );
          }}
        />
      )}
    </div>
  );
}
