import { PrismaClient, SenderProvider } from '@prisma/client';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const demoUser = await prisma.user.upsert({
    where: { email: 'demo@reachinbox.local' },
    update: { name: 'ReachInbox Demo User' },
    create: {
      email: 'demo@reachinbox.local',
      name: 'ReachInbox Demo User',
    },
  });

  await prisma.senderAccount.upsert({
    where: {
      userId_email: {
        userId: demoUser.id,
        email: 'sender@reachinbox.local',
      },
    },
    update: {
      displayName: 'Demo Sender',
      isActive: true,
    },
    create: {
      userId: demoUser.id,
      email: 'sender@reachinbox.local',
      displayName: 'Demo Sender',
      provider: SenderProvider.ETHEREAL,
      maxEmailsPerHour: 50,
    },
  });

  console.log('[Seed] Idempotent development seed completed.');
}

main()
  .catch((error: unknown) => {
    console.error('[Seed] Failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
