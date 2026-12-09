'use client';

import { createContext, useCallback, useContext, useState } from 'react';

const ToastContext = createContext({ push: () => {} });
let nextId = 1;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const push = useCallback((message, type = 'info') => {
    const id = nextId++;
    setToasts((current) => [...current, { id, message, type }]);
    setTimeout(
      () => setToasts((current) => current.filter((toast) => toast.id !== id)),
      type === 'error' ? 6000 : 3800
    );
  }, []);

  return (
    <ToastContext.Provider value={{ push }}>
      {children}
      <div className="toast-stack" role="status" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast ${toast.type}`}>
            {toast.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext).push;
}
