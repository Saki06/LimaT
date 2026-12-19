"use client";

import React, { useCallback, useEffect, useState } from "react";
import { api, type SportsPayment, type SportsRegistration } from "@/lib/api";
import { Button } from "@/components/ui/button";

export function SportsEventPayment({ registration, onChanged }: {
  registration: SportsRegistration;
  onChanged: () => Promise<void>;
}) {
  const [payments, setPayments] = useState<SportsPayment[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    try {
      setPayments(await api.sports.getPayments(registration.id));
      setLoaded(true);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to load payment.");
      throw error;
    }
  }, [registration.id]);

  useEffect(() => {
    let active = true;
    api.sports.getPayments(registration.id).then((items) => {
      if (active) {
        setPayments(items);
        setLoaded(true);
      }
    }).catch((error: unknown) => {
      if (active) setMessage(error instanceof Error ? error.message : "Unable to load payment.");
    });
    return () => { active = false; };
  }, [registration.id]);

  const resolvedEventFee = Number(
    (registration as { eventFee?: number; eventFeeLkr?: number; totalAmountLkr?: number; totalAmount?: number }).eventFee ??
    (registration as { eventFeeLkr?: number }).eventFeeLkr ??
    (registration as { totalAmountLkr?: number }).totalAmountLkr ??
    (registration as { totalAmount?: number }).totalAmount ??
    0
  );

  const current = payments.find((payment) => payment.status === "PENDING" || payment.status === "SUBMITTED" || payment.status === "APPROVED");
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!file) {
      setMessage("Select a payment slip.");
      return;
    }
    setBusy(true);
    setMessage("");
    let submitted = false;
    try {
      const payment = current?.status === "PENDING"
        ? current
        : await api.sports.createPayment(registration.id, resolvedEventFee);
      setPayments((previous) => [payment, ...previous.filter((item) => item.id !== payment.id)]);
      await api.sports.submitPayment(payment.id, file, reference);
      submitted = true;
      setPayments((previous) => previous.map((item) => item.id === payment.id ? { ...item, status: "SUBMITTED" } : item));
      await Promise.all([load(), onChanged()]);
      setFile(null);
      setMessage("Payment evidence submitted for review.");
    } catch (error) {
      setMessage(submitted
        ? "Payment evidence was submitted, but refreshing failed. Reload to check its status."
        : error instanceof Error ? error.message : "Unable to submit payment.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2 space-y-2 border-t border-slate-100 pt-2 text-xs">
      <p>Event fee: LKR {resolvedEventFee.toLocaleString()} · Payment: {registration.paymentStatus}</p>
      {current?.status === "APPROVED" && registration.paymentStatus !== "PAID" && (
        <p>Contact the sports office to reconcile an earlier partial payment.</p>
      )}
      {payments.find((payment) => payment.status === "REJECTED")?.rejectedReason && (
        <p>Rejection reason: {payments.find((payment) => payment.status === "REJECTED")?.rejectedReason}</p>
      )}
      {loaded && resolvedEventFee > 0 && !current?.status.match(/^(SUBMITTED|APPROVED)$/) && (
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
          <label>Bank reference
            <input value={reference} onChange={(event) => setReference(event.target.value)} className="ml-2 rounded border p-1" />
          </label>
          <label>Payment slip
            <input type="file" accept=".pdf,image/jpeg,image/png,image/webp" required
              onChange={(event) => setFile(event.target.files?.[0] ?? null)} className="ml-2" />
          </label>
          <Button type="submit" size="sm" disabled={busy}>{busy ? "Submitting..." : "Submit slip"}</Button>
        </form>
      )}
      {message && <p role="status">{message}</p>}
      {!loaded && message && <Button size="sm" onClick={() => { void load().catch(() => undefined); }}>Retry</Button>}
    </div>
  );
}

export function SportsPaymentReview({ onChanged }: { onChanged: () => Promise<void> }) {
  const [payments, setPayments] = useState<SportsPayment[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [reason, setReason] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    try {
      setPayments(await api.sports.getSubmittedPayments());
      setLoaded(true);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to load payments.");
      throw error;
    }
  }, []);
  useEffect(() => {
    let active = true;
    api.sports.getSubmittedPayments().then((items) => {
      if (active) {
        setPayments(items);
        setLoaded(true);
      }
    }).catch((error: unknown) => {
      if (active) setMessage(error instanceof Error ? error.message : "Unable to load payments.");
    });
    return () => { active = false; };
  }, []);

  const decide = async (payment: SportsPayment, decision: "approve" | "reject") => {
    if (decision === "reject" && !reason[payment.id]?.trim()) {
      setMessage("Enter a reason before rejecting a payment.");
      return;
    }
    setBusy(payment.id);
    setMessage("");
    let decided = false;
    try {
      await api.sports.decidePayment(payment.id, decision, reason[payment.id]);
      decided = true;
      setPayments((previous) => previous.filter((item) => item.id !== payment.id));
      await Promise.all([load(), onChanged()]);
      setMessage(`Payment ${decision === "approve" ? "approved" : "rejected"}.`);
    } catch (error) {
      setMessage(decided
        ? "Payment decision was saved, but refreshing failed. Reload to check the latest data."
        : error instanceof Error ? error.message : "Unable to update payment.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="font-bold">Payments awaiting review</h3>
      {message && <p role="status" className="text-sm">{message}</p>}
      {!loaded && !message && <p className="text-sm text-slate-500">Loading payments...</p>}
      {!loaded && message && <Button size="sm" onClick={() => { void load().catch(() => undefined); }}>Retry</Button>}
      {loaded && payments.length === 0 && <p className="text-sm text-slate-500">No submitted payments.</p>}
      {payments.map((payment) => {
        const slipTarget =
          payment.paymentSlipUrl ||
          (payment as { slipFileAssetId?: string | null }).slipFileAssetId ||
          null;
        return (
        <div key={payment.id} className="space-y-2 border-t border-slate-100 pt-3 text-sm">
          <p>{payment.registration?.user.firstName} {payment.registration?.user.lastName} · {payment.registration?.event.title} · LKR {Number(payment.amount ?? 0).toLocaleString()}</p>
          <div className="flex flex-wrap items-center gap-2">
            {slipTarget && <Button size="sm" variant="outline" onClick={() => {
              void api.privateFiles.open(slipTarget).catch((error: unknown) =>
                setMessage(error instanceof Error ? error.message : "Unable to open payment evidence."));
            }}>View slip</Button>}
            <input aria-label="Rejection reason" placeholder="Rejection reason" value={reason[payment.id] || ""}
              onChange={(event) => setReason({ ...reason, [payment.id]: event.target.value })}
              className="rounded border p-1" />
            <Button size="sm" disabled={busy !== null} onClick={() => void decide(payment, "approve")}>Approve</Button>
            <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void decide(payment, "reject")}>Reject</Button>
          </div>
        </div>
        );
      })}
    </section>
  );
}
