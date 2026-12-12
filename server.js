const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 15e6
});

app.use(express.static(__dirname));

// ★ 햄만의 관리자 특별 코드
const ADMIN_SECRET_CODE = 'katsudeku1234';

const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;
const DATA_FILE = process.env.DATA_FILE_PATH || path.join(__dirname, 'posts_data.json');

const DEFAULT_CHARACTERS = {
  bakugo: {
    key: 'bakugo',
    name: '大.爆.殺.神 ダイナマイト',
    handle: '@GreatExplosionMurderGodDynamite',
    verified: true,
    avatar: ''
  },
  deku: {
    key: 'deku',
    name: 'デク',
    handle: '@DEKU',
    verified: true,
    avatar: ''
  }
};

function createInitialStore() {
  const now = Date.now();
  return {
    characters: {
      bakugo: { ...DEFAULT_CHARACTERS.bakugo },
      deku: { ...DEFAULT_CHARACTERS.deku }
    },
    posts: [
      {
        id: 'post_init_1',
        character: { ...DEFAULT_CHARACTERS.bakugo },
        content: '순찰 구역 이상 무. 쓸데없이 얼쩡거리지 말고 일찍 들어가라.',
        image: '',
        createdAt: now - 1000 * 60 * 35,
        likes: 141,
        retweets: 29,
        views: 962,
        boostApplied: false,
        replies: [
          {
            id: 'rep_init_1',
            authorName: '시민A',
            authorHandle: '@citizen_hero_fan',
            isAdminChar: false,
            content: '다이너마이트님 오늘도 야간 순찰 수고하셨습니다!! 🔥',
            createdAt: now - 1000 * 60 * 18,
            likes: 12,
            retweets: 2,
            subReplies: []
          }
        ],
        quotes: []
      },
      {
        id: 'post_init_2',
        character: { ...DEFAULT_CHARACTERS.deku },
        content: '오늘 날씨 정말 좋네요! 다들 안전하고 행복한 하루 보내세요 ✨',
        image: '',
        createdAt: now - 1000 * 60 * 7,
        likes: 88,
        retweets: 19,
        views: 540,
        boostApplied: false,
        replies: [],
        quotes: []
      }
    ],
    userNotifications: {},
    dmRooms: {},
    suggestions: [],
    profileRecommendations: [],
    accounts: {}
  };
}

function loadStore() {
  const fallback = createInitialStore();
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.posts)) {
        const chars = {
          bakugo: {
            ...DEFAULT_CHARACTERS.bakugo,
            ...(parsed.characters && parsed.characters.bakugo ? parsed.characters.bakugo : {})
          },
          deku: {
            ...DEFAULT_CHARACTERS.deku,
            ...(parsed.characters && parsed.characters.deku ? parsed.characters.deku : {})
          }
        };
        const syncedPosts = parsed.posts.map((p) => {
          const cKey = p.character && p.character.key === 'deku' ? 'deku' : 'bakugo';
          return {
            ...p,
            replies: Array.isArray(p.replies)
              ? p.replies.map((r) => ({
                  ...r,
                  subReplies: Array.isArray(r.subReplies) ? r.subReplies : []
                }))
              : [],
            quotes: Array.isArray(p.quotes)
              ? p.quotes.map((q) => ({
                  ...q,
                  subReplies: Array.isArray(q.subReplies) ? q.subReplies : []
                }))
              : [],
            character: {
              ...chars[cKey],
              ...(p.character || {}),
              avatar: chars[cKey].avatar || (p.character && p.character.avatar) || ''
            }
          };
        });
        return {
          characters: chars,
          posts: syncedPosts,
          userNotifications: parsed.userNotifications && typeof parsed.userNotifications === 'object' ? parsed.userNotifications : {},
          dmRooms: parsed.dmRooms && typeof parsed.dmRooms === 'object' ? parsed.dmRooms : {},
          suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : [],
          profileRecommendations: Array.isArray(parsed.profileRecommendations) ? parsed.profileRecommendations : [],
          accounts: parsed.accounts && typeof parsed.accounts === 'object' ? parsed.accounts : {}
        };
      }
    }
  } catch (e) {}
  return fallback;
}

let store = loadStore();

function saveStore() {
  try {
    const dir = path.dirname(DATA_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2), 'utf8');
  } catch (e) {}
}

function addUserNotification(targetHandle, notif) {
  if (!targetHandle) return;
  if (!Array.isArray(store.userNotifications[targetHandle])) {
    store.userNotifications[targetHandle] = [];
  }
  store.userNotifications[targetHandle].unshift({
    id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: Date.now(),
    read: false,
    ...notif
  });
  if (store.userNotifications[targetHandle].length > 150) {
    store.userNotifications[targetHandle] = store.userNotifications[targetHandle].slice(0, 150);
  }
}

function broadcastCharacterPostNotification(charInfo, snippet) {
  const handles = new Set([
    ...Object.keys(store.dmRooms || {}),
    ...Object.values(store.accounts || {}).map((a) => a.handle).filter(Boolean)
  ]);
  handles.forEach((h) => {
    addUserNotification(h, {
      kind: 'char_post',
      actorName: charInfo.name,
      actorHandle: charInfo.handle,
      snippet
    });
  });
}

function emitPersonalizedUpdates() {
  io.sockets.sockets.forEach((s) => {
    const h = s.data && s.data.userHandle;
    if (!h) return;
    const accKey = s.data.accountKey;
    const acc = accKey && store.accounts[accKey] ? store.accounts[accKey] : null;

    s.emit('sync_personalized', {
      characters: store.characters,
      posts: store.posts,
      notifications: store.userNotifications[h] || [],
      dmRooms: store.dmRooms,
      account: acc,
      suggestions: s.data.isAdmin ? store.suggestions : [],
      profileRecommendations: s.data.isAdmin ? store.profileRecommendations : []
    });
  });
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function checkAndApplyThreeDayBoost() {
  const now = Date.now();
  let changed = false;

  store.posts.forEach((post) => {
    if (!post.boostApplied && now - post.createdAt >= THREE_DAYS_MS) {
      const addLikes = randomInt(1400, 4800);
      const addRts = randomInt(420, 1650);
      post.likes = (post.likes || 0) + addLikes;
      post.retweets = (post.retweets || 0) + addRts;
      post.views = (post.views || 0) + addLikes * randomInt(7, 14);
      post.boostApplied = true;
      changed = true;
    }
  });

  if (changed) {
    saveStore();
    emitPersonalizedUpdates();
  }
}

setInterval(checkAndApplyThreeDayBoost, 60 * 1000);
checkAndApplyThreeDayBoost();

function cleanNickname(raw) {
  return String(raw || '').trim().slice(0, 20);
}

function cleanHandle(rawId) {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9_가-힣.-]/g, '')
    .slice(0, 20);
  return cleaned ? `@${cleaned}` : '';
}

io.on('connection', (socket) => {
  socket.data.isAdmin = false;
  socket.data.userName = '';
  socket.data.userHandle = '';
  socket.data.accountKey = '';

  io.emit('online_count', io.engine.clientsCount);

  socket.on('login', ({ nickname, userId, password } = {}) => {
    const pw = String(password || '').trim();
    const isAdminCodeValid = pw === ADMIN_SECRET_CODE;

    let cleanNick = cleanNickname(nickname);
    let cleanId = cleanHandle(userId);

    if (isAdminCodeValid) {
      cleanNick = cleanNick || '관리자';
      cleanId = cleanId || '@admin';
    } else if (!cleanNick || !cleanId) {
      socket.emit('login_error', '관리자 코드가 아니거나 비어 있습니다. 일반 방문자는 닉네임과 아이디를 모두 입력해 주세요!');
      return;
    }

    const accountKey = `${cleanNick}::${cleanId}`;
    if (!store.accounts[accountKey]) {
      store.accounts[accountKey] = {
        nickname: cleanNick,
        handle: cleanId,
        isAdmin: isAdminCodeValid,
        likedPosts: [],
        rtPosts: [],
        likedReplies: [],
        rtReplies: [],
        likedQuotes: [],
        rtQuotes: []
      };
    } else if (isAdminCodeValid) {
      store.accounts[accountKey].isAdmin = true;
    }

    const acc = store.accounts[accountKey];
    socket.data.isAdmin = Boolean(acc.isAdmin || isAdminCodeValid);
    socket.data.userName = acc.nickname;
    socket.data.userHandle = acc.handle;
    socket.data.accountKey = accountKey;

    if (!store.dmRooms[acc.handle]) {
      store.dmRooms[acc.handle] = {
        userName: acc.nickname,
        userHandle: acc.handle,
        bakugo: [],
        deku: []
      };
    } else {
      store.dmRooms[acc.handle].userName = acc.nickname;
    }

    if (!Array.isArray(store.userNotifications[acc.handle])) {
      store.userNotifications[acc.handle] = [];
    }

    store.posts.forEach((p) => {
      p.views = (p.views || 0) + 1;
    });
    checkAndApplyThreeDayBoost();
    saveStore();

    socket.emit('login_success', {
      isAdmin: socket.data.isAdmin,
      userName: socket.data.userName,
      userHandle: socket.data.userHandle,
      characters: store.characters,
      account: acc,
      posts: store.posts,
      notifications: store.userNotifications[acc.handle],
      dmRooms: store.dmRooms,
      suggestions: socket.data.isAdmin ? store.suggestions : [],
      profileRecommendations: socket.data.isAdmin ? store.profileRecommendations : []
    });
  });

  socket.on('update_character_avatar', ({ charKey, avatar } = {}) => {
    if (!socket.data.isAdmin) return;
    if (charKey !== 'bakugo' && charKey !== 'deku') return;
    const safeAvatar = typeof avatar === 'string' && avatar.startsWith('data:image/') && avatar.length < 8000000
      ? avatar
      : '';

    store.characters[charKey].avatar = safeAvatar;
    store.posts.forEach((p) => {
      if (p.character && p.character.key === charKey) {
        p.character.avatar = safeAvatar;
      }
    });

    saveStore();
    emitPersonalizedUpdates();
  });

  socket.on('mark_notifications_read', () => {
    const h = socket.data.userHandle;
    if (!h || !Array.isArray(store.userNotifications[h])) return;
    store.userNotifications[h].forEach((n) => {
      n.read = true;
    });
    saveStore();
    socket.emit('sync_personalized', {
      characters: store.characters,
      posts: store.posts,
      notifications: store.userNotifications[h],
      dmRooms: store.dmRooms,
      account: socket.data.accountKey ? store.accounts[socket.data.accountKey] : null,
      suggestions: socket.data.isAdmin ? store.suggestions : [],
      profileRecommendations: socket.data.isAdmin ? store.profileRecommendations : []
    });
  });

  socket.on('create_post', ({ charKey, content, image } = {}) => {
    if (!socket.data.isAdmin) return;
    const validKey = charKey === 'deku' ? 'deku' : 'bakugo';
    const charInfo = store.characters[validKey];

    const trimmed = String(content || '').trim().slice(0, 280);
    const safeImage = typeof image === 'string' && image.startsWith('data:image/') && image.length < 8000000
      ? image
      : '';

    if (!trimmed && !safeImage) return;

    const newPost = {
      id: `post_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      character: { ...charInfo },
      content: trimmed,
      image: safeImage,
      createdAt: Date.now(),
      likes: 0,
      retweets: 0,
      views: 1,
      boostApplied: false,
      replies: [],
      quotes: []
    };

    store.posts.unshift(newPost);
    broadcastCharacterPostNotification(charInfo, trimmed || '이미지 게시물');
    saveStore();
    emitPersonalizedUpdates();
  });

  socket.on('delete_post', (postId) => {
    if (!socket.data.isAdmin) return;
    store.posts = store.posts.filter((p) => p.id !== postId);
    saveStore();
    emitPersonalizedUpdates();
  });

  socket.on('delete_reply', ({ postId, replyId } = {}) => {
    if (!socket.data.isAdmin) return;
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    post.replies = (post.replies || []).filter((r) => r.id !== replyId);
    saveStore();
    emitPersonalizedUpdates();
  });

  socket.on('delete_quote', ({ postId, quoteId } = {}) => {
    if (!socket.data.isAdmin) return;
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    post.quotes = (post.quotes || []).filter((q) => q.id !== quoteId);
    saveStore();
    emitPersonalizedUpdates();
  });

  socket.on('simulate_three_days', (postId) => {
    if (!socket.data.isAdmin) return;
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    post.createdAt = Date.now() - THREE_DAYS_MS - 1000;
    post.boostApplied = false;
    checkAndApplyThreeDayBoost();
  });

  socket.on('toggle_like', ({ postId, active } = {}) => {
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    post.likes = Math.max(0, (post.likes || 0) + (active ? 1 : -1));

    const acc = socket.data.accountKey && store.accounts[socket.data.accountKey];
    if (acc) {
      acc.likedPosts = Array.isArray(acc.likedPosts) ? acc.likedPosts : [];
      if (active && !acc.likedPosts.includes(postId)) acc.likedPosts.push(postId);
      if (!active) acc.likedPosts = acc.likedPosts.filter((id) => id !== postId);
    }

    saveStore();
    emitPersonalizedUpdates();
  });

  socket.on('toggle_retweet', ({ postId, active } = {}) => {
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    post.retweets = Math.max(0, (post.retweets || 0) + (active ? 1 : -1));

    const acc = socket.data.accountKey && store.accounts[socket.data.accountKey];
    if (acc) {
      acc.rtPosts = Array.isArray(acc.rtPosts) ? acc.rtPosts : [];
      if (active && !acc.rtPosts.includes(postId)) acc.rtPosts.push(postId);
      if (!active) acc.rtPosts = acc.rtPosts.filter((id) => id !== postId);
    }

    saveStore();
    emitPersonalizedUpdates();
  });

  socket.on('add_reply', ({ postId, content, asCharKey } = {}) => {
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    const trimmed = String(content || '').trim().slice(0, 240);
    if (!trimmed) return;

    let authorName = socket.data.userName || '익명';
    let authorHandle = socket.data.userHandle || '@guest';
    let isAdminChar = false;

    if (socket.data.isAdmin && asCharKey && store.characters[asCharKey]) {
      authorName = store.characters[asCharKey].name;
      authorHandle = store.characters[asCharKey].handle;
      isAdminChar = true;
    }

    post.replies.push({
      id: `rep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      authorName,
      authorHandle,
      isAdminChar,
      content: trimmed,
      createdAt: Date.now(),
      likes: 0,
      retweets: 0,
      subReplies: []
    });

    saveStore();
    emitPersonalizedUpdates();
  });

  // 관리자: 멘션에 답장하기
  socket.on('admin_reply_to_mention', ({ postId, replyId, content, asCharKey } = {}) => {
    if (!socket.data.isAdmin) return;
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    const rep = (post.replies || []).find((r) => r.id === replyId);
    if (!rep) return;

    const trimmed = String(content || '').trim().slice(0, 240);
    if (!trimmed) return;

    const validKey = asCharKey === 'deku' ? 'deku' : 'bakugo';
    const charInfo = store.characters[validKey];

    rep.subReplies = Array.isArray(rep.subReplies) ? rep.subReplies : [];
    rep.subReplies.push({
      id: `subrep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      charKey: validKey,
      authorName: charInfo.name,
      authorHandle: charInfo.handle,
      content: trimmed,
      createdAt: Date.now()
    });

    if (rep.authorHandle && rep.authorHandle !== socket.data.userHandle) {
      addUserNotification(rep.authorHandle, {
        kind: 'admin_reply_mention',
        actorName: charInfo.name,
        actorHandle: charInfo.handle,
        snippet: trimmed
      });
    }

    saveStore();
    emitPersonalizedUpdates();
  });

  // 관리자: 인용에 답장하기
  socket.on('admin_reply_to_quote', ({ postId, quoteId, content, asCharKey } = {}) => {
    if (!socket.data.isAdmin) return;
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    const q = (post.quotes || []).find((item) => item.id === quoteId);
    if (!q) return;

    const trimmed = String(content || '').trim().slice(0, 240);
    if (!trimmed) return;

    const validKey = asCharKey === 'deku' ? 'deku' : 'bakugo';
    const charInfo = store.characters[validKey];

    q.subReplies = Array.isArray(q.subReplies) ? q.subReplies : [];
    q.subReplies.push({
      id: `subquo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      charKey: validKey,
      authorName: charInfo.name,
      authorHandle: charInfo.handle,
      content: trimmed,
      createdAt: Date.now()
    });

    if (q.authorHandle && q.authorHandle !== socket.data.userHandle) {
      addUserNotification(q.authorHandle, {
        kind: 'admin_reply_quote',
        actorName: charInfo.name,
        actorHandle: charInfo.handle,
        snippet: trimmed
      });
    }

    saveStore();
    emitPersonalizedUpdates();
  });

  // 관리자: 멘션을 인용하기
  socket.on('admin_quote_mention', ({ postId, replyId, content, asCharKey } = {}) => {
    if (!socket.data.isAdmin) return;
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    const rep = (post.replies || []).find((r) => r.id === replyId);
    if (!rep) return;

    const trimmed = String(content || '').trim().slice(0, 240);
    if (!trimmed) return;

    const validKey = asCharKey === 'deku' ? 'deku' : 'bakugo';
    const charInfo = store.characters[validKey];

    post.quotes.unshift({
      id: `quo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      authorName: charInfo.name,
      authorHandle: charInfo.handle,
      isAdminChar: true,
      content: trimmed,
      quotedTarget: {
        authorName: rep.authorName,
        authorHandle: rep.authorHandle,
        isAdminChar: Boolean(rep.isAdminChar),
        content: rep.content,
        createdAt: rep.createdAt
      },
      createdAt: Date.now(),
      likes: 0,
      retweets: 0,
      subReplies: []
    });

    if (rep.authorHandle && rep.authorHandle !== socket.data.userHandle) {
      addUserNotification(rep.authorHandle, {
        kind: 'admin_quote_mention',
        actorName: charInfo.name,
        actorHandle: charInfo.handle,
        snippet: trimmed
      });
    }

    saveStore();
    emitPersonalizedUpdates();
  });

  socket.on('react_reply', ({ postId, replyId, type, active } = {}) => {
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    const rep = (post.replies || []).find((r) => r.id === replyId);
    if (!rep) return;

    const delta = active ? 1 : -1;
    if (type === 'like') rep.likes = Math.max(0, (rep.likes || 0) + delta);
    if (type === 'retweet') rep.retweets = Math.max(0, (rep.retweets || 0) + delta);

    const acc = socket.data.accountKey && store.accounts[socket.data.accountKey];
    if (acc) {
      const listKey = type === 'like' ? 'likedReplies' : 'rtReplies';
      acc[listKey] = Array.isArray(acc[listKey]) ? acc[listKey] : [];
      if (active && !acc[listKey].includes(replyId)) acc[listKey].push(replyId);
      if (!active) acc[listKey] = acc[listKey].filter((id) => id !== replyId);
    }

    if (active && rep.authorHandle && rep.authorHandle !== socket.data.userHandle) {
      addUserNotification(rep.authorHandle, {
        kind: type === 'like' ? 'like_reply' : 'retweet_reply',
        actorName: socket.data.userName,
        actorHandle: socket.data.userHandle,
        snippet: rep.content
      });
    }

    saveStore();
    emitPersonalizedUpdates();
  });

  socket.on('add_quote', ({ postId, content, asCharKey } = {}) => {
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    const trimmed = String(content || '').trim().slice(0, 240);
    if (!trimmed) return;

    let authorName = socket.data.userName || '익명';
    let authorHandle = socket.data.userHandle || '@guest';
    let isAdminChar = false;

    if (socket.data.isAdmin && asCharKey && store.characters[asCharKey]) {
      authorName = store.characters[asCharKey].name;
      authorHandle = store.characters[asCharKey].handle;
      isAdminChar = true;
    }

    post.quotes.unshift({
      id: `quo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      authorName,
      authorHandle,
      isAdminChar,
      content: trimmed,
      createdAt: Date.now(),
      likes: 0,
      retweets: 0,
      subReplies: []
    });

    saveStore();
    emitPersonalizedUpdates();
  });

  socket.on('react_quote', ({ postId, quoteId, type, active } = {}) => {
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    const q = (post.quotes || []).find((item) => item.id === quoteId);
    if (!q) return;

    const delta = active ? 1 : -1;
    if (type === 'like') q.likes = Math.max(0, (q.likes || 0) + delta);
    if (type === 'retweet') q.retweets = Math.max(0, (q.retweets || 0) + delta);

    const acc = socket.data.accountKey && store.accounts[socket.data.accountKey];
    if (acc) {
      const listKey = type === 'like' ? 'likedQuotes' : 'rtQuotes';
      acc[listKey] = Array.isArray(acc[listKey]) ? acc[listKey] : [];
      if (active && !acc[listKey].includes(quoteId)) acc[listKey].push(quoteId);
      if (!active) acc[listKey] = acc[listKey].filter((id) => id !== quoteId);
    }

    if (active && q.authorHandle && q.authorHandle !== socket.data.userHandle) {
      addUserNotification(q.authorHandle, {
        kind: type === 'like' ? 'like_quote' : 'retweet_quote',
        actorName: socket.data.userName,
        actorHandle: socket.data.userHandle,
        snippet: q.content
      });
    }

    saveStore();
    emitPersonalizedUpdates();
  });

  socket.on('send_dm', ({ targetHandle, charKey, text } = {}) => {
    const trimmed = String(text || '').trim().slice(0, 400);
    if (!trimmed) return;
    const validChar = charKey === 'deku' ? 'deku' : 'bakugo';
    const charInfo = store.characters[validChar];

    const roomKey = socket.data.isAdmin ? targetHandle : socket.data.userHandle;
    if (!roomKey) return;

    if (!store.dmRooms[roomKey]) {
      store.dmRooms[roomKey] = {
        userName: socket.data.userName,
        userHandle: roomKey,
        bakugo: [],
        deku: []
      };
    }

    store.dmRooms[roomKey][validChar].push({
      id: `dm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      senderType: socket.data.isAdmin ? 'admin_char' : 'user',
      senderName: socket.data.isAdmin ? charInfo.name : socket.data.userName,
      senderHandle: socket.data.isAdmin ? charInfo.handle : socket.data.userHandle,
      text: trimmed,
      createdAt: Date.now()
    });

    saveStore();
    emitPersonalizedUpdates();
  });

  socket.on('send_suggestion', (text) => {
    const trimmed = String(text || '').trim().slice(0, 500);
    if (!trimmed) return;

    store.suggestions.unshift({
      id: `sug_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      content: trimmed,
      createdAt: Date.now()
    });
    saveStore();

    io.sockets.sockets.forEach((s) => {
      if (s.data && s.data.isAdmin) {
        s.emit('sync_suggestions', store.suggestions);
      }
    });
  });

  // 익명 프로필 추천 등록 (관리자만 열람 가능)
  socket.on('send_profile_recommendation', ({ text, images } = {}) => {
    const trimmed = String(text || '').trim().slice(0, 100);
    const safeImages = Array.isArray(images)
      ? images
          .filter((img) => typeof img === 'string' && img.startsWith('data:image/') && img.length < 6000000)
          .slice(0, 2)
      : [];

    if (!trimmed && safeImages.length === 0) return;

    store.profileRecommendations.unshift({
      id: `pfprec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      content: trimmed,
      images: safeImages,
      createdAt: Date.now()
    });
    saveStore();

    io.sockets.sockets.forEach((s) => {
      if (s.data && s.data.isAdmin) {
        s.emit('sync_profile_recommendations', store.profileRecommendations);
      }
    });
  });

  socket.on('disconnect', () => {
    io.emit('online_count', io.engine.clientsCount);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Hero SNS server running on port ${PORT}`);
});