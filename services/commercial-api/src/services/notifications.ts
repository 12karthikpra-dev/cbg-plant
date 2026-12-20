import crypto from 'node:crypto';
import type { DbClient } from '@cbg/database';

export interface NotificationChannelConfig {
  resendApiKey?: string;
  emailFrom?: string;
  msg91AuthKey?: string;
  whatsappAccessToken?: string;
}

export class NotificationService {
  constructor(
    private readonly db: DbClient,
    private readonly cfg: NotificationChannelConfig
  ) {}

  async notify(params: {
    userId?: string | null;
    organizationId?: string | null;
    recipientEmail?: string;
    eventType: string;
    title: string;
    body: string;
    dedupKey: string;
  }): Promise<void> {
    // 1. Always create idempotent in-app notification
    await this.db.query(
      `INSERT INTO notifications (id, recipient_user_id, organization_id, channel, event_type, title, body, dedup_key, status)
       VALUES ($1, $2, $3, 'IN_APP', $4, $5, $6, $7, 'UNREAD')
       ON CONFLICT (dedup_key) DO NOTHING`,
      [
        crypto.randomUUID(),
        params.userId || null,
        params.organizationId || null,
        params.eventType,
        params.title,
        params.body,
        params.dedupKey,
      ]
    );

    if (!params.userId || !params.recipientEmail) return;

    // 2. Check user communication preferences before attempting external channels
    const prefRes = await this.db.query<{
      email_enabled: boolean;
      sms_enabled: boolean;
      whatsapp_enabled: boolean;
    }>('SELECT email_enabled, sms_enabled, whatsapp_enabled FROM notification_preferences WHERE user_id = $1', [
      params.userId,
    ]);
    const emailEnabled = prefRes.rows[0]?.email_enabled ?? true;
    if (!emailEnabled) return;

    const emailDedup = `${params.dedupKey}:EMAIL`;
    if (!this.cfg.resendApiKey) {
      await this.db.query(
        `INSERT INTO notifications (id, recipient_user_id, organization_id, channel, event_type, title, body, dedup_key, status)
         VALUES ($1, $2, $3, 'EMAIL', $4, $5, $6, $7, 'DISABLED_NO_CREDS')
         ON CONFLICT (dedup_key) DO NOTHING`,
        [
          crypto.randomUUID(),
          params.userId,
          params.organizationId || null,
          params.eventType,
          params.title,
          params.body,
          emailDedup,
        ]
      );
      return;
    }

    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.cfg.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: this.cfg.emailFrom || 'noreply@greengridbio.in',
          to: [params.recipientEmail],
          subject: `[GreenGrid BioEnergy] ${params.title}`,
          text: params.body,
        }),
      });
      await this.db.query(
        `INSERT INTO notifications (id, recipient_user_id, organization_id, channel, event_type, title, body, dedup_key, status)
         VALUES ($1, $2, $3, 'EMAIL', $4, $5, $6, $7, $8)
         ON CONFLICT (dedup_key) DO NOTHING`,
        [
          crypto.randomUUID(),
          params.userId,
          params.organizationId || null,
          params.eventType,
          params.title,
          params.body,
          emailDedup,
          res.ok ? 'SENT' : 'FAILED',
        ]
      );
    } catch {
      await this.db.query(
        `INSERT INTO notifications (id, recipient_user_id, organization_id, channel, event_type, title, body, dedup_key, status)
         VALUES ($1, $2, $3, 'EMAIL', $4, $5, $6, $7, 'FAILED')
         ON CONFLICT (dedup_key) DO NOTHING`,
        [
          crypto.randomUUID(),
          params.userId,
          params.organizationId || null,
          params.eventType,
          params.title,
          params.body,
          emailDedup,
        ]
      );
    }
  }
}
