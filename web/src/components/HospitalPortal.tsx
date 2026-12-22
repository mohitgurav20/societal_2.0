import {
  Building2,
  CheckCircle2,
  History,
  PhoneIncoming,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import type { AuthUser, BloodGroup, FacilityProfile, HospitalOverview } from '../types';

interface HospitalPortalProps {
  user: AuthUser;
  onInventoryChanged: () => void;
}

const BLOOD_GROUPS: BloodGroup[] = ['O-', 'O+', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];

export function HospitalPortal({ user, onInventoryChanged }: HospitalPortalProps) {
  const [overview, setOverview] = useState<HospitalOverview | null>(null);
  const [saving, setSaving] = useState(false);
  const [dispatchingId, setDispatchingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.hospitalOverview(user.facilityId);
      setOverview(data);
    } catch {
      // ignore transient poll errors
    }
  }, [user.facilityId]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 2500);
    return () => clearInterval(timer);
  }, [load]);

  async function handleHospitalAdvance(emergencyId: string) {
    setActionError(null);
    setDispatchingId(emergencyId);
    try {
      await api.advanceTransfer(emergencyId);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not update dispatch status');
    } finally {
      setDispatchingId(null);
    }
  }

  async function patchFacility(
    patch: Parameters<typeof api.updateFacility>[1],
  ) {
    if (!overview?.facility) return;
    setSaving(true);
    try {
      await api.updateFacility(overview.facility.id, patch);
      await load();
      onInventoryChanged();
    } finally {
      setSaving(false);
    }
  }

  const facility: FacilityProfile | undefined = overview?.facility;

  return (
    <div className="space-y-6">
      <section className="rounded-2xl bg-[#064e3b] p-6 text-white shadow-lg shadow-emerald-950/20">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300">
              <Building2 className="h-6 w-6" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold">
                  {facility?.name ?? user.facilityName ?? 'Hospital Command Desk'}
                </h2>
                <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-200">
                  {overview?.callingState === 'dialing'
                    ? 'Incoming Call Active'
                    : 'Desk Online'}
                </span>
              </div>
              <p className="text-xs text-emerald-200">
                Signed in as {user.name} · {facility?.area} · {facility?.phone}
              </p>
            </div>
          </div>

          <button
            onClick={load}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Live Feed
          </button>
        </div>
      </section>

      {facility && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Live Inventory Controls */}
          <section className="card-elevated rounded-2xl p-6 lg:col-span-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Live Facility Inventory
              </h3>
              {saving && (
                <span className="text-[11px] font-semibold text-emerald-600">
                  Saving…
                </span>
              )}
            </div>

            <div className="space-y-4">
              {facility.capabilities.includes('icu_bed') && (
                <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-[#f9fcfa] px-4 py-3">
                  <div>
                    <div className="text-xs font-bold text-slate-800">ICU Beds Available</div>
                    <div className="text-[11px] text-slate-500">
                      Total capacity: {facility.inventory.icuBedsTotal} beds
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() =>
                        patchFacility({
                          icuBedsAvailable: Math.max(
                            0,
                            facility.inventory.icuBedsAvailable - 1,
                          ),
                        })
                      }
                      className="h-8 w-8 rounded-lg border border-slate-200 bg-white font-bold text-slate-700 hover:border-emerald-400"
                    >
                      -
                    </button>
                    <span className="w-8 text-center text-lg font-extrabold text-emerald-600">
                      {facility.inventory.icuBedsAvailable}
                    </span>
                    <button
                      onClick={() =>
                        patchFacility({
                          icuBedsAvailable: facility.inventory.icuBedsAvailable + 1,
                        })
                      }
                      className="h-8 w-8 rounded-lg border border-slate-200 bg-white font-bold text-slate-700 hover:border-emerald-400"
                    >
                      +
                    </button>
                  </div>
                </div>
              )}

              {facility.capabilities.includes('oxygen') && (
                <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-[#f9fcfa] px-4 py-3">
                  <div>
                    <div className="text-xs font-bold text-slate-800">Oxygen Cylinders</div>
                    <div className="text-[11px] text-slate-500">Ready for dispatch</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() =>
                        patchFacility({
                          oxygenCylindersAvailable: Math.max(
                            0,
                            facility.inventory.oxygenCylindersAvailable - 1,
                          ),
                        })
                      }
                      className="h-8 w-8 rounded-lg border border-slate-200 bg-white font-bold text-slate-700 hover:border-emerald-400"
                    >
                      -
                    </button>
                    <span className="w-8 text-center text-lg font-extrabold text-emerald-600">
                      {facility.inventory.oxygenCylindersAvailable}
                    </span>
                    <button
                      onClick={() =>
                        patchFacility({
                          oxygenCylindersAvailable:
                            facility.inventory.oxygenCylindersAvailable + 1,
                        })
                      }
                      className="h-8 w-8 rounded-lg border border-slate-200 bg-white font-bold text-slate-700 hover:border-emerald-400"
                    >
                      +
                    </button>
                  </div>
                </div>
              )}

              {facility.capabilities.includes('blood') && (
                <div className="rounded-xl border border-slate-100 bg-[#f9fcfa] p-4">
                  <div className="mb-2.5 text-xs font-bold text-slate-800">
                    Blood Stock (Units)
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {BLOOD_GROUPS.map((bg) => {
                      const val = facility.inventory.bloodUnits[bg] ?? 0;
                      return (
                        <div
                          key={bg}
                          className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-2.5 py-2"
                        >
                          <span className="text-xs font-bold text-slate-600">{bg}</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`Decrease ${bg} blood units`}
                              onClick={() =>
                                patchFacility({
                                  bloodUnits: { [bg]: Math.max(0, val - 1) },
                                })
                              }
                              disabled={val === 0}
                              className="h-6 w-6 rounded-md border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40"
                            >
                              -
                            </button>
                            <span
                              className={`w-6 text-center text-sm font-extrabold ${
                                val > 0 ? 'text-emerald-600' : 'text-rose-500'
                              }`}
                            >
                              {val}
                            </span>
                            <button
                              type="button"
                              aria-label={`Increase ${bg} blood units`}
                              onClick={() =>
                                patchFacility({
                                  bloodUnits: { [bg]: val + 1 },
                                })
                              }
                              className="h-6 w-6 rounded-md border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 transition hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-700"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-slate-100 bg-[#f9fcfa] px-4 py-3">
                <label className="mb-1.5 block text-xs font-bold text-slate-800">
                  Desk Line Auto-Response Mode
                </label>
                <select
                  value={facility.defaultBehavior}
                  onChange={(e) =>
                    patchFacility({
                      defaultBehavior: e.target.value as FacilityProfile['defaultBehavior'],
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 outline-none focus:border-emerald-500"
                >
                  <option value="responsive">Responsive (answers immediately)</option>
                  <option value="slow">Slow line (delayed answer)</option>
                  <option value="no_answer_once">Busy once (triggers AI retry)</option>
                  <option value="no_answer">Offline / no answer</option>
                </select>
              </div>
            </div>
          </section>

          {/* Incoming Calling Agent Calls & Active Holds */}
          <div className="space-y-6 lg:col-span-7">
            <section className="card-elevated rounded-2xl p-6">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <PhoneIncoming className="h-4 w-4 text-emerald-600" />
                  <h3 className="text-sm font-bold text-slate-900">
                    Live Incoming AI Verification Calls ({overview?.incomingCalls.length ?? 0})
                  </h3>
                </div>
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                  Auto-polling every 2.5s
                </span>
              </div>

              {!overview || overview.incomingCalls.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-[#f9fcfa] py-8 text-center text-xs text-slate-500">
                  No incoming LifeLine AI verification calls yet. Dispatch an emergency from
                  the Patient Portal to see live calls arrive here.
                </div>
              ) : (
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {overview.incomingCalls.map((call) => (
                    <div
                      key={call.id}
                      className="flex items-center justify-between rounded-xl border border-slate-100 bg-[#f9fcfa] px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">
                          {call.need === 'icu_bed'
                            ? `${call.unitsNeeded} ICU Bed(s)`
                            : call.need === 'blood'
                              ? `${call.unitsNeeded} unit(s) ${call.bloodGroup ?? ''} Blood`
                              : `${call.unitsNeeded} Oxygen Cylinder(s)`}{' '}
                          <span className="ml-1 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-700">
                            {call.urgency}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          Origin: {call.patientLocation} · Attempt #{call.attempt} ·{' '}
                          {call.summary}
                        </div>
                      </div>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold capitalize ${
                          call.status === 'available'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : call.status === 'full' || call.status === 'out_of_stock'
                              ? 'border-rose-200 bg-rose-50 text-rose-700'
                              : 'border-slate-200 bg-slate-100 text-slate-600'
                        }`}
                      >
                        {call.status.replace('_', ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="card-elevated rounded-2xl p-6">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  <h3 className="text-sm font-bold text-slate-900">
                    Active Patient Reservations &amp; Dispatch Tracking (
                    {overview?.activeHolds.length ?? 0})
                  </h3>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-semibold text-slate-600">
                  Hospital tracks dispatch &amp; transit
                </span>
              </div>

              {actionError && (
                <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {actionError}
                </div>
              )}

              {!overview || overview.activeHolds.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-[#f9fcfa] py-6 text-center text-xs text-slate-500">
                  When a family selects your facility, their atomic reservation hold and
                  dispatch controls appear here.
                </div>
              ) : (
                <div className="space-y-3">
                  {overview.activeHolds.map((hold) => {
                    const stage = hold.transfer.stage;
                    const canDispatch = stage === 'slot_held';
                    const canMarkEnRoute = stage === 'ambulance_dispatched';
                    const awaitingPatient = stage === 'en_route';
                    const isDone = stage === 'patient_received' || stage === 'closed';
                    const busy = dispatchingId === hold.emergencyId;

                    return (
                      <div
                        key={hold.transfer.reservationId}
                        className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-emerald-900">
                            Ref {hold.transfer.reservationId} · {hold.transfer.resourceSummary}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[10px] font-bold uppercase text-white">
                            <CheckCircle2 className="h-3 w-3" />
                            {stage.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-600">
                          From: {hold.patientLocation} · ETA {hold.transfer.etaMinutes} min ·{' '}
                          {hold.transfer.distanceKm} km
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-emerald-200/70 pt-2.5">
                          {canDispatch && (
                            <>
                              <span className="text-[11px] text-slate-600">
                                Resource held — pack &amp; dispatch now.
                              </span>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleHospitalAdvance(hold.emergencyId)}
                                className="rounded-lg bg-[#064e3b] px-3.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-emerald-900 disabled:opacity-60"
                              >
                                {busy ? 'Updating…' : 'Mark Dispatched →'}
                              </button>
                            </>
                          )}
                          {canMarkEnRoute && (
                            <>
                              <span className="text-[11px] text-amber-800">
                                Dispatched — mark once travelling to patient.
                              </span>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleHospitalAdvance(hold.emergencyId)}
                                className="rounded-lg bg-amber-500 px-3.5 py-1.5 text-[11px] font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-60"
                              >
                                {busy ? 'Updating…' : 'Mark En Route (Travelling) →'}
                              </button>
                            </>
                          )}
                          {awaitingPatient && (
                            <span className="inline-flex items-center gap-1.5 rounded-lg bg-sky-50 px-3 py-1.5 text-[11px] font-semibold text-sky-800 ring-1 ring-sky-200">
                              Travelling / En Route — awaiting Patient&apos;s final &ldquo;Confirm Received&rdquo;
                            </span>
                          )}
                          {isDone && (
                            <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-100 px-3 py-1.5 text-[11px] font-bold text-emerald-900">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Confirmed Received by Patient — Case Closed
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Facility DB Audit Log */}
            <section className="card-elevated rounded-2xl p-6">
              <div className="mb-3 flex items-center gap-2">
                <History className="h-4 w-4 text-emerald-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Hospital Inventory Audit Log ({overview?.auditLog.length ?? 0})
                </h3>
              </div>

              {!overview || overview.auditLog.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-[#f9fcfa] py-6 text-center text-xs text-slate-500">
                  Every bed, blood, oxygen update and patient reservation hold is audited
                  and persisted here.
                </div>
              ) : (
                <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
                  {overview.auditLog.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-start justify-between gap-2 rounded-lg border border-slate-100 bg-[#f9fcfa] px-3 py-2 text-[11px]"
                    >
                      <div>
                        <div className="font-semibold text-slate-800">
                          {entry.resource}: {entry.beforeValue} → {entry.afterValue}{' '}
                          <span
                            className={`ml-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              entry.delta < 0
                                ? 'bg-rose-50 text-rose-700'
                                : entry.delta > 0
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {entry.delta > 0 ? `+${entry.delta}` : entry.delta}
                          </span>
                        </div>
                        <div className="text-slate-500">
                          {entry.note} · by <span className="font-medium">{entry.actor}</span>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-slate-400">
                        {new Date(entry.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
