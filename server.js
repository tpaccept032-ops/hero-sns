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
    notifications: [],
    // dmThreads[userHandle] = { userName, userHandle, messages: [{ id, senderType, senderName, senderHandle, charKey, text, createdAt }] }
    dmThreads: {},
    suggestions: []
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
          posts: parsed.posts.map((p) => ({
            ...p,
            replies: Array.isArray(p.replies)
              ? p.replies.map((r) => ({
                  ...r,
                  likes: typeof r.likes === 'number' ? r.likes : 0,
                  retweets: typeof r.retweets === 'number' ? r.retweets : 0
                }))
              : [],
            quotes: Array.isArray(p.quotes)
              ? p.quotes.map((q) => ({
                  ...q,
                  likes: typeof q.likes === 'number' ? q.likes : 0,
                  retweets: typeof q.retweets === 'number' ? q.retweets : 0
                }))
              : []
          })),
          notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
          dmThreads: parsed.dmThreads && typeof parsed.dmThreads === 'object' ? parsed.dmThreads : {},
          suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : []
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

function pushNotification(notif) {
  store.notifications.unshift({
    id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: Date.now(),
    ...notif
  });
  if (store.notifications.length > 200) {
    store.notifications = store.notifications.slice(0, 200);
  }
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
    io.emit('sync_store', getPublicPayload());
  }
}

function getPublicPayload() {
  return {
    posts: store.posts,
    notifications: store.notifications,
    dmThreads: store.dmThreads
  };
}

setInterval(checkAndApplyThreeDayBoost, 60 * 1000);
checkAndApplyThreeDayBoost();

function cleanHandle(rawId) {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9_가-힣]/g, '')
    .slice(0, 20);
  return cleaned || 'guest_' + Math.floor(100 + Math.random() * 900);
}

io.on('connection', (socket) => {
  socket.data.isAdmin = false;
  socket.data.userName = '익명 유저';
  socket.data.userHandle = '@guest';

  io.emit('online_count', io.engine.clientsCount);

  socket.on('login', ({ userId, password } = {}) => {
    const handle = cleanHandle(userId);
    const isAdmin = String(password || '').trim() === ADMIN_SECRET_CODE;

    socket.data.isAdmin = isAdmin;
    socket.data.userName = handle;
    socket.data.userHandle = `@${handle}`;

    if (!isAdmin && !store.dmThreads[socket.data.userHandle]) {
      store.dmThreads[socket.data.userHandle] = {
        userName: socket.data.userName,
        userHandle: socket.data.userHandle,
        messages: []
      };
    }

    store.posts.forEach((p) => {
      p.views = (p.views || 0) + 1;
    });
    checkAndApplyThreeDayBoost();
    saveStore();

    socket.emit('login_success', {
      isAdmin,
      userName: socket.data.userName,
      userHandle: socket.data.userHandle,
      posts: store.posts,
      notifications: store.notifications,
      dmThreads: store.dmThreads,
      suggestions: isAdmin ? store.suggestions : []
    });
  });

  // 관리자 캐릭터 게시물 작성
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
    saveStore();
    io.emit('sync_store', getPublicPayload());
  });

  // 테스트용 3일 경과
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
    if (active) {
      pushNotification({
        kind: 'like_post',
        actorName: socket.data.userName,
        actorHandle: socket.data.userHandle,
        targetAuthorHandle: post.character.handle,
        snippet: post.content || '이미지 게시물'
      });
    }
    saveStore();
    io.emit('sync_store', getPublicPayload());
  });

  // 원본 게시물 알티
  socket.on('toggle_retweet', ({ postId, active } = {}) => {
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    post.retweets = Math.max(0, (post.retweets || 0) + (active ? 1 : -1));
    if (active) {
      pushNotification({
        kind: 'retweet_post',
        actorName: socket.data.userName,
        actorHandle: socket.data.userHandle,
        targetAuthorHandle: post.character.handle,
        snippet: post.content || '이미지 게시물'
      });
    }
    saveStore();
    io.emit('sync_store', getPublicPayload());
  });

  // 멘션 달기
  socket.on('add_reply', ({ postId, content, asCharKey } = {}) => {
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    const trimmed = String(content || '').trim().slice(0, 240);
    if (!trimmed) return;

    let authorName = socket.data.userName || '익명 유저';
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

    pushNotification({
      kind: 'reply',
      actorName: authorName,
      actorHandle: authorHandle,
      targetAuthorHandle: post.character.handle,
      snippet: trimmed
    });

    saveStore();
    io.emit('sync_store', getPublicPayload());
  });

  // 멘션 좋아요 / 알티 반응
  socket.on('react_reply', ({ postId, replyId, type, active } = {}) => {
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    const rep = (post.replies || []).find((r) => r.id === replyId);
    if (!rep) return;

    const delta = active ? 1 : -1;
    if (type === 'like') {
      rep.likes = Math.max(0, (rep.likes || 0) + delta);
    } else if (type === 'retweet') {
      rep.retweets = Math.max(0, (rep.retweets || 0) + delta);
    }

    if (active) {
      pushNotification({
        kind: type === 'like' ? 'like_reply' : 'retweet_reply',
        actorName: socket.data.userName,
        actorHandle: socket.data.userHandle,
        targetAuthorHandle: rep.authorHandle,
        snippet: rep.content
      });
    }

    saveStore();
    io.emit('sync_store', getPublicPayload());
  });

  // 인용 달기
  socket.on('add_quote', ({ postId, content, asCharKey } = {}) => {
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    const trimmed = String(content || '').trim().slice(0, 240);
    if (!trimmed) return;

    let authorName = socket.data.userName || '익명 유저';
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

    pushNotification({
      kind: 'quote',
      actorName: authorName,
      actorHandle: authorHandle,
      targetAuthorHandle: post.character.handle,
      snippet: trimmed
    });

    saveStore();
    io.emit('sync_store', getPublicPayload());
  });

  // 인용 좋아요 / 알티 반응
  socket.on('react_quote', ({ postId, quoteId, type, active } = {}) => {
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return;
    const q = (post.quotes || []).find((item) => item.id === quoteId);
    if (!q) return;

    const delta = active ? 1 : -1;
    if (type === 'like') {
      q.likes = Math.max(0, (q.likes || 0) + delta);
    } else if (type === 'retweet') {
      q.retweets = Math.max(0, (q.retweets || 0) + delta);
    }

    if (active) {
      pushNotification({
        kind: type === 'like' ? 'like_quote' : 'retweet_quote',
        actorName: socket.data.userName,
        actorHandle: socket.data.userHandle,
        targetAuthorHandle: q.authorHandle,
        snippet: q.content
      });
    }

    saveStore();
    io.emit('sync_store', getPublicPayload());
  });

  // DM 메시지 전송 (방문자 -> 바쿠고/미도리야, 또는 관리자 -> 방문자 캐릭터 답장)
  socket.on('send_dm', ({ targetHandle, charKey, text } = {}) => {
    const trimmed = String(text || '').trim().slice(0, 400);
    if (!trimmed) return;

    const charInfo = CHARACTERS[charKey] || CHARACTERS.bakugo;

    if (socket.data.isAdmin) {
      const threadKey = targetHandle;
      if (!threadKey || !store.dmThreads[threadKey]) return;
      store.dmThreads[threadKey].messages.push({
        id: `dm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        senderType: 'admin_char',
        senderName: charInfo.name,
        senderHandle: charInfo.handle,
        charKey: charInfo.key,
        text: trimmed,
        createdAt: Date.now()
      });
    } else {
      const threadKey = socket.data.userHandle;
      if (!store.dmThreads[threadKey]) {
        store.dmThreads[threadKey] = {
          userName: socket.data.userName,
          userHandle: threadKey,
          messages: []
        };
      }
      store.dmThreads[threadKey].messages.push({
        id: `dm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        senderType: 'user',
        senderName: socket.data.userName,
        senderHandle: threadKey,
        targetCharKey: charInfo.key,
        targetCharName: charInfo.name,
        text: trimmed,
        createdAt: Date.now()
      });
    }

    saveStore();
    io.emit('sync_dm', store.dmThreads);
  });

  // 익명 건의사항 등록 (관리자만 열람 가능)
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