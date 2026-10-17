import { Injectable } from '@nestjs/common';

/** Clock port. Tests replace it to control the lock windows without real waits. */
@Injectable()
export class Clock {
  now(): Date {
    return new Date();
  }
}
