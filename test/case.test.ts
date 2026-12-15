import { describe, expect, it } from "vitest";
import { camelize, inArray, inList, KEEP, snakify } from "../src/core/case";
import { client, json } from "./helpers";

describe("camelize and snakify", () => {
  it("converts keys at every depth, in arrays too", () => {
    expect(camelize({ a_b: { c_d_e: [{ f_g: 1 }] }, plain: 2, with_2fa: true })).toEqual({
      aB: { cDE: [{ fG: 1 }] },
      plain: 2,
      with2fa: true,
    });
    expect(snakify({ aB: { cDE: [{ fG: 1 }] }, plain: 2 })).toEqual({ a_b: { c_d_e: [{ f_g: 1 }] }, plain: 2 });
  });

  it("turns Dates into ISO strings only when sending", () => {
    const d = new Date(Date.UTC(2030, 4, 6, 7, 8, 9));
    expect(snakify({ at: d, list: [d] })).toEqual({ at: "2030-05-06T07:08:09.000Z", list: ["2030-05-06T07:08:09.000Z"] });
    expect(camelize<{ at: Date }>({ at: d }).at).toBe(d);
  });

  it("drops undefined keys and keeps nulls", () => {
    expect(snakify({ aB: undefined, cD: null })).toEqual({ c_d: null });
  });

  it("passes non-plain objects through", () => {
    const bytes = new Uint8Array([1]);
    class Thing {
      some_key = 1;
    }
    const thing = new Thing();
    const out = snakify({ bytesValue: bytes, thingValue: thing, nullProto: Object.assign(Object.create(null), { aB: 1 }) }) as Record<
      string,
      unknown
    >;
    expect(out.bytes_value).toBe(bytes);
    expect(out.thing_value).toBe(thing);
    expect(out.null_proto).toEqual({ a_b: 1 });
  });

  it("leaves the values at keep paths untouched, and only those", () => {
    const user = { first_name: "A", lastName: "B", nested_map: { inner_key: 1 } };
    expect(camelize({ properties: user, other_map: { x_y: 1 } }, ["properties"])).toEqual({ properties: user, otherMap: { xY: 1 } });
    expect(snakify({ properties: user, otherMap: { xY: 1 } }, ["properties"])).toEqual({ properties: user, other_map: { x_y: 1 } });
  });

  it("matches nested and wildcard paths precisely", () => {
    const vars = { first_name: "A", orderId: 1 };
    const body = snakify(
      { template: { id: "t", variables: vars }, variables: { aB: 1 }, headers: { "X-Entity_Ref": "1" }, replyTo: "r" },
      KEEP.sendEmail,
    );
    expect(body).toEqual({
      template: { id: "t", variables: vars },
      variables: { a_b: 1 },
      headers: { "X-Entity_Ref": "1" },
      reply_to: "r",
    });
    const list = camelize({ object: "list", has_more: true, data: [{ id: "c", first_name: "A", properties: vars }] }, inList(KEEP.contact));
    expect(list).toEqual({ object: "list", hasMore: true, data: [{ id: "c", firstName: "A", properties: vars }] });
    expect(snakify([{ replyTo: "r", headers: { "X-A_b": "1" } }], inArray(KEEP.sendEmail))).toEqual([
      { reply_to: "r", headers: { "X-A_b": "1" } },
    ]);
    const detail = camelize({ events: [{ occurred_at: "t", data: { bounce_type: "Permanent" } }] }, KEEP.emailDetail);
    expect(detail).toEqual({ events: [{ occurredAt: "t", data: { bounce_type: "Permanent" } }] });
  });

  it("keeps nothing by default", () => {
    expect(camelize({ properties: { a_b: 1 } })).toEqual({ properties: { aB: 1 } });
  });
});

describe("user data is never rewritten", () => {
  const props = { first_name: "Amira", plan_tier: "pro", camelKey: true };

  it("contact properties, both ways", async () => {
    const contact = { object: "contact", id: "con_1", first_name: "Amira", properties: props };
    const { isent, calls } = client([json(contact)]);
    const { data } = await isent.contacts.create({ email: "a@x.dev", firstName: "Amira", properties: props });
    expect(calls[0]!.body).toEqual({ email: "a@x.dev", first_name: "Amira", properties: props });
    expect(data).toEqual({ object: "contact", id: "con_1", firstName: "Amira", properties: props });
    await isent.contacts.update("con_1", { properties: props });
    expect(calls[1]!.body).toEqual({ properties: props });
    expect((await isent.contacts.get("con_1")).data?.properties).toEqual(props);
    const list = client([json({ object: "list", has_more: false, data: [contact] })]);
    expect((await list.isent.contacts.list()).data?.data[0]?.properties).toEqual(props);
  });

  it("email headers and template variables, in sends and batches", async () => {
    const headers = { "X-Entity-Ref-ID": "42", List_Unsubscribe: "<mailto:u@x.dev>" };
    const variables = { first_name: "Amira", orderTotal: 12 };
    const { isent, calls } = client([json({ id: "em_1" })]);
    await isent.emails.send({ to: "b@y.dev", headers, template: { id: "welcome", variables } });
    expect(calls[0]!.body).toEqual({ to: ["b@y.dev"], headers, template: { id: "welcome", variables } });
    await isent.emails.batch([{ to: "b@y.dev", replyTo: "r@x.dev", headers, template: { id: "welcome", variables } }]);
    expect(calls[1]!.body).toEqual([{ to: ["b@y.dev"], reply_to: ["r@x.dev"], headers, template: { id: "welcome", variables } }]);
  });

  it("event payloads", async () => {
    const payload = { order_id: "o_1", lineItems: [{ sku_code: "a" }] };
    const { isent, calls } = client([json({ object: "event", event: "order.paid", contact_id: "con_1", runs: [] })]);
    const { data } = await isent.events.send({ event: "order.paid", email: "a@x.dev", payload });
    expect(calls[0]!.body).toEqual({ event: "order.paid", email: "a@x.dev", payload });
    expect(data?.contactId).toBe("con_1");
  });

  it("preserves the started runs and exposes a partial event acceptance", async () => {
    const runs = [{ object: "automation_run", id: "run_1", automation_id: "au_1", status: "running" }];
    const { isent, calls } = client([
      json({ object: "event", event: "order.paid", contact_id: "con_1", runs, limit_reached: true }, { status: 202 }),
    ]);
    const { data } = await isent.events.send({ event: "order.paid", contactId: "con_1" });
    expect(data?.limitReached).toBe(true);
    expect(data?.runs[0]?.automationId).toBe("au_1");
    expect(calls).toHaveLength(1);
  });

  it("segment filters, both ways", async () => {
    const filter = { all_of: [{ property: "plan_tier", equals: "pro" }] };
    const { isent, calls } = client([json({ object: "segment", id: "seg_1", contacts_count: 0, filter })]);
    const { data } = await isent.segments.create({ name: "Pro", filter });
    expect(calls[0]!.body).toEqual({ name: "Pro", filter });
    expect(data).toMatchObject({ contactsCount: 0, filter });
    await isent.segments.update("seg_1", { filter });
    expect(calls[1]!.body).toEqual({ filter });
    expect((await isent.segments.get("seg_1")).data?.filter).toEqual(filter);
    const list = client([json({ object: "list", has_more: false, data: [{ id: "seg_1", filter }] })]);
    expect((await list.isent.segments.list()).data?.data[0]?.filter).toEqual(filter);
  });

  it("email event data and webhook delivery payloads", async () => {
    const data = { bounce_type: "Permanent", user_agent: "x" };
    const { isent } = client([json({ object: "email", id: "em_1", events: [{ type: "bounced", occurred_at: "t", data }] })]);
    const detail = (await isent.emails.get("em_1")).data;
    expect(detail?.events[0]).toEqual({ type: "bounced", occurredAt: "t", data });
    const payload = { type: "email.sent", created_at: "t", data: { email_id: "em_1" } };
    const replay = client([json({ object: "webhook_delivery", id: "del_2", webhook_id: "wh_1", payload })]);
    expect((await replay.isent.webhooks.deliveries.replay("wh_1", "del_1")).data).toEqual({
      object: "webhook_delivery",
      id: "del_2",
      webhookId: "wh_1",
      payload,
    });
  });
});
