'use strict';

import express from 'express';
import {ArgsExpressType} from '../../types/ArgsExpressType';
import ChatMessage from '../../../static/js/ChatMessage';

const padManager = require('../../db/PadManager');
const authorManager = require('../../db/AuthorManager');
const exportHtml = require('../../utils/ExportHtml');
const padMessageHandler = require('../../handler/PadMessageHandler');
const socketio = require('./socketio');

const decodeEntities = (input: string): string => input
  .replace(/&nbsp;/g, ' ')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'")
  .replace(/&amp;/g, '&');

const stripTags = (input: string): string =>
  decodeEntities(input.replace(/<[^>]+>/g, ''));

/**
 * Convert Etherpad ExportHtml body HTML into clean Markdown.
 */
export const htmlToMarkdown = (fullHtml: string): string => {
  const bodyMatch = fullHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  let html = bodyMatch ? bodyMatch[1] : fullHtml;

  html = html
    .replace(/\r\n/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<a[^>]+href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href, label) => {
      const text = stripTags(label).trim() || href;
      return `[${text}](${decodeEntities(href)})`;
    })
    .replace(/<(strong|b)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi, (_m, _t, inner) => `**${stripTags(inner)}**`)
    .replace(/<(em|i)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi, (_m, _t, inner) => `*${stripTags(inner)}*`)
    .replace(/<(s|del|strike)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi, (_m, _t, inner) => `~~${stripTags(inner)}~~`)
    .replace(/<code(?:\s[^>]*)?>([\s\S]*?)<\/code>/gi, (_m, inner) => `\`${stripTags(inner)}\``)
    .replace(/<h([1-6])(?:\s[^>]*)?>([\s\S]*?)<\/h\1>/gi, (_m, lvl, inner) => {
      const hashes = '#'.repeat(Number(lvl));
      return `${hashes} ${stripTags(inner).trim()}\n`;
    });

  // Convert nested/flat <ul> and <ol> lists
  html = html.replace(/<ol(?:\s[^>]*)?>([\s\S]*?)<\/ol>/gi, (_m, inner) => {
    let idx = 1;
    return inner.replace(/<li(?:\s[^>]*)?>([\s\S]*?)<\/li>/gi, (_lm: string, liInner: string) =>
      `${idx++}. ${stripTags(liInner).trim()}\n`,
    );
  });
  html = html.replace(/<ul(?:\s[^>]*)?>([\s\S]*?)<\/ul>/gi, (_m, inner) =>
    inner.replace(/<li(?:\s[^>]*)?>([\s\S]*?)<\/li>/gi, (_lm: string, liInner: string) =>
      `- ${stripTags(liInner).trim()}\n`,
    ),
  );

  html = html
    .replace(/<\/(p|div|blockquote)>/gi, '\n')
    .replace(/<(p|div|blockquote)(?:\s[^>]*)?>/gi, '')
    .replace(/<[^>]+>/g, '');

  return decodeEntities(html)
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd() + '\n';
};

const computePadStats = (rawText: string) => {
  const clean = rawText.replace(/\n$/, '');
  const trimmed = clean.trim();
  const words = trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
  const chars = clean.length;
  const lines = clean ? clean.split('\n').length : 0;
  const snippet = trimmed.replace(/\s+/g, ' ').slice(0, 120);
  return {words, chars, lines, snippet};
};

const sanitizeAndValidatePadId = async (rawPadId: string): Promise<string | null> => {
  if (!rawPadId || typeof rawPadId !== 'string') return null;
  const sanitized = await padManager.sanitizePadId(rawPadId.trim());
  if (!sanitized || !padManager.isValidPadId(sanitized)) return null;
  return sanitized;
};

exports.expressCreateServer = (_hookName: string, args: ArgsExpressType, cb: Function) => {
  const app = args.app;
  const jsonParser = express.json({limit: '2mb'});

  app.get('/_acde/pads', async (_req: any, res: any) => {
    try {
      const {padIDs} = await padManager.listAllPads();
      const pads = await Promise.all((padIDs as string[]).map(async (padId: string) => {
        const pad = await padManager.getPad(padId);
        const revCount = pad.getHeadRevisionNumber();
        let lastEdited = Date.now();
        try {
          lastEdited = await pad.getRevisionDate(revCount);
        } catch (_e) { /* fallback */ }
        const stats = computePadStats(pad.text());
        return {
          padId,
          revCount,
          lastEdited,
          wordCount: stats.words,
          charCount: stats.chars,
          lineCount: stats.lines,
          snippet: stats.snippet,
        };
      }));
      pads.sort((a, b) => (b.lastEdited || 0) - (a.lastEdited || 0));
      res.json({ok: true, pads});
    } catch (err: any) {
      res.status(500).json({ok: false, error: err?.message || 'Failed to list pads'});
    }
  });

  app.post('/_acde/pads', jsonParser, async (req: any, res: any) => {
    try {
      const padId = await sanitizeAndValidatePadId(req.body?.padId);
      if (!padId) {
        return res.status(400).json({ok: false, error: 'Invalid padId'});
      }
      const initialText = typeof req.body?.text === 'string' ? req.body.text : undefined;
      const existed = await padManager.doesPadExist(padId);
      const pad = await padManager.getPad(padId, initialText);
      if (existed && typeof initialText === 'string') {
        await pad.setText(initialText);
        await padMessageHandler.updatePadClients(pad);
      }
      res.json({
        ok: true,
        padId,
        text: pad.text(),
        revCount: pad.getHeadRevisionNumber(),
      });
    } catch (err: any) {
      res.status(500).json({ok: false, error: err?.message || 'Failed to create pad'});
    }
  });

  app.get('/_acde/pads/:padId/text', async (req: any, res: any) => {
    try {
      const padId = await sanitizeAndValidatePadId(req.params.padId);
      if (!padId) return res.status(400).json({ok: false, error: 'Invalid padId'});
      if (!(await padManager.doesPadExist(padId))) {
        return res.status(404).json({ok: false, error: `Pad "${padId}" not found`});
      }
      const pad = await padManager.getPad(padId);
      res.json({
        ok: true,
        padId,
        text: pad.text(),
        revCount: pad.getHeadRevisionNumber(),
      });
    } catch (err: any) {
      res.status(500).json({ok: false, error: err?.message || 'Failed to read pad'});
    }
  });

  app.post('/_acde/pads/:padId/text', jsonParser, async (req: any, res: any) => {
    try {
      const padId = await sanitizeAndValidatePadId(req.params.padId);
      if (!padId) return res.status(400).json({ok: false, error: 'Invalid padId'});
      if (typeof req.body?.text !== 'string') {
        return res.status(400).json({ok: false, error: 'Missing text string'});
      }
      const pad = await padManager.getPad(padId);
      await pad.setText(req.body.text);
      await padMessageHandler.updatePadClients(pad);
      res.json({
        ok: true,
        padId,
        text: pad.text(),
        revCount: pad.getHeadRevisionNumber(),
      });
    } catch (err: any) {
      res.status(500).json({ok: false, error: err?.message || 'Failed to update pad'});
    }
  });

  app.post('/_acde/pads/:padId/duplicate', jsonParser, async (req: any, res: any) => {
    try {
      const srcPadId = await sanitizeAndValidatePadId(req.params.padId);
      const targetPadId = await sanitizeAndValidatePadId(req.body?.targetPadId);
      if (!srcPadId || !targetPadId) {
        return res.status(400).json({ok: false, error: 'Invalid source or target padId'});
      }
      if (srcPadId === targetPadId) {
        return res.status(400).json({ok: false, error: 'Target pad name must differ from source pad'});
      }
      if (!(await padManager.doesPadExist(srcPadId))) {
        return res.status(404).json({ok: false, error: `Source pad "${srcPadId}" not found`});
      }
      const overwrite = Boolean(req.body?.overwrite);
      if (!overwrite && (await padManager.doesPadExist(targetPadId))) {
        return res.status(409).json({ok: false, error: `Pad "${targetPadId}" already exists`});
      }
      const srcPad = await padManager.getPad(srcPadId);
      await srcPad.copy(targetPadId, overwrite);
      res.json({ok: true, sourcePadId: srcPadId, targetPadId});
    } catch (err: any) {
      res.status(500).json({ok: false, error: err?.message || 'Failed to duplicate pad'});
    }
  });

  app.delete('/_acde/pads/:padId', async (req: any, res: any) => {
    try {
      const padId = await sanitizeAndValidatePadId(req.params.padId);
      if (!padId) return res.status(400).json({ok: false, error: 'Invalid padId'});
      if (!(await padManager.doesPadExist(padId))) {
        return res.status(404).json({ok: false, error: `Pad "${padId}" not found`});
      }
      try {
        socketio.sockets?.in?.(padId)?.emit?.('message', {disconnect: 'deleted'});
      } catch (_e) { /* optional socket notify */ }
      await padManager.removePad(padId);
      res.json({ok: true, padId});
    } catch (err: any) {
      res.status(500).json({ok: false, error: err?.message || 'Failed to delete pad'});
    }
  });

  app.post('/_acde/pads/:padId/chat', jsonParser, async (req: any, res: any) => {
    try {
      const padId = await sanitizeAndValidatePadId(req.params.padId);
      if (!padId) return res.status(400).json({ok: false, error: 'Invalid padId'});
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!text) return res.status(400).json({ok: false, error: 'Chat message text is required'});
      const authorName = typeof req.body?.authorName === 'string' && req.body.authorName.trim()
        ? req.body.authorName.trim()
        : 'Assistant';
      const mapper = `acde:${authorName}`;
      const authorId = await authorManager.getAuthor4Token(mapper);
      await authorManager.setAuthorName(authorId, authorName);
      const chatMsg = new ChatMessage(text, authorId, Date.now());
      await padMessageHandler.sendChatMessageToPadClients(chatMsg, padId);
      res.json({ok: true, padId, text, authorName});
    } catch (err: any) {
      res.status(500).json({ok: false, error: err?.message || 'Failed to send chat message'});
    }
  });

  app.get('/_acde/pads/:padId/export-md', async (req: any, res: any) => {
    try {
      const padId = await sanitizeAndValidatePadId(req.params.padId);
      if (!padId) return res.status(400).send('Invalid padId');
      if (!(await padManager.doesPadExist(padId))) {
        return res.status(404).send(`Pad "${padId}" not found`);
      }
      const pad = await padManager.getPad(padId);
      const html = await exportHtml.getPadHTML(pad, undefined);
      const md = htmlToMarkdown(html);
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      if (req.query?.download === '1') {
        const safeName = padId.replace(/[^a-zA-Z0-9._-]/g, '_');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}.md"`);
      }
      res.send(md);
    } catch (err: any) {
      res.status(500).send(err?.message || 'Failed to export markdown');
    }
  });

  cb();
};
