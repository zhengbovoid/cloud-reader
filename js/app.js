(function () {
  const DB = window.CLOUD_DB;
  const STORAGE_NICK = 'cloud_reader_nickname_v1';
  const STORAGE_LANG = 'cloud_reader_lang_mode_v1';
  const STORAGE_LANG_LZH = 'cloud_reader_lang_mode_lzh_v1'; // 文言书单独记忆：原文 / 对照 / 白话
  const PILL_LABELS = {
    default: { zh: '中文', bilingual: '双语', en: '英文' },
    lzh: { zh: '白话', bilingual: '对照', en: '原文' }
  };
  const TOAST_LABELS = {
    default: { zh: '已切换为纯中文阅读', bilingual: '已切换为中英双语对照', en: '已切换为英文原版' },
    lzh: { zh: '已切换为白话译文', bilingual: '已切换为文白对照', en: '已切换为文言原文' }
  };
  const LANG_LABELS = { zh: '中文', bilingual: '双语', en: 'EN' };
  const LANG_CYCLE = ['zh', 'bilingual', 'en'];
  const AVATAR_COLORS = ['#A63226', '#1F5499', '#1E7A48', '#7C5324', '#6D3591', '#2B6E7D'];

  const state = {
    books: [],
    chaptersCache: new Map(), // bookId -> chapters[]
    readers: [],
    reader: null, // { reader_key, nickname, avatar_color, theme, font_size }
    progressMap: new Map(), // bookId -> { chapter_index, scroll_percent, updated_at }
    bookmarks: [], // all bookmarks for current reader
    activeBook: null,
    activeChapterIndex: 1,
    langMode: loadLangMode(), // 'zh' | 'bilingual' | 'en'
    langModeLzh: loadLangMode(STORAGE_LANG_LZH, 'bilingual'), // 文言书：zh=白话, bilingual=对照, en=原文
    drawerTab: 'chapters',
    selectedParagraphText: '',
    isRestoringScroll: false,
    parsedUploadChapters: null
  };

  function loadLangMode(key = STORAGE_LANG, fallback = 'zh') {
    try {
      const v = localStorage.getItem(key);
      return ['zh', 'bilingual', 'en'].includes(v) ? v : fallback;
    } catch {
      return fallback;
    }
  }

  // DOM references
  const shelfView = document.getElementById('shelf-view');
  const readerView = document.getElementById('reader-view');
  const syncStatus = document.getElementById('sync-status');
  const syncStatusText = document.getElementById('sync-status-text');
  const userPillBtn = document.getElementById('user-pill-btn');
  const userAvatar = document.getElementById('user-avatar');
  const userNameLabel = document.getElementById('user-name-label');
  const bookCountMeta = document.getElementById('book-count-meta');
  const bookmarkCountMeta = document.getElementById('bookmark-count-meta');
  const booksGrid = document.getElementById('books-grid');
  const allBookmarksList = document.getElementById('all-bookmarks-list');
  const refreshCloudBtn = document.getElementById('refresh-cloud-btn');

  // Reader DOM
  const backShelfBtn = document.getElementById('back-shelf-btn');
  const readerBookTitle = document.getElementById('reader-book-title');
  const readerMenuBtn = document.getElementById('reader-menu-btn');
  const readerScroll = document.getElementById('reader-scroll');
  const readerSyncBadge = document.getElementById('reader-sync-badge');
  const addBookmarkBtn = document.getElementById('add-bookmark-btn');
  const tocBtn = document.getElementById('toc-btn');
  const readingProgressFill = document.getElementById('reading-progress-fill');
  const chapterHeading = document.getElementById('chapter-heading');
  const chapterBody = document.getElementById('chapter-body');
  const prevChapterBtn = document.getElementById('prev-chapter-btn');
  const nextChapterBtn = document.getElementById('next-chapter-btn');
  const chapterIndicator = document.getElementById('chapter-indicator');

  // Modals
  const userModal = document.getElementById('user-modal');
  const closeUserModalBtn = document.getElementById('close-user-modal');
  const nicknameForm = document.getElementById('nickname-form');
  const nicknameInput = document.getElementById('nickname-input');
  const existingReadersWrap = document.getElementById('existing-readers-wrap');
  const existingReadersList = document.getElementById('existing-readers-list');

  const bookmarkModal = document.getElementById('bookmark-modal');
  const closeBmModalBtn = document.getElementById('close-bm-modal');
  const cancelBmBtn = document.getElementById('cancel-bm-btn');
  const saveBmBtn = document.getElementById('save-bm-btn');
  const bmLocationMeta = document.getElementById('bm-location-meta');
  const bmExcerptInput = document.getElementById('bm-excerpt-input');
  const bmNoteInput = document.getElementById('bm-note-input');

  const tocModal = document.getElementById('toc-modal');
  const closeTocModalBtn = document.getElementById('close-toc-modal');
  const drawerBmCount = document.getElementById('drawer-bm-count');
  const drawerContent = document.getElementById('drawer-content');
  const segTabs = Array.from(document.querySelectorAll('.seg-tab'));

  const readerMenuModal = document.getElementById('reader-menu-modal');
  const closeReaderMenuBtn = document.getElementById('close-reader-menu');
  const langSettingRow = document.getElementById('lang-setting-row');
  const langPills = Array.from(document.querySelectorAll('[data-set-lang]'));
  const fontDecBtn = document.getElementById('font-dec-btn');
  const fontIncBtn = document.getElementById('font-inc-btn');
  const fontSizeVal = document.getElementById('font-size-val');
  const themePills = Array.from(document.querySelectorAll('[data-set-theme]'));

  const openUploadBtn = document.getElementById('open-upload-btn');
  const uploadModal = document.getElementById('upload-modal');
  const closeUploadModalBtn = document.getElementById('close-upload-modal');
  const cancelUploadBtn = document.getElementById('cancel-upload-btn');
  const confirmUploadBtn = document.getElementById('confirm-upload-btn');
  const txtFileInput = document.getElementById('txt-file-input');
  const txtParseInfo = document.getElementById('txt-parse-info');
  const uploadTitleInput = document.getElementById('upload-title-input');
  const uploadAuthorInput = document.getElementById('upload-author-input');

  const toastEl = document.getElementById('toast');
  let toastTimer = null;
  let scrollSaveTimer = null;
  let prefSaveTimer = null;

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function pickAvatarColor(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    }
    return AVATAR_COLORS[hash % AVATAR_COLORS.length];
  }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2200);
  }

  function setSyncState(mode, text) {
    syncStatus.classList.remove('ok', 'err');
    if (mode === 'ok') syncStatus.classList.add('ok');
    if (mode === 'err') syncStatus.classList.add('err');
    syncStatusText.textContent = text;
  }

  function formatTime(iso) {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      return d.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  function applyAppearance(theme, fontSize) {
    const safeTheme = ['paper', 'sepia', 'night'].includes(theme) ? theme : 'paper';
    const safeFont = Math.max(14, Math.min(26, Number(fontSize) || 18));
    document.body.dataset.theme = safeTheme;
    document.documentElement.style.setProperty('--reader-font-size', `${safeFont}px`);
    fontSizeVal.textContent = `${safeFont}px`;
    themePills.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.setTheme === safeTheme);
    });
  }

  function getScrollPercent() {
    const maxScroll = Math.max(1, readerScroll.scrollHeight - readerScroll.clientHeight);
    const pct = (readerScroll.scrollTop / maxScroll) * 100;
    return Math.max(0, Math.min(100, pct));
  }

  function getCurrentVisibleExcerpt() {
    if (state.selectedParagraphText) return state.selectedParagraphText;
    const containerRect = readerScroll.getBoundingClientRect();
    const paras = Array.from(chapterBody.querySelectorAll('.bilingual-zh, p'));
    for (const p of paras) {
      const rect = p.getBoundingClientRect();
      if (rect.bottom > containerRect.top + 20 && rect.top < containerRect.bottom * 0.7) {
        return p.textContent.trim().slice(0, 140);
      }
    }
    return paras[0] ? paras[0].textContent.trim().slice(0, 140) : '';
  }

  // ==================== Data Sync ====================
  async function loadPublicCatalogAndReaders() {
    const [books, readers] = await Promise.all([DB.listBooks(), DB.listReaders()]);
    state.books = books || [];
    state.readers = readers || [];
    renderExistingReaders();
  }

  async function selectReader(nickname) {
    const trimmed = String(nickname || '').trim();
    if (!trimmed) return;
    const readerKey = DB.toReaderKey(trimmed);
    DB.setReaderKey(readerKey);
    setSyncState('loading', '正在同步个人云端数据…');

    try {
      // Check if reader already exists in cloud to keep their saved theme/font
      const existing = state.readers.find((r) => r.reader_key === readerKey);
      const profile = await DB.upsertReaderProfile({
        readerKey,
        nickname: existing ? existing.nickname : trimmed,
        avatarColor: existing ? existing.avatar_color : pickAvatarColor(trimmed),
        theme: existing ? existing.theme : undefined,
        fontSize: existing ? existing.font_size : undefined
      });

      state.reader = {
        reader_key: readerKey,
        nickname: profile.nickname || trimmed,
        avatar_color: profile.avatar_color || pickAvatarColor(trimmed),
        theme: profile.theme || 'paper',
        font_size: profile.font_size || 18
      };

      try {
        localStorage.setItem(STORAGE_NICK, state.reader.nickname);
      } catch {
        // Ignore storage restrictions
      }

      applyAppearance(state.reader.theme, state.reader.font_size);
      updateUserHeader();
      await syncMyCloudData();
      userModal.classList.add('hidden');
      showToast(`已切换为「${state.reader.nickname}」，云端数据已同步`);
    } catch (err) {
      setSyncState('err', '连接 Supabase 失败，请重试');
      showToast(`同步失败：${err.message}`);
    }
  }

  async function syncMyCloudData() {
    if (!state.reader) return;
    setSyncState('loading', '同步 Supabase 中…');
    try {
      const [books, progressRows, bookmarks, readers] = await Promise.all([
        DB.listBooks(),
        DB.listMyProgress(),
        DB.listMyBookmarks(),
        DB.listReaders()
      ]);

      state.books = books || [];
      state.progressMap.clear();
      (progressRows || []).forEach((row) => {
        state.progressMap.set(row.book_id, row);
      });
      state.bookmarks = bookmarks || [];
      state.readers = readers || [];

      // Also refresh preferences in case changed on another device
      const latestProfile = state.readers.find((r) => r.reader_key === state.reader.reader_key);
      if (latestProfile) {
        state.reader.theme = latestProfile.theme || state.reader.theme;
        state.reader.font_size = latestProfile.font_size || state.reader.font_size;
        applyAppearance(state.reader.theme, state.reader.font_size);
      }

      setSyncState('ok', `已连接 Supabase · ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })} 同步`);
      renderExistingReaders();
      renderShelf();
      if (state.activeBook) {
        renderDrawerContent();
      }
    } catch (err) {
      setSyncState('err', '云端同步异常');
      showToast(`拉取云端数据失败：${err.message}`);
    }
  }

  function updateUserHeader() {
    if (!state.reader) {
      userAvatar.textContent = '?';
      userNameLabel.textContent = '选择昵称';
      return;
    }
    userAvatar.textContent = state.reader.nickname.slice(0, 1).toUpperCase();
    userAvatar.style.background = state.reader.avatar_color;
    userNameLabel.textContent = state.reader.nickname;
  }

  function renderExistingReaders() {
    if (!state.readers.length) {
      existingReadersWrap.classList.add('hidden');
      return;
    }
    existingReadersWrap.classList.remove('hidden');
    existingReadersList.innerHTML = state.readers
      .map((r) => {
        const isCurrent = state.reader && state.reader.reader_key === r.reader_key;
        return `
          <button class="reader-chip ${isCurrent ? 'current' : ''}" data-switch-nick="${esc(r.nickname)}" type="button">
            <span class="avatar-dot" style="background:${esc(r.avatar_color)};width:20px;height:20px;font-size:11px;">${esc(r.nickname.slice(0, 1).toUpperCase())}</span>
            <span>${esc(r.nickname)}</span>
          </button>
        `;
      })
      .join('');
  }

  // ==================== Bookshelf Rendering ====================
  function computeOverallPercent(book, prog) {
    if (!prog) return 0;
    const totalCh = Math.max(1, book.chapter_count);
    const chRatio = (prog.chapter_index - 1 + Number(prog.scroll_percent || 0) / 100) / totalCh;
    return Math.max(1, Math.min(100, Math.round(chRatio * 100)));
  }

  const continueReadingWrap = document.getElementById('continue-reading-wrap');
  const shelfSearchInput = document.getElementById('shelf-search-input');
  const shelfCatPills = document.getElementById('shelf-cat-pills');
  const tocSearchWrap = document.getElementById('toc-search-wrap');
  const tocSearchInput = document.getElementById('toc-search-input');

  const SHELF_CATEGORIES = [
    { id: 'all', label: '全部' },
    { id: 'classics4', label: '四大名著', match: (b) => /四大名著/.test(b.category || '') },
    { id: 'history', label: '史学文白', match: (b) => /史学|文白/.test(b.category || '') },
    { id: 'health', label: '养生经典', match: (b) => /养生/.test(b.category || '') },
    { id: 'bilingual', label: '中英双语', match: (b) => /中英双语/.test(b.category || '') },
    { id: 'uploads', label: '云端导入', match: (b) => Boolean(b.uploaded_by) }
  ];

  let shelfCategory = 'all';
  let shelfQuery = '';
  let tocQuery = '';

  function renderContinueReading() {
    if (!continueReadingWrap) return;
    let latestBook = null;
    let latestProg = null;
    let latestTs = -1;

    for (const book of state.books) {
      const prog = state.progressMap.get(book.id);
      if (!prog) continue;
      const ts = prog.updated_at ? Date.parse(prog.updated_at) || 0 : 0;
      if (ts >= latestTs) {
        latestTs = ts;
        latestBook = book;
        latestProg = prog;
      }
    }

    if (!latestBook || !latestProg) {
      continueReadingWrap.classList.add('hidden');
      continueReadingWrap.innerHTML = '';
      return;
    }

    const pct = computeOverallPercent(latestBook, latestProg);
    const hasStaticCover = Boolean(latestBook.slug && !latestBook.uploaded_by);
    const thumbImg = hasStaticCover
      ? `<img src="./covers/${esc(latestBook.slug)}.jpg" alt="" onerror="this.remove()" />`
      : '';
    const timeStr = latestProg.updated_at ? ` · ${formatTime(latestProg.updated_at)}` : '';

    continueReadingWrap.classList.remove('hidden');
    continueReadingWrap.innerHTML = `
      <div class="continue-card" data-open-book="${latestBook.id}">
        <div class="continue-thumb" style="background:${esc(latestBook.cover_gradient)};">${thumbImg}</div>
        <div class="continue-info">
          <span class="continue-kicker">继续上次阅读</span>
          <div class="continue-title">${esc(latestBook.title)}</div>
          <div class="continue-meta">第 ${latestProg.chapter_index} / ${latestBook.chapter_count} 章 · ${pct}%${timeStr}</div>
          <div class="mini-progress-bar" style="margin-top:2px;">
            <div class="mini-progress-fill" style="width:${pct}%;"></div>
          </div>
        </div>
        <span class="continue-cta">继续 →</span>
      </div>
    `;
  }

  function renderShelfCatPills() {
    if (!shelfCatPills) return;
    const hasUploads = state.books.some((b) => Boolean(b.uploaded_by));
    const cats = SHELF_CATEGORIES.filter((c) => c.id !== 'uploads' || hasUploads);
    shelfCatPills.innerHTML = cats
      .map(
        (c) =>
          `<button class="shelf-cat-pill${shelfCategory === c.id ? ' active' : ''}" data-shelf-cat="${c.id}" type="button">${esc(c.label)}</button>`
      )
      .join('');
  }

  function getFilteredBooks() {
    const catObj = SHELF_CATEGORIES.find((c) => c.id === shelfCategory);
    const q = shelfQuery.trim().toLowerCase();
    return state.books.filter((book) => {
      if (catObj && catObj.match && !catObj.match(book)) return false;
      if (q) {
        const hay = `${book.title || ''} ${book.author || ''} ${book.category || ''} ${book.summary || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderShelf() {
    renderContinueReading();
    renderShelfCatPills();

    const filtered = getFilteredBooks();
    bookCountMeta.textContent =
      filtered.length === state.books.length
        ? `共 ${state.books.length} 本云端藏书`
        : `显示 ${filtered.length} / ${state.books.length} 本`;

    if (!state.books.length) {
      booksGrid.innerHTML = '<div class="empty-box" style="grid-column:1/-1;">正在从 Supabase 加载书目…</div>';
    } else if (!filtered.length) {
      booksGrid.innerHTML = '<div class="empty-box" style="grid-column:1/-1;">没有找到匹配的书籍，试试换个分类或关键词吧。</div>';
    } else {
      booksGrid.innerHTML = filtered
        .map((book) => {
          const prog = state.progressMap.get(book.id);
          const pct = computeOverallPercent(book, prog);
          const bmCount = state.bookmarks.filter((b) => b.book_id === book.id).length;
          const statusLabel = prog
            ? `第 ${prog.chapter_index}/${book.chapter_count} 章 · ${pct}%`
            : `共 ${book.chapter_count} 章 · 未开始`;

          const hasStaticCover = Boolean(book.slug && !book.uploaded_by);
          const coverImgHtml = hasStaticCover
            ? `<img class="book-cover-img" src="./covers/${esc(book.slug)}.jpg" alt="${esc(book.title)}" loading="lazy" decoding="async" onerror="this.remove()" />`
            : '';

          return `
            <article class="book-card" data-open-book="${book.id}">
              <div class="book-cover${hasStaticCover ? ' has-art' : ''}" style="background:${esc(book.cover_gradient)};">
                ${coverImgHtml}
                <div class="book-cover-scrim"></div>
                <span class="book-cat-pill">${esc(book.category)}</span>
                <div class="book-cover-info">
                  <div class="book-cover-title">${esc(book.title)}</div>
                  <div class="book-cover-author">${esc(book.author)}</div>
                </div>
              </div>
              <div class="book-card-body">
                <div class="book-summary-wrap">
                  <p class="book-summary" data-toggle-summary>${esc(book.summary)}</p>
                  <button class="summary-toggle-btn" data-toggle-summary type="button">展开简介 ▾</button>
                </div>
                <div class="book-progress-row">
                  <span>${statusLabel}</span>
                  <span>${bmCount > 0 ? `🔖 ${bmCount}` : ''}</span>
                </div>
                <div class="mini-progress-bar">
                  <div class="mini-progress-fill" style="width:${pct}%;"></div>
                </div>
              </div>
            </article>
          `;
        })
        .join('');
    }

    // Render all user bookmarks
    bookmarkCountMeta.textContent = `${state.bookmarks.length} 条`;
    if (!state.bookmarks.length) {
      allBookmarksList.innerHTML = `<div class="empty-box">「${esc(state.reader ? state.reader.nickname : '当前读者')}」还没有云端书签。<br/>点开任意一本书，点击右上角 🔖 即可跨设备保存书签与批注。</div>`;
    } else {
      allBookmarksList.innerHTML = state.bookmarks
        .map((bm) => {
          const book = state.books.find((b) => b.id === bm.book_id);
          const bookName = book ? book.title : `书目 #${bm.book_id}`;
          return `
            <article class="bookmark-card" data-jump-bm="${bm.id}">
              <div class="bm-head">
                <span class="bm-book-tag">${esc(bookName)} · 第 ${bm.chapter_index} 章 (${Math.round(Number(bm.scroll_percent))}%)</span>
                <button class="bm-delete-btn" data-del-bm="${bm.id}" type="button" aria-label="删除书签">删除</button>
              </div>
              ${bm.excerpt ? `<p class="bm-excerpt">${esc(bm.excerpt)}</p>` : ''}
              ${bm.note ? `<div class="bm-note">笔记：${esc(bm.note)}</div>` : ''}
              <div class="bm-time">保存于 ${formatTime(bm.created_at)}</div>
            </article>
          `;
        })
        .join('');
    }
  }

  // ==================== Reader View ====================
  async function openBook(bookId, targetChapter = null, targetScrollPct = null) {
    if (!state.reader) {
      openUserModal();
      return;
    }
    const book = state.books.find((b) => b.id === Number(bookId));
    if (!book) return;

    state.activeBook = book;
    tocQuery = '';
    if (tocSearchInput) tocSearchInput.value = '';
    readerBookTitle.textContent = book.title;
    readerSyncBadge.textContent = '加载章节中…';
    document.body.style.overflow = 'hidden';
    shelfView.classList.add('hidden');
    readerView.classList.remove('hidden');

    try {
      let chapters = state.chaptersCache.get(book.id);
      if (!chapters) {
        chapters = await DB.loadBookChapters(book);
        state.chaptersCache.set(book.id, chapters || []);
      }

      const savedProg = state.progressMap.get(book.id);
      const chIndex = targetChapter || (savedProg ? savedProg.chapter_index : 1);
      const scrollPct = targetScrollPct !== null ? Number(targetScrollPct) : savedProg ? Number(savedProg.scroll_percent) : 0;

      renderChapter(chIndex, scrollPct);
      readerSyncBadge.textContent = savedProg && targetChapter === null
        ? `已恢复 · 第${chIndex}章 ${Math.round(scrollPct)}%`
        : '云端同步已开启';
    } catch (err) {
      showToast(`章节加载失败：${err.message}`);
      closeReader();
    }
  }

  function isChapterBilingual(chapter) {
    return Boolean(chapter && (Array.isArray(chapter.pairs) && chapter.pairs.length > 0 || chapter.content_en));
  }

  // 文言 ↔ 白话 书：pairs[i].en 存文言原文，pairs[i].zh 存白话译文
  function isClassicalChapter(chapter) {
    return Boolean(chapter && chapter.source_lang === 'lzh');
  }

  function getModeFor(chapter) {
    return isClassicalChapter(chapter) ? state.langModeLzh : state.langMode;
  }

  function getActiveChapter() {
    if (!state.activeBook) return null;
    const chapters = state.chaptersCache.get(state.activeBook.id) || [];
    return chapters.find((c) => c.chapter_index === state.activeChapterIndex) || chapters[0] || null;
  }

  // 句群级 pairs 在单语模式下按原自然段（para）合并，避免段落被切碎
  function pairsToParas(pairs, key) {
    if (!pairs.some((p) => Number.isInteger(p.para))) return pairs.map((p) => p[key]);
    const out = [];
    let lastPara = null;
    pairs.forEach((p) => {
      if (p.para === lastPara && out.length) out[out.length - 1] += p[key];
      else out.push(p[key]);
      lastPara = p.para;
    });
    return out;
  }

  function updateLangControls(isBilingual, classical = false) {
    langSettingRow.classList.toggle('hidden', !isBilingual);
    if (isBilingual) {
      const labels = PILL_LABELS[classical ? 'lzh' : 'default'];
      const mode = classical ? state.langModeLzh : state.langMode;
      langPills.forEach((btn) => {
        btn.textContent = labels[btn.dataset.setLang] || btn.textContent;
        btn.classList.toggle('active', btn.dataset.setLang === mode);
      });
    }
  }

  function setLangMode(mode) {
    if (!['zh', 'bilingual', 'en'].includes(mode)) return;
    const prevScroll = getScrollPercent();
    const classical = isClassicalChapter(getActiveChapter());
    if (classical) state.langModeLzh = mode;
    else state.langMode = mode;
    try {
      localStorage.setItem(classical ? STORAGE_LANG_LZH : STORAGE_LANG, mode);
    } catch {
      // Ignore storage errors
    }
    if (state.activeBook) {
      const wasSpeaking = typeof tts !== 'undefined' && tts.active && !tts.paused;
      if (typeof stopTts === 'function') stopTts();
      renderChapter(state.activeChapterIndex, prevScroll);
      renderDrawerContent();
      showToast(TOAST_LABELS[classical ? 'lzh' : 'default'][mode]);
      if (wasSpeaking && typeof startTtsFromVisible === 'function') startTtsFromVisible();
    }
  }

  function renderChapter(chapterIndex, scrollPct = 0) {
    const chapters = state.chaptersCache.get(state.activeBook.id) || [];
    const safeIdx = Math.max(1, Math.min(chapters.length, chapterIndex));
    const chapter = chapters.find((c) => c.chapter_index === safeIdx) || chapters[0];
    if (!chapter) return;

    // Lazy-load chunked part for large books (e.g. 294-volume Zizhi Tongjian)
    if (chapter.part && !chapter.pairs && !chapter.content) {
      const targetBookId = state.activeBook.id;
      const partPath = chapter.part;
      chapterHeading.textContent = chapter.title;
      chapterBody.innerHTML = '<p style="text-align:center;opacity:0.6;padding:48px 0;">正在按需加载本卷内容…</p>';
      readerSyncBadge.textContent = '加载分卷中…';
      DB.loadChapterPart(partPath)
        .then((loaded) => {
          const map = new Map(loaded.map((c) => [c.chapter_index, c]));
          const list = state.chaptersCache.get(targetBookId) || [];
          for (let i = 0; i < list.length; i++) {
            const full = map.get(list[i].chapter_index);
            if (full) list[i] = full;
          }
          if (state.activeBook && state.activeBook.id === targetBookId) {
            readerSyncBadge.textContent = '云端同步已开启';
            renderChapter(safeIdx, scrollPct);
          }
        })
        .catch((err) => {
          showToast(`分卷加载失败：${err.message}`);
        });
      return;
    }

    state.activeChapterIndex = chapter.chapter_index;
    state.selectedParagraphText = '';

    const bilingual = isChapterBilingual(chapter);
    const classical = isClassicalChapter(chapter);
    const mode = getModeFor(chapter);
    updateLangControls(bilingual, classical);

    if (bilingual && mode === 'en') {
      chapterHeading.textContent = chapter.title_en || chapter.title;
      const enParas = chapter.pairs
        ? pairsToParas(chapter.pairs, 'en')
        : (chapter.content_en || chapter.content).split(/\n\n+/).map((p) => p.trim()).filter(Boolean);
      chapterBody.innerHTML = enParas
        .map((p, idx) => `<p data-para-idx="${idx}">${esc(p).replace(/\n/g, '<br/>')}</p>`)
        .join('');
    } else if (bilingual && mode === 'bilingual' && chapter.pairs && classical) {
      // 文白对照：原文在上（正文字号），白话在下（小一号、次要色）
      chapterHeading.textContent = chapter.title;
      chapterBody.innerHTML = chapter.pairs
        .map(
          (pair, idx) => `
          <div class="bilingual-block classical" data-para-idx="${idx}">
            <p class="bilingual-zh">${esc(pair.en).replace(/\n/g, '<br/>')}</p>
            <p class="bilingual-bh">${esc(pair.zh).replace(/\n/g, '<br/>')}</p>
          </div>
        `
        )
        .join('');
    } else if (bilingual && mode === 'bilingual' && chapter.pairs) {
      chapterHeading.textContent = chapter.title;
      const subEn = chapter.title_en
        ? `<div class="chapter-subtitle-en">${esc(chapter.title_en)}</div>`
        : '';
      chapterBody.innerHTML =
        subEn +
        chapter.pairs
          .map(
            (pair, idx) => `
          <div class="bilingual-block" data-para-idx="${idx}">
            <p class="bilingual-zh">${esc(pair.zh).replace(/\n/g, '<br/>')}</p>
            <p class="bilingual-en">${esc(pair.en).replace(/\n/g, '<br/>')}</p>
          </div>
        `
          )
          .join('');
    } else {
      chapterHeading.textContent = chapter.title;
      const zhParas = bilingual && chapter.pairs
        ? pairsToParas(chapter.pairs, 'zh')
        : chapter.content.split(/\n\n+/).map((p) => p.trim()).filter(Boolean);
      chapterBody.innerHTML = zhParas
        .map((p, idx) => `<p data-para-idx="${idx}">${esc(p).replace(/\n/g, '<br/>')}</p>`)
        .join('');
    }

    chapterIndicator.textContent = `${chapter.chapter_index} / ${chapters.length}`;
    prevChapterBtn.disabled = chapter.chapter_index <= 1;
    nextChapterBtn.disabled = chapter.chapter_index >= chapters.length;

    state.isRestoringScroll = true;
    requestAnimationFrame(() => {
      const maxScroll = Math.max(0, readerScroll.scrollHeight - readerScroll.clientHeight);
      const targetY = Math.round((Math.max(0, Math.min(100, scrollPct)) / 100) * maxScroll);
      readerScroll.scrollTop = targetY;
      readingProgressFill.style.width = `${Math.round(scrollPct)}%`;
      setTimeout(() => {
        state.isRestoringScroll = false;
      }, 250);
    });
  }

  async function saveCurrentProgress(keepalive = false) {
    if (!state.reader || !state.activeBook) return;
    const scrollPct = getScrollPercent();
    const bookId = state.activeBook.id;
    const chapterIndex = state.activeChapterIndex;

    state.progressMap.set(bookId, {
      book_id: bookId,
      chapter_index: chapterIndex,
      scroll_percent: scrollPct,
      updated_at: new Date().toISOString()
    });

    readerSyncBadge.textContent = '同步中…';
    try {
      await DB.saveProgress(
        {
          readerKey: state.reader.reader_key,
          bookId,
          chapterIndex,
          scrollPercent: scrollPct
        },
        keepalive
      );
      readerSyncBadge.textContent = `✓ 第${chapterIndex}章 · ${Math.round(scrollPct)}%`;
    } catch {
      readerSyncBadge.textContent = '⚠ 同步失败';
    }
  }

  function scheduleProgressSave() {
    if (state.isRestoringScroll || !state.activeBook) return;
    const pct = getScrollPercent();
    readingProgressFill.style.width = `${pct.toFixed(1)}%`;
    clearTimeout(scrollSaveTimer);
    scrollSaveTimer = setTimeout(() => {
      saveCurrentProgress(false);
    }, 1000);
  }

  async function closeReader() {
    if (typeof stopTts === 'function') stopTts();
    clearTimeout(scrollSaveTimer);
    if (state.activeBook) {
      await saveCurrentProgress(false);
    }
    state.activeBook = null;
    readerMenuModal.classList.add('hidden');
    readerView.classList.add('hidden');
    shelfView.classList.remove('hidden');
    document.body.style.overflow = '';
    renderShelf();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  // ==================== Bookmarks & Drawer ====================
  function openBookmarkModal() {
    if (!state.activeBook || !state.reader) return;
    const pct = getScrollPercent();
    const excerpt = getCurrentVisibleExcerpt();
    bmLocationMeta.textContent = `${state.activeBook.title} · 第 ${state.activeChapterIndex} 章 · 约 ${Math.round(pct)}% 处`;
    bmExcerptInput.value = excerpt;
    bmNoteInput.value = '';
    bookmarkModal.classList.remove('hidden');
    bmNoteInput.focus();
  }

  async function handleSaveBookmark() {
    if (!state.activeBook || !state.reader) return;
    saveBmBtn.disabled = true;
    saveBmBtn.textContent = '保存中…';
    try {
      const created = await DB.createBookmark({
        readerKey: state.reader.reader_key,
        bookId: state.activeBook.id,
        chapterIndex: state.activeChapterIndex,
        scrollPercent: getScrollPercent(),
        excerpt: bmExcerptInput.value.trim(),
        note: bmNoteInput.value.trim()
      });
      if (created) {
        state.bookmarks.unshift(created);
      }
      bookmarkModal.classList.add('hidden');
      renderDrawerContent();
      showToast('🔖 书签已保存到 Supabase 云端');
    } catch (err) {
      showToast(`书签保存失败：${err.message}`);
    } finally {
      saveBmBtn.disabled = false;
      saveBmBtn.textContent = '保存到 Supabase';
    }
  }

  async function handleDeleteBookmark(bmId) {
    try {
      await DB.deleteBookmark(bmId);
      state.bookmarks = state.bookmarks.filter((b) => b.id !== Number(bmId));
      renderShelf();
      renderDrawerContent();
      showToast('已从云端删除书签');
    } catch (err) {
      showToast(`删除失败：${err.message}`);
    }
  }

  function renderDrawerContent() {
    if (!state.activeBook) return;
    const chapters = state.chaptersCache.get(state.activeBook.id) || [];
    const bookBms = state.bookmarks.filter((b) => b.book_id === state.activeBook.id);
    drawerBmCount.textContent = String(bookBms.length);

    segTabs.forEach((t) => {
      t.classList.toggle('active', t.dataset.drawerTab === state.drawerTab);
    });

    if (state.drawerTab === 'chapters') {
      if (tocSearchWrap) tocSearchWrap.classList.remove('hidden');
      const q = tocQuery.trim().toLowerCase();
      const matched = chapters.filter((ch) => {
        if (!q) return true;
        const hay = `${ch.chapter_index} ${ch.title || ''} ${ch.title_en || ''}`.toLowerCase();
        return hay.includes(q);
      });
      if (!matched.length) {
        drawerContent.innerHTML = '<div class="empty-box">未找到匹配的章节或卷名。</div>';
      } else {
        drawerContent.innerHTML = matched
          .map((ch) => {
            const displayTitle = isChapterBilingual(ch) && getModeFor(ch) === 'en' && ch.title_en ? ch.title_en : ch.title;
            return `
            <button class="toc-item ${ch.chapter_index === state.activeChapterIndex ? 'current' : ''}" data-go-chapter="${ch.chapter_index}" type="button">
              <span>${esc(displayTitle)}</span>
              <span>${ch.chapter_index === state.activeChapterIndex ? '当前' : ''}</span>
            </button>
          `;
          })
          .join('');
        if (!q) {
          const curEl = drawerContent.querySelector('.toc-item.current');
          if (curEl) setTimeout(() => curEl.scrollIntoView({ block: 'center' }), 20);
        }
      }
    } else {
      if (tocSearchWrap) tocSearchWrap.classList.add('hidden');
      if (!bookBms.length) {
        drawerContent.innerHTML = '<div class="empty-box">本书还没有书签，阅读时点顶部 🔖 即可添加。</div>';
      } else {
        drawerContent.innerHTML = bookBms
          .map(
            (bm) => `
            <article class="bookmark-card" data-jump-bm="${bm.id}">
              <div class="bm-head">
                <span class="bm-book-tag">第 ${bm.chapter_index} 章 · ${Math.round(Number(bm.scroll_percent))}%</span>
                <button class="bm-delete-btn" data-del-bm="${bm.id}" type="button">删除</button>
              </div>
              ${bm.excerpt ? `<p class="bm-excerpt">${esc(bm.excerpt)}</p>` : ''}
              ${bm.note ? `<div class="bm-note">笔记：${esc(bm.note)}</div>` : ''}
              <div class="bm-time">${formatTime(bm.created_at)}</div>
            </article>
          `
          )
          .join('');
      }
    }
  }

  function persistPreferences() {
    if (!state.reader) return;
    clearTimeout(prefSaveTimer);
    prefSaveTimer = setTimeout(async () => {
      try {
        await DB.updatePreferences(state.reader.reader_key, {
          theme: state.reader.theme,
          fontSize: state.reader.font_size
        });
      } catch {
        // Non-blocking preference sync
      }
    }, 350);
  }

  function openUserModal() {
    nicknameInput.value = '';
    closeUserModalBtn.classList.toggle('hidden', !state.reader);
    renderExistingReaders();
    userModal.classList.remove('hidden');
    nicknameInput.focus();
  }

  // ==================== Event Bindings ====================
  userPillBtn.addEventListener('click', openUserModal);
  closeUserModalBtn.addEventListener('click', () => {
    if (state.reader) userModal.classList.add('hidden');
  });

  nicknameForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const nick = nicknameInput.value.trim();
    if (nick) selectReader(nick);
  });

  existingReadersList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-switch-nick]');
    if (btn) selectReader(btn.dataset.switchNick);
  });

  refreshCloudBtn.addEventListener('click', async () => {
    await syncMyCloudData();
    showToast('已从 Supabase 拉取最新进度与书签');
  });

  if (continueReadingWrap) {
    continueReadingWrap.addEventListener('click', (e) => {
      const card = e.target.closest('[data-open-book]');
      if (card) openBook(Number(card.dataset.openBook));
    });
  }

  if (shelfCatPills) {
    shelfCatPills.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-shelf-cat]');
      if (!btn) return;
      shelfCategory = btn.dataset.shelfCat;
      renderShelf();
    });
  }

  if (shelfSearchInput) {
    shelfSearchInput.addEventListener('input', () => {
      shelfQuery = shelfSearchInput.value;
      renderShelf();
    });
  }

  if (tocSearchInput) {
    tocSearchInput.addEventListener('input', () => {
      tocQuery = tocSearchInput.value;
      renderDrawerContent();
    });
  }

  booksGrid.addEventListener('click', (e) => {
    const toggleEl = e.target.closest('[data-toggle-summary]');
    if (toggleEl) {
      e.stopPropagation();
      const wrap = toggleEl.closest('.book-summary-wrap');
      if (wrap) {
        const expanded = wrap.classList.toggle('expanded');
        const btn = wrap.querySelector('.summary-toggle-btn');
        if (btn) btn.textContent = expanded ? '收起 ▴' : '展开简介 ▾';
      }
      return;
    }
    const card = e.target.closest('[data-open-book]');
    if (card) openBook(Number(card.dataset.openBook));
  });

  function handleBookmarkContainerClick(e) {
    const delBtn = e.target.closest('[data-del-bm]');
    if (delBtn) {
      e.stopPropagation();
      handleDeleteBookmark(Number(delBtn.dataset.delBm));
      return;
    }
    const card = e.target.closest('[data-jump-bm]');
    if (card) {
      const bm = state.bookmarks.find((b) => b.id === Number(card.dataset.jumpBm));
      if (bm) {
        tocModal.classList.add('hidden');
        openBook(bm.book_id, bm.chapter_index, Number(bm.scroll_percent));
      }
    }
  }

  allBookmarksList.addEventListener('click', handleBookmarkContainerClick);
  drawerContent.addEventListener('click', (e) => {
    const chBtn = e.target.closest('[data-go-chapter]');
    if (chBtn) {
      stopTts();
      const idx = Number(chBtn.dataset.goChapter);
      tocModal.classList.add('hidden');
      renderChapter(idx, 0);
      saveCurrentProgress(false);
      return;
    }
    handleBookmarkContainerClick(e);
  });

  backShelfBtn.addEventListener('click', closeReader);

  prevChapterBtn.addEventListener('click', () => {
    if (!state.activeBook) return;
    stopTts();
    renderChapter(state.activeChapterIndex - 1, 0);
    saveCurrentProgress(false);
  });

  nextChapterBtn.addEventListener('click', () => {
    if (!state.activeBook) return;
    stopTts();
    renderChapter(state.activeChapterIndex + 1, 0);
    saveCurrentProgress(false);
  });

  chapterBody.addEventListener('click', (e) => {
    const block = e.target.closest('.bilingual-block') || e.target.closest('p');
    if (!block) return;
    chapterBody.querySelectorAll('.quoted-flash').forEach((el) => el.classList.remove('quoted-flash'));
    block.classList.add('quoted-flash');
    const zhEl = block.classList.contains('bilingual-block') ? block.querySelector('.bilingual-zh') : block;
    state.selectedParagraphText = (zhEl || block).textContent.trim().slice(0, 140);
    showToast('已选中该段，点右上角 ☰ 可存云端书签');
  });

  readerMenuBtn.addEventListener('click', () => readerMenuModal.classList.remove('hidden'));
  closeReaderMenuBtn.addEventListener('click', () => readerMenuModal.classList.add('hidden'));

  langPills.forEach((btn) => {
    btn.addEventListener('click', () => setLangMode(btn.dataset.setLang));
  });

  addBookmarkBtn.addEventListener('click', () => {
    readerMenuModal.classList.add('hidden');
    openBookmarkModal();
  });
  closeBmModalBtn.addEventListener('click', () => bookmarkModal.classList.add('hidden'));
  cancelBmBtn.addEventListener('click', () => bookmarkModal.classList.add('hidden'));
  saveBmBtn.addEventListener('click', handleSaveBookmark);

  tocBtn.addEventListener('click', () => {
    readerMenuModal.classList.add('hidden');
    renderDrawerContent();
    tocModal.classList.remove('hidden');
  });
  closeTocModalBtn.addEventListener('click', () => tocModal.classList.add('hidden'));
  segTabs.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.drawerTab = btn.dataset.drawerTab;
      renderDrawerContent();
    });
  });

  fontDecBtn.addEventListener('click', () => {
    if (!state.reader) return;
    state.reader.font_size = Math.max(14, state.reader.font_size - 1);
    applyAppearance(state.reader.theme, state.reader.font_size);
    persistPreferences();
  });

  fontIncBtn.addEventListener('click', () => {
    if (!state.reader) return;
    state.reader.font_size = Math.min(26, state.reader.font_size + 1);
    applyAppearance(state.reader.theme, state.reader.font_size);
    persistPreferences();
  });

  themePills.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!state.reader) return;
      state.reader.theme = btn.dataset.setTheme;
      applyAppearance(state.reader.theme, state.reader.font_size);
      persistPreferences();
      showToast('主题已同步至云端');
    });
  });

  // ==================== TXT Book Parser & Storage Upload ====================
  function decodeTextBuffer(buf) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      try {
        return new TextDecoder('gb18030').decode(buf);
      } catch {
        return new TextDecoder('utf-8').decode(buf);
      }
    }
  }

  function parseTxtIntoChapters(rawText) {
    const normalized = rawText.replace(/\r\n?/g, '\n').trim();
    if (!normalized) return [];

    const headingRe = /^[ \t\u3000]*((?:第[零一二三四五六七八九十百千万两0-9]+[章节回卷篇集部][^\n]{0,40})|(?:Chapter\s+\d+[^\n]{0,40})|(?:卷[零一二三四五六七八九十百0-9]+[^\n]{0,30}))[ \t\u3000]*$/gim;
    const matches = [];
    let m;
    while ((m = headingRe.exec(normalized)) !== null) {
      matches.push({ title: m[1].trim(), index: m.index, end: headingRe.lastIndex });
    }

    const chapters = [];
    if (matches.length >= 2) {
      // Optional preface before first chapter
      const preface = normalized.slice(0, matches[0].index).trim();
      if (preface.length >= 60) {
        chapters.push({ chapter_index: 1, title: '序言 / 引子', content: preface });
      }
      for (let i = 0; i < matches.length; i++) {
        const start = matches[i].end;
        const end = i + 1 < matches.length ? matches[i + 1].index : normalized.length;
        const body = normalized.slice(start, end).trim();
        if (!body) continue;
        chapters.push({
          chapter_index: chapters.length + 1,
          title: matches[i].title,
          content: body
        });
      }
    }

    // Fallback: split into clean ~2500-char sections by paragraph
    if (chapters.length === 0) {
      const paras = normalized.split(/\n+/).map((p) => p.trim()).filter(Boolean);
      let chunk = [];
      let len = 0;
      for (const p of paras) {
        chunk.push(p);
        len += p.length;
        if (len >= 2500) {
          chapters.push({
            chapter_index: chapters.length + 1,
            title: `第 ${chapters.length + 1} 节`,
            content: chunk.join('\n\n')
          });
          chunk = [];
          len = 0;
        }
      }
      if (chunk.length > 0) {
        chapters.push({
          chapter_index: chapters.length + 1,
          title: `第 ${chapters.length + 1} 节`,
          content: chunk.join('\n\n')
        });
      }
    }
    return chapters;
  }

  function resetUploadModal() {
    state.parsedUploadChapters = null;
    txtFileInput.value = '';
    uploadTitleInput.value = '';
    uploadAuthorInput.value = '';
    txtParseInfo.classList.add('hidden');
    txtParseInfo.textContent = '';
    confirmUploadBtn.disabled = true;
    confirmUploadBtn.textContent = '上传到 Storage';
  }

  openUploadBtn.addEventListener('click', () => {
    if (!state.reader) {
      openUserModal();
      return;
    }
    resetUploadModal();
    uploadModal.classList.remove('hidden');
  });

  closeUploadModalBtn.addEventListener('click', () => uploadModal.classList.add('hidden'));
  cancelUploadBtn.addEventListener('click', () => uploadModal.classList.add('hidden'));

  txtFileInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) {
      resetUploadModal();
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      showToast('文件超过 8 MB，请拆分后再上传');
      resetUploadModal();
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const text = decodeTextBuffer(buf);
      const chapters = parseTxtIntoChapters(text);
      if (!chapters.length) {
        showToast('文件内容为空，无法解析');
        return;
      }
      state.parsedUploadChapters = chapters;
      const baseName = file.name.replace(/\.txt$/i, '').trim();
      if (!uploadTitleInput.value) uploadTitleInput.value = baseName.slice(0, 60);
      const totalChars = chapters.reduce((acc, c) => acc + c.content.length, 0);
      txtParseInfo.textContent = `已解析 ${chapters.length} 章 · 约 ${(totalChars / 10000).toFixed(1)} 万字（${(file.size / 1024).toFixed(0)} KB）`;
      txtParseInfo.classList.remove('hidden');
      confirmUploadBtn.disabled = false;
    } catch (err) {
      showToast(`读取文件失败：${err.message}`);
    }
  });

  confirmUploadBtn.addEventListener('click', async () => {
    if (!state.reader || !state.parsedUploadChapters) return;
    const title = uploadTitleInput.value.trim();
    if (!title) {
      showToast('请先填写书名');
      return;
    }
    confirmUploadBtn.disabled = true;
    confirmUploadBtn.textContent = '上传到 Storage 中…';
    try {
      const created = await DB.uploadBookFile({
        readerKey: state.reader.reader_key,
        title,
        author: uploadAuthorInput.value.trim() || state.reader.nickname + ' 分享',
        category: '云端导入',
        chapters: state.parsedUploadChapters
      });
      if (created) {
        state.chaptersCache.set(created.id, state.parsedUploadChapters);
        state.books.push(created);
        renderShelf();
      }
      uploadModal.classList.add('hidden');
      showToast(`《${title}》已上传至 Supabase Storage！`);
    } catch (err) {
      showToast(`上传失败：${err.message}`);
      confirmUploadBtn.disabled = false;
      confirmUploadBtn.textContent = '上传到 Storage';
    }
  });

  // Close modals on backdrop click
  [userModal, bookmarkModal, tocModal, readerMenuModal, uploadModal].forEach((modal) => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        if (modal === userModal && !state.reader) return;
        modal.classList.add('hidden');
      }
    });
  });

  readerScroll.addEventListener('scroll', scheduleProgressSave, { passive: true });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && state.activeBook) {
      saveCurrentProgress(true);
    } else if (document.visibilityState === 'visible' && state.reader && !state.activeBook) {
      syncMyCloudData();
    }
  });

  // ==================== TTS Audio Reader (Web Speech API) ====================
  const STORAGE_TTS_RATE = 'cloud_reader_tts_rate_v1';
  const TTS_RATES = [0.8, 1.0, 1.2, 1.5];
  const ttsToggleBtn = document.getElementById('tts-toggle-btn');
  const ttsBar = document.getElementById('tts-bar');
  const ttsPrevBtn = document.getElementById('tts-prev-btn');
  const ttsPlayBtn = document.getElementById('tts-play-btn');
  const ttsNextBtn = document.getElementById('tts-next-btn');
  const ttsRateBtn = document.getElementById('tts-rate-btn');
  const ttsCloseBtn = document.getElementById('tts-close-btn');

  let savedRate = 1.0;
  try {
    const r = parseFloat(localStorage.getItem(STORAGE_TTS_RATE));
    if (TTS_RATES.includes(r)) savedRate = r;
  } catch {}

  const tts = {
    active: false,
    paused: false,
    paraIdx: 0,
    chunkIdx: 0,
    chunks: [],
    rate: savedRate,
    token: 0,
    wakeLock: null
  };

  function releaseTtsWakeLock() {
    if (tts.wakeLock) {
      tts.wakeLock.release().catch(() => {});
      tts.wakeLock = null;
    }
  }

  async function requestTtsWakeLock() {
    if (tts.wakeLock || !('wakeLock' in navigator)) return;
    try {
      tts.wakeLock = await navigator.wakeLock.request('screen');
      tts.wakeLock.addEventListener('release', () => { tts.wakeLock = null; });
    } catch {}
  }

  function getTtsParaElements() {
    return Array.from(chapterBody.querySelectorAll('[data-para-idx]'));
  }

  function extractSpeakText(el) {
    if (!el) return '';
    // In wenbai bilingual mode, read the vernacular (.bilingual-bh); in en-zh bilingual, read Chinese (.bilingual-zh)
    if (el.classList.contains('classical')) {
      const bh = el.querySelector('.bilingual-bh');
      if (bh) return bh.textContent.trim();
    }
    const zh = el.querySelector('.bilingual-zh');
    if (zh) return zh.textContent.trim();
    return el.textContent.trim();
  }

  function detectSpeakLang(text) {
    const ch = getActiveChapter();
    const mode = ch ? getModeFor(ch) : 'zh';
    if (mode === 'en' && !isClassicalChapter(ch)) return 'en-US';
    // Fallback heuristic: if text has almost no CJK chars, use en-US
    const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length;
    return cjk >= 3 ? 'zh-CN' : 'en-US';
  }

  function pickVoice(lang) {
    if (!('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    if (!voices.length) return null;
    const prefix = lang.toLowerCase().slice(0, 2);
    const matching = voices.filter((v) => (v.lang || '').toLowerCase().startsWith(prefix));
    if (!matching.length) return null;
    if (prefix === 'zh') {
      const preferred = matching.find((v) => /tingting|xiaoxiao|yunxi|meijia|sinji|zh[-_]cn/i.test(v.name + ' ' + v.lang));
      return preferred || matching[0];
    }
    return matching.find((v) => /samantha|alex|google us/i.test(v.name)) || matching[0];
  }

  function splitIntoChunks(text, maxLen = 150) {
    const clean = (text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    if (clean.length <= maxLen) return [clean];
    const parts = clean.split(/(?<=[。！？；!?;\n])/);
    const out = [];
    let buf = '';
    for (const p of parts) {
      if (!p.trim()) continue;
      if (buf && buf.length + p.length > maxLen) {
        out.push(buf.trim());
        buf = p;
      } else {
        buf += p;
      }
    }
    if (buf.trim()) out.push(buf.trim());
    return out;
  }

  function clearTtsHighlight() {
    chapterBody.querySelectorAll('.tts-speaking').forEach((el) => el.classList.remove('tts-speaking'));
  }

  function updateTtsUI() {
    ttsToggleBtn.classList.toggle('active', tts.active);
    ttsBar.classList.toggle('hidden', !tts.active);
    ttsPlayBtn.textContent = tts.paused ? '▶ 继续' : '⏸ 暂停';
    ttsRateBtn.textContent = `${tts.rate.toFixed(1)}x`;
  }

  function stopTts() {
    tts.token++;
    tts.active = false;
    tts.paused = false;
    tts.chunks = [];
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
    clearTtsHighlight();
    releaseTtsWakeLock();
    updateTtsUI();
  }

  function speakCurrentChunk() {
    if (!tts.active || tts.paused) return;
    const paras = getTtsParaElements();
    if (!paras.length) {
      stopTts();
      return;
    }

    if (tts.paraIdx >= paras.length) {
      // Auto-advance to next chapter!
      const chapters = state.activeBook ? (state.chaptersCache.get(state.activeBook.id) || []) : [];
      if (state.activeChapterIndex < chapters.length) {
        const nextIdx = state.activeChapterIndex + 1;
        renderChapter(nextIdx, 0);
        saveCurrentProgress(false);
        // Wait briefly in case the next chapter is lazy-loaded
        const myToken = tts.token;
        const waitAndStart = (tries = 0) => {
          if (!tts.active || tts.paused || tts.token !== myToken) return;
          const nextParas = getTtsParaElements();
          if (nextParas.length > 0) {
            tts.paraIdx = 0;
            tts.chunkIdx = 0;
            tts.chunks = [];
            speakCurrentChunk();
          } else if (tries < 25) {
            setTimeout(() => waitAndStart(tries + 1), 250);
          } else {
            stopTts();
          }
        };
        setTimeout(() => waitAndStart(0), 220);
      } else {
        showToast('全书朗读完毕');
        stopTts();
      }
      return;
    }

    const el = paras[tts.paraIdx];
    if (!tts.chunks.length) {
      const text = extractSpeakText(el);
      tts.chunks = splitIntoChunks(text);
      tts.chunkIdx = 0;
    }
    if (!tts.chunks.length || tts.chunkIdx >= tts.chunks.length) {
      tts.paraIdx++;
      tts.chunks = [];
      tts.chunkIdx = 0;
      speakCurrentChunk();
      return;
    }

    clearTtsHighlight();
    el.classList.add('tts-speaking');
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });

    const chunkText = tts.chunks[tts.chunkIdx];
    const lang = detectSpeakLang(chunkText);
    const myToken = ++tts.token;

    try { window.speechSynthesis.cancel(); } catch {}
    const utter = new SpeechSynthesisUtterance(chunkText);
    utter.lang = lang;
    utter.rate = tts.rate;
    const voice = pickVoice(lang);
    if (voice) utter.voice = voice;

    utter.onend = () => {
      if (!tts.active || tts.paused || tts.token !== myToken) return;
      tts.chunkIdx++;
      if (tts.chunkIdx >= tts.chunks.length) {
        tts.paraIdx++;
        tts.chunks = [];
        tts.chunkIdx = 0;
      }
      speakCurrentChunk();
    };

    utter.onerror = (ev) => {
      if (!tts.active || tts.paused || tts.token !== myToken) return;
      if (ev && (ev.error === 'interrupted' || ev.error === 'canceled')) return;
      tts.paraIdx++;
      tts.chunks = [];
      tts.chunkIdx = 0;
      speakCurrentChunk();
    };

    window.speechSynthesis.speak(utter);
  }

  function findFirstVisibleParaIdx() {
    const paras = getTtsParaElements();
    const rect = readerScroll.getBoundingClientRect();
    const topLine = rect.top + 36;
    for (let i = 0; i < paras.length; i++) {
      const r = paras[i].getBoundingClientRect();
      if (r.bottom > topLine) return i;
    }
    return 0;
  }

  function startTtsAt(idx) {
    if (!('speechSynthesis' in window)) {
      showToast('当前浏览器不支持语音朗读');
      return;
    }
    const paras = getTtsParaElements();
    if (!paras.length) {
      showToast('正文尚未加载完成');
      return;
    }
    tts.active = true;
    tts.paused = false;
    tts.paraIdx = Math.max(0, Math.min(paras.length - 1, idx));
    tts.chunks = [];
    tts.chunkIdx = 0;
    requestTtsWakeLock();
    updateTtsUI();
    speakCurrentChunk();
  }

  function startTtsFromVisible() {
    startTtsAt(findFirstVisibleParaIdx());
  }

  ttsToggleBtn.addEventListener('click', () => {
    if (tts.active) {
      stopTts();
      showToast('已停止朗读');
    } else {
      startTtsFromVisible();
    }
  });

  ttsPlayBtn.addEventListener('click', () => {
    if (!tts.active) return;
    if (tts.paused) {
      tts.paused = false;
      requestTtsWakeLock();
      updateTtsUI();
      speakCurrentChunk();
    } else {
      tts.paused = true;
      tts.token++;
      try { window.speechSynthesis.cancel(); } catch {}
      releaseTtsWakeLock();
      updateTtsUI();
    }
  });

  ttsPrevBtn.addEventListener('click', () => {
    if (!tts.active) return;
    startTtsAt(Math.max(0, tts.paraIdx - 1));
  });

  ttsNextBtn.addEventListener('click', () => {
    if (!tts.active) return;
    const paras = getTtsParaElements();
    if (tts.paraIdx + 1 < paras.length) startTtsAt(tts.paraIdx + 1);
  });

  ttsRateBtn.addEventListener('click', () => {
    const idx = TTS_RATES.indexOf(tts.rate);
    tts.rate = TTS_RATES[(idx + 1) % TTS_RATES.length];
    try { localStorage.setItem(STORAGE_TTS_RATE, String(tts.rate)); } catch {}
    updateTtsUI();
    showToast(`朗读语速 ${tts.rate.toFixed(1)}x`);
    if (tts.active && !tts.paused) speakCurrentChunk();
  });

  ttsCloseBtn.addEventListener('click', () => {
    stopTts();
    showToast('已停止朗读');
  });

  // Tap any paragraph while TTS bar is active to jump reading right there!
  chapterBody.addEventListener('click', (e) => {
    if (!tts.active) return;
    const paraEl = e.target.closest('[data-para-idx]');
    if (paraEl) {
      const idx = Number(paraEl.dataset.paraIdx);
      if (!Number.isNaN(idx)) startTtsAt(idx);
    }
  });

  window.addEventListener('beforeunload', () => {
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
  });

  // ==================== Bootstrap ====================
  let swReg = null;
  let swReloading = false;

  async function init() {
    if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost')) {
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (swReloading) return;
        swReloading = true;
        window.location.reload();
      });
      navigator.serviceWorker
        .register('./sw.js')
        .then((reg) => {
          swReg = reg;
          reg.update().catch(() => {});
        })
        .catch(() => {});
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && swReg) {
          swReg.update().catch(() => {});
        }
      });
    }

    try {
      await loadPublicCatalogAndReaders();
      renderShelf();

      let savedNick = '';
      try {
        savedNick = localStorage.getItem(STORAGE_NICK) || '';
      } catch {
        savedNick = '';
      }

      if (savedNick) {
        await selectReader(savedNick);
      } else {
        setSyncState('ok', '已连接 Supabase · 请选择读者昵称');
        openUserModal();
      }
    } catch (err) {
      setSyncState('err', '无法连接 Supabase');
      booksGrid.innerHTML = `<div class="empty-box" style="grid-column:1/-1;">连接 Supabase 失败：${esc(err.message)}</div>`;
    }
  }

  init();
})();
