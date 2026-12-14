import { BusinessSpecialistDrafts } from "./BusinessSpecialistDrafts";
import { refreshCustomerDailyIntelligenceFn } from "@/lib/customer-daily-intelligence.functions";
import { BusinessWelcome } from "./BusinessWelcome";
import { BusinessDailyIntelligence } from "./BusinessDailyIntelligence";
import { useState, type ReactNode } from "react";
import { getBusinessAssistantAccessFn } from "@/lib/business-assistant-access.functions";
import { BusinessAssistantAccessCard } from "./BusinessAssistantAccessCard";
import {
  Activity,
  BriefcaseBusiness,
  LayoutDashboard,
  LoaderCircle,
  Settings2,
  ShieldCheck,
  X,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  createCustomerBusinessGoalFn,
  decideCustomerBusinessApprovalFn,
  getCustomerBusinessWorkspaceFn,
  requestCustomerBusinessConnectionFn,
  saveCustomerBusinessProfileFn,
  sendCustomerBusinessMessageFn,
  updateCustomerBusinessTaskFn,
} from "@/lib/customer-business.functions";
import type {
  BusinessConnectorKey,
  BusinessTab,
  CustomerBusinessGoalInput,
  CustomerBusinessProfileInput,
} from "@/domain/customer-business";
import { BusinessActivityPanel } from "./BusinessActivityPanel";
import { BusinessApprovalsPanel } from "./BusinessApprovalsPanel";
import { BusinessHomePanel } from "./BusinessHomePanel";
import { BusinessProfilePanel } from "./BusinessProfilePanel";
import { BusinessSettingsPanel } from "./BusinessSettingsPanel";

const navigation: { id: BusinessTab; label: string; icon: ReactNode }[] = [
  { id: "home", label: "Home", icon: <LayoutDashboard className="size-4" /> },
  { id: "business", label: "My Business", icon: <BriefcaseBusiness className="size-4" /> },
  { id: "activity", label: "Activity", icon: <Activity className="size-4" /> },
  { id: "approvals", label: "Approvals", icon: <ShieldCheck className="size-4" /> },
  { id: "settings", label: "Settings", icon: <Settings2 className="size-4" /> },
];

export function CustomerBusinessWorkspace({ settings }: { settings: ReactNode }) {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<BusinessTab>("home");
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const workspaceQuery = useQuery({
    queryKey: ["customer-business-os"],
    queryFn: async () => getCustomerBusinessWorkspaceFn({ headers: await getConsoleAuthHeaders() }),
    staleTime: 15_000,
  });
  const assistantAccess = useQuery({
    queryKey: ["business-assistant-access"],
    queryFn: async () => getBusinessAssistantAccessFn({ headers: await getConsoleAuthHeaders() }),
  });
  const canSend =
    assistantAccess.data?.enabled === true && assistantAccess.data.status === "active";
  const refreshWorkspace = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["customer-business-os"] }),
      queryClient.invalidateQueries({ queryKey: ["business-assistant-access"] }),
    ]);
  };

  const sendMutation = useMutation({
    mutationFn: async (value: string) =>
      sendCustomerBusinessMessageFn({
        data: {
          message: value,
          ...(workspaceQuery.data?.conversationId
            ? { conversationId: workspaceQuery.data.conversationId }
            : {}),
        },
        headers: await getConsoleAuthHeaders(),
      }),
    onSuccess: async (result) => {
      setMessage("");
      setNotice(
        result.tasksCreated
          ? `MUSE prepared ${result.tasksCreated} task(s). ${result.approvalsCreated} require a connection or approval.`
          : "MUSE replied using your saved business context.",
      );
      await refreshWorkspace();
    },
    onError: (error) => setNotice(error.message),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ["business-assistant-access"] });
    },
  });

  const profileMutation = useMutation({
    mutationFn: async (input: CustomerBusinessProfileInput) =>
      saveCustomerBusinessProfileFn({ data: input, headers: await getConsoleAuthHeaders() }),
    onSuccess: async () => {
      setNotice("Your business profile and confirmed Company Brain facts have been saved.");
      setActiveTab("home");
      try {
        await refreshCustomerDailyIntelligenceFn({ headers: await getConsoleAuthHeaders() });
      } catch {
        setNotice("Your profile is saved. The first daily review is not available yet.");
      }
      await refreshWorkspace();
      await queryClient.invalidateQueries({ queryKey: ["customer-daily-intelligence"] });
    },
    onError: (error) => setNotice(error.message),
  });
  const goalMutation = useMutation({
    mutationFn: async (input: CustomerBusinessGoalInput) =>
      createCustomerBusinessGoalFn({ data: input, headers: await getConsoleAuthHeaders() }),
    onSuccess: async () => {
      setNotice("Business goal added.");
      await refreshWorkspace();
    },
    onError: (error) => setNotice(error.message),
  });
  const taskMutation = useMutation({
    mutationFn: async (input: {
      taskId: string;
      status: "in_progress" | "completed" | "cancelled";
    }) => updateCustomerBusinessTaskFn({ data: input, headers: await getConsoleAuthHeaders() }),
    onSuccess: refreshWorkspace,
    onError: (error) => setNotice(error.message),
  });
  const approvalMutation = useMutation({
    mutationFn: async (input: { approvalId: string; decision: "approved" | "rejected" }) =>
      decideCustomerBusinessApprovalFn({
        data: { ...input, note: "" },
        headers: await getConsoleAuthHeaders(),
      }),
    onSuccess: async (result) => {
      setNotice(
        result.executionStatus === "awaiting_connector_handler"
          ? "Authorisation recorded. No external action was executed; the verified connector handler is still required."
          : "Approval decision recorded.",
      );
      await refreshWorkspace();
    },
    onError: (error) => setNotice(error.message),
  });
  const connectionMutation = useMutation({
    mutationFn: async (providerKey: BusinessConnectorKey) =>
      requestCustomerBusinessConnectionFn({
        data: { providerKey },
        headers: await getConsoleAuthHeaders(),
      }),
    onSuccess: async () => {
      setNotice(
        "Connection request recorded. Trinity will show the integration as connected only after access is verified.",
      );
      await refreshWorkspace();
    },
    onError: (error) => setNotice(error.message),
  });

  const data = workspaceQuery.data;
  const isBusy =
    sendMutation.isPending ||
    profileMutation.isPending ||
    goalMutation.isPending ||
    taskMutation.isPending ||
    approvalMutation.isPending ||
    connectionMutation.isPending;
  if (workspaceQuery.isPending)
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-5xl items-center justify-center gap-3 px-5 pt-8 text-sm text-muted-foreground">
        <LoaderCircle className="size-5 animate-spin text-primary" />
        Preparing your business workspace…
      </div>
    );
  if (workspaceQuery.isError)
    return (
      <div className="mx-auto max-w-3xl px-5 pt-16">
        <div className="rounded-3xl border border-border bg-card p-8">
          <p className="eyebrow">— Trinity AI</p>
          <h1 className="mt-3 font-display text-4xl">Your workspace is temporarily unavailable.</h1>
          <p role="alert" className="mt-3 text-sm text-muted-foreground">
            {workspaceQuery.error.message}
          </p>
          <button
            type="button"
            onClick={() => void workspaceQuery.refetch()}
            className="mt-6 rounded-full bg-primary px-5 py-2.5 text-xs font-bold uppercase tracking-widest text-primary-foreground"
          >
            Try again
          </button>
        </div>
      </div>
    );
  if (data?.setupRequired)
    return (
      <div className="mx-auto max-w-3xl px-5 pt-36">
        <div className="rounded-3xl border border-primary/30 bg-card p-8">
          <p className="eyebrow">— Business OS setup</p>
          <h1 className="mt-3 font-display text-4xl">One database migration is required.</h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Apply supabase/migrations/20260101000047_customer_business_os.sql in Supabase, then
            refresh. No customer data has been changed.
          </p>
        </div>
      </div>
    );
  if (!data) return null;

  const profile = data.profile;
  if (!profile) {
    return (
      <main className="min-h-screen bg-background px-4 py-12">
        {notice && (
          <p role="status" className="mx-auto mb-4 max-w-5xl text-sm">
            {notice}
          </p>
        )}
        <BusinessWelcome
          saving={profileMutation.isPending}
          onSave={(input) => profileMutation.mutate(input)}
        />
      </main>
    );
  }
  const visibleTab: BusinessTab = activeTab;
  return (
    <main className="min-h-screen bg-background">
      <div className="mx-auto max-w-[1480px] px-4 pb-20 pt-8 md:px-8 md:pt-10">
        <header className="mb-7 flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
          <div>
            <p className="font-display text-2xl font-bold tracking-tight">
              TRINITY <span className="text-primary">AI</span>
            </p>
            <p className="mt-0.5 text-[10px] uppercase tracking-[0.3em] text-muted-foreground">
              Business operating system
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-full border border-border px-3 py-2 text-[10px] uppercase tracking-widest text-muted-foreground">
              <span className="size-2 rounded-full bg-primary" />
              One assistant · coordinated workforce
            </div>
          </div>
        </header>
        <nav
          aria-label="Business workspace"
          className="mb-7 flex gap-1 overflow-x-auto rounded-2xl border border-border bg-card p-1"
        >
          {navigation.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              disabled={!profile && item.id !== "business"}
              aria-current={visibleTab === item.id ? "page" : undefined}
              className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-3 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${visibleTab === item.id ? "bg-primary text-primary-foreground shadow-glow" : "text-muted-foreground hover:bg-background hover:text-foreground"}`}
            >
              {item.icon}
              {item.label}
              {item.id === "approvals" && data.summary.pendingApprovals > 0 && (
                <span className="rounded-full bg-background/20 px-1.5 py-0.5 text-[9px]">
                  {data.summary.pendingApprovals}
                </span>
              )}
            </button>
          ))}
        </nav>
        {notice && (
          <div
            role="status"
            className="mb-5 flex items-start justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm"
          >
            <p>{notice}</p>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="shrink-0 text-muted-foreground hover:text-foreground"
              aria-label="Dismiss notice"
            >
              <X className="size-4" />
            </button>
          </div>
        )}
        {visibleTab === "home" && (
          <div className="mb-6 space-y-4">
            <BusinessDailyIntelligence profile={profile} onNavigate={setActiveTab} />
            <BusinessAssistantAccessCard access={assistantAccess.data} />
          </div>
        )}
        {visibleTab === "home" && (
          <BusinessHomePanel
            profile={profile}
            summary={data.summary}
            messages={data.messages}
            tasks={data.tasks}
            approvals={data.approvals}
            message={message}
            sending={sendMutation.isPending}
            canSend={canSend}
            onMessageChange={setMessage}
            onSend={() => {
              if (canSend && message.trim() && !sendMutation.isPending)
                sendMutation.mutate(message.trim());
            }}
            onQuickPrompt={(prompt) => {
              if (canSend && !sendMutation.isPending) sendMutation.mutate(prompt);
              else setMessage(prompt);
            }}
            onNavigate={setActiveTab}
            onTaskStatusChange={(taskId, status) => taskMutation.mutate({ taskId, status })}
          />
        )}
        {visibleTab === "home" && (
          <div className="mt-6">
            <BusinessSpecialistDrafts tasks={data.tasks} profileId={profile.id} canSend={canSend} />
          </div>
        )}
        {visibleTab === "business" && (
          <BusinessProfilePanel
            profile={profile}
            goals={data.goals}
            saving={profileMutation.isPending}
            creatingGoal={goalMutation.isPending}
            onSave={(input) => profileMutation.mutate(input)}
            onCreateGoal={(input) => goalMutation.mutate(input)}
          />
        )}
        {visibleTab === "activity" && <BusinessActivityPanel activity={data.activity} />}
        {visibleTab === "approvals" && (
          <BusinessApprovalsPanel
            approvals={data.approvals}
            connections={data.connections}
            onDecision={(approvalId, decision) => approvalMutation.mutate({ approvalId, decision })}
            onRequestConnection={(providerKey) => connectionMutation.mutate(providerKey)}
          />
        )}
        {visibleTab === "settings" && (
          <BusinessSettingsPanel
            connections={data.connections}
            onRequestConnection={(providerKey) => connectionMutation.mutate(providerKey)}
            legacySettings={settings}
          />
        )}
        {isBusy && (
          <span className="sr-only" role="status">
            Saving your changes…
          </span>
        )}
      </div>
    </main>
  );
}
