import { Injectable } from '@nestjs/common';
import type { UpdateProfileRequest, UserProfile } from '@personallife/contracts';
import { UnauthenticatedError } from '../common/errors/domain-error';
import { PrismaService } from '../tenancy/prisma.service';

/** The columns of the profile. Notices plan, step 6: `urgentNoticeEmail` is the switch of the account page. */
const PROFILE_SELECT = {
  id: true,
  email: true,
  name: true,
  mfaEnabled: true,
  createdAt: true,
  urgentNoticeEmail: true,
} as const;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async profile(userId: string): Promise<UserProfile> {
    const user = await this.prisma.base.user.findUnique({
      where: { id: userId },
      select: PROFILE_SELECT,
    });
    if (!user) throw new UnauthenticatedError('User no longer exists');
    return { ...user, createdAt: user.createdAt.toISOString() };
  }

  /** A field that is not in the body does not change (`urgentNoticeEmail` is optional). */
  async updateProfile(userId: string, input: UpdateProfileRequest): Promise<UserProfile> {
    const user = await this.prisma.base.user.update({
      where: { id: userId },
      data: {
        name: input.name,
        ...(input.urgentNoticeEmail === undefined
          ? {}
          : { urgentNoticeEmail: input.urgentNoticeEmail }),
      },
      select: PROFILE_SELECT,
    });
    return { ...user, createdAt: user.createdAt.toISOString() };
  }
}
