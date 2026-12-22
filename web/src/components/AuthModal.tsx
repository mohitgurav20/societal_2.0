import { Building2, Droplet, HeartPulse, Lock, User, X } from 'lucide-react';
import { useState } from 'react';
import { api, setStoredToken } from '../api';
import type { AuthUser, BloodGroup, FacilityProfile, UserRole } from '../types';

interface AuthModalProps {
  initialRole: UserRole;
  facilities: FacilityProfile[];
  onClose: () => void;
  onAuthenticated: (user: AuthUser) => void;
}

const BLOOD_GROUPS: BloodGroup[] = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];

function demoEmailFor(role: UserRole): string {
  if (role === 'hospital') return 'aster@hospital.ai';
  if (role === 'donor') return 'donor@lifeline.ai';
  return 'patient@lifeline.ai';
}

export function AuthModal({
  initialRole,
  facilities,
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const [role, setRole] = useState<UserRole>(initialRole);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState(demoEmailFor(initialRole));
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('password123');
  const [facilityId, setFacilityId] = useState(facilities[0]?.id ?? 'fac-01');
  const [bloodGroup, setBloodGroup] = useState<BloodGroup>('O+');
  const [referredByCode, setReferredByCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function switchRole(next: UserRole) {
    setRole(next);
    setError(null);
    if (mode === 'login') {
      setEmail(demoEmailFor(next));
      setPassword('password123');
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await api.login(email, password, role)
          : await api.register({
              name,
              email,
              phone,
              password,
              role,
              facilityId: role === 'hospital' ? facilityId : undefined,
              bloodGroup: role === 'donor' ? bloodGroup : undefined,
              referredByCode: role === 'donor' ? referredByCode.trim() || undefined : undefined,
            });
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
      <div className="card-elevated relative w-full max-w-md rounded-2xl p-6">
        <button
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          aria-label="Close login modal"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-4 flex items-center gap-2.5">
          <span
            className={`flex h-10 w-10 items-center justify-center rounded-xl text-white ${
              role === 'hospital'
                ? 'bg-[#064e3b]'
                : role === 'donor'
                  ? 'bg-rose-600'
                  : 'bg-emerald-600'
            }`}
          >
            {role === 'hospital' ? (
              <Building2 className="h-5 w-5" />
            ) : role === 'donor' ? (
              <Droplet className="h-5 w-5" />
            ) : (
              <HeartPulse className="h-5 w-5" />
            )}
          </span>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {role === 'hospital'
                ? 'Hospital Staff Portal'
                : role === 'donor'
                  ? 'Volunteer Donor Hub'
                  : 'Patient & Family Portal'}
            </h2>
            <p className="text-xs text-slate-500">
              Strict separate sign-in for patients, hospitals, and blood donors
            </p>
          </div>
        </div>

        {/* 3-Way Role Switcher */}
        <div className="mb-4 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
          {(
            [
              ['patient', 'Patient', User, 'text-emerald-700'],
              ['hospital', 'Hospital', Building2, 'text-[#064e3b]'],
              ['donor', 'Donor', Droplet, 'text-rose-700'],
            ] as const
          ).map(([id, label, Icon, activeColor]) => (
            <button
              key={id}
              type="button"
              onClick={() => switchRole(id)}
              className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition ${
                role === id
                  ? `bg-white ${activeColor} shadow-xs`
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {error && (
          <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === 'register' && (
            <>
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Full Name / Desk Name
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={
                    role === 'hospital'
                      ? 'e.g., Apollo ICU Duty Desk'
                      : role === 'donor'
                        ? 'e.g., Kavya Sharma'
                        : 'e.g., Ananya Rao'
                  }
                  className="w-full rounded-xl border border-slate-200 bg-[#f9fcfa] px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Phone Number
                </label>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91-98450-XXXXX"
                  className="w-full rounded-xl border border-slate-200 bg-[#f9fcfa] px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white"
                />
              </div>

              {role === 'hospital' && (
                <div>
                  <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Linked Facility
                  </label>
                  <select
                    value={facilityId}
                    onChange={(e) => setFacilityId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500"
                  >
                    {facilities.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} ({f.area})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {role === 'donor' && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Blood Group
                    </label>
                    <select
                      value={bloodGroup}
                      onChange={(e) => setBloodGroup(e.target.value as BloodGroup)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-rose-500"
                    >
                      {BLOOD_GROUPS.map((bg) => (
                        <option key={bg} value={bg}>
                          {bg}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Referral Code (Optional)
                    </label>
                    <input
                      value={referredByCode}
                      onChange={(e) => setReferredByCode(e.target.value)}
                      placeholder="LL-YASH01"
                      className="w-full rounded-xl border border-slate-200 bg-[#f9fcfa] px-3 py-2.5 font-mono text-sm uppercase outline-none focus:border-rose-500"
                    />
                  </div>
                </div>
              )}
            </>
          )}

          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Email Address
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-[#f9fcfa] px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-[#f9fcfa] px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className={`flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold text-white shadow-sm transition disabled:opacity-60 ${
              role === 'hospital'
                ? 'bg-[#064e3b] hover:bg-emerald-900'
                : role === 'donor'
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            <Lock className="h-4 w-4" />
            {loading
              ? 'Authenticating…'
              : mode === 'login'
                ? `Sign in as ${
                    role === 'hospital'
                      ? 'Hospital Staff'
                      : role === 'donor'
                        ? 'Volunteer Donor'
                        : 'Patient'
                  }`
                : `Create ${
                    role === 'hospital'
                      ? 'Hospital'
                      : role === 'donor'
                        ? 'Donor'
                        : 'Patient'
                  } Account`}
          </button>
        </form>

        <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
          <span className="text-slate-500">
            {mode === 'login' ? 'Demo: password123' : 'Already registered?'}
          </span>
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login');
              setError(null);
            }}
            className="font-semibold text-emerald-700 hover:underline"
          >
            {mode === 'login' ? 'Create new account' : 'Back to sign in'}
          </button>
        </div>

        {mode === 'login' && role === 'hospital' && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {[
              ['Sai Blood Bank', 'sai@bloodbank.ai'],
              ['Raikar Blood Bank', 'raikar@bloodbank.ai'],
              ['Aster CMI', 'aster@hospital.ai'],
              ['Cytecare', 'cytecare@hospital.ai'],
              ['Manipal', 'manipal@hospital.ai'],
              ['Lions Blood', 'lions@bloodbank.ai'],
            ].map(([label, mail]) => (
              <button
                key={mail}
                type="button"
                onClick={() => {
                  setEmail(mail);
                  setPassword('password123');
                }}
                className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600 hover:bg-emerald-50 hover:text-emerald-700"
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
