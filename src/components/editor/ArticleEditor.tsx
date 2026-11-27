import React, { useState, useEffect, useRef, useMemo } from 'react';
import type { Post, User } from '../../types.ts';
import { apiRequest, formatBanglaNumber } from '../../services/api.ts';
import { useToast } from '../../context/ToastContext.tsx';
import { compressImageFile } from '../../utils/shareUtils.ts';

/**
 * Format embedded CSS rules inside style blocks with proper indentation
 */
function formatCssRules(cssText: string, baseIndent: string = '  '): string {
  if (!cssText) return '';
  const clean = cssText.replace(/\s+/g, ' ').trim();
  let result = '';
  let i = 0;
  let indentLevel = 1;
  const getIndent = () => baseIndent.repeat(indentLevel);

  while (i < clean.length) {
    const char = clean[i];
    if (char === '{') {
      result = result.trimEnd() + ' {\n' + getIndent();
      indentLevel++;
      i++;
    } else if (char === '}') {
      indentLevel = Math.max(0, indentLevel - 1);
      result = result.trimEnd() + '\n' + getIndent() + '}\n';
      i++;
    } else if (char === ';') {
      result += ';\n' + getIndent();
      i++;
    } else {
      result += char;
      i++;
    }
  }
  return result.trim();
}

/**
 * Formats HTML and CSS code so each tag and CSS rule is on its own proper line
 */
export function formatHtmlAndCss(html: string): string {
  if (!html) return '';

  const styleBlocks: string[] = [];
  let processed = html.replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_, cssContent) => {
    const formattedCss = formatCssRules(cssContent, '  ');
    const placeholder = `___STYLE_BLOCK_${styleBlocks.length}___`;
    styleBlocks.push(`<style>\n  ${formattedCss}\n</style>`);
    return `\n${placeholder}\n`;
  });

  processed = processed
    .replace(/>\s*</g, '><')
    .replace(/(<(?:\/)?(?:p|div|section|article|header|footer|figure|figcaption|blockquote|h[1-6]|ul|ol|li|table|thead|tbody|tr|th|td|hr|pre|form|iframe)\b[^>]*>)/gi, '\n$1\n')
    .replace(/(<(?:br|hr|img|input)\b[^>]*>)/gi, '\n$1\n');

  const rawLines = processed.split('\n');
  const formattedLines: string[] = [];
  let indentLevel = 0;
  const indent = '  ';

  const voidTags = new Set([
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
    'link', 'meta', 'param', 'source', 'track', 'wbr'
  ]);

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) continue;

    const stylePlaceholderMatch = line.match(/^___STYLE_BLOCK_(\d+)___$/);
    if (stylePlaceholderMatch) {
      const idx = parseInt(stylePlaceholderMatch[1], 10);
      const styleBlock = styleBlocks[idx];
      if (styleBlock) {
        const indentedStyle = styleBlock
          .split('\n')
          .map(l => (l.trim() ? indent.repeat(indentLevel) + l : ''))
          .join('\n');
        formattedLines.push(indentedStyle);
      }
      continue;
    }

    const isClosing = /^<\/[a-zA-Z0-9_-]+>/.test(line);
    const isSelfClosing = /^<([a-zA-Z0-9_-]+)[^>]*\/>/.test(line) ||
      voidTags.has((line.match(/^<([a-zA-Z0-9_-]+)/)?.[1] || '').toLowerCase());
    const isSingleLinePair = /^<([a-zA-Z0-9_-]+)[^>]*>.*<\/\1>$/.test(line);
    const isOpening = /^<[a-zA-Z0-9_-]+[^>]*>/.test(line);

    if (isClosing) {
      indentLevel = Math.max(0, indentLevel - 1);
    }

    formattedLines.push(indent.repeat(indentLevel) + line);

    if (isOpening && !isClosing && !isSelfClosing && !isSingleLinePair) {
      indentLevel++;
    }
  }

  return formattedLines.join('\n');
}

/**
 * Real-time syntax highlighter for HTML & CSS inside the code editor.
 * Returns safe HTML with styled span tags for line rendering.
 */
export function highlightCodeSyntax(code: string): string {
  if (!code) return '';

  const escapeHtml = (text: string) =>
    text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const escaped = escapeHtml(code);
  const tokenRegex = /(&lt;!--[\s\S]*?--&gt;)|(&lt;(\/?[a-zA-Z0-9_-]+)([\s\S]*?)(\/?)&gt;)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let result = '';

  while ((match = tokenRegex.exec(escaped)) !== null) {
    if (match.index > lastIndex) {
      result += escaped.substring(lastIndex, match.index);
    }

    if (match[1]) {
      result += `<span class="syn-comment">${match[1]}</span>`;
    } else if (match[2]) {
      const isClosing = match[3].startsWith('/');
      const tagName = isClosing ? match[3].slice(1) : match[3];
      const rawAttrs = match[4] || '';
      const isSelfClosing = match[5] === '/';

      let highlightedAttrs = '';
      if (rawAttrs) {
        const attrRegex = /([a-zA-Z0-9_:-]+)(?:(\s*=\s*)("([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
        let attrLast = 0;
        let attrMatch: RegExpExecArray | null;
        while ((attrMatch = attrRegex.exec(rawAttrs)) !== null) {
          if (attrMatch.index > attrLast) {
            highlightedAttrs += rawAttrs.substring(attrLast, attrMatch.index);
          }
          const attrName = attrMatch[1];
          const eq = attrMatch[2] || '';
          const attrVal = attrMatch[3] || '';
          highlightedAttrs += `<span class="syn-attr-name">${attrName}</span>`;
          if (eq) {
            highlightedAttrs += eq;
            highlightedAttrs += `<span class="syn-attr-val">${attrVal}</span>`;
          }
          attrLast = attrRegex.lastIndex;
        }
        if (attrLast < rawAttrs.length) {
          highlightedAttrs += rawAttrs.substring(attrLast);
        }
      }

      result += `<span class="syn-bracket">&lt;${isClosing ? '/' : ''}</span>` +
        `<span class="syn-tag">${tagName}</span>` +
        highlightedAttrs +
        `<span class="syn-bracket">${isSelfClosing ? '/' : ''}&gt;</span>`;
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < escaped.length) {
    result += escaped.substring(lastIndex);
  }

  result = result.replace(/(<span class="syn-tag">style<\/span>[\s\S]*?<span class="syn-bracket">&gt;<\/span>)([\s\S]*?)(<span class="syn-bracket">&lt;\/<\/span><span class="syn-tag">style<\/span>)/gi, (_, openTag, cssBody, closeTag) => {
    const highlightedCss = cssBody
      .replace(/([^{};\n]+)\s*\{/g, '<span class="syn-css-sel">$1</span>{')
      .replace(/([a-zA-Z0-9_-]+)\s*:\s*([^;}\n]+)(;?)/g, '<span class="syn-css-prop">$1</span>: <span class="syn-css-val">$2</span><span class="syn-css-punct">$3</span>')
      .replace(/\/\*[\s\S]*?\*\//g, '<span class="syn-comment">$&</span>');

    return openTag + highlightedCss + closeTag;
  });

  return result;
}

interface ArticleEditorProps {
  currentUser: User | null;
  categories: string[];
  editingPostId: string | null;
  initialData?: {
    title: string;
    content: string;
    category: string;
    channel: string;
    privacy?: 'public' | 'private' | 'draft';
    publishedAs?: 'profile' | 'website';
    tags?: string[];
    location?: any;
  } | null;
  onBackToHome: () => void;
  onOpenPublishSettings: (articleData: {
    title: string;
    content: string;
    category: string;
    channel: string;
    privacy?: 'public' | 'private' | 'draft';
    publishedAs?: 'profile' | 'website';
    tags?: string[];
    location?: any;
  }) => void;
}

export const ArticleEditor: React.FC<ArticleEditorProps> = ({
  currentUser,
  categories,
  editingPostId,
  initialData,
  onBackToHome,
  onOpenPublishSettings,
}) => {
  const { showToast } = useToast();

  const [title, setTitle] = useState(initialData?.title || '');
  const [category, setCategory] = useState(initialData?.category || '');
  const [channel, setChannel] = useState(initialData?.channel || 'Prottoy Studio');
  const [contentHtml, setContentHtml] = useState(initialData?.content || '');

  // Editing post metadata
  const [editingPostTitle, setEditingPostTitle] = useState<string | null>(
    initialData?.title ? (initialData.title.slice(0, 30) + (initialData.title.length > 30 ? '...' : '')) : null
  );
  const [existingPostMeta, setExistingPostMeta] = useState<{
    privacy?: 'public' | 'private' | 'draft';
    publishedAs?: 'profile' | 'website';
    tags?: string[];
    location?: any;
  }>({
    privacy: initialData?.privacy,
    publishedAs: initialData?.publishedAs,
    tags: initialData?.tags,
    location: initialData?.location
  });

  // Category Autocomplete
  const [categoryQuery, setCategoryQuery] = useState('');
  const [showCategoryDropdown, setShowCategoryDropdown] = useState(false);

  // Source Code Mode
  const [isCodeMode, setIsCodeMode] = useState(false);
  const [sourceCode, setSourceCode] = useState('');

  // Dropdown Popups
  const [showTypographyMenu, setShowTypographyMenu] = useState(false);
  const [showAlignMenu, setShowAlignMenu] = useState(false);
  const [showListMenu, setShowListMenu] = useState(false);
  const [showEmojiMenu, setShowEmojiMenu] = useState(false);

  // Color Popup
  const [showColorPopup, setShowColorPopup] = useState(false);
  const [hexColor, setHexColor] = useState('2AACC8');

  // Link Modal
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkText, setLinkText] = useState('');
  const [linkBlank, setLinkBlank] = useState(true);
  const [linkPreviewActive, setLinkPreviewActive] = useState(false);

  const isImageLink = (url: string) => {
    if (!url) return false;
    const clean = url.trim().toLowerCase();
    return (
      clean.startsWith('data:image/') ||
      /\.(jpeg|jpg|gif|png|webp|svg|bmp|avif)($|\?|#)/i.test(clean) ||
      clean.includes('images.unsplash.com') ||
      clean.includes('/uploads/')
    );
  };

  const getYouTubeId = (url: string) => {
    if (!url) return null;
    const cleanUrl = url.trim();
    const regExp = /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/|youtube\.com\/shorts\/)([^"&?\/\s]{11})/;
    const match = cleanUrl.match(regExp);
    return match ? match[1] : null;
  };

  // LaTeX Modal
  const [showLatexModal, setShowLatexModal] = useState(false);
  const [latexFormula, setLatexFormula] = useState('');

  // File Upload Bottom Sheet
  const [showUploadSheet, setShowUploadSheet] = useState(false);

  // Sidebar Recent Posts
  const [recentPosts, setRecentPosts] = useState<Post[]>([]);
  const [loadingRecent, setLoadingRecent] = useState(false);

  // Undo / Redo History (Synchronous Ref-based Stack to guarantee isolated, step-by-step undo/redo)
  const historyStackRef = useRef<string[]>(['']);
  const historyIndexRef = useRef<number>(0);
  const isApplyingHistoryRef = useRef<boolean>(false);
  const debounceHistoryTimerRef = useRef<any>(null);

  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  // Local Storage Draft Recovery States
  const DRAFT_STORAGE_KEY = 'prottoy_editor_autosaved_draft';
  const [hasRecoveredDraft, setHasRecoveredDraft] = useState(false);
  const [draftSavedTime, setDraftSavedTime] = useState<string | null>(null);
  const [isDraftAutosaved, setIsDraftAutosaved] = useState(false);

  const editorRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const savedRangeRef = useRef<Range | null>(null);

  // Fullscreen HTML/CSS Code Editor Refs & Computed Values
  const codeTextareaRef = useRef<HTMLTextAreaElement>(null);
  const codePreRef = useRef<HTMLPreElement>(null);
  const codeLineNumbersRef = useRef<HTMLDivElement>(null);

  const codeLines = useMemo(() => sourceCode.split('\n'), [sourceCode]);
  const highlightedCodeHtml = useMemo(() => highlightCodeSyntax(sourceCode), [sourceCode]);

  // Synchronize undo/redo buttons state
  const syncUndoRedoState = () => {
    setCanUndo(historyIndexRef.current > 0);
    setCanRedo(historyIndexRef.current < historyStackRef.current.length - 1);
  };

  // Save selection before opening modal
  const saveSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current) {
      const r = sel.getRangeAt(0);
      if (editorRef.current.contains(r.commonAncestorContainer)) {
        savedRangeRef.current = r.cloneRange();
      }
    }
  };

  const restoreSelection = () => {
    if (savedRangeRef.current && editorRef.current) {
      const sel = window.getSelection();
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(savedRangeRef.current);
      }
      editorRef.current.focus();
    }
  };

  // Push an isolated snapshot to history
  const recordHistorySnapshot = (html: string, immediate = false) => {
    if (isApplyingHistoryRef.current) return;

    const commitSnapshot = () => {
      const stack = historyStackRef.current;
      const currIdx = historyIndexRef.current;
      const lastSnapshot = stack[currIdx];

      // Avoid duplicate consecutive snapshots
      if (lastSnapshot === html) return;

      // Slice out any redo steps forward
      const newStack = stack.slice(0, currIdx + 1);
      newStack.push(html);

      // Keep up to 80 undo/redo steps
      if (newStack.length > 80) {
        newStack.shift();
      }

      historyStackRef.current = newStack;
      historyIndexRef.current = newStack.length - 1;
      syncUndoRedoState();
    };

    if (immediate) {
      if (debounceHistoryTimerRef.current) {
        clearTimeout(debounceHistoryTimerRef.current);
        debounceHistoryTimerRef.current = null;
      }
      commitSnapshot();
    } else {
      if (debounceHistoryTimerRef.current) {
        clearTimeout(debounceHistoryTimerRef.current);
      }
      debounceHistoryTimerRef.current = setTimeout(commitSnapshot, 400);
    }
  };

  const handleUndo = () => {
    // Flush any pending typing snapshot before undoing
    if (debounceHistoryTimerRef.current) {
      clearTimeout(debounceHistoryTimerRef.current);
      debounceHistoryTimerRef.current = null;
      if (editorRef.current) {
        const currentHtml = editorRef.current.innerHTML;
        const stack = historyStackRef.current;
        const currIdx = historyIndexRef.current;
        if (stack[currIdx] !== currentHtml) {
          const newStack = stack.slice(0, currIdx + 1);
          newStack.push(currentHtml);
          historyStackRef.current = newStack;
          historyIndexRef.current = newStack.length - 1;
        }
      }
    }

    if (historyIndexRef.current > 0) {
      isApplyingHistoryRef.current = true;
      historyIndexRef.current -= 1;
      const targetHtml = historyStackRef.current[historyIndexRef.current];
      if (editorRef.current) {
        editorRef.current.innerHTML = targetHtml;
      }
      setContentHtml(targetHtml);
      syncUndoRedoState();
      isApplyingHistoryRef.current = false;
      showToast('পূর্বাবস্থায় ফেরানো হয়েছে (Undo)');
    }
  };

  const handleRedo = () => {
    if (historyIndexRef.current < historyStackRef.current.length - 1) {
      isApplyingHistoryRef.current = true;
      historyIndexRef.current += 1;
      const targetHtml = historyStackRef.current[historyIndexRef.current];
      if (editorRef.current) {
        editorRef.current.innerHTML = targetHtml;
      }
      setContentHtml(targetHtml);
      syncUndoRedoState();
      isApplyingHistoryRef.current = false;
      showToast('পুনরায় প্রয়োগ করা হয়েছে (Redo)');
    }
  };

  // Restore initialData into contentEditable if provided
  useEffect(() => {
    if (editorRef.current && initialData?.content && !editorRef.current.innerHTML) {
      editorRef.current.innerHTML = initialData.content;
      setContentHtml(initialData.content);
      historyStackRef.current = [initialData.content];
      historyIndexRef.current = 0;
      syncUndoRedoState();
    }
  }, [initialData]);

  // Load editing post data if edit id is provided
  useEffect(() => {
    if (!editingPostId) {
      if (!initialData?.title) {
        setEditingPostTitle(null);
      }
      return;
    }

    // If initialData already has staged content from this session, retain user's edits
    if (initialData && (initialData.title || initialData.content)) {
      return;
    }

    apiRequest<{ success: boolean; post: Post }>(`/api/posts/${editingPostId}`).then((res) => {
      if (res.ok && res.data?.post) {
        const p = res.data.post;
        setTitle(p.title || '');
        setCategory(p.category || '');
        setChannel(p.channel || 'Prottoy Studio');
        setContentHtml(p.content || '');
        setEditingPostTitle(p.title || 'শিরোনামহীন নিউজ');
        setExistingPostMeta({
          privacy: (p.privacy || (p.published ? 'public' : 'draft')) as any,
          publishedAs: (p.publishedAs || 'website') as any,
          tags: p.tags,
          location: p.location
        });
        if (editorRef.current) {
          editorRef.current.innerHTML = p.content || '';
        }
        historyStackRef.current = [p.content || ''];
        historyIndexRef.current = 0;
        syncUndoRedoState();
        showToast(`সম্পাদনার জন্য লোড হয়েছে: "${(p.title || '').slice(0, 24)}..."`);
      }
    });
  }, [editingPostId, initialData]);

  // Local Storage Draft Recovery (Runs when starting fresh or navigating to editor)
  useEffect(() => {
    if (editingPostId) return; // Do not overwrite when explicitly editing an existing post
    if (initialData?.title || initialData?.content) return; // Do not overwrite if returning from settings

    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const draft = JSON.parse(raw);
        if (draft && (draft.title || draft.content)) {
          if (draft.title) setTitle(draft.title);
          if (draft.category) setCategory(draft.category);
          if (draft.channel) setChannel(draft.channel);
          if (draft.content) {
            setContentHtml(draft.content);
            if (editorRef.current) {
              editorRef.current.innerHTML = draft.content;
            }
            historyStackRef.current = [draft.content];
            historyIndexRef.current = 0;
            syncUndoRedoState();
          }
          if (draft.existingPostMeta) {
            setExistingPostMeta(draft.existingPostMeta);
          }
          setHasRecoveredDraft(true);
          const timeStr = draft.savedAt ? new Date(draft.savedAt).toLocaleTimeString('bn-BD') : '';
          setDraftSavedTime(timeStr);
          setIsDraftAutosaved(true);
          showToast('লোকাল ডিভাইসে সংরক্ষিত অসম্পূর্ণ ড্রাফট উদ্ধার করা হয়েছে');
        }
      }
    } catch (e) {
      console.warn('[Draft Storage] Error loading draft:', e);
    }
  }, [editingPostId, initialData]);

  // Debounced Local Storage Auto-save
  useEffect(() => {
    if (editingPostId) return; // Auto-save local draft for new articles
    const plain = (editorRef.current?.innerText || contentHtml || '').trim();
    if (!title.trim() && !plain) {
      return;
    }

    const timer = setTimeout(() => {
      try {
        const draftPayload = {
          title,
          content: editorRef.current?.innerHTML || contentHtml,
          category,
          channel,
          existingPostMeta,
          savedAt: new Date().toISOString()
        };
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draftPayload));
        setIsDraftAutosaved(true);
        setDraftSavedTime(new Date().toLocaleTimeString('bn-BD'));
      } catch (err) {
        console.warn('[Draft Storage] Auto-save failed:', err);
      }
    }, 700);

    return () => clearTimeout(timer);
  }, [title, contentHtml, category, channel, existingPostMeta, editingPostId]);

  // Clear local draft manually
  const handleClearDraft = () => {
    if (!window.confirm('আপনি কি ড্রাফট মুছে ফেলে সম্পূর্ণ নতুনভাবে নিউজ লিখতে চান?')) {
      return;
    }
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {}
    setTitle('');
    setCategory('');
    setContentHtml('');
    if (editorRef.current) editorRef.current.innerHTML = '';
    historyStackRef.current = [''];
    historyIndexRef.current = 0;
    syncUndoRedoState();
    setHasRecoveredDraft(false);
    setIsDraftAutosaved(false);
    setDraftSavedTime(null);
    showToast('সংরক্ষিত ড্রাফট সফলভাবে মুছে ফেলা হয়েছে');
  };

  // Mobile Virtual Keyboard Handling: Keep navigation bar & toolbar visible above keyboard
  useEffect(() => {
    const handleViewportChange = () => {
      if (window.visualViewport) {
        const h = window.visualViewport.height;
        document.documentElement.style.setProperty('--app-height', `${h}px`);
      }
    };

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', handleViewportChange);
      window.visualViewport.addEventListener('scroll', handleViewportChange);
      handleViewportChange();
    }

    return () => {
      if (window.visualViewport) {
        window.visualViewport.removeEventListener('resize', handleViewportChange);
        window.visualViewport.removeEventListener('scroll', handleViewportChange);
      }
      document.documentElement.style.removeProperty('--app-height');
    };
  }, []);

  // Keyboard Shortcuts (Ctrl+B, Ctrl+I, Ctrl+U, Ctrl+Z, Ctrl+Y)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !isCodeMode) {
        const key = e.key.toLowerCase();
        if (key === 'b') {
          e.preventDefault();
          execCmd('bold');
        } else if (key === 'i') {
          e.preventDefault();
          execCmd('italic');
        } else if (key === 'u') {
          e.preventDefault();
          execCmd('underline');
        } else if (key === 'z') {
          e.preventDefault();
          if (e.shiftKey) {
            handleRedo();
          } else {
            handleUndo();
          }
        } else if (key === 'y') {
          e.preventDefault();
          handleRedo();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isCodeMode]);

  // Load Recent Posts for desktop sidebar
  const loadRecentPosts = async () => {
    setLoadingRecent(true);
    try {
      const res = await apiRequest<{ success: boolean; posts: Post[] }>('/api/posts?limit=8');
      if (res.ok && res.data?.posts) {
        setRecentPosts(res.data.posts);
      }
    } finally {
      setLoadingRecent(false);
    }
  };

  useEffect(() => {
    loadRecentPosts();
  }, []);

  // Sync contenteditable input with granular isolated snapshotting
  const handleEditorInput = (immediate = false) => {
    if (editorRef.current) {
      const html = editorRef.current.innerHTML;
      setContentHtml(html);
      recordHistorySnapshot(html, immediate);
    }
  };

  // Metrics computation
  const plainText = editorRef.current?.innerText || '';
  const fullText = (title + ' ' + plainText).trim();
  const wordCount = fullText ? fullText.split(/\s+/).filter(Boolean).length : 0;
  const charCount = fullText.length;
  const readingTime = Math.max(1, Math.ceil(wordCount / 180));

  // Execute formatting command with immediate history snapshot
  const execCmd = (cmd: string, val: string | null = null) => {
    restoreSelection();
    if (cmd === 'formatBlock' && val) {
      try {
        document.execCommand('formatBlock', false, val);
      } catch {
        const cleanTag = val.replace(/[<>]/g, '');
        document.execCommand('formatBlock', false, cleanTag);
      }
    } else {
      document.execCommand(cmd, false, val || undefined);
    }
    handleEditorInput(true);
    saveSelection();
  };

  // Insert HTML snippet with immediate history snapshot
  const insertHtml = (htmlSnippet: string) => {
    restoreSelection();
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const div = document.createElement('div');
      div.innerHTML = htmlSnippet;
      const frag = document.createDocumentFragment();
      let node;
      while ((node = div.firstChild)) {
        frag.appendChild(node);
      }
      range.insertNode(frag);
    } else if (editorRef.current) {
      editorRef.current.innerHTML += htmlSnippet;
    }
    handleEditorInput(true);
  };

  // Text Color Apply
  const applyTextColor = (color: string) => {
    restoreSelection();
    execCmd('foreColor', color);
    setShowColorPopup(false);
    showToast(`টেক্সট রঙ প্রয়োগ করা হয়েছে: ${color}`);
  };

  // Standard Hyperlink Save
  const handleSaveLink = () => {
    if (!linkUrl.trim()) {
      showToast('লিঙ্ক ঠিকানা দিন', true);
      return;
    }
    const cleanUrl = linkUrl.trim().startsWith('http') ? linkUrl.trim() : `https://${linkUrl.trim()}`;
    const displayText = linkText.trim() || cleanUrl;
    const anchorHtml = `<a href="${cleanUrl}" ${linkBlank ? 'target="_blank" rel="noopener noreferrer"' : ''}>${displayText}</a>`;
    insertHtml(anchorHtml);
    setShowLinkModal(false);
    setLinkUrl('');
    setLinkText('');
    setLinkPreviewActive(false);
    showToast('সাধারণ লিঙ্ক যুক্ত হয়েছে');
  };

  // Insert as Direct Media / Preview (Image or Video or Card)
  const handleInsertMediaLink = () => {
    if (!linkUrl.trim()) {
      showToast('লিঙ্ক ঠিকানা দিন', true);
      return;
    }
    const cleanUrl = linkUrl.trim().startsWith('http') ? linkUrl.trim() : `https://${linkUrl.trim()}`;
    const ytId = getYouTubeId(cleanUrl);
    const isImg = isImageLink(cleanUrl);

    if (ytId) {
      const videoHtml = `
        <div class="video-embed-box" contenteditable="false" style="position:relative; padding-bottom:56.25%; height:0; overflow:hidden; border-radius:10px; margin:16px 0; background:#000; box-shadow:0 4px 14px rgba(0,0,0,0.4);">
          <iframe src="https://www.youtube.com/embed/${ytId}" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen style="position:absolute; top:0; left:0; width:100%; height:100%; border:none;"></iframe>
        </div><div><br></div>
      `;
      insertHtml(videoHtml);
      showToast('ভিডিও সরাসরি প্রদর্শনের জন্য যুক্ত হয়েছে');
    } else if (isImg) {
      const figHtml = `
        <figure class="editor-figure" contenteditable="false">
          <img src="${cleanUrl}" class="editor-image-preview" alt="${linkText || 'News Image'}" />
          <figcaption contenteditable="true" placeholder="ক্যাপশন লিখুন...">${linkText || 'ক্যাপশন লিখুন...'}</figcaption>
        </figure><div><br></div>
      `;
      insertHtml(figHtml);
      showToast('ছবি সরাসরি প্রদর্শনের জন্য যুক্ত হয়েছে');
    } else {
      const displayText = linkText.trim() || cleanUrl;
      const previewCardHtml = `
        <div class="link-preview-embed" contenteditable="false" style="border:1px solid rgba(42,172,200,0.3); border-radius:8px; padding:12px; margin:14px 0; background:rgba(18,29,43,0.7); display:flex; gap:12px; align-items:center;">
          <i class="fa-solid fa-link" style="font-size:20px; color:#2aacc8;"></i>
          <div>
            <a href="${cleanUrl}" ${linkBlank ? 'target="_blank" rel="noopener noreferrer"' : ''} style="font-weight:600; color:#2aacc8; text-decoration:underline;">${displayText}</a>
            <p style="margin:2px 0 0; font-size:11px; color:#7f91a4;">${cleanUrl}</p>
          </div>
        </div><div><br></div>
      `;
      insertHtml(previewCardHtml);
      showToast('লিঙ্ক প্রিভিউ কার্ড যুক্ত হয়েছে');
    }

    setShowLinkModal(false);
    setLinkUrl('');
    setLinkText('');
    setLinkPreviewActive(false);
  };

  // LaTeX equation apply
  const handleApplyLatex = () => {
    if (!latexFormula.trim()) return;
    const badgeHtml = `<span class="latex-badge" contenteditable="false">\\(${latexFormula.trim()}\\)</span>&nbsp;`;
    insertHtml(badgeHtml);
    setShowLatexModal(false);
    setLatexFormula('');
    showToast('সমীকরণ যুক্ত হয়েছে');
  };

  // File & Image uploads
  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const input = e.target;
    if (!file) return;

    try {
      // 1) shrink in the browser so the upload always fits and loads fast
      let base64 = '';
      try {
        base64 = await compressImageFile(file);
      } catch {
        base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(file);
        });
      }

      // 2) upload to the server to get a permanent public URL (needed for share previews)
      let finalUrl = base64;
      let uploaded = false;
      try {
        const uploadRes = await apiRequest<{ success: boolean; url: string; message?: string }>('/api/upload', {
          method: 'POST',
          body: JSON.stringify({ imageBase64: base64, filename: file.name })
        }, 30000);
        if (uploadRes.ok && uploadRes.data?.url) {
          finalUrl = uploadRes.data.url;
          uploaded = true;
        } else if (uploadRes.data?.message) {
          showToast(uploadRes.data.message, true);
        }
      } catch {}

      const figHtml = `
        <figure class="editor-figure" contenteditable="false">
          <img src="${finalUrl}" class="editor-image-preview" alt="News Image">
          <figcaption contenteditable="true" placeholder="ক্যাপশন লিখুন...">ক্যাপশন লিখুন...</figcaption>
        </figure><div><br></div>
      `;
      insertHtml(figHtml);
      setShowUploadSheet(false);
      // If the upload failed the picture is still kept; the server converts it to a hosted file when the news is published.
      showToast(uploaded ? 'ছবি যুক্ত হয়েছে' : 'ছবি যুক্ত হয়েছে (পাবলিশের সময় সংরক্ষণ হবে)');
    } catch {
      showToast('ছবি যুক্ত করা যায়নি, আবার চেষ্টা করুন', true);
    } finally {
      input.value = '';
    }
  };

  const handleDocFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fileBox = `
      <div class="file-attachment-box" contenteditable="false">
        <i class="fa-solid fa-file-lines" style="font-size:24px; color:#2aacc8;"></i>
        <div>
          <strong>${file.name}</strong><br>
          <small style="color:#7f91a4">${(file.size / 1024).toFixed(1)} KB</small>
        </div>
      </div><div><br></div>
    `;
    insertHtml(fileBox);
    setShowUploadSheet(false);
    showToast('ফাইল যুক্ত হয়েছে');
    e.target.value = '';
  };

  // Fullscreen HTML & CSS Code Mode Handlers
  const openCodeMode = () => {
    const raw = editorRef.current?.innerHTML || contentHtml || '';
    const formatted = formatHtmlAndCss(raw);
    setSourceCode(formatted);
    setIsCodeMode(true);
  };

  const applyCodeMode = () => {
    if (editorRef.current) {
      editorRef.current.innerHTML = sourceCode;
    }
    setContentHtml(sourceCode);
    recordHistorySnapshot(sourceCode, true);
    setIsCodeMode(false);
    showToast('কোড পরিবর্তন সফলভাবে প্রয়োগ করা হয়েছে');
  };

  const cancelCodeMode = () => {
    setIsCodeMode(false);
  };

  const handleCodeKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const textarea = e.currentTarget;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const val = textarea.value;
      const next = val.substring(0, start) + '  ' + val.substring(end);
      setSourceCode(next);
      requestAnimationFrame(() => {
        if (textarea) {
          textarea.selectionStart = textarea.selectionEnd = start + 2;
        }
      });
    }
  };

  const handleCodeScroll = () => {
    if (codeTextareaRef.current) {
      const { scrollTop, scrollLeft } = codeTextareaRef.current;
      if (codePreRef.current) {
        codePreRef.current.scrollTop = scrollTop;
        codePreRef.current.scrollLeft = scrollLeft;
      }
      if (codeLineNumbersRef.current) {
        codeLineNumbersRef.current.scrollTop = scrollTop;
      }
    }
  };

  // Reset to new news
  const handleStartNewNews = () => {
    setTitle('');
    setCategory('');
    setContentHtml('');
    setEditingPostTitle(null);
    if (editorRef.current) editorRef.current.innerHTML = '';
    historyStackRef.current = [''];
    historyIndexRef.current = 0;
    syncUndoRedoState();
    showToast('নতুন নিউজ শুরু করার জন্য এডিটর খালি করা হয়েছে');
  };

  // Proceed to Publication Settings Page
  const handleProceedToPublish = () => {
    if (!title.trim()) {
      showToast('অনুগ্রহ করে নিউজের শিরোনাম লিখুন', true);
      return;
    }
    const currentHtml = isCodeMode ? sourceCode : (editorRef.current?.innerHTML || contentHtml);
    if (!currentHtml || !editorRef.current?.innerText.trim()) {
      showToast('অনুগ্রহ করে নিউজের বিস্তারিত বিবরণ লিখুন', true);
      return;
    }
    if (!category.trim()) {
      showToast('অনুগ্রহ করে নিউজের ক্যাটাগরি নির্বাচন করুন', true);
      setShowCategoryDropdown(true);
      return;
    }

    onOpenPublishSettings({
      title: title.trim(),
      content: currentHtml,
      category: category.trim(),
      channel: channel.trim() || 'Prottoy Studio',
      ...existingPostMeta
    });
  };

  return (
    <div className="app-container">
      {/* Top Navigation Bar */}
      <header className="header">
        <div className="header-left">
          <button
            type="button"
            className="icon-btn"
            onClick={onBackToHome}
            title="হোম পেজে ফিরুন"
            style={{ background: 'transparent', border: 'none' }}
          >
            <i className="fa-solid fa-arrow-left"></i>
          </button>

          <div className="avatar" title="প্রোফাইল">
            <span>{(currentUser?.name || 'P').charAt(0).toUpperCase()}</span>
          </div>

          <div className="title-info">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <input
                type="text"
                className="channel-name-input"
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                autoComplete="off"
                spellCheck="false"
                title="চ্যানেলের নাম"
              />
            </div>
            <div className="category-container">
              <input
                type="text"
                id="category-input"
                placeholder="ক্যাটাগরি নির্বাচন..."
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setCategoryQuery(e.target.value);
                  setShowCategoryDropdown(true);
                }}
                onFocus={() => setShowCategoryDropdown(true)}
                autoComplete="off"
              />
              {showCategoryDropdown && (
                <div id="category-dropdown" className="dropdown-list">
                  {currentUser?.role !== 'moderator' && categoryQuery.trim() && !categories.some(c => c.toLowerCase() === categoryQuery.trim().toLowerCase()) && (
                    <div
                      className="dropdown-item create-category-action"
                      onClick={() => {
                        setCategory(categoryQuery.trim());
                        setShowCategoryDropdown(false);
                        showToast(`নতুন ক্যাটাগরি নির্বাচিত: ${categoryQuery.trim()}`);
                      }}
                    >
                      <i className="fa-solid fa-plus-circle" style={{ color: '#2aacc8', marginRight: '6px' }}></i>
                      <span>নতুন ক্যাটাগরি তৈরি করুন: <strong>"{categoryQuery.trim()}"</strong></span>
                    </div>
                  )}

                  {categories
                    .filter(c => !categoryQuery.trim() || c.toLowerCase().includes(categoryQuery.trim().toLowerCase()))
                    .map((cat) => (
                      <div
                        key={cat}
                        className={`dropdown-item category-item ${category.toLowerCase() === cat.toLowerCase() ? 'selected' : ''}`}
                        onClick={() => {
                          setCategory(cat);
                          setShowCategoryDropdown(false);
                          showToast(`ক্যাটাগরি নির্বাচিত: ${cat}`);
                        }}
                      >
                        <span>
                          <i className="fa-solid fa-tag" style={{ fontSize: '10px', color: '#2aacc8', marginRight: '6px' }}></i>
                          {cat}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Undo / Redo / Code Editor */}
        <div className="header-right">
          {isDraftAutosaved && !editingPostTitle && (
            <span
              className="autosave-status-chip"
              title={draftSavedTime ? `সর্বশেষ ড্রাফট সংরক্ষিত হয়েছে: ${draftSavedTime}` : 'লোকাল ডিভাইসে সংরক্ষিত'}
              style={{
                fontSize: '11px',
                color: '#2aacc8',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                background: 'rgba(42, 172, 200, 0.12)',
                padding: '4px 8px',
                borderRadius: '12px',
                border: '1px solid rgba(42, 172, 200, 0.3)',
                whiteSpace: 'nowrap',
                marginRight: '6px'
              }}
            >
              <i className="fa-solid fa-cloud-arrow-up"></i>
              <span style={{ fontSize: '11px' }}>ড্রাফট সেভড</span>
            </span>
          )}
          <button
            type="button"
            id="undo-btn"
            className="action-btn"
            onClick={handleUndo}
            disabled={!canUndo}
            title="পূর্বের অবস্থায় ফিরুন (Undo - Ctrl+Z)"
          >
            <i className="fa-solid fa-rotate-left"></i>
          </button>
          <button
            type="button"
            id="redo-btn"
            className="action-btn"
            onClick={handleRedo}
            disabled={!canRedo}
            title="পরের অবস্থায় যান (Redo - Ctrl+Y)"
          >
            <i className="fa-solid fa-rotate-right"></i>
          </button>
          <button
            type="button"
            id="btn-code-editor"
            className={`action-btn ${isCodeMode ? 'active' : ''}`}
            onClick={openCodeMode}
            title="HTML / CSS কোড এডিটর (</>)"
          >
            <i className="fa-solid fa-code"></i>
          </button>
        </div>
      </header>

      {/* Main Responsive Workspace */}
      <main className="main-content-layout">
        <section className="editor-column">
          <div className="editor-container" onClick={() => setShowCategoryDropdown(false)}>

            {/* Recovered Local Storage Draft Banner */}
            {hasRecoveredDraft && !editingPostTitle && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  background: 'rgba(42, 172, 200, 0.12)',
                  border: '1px solid #2aacc8',
                  borderRadius: '8px',
                  padding: '8px 12px',
                  marginBottom: '12px',
                  fontSize: '13px',
                  color: '#e2e8f0',
                  flexWrap: 'wrap',
                  gap: '8px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <i className="fa-solid fa-clock-rotate-left" style={{ color: '#2aacc8' }}></i>
                  <span>
                    ডিভাইসের সংরক্ষিত খসড়া ড্রাফট উদ্ধার করা হয়েছে {draftSavedTime ? `(${draftSavedTime})` : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleClearDraft}
                  style={{
                    background: 'transparent',
                    color: '#ef5350',
                    border: '1px solid rgba(239, 83, 80, 0.6)',
                    borderRadius: '5px',
                    padding: '3px 8px',
                    fontSize: '12px',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                  title="সংরক্ষিত ড্রাফট মুছে ফেলে নতুনভাবে শুরু করুন"
                >
                  <i className="fa-solid fa-trash-can"></i> ড্রাফট মুছুন
                </button>
              </div>
            )}

            {/* Title Input */}
            <input
              type="text"
              id="article-title"
              className="title-input"
              placeholder="নিউজ শিরোনাম (Title)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoComplete="off"
            />

            {/* Visual WYSIWYG Content Area */}
            <div
              ref={editorRef}
              id="editor-content"
              className={`editor-content ${isCodeMode ? 'hidden' : ''}`}
              contentEditable={!isCodeMode}
              onInput={() => handleEditorInput(false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  setTimeout(() => handleEditorInput(true), 0);
                }
              }}
              onKeyUp={saveSelection}
              onMouseUp={saveSelection}
              data-placeholder="নিউজ বিবরণ লিখুন... (@ চাপলে ট্যাগ মেনু)"
              {...({ placeholder: "নিউজ বিবরণ লিখুন... (@ চাপলে ট্যাগ মেনু)" } as any)}
            />

            {/* Fullscreen HTML & CSS Code Mode Portal */}
            {isCodeMode && (
              <div className="code-mode-fullscreen-portal" role="dialog" aria-modal="true" aria-label="HTML ও CSS কোড এডিটর">
                <div className="code-mode-box">
                  {/* Unified Box Header with only 3 options: Back icon, Apply, Cancel */}
                  <div className="code-mode-header">
                    <div className="code-mode-header-left">
                      <button
                        type="button"
                        className="btn-code-back"
                        onClick={cancelCodeMode}
                        title="কোড মোড থেকে বের হন (বাতিল)"
                        aria-label="কোড মোড থেকে বের হন"
                      >
                        <i className="fa-solid fa-arrow-left"></i>
                      </button>
                      <div className="code-mode-title">
                        <i className="fa-solid fa-code" style={{ color: '#2aacc8' }}></i>
                        <span>HTML ও CSS কোড মোড</span>
                      </div>
                    </div>

                    <div className="code-mode-header-right">
                      <button
                        type="button"
                        className="btn-code-action save"
                        onClick={applyCodeMode}
                        title="কোড প্রয়োগ করুন"
                      >
                        <i className="fa-solid fa-check"></i>
                        <span>প্রয়োগ</span>
                      </button>
                      <button
                        type="button"
                        className="btn-code-action cancel"
                        onClick={cancelCodeMode}
                        title="বাতিল করুন"
                      >
                        <i className="fa-solid fa-xmark"></i>
                        <span>বাতিল</span>
                      </button>
                    </div>
                  </div>

                  {/* Unified Editor Area: Line Numbers, Syntax Highlight Pre, and Editable Textarea */}
                  <div className="code-mode-editor-area">
                    <div ref={codeLineNumbersRef} className="code-mode-line-numbers" aria-hidden="true">
                      {codeLines.map((_, i) => (
                        <div key={i}>{i + 1}</div>
                      ))}
                    </div>
                    <div className="code-mode-code-container">
                      <pre
                        ref={codePreRef}
                        className="code-syntax-pre"
                        aria-hidden="true"
                        dangerouslySetInnerHTML={{ __html: highlightedCodeHtml + '\n' }}
                      />
                      <textarea
                        ref={codeTextareaRef}
                        className="code-mode-textarea"
                        value={sourceCode}
                        onChange={(e) => setSourceCode(e.target.value)}
                        onKeyDown={handleCodeKeyDown}
                        onScroll={handleCodeScroll}
                        spellCheck="false"
                        autoCapitalize="off"
                        autoComplete="off"
                        autoCorrect="off"
                        placeholder="HTML ও CSS কোড এখানে লিখুন বা এডিট করুন..."
                      />
                    </div>
                  </div>

                  {/* Unified Box Footer Status */}
                  <div className="code-mode-footer">
                    <div className="code-mode-footer-info">
                      <i className="fa-solid fa-code"></i>
                      <span>সরাসরি HTML ট্যাগ ও CSS স্টাইল এডিটিং সমর্থিত</span>
                    </div>
                    <div className="code-mode-footer-stats">
                      <span>লাইন: {codeLines.length}</span>
                      <span>অক্ষর: {sourceCode.length}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Floating Text Color Palette */}
            {showColorPopup && (
              <div
                className="popup-menu text-color-popup"
                style={{ position: 'absolute', bottom: '70px', left: '20px' }}
              >
                <div className="color-popup-header">
                  <span>
                    <i className="fa-solid fa-palette" style={{ color: '#2aacc8' }}></i> টেক্সট রঙ (#HEX)
                  </span>
                  <button
                    type="button"
                    className="close-tiny-btn"
                    onClick={() => setShowColorPopup(false)}
                  >
                    <i className="fa-solid fa-xmark"></i>
                  </button>
                </div>
                <div className="color-input-row">
                  <span className="hash-symbol">#</span>
                  <input
                    type="text"
                    value={hexColor}
                    onChange={(e) => setHexColor(e.target.value.replace(/^#/, ''))}
                    maxLength={6}
                    placeholder="2AACC8"
                  />
                  <div className="color-preview-chip" style={{ backgroundColor: `#${hexColor}` }} />
                  <button
                    type="button"
                    className="btn-color-apply"
                    onClick={() => applyTextColor(`#${hexColor}`)}
                  >
                    <i className="fa-solid fa-check"></i> রঙ দিন
                  </button>
                </div>
                <div className="quick-colors-grid">
                  {['#FF0000', '#00C853', '#2979FF', '#FFD600', '#FF6D00', '#AA00FF', '#2AACC8', '#FFFFFF'].map((c) => (
                    <span
                      key={c}
                      className="quick-color-dot"
                      style={{ background: c }}
                      onClick={() => applyTextColor(c)}
                    />
                  ))}
                  <span
                    className="quick-color-dot"
                    style={{ background: 'transparent', border: '1px dashed #7f91a4' }}
                    onClick={() => applyTextColor('#ffffff')}
                    title="রিসেট"
                  >
                    <i className="fa-solid fa-ban" style={{ fontSize: '10px', color: '#ef5350' }}></i>
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Formatting Toolbar */}
          <div className="toolbar">
            <div className="tools-left">
              {/* Basic Formatting */}
              <button
                type="button"
                className="tool-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => execCmd('bold')}
                title="বোল্ড (Bold - Ctrl+B)"
              >
                <i className="fa-solid fa-bold"></i>
              </button>
              <button
                type="button"
                className="tool-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => execCmd('italic')}
                title="ইটালিক (Italic - Ctrl+I)"
              >
                <i className="fa-solid fa-italic"></i>
              </button>
              <button
                type="button"
                className="tool-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => execCmd('underline')}
                title="আন্ডারলাইন (Underline - Ctrl+U)"
              >
                <i className="fa-solid fa-underline"></i>
              </button>
              <button
                type="button"
                className="tool-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => execCmd('strikeThrough')}
                title="স্ট্রাইকথ্রু (Strikethrough)"
              >
                <i className="fa-solid fa-strikethrough"></i>
              </button>
              <button
                type="button"
                className="tool-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  saveSelection();
                  setShowColorPopup(prev => !prev);
                }}
                title="টেক্সট রঙ নির্বাচন (#HEX)"
              >
                <i className="fa-solid fa-palette"></i>
              </button>

              <div className="toolbar-separator" />

              {/* Headings & Typography */}
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  className="tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setShowTypographyMenu(prev => !prev)}
                  title="হেডিং ও টাইপোগ্রাফি (Typography)"
                >
                  Aa
                </button>
                {showTypographyMenu && (
                  <div
                    className="popup-menu"
                    style={{ position: 'absolute', bottom: '45px', left: '0', width: '200px' }}
                  >
                    <div className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => { execCmd('formatBlock', '<h1>'); setShowTypographyMenu(false); }}>
                      <i className="fa-solid fa-heading"></i> Heading 1 (প্রধান হেডিং)
                    </div>
                    <div className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => { execCmd('formatBlock', '<h2>'); setShowTypographyMenu(false); }}>
                      <i className="fa-solid fa-heading"></i> Heading 2 (সাব-হেডিং)
                    </div>
                    <div className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => { execCmd('formatBlock', '<h3>'); setShowTypographyMenu(false); }}>
                      <i className="fa-solid fa-heading"></i> Heading 3 (ছোট হেডিং)
                    </div>
                    <div className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => { execCmd('formatBlock', '<p>'); setShowTypographyMenu(false); }}>
                      <i className="fa-solid fa-font"></i> Paragraph (সাধারণ লেখা)
                    </div>
                    <div className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => { execCmd('formatBlock', '<blockquote>'); setShowTypographyMenu(false); }}>
                      <i className="fa-solid fa-quote-left"></i> Blockquote (উদ্ধৃতি)
                    </div>
                    <div className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => { execCmd('formatBlock', '<pre>'); setShowTypographyMenu(false); }}>
                      <i className="fa-solid fa-code"></i> Code Block (কোড ব্লক)
                    </div>
                  </div>
                )}
              </div>

              {/* Alignment */}
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  className="tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setShowAlignMenu(prev => !prev)}
                  title="অ্যালাইনমেন্ট সাজান"
                >
                  <i className="fa-solid fa-align-left"></i>
                </button>
                {showAlignMenu && (
                  <div
                    className="popup-menu"
                    style={{ position: 'absolute', bottom: '45px', left: '0', width: '160px' }}
                  >
                    <div className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => { execCmd('justifyLeft'); setShowAlignMenu(false); }}>
                      <i className="fa-solid fa-align-left"></i> Left (বাম)
                    </div>
                    <div className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => { execCmd('justifyCenter'); setShowAlignMenu(false); }}>
                      <i className="fa-solid fa-align-center"></i> Center (মাঝ)
                    </div>
                    <div className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => { execCmd('justifyRight'); setShowAlignMenu(false); }}>
                      <i className="fa-solid fa-align-right"></i> Right (ডান)
                    </div>
                    <div className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => { execCmd('justifyFull'); setShowAlignMenu(false); }}>
                      <i className="fa-solid fa-align-justify"></i> Justify (সমান)
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                className="tool-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => execCmd('indent')}
                title="ইনডেন্ট বাড়ান"
              >
                <i className="fa-solid fa-indent"></i>
              </button>
              <button
                type="button"
                className="tool-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => execCmd('outdent')}
                title="ইনডেন্ট কমান"
              >
                <i className="fa-solid fa-outdent"></i>
              </button>

              <div className="toolbar-separator" />

              {/* Lists */}
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  className="tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setShowListMenu(prev => !prev)}
                  title="তালিকা নির্বাচন"
                >
                  <i className="fa-solid fa-list-ul"></i>
                </button>
                {showListMenu && (
                  <div
                    className="popup-menu"
                    style={{ position: 'absolute', bottom: '45px', left: '0', width: '170px' }}
                  >
                    <div className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => { execCmd('insertUnorderedList'); setShowListMenu(false); }}>
                      <i className="fa-solid fa-list-ul"></i> Bulleted List
                    </div>
                    <div className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => { execCmd('insertOrderedList'); setShowListMenu(false); }}>
                      <i className="fa-solid fa-list-ol"></i> Numbered List
                    </div>
                    <div className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => { insertHtml('<div style="display:flex;align-items:center;gap:8px;margin:4px 0;"><input type="checkbox"> <span>চেকলিস্ট উপাদান</span></div><div><br></div>'); setShowListMenu(false); }}>
                      <i className="fa-regular fa-square-check"></i> To-Do List
                    </div>
                  </div>
                )}
              </div>

              {/* Link */}
              <button
                type="button"
                className="tool-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  saveSelection();
                  const sel = window.getSelection();
                  if (sel && sel.toString().trim()) {
                    setLinkText(sel.toString().trim());
                  }
                  setShowLinkModal(true);
                }}
                title="লিঙ্ক যুক্ত করুন (Link)"
              >
                <i className="fa-solid fa-link"></i>
              </button>

              {/* Quote Block */}
              <button
                type="button"
                className="tool-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => execCmd('formatBlock', '<blockquote>')}
                title="উদ্ধৃতি ব্লক (Quote Block)"
              >
                <i className="fa-solid fa-quote-left"></i>
              </button>

              {/* Horizontal Rule */}
              <button
                type="button"
                className="tool-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertHtml('<hr><div><br></div>')}
                title="অনুচ্ছেদ বিভাজক"
              >
                <i className="fa-solid fa-minus"></i>
              </button>

              {/* Table */}
              <button
                type="button"
                className="tool-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const tbl = `<table style="width:100%; border-collapse:collapse; margin:14px 0; border:1px solid #242f3d;"><thead><tr style="background:#17212b;"><th style="border:1px solid #242f3d; padding:8px 12px; color:#2aacc8; text-align:left;">কলাম ১</th><th style="border:1px solid #242f3d; padding:8px 12px; color:#2aacc8; text-align:left;">কলাম ২</th><th style="border:1px solid #242f3d; padding:8px 12px; color:#2aacc8; text-align:left;">কলাম ৩</th></tr></thead><tbody><tr><td style="border:1px solid #242f3d; padding:8px 12px;">ডাটা ১</td><td style="border:1px solid #242f3d; padding:8px 12px;">ডাটা ২</td><td style="border:1px solid #242f3d; padding:8px 12px;">ডাটা ৩</td></tr><tr><td style="border:1px solid #242f3d; padding:8px 12px;">ডাটা ৪</td><td style="border:1px solid #242f3d; padding:8px 12px;">ডাটা ৫</td><td style="border:1px solid #242f3d; padding:8px 12px;">ডাটা ৬</td></tr></tbody></table><div><br></div>`;
                  insertHtml(tbl);
                  showToast('টেবিল যুক্ত হয়েছে');
                }}
                title="টেবিল তৈরি করুন"
              >
                <i className="fa-solid fa-table-cells"></i>
              </button>

              <div className="toolbar-separator" />

              {/* Attachments */}
              <button
                type="button"
                className="tool-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  saveSelection();
                  setShowUploadSheet(true);
                }}
                title="ছবি বা ফাইল যুক্ত করুন"
              >
                <i className="fa-solid fa-paperclip"></i>
              </button>

              {/* LaTeX */}
              <button
                type="button"
                className="tool-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  saveSelection();
                  setShowLatexModal(true);
                }}
                title="LaTeX সূত্র (Formula)"
              >
                √x
              </button>

              {/* Emoji */}
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  className="tool-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setShowEmojiMenu(prev => !prev)}
                  title="ইমোজি যুক্ত করুন"
                >
                  <i className="fa-regular fa-face-smile"></i>
                </button>
                {showEmojiMenu && (
                  <div
                    className="popup-menu"
                    style={{
                      position: 'absolute',
                      bottom: '45px',
                      left: '0',
                      width: '230px',
                      padding: '12px'
                    }}
                  >
                    <div style={{ fontSize: '11px', color: '#7f91a4', marginBottom: '8px' }}>QUICK EMOJIS</div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '6px', fontSize: '18px', textAlign: 'center', cursor: 'pointer' }}>
                      {['👍', '❤️', '🔥', '🎉', '👏', '🇧🇩', '💡', '📢', '⚡', '✨', '🚀', '📌', '📰', '🔍', '🎯', '📊', '🏆', '💯'].map((emo) => (
                        <span
                          key={emo}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            insertHtml(`${emo}&nbsp;`);
                            setShowEmojiMenu(false);
                          }}
                        >
                          {emo}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Primary Post Option Button (Opens Dedicated Publication Settings Page) */}
            <button
              type="button"
              className="send-btn"
              onClick={handleProceedToPublish}
              title="পোস্ট অপশন (পরবর্তী: প্রকাশনা সেটিংস)"
            >
              <span>পোস্ট</span>
              <i className="fa-solid fa-arrow-right" style={{ fontSize: '12px' }}></i>
            </button>
          </div>
        </section>

        {/* Desktop Sidebar Dashboard */}
        <aside className="desktop-sidebar">
          {/* User Profile Card */}
          <div className="sidebar-card user-profile-card">
            <div className="card-header">
              <div className="card-title">
                <i className="fa-solid fa-user-shield"></i> অ্যাকাউন্ট ও সেশন
              </div>
              <span className={`status-badge ${currentUser?.role === 'moderator' ? 'pending' : 'online'}`}>
                {currentUser?.role === 'super_admin' ? 'Super Admin' : (currentUser?.role === 'moderator' ? 'Moderator' : 'Admin')}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
              <div className="avatar" style={{ width: '42px', height: '42px' }}>
                <span>{(currentUser?.name || 'B').charAt(0).toUpperCase()}</span>
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: '14px', color: '#fff', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {currentUser?.name || 'Prottoy Studio Admin'}
                </div>
                <div style={{ fontSize: '11px', color: '#7f91a4', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {currentUser?.email || ''}
                </div>
                {currentUser?.phone && (
                  <div style={{ fontSize: '11px', color: '#2aacc8', marginTop: '2px' }}>
                    <i className="fa-solid fa-phone" style={{ fontSize: '10px' }}></i> <span>{currentUser.phone}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Live Metrics Card */}
          <div className="sidebar-card stats-card">
            <div className="card-header">
              <div className="card-title">
                <i className="fa-solid fa-chart-pie"></i> রিয়েল-টাইম গণনা
              </div>
            </div>
            <div className="stats-grid">
              <div className="stat-box">
                <span className="stat-num">{formatBanglaNumber(wordCount)}</span>
                <span className="stat-label">মোট শব্দ</span>
              </div>
              <div className="stat-box">
                <span className="stat-num">{formatBanglaNumber(charCount)}</span>
                <span className="stat-label">মোট অক্ষর</span>
              </div>
              <div className="stat-box">
                <span className="stat-num">{wordCount === 0 ? '০ মি.' : `${formatBanglaNumber(readingTime)} মি.`}</span>
                <span className="stat-label">পড়ার সময়</span>
              </div>
            </div>
          </div>

          {/* Recent Posts Card */}
          <div className="sidebar-card posts-card">
            <div className="card-header">
              <div className="card-title">
                <i className="fa-solid fa-clock-rotate-left"></i> সাম্প্রতিক নিউজ
              </div>
              <button
                type="button"
                className="refresh-posts-btn"
                onClick={loadRecentPosts}
                title="রিফ্রেশ করুন"
              >
                <i className={`fa-solid fa-arrows-rotate ${loadingRecent ? 'fa-spin' : ''}`}></i>
              </button>
            </div>
            <div className="posts-list">
              {loadingRecent ? (
                <div className="empty-posts-hint">লোড হচ্ছে...</div>
              ) : recentPosts.length === 0 ? (
                <div className="empty-posts-hint">কোনো নিউজ নেই</div>
              ) : (
                recentPosts.map((post) => (
                  <div
                    key={post.id}
                    className="sidebar-post-item"
                    onClick={() => {
                      setTitle(post.title || '');
                      setCategory(post.category || '');
                      setContentHtml(post.content || '');
                      setEditingPostTitle(post.title);
                      if (editorRef.current) {
                        editorRef.current.innerHTML = post.content || '';
                      }
                      showToast(`সম্পাদনার জন্য লোড হয়েছে: "${post.title.slice(0, 20)}..."`);
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                      <div className="sidebar-post-title" style={{ flex: 1 }}>
                        {post.privacy === 'private' ? '🔒' : (post.privacy === 'draft' ? '📝' : '🌐')} {post.title}
                      </div>
                    </div>
                    <div className="sidebar-post-meta">
                      <span>
                        <i className="fa-solid fa-tag"></i> {post.category || 'General'}
                      </span>
                      <span>{new Date(post.createdAt).toLocaleDateString('bn-BD', { month: 'short', day: 'numeric' })}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>
      </main>

      {/* Bottom Tab Navigation (Mobile) */}
      <nav className="tab-bar">
        <div
          className="tab-item"
          id="tab-home"
          onClick={onBackToHome}
          title="হোম পেজে ফিরুন"
        >
          <i className="fa-solid fa-house"></i>
          <span>হোম ফিড</span>
        </div>
        <div
          className="tab-item"
          id="tab-gallery"
          onClick={() => fileInputRef.current?.click()}
          title="গ্যালারি ছবি আপলোড"
        >
          <i className="fa-solid fa-image"></i>
          <span>গ্যালারি</span>
        </div>
        <div
          className="tab-item"
          id="tab-file"
          onClick={() => docInputRef.current?.click()}
          title="ফাইল বা ডকুমেন্ট যুক্ত"
        >
          <i className="fa-solid fa-file"></i>
          <span>ফাইল</span>
        </div>
        <div
          className="tab-item active"
          id="tab-article"
          onClick={() => editorRef.current?.focus()}
          title="আর্টিকেল লিখুন"
        >
          <i className="fa-solid fa-newspaper"></i>
          <span>আর্টিকেল</span>
        </div>
      </nav>

      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleImageFile}
      />
      <input
        ref={docInputRef}
        type="file"
        className="hidden"
        onChange={handleDocFile}
      />

      {/* Link Modal */}
      {showLinkModal && (
        <div className="modal" onClick={() => setShowLinkModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #242f3d', paddingBottom: '10px' }}>
              <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <i className="fa-solid fa-link" style={{ color: '#2aacc8' }}></i> হাইপারলিঙ্ক যুক্ত করুন
              </h3>
              <button
                type="button"
                onClick={() => setShowLinkModal(false)}
                style={{ background: 'transparent', border: 'none', color: '#7f91a4', fontSize: '18px', cursor: 'pointer' }}
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <div className="link-form-group" style={{ marginTop: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <label style={{ fontSize: '12px', fontWeight: 600, color: '#c5d1de' }}>লিঙ্ক ঠিকানা (URL)*</label>
                {linkUrl.trim() && (
                  <button
                    type="button"
                    onClick={() => setLinkPreviewActive(prev => !prev)}
                    style={{
                      background: linkPreviewActive ? 'rgba(42, 172, 200, 0.25)' : 'rgba(255, 255, 255, 0.08)',
                      border: linkPreviewActive ? '1px solid #2aacc8' : '1px solid #242f3d',
                      borderRadius: '6px',
                      color: linkPreviewActive ? '#2aacc8' : '#7f91a4',
                      padding: '2px 8px',
                      fontSize: '11px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    <i className="fa-solid fa-eye"></i> {linkPreviewActive ? 'প্রিভিউ লুকান' : 'প্রিভিউ দেখুন'}
                  </button>
                )}
              </div>
              <input
                type="url"
                className="link-form-input"
                placeholder="https://... (ছবি, ভিডিও বা ওয়েব ঠিকানা)"
                value={linkUrl}
                onChange={(e) => {
                  setLinkUrl(e.target.value);
                  if (e.target.value.trim() && (isImageLink(e.target.value) || getYouTubeId(e.target.value))) {
                    setLinkPreviewActive(true);
                  }
                }}
                autoFocus
              />
            </div>

            {/* Live Media / Link Preview Box */}
            {linkPreviewActive && linkUrl.trim() && (
              <div
                style={{
                  margin: '12px 0',
                  padding: '12px',
                  backgroundColor: '#09101a',
                  border: '1px solid #242f3d',
                  borderRadius: '10px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <span style={{ fontSize: '11px', fontWeight: 700, color: '#2aacc8', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <i className="fa-solid fa-eye"></i>
                    {getYouTubeId(linkUrl) ? 'ইউটিউব ভিডিও প্রিভিউ' : (isImageLink(linkUrl) ? 'ছবি প্রিভিউ' : 'লিঙ্ক প্রিভিউ')}
                  </span>
                  <span style={{ fontSize: '10px', color: '#7f91a4' }}>সরাসরি ফলাফল</span>
                </div>

                {getYouTubeId(linkUrl) ? (
                  <div style={{ position: 'relative', paddingBottom: '56.25%', height: 0, overflow: 'hidden', borderRadius: '8px', background: '#000' }}>
                    <iframe
                      src={`https://www.youtube.com/embed/${getYouTubeId(linkUrl)}`}
                      title="YouTube Preview"
                      frameBorder="0"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                      style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', border: 'none' }}
                    />
                  </div>
                ) : isImageLink(linkUrl) ? (
                  <div style={{ textAlign: 'center', backgroundColor: '#050a10', borderRadius: '8px', padding: '8px' }}>
                    <img
                      src={linkUrl.trim()}
                      alt="Link Preview"
                      style={{ maxHeight: '200px', maxWidth: '100%', objectFit: 'contain', borderRadius: '6px' }}
                      onError={(e) => {
                        (e.currentTarget as HTMLElement).style.display = 'none';
                      }}
                    />
                  </div>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px', backgroundColor: '#121d2b', borderRadius: '6px' }}>
                    <i className="fa-solid fa-globe" style={{ fontSize: '18px', color: '#2aacc8' }}></i>
                    <div style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      <p style={{ margin: 0, fontSize: '12px', fontWeight: 600, color: '#fff', wordBreak: 'break-all' }}>{linkUrl}</p>
                      <small style={{ color: '#7f91a4' }}>ওয়েব হাইপারলিঙ্ক</small>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="link-form-group">
              <label>{isImageLink(linkUrl) ? 'ছবির ক্যাপশন (ঐচ্ছিক)' : 'প্রদর্শনযোগ্য টেক্সট (Text)'}</label>
              <input
                type="text"
                className="link-form-input"
                placeholder={isImageLink(linkUrl) ? 'ছবির নিচে ক্যাপশন লিখুন...' : 'এখানে টেক্সট লিখুন...'}
                value={linkText}
                onChange={(e) => setLinkText(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '6px 0 14px' }}>
              <input
                type="checkbox"
                id="link-target-blank"
                checked={linkBlank}
                onChange={(e) => setLinkBlank(e.target.checked)}
              />
              <label htmlFor="link-target-blank" style={{ fontSize: '12px', color: '#fff', cursor: 'pointer' }}>
                নতুন ট্যাবে লিঙ্ক খুলুন (_blank)
              </label>
            </div>

            <div className="link-actions-row" style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              {(isImageLink(linkUrl) || getYouTubeId(linkUrl)) && (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={handleInsertMediaLink}
                  style={{
                    borderRadius: '8px',
                    padding: '10px 16px',
                    backgroundColor: '#10b981',
                    border: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontWeight: 700
                  }}
                >
                  <i className={getYouTubeId(linkUrl) ? "fa-brands fa-youtube" : "fa-solid fa-image"}></i>
                  {getYouTubeId(linkUrl) ? 'ভিডিও হিসেবে যুক্ত করুন' : 'ছবি হিসেবে যুক্ত করুন'}
                </button>
              )}

              <button
                type="button"
                className="btn-primary"
                onClick={handleSaveLink}
                style={{ borderRadius: '8px', padding: '10px 16px' }}
              >
                <i className="fa-solid fa-link"></i> সাধারণ লিঙ্ক সংরক্ষণ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LaTeX Modal */}
      {showLatexModal && (
        <div className="modal" onClick={() => setShowLatexModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontSize: '15px', color: '#fff', margin: '0 0 10px 0' }}>LaTeX গাণিতিক সূত্র লিখুন</h3>
            <input
              type="text"
              placeholder="LaTeX সূত্র লিখুন (যেমন: E = mc^2)"
              value={latexFormula}
              onChange={(e) => setLatexFormula(e.target.value)}
              autoFocus
            />
            <button
              type="button"
              className="btn-primary"
              onClick={handleApplyLatex}
            >
              সমীকরণ যুক্ত করুন
            </button>
          </div>
        </div>
      )}

      {/* Upload Bottom Sheet */}
      {showUploadSheet && (
        <div className="bottom-sheet">
          <div className="sheet-header" onClick={() => setShowUploadSheet(false)}>
            <div className="sheet-handle" />
          </div>
          <div className="upload-options">
            <div className="upload-item" onClick={() => docInputRef.current?.click()}>
              <div className="icon-circle green"><i className="fa-solid fa-folder"></i></div>
              <div>
                <strong>ফাইল বা ডকুমেন্ট</strong>
                <p style={{ fontSize: '12px', color: '#7f91a4' }}>ডিভাইস থেকে ফাইল নির্বাচন করুন</p>
              </div>
            </div>
            <div className="upload-item" onClick={() => fileInputRef.current?.click()}>
              <div className="icon-circle blue"><i className="fa-solid fa-image"></i></div>
              <div>
                <strong>গ্যালারি ছবি</strong>
                <p style={{ fontSize: '12px', color: '#7f91a4' }}>ডিভাইস থেকে ছবি আপলোড করুন</p>
              </div>
            </div>
            <div
              className="upload-item"
              onClick={() => {
                setShowUploadSheet(false);
                const url = window.prompt('ছবির সরাসরি ওয়েব লিঙ্ক (URL) দিন:');
                if (url && url.trim().startsWith('http')) {
                  const caption = window.prompt('ছবির ক্যাপশন লিখুন (ঐচ্ছিক):') || '';
                  const fig = `
                    <figure class="editor-figure" contenteditable="false">
                      <img src="${url.trim()}" class="editor-image-preview" alt="News Image">
                      <figcaption contenteditable="true" placeholder="ক্যাপশন লিখুন...">${caption || 'ক্যাপশন লিখুন...'}</figcaption>
                    </figure><div><br></div>
                  `;
                  insertHtml(fig);
                  showToast('ছবি লিঙ্ক যুক্ত হয়েছে');
                }
              }}
            >
              <div className="icon-circle" style={{ backgroundColor: '#9c27b0' }}><i className="fa-solid fa-globe"></i></div>
              <div>
                <strong>ছবি লিঙ্ক (URL)</strong>
                <p style={{ fontSize: '12px', color: '#7f91a4' }}>ওয়েব ছবি লিঙ্ক সরাসরি যুক্ত করুন</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
