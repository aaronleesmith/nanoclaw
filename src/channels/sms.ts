import crypto from 'crypto';
import http from 'http';
import { URL } from 'url';

import { ASSISTANT_NAME } from '../config.js';
import { logger } from '../logger.js';
import {
  Channel,
  OnChatMetadata,
  OnInboundMessage,
  RegisteredGroup,
} from '../types.js';

export interface SmsChannelOpts {
  onMessage: OnInboundMessage;
  onChatMetadata: OnChatMetadata;
  registeredGroups: () => Record<string, RegisteredGroup>;
}

/**
 * SMS channel using Twilio.
 *
 * Sends messages via the Twilio REST API (no SDK needed — just fetch).
 * Receives messages via a lightweight HTTP webhook server that Twilio POSTs to.
 *
 * Required .env vars:
 *   TWILIO_ACCOUNT_SID   — your Twilio Account SID
 *   TWILIO_AUTH_TOKEN     — your Twilio Auth Token
 *   TWILIO_PHONE_NUMBER   — your Twilio phone number (E.164 format, e.g. +15551234567)
 *   SMS_WEBHOOK_PORT      — port for the inbound webhook server (default: 3141)
 */
export class SmsChannel implements Channel {
  name = 'sms';

  private opts: SmsChannelOpts;
  private accountSid: string;
  private authToken: string;
  private twilioNumber: string;
  private webhookPort: number;
  private server: http.Server | null = null;
  private connected = false;

  constructor(
    config: {
      accountSid: string;
      authToken: string;
      twilioNumber: string;
      webhookPort?: number;
    },
    opts: SmsChannelOpts,
  ) {
    this.accountSid = config.accountSid;
    this.authToken = config.authToken;
    this.twilioNumber = config.twilioNumber;
    this.webhookPort = config.webhookPort || 3141;
    this.opts = opts;
  }

  async connect(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.server = http.createServer((req, res) => {
        this.handleWebhook(req, res);
      });

      this.server.on('error', (err) => {
        logger.error({ err }, 'SMS webhook server error');
        if (!this.connected) reject(err);
      });

      this.server.listen(this.webhookPort, () => {
        this.connected = true;
        logger.info(
          { port: this.webhookPort },
          'SMS webhook server listening',
        );
        console.log(`\n  SMS channel active on port ${this.webhookPort}`);
        console.log(
          `  Configure your Twilio webhook URL to: http://<your-host>:${this.webhookPort}/sms\n`,
        );
        resolve();
      });
    });
  }

  async sendMessage(jid: string, text: string): Promise<void> {
    const toNumber = jid.replace(/^sms:/, '');

    // Twilio SMS limit is ~1600 chars (10 segments). Split if needed.
    const MAX_LENGTH = 1600;
    const chunks =
      text.length <= MAX_LENGTH
        ? [text]
        : Array.from({ length: Math.ceil(text.length / MAX_LENGTH) }, (_, i) =>
            text.slice(i * MAX_LENGTH, (i + 1) * MAX_LENGTH),
          );

    for (const chunk of chunks) {
      try {
        const body = new URLSearchParams({
          To: toNumber,
          From: this.twilioNumber,
          Body: chunk,
        });

        const url = `https://api.twilio.com/2010-04-01/Accounts/${this.accountSid}/Messages.json`;
        const auth = Buffer.from(
          `${this.accountSid}:${this.authToken}`,
        ).toString('base64');

        const response = await fetch(url, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: body.toString(),
        });

        if (!response.ok) {
          const errBody = await response.text();
          logger.error(
            { jid, status: response.status, body: errBody },
            'Twilio API error',
          );
        } else {
          logger.info({ jid, length: chunk.length }, 'SMS sent');
        }
      } catch (err) {
        logger.error({ jid, err }, 'Failed to send SMS');
      }
    }
  }

  isConnected(): boolean {
    return this.connected;
  }

  ownsJid(jid: string): boolean {
    return jid.startsWith('sms:');
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    if (this.server) {
      return new Promise((resolve) => {
        this.server!.close(() => {
          logger.info('SMS webhook server stopped');
          resolve();
        });
      });
    }
  }

  /**
   * Handle inbound Twilio webhook POST.
   * Twilio sends form-encoded data with fields like From, Body, MessageSid, etc.
   */
  private handleWebhook(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): void {
    const url = new URL(req.url || '/', `http://localhost:${this.webhookPort}`);

    // Health check
    if (req.method === 'GET' && url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok');
      return;
    }

    // Only accept POST to /sms
    if (req.method !== 'POST' || url.pathname !== '/sms') {
      res.writeHead(404);
      res.end();
      return;
    }

    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      // Guard against oversized payloads
      if (body.length > 65536) {
        res.writeHead(413);
        res.end();
        req.destroy();
      }
    });

    req.on('end', () => {
      try {
        const params = new URLSearchParams(body);
        const from = params.get('From') || '';
        const messageBody = params.get('Body') || '';
        const messageSid = params.get('MessageSid') || crypto.randomUUID();

        if (!from || !messageBody) {
          // Respond with empty TwiML so Twilio doesn't retry
          res.writeHead(200, { 'Content-Type': 'text/xml' });
          res.end('<Response></Response>');
          return;
        }

        const chatJid = `sms:${from}`;
        const timestamp = new Date().toISOString();
        const senderName = from; // Phone number as name — no name available via SMS

        // Notify metadata for chat discovery (SMS is always 1-to-1)
        this.opts.onChatMetadata(chatJid, timestamp, from, 'sms', false);

        // Only deliver to registered groups
        const group = this.opts.registeredGroups()[chatJid];
        if (group) {
          this.opts.onMessage(chatJid, {
            id: messageSid,
            chat_jid: chatJid,
            sender: from,
            sender_name: senderName,
            content: messageBody,
            timestamp,
            is_from_me: false,
          });
          logger.info({ chatJid, sender: from }, 'SMS message stored');
        } else {
          logger.debug({ chatJid }, 'Message from unregistered SMS number');
        }

        // Respond with empty TwiML — we send replies via the REST API, not inline
        res.writeHead(200, { 'Content-Type': 'text/xml' });
        res.end('<Response></Response>');
      } catch (err) {
        logger.error({ err }, 'Error processing SMS webhook');
        res.writeHead(500);
        res.end();
      }
    });
  }
}
