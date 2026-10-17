import { afterEach, describe, expect, it, vi } from 'vitest';
import { malformedHashCounter, PasswordService } from './password.service';

afterEach(() => vi.restoreAllMocks());

describe('PasswordService.verify (A11)', () => {
  it('treats a malformed hash as a mismatch and counts it', async () => {
    const counter = vi.spyOn(malformedHashCounter, 'add');
    const passwords = new PasswordService();
    await expect(passwords.verify('not-an-argon2-hash', 'secret')).resolves.toBe(false);
    expect(counter).toHaveBeenCalledWith(1);
  });

  it('verifies a real hash and does not count it', async () => {
    const counter = vi.spyOn(malformedHashCounter, 'add');
    const passwords = new PasswordService();
    const hash = await passwords.hash('secret');
    await expect(passwords.verify(hash, 'secret')).resolves.toBe(true);
    await expect(passwords.verify(hash, 'other')).resolves.toBe(false);
    expect(counter).not.toHaveBeenCalled();
  });
});
