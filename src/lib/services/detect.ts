import { CREDENTIAL_NAMES, type CredentialName } from "@/lib/n8n-catalog/allowlist";
import { MAX_SIGNALS, signalSchema, type Signal } from "@/schemas/analysis";
import type { DetectedService, ServiceProvider } from "@/schemas/services";

/**
 * `detectServices(signals)` (docs/contract.md section 11 "Phase 3d" G1,
 * D-93): which of the 10 catalog credentials the app already uses, derived
 * from the stored signal list. Only `messaging` (library), `env_var` (name)
 * and `dependency` (package name) signals are read; every other kind is
 * ignored. Pure, deterministic and runtime-neutral. Signals hold names only,
 * never values, so the evidence is names only.
 */

export const MAX_EVIDENCE = 5;

/** Postgres packages (G1 table). */
export const POSTGRES_PACKAGES = ["pg", "postgres", "@neondatabase/serverless", "@vercel/postgres"] as const;
/** Non-Postgres database packages: a `DATABASE_URL` with only these is not Postgres. */
export const NON_POSTGRES_DB_PACKAGES = ["mysql2", "mysql", "mongodb", "mongoose", "sqlite3", "better-sqlite3"] as const;

type Kind = "messaging" | "env_var" | "dependency";

interface Rule {
  kinds: readonly Kind[];
  /** Exact labels, or an anchored, case-sensitive pattern. */
  match: readonly string[] | RegExp;
  pasteReady: boolean;
  provider?: ServiceProvider;
}

const MD: readonly Kind[] = ["messaging", "dependency"];
const M: readonly Kind[] = ["messaging"];
const D: readonly Kind[] = ["dependency"];
const E: readonly Kind[] = ["env_var"];

/** Rows of the G1 table, except the Postgres rules that depend on other signals. */
const RULES: Readonly<Record<CredentialName, readonly Rule[]>> = {
  SMTP: [
    { kinds: MD, match: ["resend"], pasteReady: true, provider: "resend" },
    { kinds: E, match: /^RESEND_[A-Z0-9_]*$/, pasteReady: true, provider: "resend" },
    { kinds: MD, match: ["@sendgrid/mail"], pasteReady: true, provider: "sendgrid" },
    { kinds: E, match: /^SENDGRID_[A-Z0-9_]*$/, pasteReady: true, provider: "sendgrid" },
    { kinds: MD, match: ["postmark"], pasteReady: true, provider: "postmark" },
    { kinds: E, match: /^POSTMARK_[A-Z0-9_]*$/, pasteReady: true, provider: "postmark" },
    { kinds: M, match: ["nodemailer", "smtplib"], pasteReady: true },
    { kinds: D, match: ["nodemailer"], pasteReady: true },
    { kinds: E, match: /^(SMTP|MAIL|EMAIL)_(HOST|SERVER|PORT|USER|USERNAME|PASS|PASSWORD)$/, pasteReady: true },
  ],
  Slack: [
    { kinds: MD, match: ["@slack/web-api", "@slack/bolt"], pasteReady: true },
    { kinds: M, match: ["slack_sdk"], pasteReady: true },
    { kinds: E, match: /^SLACK_[A-Z0-9_]*TOKEN[A-Z0-9_]*$/, pasteReady: true },
    { kinds: E, match: /^SLACK_WEBHOOK[A-Z0-9_]*$/, pasteReady: false },
  ],
  Discord: [
    { kinds: E, match: /^DISCORD_WEBHOOK[A-Z0-9_]*$/, pasteReady: true },
    { kinds: MD, match: ["discord.js"], pasteReady: false },
    { kinds: E, match: /^DISCORD_[A-Z0-9_]*TOKEN[A-Z0-9_]*$/, pasteReady: false },
  ],
  Telegram: [
    { kinds: MD, match: ["telegraf", "node-telegram-bot-api"], pasteReady: true },
    { kinds: E, match: /^TELEGRAM_[A-Z0-9_]*TOKEN[A-Z0-9_]*$/, pasteReady: true },
  ],
  Google: [
    { kinds: D, match: ["googleapis", "@googleapis/sheets", "@googleapis/gmail", "google-spreadsheet"], pasteReady: false },
    { kinds: E, match: /^(GOOGLE|GMAIL)_[A-Z0-9_]*$/, pasteReady: false },
  ],
  Notion: [
    { kinds: D, match: ["@notionhq/client"], pasteReady: true },
    { kinds: E, match: /^NOTION_[A-Z0-9_]*$/, pasteReady: true },
  ],
  Airtable: [
    { kinds: D, match: ["airtable"], pasteReady: true },
    { kinds: E, match: /^AIRTABLE_[A-Z0-9_]*$/, pasteReady: true },
  ],
  GitHub: [
    { kinds: D, match: ["@octokit/rest", "@octokit/core", "octokit"], pasteReady: true },
    { kinds: E, match: /^(GITHUB|GH)_[A-Z0-9_]*TOKEN$/, pasteReady: true },
  ],
  Postgres: [
    { kinds: D, match: POSTGRES_PACKAGES, pasteReady: true },
    { kinds: E, match: /^(POSTGRES|PG)[A-Z0-9_]*$/, pasteReady: true },
  ],
  Supabase: [
    { kinds: D, match: ["@supabase/supabase-js", "@supabase/ssr"], pasteReady: true },
    {
      kinds: E,
      match: /^(NEXT_PUBLIC_|VITE_|PUBLIC_|EXPO_PUBLIC_)?SUPABASE_(URL|ANON_KEY|SERVICE_ROLE_KEY|KEY)$/,
      pasteReady: true,
    },
  ],
};

/** Every package name the `dependency` extractor keeps (G2): the G1 table plus the six non-Postgres databases. */
export const SERVICE_PACKAGES: readonly string[] = (() => {
  const names: string[] = [];
  for (const credential of CREDENTIAL_NAMES) {
    for (const rule of RULES[credential]) {
      if (!rule.kinds.includes("dependency") || rule.match instanceof RegExp) continue;
      for (const name of rule.match) if (!names.includes(name)) names.push(name);
    }
  }
  for (const name of NON_POSTGRES_DB_PACKAGES) if (!names.includes(name)) names.push(name);
  return names;
})();

const SERVICE_PACKAGE_SET: ReadonlySet<string> = new Set(SERVICE_PACKAGES);

export function isServicePackage(name: string): boolean {
  return SERVICE_PACKAGE_SET.has(name);
}

const PROVIDER_ORDER: readonly ServiceProvider[] = ["resend", "sendgrid", "postmark"];

function isReadKind(kind: Signal["kind"]): kind is Kind {
  return kind === "messaging" || kind === "env_var" || kind === "dependency";
}

function ruleMatches(rule: Rule, signal: Signal & { kind: Kind }): boolean {
  if (!rule.kinds.includes(signal.kind)) return false;
  return rule.match instanceof RegExp ? rule.match.test(signal.label) : rule.match.includes(signal.label);
}

interface Hits {
  evidence: string[];
  pasteReady: boolean;
  providers: Set<ServiceProvider>;
}

function addEvidence(hits: Hits, label: string): void {
  if (hits.evidence.length < MAX_EVIDENCE && !hits.evidence.includes(label)) hits.evidence.push(label);
}

export function detectServices(signals: readonly Signal[]): DetectedService[] {
  const hits = new Map<CredentialName, Hits>();
  const hit = (credential: CredentialName): Hits => {
    let entry = hits.get(credential);
    if (entry === undefined) {
      entry = { evidence: [], pasteReady: false, providers: new Set() };
      hits.set(credential, entry);
    }
    return entry;
  };

  const dependencies = new Set(signals.filter((s) => s.kind === "dependency").map((s) => s.label));
  const hasPostgresPackage = POSTGRES_PACKAGES.some((name) => dependencies.has(name));
  const hasOtherDbPackage = NON_POSTGRES_DB_PACKAGES.some((name) => dependencies.has(name));
  const databaseUrlIsPostgres = !(hasOtherDbPackage && !hasPostgresPackage);

  for (const signal of signals) {
    if (!isReadKind(signal.kind)) continue;
    const typed = signal as Signal & { kind: Kind };
    for (const credential of CREDENTIAL_NAMES) {
      for (const rule of RULES[credential]) {
        if (!ruleMatches(rule, typed)) continue;
        const entry = hit(credential);
        addEvidence(entry, signal.label);
        if (rule.pasteReady) entry.pasteReady = true;
        if (rule.provider !== undefined) entry.providers.add(rule.provider);
      }
    }
    if (typed.kind === "env_var" && signal.label === "DATABASE_URL" && databaseUrlIsPostgres) {
      const entry = hit("Postgres");
      addEvidence(entry, signal.label);
      entry.pasteReady = true;
    }
  }

  // Supabase is Postgres (G1).
  const supabase = hits.get("Supabase");
  if (supabase !== undefined) {
    const own = hits.get("Postgres");
    if (own === undefined) {
      hits.set("Postgres", {
        evidence: [...supabase.evidence],
        pasteReady: true,
        providers: new Set<ServiceProvider>(["supabase"]),
      });
    } else {
      own.pasteReady = true;
    }
  }

  const out: DetectedService[] = [];
  for (const credential of CREDENTIAL_NAMES) {
    const entry = hits.get(credential);
    if (entry === undefined || entry.evidence.length === 0) continue;
    let provider: ServiceProvider | null = null;
    if (credential === "SMTP") provider = PROVIDER_ORDER.find((p) => entry.providers.has(p)) ?? null;
    else if (credential === "Postgres") provider = entry.providers.has("supabase") ? "supabase" : null;
    out.push({ credential, provider, pasteReady: entry.pasteReady, evidence: entry.evidence });
  }
  return out;
}

/** Stored `analyses.signals` (raw jsonb): each item parsed, invalid ones dropped, at most 500; not an array → []. */
export function parseStoredSignals(raw: unknown): Signal[] {
  if (!Array.isArray(raw)) return [];
  const out: Signal[] = [];
  for (const item of raw) {
    if (out.length >= MAX_SIGNALS) break;
    const parsed = signalSchema.safeParse(item);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}
