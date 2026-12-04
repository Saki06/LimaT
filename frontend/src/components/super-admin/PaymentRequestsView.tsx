"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Loader2, CheckCircle2, XCircle, RefreshCw, CreditCard, Landmark, Save, Edit3, Sliders, Building, Eye } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useApp } from "@/context/AppContext";
import { api } from "@/lib/api";
import { CustomSelect } from "@/components/ui/custom-select";

interface PaymentRequest {
  tenantId: string;
  tenantName: string;
  tenantCode: string;
  currentPlan: string;
  adminEmail: string;
  plan: string;
  planName: string;
  amount: number;
  reference: string;
  transferDate: string;
  note?: string;
  slipImage?: string | null;
  hasSlip?: boolean;
  requestedAt: string;
}

interface CompletedPayment {
  id: string;
  tenantId: string;
  tenantName: string;
  tenantCode: string;
  adminEmail: string;
  plan: string;
  planName: string;
  amount: number;
  currency: string;
  status: string;
  paymentMethod: string;
  reference: string;
  startDate: string;
  endDate: string | null;
  createdAt: string;
}

interface PlatformBankDetails {
  bankName: string;
  accountName: string;
  accountNumber: string;
  branch: string;
  branchCode?: string;
}

interface PaymentRequestsViewProps {
  onPaymentProcessed?: () => void;
}

export function PaymentRequestsView({ onPaymentProcessed }: PaymentRequestsViewProps = {}) {
  const { addToast, paymentSettings, updatePaymentSettings } = useApp();
  const [requests, setRequests] = useState<PaymentRequest[]>([]);
  const [completedPayments, setCompletedPayments] = useState<CompletedPayment[]>([]);
  const [bankDetails, setBankDetails] = useState<PlatformBankDetails>({
    bankName: "Commercial Bank of Ceylon",
    accountName: "Newtoz (Pvt) Ltd",
    accountNumber: "",
    branch: "Colombo",
    branchCode: "",
  });
  const [isEditingBank, setIsEditingBank] = useState(false);
  const [savingBank, setSavingBank] = useState(false);

  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [slipCache, setSlipCache] = useState<Record<string, string | null>>({});
  const [loadingSlipId, setLoadingSlipId] = useState<string | null>(null);

  const loadRequestSlip = useCallback(async (tenantId: string) => {
    if (Object.prototype.hasOwnProperty.call(slipCache, tenantId) && slipCache[tenantId]) {
      return;
    }
    setLoadingSlipId(tenantId);
    try {
      const res = await api.subscription.getRequestSlip(tenantId);
      const img = res?.data?.slipImage || null;
      setSlipCache((prev) => ({ ...prev, [tenantId]: img }));
      if (!img) {
        addToast({
          type: "warning",
          title: "No Slip Image",
          message: "No bank slip image was attached to this request.",
        });
      }
    } catch (e) {
      addToast({
        type: "error",
        title: "Failed to Load Slip",
        message: e instanceof Error ? e.message : "Could not load bank slip image",
      });
    } finally {
      setLoadingSlipId((prev) => (prev === tenantId ? null : prev));
    }
  }, [addToast, slipCache]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api.subscription.listRequests();
      setRequests(result.data ?? []);
      setCompletedPayments(result.completedPayments ?? []);
      if (result.bankDetails) {
        setBankDetails({
          bankName: result.bankDetails.bankName || "",
          accountName: result.bankDetails.accountName || "",
          accountNumber: result.bankDetails.accountNumber || "",
          branch: result.bankDetails.branch || "",
          branchCode: result.bankDetails.branchCode || "",
        });
      }
    } catch (e) {
      addToast({
        type: "error",
        title: "Load Failed",
        message: e instanceof Error ? e.message : "Could not load payment requests",
      });
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void load();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const handleSaveBankDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingBank) return;
    setSavingBank(true);
    try {
      const result = await api.subscription.updateBankDetails(bankDetails);
      if (result.data) {
        setBankDetails(result.data);
      }
      setIsEditingBank(false);
      addToast({
        type: "success",
        title: "Bank Details Saved",
        message: "Tutors will now see these bank account details when paying by Bank Slip.",
      });
    } catch (err) {
      addToast({
        type: "error",
        title: "Save Failed",
        message: err instanceof Error ? err.message : "Could not save bank details",
      });
    } finally {
      setSavingBank(false);
    }
  };

  const decide = async (tenantId: string, decision: "APPROVE" | "REJECT") => {
    setBusyId(tenantId);
    try {
      const result = await api.subscription.decideRequest(
        tenantId,
        decision,
        decision === "REJECT" ? reason : undefined
      );
      addToast({ type: "success", title: "Done", message: result.message });
      setRejectingId(null);
      setReason("");
      await load();
      onPaymentProcessed?.();
    } catch (e) {
      addToast({
        type: "error",
        title: "Action Failed",
        message: e instanceof Error ? e.message : "Request failed",
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <Card className="border-[#c4e9e0] bg-white p-5 flex items-center justify-between">
        <div>
          <h2 className="text-lg font-black text-[#0d2b26]">Tutor SaaS Payments &amp; Bank Slips</h2>
          <p className="text-xs text-slate-500">
            Configure your platform bank account, verify pending bank slips, and view all completed payments.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={load} disabled={loading} className="text-xs font-bold">
          <RefreshCw className={`h-3.5 w-3.5 mr-1 ${loading ? "animate-spin" : ""}`} /> Refresh
        </Button>
      </Card>

      {/* Section 0: Super Admin Platform Bank Account Details */}
      <Card className="border-[#c4e9e0] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-[#ecf8f5] text-[#0d5c4d] flex items-center justify-center">
              <Landmark className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-[#0d2b26]">
                Platform Receiving Bank Account (For Tutor Transfers)
              </h3>
              <p className="text-[11px] text-slate-500">
                These bank details are displayed to Tutors when they choose Bank Slip Transfer in My Subscription.
              </p>
            </div>
          </div>

          {!isEditingBank && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setIsEditingBank(true)}
              className="text-xs font-bold cursor-pointer"
            >
              <Edit3 className="h-3.5 w-3.5 mr-1" /> Edit Bank Details
            </Button>
          )}
        </div>

        {isEditingBank ? (
          <form onSubmit={handleSaveBankDetails} className="space-y-3 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Bank Name <span className="text-rose-500">*</span>
                </label>
                <CustomSelect
                  required
                  value={bankDetails.bankName}
                  onChange={(e) => setBankDetails({ ...bankDetails, bankName: e.target.value })}
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 bg-white focus:outline-hidden focus:border-[#0d5c4d]"
                >
                  <option value="Commercial Bank of Ceylon">Commercial Bank of Ceylon</option>
                  <option value="Bank of Ceylon (BOC)">Bank of Ceylon (BOC)</option>
                  <option value="People's Bank">People&apos;s Bank</option>
                  <option value="Hatton National Bank (HNB)">Hatton National Bank (HNB)</option>
                  <option value="Sampath Bank">Sampath Bank</option>
                  <option value="Seylan Bank">Seylan Bank</option>
                  <option value="Nations Trust Bank (NTB)">Nations Trust Bank (NTB)</option>
                  <option value="DFCC Bank">DFCC Bank</option>
                  <option value="National Development Bank (NDB)">National Development Bank (NDB)</option>
                  <option value="National Savings Bank (NSB)">National Savings Bank (NSB)</option>
                  <option value="Pan Asia Bank">Pan Asia Bank</option>
                  <option value="Cargills Bank">Cargills Bank</option>
                  <option value="Amana Bank">Amana Bank</option>
                  <option value="Union Bank of Colombo">Union Bank of Colombo</option>
                  <option value="Standard Chartered Sri Lanka">Standard Chartered Sri Lanka</option>
                </CustomSelect>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Account Holder Name <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  value={bankDetails.accountName}
                  onChange={(e) => setBankDetails({ ...bankDetails, accountName: e.target.value })}
                  placeholder="e.g. Newtoz (Pvt) Ltd"
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Account Number <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  value={bankDetails.accountNumber}
                  onChange={(e) => setBankDetails({ ...bankDetails, accountNumber: e.target.value })}
                  placeholder="e.g. 8001234567"
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs font-mono text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Branch Name <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  value={bankDetails.branch}
                  onChange={(e) => setBankDetails({ ...bankDetails, branch: e.target.value })}
                  placeholder="e.g. Colombo / Jaffna"
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Branch Code (Optional)</label>
                <input
                  value={bankDetails.branchCode || ""}
                  onChange={(e) => setBankDetails({ ...bankDetails, branchCode: e.target.value })}
                  placeholder="e.g. 001"
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs font-mono text-slate-900"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <Button
                type="submit"
                size="sm"
                disabled={savingBank}
                className="bg-[#0d5c4d] hover:bg-[#083e34] text-white text-xs font-bold cursor-pointer"
              >
                <Save className="h-3.5 w-3.5 mr-1" />
                {savingBank ? "Saving..." : "Save Bank Details"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={savingBank}
                onClick={() => setIsEditingBank(false)}
                className="text-xs font-bold"
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs">
            <div>
              <p className="text-[11px] text-slate-500 font-semibold">Bank Name</p>
              <p className="font-bold text-slate-900 mt-0.5">{bankDetails.bankName || "-"}</p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500 font-semibold">Account Holder Name</p>
              <p className="font-bold text-slate-900 mt-0.5">{bankDetails.accountName || "-"}</p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500 font-semibold">Account Number</p>
              <p className="font-mono font-black text-[#0d5c4d] mt-0.5">{bankDetails.accountNumber || "-"}</p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500 font-semibold">Branch</p>
              <p className="font-bold text-slate-900 mt-0.5">
                {bankDetails.branch || "-"}
                {bankDetails.branchCode ? ` (${bankDetails.branchCode})` : ""}
              </p>
            </div>
          </div>
        )}
      </Card>

      {/* Section 0.5: Student Tuition & Enrollment Payment Methods Control */}
      <Card className="border-[#c4e9e0] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-[#ecf8f5] text-[#0d5c4d] flex items-center justify-center">
              <Sliders className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-[#0d2b26]">
                Student Tuition &amp; Enrollment Payment Methods Control
              </h3>
              <p className="text-[11px] text-slate-500">
                Enable or disable specific payment options (Card Checkout or Bank Slip Upload) shown to Students &amp; Parents.
              </p>
            </div>
          </div>
          <Badge variant="outline" className="text-[10px] font-bold text-[#0d5c4d] bg-[#ecf8f5] border-[#c4e9e0]">
            Global Checkout Policy
          </Badge>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          {/* Card / Online Payment Toggle */}
          <div className={`p-4 rounded-2xl border transition-all ${
            paymentSettings.enableCardPayment
              ? "bg-[#f8fdfb] border-emerald-300 shadow-2xs"
              : "bg-slate-50 border-slate-200 opacity-80"
          }`}>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <div className={`h-8 w-8 rounded-lg flex items-center justify-center ${
                  paymentSettings.enableCardPayment ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-500"
                }`}>
                  <CreditCard className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs font-black text-[#0d2b26]">Card / Online Payment</p>
                  <p className="text-[10px] text-slate-400">Visa, Mastercard, FriMi</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const nextState = !paymentSettings.enableCardPayment;
                  updatePaymentSettings({ enableCardPayment: nextState });
                  addToast({
                    type: nextState ? "success" : "info",
                    title: `Card Payments ${nextState ? "Enabled" : "Disabled"}`,
                    message: nextState
                      ? "Students & Parents can now pay online via Credit/Debit card."
                      : "Card payment option is now hidden from student enrollment checkouts.",
                  });
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  paymentSettings.enableCardPayment ? "bg-[#0d5c4d]" : "bg-slate-300"
                }`}
                role="switch"
                aria-checked={paymentSettings.enableCardPayment}
                aria-label="Toggle Online Card Payment"
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                    paymentSettings.enableCardPayment ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
            <p className="text-[11px] text-slate-600">
              When enabled, students can instantly enroll and pay monthly tuition fees via credit or debit card.
            </p>
            <div className="mt-3 flex items-center gap-1.5 text-[10px] font-bold">
              {paymentSettings.enableCardPayment ? (
                <span className="flex items-center gap-1 text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                  <CheckCircle2 className="h-3 w-3" /> Active on Student Checkout
                </span>
              ) : (
                <span className="flex items-center gap-1 text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200">
                  <XCircle className="h-3 w-3" /> Disabled by Super Admin
                </span>
              )}
            </div>
          </div>

          {/* Bank Slip Upload Toggle */}
          <div className={`p-4 rounded-2xl border transition-all ${
            paymentSettings.enableBankSlip
              ? "bg-[#f8fdfb] border-emerald-300 shadow-2xs"
              : "bg-slate-50 border-slate-200 opacity-80"
          }`}>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <div className={`h-8 w-8 rounded-lg flex items-center justify-center ${
                  paymentSettings.enableBankSlip ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-500"
                }`}>
                  <Building className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs font-black text-[#0d2b26]">Bank Slip Upload</p>
                  <p className="text-[10px] text-slate-400">BOC, Commercial Bank, HNB</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const nextState = !paymentSettings.enableBankSlip;
                  updatePaymentSettings({ enableBankSlip: nextState });
                  addToast({
                    type: nextState ? "success" : "info",
                    title: `Bank Slip Upload ${nextState ? "Enabled" : "Disabled"}`,
                    message: nextState
                      ? "Students can now upload direct deposit bank slips."
                      : "Bank slip upload option is now hidden from student enrollment checkouts.",
                  });
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  paymentSettings.enableBankSlip ? "bg-[#0d5c4d]" : "bg-slate-300"
                }`}
                role="switch"
                aria-checked={paymentSettings.enableBankSlip}
                aria-label="Toggle Bank Slip Upload"
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                    paymentSettings.enableBankSlip ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
            <p className="text-[11px] text-slate-600">
              When enabled, students and parents can transfer to the tutor&apos;s bank account and upload the deposit receipt.
            </p>
            <div className="mt-3 flex items-center gap-1.5 text-[10px] font-bold">
              {paymentSettings.enableBankSlip ? (
                <span className="flex items-center gap-1 text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                  <CheckCircle2 className="h-3 w-3" /> Active on Student Checkout
                </span>
              ) : (
                <span className="flex items-center gap-1 text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200">
                  <XCircle className="h-3 w-3" /> Disabled by Super Admin
                </span>
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* Section 1: Pending Bank Slip Approvals */}
      <div className="space-y-3">
        <h3 className="text-sm font-black text-[#0d2b26]">
          Pending Bank Slip Verifications ({requests.length})
        </h3>
        {loading && requests.length === 0 ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading...
          </div>
        ) : requests.length === 0 ? (
          <Card className="p-6 text-center text-xs text-slate-500">
            No bank slip payments awaiting verification.
          </Card>
        ) : (
          requests.map((r) => (
            <Card key={r.tenantId} className="border-[#e6ece8] bg-white p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-black text-[#0d2b26]">
                    {r.tenantName} <span className="text-xs font-mono text-slate-500">[{r.tenantCode}]</span>
                  </p>
                  <p className="text-xs text-slate-500">{r.adminEmail}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold text-[#0d5c4d]">
                    {r.currentPlan} → {r.planName}
                  </p>
                  <p className="text-lg font-black">LKR {r.amount.toLocaleString("en-US")}</p>
                </div>
              </div>

              <div className="text-xs text-slate-700 space-y-0.5">
                <p>
                  Reference: <b>{r.reference}</b>
                </p>
                <p>Transfer date: {r.transferDate}</p>
                <p>Submitted: {new Date(r.requestedAt).toLocaleString()}</p>
                {r.note && <p>Note: {r.note}</p>}
              </div>

<<<<<<< HEAD
              {r.slipImage && (
                <Button size="sm" variant="outline" onClick={() => void api.privateFiles.open(r.slipImage!, `tenant-${r.tenantId}-payment-slip`)}>
                  View private payment evidence
                </Button>
              )}
=======
              {(() => {
                const resolvedSlip = r.slipImage || slipCache[r.tenantId] || null;
                if (resolvedSlip) {
                  return (
                    <a href={resolvedSlip} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={resolvedSlip} alt="Bank slip" className="max-h-56 rounded-lg border border-slate-200" />
                    </a>
                  );
                }
                if (r.hasSlip) {
                  return (
                    <div>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={loadingSlipId === r.tenantId}
                        onClick={() => void loadRequestSlip(r.tenantId)}
                        className="text-xs font-bold border-slate-300 text-slate-700 hover:bg-slate-50"
                      >
                        {loadingSlipId === r.tenantId ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Loading Slip...
                          </>
                        ) : (
                          <>
                            <Eye className="h-3.5 w-3.5 mr-1.5" /> View Bank Slip
                          </>
                        )}
                      </Button>
                    </div>
                  );
                }
                return null;
              })()}
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11

              {rejectingId === r.tenantId ? (
                <div className="flex flex-wrap gap-2 items-center">
                  <input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Reason (optional)"
                    aria-label="Rejection reason"
                    maxLength={300}
                    className="flex-1 min-w-[200px] p-2 rounded-xl border border-slate-300 text-xs"
                  />
                  <Button
                    size="sm"
                    disabled={busyId === r.tenantId}
                    onClick={() => decide(r.tenantId, "REJECT")}
                    className="bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                  >
                    Confirm Reject
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setRejectingId(null)} className="text-xs">
                    Back
                  </Button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={busyId === r.tenantId}
                    onClick={() => decide(r.tenantId, "APPROVE")}
                    className="bg-[#0d5c4d] hover:bg-[#083e34] text-white text-xs font-bold"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Approve &amp; Activate
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyId === r.tenantId}
                    onClick={() => setRejectingId(r.tenantId)}
                    className="text-xs font-bold text-rose-600"
                  >
                    <XCircle className="h-3.5 w-3.5 mr-1" /> Reject
                  </Button>
                </div>
              )}
            </Card>
          ))
        )}
      </div>

      {/* Section 2: Completed Tutor Payments & Active Subscriptions History */}
      <Card className="border-[#e6ece8] bg-white p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black text-[#0d2b26]">
            Completed Tutor Payments &amp; Subscription History ({completedPayments.length})
          </h3>
        </div>

        {completedPayments.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No completed tutor subscription payments recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-slate-500 border-b border-slate-100">
                <tr>
                  <th className="py-2 pr-4">Tutor / Studio</th>
                  <th className="py-2 pr-4">Plan</th>
                  <th className="py-2 pr-4">Method</th>
                  <th className="py-2 pr-4">Receipt / Ref</th>
                  <th className="py-2 pr-4">Amount</th>
                  <th className="py-2 pr-4">Period</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {completedPayments.map((p) => (
                  <tr key={p.id} className="border-t border-slate-100">
                    <td className="py-2.5 pr-4">
                      <p className="font-bold text-slate-900">{p.tenantName}</p>
                      <p className="text-[11px] text-slate-500">{p.adminEmail}</p>
                    </td>
                    <td className="py-2.5 pr-4 font-bold text-[#0d2b26]">{p.planName}</td>
                    <td className="py-2.5 pr-4">
                      {p.paymentMethod === "CARD" ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 border border-emerald-200">
                          <CreditCard className="h-3 w-3" /> Card (Instant)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700 border border-slate-200">
                          <Landmark className="h-3 w-3" /> Bank Slip
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-[11px] text-slate-700">{p.reference}</td>
                    <td className="py-2.5 pr-4 font-black text-slate-900">
                      LKR {p.amount.toLocaleString("en-US")}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600">
                      {String(p.startDate).slice(0, 10)} →{" "}
                      {p.endDate ? String(p.endDate).slice(0, 10) : "-"}
                    </td>
                    <td className="py-2.5">
                      <Badge
                        className={`text-[10px] font-extrabold ${
                          p.status === "ACTIVE"
                            ? "bg-emerald-100 text-emerald-900"
                            : "bg-slate-200 text-slate-700"
                        }`}
                      >
                        {p.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
