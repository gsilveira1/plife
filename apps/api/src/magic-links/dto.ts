import { ConsentRequest, SetPinRequest, UnlockRequest } from '@personallife/contracts';
import { createZodDto } from 'nestjs-zod';

export class UnlockDto extends createZodDto(UnlockRequest) {}
export class ConsentDto extends createZodDto(ConsentRequest) {}
export class SetPinDto extends createZodDto(SetPinRequest) {}
