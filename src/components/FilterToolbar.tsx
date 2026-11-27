import React from 'react';
import { formatBanglaNumber } from '../services/api.ts';

interface FilterToolbarProps {
  currentPrivacy: string;
  onPrivacyChange: (privacy: string) => void;
  categories: string[];
  currentCategory: string;
  onCategoryChange: (category: string) => void;
  currentSort: string;
  onSortChange: (sort: string) => void;
  totalNewsCount: number;
  displayedNewsCount: number;
  onRefreshFeed: () => void;
  onOpenPolls?: () => void;
  isRefreshing?: boolean;
}

export const FilterToolbar: React.FC<FilterToolbarProps> = ({
  currentPrivacy,
  onPrivacyChange,
  categories,
  currentCategory,
  onCategoryChange,
  currentSort,
  onSortChange,
  totalNewsCount,
  displayedNewsCount,
  onRefreshFeed,
  onOpenPolls,
  isRefreshing = false
}) => {
  return (
    <section className="filter-toolbar">
      {/* Privacy Filter Tabs */}
      <div className="privacy-tabs-row" id="privacy-tabs-list">
        <button
          type="button"
          className={`privacy-tab-btn ${currentPrivacy === 'all' ? 'active' : ''}`}
          onClick={() => onPrivacyChange('all')}
        >
          <i className="fa-solid fa-layer-group"></i> সকল অবস্থা
        </button>
        <button
          type="button"
          className={`privacy-tab-btn ${currentPrivacy === 'public' ? 'active' : ''}`}
          onClick={() => onPrivacyChange('public')}
        >
          <i className="fa-solid fa-globe"></i> উন্মুক্ত (Public)
        </button>
        <button
          type="button"
          className={`privacy-tab-btn ${currentPrivacy === 'private' ? 'active' : ''}`}
          onClick={() => onPrivacyChange('private')}
        >
          <i className="fa-solid fa-lock"></i> প্রাইভেট (Private)
        </button>
        <button
          type="button"
          className={`privacy-tab-btn ${currentPrivacy === 'draft' ? 'active' : ''}`}
          onClick={() => onPrivacyChange('draft')}
        >
          <i className="fa-solid fa-file-pen"></i> খসড়া (Drafts)
        </button>
      </div>

      {/* Category Tabs */}
      <div className="category-tabs-scroll" id="category-tabs-list">
        <button
          type="button"
          className={`cat-tab-btn ${currentCategory === 'all' ? 'active' : ''}`}
          onClick={() => onCategoryChange('all')}
        >
          সকল
        </button>
        <button
          type="button"
          className="cat-tab-btn"
          onClick={() => (onOpenPolls ? onOpenPolls() : onCategoryChange('poll'))}
        >
          <i className="fa-solid fa-chart-simple"></i> পোল (Poll)
        </button>
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            className={`cat-tab-btn ${currentCategory === cat ? 'active' : ''}`}
            onClick={() => onCategoryChange(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="filter-meta-row">
        <div className="filter-meta-left">
          <span id="news-count-display">
            {currentCategory === 'poll'
              ? `জনমত পোল: ${formatBanglaNumber(totalNewsCount)} টি`
              : (totalNewsCount === 0 && displayedNewsCount === 0
                ? 'নিউজ: ০ টি'
                : `প্রদর্শিত: ${formatBanglaNumber(displayedNewsCount)} / ${formatBanglaNumber(totalNewsCount)} টি নিউজ`)}
          </span>
          {/* Refresh Button */}
          <button
            type="button"
            className="btn-refresh-feed"
            onClick={onRefreshFeed}
            disabled={isRefreshing}
            title="সর্বশেষ নিউজ লোড করুন"
          >
            <i className={`fa-solid fa-arrows-rotate ${isRefreshing ? 'fa-spin' : ''}`}></i>
            <span>{isRefreshing ? 'লোড হচ্ছে...' : 'রিফ্রেশ'}</span>
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <label htmlFor="sort-select" style={{ fontSize: '11px', color: '#7f91a4' }}>
            সাজান:
          </label>
          <select
            id="sort-select"
            className="sort-select"
            value={currentSort}
            onChange={(e) => onSortChange(e.target.value)}
          >
            <option value="newest">সর্বশেষ প্রকাশিত</option>
            <option value="views">জনপ্রিয়তা (Views)</option>
            <option value="shares">শেয়ার সংখ্যা</option>
          </select>
        </div>
      </div>
    </section>
  );
};
