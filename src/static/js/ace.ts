// @ts-nocheck
'use strict';
/**
 * This code is mostly from the old Etherpad. Please help us to comment this code.
 * This helps other people to understand this code better and helps them to improve it.
 * TL;DR COMMENTS ON THIS FILE ARE HIGHLY APPRECIATED
 */

/**
 * Copyright 2009 Google Inc.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS-IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// requires: top
// requires: undefined

const hooks = require('./pluginfw/hooks');
const makeCSSManager = require('./cssmanager').makeCSSManager;
const pluginUtils = require('./pluginfw/shared');
const ace2_inner = require('ep_etherpad-lite/static/js/ace2_inner')
import html10n from './vendors/html10n';
import {setAceDomHosts} from './ace_dom';
const debugLog = (...args) => {};
const cl_plugins = require('ep_etherpad-lite/static/js/pluginfw/client_plugins')
const rJQuery = require('ep_etherpad-lite/static/js/rjquery')
// The inner and outer iframe's locations are about:blank, so relative URLs are relative to that.
// Firefox and Chrome seem to do what the developer intends if given a relative URL, but Safari
// errors out unless given an absolute URL for a JavaScript-created element.
const absUrl = (url) => new URL(url, window.location.href).href;

const eventFired = async (obj, event, cleanups = [], predicate = () => true) => {
  if (typeof cleanups === 'function') {
    predicate = cleanups;
    cleanups = [];
  }
  if (!obj || typeof obj.addEventListener !== 'function') {
    await new Promise(() => {});
    return;
  }
  await new Promise((resolve, reject) => {
    let cleanup;
    const successCb = () => {
      if (!predicate()) return;
      debugLog(`Ace2Editor.init() ${event} event on`, obj);
      cleanup();
      resolve();
    };
    const errorCb = (evt) => {
      // Ignore error events from browser extension scripts — they are unrelated
      // to Etherpad and should not block editor initialization.
      // See https://github.com/ether/etherpad-lite/issues/6802
      const src = evt?.target?.src || evt?.filename || '';
      if (/^(moz|chrome|safari)-extension:\/\//.test(src)) {
        debugLog('Ace2Editor.init() ignoring error from browser extension:', src);
        return;
      }
      const err = new Error(`Ace2Editor.init() error event while waiting for ${event} event`);
      debugLog(`${err} on object`, obj);
      cleanup();
      reject(err);
    };
    cleanup = () => {
      cleanup = () => {};
      if (typeof obj.removeEventListener === 'function') {
        obj.removeEventListener(event, successCb);
        obj.removeEventListener('error', errorCb);
      }
    };
    cleanups.push(cleanup);
    obj.addEventListener(event, successCb);
    obj.addEventListener('error', errorCb);
  });
};

const createDocProxy = (
    docElement: HTMLElement,
    bodyEl: HTMLElement,
    extra: Record<string, any> = {},
): any => new Proxy(document, {
  get(target, prop) {
    if (prop === 'documentElement') return docElement;
    if (prop === 'body') return bodyEl;
    if (prop === 'head') return target.head;
    if (prop === '_realDoc') return target;
    if (prop === '_isInDom') return true;
    if (prop === '_eventTarget') return bodyEl;
    if (Object.prototype.hasOwnProperty.call(extra, prop)) return extra[prop as string];
    if (prop === 'getElementById') {
      return (id: string) => {
        if (!id) return null;
        if (docElement.id === id) return docElement;
        if (bodyEl.id === id) return bodyEl;
        const found = docElement.querySelector(`#${CSS.escape(id)}`);
        return found || target.getElementById(id);
      };
    }
    if (prop === 'getSelection') {
      return () => window.getSelection();
    }
    if (prop === 'querySelector') {
      return (sel: string) => {
        if (sel === 'html') return docElement;
        if (sel === 'body') return bodyEl;
        return docElement.querySelector(sel) || target.querySelector(sel);
      };
    }
    if (prop === 'querySelectorAll') {
      return (sel: string) => {
        if (sel === 'html') return [docElement];
        if (sel === 'body') return [bodyEl];
        return docElement.querySelectorAll(sel);
      };
    }
    const val = Reflect.get(target, prop, target);
    return typeof val === 'function' ? val.bind(target) : val;
  },
});

const ensureInDomStyles = (includedCSS: string[]) => {
  if (!document.getElementById('ace-indom-styles')) {
    const iframeCssUrl = includedCSS.find((u) => u.includes('iframe_editor.css'));
    if (iframeCssUrl) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.type = 'text/css';
      link.href = absUrl(encodeURI(iframeCssUrl));
      document.head.appendChild(link);
    }
    const layoutStyle = document.createElement('style');
    layoutStyle.id = 'ace-indom-styles';
    layoutStyle.textContent = `
      #ace_outer_host {
        flex: 1 1 auto;
        width: 100%;
        height: 100%;
        overflow: auto;
        position: relative;
        box-sizing: border-box;
      }
      #ace_outer_host > #outerdocbody {
        display: flex;
        flex-direction: row;
        justify-content: center;
        min-height: 100%;
        box-sizing: border-box;
      }
      #ace_outer_host > #outerdocbody > #ace_inner_host {
        flex: 1 1 auto;
        display: flex;
        flex-direction: column;
        width: 100%;
        max-width: 900px;
        min-height: 100%;
        box-sizing: border-box;
      }
      #ace_outer_host.full-width-editor > #outerdocbody > #ace_inner_host {
        max-width: none;
      }
      #ace_outer_host #innerdocbody {
        flex: 1 1 auto;
        min-height: 100%;
        outline: none;
      }
    `;
    document.head.appendChild(layoutStyle);
  }
};

// Resolves when the frame's document is ready to be mutated. Browsers seem to be quirky about
// iframe ready events so this function throws the kitchen sink at the problem. Maybe one day we'll
// find a concise general solution.
const frameReady = async (frame) => {
  const doc = () => frame.contentDocument;
  if (doc()?.readyState === 'complete' && doc()?.body != null && doc()?.location?.href !== 'about:blank') {
    return;
  }
  const cleanups = [];
  const pollReady = new Promise<void>((resolve) => {
    const id = setInterval(() => {
      const d = doc();
      if (d && d.readyState === 'complete' && d.body != null && d.location?.href !== 'about:blank') {
        clearInterval(id);
        resolve();
      }
    }, 10);
    cleanups.push(() => clearInterval(id));
  });
  try {
    await Promise.race([
      eventFired(frame, 'load', cleanups),
      eventFired(frame.contentWindow, 'load', cleanups),
      eventFired(doc(), 'load', cleanups),
      eventFired(doc(), 'DOMContentLoaded', cleanups),
      eventFired(doc(), 'readystatechange', cleanups, () => doc()?.readyState === 'complete'),
      pollReady,
    ]);
  } finally {
    for (const cleanup of cleanups) cleanup();
  }
};

const Ace2Editor = function () {
  let info = {editor: this};
  let loaded = false;

  let actionsPendingInit = [];

  const pendingInit = (func) => function (...args) {
    const action = () => func.apply(this, args);
    if (loaded) return action();
    actionsPendingInit.push(action);
  };

  const doActionsPendingInit = () => {
    for (const fn of actionsPendingInit) fn();
    actionsPendingInit = [];
  };

  // The following functions (prefixed by 'ace_')  are exposed by editor, but
  // execution is delayed until init is complete
  const aceFunctionsPendingInit = [
    'importText',
    'importAText',
    'focus',
    'setEditable',
    'setOnKeyPress',
    'setOnKeyDown',
    'setNotifyDirty',
    'setProperty',
    'setBaseText',
    'setBaseAttributedText',
    'applyChangesToBase',
    'applyPreparedChangesetToBase',
    'setUserChangeNotificationCallback',
    'setAuthorInfo',
    'callWithAce',
    'execCommand',
    'replaceRange',
  ];

  for (const fnName of aceFunctionsPendingInit) {
    // Note: info[`ace_${fnName}`] does not exist yet, so it can't be passed directly to
    // pendingInit(). A simple wrapper is used to defer the info[`ace_${fnName}`] lookup until
    // method invocation.
    this[fnName] = pendingInit(function (...args) {
      info[`ace_${fnName}`].apply(this, args);
    });
  }

  this.exportText = () => loaded ? info.ace_exportText() : '(awaiting init)\n';

  this.getInInternationalComposition =
      () => loaded ? info.ace_getInInternationalComposition() : null;

  // prepareUserChangeset:
  // Returns null if no new changes or ACE not ready.  Otherwise, bundles up all user changes
  // to the latest base text into a Changeset, which is returned (as a string if encodeAsString).
  // If this method returns a truthy value, then applyPreparedChangesetToBase can be called at some
  // later point to consider these changes part of the base, after which prepareUserChangeset must
  // be called again before applyPreparedChangesetToBase. Multiple consecutive calls to
  // prepareUserChangeset will return an updated changeset that takes into account the latest user
  // changes, and modify the changeset to be applied by applyPreparedChangesetToBase accordingly.
  this.prepareUserChangeset = () => loaded ? info.ace_prepareUserChangeset() : null;

  const addStyleTagsFor = (doc, files) => {
    for (const file of files) {
      const link = doc.createElement('link');
      link.rel = 'stylesheet';
      link.type = 'text/css';
      link.href = absUrl(encodeURI(file));
      doc.head.appendChild(link);
    }
  };

  this.destroy = pendingInit(() => {
    info.ace_dispose();
    setAceDomHosts(null);
    info.frame.parentNode.removeChild(info.frame);
    info = null; // prevent IE 6 closure memory leaks
  });

  this.init = async function (containerId, initialCode) {
    debugLog('Ace2Editor.init()');
    this.importText(initialCode);

    const includedCSS = [
      `../static/css/iframe_editor.css?v=${clientVars.randomVersionString}`,
      `../static/css/pad.css?v=${clientVars.randomVersionString}`,
      ...hooks.callAll('aceEditorCSS').map(
          // Allow urls to external CSS - http(s):// and //some/path.css
          (p) => /\/\//.test(p) ? p : `../static/plugins/${p}`),
      `../static/skins/${clientVars.skinName}/pad.css?v=${clientVars.randomVersionString}`,
    ];

    const skinVariants = clientVars.skinVariants.split(' ').filter((x) => x !== '');

    const outerFrame = document.createElement('iframe');
    outerFrame.name = 'ace_outer';
    outerFrame.frameBorder = 0; // for IE
    outerFrame.title = 'Ether';
    outerFrame.src = '../static/empty.html';
    info.frame = outerFrame;
    const container = document.getElementById(containerId);
    container.appendChild(outerFrame);

    debugLog('Ace2Editor.init() waiting for outer frame');
    await frameReady(outerFrame);
    debugLog('Ace2Editor.init() outer frame ready');

    const nativeOuterDoc = outerFrame.contentDocument || outerFrame.contentWindow?.document;

    let outerWindow: any;
    let outerDocument: any;
    let outerStyle: any;
    let innerWindow: any;
    let innerDocument: any;
    let innerStyle: any;

    if (!nativeOuterDoc) {
      // Dopame renderer isolates iframe.contentDocument as null: host ace_outer & ace_inner
      // as same-document DOM containers so contentEditable, Selection, Range, and Ace2Inner work natively.
      container.removeChild(outerFrame);
      ensureInDomStyles(includedCSS);

      const outerHost = document.createElement('div');
      outerHost.id = 'ace_outer_host';
      outerHost.setAttribute('name', 'ace_outer');
      outerHost.classList.add('outer-editor', 'outerdoc', ...skinVariants);
      container.appendChild(outerHost);
      info.frame = outerHost;

      const outerDocBody = document.createElement('div');
      outerDocBody.id = 'outerdocbody';
      outerDocBody.classList.add('outerdocbody', ...pluginUtils.clientPluginNames());
      outerHost.appendChild(outerDocBody);

      const sideDiv = document.createElement('div');
      sideDiv.id = 'sidediv';
      sideDiv.classList.add('sidediv');
      sideDiv.setAttribute('aria-hidden', 'true');
      outerDocBody.appendChild(sideDiv);
      const sideDivInner = document.createElement('div');
      sideDivInner.id = 'sidedivinner';
      sideDivInner.classList.add('sidedivinner');
      sideDiv.appendChild(sideDivInner);

      const lineMetricsDiv = document.createElement('div');
      lineMetricsDiv.id = 'linemetricsdiv';
      lineMetricsDiv.setAttribute('aria-hidden', 'true');
      lineMetricsDiv.appendChild(document.createTextNode('x'));
      outerDocBody.appendChild(lineMetricsDiv);

      const innerHost = document.createElement('div');
      innerHost.id = 'ace_inner_host';
      innerHost.setAttribute('name', 'ace_inner');
      innerHost.classList.add('inner-editor', ...skinVariants);
      outerDocBody.insertBefore(innerHost, outerDocBody.firstChild);

      const innerDocBody = document.createElement('div');
      innerDocBody.id = 'innerdocbody';
      innerDocBody.classList.add('innerdocbody');
      innerDocBody.contentEditable = 'true';
      innerDocBody.setAttribute('aria-label', 'Pad content');
      innerDocBody.setAttribute('aria-describedby', 'editor-keyboard-hint');
      innerDocBody.setAttribute('spellcheck', 'false');
      innerDocBody.appendChild(document.createTextNode('\u00A0'));
      innerHost.appendChild(innerDocBody);

      outerStyle = document.createElement('style');
      outerStyle.type = 'text/css';
      outerStyle.title = 'dynamicsyntax-outer';
      document.head.appendChild(outerStyle);

      innerStyle = document.createElement('style');
      innerStyle.type = 'text/css';
      innerStyle.title = 'dynamicsyntax-inner';
      document.head.appendChild(innerStyle);

      const headLines: string[] = [];
      hooks.callAll('aceInitInnerdocbodyHead', {iframeHTML: headLines});
      if (headLines.length) {
        document.head.appendChild(document.createRange().createContextualFragment(headLines.join('\n')));
      }

      outerDocument = createDocProxy(outerHost, outerDocBody, {
        getElementsByName: (name: string) => name === 'ace_inner' ? [innerHost] : document.getElementsByName(name),
      });
      innerDocument = createDocProxy(innerHost, innerDocBody);

      outerWindow = {
        document: outerDocument,
        get innerHeight() { return outerHost.clientHeight; },
        get innerWidth() { return outerHost.clientWidth; },
        get scrollX() { return outerHost.scrollLeft; },
        get scrollY() { return outerHost.scrollTop; },
        get pageXOffset() { return outerHost.scrollLeft; },
        get pageYOffset() { return outerHost.scrollTop; },
        scrollTo: (x: number, y: number) => outerHost.scrollTo(x, y),
        scrollBy: (x: number, y: number) => outerHost.scrollBy(x, y),
        getSelection: () => window.getSelection(),
        addEventListener: (...args: any[]) => outerHost.addEventListener(...(args as [any, any])),
        removeEventListener: (...args: any[]) => outerHost.removeEventListener(...(args as [any, any])),
      };

      innerWindow = {
        document: innerDocument,
        parent: outerWindow,
        getSelection: () => window.getSelection(),
        Ace2Inner: ace2_inner,
        plugins: cl_plugins,
        $: rJQuery.jQuery,
        jQuery: rJQuery.jQuery,
      };

      Object.defineProperty(outerHost, 'contentDocument', {configurable: true, get: () => outerDocument});
      Object.defineProperty(outerHost, 'contentWindow', {configurable: true, get: () => outerWindow});
      Object.defineProperty(outerHost, 'scrollX', {configurable: true, get: () => outerHost.scrollLeft});
      Object.defineProperty(outerHost, 'scrollY', {configurable: true, get: () => outerHost.scrollTop});
      Object.defineProperty(outerHost, 'innerHeight', {configurable: true, get: () => outerHost.clientHeight});
      Object.defineProperty(innerHost, 'contentDocument', {configurable: true, get: () => innerDocument});
      Object.defineProperty(innerHost, 'contentWindow', {configurable: true, get: () => innerWindow});

      setAceDomHosts({
        outerHost,
        innerHost,
        outerDoc: outerDocument,
        innerDoc: innerDocument,
        outerWin: outerWindow,
        innerWin: innerWindow,
        isInDom: true,
      });

      await innerWindow.Ace2Inner.init(info, {
        inner: makeCSSManager(innerStyle.sheet),
        outer: makeCSSManager(outerStyle.sheet),
        parent: makeCSSManager(document.querySelector('style[title="dynamicsyntax"]').sheet),
      });
    } else {
      setAceDomHosts(null);
      outerWindow = outerFrame.contentWindow;
      outerDocument = nativeOuterDoc;

      // <html> tag
      outerDocument.documentElement.classList.add('outer-editor', 'outerdoc', ...skinVariants);

      // <head> tag
      addStyleTagsFor(outerDocument, includedCSS);
      outerStyle = outerDocument.createElement('style');
      outerStyle.type = 'text/css';
      outerStyle.title = 'dynamicsyntax';
      outerDocument.head.appendChild(outerStyle);

      // <body> tag
      outerDocument.body.id = 'outerdocbody';
      outerDocument.body.classList.add('outerdocbody', ...pluginUtils.clientPluginNames());
      const sideDiv = outerDocument.createElement('div');
      sideDiv.id = 'sidediv';
      sideDiv.classList.add('sidediv');
      sideDiv.setAttribute('aria-hidden', 'true');
      outerDocument.body.appendChild(sideDiv);
      const sideDivInner = outerDocument.createElement('div');
      sideDivInner.id = 'sidedivinner';
      sideDivInner.classList.add('sidedivinner');
      sideDiv.appendChild(sideDivInner);
      const lineMetricsDiv = outerDocument.createElement('div');
      lineMetricsDiv.id = 'linemetricsdiv';
      lineMetricsDiv.setAttribute('aria-hidden', 'true');
      lineMetricsDiv.appendChild(outerDocument.createTextNode('x'));
      outerDocument.body.appendChild(lineMetricsDiv);

      const innerFrame = outerDocument.createElement('iframe');
      innerFrame.name = 'ace_inner';
      innerFrame.title = 'pad';
      innerFrame.scrolling = 'no';
      innerFrame.frameBorder = 0;
      innerFrame.allowTransparency = true;
      innerFrame.src = 'empty.html';
      outerDocument.body.insertBefore(innerFrame, outerDocument.body.firstChild);

      debugLog('Ace2Editor.init() waiting for inner frame');
      await frameReady(innerFrame);
      debugLog('Ace2Editor.init() inner frame ready');

      innerWindow = innerFrame.contentWindow;
      innerDocument = innerFrame.contentDocument || innerWindow.document;

      innerDocument.documentElement.classList.add('inner-editor', ...skinVariants);
      addStyleTagsFor(innerDocument, includedCSS);
      innerStyle = innerDocument.createElement('style');
      innerStyle.type = 'text/css';
      innerStyle.title = 'dynamicsyntax';
      innerDocument.head.appendChild(innerStyle);
      const headLines = [];
      hooks.callAll('aceInitInnerdocbodyHead', {iframeHTML: headLines});
      innerDocument.head.appendChild(
          innerDocument.createRange().createContextualFragment(headLines.join('\n')));

      innerDocument.body.id = 'innerdocbody';
      innerDocument.body.classList.add('innerdocbody');
      innerDocument.body.setAttribute('aria-label', 'Pad content');
      innerDocument.body.setAttribute('aria-describedby', 'editor-keyboard-hint');
      innerDocument.body.setAttribute('spellcheck', 'false');
      innerDocument.body.appendChild(innerDocument.createTextNode('\u00A0'));

      innerWindow.Ace2Inner = ace2_inner;
      innerWindow.plugins = cl_plugins;
      innerWindow.$ = innerWindow.jQuery = rJQuery.jQuery;

      await innerWindow.Ace2Inner.init(info, {
        inner: makeCSSManager(innerStyle.sheet),
        outer: makeCSSManager(outerStyle.sheet),
        parent: makeCSSManager(document.querySelector('style[title="dynamicsyntax"]').sheet),
      });
    }
    debugLog('Ace2Editor.init() Ace2Inner.init() returned');

    // Screen-reader-only keyboard hint, target of the inner body's
    // aria-describedby. Three things matter for AT to actually announce it:
    //
    //   1. Position: appended to the inner document's <head>. Anything in
    //      <body> gets wiped by Ace2Inner's line-model rebuild during the
    //      queued setBaseText/importText calls below. The ARIA spec lets
    //      aria-describedby resolve to any ID in the same document, so
    //      head placement is valid — screen readers look up by ID and
    //      read text content, rendering position doesn't matter.
    //   2. Exposure: NOT `hidden`. The HTML `hidden` attribute removes the
    //      node from the accessibility tree, so aria-describedby would
    //      resolve to a node with no exposed name. We leave the element
    //      visible in markup but unrendered (head children don't paint).
    //   3. Localization: html10n.get() returns undefined when translations
    //      are still loading (and Ace2Editor.init() races with that load),
    //      so seed with a hardcoded English fallback and re-pull the
    //      translated string on every html10n `localized` event — that
    //      keeps the text right both on first paint and on runtime
    //      language changes.
    const HINT_FALLBACK_EN =
        'Press Escape to exit the editor. Press Alt+F9 to access the toolbar.';
    const hint = innerDocument.createElement('div');
    hint.id = 'editor-keyboard-hint';
    const refreshHint = () => {
      const localized = html10n.get('pad.editor.keyboardHint');
      hint.textContent =
          (typeof localized === 'string' && localized) ? localized : HINT_FALLBACK_EN;
    };
    refreshHint();
    innerDocument.head.appendChild(hint);
    if (html10n && typeof html10n.bind === 'function') {
      html10n.bind('localized', refreshHint);
    }

    loaded = true;
    doActionsPendingInit();
    debugLog('Ace2Editor.init() done');
  };
};

exports.Ace2Editor = Ace2Editor;
