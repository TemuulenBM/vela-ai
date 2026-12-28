import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { PaymentCheckResponse } from "@mnpay/qpay";
import { eq } from "drizzle-orm";
import { withTenantCtx } from "@/server/db/rls";
import { tenants } from "@/server/db/schema";
import { generateCallbackToken, verifyCallbackToken } from "@/server/lib/qpay";
import { activateSubscription } from "@/server/lib/subscription";
import { migrate, pool } from "./database";

function qpayAnswer(
  ...rows: { payment_id: string; payment_status: string; payment_amount: number }[]
) {
  return { count: rows.length, rows } as unknown as PaymentCheckResponse;
}
const payment = qpayAnswer({ payment_id: "P-1", payment_status: "PAID", payment_amount: 49000 });

before(migrate);
after(() => pool.end());

async function pendingPayment(slug: string) {
  const tenant = await pool.query(
    "INSERT INTO tenants (name, slug) VALUES ($1, $1) RETURNING id, plan",
    [slug],
  );
  const tenantId: string = tenant.rows[0].id;
  const subscription = await pool.query(
    `INSERT INTO subscriptions (tenant_id, plan, status, period_start, period_end)
     VALUES ($1, 'solo', 'trialing', now(), now()) RETURNING id`,
    [tenantId],
  );
  const subscriptionId: string = subscription.rows[0].id;
  await pool.query(
    "INSERT INTO payment_logs (tenant_id, subscription_id, provider, amount) VALUES ($1, $2, 'qpay', 49000)",
    [tenantId, subscriptionId],
  );
  return { tenantId, subscriptionId };
}

async function stateOf(tenantId: string) {
  const { rows } = await pool.query(
    `SELECT t.plan, s.status, p.status AS payment, p.provider_tx_id AS tx
     FROM tenants t
     JOIN subscriptions s ON s.tenant_id = t.id
     JOIN payment_logs p ON p.subscription_id = s.id
     WHERE t.id = $1`,
    [tenantId],
  );
  return rows;
}

test("a confirmed payment activates the plan, the subscription and the payment log", async () => {
  const { tenantId, subscriptionId } = await pendingPayment("paid-shop");
  assert.equal(await activateSubscription(subscriptionId, tenantId, "solo", payment), true);
  assert.deepEqual(await stateOf(tenantId), [
    { plan: "solo", status: "active", payment: "success", tx: "P-1" },
  ]);
});

for (const [name, answer] of [
  ["no payment", qpayAnswer()],
  [
    "a failed payment",
    qpayAnswer({ ...payment.rows[0], payment_id: "P-2", payment_status: "FAILED" }),
  ],
  ["too little money", qpayAnswer({ ...payment.rows[0], payment_id: "P-3", payment_amount: 100 })],
] as const) {
  test(`${name} activates nothing`, async () => {
    const { tenantId, subscriptionId } = await pendingPayment(name.replaceAll(" ", "-"));
    const before = await stateOf(tenantId);
    assert.equal(await activateSubscription(subscriptionId, tenantId, "solo", answer), false);
    assert.deepEqual(await stateOf(tenantId), before);
  });
}

test("a payment cannot bring back a canceled subscription", async () => {
  const { tenantId, subscriptionId } = await pendingPayment("canceled-shop");
  await pool.query("UPDATE subscriptions SET status = 'canceled' WHERE id = $1", [subscriptionId]);
  const before = await stateOf(tenantId);
  assert.equal(await activateSubscription(subscriptionId, tenantId, "solo", payment), false);
  assert.deepEqual(await stateOf(tenantId), before);
});

test("two callbacks at once activate a subscription once", async () => {
  const { tenantId, subscriptionId } = await pendingPayment("double-shop");
  const results = await Promise.all([
    activateSubscription(subscriptionId, tenantId, "solo", payment),
    activateSubscription(subscriptionId, tenantId, "solo", payment),
  ]);
  assert.deepEqual(results.sort(), [false, true]);
});

test("another shop stays as it was", async () => {
  const paying = await pendingPayment("paying-shop");
  const other = await pendingPayment("other-shop");
  const before = await stateOf(other.tenantId);
  await activateSubscription(paying.subscriptionId, paying.tenantId, "solo", payment);
  assert.deepEqual(await stateOf(other.tenantId), before);
});

test("a failure halfway undoes the changes before it", async () => {
  const { tenantId } = await pendingPayment("failing-shop");
  const before = await stateOf(tenantId);
  await assert.rejects(
    withTenantCtx(tenantId, async (tx) => {
      await tx.update(tenants).set({ plan: "max" }).where(eq(tenants.id, tenantId));
      throw new Error("halfway");
    }),
    /halfway/,
  );
  assert.deepEqual(await stateOf(tenantId), before);
});

test("a callback token works only for its own subscription and shop", () => {
  const token = generateCallbackToken("subscription", "shop");
  assert.equal(verifyCallbackToken(token, "subscription", "shop"), true);
  assert.equal(verifyCallbackToken(token, "subscription", "other-shop"), false);
  assert.equal(verifyCallbackToken("short", "subscription", "shop"), false);
});
