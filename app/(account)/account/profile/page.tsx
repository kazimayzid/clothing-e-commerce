import ProfileSettingsClient from "@/components/account/ProfileSettingsClient";
import { requireCustomer } from "@/lib/dal";
import { prisma } from "@/lib/prisma";

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ deletionReauth?: string | string[] }> }) {
  const session = await requireCustomer();
  const query = await searchParams;
  const user = await prisma.user.findUniqueOrThrow({ where: { id: session.user.id }, select: { id: true, name: true, email: true, emailVerified: true, createdAt: true, customerProfile: { select: { phone: true } }, accounts: { select: { providerId: true, password: true } } } });
  const deletionReauth = Array.isArray(query.deletionReauth) ? null : query.deletionReauth;
  const providers = [...new Set(user.accounts.filter(({ providerId, password }) => providerId !== "credential" || Boolean(password)).map(({ providerId }) => providerId))];
  return <ProfileSettingsClient profile={{ id: user.id, name: user.name, email: user.email, emailVerified: user.emailVerified, createdAt: user.createdAt.toISOString(), phone: user.customerProfile?.phone ?? "", providers }} deletionReauth={deletionReauth === "failed" ? deletionReauth : null} />;
}
