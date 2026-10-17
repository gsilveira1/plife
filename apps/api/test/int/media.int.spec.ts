import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, createTestDatabase, registerTrainer } from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';

describe('media upload rules (review finding S7)', () => {
  let db: TestDatabase;
  let app: TestApp;
  let trainer: TrainerSession;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db);
    trainer = await registerTrainer(app.http, 'media-rules');
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  const upload = (body: object) =>
    request(app.http)
      .post('/v1/media/uploads')
      .set('Authorization', `Bearer ${trainer.accessToken}`)
      .send(body);

  it('refuses a video for POSTURE_PHOTO with a validation error on contentType', async () => {
    const response = await upload({
      purpose: 'POSTURE_PHOTO',
      contentType: 'video/mp4',
      sizeBytes: 3,
    }).expect(400);
    expect(response.body.code).toBe('VALIDATION_FAILED');
    expect(response.body.errors[0].path).toBe('contentType');
  });

  it('refuses the EXERCISE_MEDIA purpose with a validation error on purpose', async () => {
    const response = await upload({
      purpose: 'EXERCISE_MEDIA',
      contentType: 'image/png',
      sizeBytes: 3,
    }).expect(400);
    expect(response.body.code).toBe('VALIDATION_FAILED');
    expect(response.body.errors[0].path).toBe('purpose');
  });

  it('issues a target for a posture photo image', async () => {
    await upload({ purpose: 'POSTURE_PHOTO', contentType: 'image/webp', sizeBytes: 3 }).expect(201);
  });
});
