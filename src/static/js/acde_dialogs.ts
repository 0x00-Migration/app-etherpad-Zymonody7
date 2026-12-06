/**
 * In-page accessible modal dialogs replacing browser-native alert/confirm/prompt
 * so Dopame OS windows never block or silently reject prompts.
 */

let styleInjected = false;

const ensureModalStyles = (): void => {
  if (styleInjected || typeof document === 'undefined') return;
  styleInjected = true;
  const style = document.createElement('style');
  style.id = 'acde-modal-styles';
  style.textContent = `
    .acde-modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 99999;
      background: rgba(15, 23, 42, 0.55);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }
    .acde-modal-dialog {
      background: #ffffff;
      color: #111827;
      border-radius: 10px;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.28);
      border: 1px solid #d1d5db;
      width: 100%;
      max-width: 420px;
      padding: 20px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .acde-modal-title {
      margin: 0 0 8px 0;
      font-size: 16px;
      font-weight: 600;
      color: #111827;
    }
    .acde-modal-message {
      margin: 0 0 14px 0;
      font-size: 14px;
      line-height: 1.45;
      color: #374151;
      white-space: pre-wrap;
    }
    .acde-modal-input {
      width: 100%;
      box-sizing: border-box;
      padding: 8px 10px;
      margin-bottom: 14px;
      border: 1px solid #9ca3af;
      border-radius: 6px;
      font-size: 14px;
      color: #111827;
      background: #ffffff;
    }
    .acde-modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
    .acde-modal-btn {
      padding: 7px 14px;
      border-radius: 6px;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      border: 1px solid #d1d5db;
      background: #f9fafb;
      color: #111827;
    }
    .acde-modal-btn-primary {
      background: #2563eb;
      border-color: #2563eb;
      color: #ffffff;
    }
    .acde-modal-btn-danger {
      background: #dc2626;
      border-color: #dc2626;
      color: #ffffff;
    }
  `;
  document.head.appendChild(style);
};

interface DialogOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  defaultValue?: string;
  inputPlaceholder?: string;
}

const openDialog = (
  mode: 'alert' | 'confirm' | 'prompt',
  opts: DialogOptions,
): Promise<boolean | string | null> => {
  ensureModalStyles();
  return new Promise((resolve) => {
    const prevFocus = document.activeElement as HTMLElement | null;
    const backdrop = document.createElement('div');
    backdrop.className = 'acde-modal-backdrop';

    const dialog = document.createElement('div');
    dialog.className = 'acde-modal-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');

    const titleEl = document.createElement('h2');
    titleEl.className = 'acde-modal-title';
    titleEl.id = `acde-modal-title-${Date.now()}`;
    titleEl.textContent = opts.title || (mode === 'confirm' ? 'Confirm' : mode === 'prompt' ? 'Input' : 'Notice');
    dialog.setAttribute('aria-labelledby', titleEl.id);

    const msgEl = document.createElement('p');
    msgEl.className = 'acde-modal-message';
    msgEl.textContent = opts.message;

    dialog.appendChild(titleEl);
    dialog.appendChild(msgEl);

    let inputEl: HTMLInputElement | null = null;
    if (mode === 'prompt') {
      inputEl = document.createElement('input');
      inputEl.type = 'text';
      inputEl.className = 'acde-modal-input';
      inputEl.value = opts.defaultValue ?? '';
      if (opts.inputPlaceholder) inputEl.placeholder = opts.inputPlaceholder;
      inputEl.setAttribute('aria-label', opts.title || opts.message);
      dialog.appendChild(inputEl);
    }

    const actions = document.createElement('div');
    actions.className = 'acde-modal-actions';

    const finish = (result: boolean | string | null) => {
      document.removeEventListener('keydown', onKeyDown, true);
      backdrop.remove();
      try { prevFocus?.focus?.(); } catch (_e) {}
      resolve(result);
    };

    if (mode !== 'alert') {
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'acde-modal-btn';
      cancelBtn.textContent = opts.cancelLabel || 'Cancel';
      cancelBtn.addEventListener('click', () => finish(mode === 'prompt' ? null : false));
      actions.appendChild(cancelBtn);
    }

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = `acde-modal-btn ${opts.danger ? 'acde-modal-btn-danger' : 'acde-modal-btn-primary'}`;
    okBtn.textContent = opts.confirmLabel || (mode === 'alert' ? 'OK' : 'Confirm');
    okBtn.addEventListener('click', () => {
      if (mode === 'prompt') finish(inputEl ? inputEl.value : '');
      else finish(true);
    });
    actions.appendChild(okBtn);
    dialog.appendChild(actions);
    backdrop.appendChild(dialog);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finish(mode === 'prompt' ? null : mode === 'confirm' ? false : true);
      } else if (e.key === 'Enter' && mode !== 'confirm') {
        e.preventDefault();
        okBtn.click();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        finish(mode === 'prompt' ? null : mode === 'confirm' ? false : true);
      }
    });

    document.body.appendChild(backdrop);
    if (inputEl) {
      inputEl.focus();
      inputEl.select();
    } else {
      okBtn.focus();
    }
  });
};

export const showNoticeModal = (message: string, title = 'Notice'): Promise<void> =>
  openDialog('alert', {message, title}).then(() => undefined);

export const showConfirmModal = (
  message: string,
  opts: Omit<DialogOptions, 'message'> = {},
): Promise<boolean> =>
  openDialog('confirm', {message, ...opts}).then((r) => Boolean(r));

export const showPromptModal = (
  message: string,
  opts: Omit<DialogOptions, 'message'> = {},
): Promise<string | null> =>
  openDialog('prompt', {message, ...opts}).then((r) => (typeof r === 'string' ? r : null));
