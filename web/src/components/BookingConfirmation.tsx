import {
  CheckCircle2,
  Clock,
  MapPin,
  Phone,
  PhoneCall,
  Printer,
  ShieldCheck,
  Timer,
} from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import type { EmergencySession, TransferStage } from '../types';

interface BookingConfirmationProps {
  session: EmergencySession;
  onConfirmReceived: () => void;
}

const STAGES: Array<{ id: TransferStage; label: string; owner: string }> = [
  { id: 'selected', label: 'Selected', owner: 'Patient' },
  { id: 'call_bridge_connected', label: 'Call Bridge', owner: 'Auto' },
  { id: 'slot_held', label: 'Slot Held', owner: 'Auto' },
  { id: 'ambulance_dispatched', label: 'Dispatched', owner: 'Hospital' },
  { id: 'en_route', label: 'En Route', owner: 'Hospital' },
  { id: 'patient_received', label: 'Received', owner: 'Patient' },
  { id: 'closed', label: 'Closed', owner: 'Patient' },
];

export function BookingConfirmation({
  session,
  onConfirmReceived,
}: BookingConfirmationProps) {
  const transfer = session.transfer;
  const [calling, setCalling] = useState(false);
  const [callStatus, setCallStatus] = useState<{ ok: boolean; text: string } | null>(null);
  if (!transfer) return null;

  async function handleCallSelectedFacility() {
    if (!transfer) return;
    setCalling(true);
    setCallStatus(null);
    const cleanedPhone = transfer.facilityPhone.replace(/[^+\d]/g, '');
    const e164 = cleanedPhone.startsWith('+') ? cleanedPhone : `+${cleanedPhone}`;
    try {
      const res = await api.testCall(
        e164,
        `Hello ${transfer.facilityName}. This is LifeLine AI Emergency Desk. Reservation ${transfer.reservationId} has been confirmed for ${transfer.resourceSummary}. Patient ETA is ${transfer.etaMinutes} minutes.`,
        transfer.facilityName,
      );
      setCallStatus({
        ok: res.mode === 'twilio_live',
        text: res.message,
      });
    } catch (err) {
      setCallStatus({
        ok: false,
        text: err instanceof Error ? err.message : 'Twilio call failed',
      });
    } finally {
      setCalling(false);
    }
  }

  const currentIdx = Math.max(
    0,
    STAGES.findIndex((s) => s.id === transfer.stage),
  );
  const chosenOption = session.rankedOptions.find(
    (o) => o.facilityId === transfer.facilityId,
  );
  const isClosed = transfer.stage === 'closed';
  const canConfirmReceived =
    transfer.stage === 'en_route' || transfer.stage === 'patient_received';

  return (
    <section className="card-elevated overflow-hidden rounded-2xl border-2 border-emerald-500/70 bg-white">
      {/* Top confirmation header */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-[#064e3b] px-6 py-4 text-white">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500 text-white shadow-sm">
            <CheckCircle2 className="h-6 w-6" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-emerald-400/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-200">
                {isClosed
                  ? 'Confirmed Received & Closed'
                  : canConfirmReceived
                    ? 'En Route — Confirm When Received'
                    : 'Booking Held — Hospital Tracking Dispatch'}
              </span>
              <span className="font-mono text-xs text-emerald-200">
                Report {session.id}
              </span>
            </div>
            <h2 className="mt-0.5 text-lg font-extrabold tracking-tight">
              {transfer.resourceSummary} — {transfer.facilityName}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={calling}
            onClick={handleCallSelectedFacility}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-300 disabled:opacity-60"
          >
            <PhoneCall className="h-3.5 w-3.5" />
            {calling ? 'Calling Facility…' : `Call ${transfer.facilityName.split(' ')[0]} (Twilio)`}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
          >
            <Printer className="h-3.5 w-3.5" />
            Print
          </button>
          {canConfirmReceived && !isClosed && (
            <button
              type="button"
              onClick={onConfirmReceived}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-sm transition hover:bg-emerald-400"
            >
              <CheckCircle2 className="h-4 w-4" />
              Confirm Received &amp; Close
            </button>
          )}
        </div>
      </div>

      {callStatus && (
        <div
          className={`border-b px-6 py-2.5 text-xs font-semibold ${
            callStatus.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {callStatus.ok ? 'Twilio Live Call Sent: ' : 'Twilio Response: '}
          {callStatus.text}
        </div>
      )}

      {/* Confirmation Details Row */}
      <div className="grid grid-cols-1 gap-3 border-b border-slate-100 bg-[#f9fcfa] px-6 py-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
              Reservation ID
            </div>
            <div className="font-mono text-sm font-extrabold text-slate-900">
              {transfer.reservationId}
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2.5">
          <Timer className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
              Estimated Arrival
            </div>
            <div className="text-sm font-bold text-slate-900">
              {transfer.etaMinutes} min · {transfer.distanceKm} km
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2.5">
          <Phone className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
              Facility Desk Line
            </div>
            <div className="font-mono text-sm font-semibold text-slate-900">
              {transfer.facilityPhone}
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2.5">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
              Facility Address
            </div>
            <div className="text-xs font-medium text-slate-700">
              {chosenOption?.address ?? chosenOption?.area ?? 'Confirmed in Bengaluru'}
            </div>
          </div>
        </div>
      </div>

      {/* 7-Stage Visual Progress Stepper */}
      <div className="px-6 py-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold uppercase tracking-[0.08em] text-slate-500">
            Live Transfer Status (Auto-updates every 2.5s)
          </span>
          <span className="font-semibold text-emerald-700">
            Stage {currentIdx + 1} of {STAGES.length} · {STAGES[currentIdx]?.label}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {STAGES.map((stage, idx) => {
            const done = idx < currentIdx || isClosed;
            const active = idx === currentIdx && !isClosed;
            return (
              <div
                key={stage.id}
                className={`flex flex-col items-center rounded-xl border px-2 py-2.5 text-center transition ${
                  done
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : active
                      ? 'border-emerald-500 bg-[#064e3b] text-white shadow-sm'
                      : 'border-slate-200 bg-slate-50 text-slate-400'
                }`}
              >
                <span
                  className={`mb-1 flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold ${
                    done
                      ? 'bg-emerald-600 text-white'
                      : active
                        ? 'bg-emerald-400 text-slate-950'
                        : 'bg-slate-200 text-slate-500'
                  }`}
                >
                  {done ? '✓' : idx + 1}
                </span>
                <span className="text-[11px] font-bold leading-tight">{stage.label}</span>
                <span
                  className={`mt-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                    active ? 'text-emerald-200' : done ? 'text-emerald-700' : 'text-slate-400'
                  }`}
                >
                  {stage.owner}
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-[#f9fcfa] px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-slate-600">
            <Clock className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
            {isClosed ? (
              <span>
                You confirmed receipt. Case <strong>{transfer.reservationId}</strong> is
                closed.
              </span>
            ) : canConfirmReceived ? (
              <span className="font-semibold text-emerald-800">
                {transfer.facilityName} marked this <strong>En Route</strong>. Click{' '}
                <strong>Confirm Received &amp; Close</strong> once you receive it.
              </span>
            ) : (
              <span>
                Waiting for <strong>{transfer.facilityName}</strong> (Hospital Desk login)
                to update <strong>Dispatched</strong> and <strong>En Route</strong>.
              </span>
            )}
          </div>
          <span className="text-[11px] text-slate-400">
            {transfer.history[transfer.history.length - 1]?.detail}
          </span>
        </div>
      </div>
    </section>
  );
}
