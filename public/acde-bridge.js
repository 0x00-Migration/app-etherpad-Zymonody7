// Dopame OS runtime bridge for Etherpad (loaded via <script type="module">).
// Safely dynamic-imports acde:* modules so standalone browser mode works without errors.

const jsonRequest = async (url, options = {}) => {
  const res = await fetch(url, {
    headers: {'Content-Type': 'application/json', ...(options.headers || {})},
    ...options,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch (_e) {
    data = {ok: false, error: text || `HTTP ${res.status}`};
  }
  return {status: res.status, ok: res.ok, data};
};

const notifyUiRefresh = (detail) => {
  try {
    window.dispatchEvent(new CustomEvent('acde:pad-updated', {detail}));
  } catch (_e) { /* ignore */ }
};

export const openPadInNewWindow = async (padId) => {
  const cleanId = String(padId || '').trim();
  if (!cleanId) return;
  let openFn = null;
  try {
    const openMod = await import('acde:open');
    openFn = openMod.default || openMod.open;
  } catch (_e) {
    // Standalone browser outside Dopame runtime
    window.open(`/p/${encodeURIComponent(cleanId)}`, '_blank', 'noopener');
    return;
  }
  if (typeof openFn === 'function') {
    try {
      const res = await openFn('etherpad', {kind: 'open-pad', padId: cleanId}, {newWindow: true});
      window.__acdeLastOpen = {ok: true, res};
      return res;
    } catch (err) {
      const message = String(err?.message || err);
      window.__acdeLastOpen = {ok: false, error: message};
      window.dispatchEvent(new CustomEvent('acde:open-unavailable', {
        detail: {padId: cleanId, message},
      }));
      return null;
    }
  }
};

if (typeof window !== 'undefined') {
  window.__acdeOpenNewWindow = openPadInNewWindow;
}

const initAcdeWindow = async () => {
  try {
    const winMod = await import('acde:window');
    const winObj = winMod.default || winMod.window;
    if (winObj && typeof winObj.on === 'function') {
      winObj.on('request', (req) => {
        if (req && req.kind === 'open-pad' && req.padId) {
          const target = `/p/${encodeURIComponent(String(req.padId))}`;
          if (window.location.pathname !== target) {
            window.location.href = target;
          }
        }
      });
    }
  } catch (_e) { /* standalone browser */ }
};

const initAcdeActions = async () => {
  let handleFn = null;
  try {
    const actionsMod = await import('acde:actions');
    const actionsObj = actionsMod.default || actionsMod.actions;
    if (actionsObj && typeof actionsObj.handle === 'function') {
      handleFn = actionsObj.handle.bind(actionsObj);
    }
  } catch (_e) {
    return; // Not running inside Dopame OS runtime
  }
  if (!handleFn) return;

  handleFn('list_pads', async () => {
    const res = await jsonRequest('/_acde/pads');
    if (!res.ok || !res.data?.ok) {
      return {error: {code: 'LIST_FAILED', message: res.data?.error || 'Failed to list pads'}};
    }
    return {ok: true, output: {pads: res.data.pads}};
  });

  handleFn('create_pad', async (args) => {
    const padId = typeof args?.padId === 'string' ? args.padId.trim() : '';
    if (!padId) {
      return {error: {code: 'INVALID_ARGS', message: 'padId is required'}};
    }
    const payload = {padId};
    if (typeof args?.text === 'string') payload.text = args.text;
    const res = await jsonRequest('/_acde/pads', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok || !res.data?.ok) {
      return {error: {code: 'CREATE_FAILED', message: res.data?.error || 'Failed to create pad'}};
    }
    notifyUiRefresh({action: 'create_pad', padId: res.data.padId});
    return {
      ok: true,
      output: {
        padId: res.data.padId,
        url: `/p/${encodeURIComponent(res.data.padId)}`,
        text: res.data.text,
        revCount: res.data.revCount,
      },
    };
  });

  handleFn('get_pad_text', async (args) => {
    const padId = typeof args?.padId === 'string' ? args.padId.trim() : '';
    if (!padId) {
      return {error: {code: 'INVALID_ARGS', message: 'padId is required'}};
    }
    const res = await jsonRequest(`/_acde/pads/${encodeURIComponent(padId)}/text`);
    if (res.status === 404) {
      return {error: {code: 'NOT_FOUND', message: res.data?.error || `Pad "${padId}" not found`}};
    }
    if (!res.ok || !res.data?.ok) {
      return {error: {code: 'READ_FAILED', message: res.data?.error || 'Failed to read pad'}};
    }
    return {
      ok: true,
      output: {padId: res.data.padId, text: res.data.text, revCount: res.data.revCount},
    };
  });

  handleFn('set_pad_text', async (args) => {
    const padId = typeof args?.padId === 'string' ? args.padId.trim() : '';
    if (!padId || typeof args?.text !== 'string') {
      return {error: {code: 'INVALID_ARGS', message: 'padId and text are required'}};
    }
    const res = await jsonRequest(`/_acde/pads/${encodeURIComponent(padId)}/text`, {
      method: 'POST',
      body: JSON.stringify({text: args.text}),
    });
    if (!res.ok || !res.data?.ok) {
      return {error: {code: 'UPDATE_FAILED', message: res.data?.error || 'Failed to update pad'}};
    }
    notifyUiRefresh({action: 'set_pad_text', padId: res.data.padId});
    return {
      ok: true,
      output: {padId: res.data.padId, text: res.data.text, revCount: res.data.revCount},
    };
  });

  handleFn('export_pad', async (args) => {
    const padId = typeof args?.padId === 'string' ? args.padId.trim() : '';
    const format = typeof args?.format === 'string' ? args.format.trim().toLowerCase() : '';
    if (!padId || !['html', 'txt', 'markdown'].includes(format)) {
      return {
        error: {
          code: 'INVALID_ARGS',
          message: 'padId and format (html, txt, markdown) are required',
        },
      };
    }
    const existsRes = await jsonRequest(`/_acde/pads/${encodeURIComponent(padId)}/text`);
    if (existsRes.status === 404) {
      return {error: {code: 'NOT_FOUND', message: existsRes.data?.error || `Pad "${padId}" not found`}};
    }
    if (!existsRes.ok) {
      return {error: {code: 'EXPORT_FAILED', message: existsRes.data?.error || 'Failed to read pad'}};
    }
    const exportUrl = format === 'markdown'
      ? `/_acde/pads/${encodeURIComponent(padId)}/export-md`
      : `/p/${encodeURIComponent(padId)}/export/${format}`;
    const resp = await fetch(exportUrl);
    if (!resp.ok) {
      return {error: {code: 'EXPORT_FAILED', message: `Export failed (${resp.status})`}};
    }
    const content = await resp.text();
    return {ok: true, output: {padId, format, content}};
  });

  handleFn('send_chat_message', async (args) => {
    const padId = typeof args?.padId === 'string' ? args.padId.trim() : '';
    const text = typeof args?.text === 'string' ? args.text.trim() : '';
    if (!padId || !text) {
      return {error: {code: 'INVALID_ARGS', message: 'padId and text are required'}};
    }
    const payload = {text};
    if (typeof args?.authorName === 'string' && args.authorName.trim()) {
      payload.authorName = args.authorName.trim();
    }
    const res = await jsonRequest(`/_acde/pads/${encodeURIComponent(padId)}/chat`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok || !res.data?.ok) {
      return {error: {code: 'CHAT_FAILED', message: res.data?.error || 'Failed to send chat message'}};
    }
    notifyUiRefresh({action: 'send_chat_message', padId: res.data.padId});
    return {
      ok: true,
      output: {
        padId: res.data.padId,
        text: res.data.text,
        authorName: res.data.authorName,
      },
    };
  });
};

void initAcdeWindow();
void initAcdeActions();
