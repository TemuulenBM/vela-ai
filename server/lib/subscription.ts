import type { PaymentCheckResponse } from "@mnpay/qpay";
import { and, eq } from "drizzle-orm";
import { withTenantCtx } from "@/server/db/rls";
import { paymentLogs, subscriptions, tenants } from "@/server/db/schema";
import type { PlanType } from "@/shared/lib/plan-config";

export async function activateSubscription(
  subscriptionId: string,
  tenantId: string,
  plan: PlanType,
  paymentResult: PaymentCheckResponse,
) {
  const now = new Date();
  const periodEnd = new Date(now);
  periodEnd.setDate(periodEnd.getDate() + 30);

  await withTenantCtx(tenantId, async (tx) => {
    // Subscription activate (race condition guard: WHERE status = 'trialing')
    await tx
      .update(subscriptions)
      .set({ status: "active", periodStart: now, periodEnd, updatedAt: now })
      .where(and(eq(subscriptions.id, subscriptionId), eq(subscriptions.status, "trialing")));

    // Tenant plan update
    await tx.update(tenants).set({ plan, updatedAt: now }).where(eq(tenants.id, tenantId));

    // Payment log update
    const firstPayment = paymentResult.rows[0];
    await tx
      .update(paymentLogs)
      .set({
        status: "success",
        providerTxId: firstPayment ? String(firstPayment.payment_id) : null,
        rawResponse: paymentResult,
      })
      .where(
        and(eq(paymentLogs.subscriptionId, subscriptionId), eq(paymentLogs.status, "pending")),
      );
  });
}
