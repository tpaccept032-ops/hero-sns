const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 5e6
});

app.use(express.static(__dirname));

// ★ 햄만의 관리자 특별 코드
const ADMIN_SECRET_CODE = 'katsudeku1234';

const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;
const DATA_FILE = path.join(__dirname, 'posts_data.json');

const CHARACTERS = {
  bakugo: {
    key: 'bakugo',
    name: '大.爆.殺.神 ダイナマイト',
    handle: '@GreatExplosionMurderGodDynamite',
    verified: true
  },
  deku: {
    key: 'deku',
    name: 'デク',
    handle: '@DEKU',
    verified: true
  }
};

function createInitialStore() {
  const now = Date.now();
  return {
    posts: [
      {
        id: 'post_init_1',
        character: CHARACTERS.bakugo,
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
            retweets: 2
          }
        ],
        quotes: []
      },
      {
        id: 'post_init_2',
        character: CHARACTERS.deku,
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
    // userNotifications[handle] = [{ id, kind, actorName, actorHandle, snippet, createdAt, read }]
    userNotifications: {},
    // dmRooms[userHandle] = { userName, userHandle, bakugo: [...msgs], deku: [...msgs] }
    dmRooms: {},
    // suggestions = [{ id, content, createdAt }]
    suggestions: [],
    // accounts["nickname::@handle"] = { nickname, handle, isAdmin, likedPosts, rtPosts, likedReplies, rtReplies, likedQuotes, rtQuotes }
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
        return {
          posts: parsed.posts,
          userNotifications: parsed.userNotifications && typeof parsed.userNotifications === 'object' ? parsed.userNotifications : {},
          dmRooms: parsed.dmRooms && typeof parsed.dmRooms === 'object' ? parsed.dmRooms : {},
          suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : [],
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
      posts: store.posts,
      notifications: store.userNotifications[h] || [],
      dmRooms: store.dmRooms,
      account: acc,
      suggestions: s.data.isAdmin ? store.suggestions : []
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

  // 닉네임 / 아이디 필수 입력 로그인 + 이전 기록 이어하기
  socket.on('login', ({ nickname, userId, password } = {}) => {
    const cleanNick = cleanNickname(nickname);
    const cleanId = cleanHandle(userId);

    if (!cleanNick || !cleanId) {
      socket.emit('login_error', '닉네임과 아이디를 모두 입력해 주세요!');
      return;
    }

    const isAdmin = String(password || '').trim() === ADMIN_SECRET_CODE;
    const accountKey = `${cleanNick}::${cleanId}`;

    if (!store.accounts[accountKey]) {
      store.accounts[accountKey] = {
        nickname: cleanNick,
        handle: cleanId,
        isAdmin,
        likedPosts: [],
        rtPosts: [],
        likedReplies: [],
        rtReplies: [],
        likedQuotes: [],
        rtQuotes: []
      };
    } else if (isAdmin) {
      store.accounts[accountKey].isAdmin = true;
    }

    const acc = store.accounts[accountKey];
    socket.data.isAdmin = Boolean(acc.isAdmin || isAdmin);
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
      account: acc,
      posts: store.posts,
      notifications: store.userNotifications[acc.handle],
      dmRooms: store.dmRooms,
      suggestions: socket.data.isAdmin ? store.suggestions : []
    });
  });

  // 알림 확인 시 읽음 처리 (숫자 뱃지 사라짐)
  socket.on('mark_notifications_read', () => {
    const h = socket.data.userHandle;
    if (!h || !Array.isArray(store.userNotifications[h])) return;
    store.userNotifications[h].forEach((n) => {
      n.read = true;
    });
    saveStore();
    socket.emit('sync_personalized', {
      posts: store.posts,
      notifications: store.userNotifications[h],
      dmRooms: store.dmRooms,
      account: socket.data.accountKey ? store.accounts[socket.data.accountKey] : null,
      suggestions: socket.data.isAdmin ? store.suggestions : []
    });
  });

  // 관리자 캐릭터 게시물 작성 -> 바쿠고/미도리야 글 알림 발송
  socket.on('create_post', ({ charKey, content, image } = {}) => {
    if (!socket.data.isAdmin) return;
    const charInfo = CHARACTERS[charKey];
    if (!charInfo) return;

    const trimmed = String(content || '').trim().slice(0, 280);
    const safeImage = typeof image === 'string' && image.startsWith('data:image/') && image.length < 4500000
      ? image
      : '';

    if (!trimmed && !safeImage) return;

    const newPost = {
      id: `post_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      character: charInfo,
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

  // 관리자 악성글 삭제
  socket.on('delete_post', (postId) => {
    if (!socket.data.isAdmin) return;
    store.posts = store.posts.filter((p) => p.id !== postId);
    saveStore();
    emitPersonalizedUpdates();
  });

  // 관리자 악성 멘션 삭제
  socket.on('delete_reply', ({ postId, replyId } = {}) => {
    if (!socket.data.isAdmin) return;
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    post.replies = (post.replies || []).filter((r) => r.id !== replyId);
    saveStore();
    emitPersonalizedUpdates();
  });

  // 관리자 악성 인용 삭제
  socket.on('delete_quote', ({ postId, quoteId } = {}) => {
    if (!socket.data.isAdmin) return;
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    post.quotes = (post.quotes || []).filter((q) => q.id !== quoteId);
    saveStore();
    emitPersonalizedUpdates();
  });

  // 3일 경과 테스트
  socket.on('simulate_three_days', (postId) => {
    if (!socket.data.isAdmin) return;
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    post.createdAt = Date.now() - THREE_DAYS_MS - 1000;
    post.boostApplied = false;
    checkAndApplyThreeDayBoost();
  });

  // 원본 게시물 좋아요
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

  // 원본 게시물 알티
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

  // 멘션 달기
  socket.on('add_reply', ({ postId, content, asCharKey } = {}) => {
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    const trimmed = String(content || '').trim().slice(0, 240);
    if (!trimmed) return;

    let authorName = socket.data.userName || '익명';
    let authorHandle = socket.data.userHandle || '@guest';
    let isAdminChar = false;

    if (socket.data.isAdmin && asCharKey && CHARACTERS[asCharKey]) {
      authorName = CHARACTERS[asCharKey].name;
      authorHandle = CHARACTERS[asCharKey].handle;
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
      retweets: 0
    });

    saveStore();
    emitPersonalizedUpdates();
  });

  // 멘션 좋아요/알티 -> 멘션 작성자에게만 알림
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

  // 인용 달기
  socket.on('add_quote', ({ postId, content, asCharKey } = {}) => {
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    const trimmed = String(content || '').trim().slice(0, 240);
    if (!trimmed) return;

    let authorName = socket.data.userName || '익명';
    let authorHandle = socket.data.userHandle || '@guest';
    let isAdminChar = false;

    if (socket.data.isAdmin && asCharKey && CHARACTERS[asCharKey]) {
      authorName = CHARACTERS[asCharKey].name;
      authorHandle = CHARACTERS[asCharKey].handle;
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
      retweets: 0
    });

    saveStore();
    emitPersonalizedUpdates();
  });

  // 인용 좋아요/알티 -> 인용 작성자에게만 알림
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

  // DM 전송 (바쿠고 방 / 미도리야 방 각각 분리 저장)
  socket.on('send_dm', ({ targetHandle, charKey, text } = {}) => {
    const trimmed = String(text || '').trim().slice(0, 400);
    if (!trimmed) return;
    const validChar = charKey === 'deku' ? 'deku' : 'bakugo';
    const charInfo = CHARACTERS[validChar];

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

    if (socket.data.isAdmin) {
      store.dmRooms[roomKey][validChar].push({
        id: `dm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        senderType: 'admin_char',
        senderName: charInfo.name,
        senderHandle: charInfo.handle,
        text: trimmed,
        createdAt: Date.now()
      });
    } else {
      store.dmRooms[roomKey][validChar].push({
        id: `dm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        senderType: 'user',
        senderName: socket.data.userName,
        senderHandle: socket.data.userHandle,
        text: trimmed,
        createdAt: Date.now()
      });
    }

    saveStore();
    emitPersonalizedUpdates();
  });

  // 익명 건의사항 (관리자만 열람)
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

  socket.on('disconnect', () => {
    io.emit('online_count', io.engine.clientsCount);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Hero SNS server running on port ${PORT}`);
});