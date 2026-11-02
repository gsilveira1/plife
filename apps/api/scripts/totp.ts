import { generate } from 'otplib';

// DEV_ADMIN_TOTP_SECRET defined in prisma/seeds/seed-dev.ts
const DEFAULT_DEV_ADMIN_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

async function main(): Promise<void> {
  const secret = process.argv[2] || DEFAULT_DEV_ADMIN_SECRET;
  const token = await generate({ secret });
  process.stdout.write(`\n🔑 MFA TOTP Token: \x1b[1m\x1b[32m${token}\x1b[0m (Secret: ${secret})\n\n`);
}

main().catch((err: unknown) => {
  process.stderr.write(`${String(err)}\n`);
  process.exit(1);
});
