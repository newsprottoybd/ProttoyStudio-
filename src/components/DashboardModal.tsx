import React from 'react';
import type { Metrics } from '../types.ts';
import { MetricsOverview } from './MetricsOverview.tsx';

interface DashboardModalProps {
  isOpen: boolean;
  onClose: () => void;
  metrics: Metrics;
}

export const DashboardModal: React.FC<DashboardModalProps> = ({ isOpen, onClose, metrics }) => {
  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-box-header">
          <h3>
            <i className="fa-solid fa-gauge-high" style={{ color: '#2aacc8' }}></i>
            <span>ড্যাশবোর্ড (Dashboard)</span>
          </h3>
          <button
            type="button"
            className="drawer-close-btn"
            onClick={onClose}
            title="বন্ধ করুন"
            aria-label="Close"
          >
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div className="modal-box-body">
          <MetricsOverview metrics={metrics} />
        </div>

        <div className="modal-box-footer">
          <button type="button" className="btn-modal primary" onClick={onClose}>
            বন্ধ করুন
          </button>
        </div>
      </div>
    </div>
  );
};
