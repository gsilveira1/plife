import { SetMetadata } from '@nestjs/common';

export const PUBLIC_KEY = 'personallife:public';

/** Marks a route that needs no credentials (health, login, unlock). */
export const Public = () => SetMetadata(PUBLIC_KEY, true);
