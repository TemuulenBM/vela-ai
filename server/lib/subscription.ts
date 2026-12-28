import type { PaymentCheckResponse } from "@mnpay/qpay";
import { and, eq } from "drizzle-orm";
import { withTenantCtx } from "@/server/db/rls";
import { paymentLogs, subscriptions, tenants } from "@/server/db/schema";
import type { PlanType } from "@/shared/lib/plan-config";

/**
 * Төлбөр бүрэн төлөгдсөн бол subscription-г идэвхжүүлж true буцаана.
 * Дутуу төлбөр, эсвэл "trialing" биш (ашиглагдсан, цуцлагдсан) subscription юуг ч өөрчлөхгүй.
 */
export async function activateSubscription(
  subscriptionId: string,
  tenantId: string,
  plan: PlanType,
  paymentResult: PaymentCheckResponse,
): Promise<boolean> {
  const paidRows = paymentResult.rows.filter((row) => row.payment_status === "PAID");
  const paidAmount = paidRows.reduce((sum, row) => sum + Number(row.payment_amount), 0);

  const now = new Date();
  const periodEnd = new Date(now);
  periodEnd.setDate(periodEnd.getDate() + 30);

  return withTenantCtx(tenantId, async (tx) => {
    const [log] = await tx
      .select({ id: paymentLogs.id, amount: paymentLogs.amount })
      .from(paymentLogs)
      .where(
        and(
          eq(paymentLogs.subscriptionId, subscriptionId),
          eq(paymentLogs.tenantId, tenantId),
          eq(paymentLogs.status, "pending"),
        ),
      )
      .limit(1);
    if (!log || paidRows.length === 0 || !(paidAmount >= Number(log.amount))) return false;

    // Зэрэг ирсэн хоёр хүсэлтийн зөвхөн нэг нь "trialing" мөрийг өөрчилж чадна
    const activated = await tx
      .update(subscriptions)
      .set({ status: "active", periodStart: now, periodEnd, updatedAt: now })
      .where(
        and(
          eq(subscriptions.id, subscriptionId),
          eq(subscriptions.tenantId, tenantId),
          eq(subscriptions.status, "trialing"),
        ),
      )
      .returning({ id: subscriptions.id });
    if (activated.length === 0) return false;

    await tx.update(tenants).set({ plan, updatedAt: now }).where(eq(tenants.id, tenantId));
    await tx
      .update(paymentLogs)
      .set({
        status: "success",
        providerTxId: String(paidRows[0].payment_id),
        rawResponse: paymentResult,
      })
      .where(eq(paymentLogs.id, log.id));
    return true;
  });
}
