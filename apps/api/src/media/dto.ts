import { CreateUploadRequest, UploadTarget } from '@personallife/contracts';
import { createZodDto } from 'nestjs-zod';

export class CreateUploadDto extends createZodDto(CreateUploadRequest) {}
export class UploadTargetDto extends createZodDto(UploadTarget) {}
