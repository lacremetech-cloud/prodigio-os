import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { contactName } from "../format";
import { contactsFictifs } from "@/modules/crm/demonstration";
import { modeDemonstrationActif } from "@/modules/crm/demonstration.server";
import type { Lead, LeadAssignee, LeadNextTask } from "../leads";
import type {
  ActivityRow,
  AuditEventRow,
  ContactRow,
  FunnelSubmissionRow,
  OpportunityAssignmentRow,
  OpportunityContactRow,
  OpportunityRow,
  TaskRow,
} from "@/lib/supabase/types";

/**
 * Couche d'accès en LECTURE du CRM. Toutes les requêtes passent par le client
 * serveur (JWT de l'utilisateur) : la RLS PostgreSQL applique les permissions.
 * On NE duplique PAS les données : on lit contacts / opportunities /
 * funnel_submissions / opportunity_contacts et les tables CRM, puis on assemble
 * l'agrégat « Lead » en mémoire (volumétrie faible).
 */

/* `MemberInfo` et `memberDisplayName` vivent desormais dans `noms.ts` : du
   calcul pur, qu'on ne pouvait pas tester tant qu'il etait enferme ici derriere
   « server-only ». Re-exportes pour que les appelants ne changent pas. */
export { memberDisplayName, type MemberInfo } from "./noms";
import { memberDisplayName, type MemberInfo } from "./noms";

export async function getMembersMap(): Promise<Map<string, MemberInfo>> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("crm_list_members_v2");
  const map = new Map<string, MemberInfo>();
  if (Array.isArray(data)) {
    for (const m of data) {
      map.set(m.user_id, {
        email: m.email ?? null,
        role: m.role,
        displayName: m.display_name ?? null,
        status: m.status ?? "actif",
      });
    }
  }
  return map;
}

interface LeadBundle {
  leads: Lead[];
  contactedOpportunityIds: Set<string>;
  members: Map<string, MemberInfo>;
}

/**
 * Charge tous les leads visibles (agrégat opportunité + contact principal +
 * affectations + prochaine action + soumission) et l'ensemble des opportunités
 * ayant eu un « contact établi » (pour le taux de contact).
 */
export async function loadLeadBundle(): Promise<LeadBundle> {
  const supabase = await createSupabaseServerClient();

  const [
    { data: opportunities },
    { data: oppContacts },
    { data: contacts },
    { data: submissions },
    { data: assignments },
    { data: openTasks },
    { data: activities },
    members,
  ] = await Promise.all([
    supabase
      .from("opportunities")
      .select("*")
      .order("created_at", { ascending: false }),
    supabase.from("opportunity_contacts").select("*"),
    supabase.from("contacts").select("*"),
    supabase.from("funnel_submissions").select("*"),
    supabase.from("opportunity_assignments").select("*"),
    // Tâches et activités DE MANDAT uniquement : ces tables sont partagées avec
    // le CRM Acquéreurs, dont les lignes portent `buyer_profile_id` et un
    // `opportunity_id` nul. On les exclut explicitement côté requête.
    supabase
      .from("tasks")
      .select("*")
      .eq("status", "a_faire")
      .not("opportunity_id", "is", null),
    supabase
      .from("activities")
      .select("id, opportunity_id, occurred_at, type, outcome")
      .not("opportunity_id", "is", null)
      .order("occurred_at", { ascending: false }),
    getMembersMap(),
  ]);

  /* Substitution a la source : voir modules/crm/demonstration.ts. */
  const enDemonstration = await modeDemonstrationActif();
  const contactById = new Map<string, ContactRow>();
  for (const c of contactsFictifs((contacts ?? []) as ContactRow[], enDemonstration)) {
    contactById.set(c.id, c);
  }

  // Contact principal par opportunité (à défaut, le premier trouvé).
  const primaryContactByOpp = new Map<string, ContactRow>();
  for (const oc of (oppContacts ?? []) as OpportunityContactRow[]) {
    const contact = contactById.get(oc.contact_id);
    if (!contact) continue;
    if (oc.is_primary || !primaryContactByOpp.has(oc.opportunity_id)) {
      primaryContactByOpp.set(oc.opportunity_id, contact);
    }
  }

  const submissionByOpp = new Map<string, FunnelSubmissionRow>();
  for (const s of (submissions ?? []) as FunnelSubmissionRow[]) {
    if (!s.opportunity_id) continue;
    const prev = submissionByOpp.get(s.opportunity_id);
    if (!prev || s.created_at > prev.created_at) {
      submissionByOpp.set(s.opportunity_id, s);
    }
  }

  const assignmentsByOpp = new Map<string, LeadAssignee[]>();
  for (const a of (assignments ?? []) as OpportunityAssignmentRow[]) {
    const list = assignmentsByOpp.get(a.opportunity_id) ?? [];
    list.push({
      userId: a.user_id,
      responsibility: a.responsibility,
      name: memberDisplayName(a.user_id, members),
    });
    assignmentsByOpp.set(a.opportunity_id, list);
  }

  // Prochaine action = tâche ouverte à l'échéance la plus proche.
  const nextTaskByOpp = new Map<string, LeadNextTask>();
  for (const t of (openTasks ?? []) as TaskRow[]) {
    // Filet : une tâche de dossier acquéreur n'appartient pas à un lead Mandats.
    if (!t.opportunity_id) continue;
    const current = nextTaskByOpp.get(t.opportunity_id);
    const candidate: LeadNextTask = {
      id: t.id,
      title: t.title,
      kind: t.kind,
      dueAt: t.due_at,
    };
    if (!current) {
      nextTaskByOpp.set(t.opportunity_id, candidate);
    } else if (t.due_at && (!current.dueAt || t.due_at < current.dueAt)) {
      nextTaskByOpp.set(t.opportunity_id, candidate);
    }
  }

  const lastActivityByOpp = new Map<string, string>();
  const contactedOpportunityIds = new Set<string>();
  for (const a of (activities ?? []) as Pick<
    ActivityRow,
    "id" | "opportunity_id" | "occurred_at" | "type" | "outcome"
  >[]) {
    if (!a.opportunity_id) continue;
    if (!lastActivityByOpp.has(a.opportunity_id)) {
      lastActivityByOpp.set(a.opportunity_id, a.occurred_at);
    }
    if (a.outcome === "contact_etabli" || a.type === "rendez_vous") {
      contactedOpportunityIds.add(a.opportunity_id);
    }
  }

  const leads: Lead[] = ((opportunities ?? []) as OpportunityRow[]).map((o) => {
    const contact = primaryContactByOpp.get(o.id) ?? null;
    const submission = submissionByOpp.get(o.id) ?? null;
    return {
      opportunityId: o.id,
      createdAt: o.created_at,
      stage: o.pipeline_stage,
      segment: o.segment,
      processingStatus: o.processing_status,
      outcome: o.outcome,
      eligibilityDecision: o.eligibility_decision ?? null,
      propertyType: o.property_type,
      city: o.location_city,
      postalCode: o.location_postal_code,
      valueBand: o.estimated_value_band,
      saleHorizon: o.sale_horizon,
      mandateSituation: o.mandate_situation,
      compatibilityScore: o.compatibility_score,
      maturityScore: o.maturity_score,
      recommendedPriority: o.recommended_priority,
      publicAppreciation: submission?.public_appreciation ?? null,
      contactId: contact?.id ?? null,
      contactFirstName: contact?.first_name ?? null,
      contactLastName: contact?.last_name ?? null,
      contactEmail: contact?.email ?? null,
      contactPhone: contact?.phone ?? null,
      contactPreference: contact?.preferred_channel ?? null,
      recallPreference: submission?.contact_recall_preference ?? null,
      assignees: assignmentsByOpp.get(o.id) ?? [],
      nextTask: nextTaskByOpp.get(o.id) ?? null,
      lastActivityAt: lastActivityByOpp.get(o.id) ?? null,
    };
  });

  return { leads, contactedOpportunityIds, members };
}

// --- Détail d'un dossier -----------------------------------------------------

export interface LeadDetailContact {
  id: string;
  role: string;
  isPrimary: boolean;
  kind: string;
  name: string;
  email: string | null;
  phone: string | null;
  preferredChannel: string | null;
}

export interface LeadDetail {
  opportunity: OpportunityRow;
  contacts: LeadDetailContact[];
  submission: FunnelSubmissionRow | null;
  activities: ActivityRow[];
  tasks: TaskRow[];
  auditEvents: AuditEventRow[];
  assignees: LeadAssignee[];
  members: Map<string, MemberInfo>;
}

export async function getLeadDetail(
  opportunityId: string,
): Promise<LeadDetail | null> {
  const supabase = await createSupabaseServerClient();

  const { data: opportunity } = await supabase
    .from("opportunities")
    .select("*")
    .eq("id", opportunityId)
    .maybeSingle();

  if (!opportunity) return null;

  const [
    { data: oppContacts },
    { data: contacts },
    { data: submission },
    { data: activities },
    { data: tasks },
    { data: auditEvents },
    { data: assignments },
    members,
  ] = await Promise.all([
    supabase
      .from("opportunity_contacts")
      .select("*")
      .eq("opportunity_id", opportunityId),
    supabase.from("contacts").select("*"),
    supabase
      .from("funnel_submissions")
      .select("*")
      .eq("opportunity_id", opportunityId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("activities")
      .select("*")
      .eq("opportunity_id", opportunityId)
      .order("occurred_at", { ascending: false }),
    supabase
      .from("tasks")
      .select("*")
      .eq("opportunity_id", opportunityId)
      .order("due_at", { ascending: true }),
    supabase
      .from("audit_events")
      .select("*")
      .eq("entity_type", "opportunity")
      .eq("entity_id", opportunityId)
      .order("created_at", { ascending: false }),
    supabase
      .from("opportunity_assignments")
      .select("*")
      .eq("opportunity_id", opportunityId),
    getMembersMap(),
  ]);

  /* Substitution a la source : voir modules/crm/demonstration.ts. */
  const enDemonstration = await modeDemonstrationActif();
  const contactById = new Map<string, ContactRow>();
  for (const c of contactsFictifs((contacts ?? []) as ContactRow[], enDemonstration)) {
    contactById.set(c.id, c);
  }

  const detailContacts: LeadDetailContact[] = (
    (oppContacts ?? []) as OpportunityContactRow[]
  )
    .flatMap((oc): LeadDetailContact[] => {
      const c = contactById.get(oc.contact_id);
      if (!c) return [];
      return [
        {
          id: c.id,
          role: oc.role,
          isPrimary: oc.is_primary,
          kind: c.kind,
          name: c.company_name ?? contactName(c.first_name, c.last_name),
          email: c.email,
          phone: c.phone,
          preferredChannel: c.preferred_channel,
        },
      ];
    })
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));

  const assignees: LeadAssignee[] = (
    (assignments ?? []) as OpportunityAssignmentRow[]
  ).map((a) => ({
    userId: a.user_id,
    responsibility: a.responsibility,
    name: memberDisplayName(a.user_id, members),
  }));

  return {
    opportunity: opportunity as OpportunityRow,
    contacts: detailContacts,
    submission: (submission as FunnelSubmissionRow | null) ?? null,
    activities: (activities ?? []) as ActivityRow[],
    tasks: (tasks ?? []) as TaskRow[],
    auditEvents: (auditEvents ?? []) as AuditEventRow[],
    assignees,
    members,
  };
}

/** Tâches ouvertes, avec le contexte minimal de leur opportunité (pour /crm/taches). */
/**
 * Tâche ouverte avec son contexte. La table `tasks` est PARTAGÉE entre le CRM
 * Mandats et le CRM Acquéreurs (aucune table en double) : `kind` indique à quel
 * dossier la tâche appartient, et `href` pointe vers la bonne fiche.
 */
export interface TaskWithContext {
  task: TaskRow;
  kind: "mandat" | "acquereur";
  /** Lien vers la fiche du dossier concerné. */
  href: string;
  contactLabel: string;
  city: string | null;
  opportunityId: string | null;
  buyerProfileId: string | null;
}

export async function listOpenTasks(): Promise<TaskWithContext[]> {
  const { leads } = await loadLeadBundle();
  const supabase = await createSupabaseServerClient();
  const { data: tasks } = await supabase
    .from("tasks")
    .select("*")
    .in("status", ["a_faire"])
    .order("due_at", { ascending: true });

  const rows = (tasks ?? []) as TaskRow[];

  // Contexte des tâches de dossier acquéreur (une seule passe, si nécessaire).
  const buyerIds = [
    ...new Set(rows.map((t) => t.buyer_profile_id).filter((v): v is string => Boolean(v))),
  ];
  const buyerLabel = new Map<string, string>();
  if (buyerIds.length > 0) {
    const { data: profiles } = await supabase
      .from("buyer_profiles")
      .select("id, contact_id")
      .in("id", buyerIds);
    const profileRows = (profiles ?? []) as { id: string; contact_id: string }[];
    const contactIds = [...new Set(profileRows.map((p) => p.contact_id))];
    const { data: contacts } = contactIds.length
      ? await supabase.from("contacts").select("id, first_name, last_name").in("id", contactIds)
      : { data: [] };
    const enDemoNoms = await modeDemonstrationActif();
    const contactById = new Map(
      contactsFictifs(
        (contacts ?? []) as { id: string; first_name: string | null; last_name: string | null }[],
        enDemoNoms,
      ).map((c) => [c.id, c]),
    );
    for (const p of profileRows) {
      const c = contactById.get(p.contact_id);
      buyerLabel.set(p.id, contactName(c?.first_name ?? null, c?.last_name ?? null));
    }
  }

  const leadByOpp = new Map(leads.map((l) => [l.opportunityId, l]));

  return rows.flatMap((task): TaskWithContext[] => {
    if (task.buyer_profile_id) {
      return [
        {
          task,
          kind: "acquereur",
          href: `/crm/acquereurs/${task.buyer_profile_id}`,
          contactLabel: buyerLabel.get(task.buyer_profile_id) ?? "Dossier acquéreur",
          city: null,
          opportunityId: null,
          buyerProfileId: task.buyer_profile_id,
        },
      ];
    }
    if (!task.opportunity_id) return []; // contrainte en base : ne peut pas arriver
    const lead = leadByOpp.get(task.opportunity_id);
    return [
      {
        task,
        kind: "mandat",
        href: `/crm/mandats/${task.opportunity_id}`,
        contactLabel: lead
          ? contactName(lead.contactFirstName, lead.contactLastName)
          : "Dossier",
        city: lead?.city ?? null,
        opportunityId: task.opportunity_id,
        buyerProfileId: null,
      },
    ];
  });
}
