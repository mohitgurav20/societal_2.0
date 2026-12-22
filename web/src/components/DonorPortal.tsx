import {
  Award,
  CheckCircle2,
  Copy,
  Droplet,
  Gift,
  Heart,
  LocateFixed,
  Share2,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { Coordinates, DonorProfile, FacilityProfile } from '../types';

interface DonorPortalProps {
  facilities: FacilityProfile[];
  onDonated: () => void;
}

function distanceKm(a: Coordinates, b: Coordinates): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Number((2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)))).toFixed(2));
}

const DEFAULT_COORDS: Coordinates = { lat: 13.1007, lng: 77.5963 }; // Yelahanka

export function DonorPortal({ facilities, onDonated }: DonorPortalProps) {
  const [profile, setProfile] = useState<DonorProfile | null>(null);
  const [coords, setCoords] = useState<Coordinates>(DEFAULT_COORDS);
  const [gpsActive, setGpsActive] = useState(false);
  const [busyFacilityId, setBusyFacilityId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [friendName, setFriendName] = useState('');
  const [friendContact, setFriendContact] = useState('');
  const [referring, setReferring] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.donorProfile();
      setProfile(res.profile);
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const nearbyBloodBanks = useMemo(() => {
    return facilities
      .filter((f) => f.capabilities.includes('blood'))
      .map((f) => ({
        ...f,
        km: distanceKm(coords, f.coordinates),
      }))
      .sort((a, b) => a.km - b.km)
      .slice(0, 8);
  }, [facilities, coords]);

  function fetchGps() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
        });
        setGpsActive(true);
      },
      () => undefined,
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  async function handleDonate(facility: FacilityProfile) {
    if (!profile) return;
    setBusyFacilityId(facility.id);
    setNotice(null);
    try {
      const res = await api.donorDonate(facility.id, profile.bloodGroup, 1);
      setProfile(res.profile);
      setNotice(
        `Thank you! +1 unit of ${profile.bloodGroup} blood added to ${facility.name}. You earned +100 reward points.`,
      );
      onDonated();
    } finally {
      setBusyFacilityId(null);
    }
  }

  async function handleRefer(e: React.FormEvent) {
    e.preventDefault();
    if (!friendName.trim() || !friendContact.trim()) return;
    setReferring(true);
    setNotice(null);
    try {
      const res = await api.donorRefer(friendName, friendContact);
      setProfile(res.profile);
      setFriendName('');
      setFriendContact('');
      setNotice('Referral recorded! +50 reward points added toward your Advocate checkpoint.');
    } finally {
      setReferring(false);
    }
  }

  function copyReferral() {
    if (!profile) return;
    navigator.clipboard?.writeText(profile.referralCode).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  if (!profile) {
    return (
      <div className="card-elevated rounded-2xl p-10 text-center text-sm text-slate-500">
        Loading your Volunteer Donor profile…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <section className="rounded-2xl bg-gradient-to-r from-rose-600 to-rose-700 p-6 text-white shadow-lg shadow-rose-900/15">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/15">
              <Droplet className="h-6 w-6" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-extrabold">{profile.name}</h2>
                <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold">
                  {profile.bloodGroup}
                </span>
                <span className="rounded-full bg-amber-300 px-2.5 py-0.5 text-[10px] font-bold uppercase text-amber-950">
                  {profile.tier} Tier
                </span>
              </div>
              <p className="mt-0.5 text-xs text-rose-100">
                Voluntary Blood Donor · Donate nearby, hit checkpoints, and refer friends to earn rewards.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-xl bg-white/15 px-3.5 py-2 text-xs">
            <span className="text-rose-100">Referral Code:</span>
            <span className="font-mono font-bold text-white">{profile.referralCode}</span>
            <button
              onClick={copyReferral}
              className="rounded-lg bg-white/20 p-1 hover:bg-white/30"
              title="Copy referral code"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            {copied && <span className="text-[10px] font-bold text-amber-200">Copied!</span>}
          </div>
        </div>
      </section>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          {notice}
        </div>
      )}

      {/* Donor KPI Cards */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="card-elevated rounded-2xl p-5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
            <Droplet className="h-3.5 w-3.5 text-rose-600" />
            Donations
          </div>
          <div className="mt-1 text-3xl font-extrabold text-slate-900">
            {profile.donationsCount}
          </div>
          <div className="text-[11px] text-slate-500">{profile.totalUnitsDonated} units total</div>
        </div>

        <div className="card-elevated rounded-2xl p-5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
            <Heart className="h-3.5 w-3.5 text-rose-500" />
            Lives Impacted
          </div>
          <div className="mt-1 text-3xl font-extrabold text-rose-600">
            {profile.livesImpacted}
          </div>
          <div className="text-[11px] text-slate-500">~3 lives per unit</div>
        </div>

        <div className="card-elevated rounded-2xl p-5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
            <Users className="h-3.5 w-3.5 text-emerald-600" />
            Referrals
          </div>
          <div className="mt-1 text-3xl font-extrabold text-slate-900">
            {profile.referralsCount}
          </div>
          <div className="text-[11px] text-slate-500">+50 pts per referral</div>
        </div>

        <div className="card-elevated rounded-2xl p-5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
            <Gift className="h-3.5 w-3.5 text-amber-500" />
            Reward Points
          </div>
          <div className="mt-1 text-3xl font-extrabold text-emerald-600">
            {profile.rewardPoints}
          </div>
          <div className="text-[11px] text-slate-500">Tier: {profile.tier}</div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Nearby Blood Banks */}
        <section className="card-elevated rounded-2xl p-6 lg:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Nearby Blood Banks &amp; Hospitals
              </h3>
              <p className="text-xs text-slate-500">
                Sorted by distance — donating immediately updates that bank&apos;s live DB stock &amp; audit log.
              </p>
            </div>
            <button
              onClick={fetchGps}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-[#f9fcfa] px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-rose-300"
            >
              <LocateFixed className="h-3.5 w-3.5 text-rose-600" />
              {gpsActive ? 'Live GPS Active' : 'Use Live GPS'}
            </button>
          </div>

          <div className="space-y-2">
            {nearbyBloodBanks.map((bank) => {
              const currentStock = bank.inventory.bloodUnits[profile.bloodGroup] ?? 0;
              return (
                <div
                  key={bank.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 bg-[#f9fcfa] px-4 py-3 text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-900">{bank.name}</div>
                    <div className="text-[11px] text-slate-500">
                      {bank.area} · {bank.km} km away · {profile.bloodGroup} stock:{' '}
                      <strong className="text-emerald-700">{currentStock} units</strong>
                    </div>
                  </div>
                  <button
                    onClick={() => handleDonate(bank)}
                    disabled={busyFacilityId === bank.id}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-[11px] font-bold text-white transition hover:bg-rose-700 disabled:opacity-60"
                  >
                    <Droplet className="h-3.5 w-3.5" />
                    {busyFacilityId === bank.id ? 'Recording…' : 'Donate 1 Unit'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Checkpoints, Rewards & Referral */}
        <div className="space-y-6 lg:col-span-5">
          <section className="card-elevated rounded-2xl p-6">
            <div className="mb-3 flex items-center gap-2">
              <Award className="h-4 w-4 text-amber-500" />
              <h3 className="text-sm font-bold text-slate-900">Checkpoints &amp; Rewards</h3>
            </div>
            <div className="space-y-3">
              {profile.checkpoints.map((cp) => {
                const pct = Math.min(100, Math.round((cp.current / cp.target) * 100));
                return (
                  <div
                    key={cp.id}
                    className={`rounded-xl border p-3 text-xs ${
                      cp.unlocked
                        ? 'border-emerald-200 bg-emerald-50/70'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">{cp.title}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          cp.unlocked
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {cp.unlocked ? 'Unlocked' : `${cp.current}/${cp.target}`}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">{cp.description}</p>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className={`h-full rounded-full transition-all ${
                          cp.unlocked ? 'bg-emerald-500' : 'bg-rose-500'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="mt-1.5 text-[10px] font-semibold text-amber-700">
                      Reward: {cp.reward}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="card-elevated rounded-2xl p-6">
            <div className="mb-3 flex items-center gap-2">
              <Share2 className="h-4 w-4 text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-900">
                Refer a Friend (+50 pts)
              </h3>
            </div>
            <form onSubmit={handleRefer} className="space-y-2.5">
              <input
                required
                value={friendName}
                onChange={(e) => setFriendName(e.target.value)}
                placeholder="Friend's full name"
                className="w-full rounded-xl border border-slate-200 bg-[#f9fcfa] px-3 py-2 text-xs outline-none focus:border-emerald-500"
              />
              <input
                required
                value={friendContact}
                onChange={(e) => setFriendContact(e.target.value)}
                placeholder="Phone or email"
                className="w-full rounded-xl border border-slate-200 bg-[#f9fcfa] px-3 py-2 text-xs outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={referring}
                className="w-full rounded-xl bg-[#064e3b] py-2 text-xs font-bold text-white hover:bg-emerald-900 disabled:opacity-60"
              >
                {referring ? 'Recording…' : 'Send Referral & Earn +50 pts'}
              </button>
            </form>

            {profile.referrals.length > 0 && (
              <div className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-[11px]">
                {profile.referrals.slice(0, 4).map((r) => (
                  <div key={r.id} className="flex justify-between text-slate-600">
                    <span>{r.friendName}</span>
                    <span className="font-semibold text-emerald-700">+{r.pointsEarned} pts</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Donation History */}
      <section className="card-elevated rounded-2xl p-6">
        <h3 className="mb-3 text-sm font-bold text-slate-900">
          My Voluntary Donation History ({profile.donations.length})
        </h3>
        {profile.donations.length === 0 ? (
          <p className="text-xs text-slate-500">
            No donations recorded yet — pick a blood bank above to complete your first drop!
          </p>
        ) : (
          <div className="space-y-1.5 text-xs">
            {profile.donations.map((d) => (
              <div
                key={d.id}
                className="flex flex-wrap items-center justify-between rounded-xl border border-slate-100 bg-[#f9fcfa] px-4 py-2.5"
              >
                <div>
                  <span className="font-bold text-slate-900">{d.facilityName}</span>{' '}
                  <span className="text-slate-500">
                    · {d.units} unit(s) {d.bloodGroup} · {d.area}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-emerald-700">+{d.pointsEarned} pts</span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {new Date(d.timestamp).toLocaleDateString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
