// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CREDENTIAL_NAMES } from "@/lib/n8n-catalog/allowlist";
import { detectServices, parseStoredSignals, SERVICE_PACKAGES } from "@/lib/services/detect";
import type { Signal } from "@/schemas/analysis";
import { detectedServicesSchema } from "@/schemas/services";

const env = (label: string): Signal => ({ kind: "env_var", filePath: ".env.example", line: 1, label });
const dep = (label: string): Signal => ({ kind: "dependency", filePath: "package.json", line: null, label });
const msg = (label: string): Signal => ({ kind: "messaging", filePath: "src/mail.ts", line: 3, label });
const dbw = (label: string): Signal => ({ kind: "db_write", filePath: "src/db.ts", line: 9, label });

const one = (signals: Signal[], credential: string) => detectServices(signals).find((s) => s.credential === credential);

describe("detectServices (contract 'Phase 3d' G1)", () => {
  it.each([
    // [signals, credential, pasteReady, provider]
    [[msg("resend")], "SMTP", true, "resend"],
    [[dep("resend")], "SMTP", true, "resend"],
    [[env("RESEND_API_KEY")], "SMTP", true, "resend"],
    [[msg("@sendgrid/mail")], "SMTP", true, "sendgrid"],
    [[env("SENDGRID_API_KEY")], "SMTP", true, "sendgrid"],
    [[dep("postmark")], "SMTP", true, "postmark"],
    [[env("POSTMARK_SERVER_TOKEN")], "SMTP", true, "postmark"],
    [[msg("nodemailer")], "SMTP", true, null],
    [[msg("smtplib")], "SMTP", true, null],
    [[dep("nodemailer")], "SMTP", true, null],
    [[env("SMTP_HOST")], "SMTP", true, null],
    [[env("EMAIL_PASSWORD")], "SMTP", true, null],
    [[dep("@slack/web-api")], "Slack", true, null],
    [[msg("@slack/bolt")], "Slack", true, null],
    [[msg("slack_sdk")], "Slack", true, null],
    [[env("SLACK_BOT_TOKEN")], "Slack", true, null],
    [[env("SLACK_WEBHOOK_URL")], "Slack", false, null],
    [[env("DISCORD_WEBHOOK_URL")], "Discord", true, null],
    [[dep("discord.js")], "Discord", false, null],
    [[env("DISCORD_BOT_TOKEN")], "Discord", false, null],
    [[dep("telegraf")], "Telegram", true, null],
    [[msg("node-telegram-bot-api")], "Telegram", true, null],
    [[env("TELEGRAM_BOT_TOKEN")], "Telegram", true, null],
    [[dep("googleapis")], "Google", false, null],
    [[dep("google-spreadsheet")], "Google", false, null],
    [[env("GOOGLE_CLIENT_ID")], "Google", false, null],
    [[env("GMAIL_USER")], "Google", false, null],
    [[dep("@notionhq/client")], "Notion", true, null],
    [[env("NOTION_TOKEN")], "Notion", true, null],
    [[dep("airtable")], "Airtable", true, null],
    [[env("AIRTABLE_API_KEY")], "Airtable", true, null],
    [[dep("@octokit/rest")], "GitHub", true, null],
    [[env("GITHUB_TOKEN")], "GitHub", true, null],
    [[env("GH_TOKEN")], "GitHub", true, null],
    [[dep("pg")], "Postgres", true, null],
    [[dep("@vercel/postgres")], "Postgres", true, null],
    [[env("POSTGRES_URL")], "Postgres", true, null],
    [[env("PGHOST")], "Postgres", true, null],
    [[env("DATABASE_URL")], "Postgres", true, null],
    [[dep("@supabase/supabase-js")], "Supabase", true, null],
    [[env("NEXT_PUBLIC_SUPABASE_URL")], "Supabase", true, null],
    [[env("SUPABASE_SERVICE_ROLE_KEY")], "Supabase", true, null],
  ] as const)("positive: %j → %s", (signals, credential, pasteReady, provider) => {
    const found = one([...signals], credential);
    expect(found).toMatchObject({ credential, pasteReady, provider });
  });

  it.each([
    [[env("smtp_host")], "SMTP"],
    [[env("SMTP_HOSTNAME")], "SMTP"],
    [[env("MY_RESEND_KEY")], "SMTP"],
    [[dep("@slack/webhook")], "Slack"],
    [[env("SLACK_CHANNEL")], "Slack"],
    [[msg("slack_sdk2")], "Slack"],
    [[env("DISCORD_CHANNEL_ID")], "Discord"],
    [[env("TELEGRAM_CHAT_ID")], "Telegram"],
    [[env("GOOGLEAPIS")], "Google"],
    [[dep("notion")], "Notion"],
    [[env("AIRTABLEX")], "Airtable"],
    [[env("GITHUB_CLIENT_ID")], "GitHub"],
    [[env("GITHUB_TOKEN_URL")], "GitHub"],
    [[dep("pg-promise")], "Postgres"],
    [[env("NEXT_PUBLIC_SUPABASE_PROJECT")], "Supabase"],
    [[dep("@supabase/auth-helpers")], "Supabase"],
    [[msg("twilio")], "SMTP"],
  ] as const)("negative: %j does not detect %s", (signals, credential) => {
    expect(one([...signals], credential)).toBeUndefined();
  });

  it("only messaging, env_var and dependency are read (a db_write label alone detects nothing)", () => {
    expect(detectServices([dbw("pg"), dbw("users"), { ...env("SLACK_BOT_TOKEN"), kind: "route" }])).toEqual([]);
    expect(detectServices([{ ...msg("pg"), kind: "messaging" }])).toEqual([]);
    expect(detectServices([{ ...env("resend"), kind: "env_var" }])).toEqual([]);
  });

  it("DATABASE_URL with only MySQL packages is not Postgres; with pg it is", () => {
    expect(one([env("DATABASE_URL"), dep("mysql2")], "Postgres")).toBeUndefined();
    expect(one([env("DATABASE_URL"), dep("mongoose")], "Postgres")).toBeUndefined();
    expect(one([env("DATABASE_URL"), dep("mysql2"), dep("pg")], "Postgres")).toMatchObject({
      pasteReady: true,
      evidence: ["DATABASE_URL", "pg"],
    });
  });

  it("Supabase alone → Postgres via supabase, with Supabase's evidence", () => {
    const out = detectServices([dep("@supabase/supabase-js"), env("SUPABASE_URL")]);
    expect(out.map((s) => s.credential)).toEqual(["Postgres", "Supabase"]);
    expect(out[0]).toEqual({
      credential: "Postgres",
      provider: "supabase",
      pasteReady: true,
      evidence: ["@supabase/supabase-js", "SUPABASE_URL"],
    });
  });

  it("Supabase plus another Postgres row → Postgres without a provider", () => {
    expect(one([dep("@supabase/supabase-js"), dep("pg")], "Postgres")).toMatchObject({ provider: null, evidence: ["pg"] });
  });

  it("resend + nodemailer → provider resend; sendgrid before postmark", () => {
    expect(one([msg("nodemailer"), dep("resend")], "SMTP")).toMatchObject({ provider: "resend", evidence: ["nodemailer", "resend"] });
    expect(one([env("POSTMARK_TOKEN"), env("SENDGRID_KEY")], "SMTP")).toMatchObject({ provider: "sendgrid" });
  });

  it("Slack: a token anywhere makes it pasteReady even with a webhook", () => {
    expect(one([env("SLACK_WEBHOOK_URL"), env("SLACK_BOT_TOKEN")], "Slack")).toMatchObject({ pasteReady: true });
  });

  it("evidence: distinct, signal order, at most 5", () => {
    const signals = ["NOTION_A", "NOTION_B", "NOTION_A", "NOTION_C", "NOTION_D", "NOTION_E", "NOTION_F"].map(env);
    signals.splice(1, 0, dep("@notionhq/client"));
    expect(one(signals, "Notion")?.evidence).toEqual(["NOTION_A", "@notionhq/client", "NOTION_B", "NOTION_C", "NOTION_D"]);
  });

  it("output in CREDENTIAL_NAMES order, one per credential, parses with the shared schema, deterministic", () => {
    const signals = [
      env("SUPABASE_URL"),
      dep("pg"),
      env("GITHUB_TOKEN"),
      env("AIRTABLE_KEY"),
      env("NOTION_KEY"),
      env("GOOGLE_ID"),
      env("TELEGRAM_TOKEN"),
      env("DISCORD_WEBHOOK"),
      env("SLACK_TOKEN"),
      env("SMTP_HOST"),
      env("SMTP_PORT"),
    ];
    const out = detectServices(signals);
    expect(out.map((s) => s.credential)).toEqual([...CREDENTIAL_NAMES]);
    expect(detectedServicesSchema.safeParse(out).success).toBe(true);
    expect(detectServices(signals)).toEqual(out);
    expect(detectServices([])).toEqual([]);
  });

  it("SERVICE_PACKAGES holds every table package plus the six non-Postgres databases, no duplicates", () => {
    expect(new Set(SERVICE_PACKAGES).size).toBe(SERVICE_PACKAGES.length);
    for (const name of ["resend", "@sendgrid/mail", "postmark", "nodemailer", "@slack/web-api", "@slack/bolt", "discord.js", "telegraf",
      "node-telegram-bot-api", "googleapis", "@googleapis/sheets", "@googleapis/gmail", "google-spreadsheet", "@notionhq/client",
      "airtable", "@octokit/rest", "@octokit/core", "octokit", "pg", "postgres", "@neondatabase/serverless", "@vercel/postgres",
      "@supabase/supabase-js", "@supabase/ssr", "mysql2", "mysql", "mongodb", "mongoose", "sqlite3", "better-sqlite3"]) {
      expect(SERVICE_PACKAGES).toContain(name);
    }
    expect(SERVICE_PACKAGES).toHaveLength(30);
    expect(SERVICE_PACKAGES).not.toContain("twilio");
    expect(SERVICE_PACKAGES).not.toContain("slack_sdk");
  });

  it("parseStoredSignals drops invalid items and non-arrays", () => {
    expect(parseStoredSignals(null)).toEqual([]);
    expect(parseStoredSignals({})).toEqual([]);
    expect(parseStoredSignals([env("A"), { kind: "nope" }, 3])).toEqual([env("A")]);
  });
});
