import React, { createContext, useContext, useState, useCallback } from 'react';

interface ToastContextType {
  showToast: (message: string, isError?: boolean) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toast, setToast] = useState<{ message: string; isError: boolean; visible: boolean }>({
    message: '',
    isError: false,
    visible: false
  });

  const showToast = useCallback((message: string, isError: boolean = false) => {
    setToast({ message, isError, visible: true });
    setTimeout(() => {
      setToast(prev => ({ ...prev, visible: false }));
    }, 3200);
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {toast.visible && (
        <div
          className={`toast-bubble ${toast.isError ? 'danger' : ''}`}
          style={{
            position: 'fixed',
            bottom: '24px',
            left: '50%',
            transform: 'translateX(-50%)',
            background: '#1d2a37',
            border: `1px solid ${toast.isError ? '#ef5350' : '#2aacc8'}`,
            color: '#fff',
            padding: '10px 22px',
            borderRadius: '24px',
            fontSize: '13px',
            fontWeight: 600,
            boxShadow: '0 8px 30px rgba(0, 0, 0, 0.6)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            pointerEvents: 'none',
            animation: 'fadeInOut 0.25s ease'
          }}
        >
          <i
            className={`fa-solid ${toast.isError ? 'fa-circle-exclamation' : 'fa-circle-check'}`}
            style={{ color: toast.isError ? '#ef5350' : '#2aacc8', fontSize: '15px' }}
          />
          <span>{toast.message}</span>
        </div>
      )}
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextType {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
}
