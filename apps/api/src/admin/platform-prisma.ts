import { Injectable } from '@nestjs/common';
import type { PrismaClient } from '../generated/prisma/client';
import { PrismaService } from '../tenancy/prisma.service';

/**
 * The only door to the BYPASSRLS connection (section 5.1). Only the `admin` module imports this file;
 * `no-platform-leak.spec.ts` fails the build when `forPlatform(` appears outside `src/admin`.
 * The connection opens on first use, so the API boots without `DATABASE_URL_ADMIN` and only the
 * admin routes fail (with a logged 500) when it is missing.
 */
@Injectable()
export class PlatformPrisma {
  constructor(private readonly prisma: PrismaService) {}

  get db(): PrismaClient {
    return this.prisma.forPlatform();
  }
}
