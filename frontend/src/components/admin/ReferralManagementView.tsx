"use client";

import React, { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  Users,
  Gift,
  CheckCircle2,
  Clock,
  XCircle,
  Search,
  Trophy,
  RefreshCw,
} from "lucide-react";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import { useAppAuth } from "@/context/AppContext";

export default function ReferralManagementView() {
  const formatName = (user?: { firstName?: string; lastName?: string }) => {
    const f = (user?.firstName || "").trim();
    const l = (user?.lastName || "").trim();
    return f && l && f.toLowerCase() === l.toLowerCase() ? f : `${f} ${l}`.trim();
  };
  const { authUser } = useAppAuth();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [status, setStatus] = useState("");

  // Debounce search input (300ms) so typing does not fire an API request on every keystroke
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const tenantKey = typeof authUser?.tenantId === "string" ? authUser.tenantId : null;
  const referralQuery = useQuery({
    queryKey: queryKeys.adminReferrals(tenantKey, debouncedSearch, status),
    queryFn: async ({ signal }) => {
      const result = await api.referrals.getAdminAnalytics(
        { search: debouncedSearch, status },
        signal
      );
      return result?.data ?? result;
    },
    staleTime: 60 * 1000,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });

  const data = referralQuery.data ?? null;
  const loading = referralQuery.isLoading;
  const error = referralQuery.error instanceof Error ? referralQuery.error.message : "";
  const loadData = () => {
    void referralQuery.refetch();
  };

  const analytics = data?.analytics;
  const referrals = data?.referrals ?? [];
  const leaderboard = data?.leaderboard ?? [];

  const stats = [
    {
      label: "Total Referrals",
      value: analytics?.totalReferrals ?? 0,
      icon: Users,
      color: "#6366f1",
    },
    {
      label: "Pending",
      value: analytics?.pendingCount ?? 0,
      icon: Clock,
      color: "#f59e0b",
    },
    {
      label: "Verified",
      value: analytics?.verifiedCount ?? 0,
      icon: CheckCircle2,
      color: "#10b981",
    },
    {
      label: "Rejected",
      value: analytics?.rejectedCount ?? 0,
      icon: XCircle,
      color: "#ef4444",
    },
  ];

  if (loading && !data) {
    return (
      <div className="flex min-h-[300px] items-center justify-center">
        <RefreshCw className="h-6 w-6 animate-spin text-emerald-500" />
        <span className="ml-3 text-sm text-gray-500">
          Loading referral analytics...
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Referral Management</h1>
          <p className="mt-1 text-sm text-slate-500">
            Track student referrals, performance and rewards.
          </p>
        </div>

        <button
          onClick={loadData}
          className="flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover"
        >
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </div>

      {/* Analytics Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon;

          return (
            <div
              key={stat.label}
              className="rounded-2xl border border-border bg-white p-5 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <p className="text-sm text-gray-500">{stat.label}</p>
                <Icon
                  className="h-5 w-5"
                  style={{ color: stat.color }}
                />
              </div>

              <p className="mt-3 text-3xl font-bold">
                {stat.value}
              </p>
            </div>
          );
        })}
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />

          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search student name or referral code..."
            className="w-full rounded-xl border border-border bg-white py-3 pl-10 pr-4 text-sm outline-none focus:border-primary"
          />
        </div>

        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-xl border border-border bg-white px-4 py-3 text-sm text-foreground outline-none focus:border-primary"
        >
          <option value="">All Statuses</option>
          <option value="PENDING">Pending</option>
          <option value="VERIFIED">Verified</option>
          <option value="REJECTED">Rejected</option>
        </select>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-600">
          {error}
        </div>
      )}

      {/* Leaderboard */}
      <div className="rounded-2xl border border-border bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <Trophy className="h-5 w-5 text-amber-500" />
          <h2 className="text-lg font-semibold text-foreground">Top Referrers</h2>
        </div>

        {leaderboard.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-500">
            No verified referrals yet.
          </p>
        ) : (
          <div className="space-y-3">
            {leaderboard.map((item: { student?: { id?: string; referralCode?: string; user?: { firstName?: string; lastName?: string } }; verifiedReferrals?: number }, index: number) => (
              <div
                key={item.student?.id ?? index}
                className="flex items-center justify-between rounded-xl border border-border bg-background p-3"
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-100 text-sm font-bold text-amber-700">
                    {index + 1}
                  </span>

                  <div>
                    <p className="font-medium">
                      {formatName(item.student?.user)}
                    </p>
                    <p className="text-xs text-slate-500">
                      {item.student?.referralCode}
                    </p>
                  </div>
                </div>

                <span className="font-semibold text-primary">
                  {item.verifiedReferrals} verified
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Referral Records */}
      <div className="overflow-hidden rounded-2xl border border-border bg-white">
        <div className="flex items-center gap-2 border-b border-border p-5">
          <Gift className="h-5 w-5 text-primary" />
          <h2 className="text-lg font-semibold text-foreground">Referral Records</h2>
        </div>

        {referrals.length === 0 ? (
          <div className="p-10 text-center text-sm text-gray-500">
            No referral records found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-background text-slate-500">
                <tr>
                  <th className="px-5 py-3">Referrer</th>
                  <th className="px-5 py-3">Referred Student</th>
                  <th className="px-5 py-3">Referral Code</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Date</th>
                </tr>
              </thead>

              <tbody>
                {referrals.map((item: { id: string; referrer?: { user?: { firstName?: string; lastName?: string } }; referred?: { user?: { firstName?: string; lastName?: string; email?: string } }; referralCode?: string; status?: string; createdAt?: string }) => (
                  <tr
                    key={item.id}
                    className="border-t border-border"
                  >
                    <td className="px-5 py-4">
                      <p className="font-medium text-foreground">
                        {formatName(item.referrer?.user)}
                      </p>
                    </td>

                    <td className="px-5 py-4">
                      <p className="font-medium text-foreground">
                        {formatName(item.referred?.user)}
                      </p>
                      <p className="text-xs text-slate-500">
                        {item.referred?.user?.email}
                      </p>
                    </td>

                    <td className="px-5 py-4 font-mono text-xs text-primary">
                      {item.referralCode}
                    </td>

                    <td className="px-5 py-4">
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-medium ${item.status === "VERIFIED"
                          ? "bg-emerald-100 text-emerald-700"
                          : item.status === "REJECTED"
                            ? "bg-red-100 text-red-700"
                            : "bg-amber-100 text-amber-700"
                          }`}
                      >
                        {item.status}
                      </span>
                    </td>

                    <td className="px-5 py-4 text-slate-500">
                      {item.createdAt
                        ? new Date(item.createdAt).toLocaleDateString()
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}