import type { CredentialName } from "@/lib/n8n-catalog/allowlist";
import type { ServiceProvider, SetupGuideLink } from "@/schemas/services";

/**
 * Setup guide content (docs/node-catalog.md "Setup guides (Phase 3d)", D-96).
 * Written by us, never by a model; must match that section word for word. A
 * change here bumps SETUP_GUIDES_VERSION. Pure data, runtime-neutral.
 */

/** Shared step templates, expanded by the builder. */
export type StepTemplate = "{open}" | "{save}" | "{save-oauth}" | "{reuse}";
export type StepDef = StepTemplate | { text: string; copy?: string };

/** n8n credential type each credentialed node selects by default at the pin (OQ-42). */
export const NODE_CREDENTIAL_TYPE = {
  "n8n-nodes-base.emailSend": "smtp",
  "n8n-nodes-base.slack": "slackApi",
  "n8n-nodes-base.discord": "discordWebhookApi",
  "n8n-nodes-base.telegram": "telegramApi",
  "n8n-nodes-base.gmail": "gmailOAuth2",
  "n8n-nodes-base.googleSheets": "googleSheetsOAuth2Api",
  "n8n-nodes-base.notion": "notionApi",
  "n8n-nodes-base.airtable": "airtableTokenApi",
  "n8n-nodes-base.github": "githubApi",
  "n8n-nodes-base.postgres": "postgres",
  "n8n-nodes-base.supabase": "supabaseApi",
} as const;
export type N8nCredentialType = (typeof NODE_CREDENTIAL_TYPE)[keyof typeof NODE_CREDENTIAL_TYPE];

export type VariantName = "new" | "extra" | "existing" | ServiceProvider;

export interface CredentialGuide {
  type: N8nCredentialType;
  credential: CredentialName;
  title: string;
  /** The credential name n8n shows. */
  n8nName: string;
  /** lucide icon name (the frontend renders it). */
  icon: string;
  links: readonly SetupGuideLink[];
  /** Extra links added by a provider variant. */
  providerLinks?: Partial<Record<ServiceProvider, readonly SetupGuideLink[]>>;
  variants: { new: readonly StepDef[] } & Partial<Record<Exclude<VariantName, "new">, readonly StepDef[]>>;
}

/** Display names (also used in readiness lines). */
export const CREDENTIAL_DISPLAY_NAMES: Readonly<Record<CredentialName, string>> = {
  SMTP: "Email (SMTP)",
  Slack: "Slack",
  Discord: "Discord",
  Telegram: "Telegram",
  Google: "Google",
  Notion: "Notion",
  Airtable: "Airtable",
  GitHub: "GitHub",
  Postgres: "Postgres",
  Supabase: "Supabase",
};

export const PROVIDER_DISPLAY_NAMES: Readonly<Record<ServiceProvider, string>> = {
  resend: "Resend",
  sendgrid: "SendGrid",
  postmark: "Postmark",
  supabase: "Supabase",
};

export function displayName(credential: CredentialName, provider: ServiceProvider | null): string {
  const name = CREDENTIAL_DISPLAY_NAMES[credential];
  return provider === null ? name : `${name} via ${PROVIDER_DISPLAY_NAMES[provider]}`;
}

// --- section intros --------------------------------------------------------------

export const INTRO_EXISTING = (name: string): string =>
  `Your app already uses ${name}. Reuse its existing settings; no new account needed.`;
export const INTRO_EXTRA = (name: string): string =>
  `Your app already uses ${name}, but n8n needs its own access. This takes a few extra steps.`;
export const INTRO_NEW = (name: string): string =>
  `This flow needs ${name}, which Flow Motion did not find in your app. Set it up once; n8n then uses it every time the flow runs.`;
export const INTRO_EXTRA_GITHUB_NOT_DETECTED =
  "Your code is on GitHub, so you already have an account. n8n needs its own access token, which takes a few extra steps.";
export const INTRO_EXTRA_SLACK_WEBHOOK =
  "Your app posts to Slack through an incoming webhook. This flow needs a Slack app token instead, which takes a few extra steps.";
export const INTRO_EXTRA_DISCORD_BOT =
  "Your app uses a Discord bot. This flow posts through a channel webhook instead, which takes a few extra steps.";
export const INTRO_EXTRA_GOOGLE =
  "Your app already uses Google. n8n still needs its own Google sign-in, which takes a few extra steps. You can use your app's Google Cloud project.";

// --- shared templates --------------------------------------------------------------

export const TEMPLATE_OPEN = (first: string, n8nName: string): string =>
  `In n8n, open the ${first} node, click Credential to connect with, and choose Create new credential. If n8n asks for a type, pick ${n8nName}.`;
export const TEMPLATE_SAVE = "Click Save. If n8n reports a problem, check each value again.";
export const TEMPLATE_SAVE_OAUTH = "Click Save. The credential should now say that your account is connected.";
export const TEMPLATE_REUSE = (others: readonly string[]): string =>
  `Pick the same credential on the other nodes that use it: ${others.join(", ")}.`;
export const TEMPLATE_PUBLISH =
  "Turn the workflow on with Publish at the top of the editor (older n8n versions use an Active switch). It then runs on its own until you turn it off.";

// --- per-type content -----------------------------------------------------------------

const t = (text: string, copy?: string): StepDef => (copy === undefined ? { text } : { text, copy });

const GOOGLE_LINKS: readonly SetupGuideLink[] = [
  { label: "n8n: Google OAuth2", url: "https://docs.n8n.io/integrations/builtin/credentials/google/oauth-single-service/" },
  { label: "Google Cloud API Library", url: "https://console.cloud.google.com/apis/library" },
];

function googleSteps(enable: StepDef): StepDef[] {
  return [
    t("Open the Google Cloud API Library and pick a project (your app's project, or a new one for n8n)."),
    enable,
    t(
      "Open Google Auth Platform (the OAuth consent screen). Enter an app name and your email, choose External as the audience, and add your own Google address under Test users.",
    ),
    "{open}",
    t("Copy the OAuth Redirect URL that n8n shows in the credential window."),
    t(
      "In Google Cloud, open Clients, create an OAuth client of type Web application, and paste the n8n redirect URL under Authorized redirect URIs. Click Create.",
    ),
    t("Copy the Client ID and Client Secret from Google into the n8n credential."),
    t(
      "Click Sign in with Google, choose your account, and allow access. Google warns that the app is not verified; continue, because it is your own app.",
    ),
    "{save-oauth}",
    "{reuse}",
    t(
      "While your Google app is in Testing, Google asks you to sign in again after 7 days. To avoid this, publish the app in Google Auth Platform.",
    ),
  ];
}

const SMTP_PORT_465 = t("Set Port to 465 and turn SSL/TLS on.", "465");

const SLACK_NEW: readonly StepDef[] = [
  t(
    "Open your Slack apps page, click Create New App, choose From scratch, name it (for example n8n), and pick your workspace.",
  ),
  t("Open OAuth & Permissions. Under Bot Token Scopes, add chat:write.", "chat:write"),
  t("Click Install to Workspace and allow. Copy the Bot User OAuth Token (it starts with xoxb)."),
  "{open}",
  t("Paste the token into Access Token."),
  "{save}",
  "{reuse}",
  t("In Slack, open the channel this flow posts to and invite the app: type /invite and pick the app's name."),
];

const TELEGRAM_NEW: readonly StepDef[] = [
  t("In Telegram, open a chat with @BotFather, send /newbot, and follow the steps.", "/newbot"),
  t("Copy the token BotFather sends you. Treat it like a password."),
  "{open}",
  t("Paste the token into Access Token."),
  "{save}",
  "{reuse}",
  t("Add the bot to the chat or group it should post to, and send one message there."),
  t(
    "To find the chat id for the chat value, call the Bot API method getUpdates with your token (see the Telegram link below) and copy the number shown as the chat id. Keep the token private.",
  ),
];

const NOTION_NEW: readonly StepDef[] = [
  t(
    "Create an internal integration for your Notion workspace (see the Notion link below) and give it Insert content access.",
  ),
  t("Copy the Internal Integration Secret."),
  "{open}",
  t("Paste it into Internal Integration Secret."),
  "{save}",
  "{reuse}",
  t(
    "Open the Notion database this flow writes to, click the ••• menu, choose Connections, and add your integration. Without this the flow cannot see the database.",
  ),
  t("For the database value, copy the database id: in the database's link, it is the 32-character code before ?v=."),
];

const AIRTABLE_NEW: readonly StepDef[] = [
  t("Open Airtable's token page and click Create token."),
  t(
    "Add the scopes data.records:read, data.records:write, and schema.bases:read, and give the token access to the base this flow uses.",
    "data.records:write",
  ),
  t("Create the token and copy it."),
  "{open}",
  t("Paste it into Access Token."),
  "{save}",
  "{reuse}",
  t("For the base value, open the base: the id in its address starts with app."),
];

const GITHUB_NEW: readonly StepDef[] = [
  t(
    "Open GitHub's new fine-grained token page. Under Repository access, choose Only select repositories and pick the repository this flow opens issues in.",
  ),
  t("Under Permissions, set Issues to Read and write. Click Generate token and copy it."),
  "{open}",
  t("Leave GitHub Server as it is, enter your GitHub user name in User, and paste the token into Access Token."),
  "{save}",
  "{reuse}",
];

const POSTGRES_NEW: readonly StepDef[] = [
  t("You need a Postgres database that n8n can reach over the internet."),
  t("Create a database user for n8n that can only use the tables this flow needs."),
  "{open}",
  t(
    "Fill in Host, Database, User, Password, and Port (usually 5432). Turn on SSL if your database requires it; most hosted databases do.",
    "5432",
  ),
  "{save}",
  "{reuse}",
];

const SUPABASE_NEW: readonly StepDef[] = [
  t("Create a Supabase project, or open the project this flow should use."),
  t("In the Supabase dashboard, open Project Settings, then API Keys, and copy the service role key (secret key)."),
  t("This key skips row level security. Keep it only in n8n: never in a browser, a file, or a chat."),
  "{open}",
  t("Set Host to your project URL and paste the key into Service Role Secret."),
  "{save}",
  "{reuse}",
];

/** "then new steps a to b" (1-based, inclusive). */
const from = (steps: readonly StepDef[], first: number, last: number = steps.length): StepDef[] =>
  steps.slice(first - 1, last);

export const CREDENTIAL_GUIDES: Readonly<Record<N8nCredentialType, CredentialGuide>> = {
  smtp: {
    type: "smtp",
    credential: "SMTP",
    title: "Connect Email (SMTP)",
    n8nName: "SMTP",
    icon: "Mail",
    links: [{ label: "n8n: SMTP credentials", url: "https://docs.n8n.io/integrations/builtin/credentials/sendemail/" }],
    providerLinks: {
      resend: [{ label: "Resend: send with SMTP", url: "https://resend.com/docs/send-with-smtp" }],
      sendgrid: [
        {
          label: "SendGrid: SMTP",
          url: "https://www.twilio.com/docs/sendgrid/for-developers/sending-email/integrating-with-the-smtp-api",
        },
      ],
      postmark: [{ label: "Postmark: SMTP", url: "https://postmarkapp.com/developer/user-guide/send-email-with-smtp" }],
    },
    variants: {
      new: [
        t(
          "You need an email account that can send over SMTP: your domain's email host or an email sending service. It gives you a host, a port, a user name, and a password.",
        ),
        t(
          "Make sure the address this flow sends from is allowed by that account. Most services ask you to verify the sender address or domain first.",
        ),
        "{open}",
        t(
          "Fill in Host, Port, User, and Password from your email account. Use port 465 with SSL/TLS on, or port 587 with SSL/TLS off.",
        ),
        "{save}",
        "{reuse}",
      ],
      existing: [
        t(
          "Your app already sends email over SMTP. Open the place where your app's settings are kept (for example your hosting provider's environment variables) and find its SMTP host, port, user, and password. The setting names Flow Motion found are listed above.",
        ),
        "{open}",
        t(
          "Fill in Host, Port, User, and Password with those values. Use port 465 with SSL/TLS on, or port 587 with SSL/TLS off.",
        ),
        "{save}",
        "{reuse}",
      ],
      resend: [
        t("In Resend, open API Keys and create a key with Sending access for n8n. A separate key is easier to revoke later."),
        "{open}",
        t("Set Host to smtp.resend.com.", "smtp.resend.com"),
        SMTP_PORT_465,
        t("Set User to resend.", "resend"),
        t("Set Password to the Resend key you just created."),
        "{save}",
        "{reuse}",
        t("Send from an address on a domain you verified in Resend."),
      ],
      sendgrid: [
        t("In SendGrid, open Settings, then API Keys, and create a key with Mail Send access for n8n."),
        "{open}",
        t("Set Host to smtp.sendgrid.net.", "smtp.sendgrid.net"),
        SMTP_PORT_465,
        t("Set User to apikey, exactly as written.", "apikey"),
        t("Set Password to the SendGrid key you just created."),
        "{save}",
        "{reuse}",
        t("Send from an address or domain you verified in SendGrid under Sender Authentication."),
      ],
      postmark: [
        t("In Postmark, open your server, then API Tokens, and copy the Server API token."),
        "{open}",
        t("Set Host to smtp.postmarkapp.com.", "smtp.postmarkapp.com"),
        t("Set Port to 587 and turn SSL/TLS off. The connection is still encrypted (STARTTLS).", "587"),
        t("Set both User and Password to the Server API token."),
        "{save}",
        "{reuse}",
        t("Send from an address or domain with a confirmed Sender Signature in Postmark."),
      ],
    },
  },
  gmailOAuth2: {
    type: "gmailOAuth2",
    credential: "Google",
    title: "Connect Gmail",
    n8nName: "Gmail OAuth2 API",
    icon: "Mail",
    links: GOOGLE_LINKS,
    variants: { new: googleSteps(t("Search for Gmail API and click Enable.", "Gmail API")) },
  },
  googleSheetsOAuth2Api: {
    type: "googleSheetsOAuth2Api",
    credential: "Google",
    title: "Connect Google Sheets",
    n8nName: "Google Sheets OAuth2 API",
    icon: "Sheet",
    links: GOOGLE_LINKS,
    variants: {
      new: googleSteps(
        t(
          "Search for Google Sheets API and click Enable. Do the same for Google Drive API, which n8n uses to find your spreadsheets.",
          "Google Sheets API",
        ),
      ),
    },
  },
  slackApi: {
    type: "slackApi",
    credential: "Slack",
    title: "Connect Slack",
    n8nName: "Slack API",
    icon: "Hash",
    links: [
      { label: "n8n: Slack credentials", url: "https://docs.n8n.io/integrations/builtin/credentials/slack/" },
      { label: "Slack: your apps", url: "https://api.slack.com/apps" },
    ],
    variants: {
      new: SLACK_NEW,
      extra: [
        t(
          "Open your Slack apps page and pick the app your workspace already uses for its incoming webhook, or click Create New App to make one for n8n.",
        ),
        ...from(SLACK_NEW, 2),
      ],
      existing: [
        t(
          "Your app already uses a Slack bot. Use the same bot token (the setting names Flow Motion found are listed above), or create a separate token for n8n on your Slack apps page.",
        ),
        t(
          "Make sure the bot has the chat:write scope (OAuth & Permissions, Bot Token Scopes). If you add it, reinstall the app to your workspace.",
          "chat:write",
        ),
        "{open}",
        t("Paste the token into Access Token."),
        "{save}",
        "{reuse}",
        t("In Slack, open the channel this flow posts to and invite the app: type /invite and pick the app's name."),
      ],
    },
  },
  discordWebhookApi: {
    type: "discordWebhookApi",
    credential: "Discord",
    title: "Connect Discord",
    n8nName: "Discord Webhook",
    icon: "MessagesSquare",
    links: [
      { label: "n8n: Discord credentials", url: "https://docs.n8n.io/integrations/builtin/credentials/discord/" },
      { label: "Discord: intro to webhooks", url: "https://support.discord.com/hc/en-us/articles/228383668" },
    ],
    variants: {
      new: [
        t(
          "In Discord, open the settings of the channel this flow posts to, then Integrations, then Webhooks, and click New Webhook.",
        ),
        t("Name the webhook (for example n8n) and click Copy Webhook URL."),
        "{open}",
        t("Paste the copied address into Webhook URL."),
        "{save}",
        "{reuse}",
      ],
      existing: [
        t(
          "Your app already posts to Discord through a webhook. Use the same webhook address (the setting names Flow Motion found are listed above), or create a new one in the channel's settings under Integrations, Webhooks.",
        ),
        "{open}",
        t("Paste the address into Webhook URL."),
        "{save}",
        "{reuse}",
      ],
    },
  },
  telegramApi: {
    type: "telegramApi",
    credential: "Telegram",
    title: "Connect Telegram",
    n8nName: "Telegram API",
    icon: "Send",
    links: [
      { label: "n8n: Telegram credentials", url: "https://docs.n8n.io/integrations/builtin/credentials/telegram/" },
      { label: "Telegram: BotFather", url: "https://core.telegram.org/bots/features#botfather" },
      { label: "Telegram: getUpdates", url: "https://core.telegram.org/bots/api#getupdates" },
    ],
    variants: {
      new: TELEGRAM_NEW,
      existing: [
        t(
          "Your app already uses a Telegram bot. Use the same bot token (the setting names Flow Motion found are listed above), or create a separate bot for n8n with @BotFather.",
        ),
        ...from(TELEGRAM_NEW, 3, 8),
      ],
    },
  },
  notionApi: {
    type: "notionApi",
    credential: "Notion",
    title: "Connect Notion",
    n8nName: "Notion API",
    icon: "NotebookText",
    links: [
      { label: "n8n: Notion credentials", url: "https://docs.n8n.io/integrations/builtin/credentials/notion/" },
      {
        label: "Notion: create an integration",
        url: "https://developers.notion.com/docs/create-a-notion-integration",
      },
    ],
    variants: {
      new: NOTION_NEW,
      existing: [
        t(
          "Your app already uses Notion. Use the same integration secret (the setting names Flow Motion found are listed above), or create a separate integration for n8n.",
        ),
        ...from(NOTION_NEW, 3, 8),
      ],
    },
  },
  airtableTokenApi: {
    type: "airtableTokenApi",
    credential: "Airtable",
    title: "Connect Airtable",
    n8nName: "Airtable Personal Access Token API",
    icon: "Table2",
    links: [
      { label: "n8n: Airtable credentials", url: "https://docs.n8n.io/integrations/builtin/credentials/airtable/" },
      { label: "Airtable: create a token", url: "https://airtable.com/create/tokens" },
    ],
    variants: {
      new: AIRTABLE_NEW,
      existing: [
        t(
          "Your app already uses Airtable. You can reuse its token if it has the scopes data.records:read, data.records:write, and schema.bases:read and access to this base; otherwise create a separate token for n8n.",
        ),
        "{open}",
        t("Paste the token into Access Token."),
        "{save}",
        "{reuse}",
        ...from(AIRTABLE_NEW, 8, 8),
      ],
    },
  },
  githubApi: {
    type: "githubApi",
    credential: "GitHub",
    title: "Connect GitHub",
    n8nName: "GitHub API",
    icon: "CircleDot",
    links: [
      { label: "n8n: GitHub credentials", url: "https://docs.n8n.io/integrations/builtin/credentials/github/" },
      { label: "GitHub: new fine-grained token", url: "https://github.com/settings/personal-access-tokens/new" },
    ],
    variants: {
      new: GITHUB_NEW,
      existing: [
        t(
          "Your app already uses a GitHub token. For n8n, a separate fine-grained token with only Issues access to this repository is safer, because you can revoke it on its own.",
        ),
        ...from(GITHUB_NEW, 1, 6),
      ],
    },
  },
  postgres: {
    type: "postgres",
    credential: "Postgres",
    title: "Connect Postgres",
    n8nName: "Postgres",
    icon: "Database",
    links: [{ label: "n8n: Postgres credentials", url: "https://docs.n8n.io/integrations/builtin/credentials/postgres/" }],
    providerLinks: { supabase: [{ label: "Supabase dashboard", url: "https://supabase.com/dashboard" }] },
    variants: {
      new: POSTGRES_NEW,
      existing: [
        t(
          "Your app already uses Postgres. Its connection setting (the names Flow Motion found are listed above) holds everything n8n needs: the user and password come before the @, then the host, the port after the colon (usually 5432), and the database name after the last slash.",
        ),
        t("For safety, consider a separate database user for n8n that can only use the tables this flow needs."),
        ...from(POSTGRES_NEW, 3, 6),
      ],
      supabase: [
        t(
          "Your app uses Supabase, which runs Postgres. In the Supabase dashboard, open your project, click Connect, and use the Session pooler details: host, port, database, and user, plus your database password.",
        ),
        "{open}",
        t("Fill in Host, Database, User, Password, and Port from those details, and turn SSL on."),
        "{save}",
        "{reuse}",
      ],
    },
  },
  supabaseApi: {
    type: "supabaseApi",
    credential: "Supabase",
    title: "Connect Supabase",
    n8nName: "Supabase API",
    icon: "DatabaseZap",
    links: [
      { label: "n8n: Supabase credentials", url: "https://docs.n8n.io/integrations/builtin/credentials/supabase/" },
      { label: "Supabase: API keys", url: "https://supabase.com/dashboard/project/_/settings/api-keys" },
    ],
    variants: {
      new: SUPABASE_NEW,
      existing: [
        t(
          "Your app already uses Supabase; its project URL is in your settings (the names Flow Motion found are listed above). In the Supabase dashboard, open Project Settings, then API Keys, and copy the service role key (secret key).",
        ),
        ...from(SUPABASE_NEW, 3, 7),
      ],
    },
  },
};

// --- fixed sections ------------------------------------------------------------------

export const IMPORT_SECTION = {
  icon: "Download",
  title: "Import the file into n8n",
  intro: "Start here. The file holds the whole flow; nothing is connected yet.",
  steps: [
    "Download the file with Review before export on the Overview tab.",
    "In n8n, create a new workflow, open the … menu at the top right, choose Import from File, and select the file.",
  ],
  links: [{ label: "n8n: import workflows", url: "https://docs.n8n.io/workflows/export-import/" }],
} as const;

export const OWN_API_SECTION = {
  icon: "Globe",
  title: "Connect your app's API",
  intro: "This flow calls your own app. Nothing new to sign up for, but n8n must be able to reach it.",
  check: (targets: readonly string[]): string => `Check that your app accepts these requests: ${targets.join("; ")}.`,
  auth: "If your API needs a key, open the HTTP Request node in n8n, set Authentication to Generic Credential Type, choose Header Auth, and create a credential with your API's header name and key.",
} as const;

export const PLACEHOLDERS_SECTION = {
  icon: "TextCursorInput",
  title: "Replace the YOUR_ values",
  intro:
    "Each YOUR_ value marks something only you know, such as an address or a channel. Open each node that uses it in n8n and replace the value.",
} as const;

export const WEBHOOK_SECTION = {
  icon: "Webhook",
  title: "Connect the webhook",
  intro: "Your app or another service starts this flow by calling its webhook URL.",
  steps: (label: string): string[] => [
    `Open the ${label} node in n8n and copy its Production URL.`,
    "Paste it where your app or the other service sends this event, for example a webhook setting in that service's dashboard or a setting in your app. Use the Test URL only while testing.",
    "Unless the flow is meant to be public, set Authentication in the Webhook node to Header Auth and send the same header from your app.",
  ],
} as const;

export const SCHEDULE_SECTION = {
  icon: "Clock",
  title: "Check the schedule",
  intro: "This flow starts on its own at set times.",
  step: (described: string): string =>
    `It runs ${described}. In n8n, open the workflow settings and check that the time zone is yours.`,
} as const;

export const ACTIVATE_SECTION = {
  icon: "Power",
  title: "Test it and turn it on",
  intro: "Run it once with test data before it runs on its own.",
  manual: "Click Execute workflow and check that every node shows a green check.",
  webhook:
    "Click Execute workflow, then send one test request to the Test URL. Check that every node shows a green check.",
  schedule: "Click Execute workflow to run it once now. Check that every node shows a green check.",
  testTarget: " Point it at a test channel, address, or table first.",
} as const;
