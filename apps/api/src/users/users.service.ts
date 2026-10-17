import { Injectable } from '@nestjs/common';
import type { UpdateProfileRequest, UserProfile } from '@personallife/contracts';
import { UnauthenticatedError } from '../common/errors/domain-error';
import { PrismaService } from '../tenancy/prisma.service';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async profile(userId: string): Promise<UserProfile> {
    const user = await this.prisma.base.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, mfaEnabled: true, createdAt: true },
    });
    if (!user) throw new UnauthenticatedError('User no longer exists');
    return { ...user, createdAt: user.createdAt.toISOString() };
  }

  async updateProfile(userId: string, input: UpdateProfileRequest): Promise<UserProfile> {
    const user = await this.prisma.base.user.update({
      where: { id: userId },
      data: { name: input.name },
      select: { id: true, email: true, name: true, mfaEnabled: true, createdAt: true },
    });
    return { ...user, createdAt: user.createdAt.toISOString() };
  }
}
