import { SetMetadata } from '@nestjs/common';

export const AUDITED_KEY = 'personallife:audited';

/** Marks a sensitive route. The `AuditInterceptor` writes a row with this action after a success. */
export const Audited = (action: string) => SetMetadata(AUDITED_KEY, action);
