import {showConfirmModal, showNoticeModal, showPromptModal} from './acde_dialogs';
const socketio = require('./socketio');
import {applyToAText, makeSplice} from './Changeset';
import AttributePool from './AttributePool';
import ChatMessage from './ChatMessage';

export interface PadSummary {
  padId: string;
  revCount: number;
  lastEdited: number;
  wordCount: number;
  charCount: number;
  lineCount: number;
  snippet: string;
}

const PAD_TEMPLATES: Record<string, {label: string; body: string}> = {
  meeting: {
    label: 'Meeting Notes',
    body: [
      'Meeting Notes',
      'Date: ' + new Date().toISOString().slice(0, 10),
      'Attendees: ',
      '',
      'Agenda:',
      '1. Project status & milestones',
      '2. Blockers & decisions',
      '',
      'Action Items:',
      '- [ ] Owner: Next step',
    ].join('\n'),
  },
  spec: {
    label: 'Technical Spec',
    body: [
      'Technical Specification',
      '',
      'Overview:',
      'Describe the problem statement and scope.',
      '',
      'Architecture & Data Flow:',
      '- Component A:',
      '- Component B:',
      '',
      'Verification Plan:',
      '- Unit tests',
      '- End-to-end tests',
    ].join('\n'),
  },
  checklist: {
    label: 'Checklist',
    body: [
      'Launch Checklist',
      '- [ ] Verify core workflows',
      '- [ ] Confirm persistence across restart',
      '- [ ] Export HTML, Plain Text, and Markdown',
      '- [ ] Review documentation & handoff',
    ].join('\n'),
  },
};

let stylesInjected = false;

const injectFeatureStyles = (): void => {
  if (stylesInjected || typeof document === 'undefined') return;
  stylesInjected = true;
  const style = document.createElement('style');
  style.id = 'acde-feature-styles';
  style.textContent = `
    .acde-toolbar-group {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      margin-right: 6px;
      position: relative;
      vertical-align: middle;
    }
    .acde-toolbar-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 8px;
      font-size: 12px;
      font-weight: 600;
      line-height: 1.2;
      border: 1px solid rgba(0, 0, 0, 0.16);
      border-radius: 4px;
      background: #ffffff;
      color: #1f2937;
      cursor: pointer;
      height: 26px;
      white-space: nowrap;
    }
    .acde-toolbar-btn:hover {
      background: #f3f4f6;
    }
    .acde-toolbar-btn[aria-expanded="true"] {
      background: #e5e7eb;
      border-color: #9ca3af;
    }
    .acde-templates-menu {
      position: absolute;
      top: 100%;
      left: 0;
      margin-top: 4px;
      min-width: 190px;
      background: #ffffff;
      border: 1px solid #d1d5db;
      border-radius: 6px;
      box-shadow: 0 10px 25px rgba(0, 0, 0, 0.16);
      padding: 4px;
      z-index: 9500;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .acde-templates-menu[hidden] {
      display: none !important;
    }
    .acde-template-item {
      text-align: left;
      padding: 7px 10px;
      border: none;
      border-radius: 4px;
      background: transparent;
      color: #111827;
      font-size: 13px;
      cursor: pointer;
      width: 100%;
    }
    .acde-template-item:hover {
      background: #eff6ff;
      color: #1d4ed8;
    }
    .acde-dir-drawer {
      width: 280px;
      min-width: 240px;
      max-width: 320px;
      background: #ffffff;
      border-right: 1px solid #d1d5db;
      display: flex;
      flex-direction: column;
      padding: 12px;
      box-sizing: border-box;
      overflow: hidden;
      z-index: 50;
      color: #111827;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .acde-dir-drawer[hidden] {
      display: none !important;
    }
    .acde-dir-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 8px;
    }
    .acde-dir-title {
      margin: 0;
      font-size: 14px;
      font-weight: 700;
      color: #111827;
    }
    .acde-dir-close {
      border: 1px solid #d1d5db;
      background: #f9fafb;
      color: #374151;
      border-radius: 4px;
      padding: 2px 7px;
      cursor: pointer;
      font-size: 12px;
    }
    .acde-dir-controls {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-bottom: 10px;
    }
    .acde-dir-input {
      width: 100%;
      max-width: 100%;
      min-width: 0;
      box-sizing: border-box;
      padding: 6px 9px;
      border: 1px solid #cbd5e1;
      border-radius: 5px;
      font-size: 13px;
      color: #111827;
      background: #ffffff;
    }
    .acde-dir-new-row {
      display: flex;
      gap: 6px;
    }
    .acde-dir-btn-small {
      padding: 4px 8px;
      font-size: 12px;
      border-radius: 4px;
      border: 1px solid #d1d5db;
      background: #f9fafb;
      color: #1f2937;
      cursor: pointer;
      text-decoration: none;
      white-space: nowrap;
    }
    .acde-dir-btn-small:hover {
      background: #f3f4f6;
    }
    .acde-dir-btn-danger {
      color: #b91c1c;
      border-color: #fecaca;
      background: #fef2f2;
    }
    .acde-dir-list {
      list-style: none;
      margin: 0;
      padding: 0;
      overflow-y: auto;
      flex: 1 1 auto;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .acde-dir-item {
      border: 1px solid #e5e7eb;
      border-radius: 6px;
      padding: 8px;
      background: #f9fafb;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .acde-dir-item.active {
      border-color: #3b82f6;
      background: #eff6ff;
    }
    .acde-dir-item-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .acde-dir-item-link {
      font-weight: 600;
      font-size: 13px;
      color: #1d4ed8;
      text-decoration: none;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .acde-dir-item-link:hover {
      text-decoration: underline;
    }
    .acde-dir-item-meta {
      font-size: 11px;
      color: #6b7280;
    }
    .acde-dir-item-snippet {
      font-size: 12px;
      color: #4b5563;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .acde-dir-item-actions {
      display: flex;
      gap: 5px;
      flex-wrap: wrap;
      margin-top: 2px;
    }
    .acde-stats-bar {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      height: 28px;
      background: #f8fafc;
      border-top: 1px solid #e2e8f0;
      color: #334155;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 12px;
      padding: 0 12px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      z-index: 40;
      box-sizing: border-box;
    }
    body.acde-has-stats #editorcontainerbox {
      padding-bottom: 28px;
    }
    body.acde-has-stats #chatbox,
    body.acde-has-stats #chaticon {
      bottom: 30px !important;
    }
    .acde-stats-metrics {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .acde-stats-status {
      font-weight: 600;
      color: #0f766e;
    }
    #acde-home-directory {
      max-width: 720px;
      margin: 24px auto 32px;
      padding: 16px 20px;
      background: #ffffff;
      border: 1px solid #d1d5db;
      border-radius: 8px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
      text-align: left;
      color: #111827;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    #acde-home-directory h2 {
      margin: 0 0 10px 0;
      font-size: 17px;
      color: #111827;
    }
    #acde-home-directory .acde-dir-list {
      max-height: 320px;
    }
    .acde-md-export-badge {
      display: inline-block;
      margin-left: 6px;
      font-size: 12px;
      font-weight: 600;
      vertical-align: middle;
    }
    #exportColumn a.exportlink {
      display: flex;
      align-items: center;
      gap: 6px;
      text-decoration: none;
    }
  `;
  document.head.appendChild(style);
};

export const computeTextStats = (raw: string) => {
  const normalized = raw.replace(/\u200b/g, '').replace(/\r\n/g, '\n');
  const trimmedEnd = normalized.replace(/\n+$/, '');
  const trimmed = trimmedEnd.trim();
  const words = trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
  const chars = trimmedEnd.length;
  const lines = trimmedEnd ? trimmedEnd.split('\n').length : 0;
  const minutes = words === 0 ? 0 : Math.max(1, Math.ceil(words / 200));
  return {words, chars, lines, minutes};
};

export const fetchPadsDirectory = async (): Promise<PadSummary[]> => {
  const resp = await fetch('/_acde/pads');
  if (!resp.ok) throw new Error(`Failed to fetch pads (${resp.status})`);
  const data = await resp.json();
  return Array.isArray(data?.pads) ? data.pads : [];
};

const openInNewWindow = (padId: string): void => {
  const fn = (window as any).__acdeOpenNewWindow;
  if (typeof fn === 'function') {
    void fn(padId);
  } else {
    window.open(`/p/${encodeURIComponent(padId)}`, '_blank', 'noopener');
  }
};

const renderPadDirectoryItems = (
  listEl: HTMLElement,
  pads: PadSummary[],
  query: string,
  options: {
    activePadId?: string;
    onDeleted: () => Promise<void>;
  },
): void => {
  const q = query.trim().toLowerCase();
  const filtered = q
    ? pads.filter((p) => p.padId.toLowerCase().includes(q) || p.snippet.toLowerCase().includes(q))
    : pads;

  listEl.replaceChildren();
  if (filtered.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'acde-dir-item-meta';
    empty.textContent = q ? `No pads match "${query.trim()}".` : 'No pads saved yet.';
    listEl.appendChild(empty);
    return;
  }

  for (const item of filtered) {
    const li = document.createElement('li');
    li.className = `acde-dir-item${options.activePadId === item.padId ? ' active' : ''}`;
    li.dataset.padId = item.padId;

    const top = document.createElement('div');
    top.className = 'acde-dir-item-top';

    const link = document.createElement('a');
    link.className = 'acde-dir-item-link';
    link.href = `/p/${encodeURIComponent(item.padId)}`;
    link.textContent = item.padId;
    link.setAttribute('aria-label', `Open pad ${item.padId}`);
    top.appendChild(link);

    const meta = document.createElement('span');
    meta.className = 'acde-dir-item-meta';
    meta.textContent = `${item.wordCount}w · r${item.revCount}`;
    top.appendChild(meta);
    li.appendChild(top);

    if (item.snippet) {
      const snippet = document.createElement('div');
      snippet.className = 'acde-dir-item-snippet';
      snippet.textContent = item.snippet;
      li.appendChild(snippet);
    }

    const actions = document.createElement('div');
    actions.className = 'acde-dir-item-actions';

    const newWinBtn = document.createElement('button');
    newWinBtn.type = 'button';
    newWinBtn.className = 'acde-dir-btn-small';
    newWinBtn.textContent = 'New Window';
    newWinBtn.setAttribute('aria-label', `Open pad ${item.padId} in new window`);
    newWinBtn.addEventListener('click', () => openInNewWindow(item.padId));
    actions.appendChild(newWinBtn);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'acde-dir-btn-small acde-dir-btn-danger';
    delBtn.textContent = 'Delete';
    delBtn.setAttribute('aria-label', `Delete pad ${item.padId}`);
    delBtn.addEventListener('click', async () => {
      const ok = await showConfirmModal(`Delete pad "${item.padId}" permanently?`, {
        title: 'Delete Pad',
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!ok) return;
      const resp = await fetch(`/_acde/pads/${encodeURIComponent(item.padId)}`, {
        method: 'DELETE',
      });
      if (!resp.ok) {
        await showNoticeModal(`Could not delete pad "${item.padId}".`, 'Delete Failed');
        return;
      }
      if (options.activePadId === item.padId) {
        window.location.href = '/';
        return;
      }
      await options.onDeleted();
    });
    actions.appendChild(delBtn);

    li.appendChild(actions);
    listEl.appendChild(li);
  }
};

export const initHomeDirectory = (): void => {
  injectFeatureStyles();
  const bodyWrap = document.querySelector('.body');
  if (!bodyWrap || document.getElementById('acde-home-directory')) return;

  const section = document.createElement('section');
  section.id = 'acde-home-directory';
  section.setAttribute('aria-label', 'Pad Directory');

  const heading = document.createElement('h2');
  heading.textContent = 'Saved Pads Directory';
  section.appendChild(heading);

  const controls = document.createElement('div');
  controls.className = 'acde-dir-controls';
  const search = document.createElement('input');
  search.type = 'search';
  search.id = 'acde-home-search';
  search.className = 'acde-dir-input';
  search.placeholder = 'Search saved pads...';
  search.setAttribute('aria-label', 'Search saved pads');
  controls.appendChild(search);
  section.appendChild(controls);

  const list = document.createElement('ul');
  list.id = 'acde-home-pad-list';
  list.className = 'acde-dir-list';
  section.appendChild(list);

  bodyWrap.appendChild(section);

  let cachedPads: PadSummary[] = [];
  const refresh = async () => {
    try {
      cachedPads = await fetchPadsDirectory();
      renderPadDirectoryItems(list, cachedPads, search.value, {onDeleted: refresh});
    } catch (_e) {
      list.textContent = 'Unable to load pad directory.';
    }
  };
  search.addEventListener('input', () => {
    renderPadDirectoryItems(list, cachedPads, search.value, {onDeleted: refresh});
  });
  window.addEventListener('acde:pad-updated', () => { void refresh(); });
  void refresh();
};

const ensureAccessibleNamesOnCoreControls = (): void => {
  const applyButtonLabels = () => {
    document.querySelectorAll<HTMLElement>('#editbar button[title], #timeslider-wrapper button[title]').forEach((btn) => {
      const title = btn.getAttribute('title');
      if (title && !btn.getAttribute('aria-label')) {
        btn.setAttribute('aria-label', title);
      }
    });
    const exportLabels: Array<[string, string]> = [
      ['exporthtmla', 'Export as HTML'],
      ['exportplaina', 'Export as Plain Text'],
      ['exportworda', 'Export as Word'],
      ['exportpdfa', 'Export as PDF'],
      ['exportopena', 'Export as OpenDocument'],
      ['exportmarkdowna', 'Export as Markdown'],
      ['exportetherpada', 'Export as Etherpad'],
    ];
    for (const [id, fallback] of exportLabels) {
      const el = document.getElementById(id);
      if (el) {
        const label = el.getAttribute('title') || fallback;
        el.setAttribute('aria-label', label);
      }
    }
    const chaticon = document.getElementById('chaticon');
    if (chaticon && !chaticon.getAttribute('aria-label')) {
      chaticon.setAttribute('aria-label', 'Toggle chat panel');
    }
    const chatinput = document.getElementById('chatinput');
    if (chatinput && !chatinput.getAttribute('aria-label')) {
      chatinput.setAttribute('aria-label', 'Chat message input');
    }
  };

  applyButtonLabels();
  setTimeout(applyButtonLabels, 400);
};

export const initPadAcdeFeatures = (pad: any, aceEditor?: any): void => {
  injectFeatureStyles();
  const aceRef = aceEditor || pad?.ace;
  const padId: string = pad?.getPadId?.() || decodeURIComponent(window.location.pathname.split('/').pop() || '');
  if (!padId) return;

  ensureAccessibleNamesOnCoreControls();

  if (!(window as any).__acdeOpenUnavailableWired) {
    (window as any).__acdeOpenUnavailableWired = true;
    window.addEventListener('acde:open-unavailable', () => {
      void showNoticeModal(
        'Opening additional app windows requires the Dopame desktop session.',
        'Multi-Window Desktop Feature',
      );
    });
  }

  (window as any).__acdeCreatePeerSession = (targetPadId = padId) => new Promise((resolve, reject) => {
    const peerSocket = socketio.connect('/', '/', {
      query: {padId: targetPadId, embed: '1'},
      forceNew: true,
    });
    let rev = 0;
    let atext = {text: '\n', attribs: ''};
    let apool = new AttributePool();
    let authorId = '';
    const chatMessages: Array<{text: string; displayName?: string}> = [];
    let resolved = false;

    const timer = setTimeout(() => {
      if (!resolved) reject(new Error('Peer Socket.IO handshake timed out'));
    }, 15000);

    peerSocket.on('connect', () => {
      peerSocket.emit('message', {
        component: 'pad',
        type: 'CLIENT_READY',
        padId: targetPadId,
        userInfo: {name: 'PeerWindow2'},
      });
    });

    peerSocket.on('message', (msg: any) => {
      if (msg?.type === 'CLIENT_VARS') {
        const collabVars = msg.data?.collab_client_vars;
        rev = collabVars?.rev || 0;
        atext = collabVars?.initialAttributedText || {text: '\n', attribs: ''};
        apool = new AttributePool().fromJsonable(collabVars?.apool || {});
        authorId = msg.data?.userId || '';
        if (!resolved) {
          resolved = true;
          clearTimeout(timer);
          resolve({
            getText: () => atext.text,
            getRev: () => rev,
            getChatMessages: () => [...chatMessages],
            appendText: (added: string) => {
              const oldText = atext.text;
              const insertPos = Math.max(0, oldText.length - 1);
              const attribs: Array<[string, string]> | undefined = authorId ? [['author', authorId]] : undefined;
              const cs = makeSplice(oldText, insertPos, 0, added, attribs, apool);
              atext = applyToAText(cs, atext, apool);
              rev += 1;
              peerSocket.emit('message', {
                type: 'COLLABROOM',
                component: 'pad',
                data: {
                  type: 'USER_CHANGES',
                  baseRev: rev - 1,
                  changeset: cs,
                  apool: apool.toJsonable(),
                },
              });
            },
            sendChat: (text: string) => {
              const chatMsg = new ChatMessage(text);
              peerSocket.emit('message', {
                type: 'COLLABROOM',
                component: 'pad',
                data: {type: 'CHAT_MESSAGE', message: chatMsg},
              });
            },
            close: () => peerSocket.close(),
          });
        }
      } else if (msg?.type === 'COLLABROOM') {
        const d = msg.data;
        if (d?.type === 'NEW_CHANGES') {
          if (d.apool) {
            const incomingPool = new AttributePool().fromJsonable(d.apool);
            atext = applyToAText(d.changeset, atext, incomingPool);
          } else {
            atext = applyToAText(d.changeset, atext, apool);
          }
          rev = d.newRev;
        } else if (d?.type === 'ACCEPT_COMMIT') {
          rev = d.newRev;
        } else if (d?.type === 'CHAT_MESSAGE' && d.message) {
          chatMessages.push({
            text: d.message.text,
            displayName: d.message.displayName,
          });
        }
      }
    });
  });

  // 1. Live Word, Character & Reading-Time Statistics Bar
  let statsBar = document.getElementById('acde-stats-bar');
  if (!statsBar) {
    document.body.classList.add('acde-has-stats');
    statsBar = document.createElement('footer');
    statsBar.id = 'acde-stats-bar';
    statsBar.className = 'acde-stats-bar';
    statsBar.setAttribute('role', 'status');
    statsBar.setAttribute('aria-live', 'polite');
    statsBar.setAttribute('aria-label', 'Document statistics');

    const metrics = document.createElement('div');
    metrics.className = 'acde-stats-metrics';
    metrics.innerHTML = [
      '<span id="acde-stat-padname"></span>',
      '<span id="acde-stat-words">0 words</span>',
      '<span id="acde-stat-chars">0 chars</span>',
      '<span id="acde-stat-lines">0 lines</span>',
      '<span id="acde-stat-readtime">0 min read</span>',
    ].join('');

    const status = document.createElement('span');
    status.id = 'acde-stat-status';
    status.className = 'acde-stats-status';
    status.textContent = 'Ready';

    statsBar.appendChild(metrics);
    statsBar.appendChild(status);
    document.body.appendChild(statsBar);
  }

  const updateStats = () => {
    const innerBody = document.getElementById('innerdocbody');
    let raw = '';
    if (innerBody) {
      const lineEls = Array.from(innerBody.children);
      raw = lineEls.length > 0
        ? lineEls.map((el) => (el.textContent || '').replace(/\u200b/g, '')).join('\n')
        : (innerBody.textContent || '');
    } else if (typeof aceRef?.exportText === 'function') {
      raw = aceRef.exportText() || '';
    }
    const {words, chars, lines, minutes} = computeTextStats(raw);
    const padLabel = document.getElementById('acde-stat-padname');
    const wordsEl = document.getElementById('acde-stat-words');
    const charsEl = document.getElementById('acde-stat-chars');
    const linesEl = document.getElementById('acde-stat-lines');
    const readEl = document.getElementById('acde-stat-readtime');
    if (padLabel) padLabel.textContent = `Pad: ${padId}`;
    if (wordsEl) wordsEl.textContent = `${words} ${words === 1 ? 'word' : 'words'}`;
    if (charsEl) charsEl.textContent = `${chars} ${chars === 1 ? 'char' : 'chars'}`;
    if (linesEl) linesEl.textContent = `${lines} ${lines === 1 ? 'line' : 'lines'}`;
    if (readEl) readEl.textContent = `${minutes} min read`;
  };

  let statsRaf: number | null = null;
  const scheduleStatsUpdate = () => {
    if (statsRaf != null) return;
    statsRaf = window.requestAnimationFrame(() => {
      statsRaf = null;
      updateStats();
    });
  };
  const innerBodyEl = document.getElementById('innerdocbody');
  if (innerBodyEl) {
    const statsObserver = new MutationObserver(scheduleStatsUpdate);
    statsObserver.observe(innerBodyEl, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    innerBodyEl.addEventListener('input', scheduleStatsUpdate);
    innerBodyEl.addEventListener('keyup', scheduleStatsUpdate);
  }
  window.addEventListener('acde:pad-updated', scheduleStatsUpdate);
  updateStats();

  // 2. Pad Directory & Search Drawer
  const editorContainerBox = document.getElementById('editorcontainerbox');
  let dirDrawer = document.getElementById('acde-dir-drawer');
  if (editorContainerBox && !dirDrawer) {
    dirDrawer = document.createElement('aside');
    dirDrawer.id = 'acde-dir-drawer';
    dirDrawer.className = 'acde-dir-drawer';
    dirDrawer.setAttribute('role', 'complementary');
    dirDrawer.setAttribute('aria-label', 'Pad Directory');
    dirDrawer.hidden = true;

    const header = document.createElement('div');
    header.className = 'acde-dir-header';
    const title = document.createElement('h2');
    title.className = 'acde-dir-title';
    title.textContent = 'Pad Directory';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'acde-dir-close';
    closeBtn.textContent = 'Close';
    closeBtn.setAttribute('aria-label', 'Close Pad Directory');
    header.appendChild(title);
    header.appendChild(closeBtn);
    dirDrawer.appendChild(header);

    const controls = document.createElement('div');
    controls.className = 'acde-dir-controls';
    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.id = 'acde-dir-search';
    searchInput.className = 'acde-dir-input';
    searchInput.placeholder = 'Search pads...';
    searchInput.setAttribute('aria-label', 'Search pads');

    const newRow = document.createElement('form');
    newRow.className = 'acde-dir-new-row';
    const newInput = document.createElement('input');
    newInput.type = 'text';
    newInput.id = 'acde-dir-new-input';
    newInput.className = 'acde-dir-input';
    newInput.placeholder = 'New pad name...';
    newInput.setAttribute('aria-label', 'New pad name');
    const newBtn = document.createElement('button');
    newBtn.type = 'submit';
    newBtn.className = 'acde-dir-btn-small';
    newBtn.textContent = 'Create';
    newBtn.setAttribute('aria-label', 'Create new pad');
    newRow.appendChild(newInput);
    newRow.appendChild(newBtn);

    controls.appendChild(searchInput);
    controls.appendChild(newRow);
    dirDrawer.appendChild(controls);

    const listEl = document.createElement('ul');
    listEl.id = 'acde-dir-list';
    listEl.className = 'acde-dir-list';
    dirDrawer.appendChild(listEl);

    editorContainerBox.insertBefore(dirDrawer, editorContainerBox.firstChild);

    let cachedPads: PadSummary[] = [];
    const refreshDrawer = async () => {
      try {
        cachedPads = await fetchPadsDirectory();
        renderPadDirectoryItems(listEl, cachedPads, searchInput.value, {
          activePadId: padId,
          onDeleted: refreshDrawer,
        });
      } catch (_e) {
        listEl.textContent = 'Failed to load pads.';
      }
    };

    searchInput.addEventListener('input', () => {
      renderPadDirectoryItems(listEl, cachedPads, searchInput.value, {
        activePadId: padId,
        onDeleted: refreshDrawer,
      });
    });

    newRow.addEventListener('submit', async (e) => {
      e.preventDefault();
      const targetName = newInput.value.trim();
      if (!targetName) return;
      const res = await fetch('/_acde/pads', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({padId: targetName}),
      });
      const data = await res.json();
      if (res.ok && data?.ok) {
        window.location.href = `/p/${encodeURIComponent(data.padId)}`;
      } else {
        await showNoticeModal(data?.error || 'Could not create pad.', 'Create Pad Failed');
      }
    });

    closeBtn.addEventListener('click', () => {
      dirDrawer!.hidden = true;
      document.getElementById('acde-btn-directory')?.setAttribute('aria-expanded', 'false');
    });

    window.addEventListener('acde:pad-updated', () => {
      if (!dirDrawer!.hidden) void refreshDrawer();
    });
    (dirDrawer as any)._refresh = refreshDrawer;
  }

  // 3. Markdown export link in #exportColumn alongside HTML & Plain Text
  const exportCol = document.getElementById('exportColumn');
  if (exportCol && !document.getElementById('exportmarkdowna')) {
    const mdLink = document.createElement('a');
    mdLink.id = 'exportmarkdowna';
    mdLink.className = 'exportlink';
    mdLink.href = `/_acde/pads/${encodeURIComponent(padId)}/export-md?download=1`;
    mdLink.setAttribute('download', `${padId}.md`);
    mdLink.setAttribute('title', 'Markdown (.md)');
    mdLink.setAttribute('aria-label', 'Export as Markdown');
    mdLink.innerHTML = '<span class="exporttype buttonicon buttonicon-file-alt" aria-hidden="true"></span><span class="acde-md-export-badge">Markdown (.md)</span>';
    exportCol.appendChild(mdLink);
  }

  // 4. Toolbar controls: Pads Directory toggle, Templates dropdown, Duplicate, Markdown Export, + New Window
  const editbar = document.getElementById('editbar');
  const rightMenu = editbar?.querySelector('ul.menu_right');
  if (editbar && !document.getElementById('acde-toolbar-group')) {
    const group = document.createElement('div');
    group.id = 'acde-toolbar-group';
    group.className = 'acde-toolbar-group';
    group.setAttribute('role', 'toolbar');
    group.setAttribute('aria-label', 'Pad workspace tools');

    // Directory button
    const dirBtn = document.createElement('button');
    dirBtn.type = 'button';
    dirBtn.id = 'acde-btn-directory';
    dirBtn.className = 'acde-toolbar-btn';
    dirBtn.textContent = 'Pads';
    dirBtn.setAttribute('aria-label', 'Toggle Pad Directory');
    dirBtn.setAttribute('aria-expanded', 'false');
    dirBtn.addEventListener('click', () => {
      const drawer = document.getElementById('acde-dir-drawer') as any;
      if (!drawer) return;
      const willOpen = drawer.hidden;
      drawer.hidden = !willOpen;
      dirBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      if (willOpen && typeof drawer._refresh === 'function') {
        void drawer._refresh();
      }
    });
    group.appendChild(dirBtn);

    // Templates dropdown button + menu
    const tplBtn = document.createElement('button');
    tplBtn.type = 'button';
    tplBtn.id = 'acde-btn-templates';
    tplBtn.className = 'acde-toolbar-btn';
    tplBtn.textContent = 'Templates';
    tplBtn.setAttribute('aria-label', 'Insert Pad Template');
    tplBtn.setAttribute('aria-haspopup', 'menu');
    tplBtn.setAttribute('aria-expanded', 'false');

    const tplMenu = document.createElement('div');
    tplMenu.id = 'acde-templates-menu';
    tplMenu.className = 'acde-templates-menu';
    tplMenu.setAttribute('role', 'menu');
    tplMenu.hidden = true;

    for (const [key, tpl] of Object.entries(PAD_TEMPLATES)) {
      const itemBtn = document.createElement('button');
      itemBtn.type = 'button';
      itemBtn.className = 'acde-template-item';
      itemBtn.dataset.template = key;
      itemBtn.setAttribute('role', 'menuitem');
      itemBtn.textContent = tpl.label;
      itemBtn.addEventListener('click', () => {
        tplMenu.hidden = true;
        tplBtn.setAttribute('aria-expanded', 'false');
        aceRef.callWithAce((ace: any) => {
          const rep = ace.ace_getRep();
          const allText: string = rep?.alltext || '\n';
          const endIdx = Math.max(0, allText.length - 1);
          const hasExisting = allText.trim().length > 0;
          const insertText = `${hasExisting ? '\n\n' : ''}${tpl.body}`;
          ace.ace_performDocumentReplaceCharRange(endIdx, endIdx, insertText);
        }, 'insertTemplate', true);
        const statusEl = document.getElementById('acde-stat-status');
        if (statusEl) statusEl.textContent = `Inserted ${tpl.label}`;
        scheduleStatsUpdate();
      });
      tplMenu.appendChild(itemBtn);
    }

    tplBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = tplMenu.hidden;
      tplMenu.hidden = !willOpen;
      tplBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });
    document.addEventListener('click', (e) => {
      if (!tplMenu.hidden && !group.contains(e.target as Node)) {
        tplMenu.hidden = true;
        tplBtn.setAttribute('aria-expanded', 'false');
      }
    });
    group.appendChild(tplBtn);
    group.appendChild(tplMenu);

    // Duplicate pad button
    const dupBtn = document.createElement('button');
    dupBtn.type = 'button';
    dupBtn.id = 'acde-btn-duplicate';
    dupBtn.className = 'acde-toolbar-btn';
    dupBtn.textContent = 'Duplicate';
    dupBtn.setAttribute('aria-label', 'Duplicate Pad');
    dupBtn.addEventListener('click', async () => {
      const target = await showPromptModal('Enter name for the duplicated pad:', {
        title: 'Duplicate Pad',
        defaultValue: `${padId}-copy`,
        confirmLabel: 'Duplicate',
      });
      if (!target || !target.trim()) return;
      const res = await fetch(`/_acde/pads/${encodeURIComponent(padId)}/duplicate`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({targetPadId: target.trim()}),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        await showNoticeModal(data?.error || 'Could not duplicate pad.', 'Duplicate Failed');
        return;
      }
      window.dispatchEvent(new CustomEvent('acde:pad-updated', {detail: {action: 'duplicate', padId: data.targetPadId}}));
      const openNow = await showConfirmModal(
        `Pad "${data.targetPadId}" created. Open it now?`,
        {title: 'Pad Duplicated', confirmLabel: 'Open Pad', cancelLabel: 'Stay Here'},
      );
      if (openNow) {
        window.location.href = `/p/${encodeURIComponent(data.targetPadId)}`;
      }
    });
    group.appendChild(dupBtn);

    // Quick Markdown download button
    const mdBtn = document.createElement('button');
    mdBtn.type = 'button';
    mdBtn.id = 'acde-btn-export-md';
    mdBtn.className = 'acde-toolbar-btn';
    mdBtn.textContent = 'Export .md';
    mdBtn.setAttribute('aria-label', 'Export pad as Markdown');
    mdBtn.addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = `/_acde/pads/${encodeURIComponent(padId)}/export-md?download=1`;
      a.download = `${padId}.md`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      const statusEl = document.getElementById('acde-stat-status');
      if (statusEl) statusEl.textContent = 'Exported Markdown';
    });
    group.appendChild(mdBtn);

    // + New Window button
    const newWinBtn = document.createElement('button');
    newWinBtn.type = 'button';
    newWinBtn.id = 'acde-btn-newwindow';
    newWinBtn.className = 'acde-toolbar-btn';
    newWinBtn.textContent = '+ Window';
    newWinBtn.setAttribute('aria-label', 'Open pad in new window');
    newWinBtn.addEventListener('click', () => openInNewWindow(padId));
    group.appendChild(newWinBtn);

    if (rightMenu && rightMenu.parentNode === editbar) {
      editbar.insertBefore(group, rightMenu);
    } else {
      editbar.appendChild(group);
    }
  }
};
