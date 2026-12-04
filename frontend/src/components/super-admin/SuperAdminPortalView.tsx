"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useApp } from "@/context/AppContext";
import { mergeUniqueById } from "@/lib/pagination";
import { queryKeys } from "@/lib/queryKeys";
import { Tenant, FeatureCategory } from "@/types/tenant";
import { HIERARCHICAL_MODULES, buildFullFeatures } from "@/data/tenantMockData";
import {
  Shield,
  Building2,
  Users,
  CreditCard,
  Sparkles,
  Sliders,
  DollarSign,
  X,
  RefreshCw
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { TenantSchools } from "./TenantSchools";
import { FeatureMatrix } from "./FeatureMatrix";
import { SaasBilling } from "./SaasBilling";
import { PaymentRequestsView } from "./PaymentRequestsView";
import { CreateTenantModal, EditTenantModal, DeleteTenantModal } from "./CreateTenantModal";
import { api } from "@/lib/api";
import { mapBackendTenant } from "@/lib/tenantMapper";
import { TENANT_PRESETS } from "@/data/tenantMockData";
import { CustomSelect } from "@/components/ui/custom-select";

type SuperAdminTab = "tenants" | "feature_matrix" | "pricing_plans" | "payments";

interface SuperAdminPortalViewProps {
  initialTab?: SuperAdminTab;
}

export function SuperAdminPortalView({ initialTab }: SuperAdminPortalViewProps = {}) {
  const {
    tenants,
    activeTenantId,
    activeTenant,
    setActiveTenantId,
    addTenant,
    updateTenant,
    deleteTenant,
    currentView,
    setCurrentView,
    updatePaymentSettings,
    authUser
  } = useApp();
  const queryClient = useQueryClient();
  const saUserId = authUser?.id || (authUser as { userId?: string } | null)?.userId || "sa";

  const getTabFromView = (view: string): SuperAdminTab => {
    if (view === "super_admin_matrix" || view === "feature_matrix") return "feature_matrix";
    if (view === "super_admin_pricing" || view === "pricing_plans") return "pricing_plans";
    if (view === "super_admin_payments" || view === "payments") return "payments";
    return "tenants";
  };

  const [activeTab, setActiveTab] = useState<SuperAdminTab>(() => {
    if (initialTab) return initialTab;
    return getTabFromView(currentView);
  });
  const [prevInitialTab, setPrevInitialTab] = useState<SuperAdminTab | undefined>(initialTab);
  const [prevCurrentView, setPrevCurrentView] = useState<string>(currentView);

  if (initialTab !== prevInitialTab || currentView !== prevCurrentView) {
    setPrevInitialTab(initialTab);
    setPrevCurrentView(currentView);
    setActiveTab(initialTab ?? getTabFromView(currentView));
  }

  const handleTabChange = (tab: SuperAdminTab) => {
    setActiveTab(tab);
    if (tab === "tenants") setCurrentView("super_admin_tenants");
    else if (tab === "feature_matrix") setCurrentView("super_admin_matrix");
    else if (tab === "pricing_plans") setCurrentView("super_admin_pricing");
    else if (tab === "payments") setCurrentView("super_admin_payments");
  };

  const [selectedTenantForMatrix, setSelectedTenantForMatrix] = useState<string>(activeTenantId);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Modals state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingTenant, setEditingTenant] = useState<Tenant | null>(null);
  const [deletingTenant, setDeletingTenant] = useState<Tenant | null>(null);
  const [isArchiving, setIsArchiving] = useState(false);


const [tenantListView, setTenantListView] = useState<"active" | "archived">("active");

const [archivedTenants, setArchivedTenants] = useState<Tenant[]>([]);

const [isLoadingArchived, setIsLoadingArchived] = useState(false);

const [isRestoring, setIsRestoring] = useState(false);
const [isReloadingTenants, setIsReloadingTenants] = useState(false);
const [tenantSearchQuery, setTenantSearchQuery] = useState("");
const [paginatedTenants, setPaginatedTenants] = useState<Tenant[] | null>(null);
const [tenantsNextCursor, setTenantsNextCursor] = useState<string | null>(null);
const [tenantsHasMore, setTenantsHasMore] = useState(false);
const [isLoadingMoreTenants, setIsLoadingMoreTenants] = useState(false);
const tenantsInFlightRef = useRef(false);
const tenantsReqSeqRef = useRef(0);
const TENANTS_PAGE_LIMIT = 50;

const mapTenantsResponse = useCallback((rows: Parameters<typeof mapBackendTenant>[0][]): Tenant[] => {
  return rows.map((t) => {
    const item = mapBackendTenant(t);
    if (Object.keys(item.enabledFeatures || {}).length > 0) {
      item.enabledFeatures = buildFullFeatures(item.enabledFeatures);
    }
    return item;
  });
}, []);

const fetchTenantsPage = useCallback(
  async (opts?: { search?: string; cursor?: string | null; append?: boolean; showReloadToast?: boolean; forceRefresh?: boolean }) => {
    const append = Boolean(opts?.append);
    if (append && tenantsInFlightRef.current) return;
    tenantsInFlightRef.current = true;
    const reqSeq = ++tenantsReqSeqRef.current;

    if (append) {
      setIsLoadingMoreTenants(true);
    } else {
      setIsReloadingTenants(true);
    }

    try {
      const searchTrimmed = opts?.search?.trim() || "";
      let res;
      if (append) {
        res = await api.tenants.getAll({
          limit: TENANTS_PAGE_LIMIT,
          search: searchTrimmed || undefined,
          cursor: opts?.cursor ?? undefined,
        });
      } else {
        const dirKey = queryKeys.tenantsDirectory(saUserId, searchTrimmed);
        if (opts?.forceRefresh) {
          await queryClient.invalidateQueries({ queryKey: dirKey });
        }
        // Share initial page cache with AppContext so Super Admin cold login fires only ONE GET /api/tenants?limit=50
        res = await queryClient.fetchQuery({
          queryKey: dirKey,
          queryFn: () =>
            api.tenants.getAll({
              limit: TENANTS_PAGE_LIMIT,
              search: searchTrimmed || undefined,
            }),
          staleTime: 60 * 1000,
        });
      }
      if (reqSeq !== tenantsReqSeqRef.current) return;

      if (res?.data && Array.isArray(res.data)) {
        const mapped = mapTenantsResponse(res.data);
        setPaginatedTenants((prev) =>
          append ? mergeUniqueById(prev ?? tenants, mapped) : mapped
        );
        setTenantsHasMore(Boolean(res.pagination?.hasMore));
        setTenantsNextCursor(res.pagination?.nextCursor ?? null);
        mapped.forEach((t: Tenant) => addTenant(t));
        if (opts?.showReloadToast) {
          showToast("Live tenants reloaded from database.");
        }
      }
    } catch (e: unknown) {
      if (reqSeq !== tenantsReqSeqRef.current) return;
      if (opts?.showReloadToast) {
        showToast(e instanceof Error ? e.message : "Failed to reload tenants");
      }
    } finally {
      if (reqSeq === tenantsReqSeqRef.current) {
        setIsReloadingTenants(false);
        setIsLoadingMoreTenants(false);
        tenantsInFlightRef.current = false;
      }
    }
  },
  [mapTenantsResponse, addTenant, tenants, queryClient, saUserId]
);

// Reset cursor & fetch page 1 when search query changes (debounced) or on mount
useEffect(() => {
  const timer = setTimeout(() => {
    setTenantsNextCursor(null);
    setTenantsHasMore(false);
    void fetchTenantsPage({ search: tenantSearchQuery, cursor: null, append: false });
  }, tenantSearchQuery ? 300 : 0);
  return () => clearTimeout(timer);
}, [tenantSearchQuery]); // eslint-disable-line react-hooks/exhaustive-deps

const handleReloadTenants = async () => {
  setTenantsNextCursor(null);
  setTenantsHasMore(false);
  await fetchTenantsPage({ search: tenantSearchQuery, cursor: null, append: false, showReloadToast: true, forceRefresh: true });
};

const handleLoadMoreTenants = () => {
  if (!tenantsHasMore || !tenantsNextCursor || isLoadingMoreTenants || tenantsInFlightRef.current) return;
  void fetchTenantsPage({ search: tenantSearchQuery, cursor: tenantsNextCursor, append: true });
};

const displayedTenants = paginatedTenants !== null ? paginatedTenants : tenants;


const loadArchivedTenants = async () => {
  setIsLoadingArchived(true);

  try {
    const result = await api.tenants.getArchived();

    const mappedTenants: Tenant[] = result.data.map(mapBackendTenant);

    setArchivedTenants(mappedTenants);
  } catch (error) {
    showToast(
      error instanceof Error
        ? error.message
        : "Failed to load archived tenants"
    );
  } finally {
    setIsLoadingArchived(false);
  }
};



const handleRestoreTenant = async (tenantId: string) => {
  if (isRestoring) return;

  setIsRestoring(true);

  try {
    // Step 1: Restore tenant in backend
    await api.tenants.restore(tenantId);
  } catch (error) {
    showToast(
      error instanceof Error
        ? error.message
        : "Failed to restore tenant"
    );
    setIsRestoring(false);
    return;
  }

  // Backend restore has succeeded.
  // Update the UI separately from the restore request.
  try {
    setArchivedTenants((prev) =>
      prev.filter((tenant) => tenant.id !== tenantId)
    );

    const result = await api.tenants.getAll();

    const restoredTenantData = result.data.find(
      (tenant: { id: string }) => tenant.id === tenantId
    );

    if (restoredTenantData) {
      addTenant(mapBackendTenant(restoredTenantData));
      showToast("Tenant restored successfully.");
    } else {
      showToast(
        "Tenant restored. Refresh the page to update the active list."
      );
    }
  } catch (error) {
    console.error("Failed to refresh tenants after restore:", error);
    showToast(
      "Tenant restored successfully. Refresh the page to update the list."
    );
  } finally {
    setIsRestoring(false);
  }
};

  // Current tenant for matrix
  const matrixTenant = tenants.find((t) => t.id === selectedTenantForMatrix) || activeTenant;

  const [, setIsSavingFeatures] = useState(false);

const featureSaveQueue = useRef<Promise<void>>(Promise.resolve());

const latestFeatures = useRef<
  Record<string, Record<string, boolean>>
>({});

const saveTenantFeatures = (
  tenant: Tenant,
  changes: Record<string, boolean>,
  replace = false
) => {
  const currentFeatures =
    latestFeatures.current[tenant.id] ?? tenant.enabledFeatures;

  const updatedFeatures = replace
    ? { ...changes }
    : { ...currentFeatures, ...changes };

  latestFeatures.current[tenant.id] = updatedFeatures;

  setIsSavingFeatures(true);

  featureSaveQueue.current = featureSaveQueue.current
    .catch(() => {})
    .then(async () => {
      try {
        await api.tenants.updateFeatures(
          tenant.id,
          updatedFeatures
        );

        updateTenant({
          ...tenant,
          enabledFeatures: updatedFeatures,
        });

        if ('sub_tuition_online_pay' in updatedFeatures || 'sub_tuition_slips' in updatedFeatures) {
          updatePaymentSettings({
            ...('sub_tuition_online_pay' in updatedFeatures ? { enableCardPayment: updatedFeatures['sub_tuition_online_pay'] } : {}),
            ...('sub_tuition_slips' in updatedFeatures ? { enableBankSlip: updatedFeatures['sub_tuition_slips'] } : {}),
          });
        }

        showToast(`Feature settings saved for ${tenant.name}`);
      } catch (error) {
        console.error("Feature save failed:", error);

        const errorMessage = error instanceof Error ? error.message : "Failed to save feature settings";
        if (errorMessage.includes("Forbidden") || errorMessage.includes("requires one of [SUPER_ADMIN]")) {
          showToast("Access Denied: Please sign in with Super Admin account (superadmin@apex.edu) to save live changes.");
        } else {
          showToast(errorMessage);
        }

        // Reload the authoritative database state after failure.
        try {
          const result = await api.tenants.getAll();
          const savedTenant = result.data.find(
            (item: { id: string }) => item.id === tenant.id
          );

          if (savedTenant) {
            const settings = savedTenant.settings ?? {};
            const savedFeatures = settings.enabledFeatures ?? {};

            latestFeatures.current[tenant.id] = savedFeatures;

            updateTenant({
              ...tenant,
              enabledFeatures: savedFeatures,
            });
          }
        } catch (reloadError) {
          console.error("Failed to reload features:", reloadError);
        }
      }
    })
    .finally(() => {
      setIsSavingFeatures(false);
    });
};

  // Platform Metrics
  const totalRevenue = tenants.reduce((acc, t) => acc + (t.status === "active" ? t.monthlyFeeLkr : 0), 0);
  const totalStudents = tenants.reduce((acc, t) => acc + t.studentCount, 0);
  const activeTenantsCount = tenants.filter((t) => t.status === "active").length;
  const totalSubOptionsCount = HIERARCHICAL_MODULES.reduce((acc, m) => acc + m.subOptions.length, 0);

  const handleSimulateTenant = (tenant: Tenant) => {
    setActiveTenantId(tenant.id);
    setSelectedTenantForMatrix(tenant.id);
    showToast(`Switched active workspace to: ${tenant.name} (${tenant.type.toUpperCase()})`);
  };

  const handleBatchToggleCategory = (
  category: FeatureCategory,
  enable: boolean
) => {
  if (!matrixTenant) return;

  const changes: Record<string, boolean> = {};

  const categoryModules = HIERARCHICAL_MODULES.filter(
    (m) => m.category === category
  );

  categoryModules.forEach((mod) => {
    changes[mod.key] = enable;

    mod.subOptions.forEach((sub) => {
      changes[sub.key] = enable;
    });
  });

  void saveTenantFeatures(matrixTenant, changes);
};

  const handleBatchToggleSubOptions = (
  moduleKey: string,
  enable: boolean
) => {
  if (!matrixTenant) return;

  const targetModule = HIERARCHICAL_MODULES.find(
    (m) => m.key === moduleKey
  );

  if (!targetModule) return;

  const changes: Record<string, boolean> = {};

  targetModule.subOptions.forEach((sub) => {
    changes[sub.key] = enable;
  });

  void saveTenantFeatures(matrixTenant, changes);
};

  return (
    <div className="space-y-6 animate-in fade-in duration-300 pb-20">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-20 right-6 z-50 p-4 rounded-2xl bg-[#082a24] text-white shadow-2xl flex items-center gap-3 border border-[#f3b738] animate-in slide-in-from-top-4 duration-200">
          <Sparkles className="h-5 w-5 text-[#f3b738] shrink-0" />
          <div className="text-xs">
            <p className="font-extrabold text-sm text-[#f3b738]">Platform Control Center</p>
            <p className="text-slate-100">{toastMessage}</p>
          </div>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToastMessage(null)}
            className="p-1 hover:bg-white/20 rounded-lg text-white/80 cursor-pointer ml-2"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Top Banner: Master Management Portal */}
      <Card className="border-[#0d5c4d]/30 bg-gradient-to-br from-[#082a24] via-[#0d3b32] to-[#051c18] text-white shadow-md overflow-hidden">
        <CardContent className="p-6 sm:p-8">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-3 py-1 rounded-full bg-[#f3b738] text-slate-950 text-xs font-black tracking-wide uppercase flex items-center gap-1.5 shadow-sm">
                  <Shield className="h-3.5 w-3.5" />
                  Master Super Admin &bull; Platform Owner
                </span>
                <span className="text-xs font-mono font-bold text-emerald-300 bg-white/10 px-2.5 py-1 rounded-full border border-emerald-400/20">
                  Multi-Tenant SaaS Engine
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                Global Creator &amp; Tutor Management Portal
              </h1>
              <p className="text-xs sm:text-sm text-slate-200 max-w-3xl leading-relaxed">
                Manage all registered educators. Turn specific modules and granular sub-features ON/OFF per creator, assign custom plan presets, and simulate any tutor&apos;s live workspace.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Live Simulation Bar */}
      <div className="p-4 rounded-2xl bg-gradient-to-r from-emerald-50 via-teal-50 to-white border-2 border-[#0d5c4d]/30 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-[#0d5c4d] text-white flex items-center justify-center font-bold text-lg shrink-0 shadow-xs">
            👨‍🏫
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] uppercase tracking-wider font-extrabold px-2 py-0.5 rounded bg-[#0d5c4d] text-white">
                Active Tutor Simulator
              </span>
              <span className="text-xs font-mono text-slate-500">[{activeTenant?.code ?? 'NO-TENANT'}]</span>
            </div>
            <p className="text-sm font-black text-[#0d2b26] mt-0.5">
              {activeTenant?.name ?? 'No tenant selected'}{" "}
              <span className="text-xs font-normal text-slate-500">
                &bull; Independent Solo Educator Studio
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-slate-600 hidden sm:inline">Switch Workspace:</span>
          <CustomSelect
            aria-label="Switch Workspace"
            value={activeTenantId}
            onChange={(e) => {
              const t = tenants.find((item) => item.id === e.target.value);
              if (t) handleSimulateTenant(t);
            }}
            className="min-h-[44px] md:min-h-0 p-2 rounded-xl border-2 border-[#0d5c4d] bg-white text-xs font-bold text-[#0d2b26] cursor-pointer focus:outline-hidden"
          >
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} (Tutor)
              </option>
            ))}
          </CustomSelect>
          <button
            type="button"
            onClick={handleReloadTenants}
            disabled={isReloadingTenants}
            className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-2 rounded-xl border border-slate-200 hover:border-[#0d5c4d] bg-white text-slate-700 hover:text-[#0d5c4d] transition-all cursor-pointer flex items-center justify-center shrink-0"
            title="Reload Tenants from Database"
          >
            <RefreshCw className={`h-4 w-4 ${isReloadingTenants ? "animate-spin text-[#0d5c4d]" : ""}`} />
          </button>
        </div>
      </div>

      {/* Global SaaS Platform Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="border-[#e6ece8] bg-white shadow-2xs">
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500 font-semibold">Total Registered Tutors</p>
              <p className="text-2xl font-black text-[#0d2b26] mt-1">{tenants.length} Tutors</p>
              <p className="text-[10px] text-emerald-600 font-bold mt-0.5">{activeTenantsCount} active educator studios</p>
            </div>
            <div className="h-11 w-11 rounded-xl bg-[#ecf8f5] text-[#0d5c4d] flex items-center justify-center">
              <Building2 className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-[#e6ece8] bg-white shadow-2xs">
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500 font-semibold">Monthly SaaS MRR</p>
              <p className="text-2xl font-black text-[#0d5c4d] mt-1">LKR {totalRevenue.toLocaleString()}</p>
              <p className="text-[10px] text-slate-400 font-semibold mt-0.5">Recurring SaaS revenue</p>
            </div>
            <div className="h-11 w-11 rounded-xl bg-[#ecf8f5] text-[#0d5c4d] flex items-center justify-center">
              <DollarSign className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-[#e6ece8] bg-white shadow-2xs">
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500 font-semibold">Total Platform Students</p>
              <p className="text-2xl font-black text-slate-900 mt-1">{totalStudents.toLocaleString()}</p>
              <p className="text-[10px] text-emerald-600 font-bold mt-0.5">Across all client databases</p>
            </div>
            <div className="h-11 w-11 rounded-xl bg-[#fef7e6] text-[#b47a16] flex items-center justify-center">
              <Users className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Tab Navigation */}
      <div className="flex flex-wrap items-center gap-2 p-1.5 rounded-2xl bg-white border border-[#c4e9e0] shadow-xs">
        <button
          onClick={() => handleTabChange("tenants")}
          className={`min-h-[44px] md:min-h-0 flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
            activeTab === "tenants"
              ? "bg-[#0d5c4d] text-white shadow-xs"
              : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
          }`}
        >
          <Building2 className="h-4 w-4" />
          <span>Tutor Directory</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/20 text-white">
            {tenants.length}
          </span>
        </button>

        <button
          onClick={() => handleTabChange("feature_matrix")}
          className={`min-h-[44px] md:min-h-0 flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
            activeTab === "feature_matrix"
              ? "bg-[#0d5c4d] text-white shadow-xs"
              : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
          }`}
        >
          <Sliders className="h-4 w-4" />
          <span>Granular Sub-Feature Matrix</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#fef7e6] text-[#b47a16]">
            {totalSubOptionsCount} Sub-Options
          </span>
        </button>

        <button
          onClick={() => handleTabChange("pricing_plans")}
          className={`min-h-[44px] md:min-h-0 flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
            activeTab === "pricing_plans"
              ? "bg-[#0d5c4d] text-white shadow-xs"
              : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
          }`}
        >
          <CreditCard className="h-4 w-4" />
          <span>SaaS Edition Presets &amp; Pricing</span>
        </button>

        <button
          onClick={() => handleTabChange("payments")}
          className={`min-h-[44px] md:min-h-0 flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
            activeTab === "payments"
              ? "bg-[#0d5c4d] text-white shadow-xs"
              : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
          }`}
        >
          <DollarSign className="h-4 w-4" />
          <span>Tutor Payments &amp; Slips</span>
        </button>
      </div>


{/* TAB 1: CLIENT TENANTS DIRECTORY */}
{activeTab === "tenants" && (
  <div className="space-y-4">
    {/* Active / Archived Sub-Tabs */}
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        onClick={() => setTenantListView("active")}
        className={`rounded-xl px-4 py-2 text-sm font-bold ${
          tenantListView === "active"
            ? "bg-[#0d5c4d] text-white"
            : "bg-white border border-slate-200 text-slate-700"
        }`}
      >
        Active Tenants
      </button>

      <button
        type="button"
        onClick={() => {
          setTenantListView("archived");
          void loadArchivedTenants();
        }}
        className={`rounded-xl px-4 py-2 text-sm font-bold ${
          tenantListView === "archived"
            ? "bg-[#0d5c4d] text-white"
            : "bg-white border border-slate-200 text-slate-700"
        }`}
      >
        Archived Tenants
      </button>
    </div>

    {tenantListView === "active" ? (
      <TenantSchools
        tenants={displayedTenants}
        activeTenantId={activeTenantId}
        onSimulateTenant={handleSimulateTenant}
        onEditTenant={(tenant) => setEditingTenant(tenant)}
        onDeleteTenant={(tenant) => setDeletingTenant(tenant)}
        onConfigureFeatures={(tenantId) => {
          setSelectedTenantForMatrix(tenantId);
          handleTabChange("feature_matrix");
        }}
        searchQuery={tenantSearchQuery}
        onSearchChange={setTenantSearchQuery}
        hasMore={tenantsHasMore}
        isLoadingMore={isLoadingMoreTenants}
        onLoadMore={handleLoadMoreTenants}
      />
    ) : (
      <div className="rounded-2xl border border-[#e6ece8] bg-white p-5 space-y-4">
        <h2 className="text-lg font-bold text-[#0d2b26]">
          Archived Tenants
        </h2>

        {isLoadingArchived ? (
          <p className="text-sm text-slate-500">
            Loading archived tenants...
          </p>
        ) : archivedTenants.length === 0 ? (
          <p className="text-sm text-slate-500">
            No archived tenants found.
          </p>
        ) : (
          archivedTenants.map((tenant) => (
            <div
              key={tenant.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4"
            >
              <div>
                <p className="font-bold text-slate-900">
                  {tenant.name}
                </p>
                <p className="text-xs text-slate-500">
                  {tenant.code}
                </p>
              </div>


<div className="flex items-center gap-3">
  <span className="rounded-lg bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">
    Archived
  </span>

  <button
    type="button"
    onClick={() => void handleRestoreTenant(tenant.id)}
    disabled={isRestoring}
    className="rounded-lg bg-[#0d5c4d] px-4 py-2 text-xs font-bold text-white hover:bg-[#094638] disabled:cursor-not-allowed disabled:opacity-50"
  >
    {isRestoring ? "Restoring..." : "Restore Tenant"}
  </button>
</div>

            </div>
          ))
        )}
      </div>
    )}
  </div>
)}


      {/* TAB 2: GRANULAR SUB-FEATURE MATRIX */}
      {activeTab === "feature_matrix" && (
        <FeatureMatrix
          tenants={tenants}
          matrixTenant={matrixTenant}
          selectedTenantForMatrix={selectedTenantForMatrix}
          onSelectTenantForMatrix={setSelectedTenantForMatrix}
          onApplyPreset={(presetId) => {
  if (!matrixTenant) return;

  const preset = TENANT_PRESETS.find(
    (p) => p.id === presetId
  );

  if (!preset) return;

  void saveTenantFeatures(matrixTenant, preset.features, true);
}}
          onToggleFeature={(key, enabled) => {
  if (!matrixTenant) return;

  void saveTenantFeatures(matrixTenant, {
    [key]: enabled,
  });
}}
          onBatchToggleCategory={handleBatchToggleCategory}
          onBatchToggleSubOptions={handleBatchToggleSubOptions}
        />
      )}

      {/* TAB 3: SAAS EDITIONS & PRICING PLANS */}
      {activeTab === "pricing_plans" && (
        <SaasBilling
          onSelectPlanForOnboard={() => {
            setIsAddModalOpen(true);
          }}
        />
      )}

      {/* TAB 4: TUTOR PAYMENTS & BANK SLIPS */}
      {activeTab === "payments" && (
        <PaymentRequestsView onPaymentProcessed={() => void handleReloadTenants()} />
      )}

      {/* MODALS */}
      <CreateTenantModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onAddTenant={(newTenant) => {
          addTenant(newTenant);
          showToast(`Successfully onboarded "${newTenant.name}"!`);
        }}
      />

      <EditTenantModal
  tenant={editingTenant}
  onClose={() => setEditingTenant(null)}
  onUpdateTenant={async (updated) => {
    try {
     const result = await api.tenants.update(updated.id, {
  name: updated.name.trim(),
  adminName: updated.adminName,
  monthlyFeeLkr: updated.monthlyFeeLkr,
  tagline: updated.tagline ?? "",
  status:
  updated.status === "trial"
    ? "TRIAL"
    : updated.status === "suspended"
      ? "SUSPENDED"
      : updated.status === "inactive"
        ? "INACTIVE"
        : "ACTIVE",
});

      if (!result.success) {
        throw new Error("Failed to update tenant");
      }

      updateTenant(updated);
      setEditingTenant(null);

      showToast(`Updated details for "${updated.name}".`);
    } catch (error) {
      console.error("Tenant update failed:", error);

      const errorMessage = error instanceof Error ? error.message : "Failed to update tenant";
      if (errorMessage.includes("Forbidden") || errorMessage.includes("requires one of [SUPER_ADMIN]")) {
        showToast("Access Denied: Super Admin authentication required to update tenant.");
      } else {
        showToast(errorMessage);
      }
    }
  }}
/>


<DeleteTenantModal
  tenant={deletingTenant}
  isArchiving={isArchiving}
  onClose={() => {
    if (!isArchiving) setDeletingTenant(null);
  }}
  onConfirmDelete={async (id) => {
    if (isArchiving) return;

    setIsArchiving(true);

    try {

await api.tenants.archive(id);

// Update frontend only after backend confirms success
const archivedTenant = tenants.find((tenant) => tenant.id === id);

deleteTenant(id);

if (archivedTenant) {
  setArchivedTenants((prev) => [
    archivedTenant,
    ...prev.filter((tenant) => tenant.id !== id),
  ]);
}

showToast("Tenant archived successfully.");

      setDeletingTenant(null);
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : "Failed to archive tenant"
      );
    } finally {
      setIsArchiving(false);
    }
  }}
/>

    </div>
  );
}
