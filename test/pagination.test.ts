import { describe, expect, it } from "vitest";
import type { Email } from "../src/index";
import { client, json } from "./helpers";

const page = (ids: string[], hasMore: boolean) =>
  json({ object: "list", has_more: hasMore, data: ids.map((id) => ({ object: "email", id, reply_to: [] })) });

describe("iterate", () => {
  it("walks every page with the last id as `after`", async () => {
    const { isent, calls } = client([page(["em_3", "em_2"], true), page(["em_1"], true), page([], false)]);
    const seen: Email[] = [];
    for await (const email of isent.emails.iterate({ limit: 2 })) seen.push(email);
    expect(seen.map((e) => e.id)).toEqual(["em_3", "em_2", "em_1"]);
    expect(seen[0]!.replyTo).toEqual([]);
    expect(calls.map((c) => c.query)).toEqual([{ limit: "2" }, { limit: "2", after: "em_2" }, { limit: "2", after: "em_1" }]);
  });

  it("starts after params.after and keeps the other filters", async () => {
    const { isent, calls } = client([page(["sup_1"], false)]);
    const ids: string[] = [];
    for await (const s of isent.suppressions.iterate({ after: "sup_9", reason: "complaint" })) ids.push(s.id);
    expect(ids).toEqual(["sup_1"]);
    expect(calls[0]!.query).toEqual({ after: "sup_9", reason: "complaint" });
  });

  it("can stop early without fetching more pages", async () => {
    const { isent, calls } = client([page(["con_2", "con_1"], true)]);
    for await (const contact of isent.contacts.iterate()) {
      expect(contact.id).toBe("con_2");
      break;
    }
    expect(calls).toHaveLength(1);
  });

  it("throws the IsentError of a failed page", async () => {
    const { isent } = client([
      page(["bc_2"], true),
      json({ statusCode: 401, name: "invalid_api_key", message: "Bad key." }, { status: 401 }),
    ]);
    const ids: string[] = [];
    await expect(async () => {
      for await (const b of isent.broadcasts.iterate()) ids.push(b.id);
    }).rejects.toMatchObject({ name: "invalid_api_key", statusCode: 401 });
    expect(ids).toEqual(["bc_2"]);
  });

  it("pages webhook deliveries of one endpoint, keeping each payload as delivered", async () => {
    const delivery = {
      object: "webhook_delivery",
      id: "del_1",
      event_type: "contact.created",
      payload: { type: "contact.created", created_at: "x", data: { first_name: "A" } },
    };
    const { isent, calls } = client([json({ object: "list", has_more: false, data: [delivery] })]);
    const all = [];
    for await (const d of isent.webhooks.deliveries.iterate("wh_1")) all.push(d);
    expect(calls[0]!.path).toBe("/webhooks/wh_1/deliveries");
    expect(all[0]).toEqual({ object: "webhook_delivery", id: "del_1", eventType: "contact.created", payload: delivery.payload });
  });
});
