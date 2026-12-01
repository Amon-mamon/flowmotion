// @vitest-environment node
import { describe, expect, it } from "vitest";

import { describeCron } from "@/lib/explain/cron";
import {
  describeConditions,
  fieldList,
  placeholderRoles,
  summarizeExpression,
  textPreview,
  textPreviewBare,
  TEXT_PLACEHOLDER_ROLE,
} from "@/lib/explain/text";

/** docs/node-catalog.md "Plain-language explanations": rendering helpers (D-75). */

describe("textPreview (T)", () => {
  it("summarizes $json paths", () => {
    expect(textPreview("Order {{ $json.order.id }}")).toBe('"Order {order.id}"');
    expect(textPreview("{{ $json.body.items[0].name }}")).toBe('"{body.items[0].name}"');
    expect(textPreview('{{ $json["a b"].c }}')).toBe('"{a b.c}"');
  });

  it("summarizes $node references", () => {
    expect(textPreview('Total: {{ $node["Get order"].json.total }}')).toBe('"Total: {Get order: total}"');
  });

  it("summarizes a comparison with literals as written", () => {
    expect(textPreview("{{ $json.status == 'paid' }}")).toBe("\"{status == 'paid'}\"");
    expect(textPreview("{{ $json.total >= 100 }}")).toBe('"{total >= 100}"');
  });

  it("collapses whitespace and line breaks, then trims", () => {
    expect(textPreview("  Hello\n\n  there   friend  ")).toBe('"Hello there friend"');
  });

  it("cuts a 2,000-character text to 80 characters ending in …", () => {
    const preview = textPreview("x".repeat(2000));
    expect(preview).toBe(`"${"x".repeat(79)}…"`);
    expect(preview.length).toBe(82);
  });

  it("keeps <script> literally (rendered as React text, never HTML)", () => {
    expect(textPreview("<script>alert(1)</script>")).toBe('"<script>alert(1)</script>"');
  });

  it("numbers and booleans render without quotes", () => {
    expect(textPreview(42)).toBe("42");
    expect(textPreview(false)).toBe("false");
  });

  it("never leaves {{ in the output", () => {
    for (const text of ["a {{ $json.x }} b", "{{ $json.a }}{{ $json.b }}", "{ {{ $json.a }}"]) {
      expect(textPreview(text)).not.toContain("{{");
    }
  });

  it("bare preview has no quotes", () => {
    expect(textPreviewBare("/orders/{{ $json.id }}")).toBe("/orders/{id}");
  });

  it("an unreadable expression is summarized, not echoed", () => {
    expect(summarizeExpression(" $env.SECRET ")).toBe("a value");
  });
});

describe("fieldList (L)", () => {
  it("joins with commas and 'and'", () => {
    expect(fieldList([])).toBe("");
    expect(fieldList(["a"])).toBe("a");
    expect(fieldList(["a", "b"])).toBe("a and b");
    expect(fieldList(["a", "b", "c"])).toBe("a, b and c");
    expect(fieldList(["a", "b", "c", "d", "e"])).toBe("a, b, c, d and e");
  });

  it("more than 5 → first 5 then 'and <n> more'", () => {
    expect(fieldList(["a", "b", "c", "d", "e", "f", "g"])).toBe("a, b, c, d, e and 2 more");
  });
});

describe("conditions", () => {
  it("op words and combine", () => {
    expect(
      describeConditions(
        [
          { left: "{{ $json.status }}", op: "equals", right: "paid" },
          { left: "{{ $json.total }}", op: "gte", right: 100 },
          { left: "{{ $json.email }}", op: "exists" },
        ],
        "and",
      ),
    ).toBe('"{status}" is "paid" and "{total}" is at least 100 and "{email}" exists');
    expect(describeConditions([{ left: "{{ $json.vip }}", op: "isTrue" }, { left: "{{ $json.a }}", op: "notContains", right: "x" }], "or")).toBe(
      '"{vip}" is true or "{a}" does not contain "x"',
    );
  });
});

describe("placeholderRoles", () => {
  it("named fields first, then tokens inside texts, one per token", () => {
    expect(
      placeholderRoles([{ token: "YOUR_SLACK_CHANNEL", role: "The Slack channel to post in" }], [
        "Hi YOUR_TEAM_NAME and YOUR_SLACK_CHANNEL",
        7,
      ]),
    ).toEqual([
      { token: "YOUR_SLACK_CHANNEL", role: "The Slack channel to post in" },
      { token: "YOUR_TEAM_NAME", role: TEXT_PLACEHOLDER_ROLE },
    ]);
  });
});

describe("describeCron", () => {
  it.each([
    ["* * * * *", "every minute"],
    ["*/1 * * * *", "every minute"],
    ["*/15 * * * *", "every 15 minutes"],
    ["0 */2 * * *", "every 2 hours"],
    ["0 * * * *", "every hour"],
    ["30 9 * * *", "every day at 09:30"],
    ["0 3 * * *", "every day at 03:00"],
    ["0 8 * * 1", "every Monday at 08:00"],
    ["5 18 * * 0", "every Sunday at 18:05"],
    ["0 9 * * 1-5", "every weekday at 09:00"],
    ["0 6 1 * *", "on day 1 of every month at 06:00"],
    ["0 6 15 * *", "on day 15 of every month at 06:00"],
  ])("%s → %s", (cron, words) => {
    expect(describeCron(cron)).toBe(words);
  });

  it.each(["0 9 * 1 *", "0,30 9 * * *", "0 9 1 * 1", "0 9 * * 1-3", "0 25 * * *", "0 9 * * 7"])(
    "fallback for %s",
    (cron) => {
      expect(describeCron(cron)).toBe(`on the schedule ${cron}`);
    },
  );
});
