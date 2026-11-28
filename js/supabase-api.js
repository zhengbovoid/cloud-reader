window.CLOUD_DB = (function () {
  const SUPABASE_URL = 'https://nsjowtzybpmhcxddmzht.supabase.co';
  const PUBLISHABLE_KEY = 'sb_publishable_0UW4iQ6UXxMylUOVGjIjJw_q9EB4sVZ';

  let currentReaderKey = '';

  function toReaderKey(nickname) {
    return encodeURIComponent(String(nickname || '').trim().toLowerCase());
  }

  function setReaderKey(key) {
    currentReaderKey = key || '';
  }

  async function request(path, options = {}) {
    const headers = {
      apikey: PUBLISHABLE_KEY,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    };
    if (currentReaderKey) {
      headers['x-reader-key'] = currentReaderKey;
    }

    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      keepalive: Boolean(options.keepalive)
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Supabase ${res.status}: ${errText || res.statusText}`);
    }

    if (res.status === 204) return null;
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  return {
    toReaderKey,
    setReaderKey,

    async listBooks() {
      return request('books?select=id,slug,title,author,category,cover_gradient,summary,chapter_count,sort_order&order=sort_order.asc');
    },

    async listChapters(bookId) {
      return request(`chapters?select=id,book_id,chapter_index,title,content&book_id=eq.${bookId}&order=chapter_index.asc`);
    },

    async listReaders() {
      const rows = await request('reader_profiles?select=reader_key,nickname,avatar_color,theme,font_size,last_seen_at&order=last_seen_at.desc&limit=20');
      return (rows || []).filter((r) => !r.reader_key.startsWith('__test_'));
    },

    async upsertReaderProfile({ readerKey, nickname, avatarColor, theme, fontSize }) {
      const payload = {
        reader_key: readerKey,
        nickname: nickname.trim(),
        last_seen_at: new Date().toISOString()
      };
      if (avatarColor) payload.avatar_color = avatarColor;
      if (theme) payload.theme = theme;
      if (fontSize) payload.font_size = fontSize;

      const rows = await request('reader_profiles?on_conflict=reader_key', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
        body: payload
      });
      return rows && rows[0] ? rows[0] : payload;
    },

    async updatePreferences(readerKey, { theme, fontSize }) {
      const payload = { last_seen_at: new Date().toISOString() };
      if (theme) payload.theme = theme;
      if (fontSize) payload.font_size = fontSize;
      return request(`reader_profiles?reader_key=eq.${encodeURIComponent(readerKey)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: payload
      });
    },

    async listMyProgress() {
      return request('reading_progress?select=book_id,chapter_index,scroll_percent,updated_at');
    },

    async saveProgress({ readerKey, bookId, chapterIndex, scrollPercent }, keepalive = false) {
      return request('reading_progress?on_conflict=reader_key,book_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: {
          reader_key: readerKey,
          book_id: bookId,
          chapter_index: chapterIndex,
          scroll_percent: Number(scrollPercent.toFixed(2)),
          updated_at: new Date().toISOString()
        },
        keepalive
      });
    },

    async listMyBookmarks() {
      return request('bookmarks?select=id,book_id,chapter_index,scroll_percent,excerpt,note,created_at&order=created_at.desc');
    },

    async createBookmark({ readerKey, bookId, chapterIndex, scrollPercent, excerpt, note }) {
      const rows = await request('bookmarks', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: {
          reader_key: readerKey,
          book_id: bookId,
          chapter_index: chapterIndex,
          scroll_percent: Number(scrollPercent.toFixed(2)),
          excerpt: excerpt.slice(0, 280),
          note: (note || '').slice(0, 500)
        }
      });
      return rows && rows[0] ? rows[0] : null;
    },

    async deleteBookmark(bookmarkId) {
      return request(`bookmarks?id=eq.${bookmarkId}`, { method: 'DELETE' });
    }
  };
})();
