import { describe, expect, it } from "vitest";

import { extractPayloadFields } from "@/lib/generation/payload-fields";

/** P1 extractor (contract section 11 "Phase 4" P1, B9 "Extractor"). */

const one = (text: string, path = "src/app/api/orders/route.ts") => extractPayloadFields([{ path, text }]);

describe("extractPayloadFields", () => {
  it("(a) dot access on req, request, ctx.request, event", () => {
    expect(one("const a = req.body.fullName; request.query.page; ctx.request.params.orderId; event.body.total")).toEqual([
      { location: "body", name: "fullName" },
      { location: "query", name: "page" },
      { location: "params", name: "orderId" },
      { location: "body", name: "total" },
    ]);
  });

  it("(b) bracket access with either quote", () => {
    expect(one(`req.body["first_name"]; req.query['sort']`)).toEqual([
      { location: "body", name: "first_name" },
      { location: "query", name: "sort" },
    ]);
  });

  it("(c) destructuring from req.body / req.query and from await req.json(), skipping ...rest", () => {
    expect(one("const { email, name: displayName, plan = 'free', ...rest } = req.body;")).toEqual([
      { location: "body", name: "email" },
      { location: "body", name: "name" },
      { location: "body", name: "plan" },
    ]);
    expect(one("let { page } = await request.query")).toEqual([{ location: "query", name: "page" }]);
    expect(one("const { orderId, amount } = await req.json();")).toEqual([
      { location: "body", name: "orderId" },
      { location: "body", name: "amount" },
    ]);
  });

  it("(d) Python request.json / form / get_json() / args", () => {
    expect(
      one(`email = request.json["email"]\nname = request.form.get("name")\nx = request.get_json()['plan']\np = request.args.get('page')`, "app.py"),
    ).toEqual([
      { location: "body", name: "email" },
      { location: "body", name: "name" },
      { location: "body", name: "plan" },
      { location: "query", name: "page" },
    ]);
  });

  it("negatives: req.bodyguard, __proto__, a name over 64 characters, a value, other objects", () => {
    expect(one("req.bodyguard.x; myreq.body.a")).toEqual([]);
    expect(one("req.body.__proto__; req.body['constructor']; const { prototype } = req.body")).toEqual([]);
    expect(one(`req.body.${"a".repeat(65)}`)).toEqual([]);
    expect(one(`req.body.${"a".repeat(64)}`)).toHaveLength(1);
    expect(one('res.body.x; req.headers.authorization; const secret = "sk_live_x"')).toEqual([]);
  });

  it("dedupe by (location, name), first-seen order across files, at most 50", () => {
    const fields = extractPayloadFields([
      { path: "a.ts", text: "req.body.b; req.body.a; req.query.a" },
      { path: "b.ts", text: "req.body.a; req.body.c" },
    ]);
    expect(fields).toEqual([
      { location: "body", name: "b" },
      { location: "body", name: "a" },
      { location: "query", name: "a" },
      { location: "body", name: "c" },
    ]);
    const many = Array.from({ length: 80 }, (_, index) => `req.body.f${index};`).join("\n");
    expect(one(many)).toHaveLength(50);
  });

  it("linear time on 60,000 characters of { and of req.body.", () => {
    const start = performance.now();
    one("{".repeat(60_000));
    one("const {".repeat(8_500));
    one("req.body.".repeat(6_600));
    one(`const {${" a,".repeat(19_000)}`);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
