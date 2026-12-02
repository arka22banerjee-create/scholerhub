import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter;
  private readonly webUrl: string;
  private readonly isLocalProdFallback: boolean;

  constructor(private readonly configService: ConfigService) {
    const host = this.configService.getOrThrow<string>('SMTP_HOST');
    const port = this.configService.getOrThrow<number>('SMTP_PORT');
    const nodeEnv = this.configService.get<string>('NODE_ENV', 'development');
    this.webUrl = this.configService.getOrThrow<string>('WEB_URL').replace(/\/$/, '');
    this.isLocalProdFallback = nodeEnv === 'production' && (host === 'localhost' || host === '127.0.0.1');

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure: false,
    });
  }

  private async deliverMail(message: Parameters<Transporter['sendMail']>[0]): Promise<void> {
    try {
      await this.transporter.sendMail(message);
    } catch (err) {
      if (this.isLocalProdFallback) {
        const recipient =
          typeof message.to === 'string' ? message.to : JSON.stringify(message.to ?? '');
        this.logger.warn(
          `SMTP relay (${recipient}) skipped because no SMTP server is configured: ${err instanceof Error ? err.message : String(err)}`,
        );
        return;
      }
      throw err;
    }
  }

  async sendPasswordReset(email: string, name: string, rawToken: string): Promise<void> {
    const resetUrl = `${this.webUrl}/reset?token=${encodeURIComponent(rawToken)}`;
    await this.deliverMail({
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
    await this.deliverMail({
      from: 'ScholarHub <no-reply@scholarhub.test>',
      to: params.to,
      subject: params.subject,
      text: params.text,
      ...(params.html ? { html: params.html } : {}),
    });
    this.logger.debug(`Sent notification email "${params.subject}" to ${params.to}`);
  }
}
