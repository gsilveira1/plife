import { CreateUploadRequest, UploadTarget } from '@personallife/contracts';
import { createZodDto } from '../common/zod-dto';

export class CreateUploadDto extends createZodDto(CreateUploadRequest) {}
export class UploadTargetDto extends createZodDto(UploadTarget) {}
