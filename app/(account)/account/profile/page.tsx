import ProfileSettingsClient from "@/components/account/ProfileSettingsClient";
import { requireCustomer } from "@/lib/dal";
import { prisma } from "@/lib/prisma";

export default async function ProfilePage() {
  const session = await requireCustomer();
  const user = await prisma.user.findUniqueOrThrow({ where: { id: session.user.id }, select: { id: true, name: true, email: true, emailVerified: true, createdAt: true, customerProfile: { select: { phone: true } } } });
  return <ProfileSettingsClient profile={{ id: user.id, name: user.name, email: user.email, emailVerified: user.emailVerified, createdAt: user.createdAt.toISOString(), phone: user.customerProfile?.phone ?? "" }} />;
}
