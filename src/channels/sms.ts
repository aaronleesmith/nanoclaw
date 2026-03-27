import http from 'http';
import { URL } from 'url';

import twilio from 'twilio';

import { ASSISTANT_NAME } from '../config.js';
import { logger } from '../logger.js';
import { Channel, OnInboundMessage, OnChatMetadata } from '../types.js';

export interface SmsChannelOpts {
  onMessage: OnInboundMessage;
  onChatMetadata: OnChatMetadata;
  accountSid: string;
  authToken: string;
  phoneNumber: string; // Twilio phone number (E.164, e.g. +15551234567)
  webhookPort: number;
  webhookPath?: string; // Default: /sms
}

/**
 * SMS channel using Twilio.
 *
 * Runs a small HTTP server to receive Twilio webhooks for inbound SMS.
 * Uses the Twilio REST API to send outbound messages.
 *
 * JID format: sms:+{phone} (e.g. sms:+15559876543)
 */
export class SmsChannel implements Channel {
  name = 'sms';

  private client: twilio.Twilio;
  private server!: http.Server;
  private connected = false;
  private opts: SmsChannelOpts;
  private webhookPath: string;
  constructor(opts: SmsChannelOpts) {
    this.opts = opts;
    this.client = twilio(opts.accountSid, opts.authToken);
    this.webhookPath = opts.webhookPath || '/sms';
  }

  async connect(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.server = http.createServer((req, res) => {
        this.handleRequest(req, res).catch((err) => {
          logger.error({ err }, 'SMS webhook handler error');
          res.writeHead(500);
          res.end();
        });
      });

      this.server.on('error', (err) => {
        logger.error({ err }, 'SMS webhook server error');
        if (!this.connected) reject(err);
      });

      this.server.listen(this.opts.webhookPort, () => {
        this.connected = true;
        logger.info(
          { port: this.opts.webhookPort, path: this.webhookPath },
          'SMS webhook server listening',
        );
        resolve();
      });
    });
  }

  async sendMessage(jid: string, text: string): Promise<void> {
    const phone = this.jidToPhone(jid);
    if (!phone) {
      logger.warn({ jid }, 'Cannot extract phone number from SMS JID');
      return;
    }

    // Prefix with assistant name so the sender knows who's speaking
    const prefixed = `${ASSISTANT_NAME}: ${text}`;

    // SMS has a 1600-char limit per segment. Split long messages.
    const segments = this.splitMessage(prefixed, 1550);

    for (const segment of segments) {
      try {
        await this.client.messages.create({
          body: segment,
          from: this.opts.phoneNumber,
          to: phone,
        });
        logger.info({ to: phone, length: segment.length }, 'SMS sent');
      } catch (err) {
        logger.error({ to: phone, err }, 'Failed to send SMS');
        throw err;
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
    return new Promise<void>((resolve) => {
      if (this.server) {
        this.server.close(() => resolve());
      } else {
        resolve();
      }
    });
  }

  // --- Internals ---

  private async handleRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    const url = new URL(
      req.url || '/',
      `http://localhost:${this.opts.webhookPort}`,
    );

    if (url.pathname !== this.webhookPath || req.method !== 'POST') {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    // Parse URL-encoded body
    const body = await this.readBody(req);
    const params = new URLSearchParams(body);

    const from = params.get('From');
    const msgBody = params.get('Body');
    const messageSid = params.get('MessageSid');

    if (!from || !msgBody) {
      logger.warn(
        { from, body: msgBody },
        'SMS webhook missing required fields',
      );
      res.writeHead(400);
      res.end('Missing From or Body');
      return;
    }

    const chatJid = this.phoneToJid(from);
    const timestamp = new Date().toISOString();

    logger.info({ from, length: msgBody.length }, 'Inbound SMS received');

    // Notify about chat metadata
    this.opts.onChatMetadata(chatJid, timestamp, `SMS ${from}`, 'sms', false);

    // Deliver the message
    this.opts.onMessage(chatJid, {
      id: messageSid || `sms-${Date.now()}`,
      chat_jid: chatJid,
      sender: from,
      sender_name: from,
      content: msgBody,
      timestamp,
      is_from_me: false,
      is_bot_message: false,
    });

    // Respond with empty TwiML (200 OK, no auto-reply)
    res.writeHead(200, { 'Content-Type': 'text/xml' });
    res.end('<Response></Response>');
  }

  private readBody(req: http.IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => resolve(Buffer.concat(chunks).toString()));
      req.on('error', reject);
    });
  }

  private phoneToJid(phone: string): string {
    return `sms:${phone}`;
  }

  private jidToPhone(jid: string): string | null {
    if (!jid.startsWith('sms:')) return null;
    return jid.slice(4); // Remove "sms:" prefix
  }

  private splitMessage(text: string, maxLen: number): string[] {
    if (text.length <= maxLen) return [text];
    const segments: string[] = [];
    let remaining = text;
    while (remaining.length > 0) {
      if (remaining.length <= maxLen) {
        segments.push(remaining);
        break;
      }
      // Try to split at a newline or space
      let splitAt = remaining.lastIndexOf('\n', maxLen);
      if (splitAt < maxLen * 0.5) splitAt = remaining.lastIndexOf(' ', maxLen);
      if (splitAt < maxLen * 0.5) splitAt = maxLen;
      segments.push(remaining.slice(0, splitAt));
      remaining = remaining.slice(splitAt).trimStart();
    }
    return segments;
  }
}
