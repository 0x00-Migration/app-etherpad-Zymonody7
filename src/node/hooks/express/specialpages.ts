'use strict';

import path from 'node:path';
const eejs = require('../../eejs')
import fs from 'node:fs';
const fsp = fs.promises;
const toolbar = require('../../utils/toolbar');
const hooks = require('../../../static/js/pluginfw/hooks');
import settings, {getEpVersion} from '../../utils/Settings';
import {ensureAuthorTokenCookie} from '../../utils/ensureAuthorTokenCookie';
import util from 'node:util';
const webaccess = require('./webaccess');
const plugins = require('../../../static/js/pluginfw/plugin_defs');
const i18n = require('../i18n');
import {renderSocialMeta} from '../../utils/socialMeta';

import {ArgsExpressType} from "../../types/ArgsExpressType";
import prometheus from "../../prometheus";

let ioI: { sockets: { sockets: any[]; }; } | null = null

// Shared sanitizer for the `x-proxy-path` header. See the helper for the
// allowed character class and the protocol-relative / traversal rejection
// rules. Reused by admin.ts so both call sites share one definition.
import {sanitizeProxyPath} from '../../utils/sanitizeProxyPath';

// Public routes echo the proxy-path headers into rendered URLs, social-preview
// metadata, manifest links and the legacy timeslider redirect. Advertise the
// headers in Vary so a shared cache/CDN in front of Etherpad keys on them and
// can't serve a proxy-path injected by one client to another (cache poisoning).
// Mirrors the admin-route fix in admin.ts (GHSA-fjgc-3mj7-8rg8).
//
// Only vary on the headers sanitizeProxyPath() actually consults for the
// current config: x-proxy-path is always honored, but x-forwarded-prefix and
// x-ingress-path are ignored unless trustProxy is enabled — varying on them
// then would only fragment shared caches without affecting the response.
const varyOnProxyPath = (res: any) => {
  res.vary('x-proxy-path');
  if (settings.trustProxy) res.vary(['x-forwarded-prefix', 'x-ingress-path']);
};


exports.socketio = (hookName: string, {io}: any) => {
  ioI = io
}


exports.expressPreSession = async (hookName:string, {app}:ArgsExpressType) => {
  // This endpoint is intended to conform to:
  // https://www.ietf.org/archive/id/draft-inadarei-api-health-check-06.html
  app.get('/health', (req:any, res:any) => {
    res.set('Content-Type', 'application/health+json');
    res.json({
      status: 'pass',
      releaseId: getEpVersion(),
    });
  });

  if (settings.enableMetrics) {
    app.get('/stats', (req:any, res:any) => {
      res.json(require('../../stats').toJSON());
    });

    app.get('/stats/prometheus', async (req, res) => {
      const metrics = await prometheus()
      res.setHeader('Content-Type', metrics.contentType)
      res.send(await metrics.metrics())
    })
  }


  app.get('/javascript', (req:any, res:any) => {
    res.send(eejs.require('ep_etherpad-lite/templates/javascript.html', {req}));
  });

  app.get('/robots.txt', (req:any, res:any) => {
    if (!settings.skinName) {
      // if no skin is set, send the default robots.txt
      return res.sendFile(path.join(settings.root, 'src', 'static', 'robots.txt'));
    }
    let filePath =
      path.join(settings.root, 'src', 'static', 'skins', settings.skinName, 'robots.txt');
    res.sendFile(filePath, (err:any) => {
      // there is no custom robots.txt, send the default robots.txt which dissallows all
      if (err) {
        filePath = path.join(settings.root, 'src', 'static', 'robots.txt');
        res.sendFile(filePath);
      }
    });
  });

  app.get('/favicon.ico', (req:any, res:any, next:Function) => {
    (async () => {
      /*
        If this is a url we simply redirect to that one.
       */
      if (settings.favicon && settings.favicon.startsWith('http')) {
        res.redirect(settings.favicon);
        res.send();
        return;
      }


      const fns = [
        ...(settings.favicon ? [path.resolve(settings.root, settings.favicon)] : []),
        settings.skinName && path.join(settings.root, 'src', 'static', 'skins', settings.skinName, 'favicon.ico'),
        path.join(settings.root, 'src', 'static', 'favicon.ico'),
      ].filter(f=>f != null);
      for (const fn of fns) {
        try {
          await fsp.access(fn, fs.constants.R_OK);
        } catch (err) {
          continue;
        }
        res.setHeader('Cache-Control', `public, max-age=${settings.maxAge}`);
        await util.promisify(res.sendFile.bind(res))(fn);
        return;
      }
      next();
    })().catch((err) => next(err || new Error(err)));
  });
};



exports.expressCreateServer = async (_hookName: string, args: ArgsExpressType, cb: Function) => {
  const prebuiltDir = path.join(settings.root, 'src', 'static', 'prebuilt');
  const padBundle = await fsp.readFile(path.join(prebuiltDir, 'padbootstrap.min.js'), 'utf8');
  const timeSliderBundle = await fsp.readFile(path.join(prebuiltDir, 'timesliderbootstrap.min.js'), 'utf8');
  const indexBundle = await fsp.readFile(path.join(prebuiltDir, 'indexbootstrap.min.js'), 'utf8');

  const fileNamePad = `padbootstrap-${settings.randomVersionString}.min.js`;
  const fileNameTimeSlider = `timeSliderBootstrap-${settings.randomVersionString}.min.js`;
  const fileNameIndex = `indexBootstrap-${settings.randomVersionString}.min.js`;

  args.app.get('/' + fileNamePad, (_req, res) => {
    res.header('Content-Type', 'application/javascript');
    res.send(padBundle);
  });

  args.app.get('/' + fileNameIndex, (_req, res) => {
    res.header('Content-Type', 'application/javascript');
    res.send(indexBundle);
  });

  args.app.get('/' + fileNameTimeSlider, (_req, res) => {
    res.header('Content-Type', 'application/javascript');
    res.send(timeSliderBundle);
  });

  // serve index.html under /
  args.app.get('/', (req: any, res: any) => {
    const proxyPath = sanitizeProxyPath(req);
    varyOnProxyPath(res);
    const socialMetaHtml = renderSocialMeta({
      req, settings, availableLangs: i18n.availableLangs, locales: i18n.locales, kind: 'home',
      proxyPath,
    });
    res.send(eejs.require('ep_etherpad-lite/templates/index.html', {req, settings, entrypoint: './' + fileNameIndex, socialMetaHtml, proxyPath}));
  });

  // serve pad.html under /p
  args.app.get('/p/:pad', (req: any, res: any, next: Function) => {
    ensureAuthorTokenCookie(req, res, settings);
    const isReadOnly = !webaccess.userCanModify(req.params.pad, req);

    hooks.callAll('padInitToolbar', {
      toolbar,
      isReadOnly
    });

    const proxyPath = sanitizeProxyPath(req);
    varyOnProxyPath(res);
    const socialMetaHtml = renderSocialMeta({
      req, settings, availableLangs: i18n.availableLangs, locales: i18n.locales, kind: 'pad', padName: req.params.pad,
      proxyPath,
    });
    const content = eejs.require('ep_etherpad-lite/templates/pad.html', {
      req,
      toolbar,
      isReadOnly,
      entrypoint: '../' + fileNamePad,
      settings: settings.getPublicSettings(),
      socialMetaHtml,
      proxyPath,
    });
    res.send(content);
  });

  // serve timeslider.html under /p/$padname/timeslider
  args.app.get('/p/:pad/timeslider', (req: any, res: any, next: Function) => {
    if (req.query.embed !== '1') {
      const proxyPath = sanitizeProxyPath(req);
      varyOnProxyPath(res);
      return res.redirect(302, `${proxyPath}/p/${encodeURIComponent(req.params.pad)}`);
    }
    ensureAuthorTokenCookie(req, res, settings);
    hooks.callAll('padInitToolbar', {
      toolbar,
    });

    const proxyPath = sanitizeProxyPath(req);
    varyOnProxyPath(res);
    const socialMetaHtml = renderSocialMeta({
      req, settings, availableLangs: i18n.availableLangs, locales: i18n.locales, kind: 'timeslider', padName: req.params.pad,
      proxyPath,
    });
    res.send(eejs.require('ep_etherpad-lite/templates/timeslider.html', {
      req,
      toolbar,
      embed: true,
      entrypoint: '../../' + fileNameTimeSlider,
      settings: settings.getPublicSettings(),
      socialMetaHtml,
      proxyPath,
    }));
  });

  // The client occasionally polls this endpoint to get an updated expiration for the express_sid
  // cookie. This handler must be installed after the express-session middleware.
  args.app.put('/_extendExpressSessionLifetime', (req: any, res: any) => {
    // express-session automatically calls req.session.touch() so we don't need to do it here.
    res.json({status: 'ok'});
  });
};
