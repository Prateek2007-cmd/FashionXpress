import { and, eq } from "drizzle-orm";
import { db, notificationsTable, usersTable } from "@workspace/db";

/**
 * Insert a notification once. Order titles carry the unique order number,
 * so an identical (user, title, message) row means this event already
 * notified (payment verify retry, webhook + verify race, re-assign, …).
 */
export async function notifyOnce(
  userId: number | null | undefined,
  title: string,
  message: string,
): Promise<void> {
  if (!userId) return;
  try {
    const [existing] = await db
      .select({ id: notificationsTable.id })
      .from(notificationsTable)
      .where(
        and(
          eq(notificationsTable.userId, userId),
          eq(notificationsTable.title, title),
          eq(notificationsTable.message, message),
        ),
      )
      .limit(1);
    if (existing) return;
    await db.insert(notificationsTable).values({ userId, title, message });
  } catch {
    // Notifications must never break order flow.
  }
}

export async function notifyAdmins(title: string, message: string): Promise<void> {
  try {
    const admins = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(eq(usersTable.role, "admin"));
    await Promise.all(admins.map((a) => notifyOnce(a.id, title, message)));
  } catch {
    // best-effort
  }
}
