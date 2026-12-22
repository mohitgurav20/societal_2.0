import type {
  AuditLogEntry,
  AuthUser,
  BloodGroup,
  CallingAgentTelemetry,
  Coordinates,
  DonorProfile,
  EmergencySession,
  FacilityProfile,
  HospitalOverview,
  ResourceType,
  UrgencyLevel,
  UserRole,
  ValidationReport,
} from './types';

const TOKEN_KEY = 'lifeline_auth_token';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage quota errors
  }
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string>) ?? {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export interface StartEmergencyPayload {
  text: string;
  locationOverride?: string;
  coordinatesOverride?: Coordinates;
  needOverride?: ResourceType;
  bloodGroupOverride?: BloodGroup;
  urgencyOverride?: UrgencyLevel;
  unitsOverride?: number;
}

export const api = {
  health: () => fetchJson<{ status: string; facilitiesCount: number }>('/api/health'),
  listFacilities: () => fetchJson<{ facilities: FacilityProfile[] }>('/api/facilities'),
  updateFacility: (
    id: string,
    patch: Partial<{
      icuBedsAvailable: number;
      oxygenCylindersAvailable: number;
      bloodUnits: Partial<Record<BloodGroup, number>>;
      defaultBehavior: FacilityProfile['defaultBehavior'];
    }>,
  ) =>
    fetchJson<{ facility: FacilityProfile }>(`/api/facilities/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  resetReceivers: () =>
    fetchJson<{ ok: boolean; facilities: FacilityProfile[] }>('/api/receivers/reset', {
      method: 'POST',
    }),
  createEmergency: (payload: StartEmergencyPayload) =>
    fetchJson<{ session: EmergencySession }>('/api/emergencies', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  selectFacility: (emergencyId: string, facilityId: string, familyPhone?: string) =>
    fetchJson<{ session: EmergencySession }>(`/api/emergencies/${emergencyId}/select`, {
      method: 'POST',
      body: JSON.stringify({ facilityId, familyPhone }),
    }),
  advanceTransfer: (emergencyId: string) =>
    fetchJson<{ session: EmergencySession }>(`/api/emergencies/${emergencyId}/advance`, {
      method: 'POST',
    }),
  confirmReceived: (emergencyId: string) =>
    fetchJson<{ session: EmergencySession }>(
      `/api/emergencies/${emergencyId}/confirm-received`,
      { method: 'POST' },
    ),
  getEmergency: (emergencyId: string) =>
    fetchJson<{ session: EmergencySession }>(`/api/emergencies/${emergencyId}`),
  runValidation: () =>
    fetchJson<{ report: ValidationReport }>('/api/validation/run', {
      method: 'POST',
    }),
  // Auth
  login: (email: string, password: string, role: UserRole) =>
    fetchJson<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, role }),
    }),
  register: (payload: {
    name: string;
    email: string;
    phone?: string;
    password: string;
    role: UserRole;
    facilityId?: string;
    bloodGroup?: BloodGroup;
    referredByCode?: string;
  }) =>
    fetchJson<{ token: string; user: AuthUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  me: () => fetchJson<{ user: AuthUser }>('/api/auth/me'),
  logout: () => fetchJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  // Active Calling Agent & Hospital Portal
  callingStatus: () =>
    fetchJson<{ telemetry: CallingAgentTelemetry; twilioConfigured?: boolean }>(
      '/api/calling/status',
    ),
  testCall: (phone: string, message?: string, facilityName?: string) =>
    fetchJson<{
      mode: 'twilio_live' | 'setup_required';
      to: string;
      status: string;
      callSid?: string;
      message: string;
    }>('/api/calling/test-call', {
      method: 'POST',
      body: JSON.stringify({ phone, message, facilityName }),
    }),
  hospitalOverview: (facilityId?: string) =>
    fetchJson<HospitalOverview>(
      facilityId
        ? `/api/hospital/overview?facilityId=${encodeURIComponent(facilityId)}`
        : '/api/hospital/overview',
    ),
  auditLog: (facilityId?: string) =>
    fetchJson<{ auditLog: AuditLogEntry[] }>(
      facilityId
        ? `/api/audit?facilityId=${encodeURIComponent(facilityId)}`
        : '/api/audit',
    ),
  donorProfile: () => fetchJson<{ profile: DonorProfile }>('/api/donor/profile'),
  donorDonate: (facilityId: string, bloodGroup: BloodGroup, units = 1) =>
    fetchJson<{ profile: DonorProfile; facility: FacilityProfile }>('/api/donor/donate', {
      method: 'POST',
      body: JSON.stringify({ facilityId, bloodGroup, units }),
    }),
  donorRefer: (friendName: string, friendContact: string) =>
    fetchJson<{ profile: DonorProfile }>('/api/donor/refer', {
      method: 'POST',
      body: JSON.stringify({ friendName, friendContact }),
    }),
};
