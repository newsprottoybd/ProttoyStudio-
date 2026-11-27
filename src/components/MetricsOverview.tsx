import React from 'react';
import type { Metrics } from '../types.ts';
import { formatBanglaNumber } from '../services/api.ts';

interface MetricsOverviewProps {
  metrics: Metrics;
}

export const MetricsOverview: React.FC<MetricsOverviewProps> = ({ metrics }) => {
  return (
    <section className="metrics-section">
      <div className="metrics-grid">
        <div className="metric-card">
          <div className="metric-icon-box blue">
            <i className="fa-solid fa-newspaper"></i>
          </div>
          <div className="metric-info">
            <span className="metric-val">{formatBanglaNumber(metrics.totalNews)}</span>
            <span className="metric-title">মোট নিউজ</span>
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-icon-box cyan">
            <i className="fa-solid fa-eye"></i>
          </div>
          <div className="metric-info">
            <span className="metric-val">{formatBanglaNumber(metrics.totalViews)}</span>
            <span className="metric-title">মোট পাঠক (Views)</span>
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-icon-box purple">
            <i className="fa-solid fa-share-nodes"></i>
          </div>
          <div className="metric-info">
            <span className="metric-val">{formatBanglaNumber(metrics.totalShares)}</span>
            <span className="metric-title">মোট শেয়ার</span>
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-icon-box green">
            <i className="fa-solid fa-users-gear"></i>
          </div>
          <div className="metric-info">
            <span className="metric-val">{formatBanglaNumber(metrics.activeAdmins)}</span>
            <span className="metric-title">সক্রিয় মডারেটর</span>
          </div>
        </div>
      </div>
    </section>
  );
};
