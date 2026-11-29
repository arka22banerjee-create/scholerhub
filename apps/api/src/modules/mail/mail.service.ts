import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter;
  private readonly webUrl: string;

  constructor(private readonly configService: ConfigService) {
    const host = this.configService.getOrThrow<string>('SMTP_HOST');
    const port = this.configService.getOrThrow<number>('SMTP_PORT');
    this.webUrl = this.configService.getOrThrow<string>('WEB_URL').replace(/\/$/, '');

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure: false,
    });
  }

  async sendPasswordReset(email: string, name: string, rawToken: string): Promise<void> {
    const resetUrl = `${this.webUrl}/reset?token=${encodeURIComponent(rawToken)}`;
    await this.transporter.sendMail({
      from: 'ScholarHub <no-reply@scholarhub.test>',
      to: email,
      subject: 'Reset your ScholarHub password',
      text: [
        `Hello ${name},`,
        '',
        'A password reset was requested for your ScholarHub account.',
        `Reset your password using this single-use link (valid for 1 hour): ${resetUrl}`,
        '',
        'If you did not request this, you can safely ignore this message.',
      ].join('\n'),
      html: `<p>Hello ${name},</p><p>A password reset was requested for your ScholarHub account.</p><p><a href="${resetUrl}">Reset your password</a> (single-use link, valid for 1 hour).</p><p>If you did not request this, you can safely ignore this message.</p>`,
    });
    this.logger.debug(`Sent password reset email to ${email}`);
  }

  async sendNotificationEmail(params: {
    to: string;
    subject: string;
    text: string;
    html?: string;
  }): Promise<void> {
    await this.transporter.sendMail({
      from: 'ScholarHub <no-reply@scholarhub.test>',
      to: params.to,
      subject: params.subject,
      text: params.text,
      ...(params.html ? { html: params.html } : {}),
    });
    this.logger.debug(`Sent notification email "${params.subject}" to ${params.to}`);
  }
}
