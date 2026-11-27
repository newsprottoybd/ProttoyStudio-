import React, { useRef, useEffect } from 'react';

interface SearchPanelProps {
  isOpen: boolean;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onClear: () => void;
}

export const SearchPanel: React.FC<SearchPanelProps> = ({
  isOpen,
  searchQuery,
  onSearchChange,
  onClear
}) => {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="search-expand-bar">
      <div className="search-input-wrapper">
        <i className="fa-solid fa-magnifying-glass search-icon"></i>
        <input
          ref={inputRef}
          type="text"
          className="search-input"
          placeholder="শিরোনাম, ক্যাটাগরি বা লেখক দিয়ে খুঁজুন..."
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          autoComplete="off"
        />
        {searchQuery.length > 0 && (
          <button
            type="button"
            className="search-clear-btn"
            onClick={onClear}
            title="মুছে ফেলুন"
            aria-label="Clear Search"
          >
            <i className="fa-solid fa-xmark"></i>
          </button>
        )}
      </div>
    </div>
  );
};
