import { ConsentRequest, SetPinRequest, UnlockRequest } from '@personallife/contracts';
import { createZodDto } from '../common/zod-dto';

export class UnlockDto extends createZodDto(UnlockRequest) {}
export class ConsentDto extends createZodDto(ConsentRequest) {}
export class SetPinDto extends createZodDto(SetPinRequest) {}
