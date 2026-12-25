// apps/backoffice/src/features/controls/controlsContract.ts
//
// ADR-060 — contrat de la page Contrôles du propriétaire.
//
// Les RPC `controls_register_v1` / `controls_weekly_v1` rendent du `Json` dans les
// types générés : la forme est donc vérifiée ici, champ par champ, au lieu d'un
// cast aveugle. Une alerte mal formée est écartée (et comptée) plutôt que de
// faire tomber toute la page : une page de contrôle qui s'éteint sur une seule
// ligne inattendue ne contrôle plus rien.

import type { ReactNode } from 'react';

export const CONTROL_CODES = [
  'R03', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
] as const;
export type ControlCode = (typeof CONTROL_CODES)[number];

/** Libellés anglais des contrôles (l'interface parle anglais). */
export const CONTROL_LABELS: Readonly<Record<ControlCode, string>> = {
  R03: 'Sales & Settlements',
  Q2: 'Waste',
  Q3: 'Register transactions',
  Q4: 'Register closing',
  Q5: 'Suspicious behaviour',
  Q6: 'B2B deliveries',
  Q7: 'Bank',
  Q8: 'Cash and safe',
  H1: 'Purchasing vs need',
  H2: 'Purchase prices',
  H3: 'Stock counts',
  H4: 'Margins',
  H5: 'Accounting',
  H6: 'Staff trends',
};

export const SEVERITIES = ['red', 'orange', 'info'] as const;
export type Severity = (typeof SEVERITIES)[number];

export interface FindingExplanation {
  id: string;
  note: string;
  permanent: boolean;
  businessDay?: string;
  by: string | null;
  at: string;
}

export interface Finding {
  day?: string;
  proofView?: ReactNode;
  registerDay?: string;
  event?: string;
  status?: string;
  alias?: string;
  notes?: FindingExplanation[];
  discrepancy?: boolean;
  ctl: ControlCode;
  sev: Severity;
  kind: string;
  subject: string;
  detail: string;
  amount: number | null;
  key: string;
  explanation: FindingExplanation | null;
}

export interface ControlsResult {
  /** Jour contrôlé (Daily) ou dernier jour de la période (Weekly). */
  day: string;
  periodStart: string | null;
  periodEnd: string | null;
  findings: Finding[];
  /** Lignes écartées parce que leur forme ne correspond pas au contrat. */
  rejected: number;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}

function parseExplanation(v: unknown): FindingExplanation | null | undefined {
  if (v === null || v === undefined) return null;
  if (!isRecord(v)) return undefined;
  const id = str(v.id);
  const note = str(v.note);
  const at = str(v.at);
  if (id === null || note === null || at === null || typeof v.permanent !== 'boolean') return undefined;
  const by = v.by === null || v.by === undefined ? null : str(v.by);
  return { id, note, permanent: v.permanent, by, at,
    ...(typeof v.businessDay === 'string' && isIsoDay(v.businessDay) ? { businessDay: v.businessDay } : {}) };
}

/** Rétrécit une alerte ; `null` si la forme ne correspond pas. */
export function parseFinding(v: unknown): Finding | null {
  if (!isRecord(v)) return null;
  const ctl = str(v.ctl);
  const sev = str(v.sev);
  const key = str(v.key);
  if (ctl === null || !(CONTROL_CODES as readonly string[]).includes(ctl)) return null;
  if (sev === null || !(SEVERITIES as readonly string[]).includes(sev)) return null;
  if (key === null || key === '') return null;
  let amount: number | null = null;
  if (v.amount !== null && v.amount !== undefined) {
    const n = typeof v.amount === 'number' ? v.amount : typeof v.amount === 'string' ? Number(v.amount) : NaN;
    if (!Number.isFinite(n)) return null;
    amount = n;
  }
  const explanation = parseExplanation(v.explanation);
  if (explanation === undefined) return null;
  const notes = Array.isArray(v.notes) ? v.notes.map(parseExplanation)
    .filter((note): note is FindingExplanation => !!note) : [];
  if (ctl === 'Q3' && v.registerDay !== undefined && (
    typeof v.registerDay !== 'string' || !isIsoDay(v.registerDay)
    || typeof v.alias !== 'string' || !/^Event-[0-9a-f]{16}$/.test(v.alias)
    || !['Full void','Partial refund','Unpaid cancellation','Cancelled tablet order','Unresolved reversal'].includes(str(v.event) ?? '')
    || !['Evidence matched','Missing evidence','Confirmed discrepancy','Review required','Operational cancellation'].includes(str(v.status) ?? '')
    || (v.notes != null && (!Array.isArray(v.notes) || notes.length !== v.notes.length))
  )) return null;
  return {
    ctl: ctl as ControlCode,
    sev: sev as Severity,
    kind: str(v.kind) ?? '',
    subject: str(v.subject) ?? '',
    detail: str(v.detail) ?? '',
    amount,
    key,
    explanation,
    ...(ctl === 'Q3' && typeof v.registerDay === 'string' && isIsoDay(v.registerDay)
      ? { registerDay: v.registerDay, discrepancy: v.status === 'Confirmed discrepancy',
        notes, alias: String(v.alias), event: String(v.event), status: String(v.status) } : {}),
  };
}

function parseFindings(v: unknown): { findings: Finding[]; rejected: number } {
  if (!Array.isArray(v)) return { findings: [], rejected: 0 };
  const findings: Finding[] = [];
  let rejected = 0;
  for (const raw of v) {
    const f = parseFinding(raw);
    if (f === null) rejected += 1;
    else findings.push(f);
  }
  return { findings, rejected };
}

/** Payload de `controls_register_v1`. Lève si l'enveloppe elle-même est invalide. */
export function parseDailyPayload(v: unknown): ControlsResult {
  if (!isRecord(v)) throw new Error('Unexpected response from the daily controls.');
  const day = str(v.day);
  if (day === null || !ISO_DAY.test(day)) throw new Error('Unexpected response from the daily controls.');
  const parsed = parseFindings(v.findings);
  if (parsed.findings.some(f => f.registerDay && f.registerDay !== day)) throw new Error('Unavailable');
  return { day, periodStart: null, periodEnd: null, ...parsed };
}

/** Payload de `controls_weekly_v1`. Lève si l'enveloppe elle-même est invalide. */
export function parseWeeklyPayload(v: unknown): ControlsResult {
  if (!isRecord(v)) throw new Error('Unexpected response from the weekly controls.');
  const start = str(v.period_start);
  const end = str(v.period_end);
  if (start === null || end === null || !ISO_DAY.test(start) || !ISO_DAY.test(end)) {
    throw new Error('Unexpected response from the weekly controls.');
  }
  return { day: end, periodStart: start, periodEnd: end, ...parseFindings(v.findings) };
}

// ── Sections ────────────────────────────────────────────────────────────────

export type SectionId = 'review' | 'watch' | 'owner' | 'explained';

export const SECTION_TITLES: Readonly<Record<SectionId, string>> = {
  review: 'Review today',
  watch: 'Watch',
  owner: 'Owner actions',
  explained: 'Already explained',
};

export const SECTION_ORDER: readonly SectionId[] = ['review', 'watch', 'owner', 'explained'];

export interface ControlGroup {
  ctl: ControlCode;
  label: string;
  findings: Finding[];
}

export interface FindingSection {
  id: SectionId;
  title: string;
  count: number;
  groups: ControlGroup[];
}

function sectionOf(f: Finding): SectionId {
  if (f.ctl === 'Q3' && f.discrepancy) return 'review';
  if (f.explanation !== null || (f.ctl === 'R03' && f.kind === 'R03-A')) return 'explained';
  if (f.sev === 'red') return 'review';
  if (f.sev === 'orange') return 'watch';
  return 'owner';
}

/**
 * Range les alertes en sections (ordre fixe), puis par contrôle dans l'ordre
 * d'arrivée — la base les a déjà triées (sévérité, contrôle, montant). Les
 * sections vides sont omises.
 */
export function buildSections(findings: readonly Finding[]): FindingSection[] {
  const bySection = new Map<SectionId, Finding[]>();
  for (const f of findings) {
    const id = sectionOf(f);
    const list = bySection.get(id) ?? [];
    list.push(f);
    bySection.set(id, list);
  }
  return SECTION_ORDER.flatMap((id) => {
    const list = bySection.get(id);
    if (list === undefined || list.length === 0) return [];
    const groups: ControlGroup[] = [];
    for (const f of list) {
      let g = groups.find((x) => x.ctl === f.ctl);
      if (g === undefined) {
        g = { ctl: f.ctl, label: CONTROL_LABELS[f.ctl], findings: [] };
        groups.push(g);
      }
      g.findings.push(f);
    }
    return [{ id, title: SECTION_TITLES[id], count: list.length, groups }];
  });
}

// ── Dates ───────────────────────────────────────────────────────────────────

/**
 * Décale un jour ISO de `delta` jours. Arithmétique de CALENDRIER pure, en UTC
 * pour ne pas réintroduire le fuseau du navigateur : la base du calcul
 * (« aujourd'hui métier ») vient de `todayIsoDate`, en Asia/Makassar.
 */
export function shiftIsoDay(iso: string, delta: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function isIsoDay(v: string | null | undefined): v is string {
  if (v === null || v === undefined || !ISO_DAY.test(v)) return false;
  return !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime());
}

// ── Erreurs ─────────────────────────────────────────────────────────────────

/** Traduit les erreurs des RPC de contrôle en phrase anglaise lisible. */
export function controlsErrorText(
  err: unknown,
  fallback = 'The controls could not be updated. Try again.',
): string {
  let raw = '';
  if (typeof err === 'string') raw = err;
  else if (typeof err === 'object' && err !== null) {
    // Une PostgrestError est un objet nu (pas une `Error`) : on lit ses champs texte.
    const o = err as { message?: unknown; code?: unknown };
    raw = `${typeof o.message === 'string' ? o.message : ''} ${typeof o.code === 'string' ? o.code : ''}`;
  }
  if (raw.includes('super_admin_only')) return 'Only the owner can use the controls page.';
  if (raw.includes('unauthenticated')) return 'Your session has expired. Sign in again.';
  if (raw.includes('note_required')) return 'Write a note before saving.';
  if (raw.includes('note_too_long')) return 'The note is limited to 500 characters.';
  if (raw.includes('key_required')) return 'This alert cannot be explained: its reference is missing.';
  if (raw.includes('explanation_not_found')) return 'This note was already removed. Refresh the page.';
  return fallback;
}
