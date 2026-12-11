import { createContext, useCallback, useMemo, useContext, useEffect, useRef, useState } from 'react';

const DialogContext = createContext(null);
export const useDialogs = () => useContext(DialogContext);

export function Modal({ title, onClose, children, footer, wide, className = '' }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'modal-wide' : ''} ${className}`} role="dialog" aria-label={title}>
        <div className="modal-header">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

function FormDialog({ dialog, close }) {
  const [values, setValues] = useState(() =>
    Object.fromEntries((dialog.fields || []).map((f) => [f.name, f.value ?? (f.options?.[0]?.value || '')]))
  );
  const firstRef = useRef(null);
  useEffect(() => firstRef.current?.focus(), []);
  const required = (dialog.fields || []).filter((f) => f.required);
  const valid = required.every((f) => String(values[f.name] || '').trim());
  const submit = (e) => {
    e?.preventDefault();
    if (valid) close(values);
  };
  return (
    <Modal
      title={dialog.title}
      onClose={() => close(null)}
      footer={
        <>
          <button className="btn" onClick={() => close(null)}>Cancel</button>
          <button className="btn btn-primary" disabled={!valid} onClick={submit}>{dialog.okLabel || 'OK'}</button>
        </>
      }
    >
      <form onSubmit={submit} className="form">
        {dialog.message && <p className="muted">{dialog.message}</p>}
        {dialog.fields.map((f, i) => (
          <label key={f.name} className="field">
            <span>{f.label}</span>
            {f.type === 'textarea' ? (
              <textarea
                ref={i === 0 ? firstRef : null}
                rows={3}
                value={values[f.name]}
                placeholder={f.placeholder}
                onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}
              />
            ) : f.type === 'select' ? (
              <select
                ref={i === 0 ? firstRef : null}
                value={values[f.name]}
                onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}
              >
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            ) : (
              <input
                ref={i === 0 ? firstRef : null}
                type={f.type === 'password' ? 'password' : 'text'}
                value={values[f.name]}
                placeholder={f.placeholder}
                maxLength={f.maxLength}
                onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}
              />
            )}
          </label>
        ))}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function ConfirmDialog({ dialog, close }) {
  return (
    <Modal
      title={dialog.title}
      onClose={() => close(false)}
      footer={
        <>
          <button className="btn" onClick={() => close(false)}>Cancel</button>
          <button className={`btn ${dialog.danger ? 'btn-danger' : 'btn-primary'}`} autoFocus onClick={() => close(true)}>
            {dialog.okLabel || 'OK'}
          </button>
        </>
      }
    >
      <p className="pre-line">{dialog.message}</p>
    </Modal>
  );
}

export function DialogProvider({ children }) {
  const [dialog, setDialog] = useState(null);
  const [toasts, setToasts] = useState([]);

  const form = useCallback((opts) => new Promise((resolve) => setDialog({ kind: 'form', ...opts, resolve })), []);
  const confirm = useCallback((opts) => new Promise((resolve) => setDialog({ kind: 'confirm', ...opts, resolve })), []);
  const toast = useCallback((message, type = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, message, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), type === 'error' ? 6000 : 3500);
  }, []);
  const error = useCallback((err) => toast(err?.message || String(err), 'error'), [toast]);

  // The same object every time: screens reload when it changes, so a new one on
  // each dialog or message would reload them (and bring back a deleted chat).
  const api = useMemo(() => ({ form, confirm, toast, error }), [form, confirm, toast, error]);

  const close = (value) => {
    dialog.resolve(value);
    setDialog(null);
  };

  return (
    <DialogContext.Provider value={api}>
      {children}
      {dialog?.kind === 'form' && <FormDialog dialog={dialog} close={close} />}
      {dialog?.kind === 'confirm' && <ConfirmDialog dialog={dialog} close={close} />}
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.type}`}>{t.message}</div>
        ))}
      </div>
    </DialogContext.Provider>
  );
}
