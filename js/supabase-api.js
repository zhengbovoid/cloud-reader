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

  const COVER_GRADIENTS = [
    'linear-gradient(145deg, #8E1E1A 0%, #52100E 100%)',
    'linear-gradient(145deg, #1E5D46 0%, #0F3527 100%)',
    'linear-gradient(145deg, #254E85 0%, #162E52 100%)',
    'linear-gradient(145deg, #7A5421 0%, #4A300F 100%)',
    'linear-gradient(145deg, #5B3778 0%, #311B45 100%)',
    'linear-gradient(145deg, #275E6B 0%, #14363E 100%)'
  ];

  return {
    toReaderKey,
    setReaderKey,

    async listBooks() {
      return request('books?select=id,slug,title,author,category,cover_gradient,summary,chapter_count,storage_path,uploaded_by,sort_order&order=sort_order.asc,id.desc');
    },

    async loadBookChapters(book) {
      if (book.storage_path) {
        const res = await fetch(`${SUPABASE_URL}/storage/v1/object/public/books/${book.storage_path}`);
        if (!res.ok) {
          throw new Error(`Storage 读取失败 (${res.status})`);
        }
        const data = await res.json();
        return data.chapters || [];
      }
      return request(`chapters?select=id,book_id,chapter_index,title,content&book_id=eq.${book.id}&order=chapter_index.asc`);
    },

    async loadChapterPart(partPath) {
      const res = await fetch(`${SUPABASE_URL}/storage/v1/object/public/books/${partPath}`);
      if (!res.ok) {
        throw new Error(`分卷加载失败 (${res.status})`);
      }
      const data = await res.json();
      return data.chapters || [];
    },

    async uploadBookFile({ readerKey, title, author, category, summary, chapters }) {
      const slug = `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const storagePath = `uploads/${slug}.json`;
      const filePayload = JSON.stringify({ slug, title, author, chapters });

      const uploadRes = await fetch(`${SUPABASE_URL}/storage/v1/object/books/${storagePath}`, {
        method: 'POST',
        headers: {
          apikey: PUBLISHABLE_KEY,
          'Content-Type': 'application/json',
          'x-upsert': 'true',
          'x-reader-key': readerKey
        },
        body: filePayload
      });

      if (!uploadRes.ok) {
        const errText = await uploadRes.text().catch(() => '');
        throw new Error(`上传至 Storage 失败 (${uploadRes.status}): ${errText}`);
      }

      const gradient = COVER_GRADIENTS[Math.floor(Math.random() * COVER_GRADIENTS.length)];
      const rows = await request('books', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: {
          slug,
          title: title.trim(),
          author: (author || '佚名').trim(),
          category: (category || '用户上传').trim(),
          cover_gradient: gradient,
          summary: (summary || `共 ${chapters.length} 章，存储于 Supabase File Storage。`).trim(),
          chapter_count: chapters.length,
          storage_path: storagePath,
          uploaded_by: readerKey,
          sort_order: 100
        }
      });
      return rows && rows[0] ? rows[0] : null;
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
