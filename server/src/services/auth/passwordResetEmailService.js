import nodemailer from 'nodemailer';
import { URL } from 'node:url';

export function createPasswordResetEmailService(config = { enabled: false }, transportFactory = nodemailer.createTransport) {
  if (!config.enabled) {
    return { enabled: false, send: async () => ({ sent: false }) };
  }

  const transport = transportFactory({
    service: 'gmail',
    auth: {
      user: config.user,
      pass: config.appPassword,
    },
  });

  return {
    enabled: true,
    async send({ email, token }) {
      const resetUrl = new URL('/reset-password', config.clientUrl);
      resetUrl.searchParams.set('token', token);

      await transport.sendMail({
        from: config.from,
        to: email,
        subject: 'Reset your Smart Meter Analytics password',
        text: `Use this single-use link within 1 hour to reset your password:\n\n${resetUrl.toString()}\n\nIf you did not request this change, you can ignore this email.`,
      });

      return { sent: true };
    },
  };
}
