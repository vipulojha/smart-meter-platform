import { describe, expect, test, vi } from 'vitest';
import { createPasswordResetEmailService } from './passwordResetEmailService.js';

describe('password reset Gmail delivery', () => {
  test('remains dormant when mail delivery is disabled', async () => {
    const transportFactory = vi.fn();
    const service = createPasswordResetEmailService({ enabled: false }, transportFactory);

    expect(await service.send({ email: 'analyst@example.test', token: 'secret-token' })).toEqual({ sent: false });
    expect(transportFactory).not.toHaveBeenCalled();
  });

  test('builds a one-hour reset email through Gmail when enabled', async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: 'mail-1' });
    const transportFactory = vi.fn(() => ({ sendMail }));
    const service = createPasswordResetEmailService({
      enabled: true,
      user: 'sender@gmail.com',
      appPassword: ['app', 'password'].join('-'),
      from: 'sender@gmail.com',
      clientUrl: 'http://localhost:5173',
    }, transportFactory);

    await expect(service.send({ email: 'analyst@example.test', token: 'secret-token' })).resolves.toEqual({ sent: true });
    expect(transportFactory).toHaveBeenCalledWith({
      service: 'gmail',
      auth: { user: 'sender@gmail.com', pass: ['app', 'password'].join('-') },
    });
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({
      from: 'sender@gmail.com',
      to: 'analyst@example.test',
      subject: 'Reset your Smart Meter Analytics password',
      text: expect.stringContaining('http://localhost:5173/reset-password?token=secret-token'),
    }));
  });
});
