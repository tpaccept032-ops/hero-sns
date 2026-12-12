const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(__dirname));

// ★ 햄만의 관리자 특별 코드 (원하는 코드로 바꿔서 사용하세요)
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

function loadPosts() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {}

  // 첫 실행 시 테스트용 기본 샘플 게시물 2개
  const now = Date.now();
  return [
    {
      id: 'post_init_1',
      character: CHARACTERS.bakugo,
      content: '순찰 구역 이상 무. 쓸데없이 얼쩡거리지 말고 일찍 들어가라.',
      createdAt: now - 1000 * 60 * 45,
      likes: 12,
      retweets: 4,
      boostApplied: false,
      replies: [
        {
          id: 'rep_init_1',
          authorName: '시민A',
          authorHandle: '@citizen_hero_fan',
          isAdminChar: false,
          content: '다이너마이트님 오늘도 야간 순찰 수고하셨습니다!! 🔥',
          createdAt: now - 1000 * 60 * 30
        }
      ],
      quotes: []
    },
    {
      id: 'post_init_2',
      character: CHARACTERS.deku,
      content: '오늘 날씨 정말 좋네요! 다들 안전하고 행복한 하루 보내세요 ✨',
      createdAt: now - 1000 * 60 * 20,
      likes: 19,
      retweets: 7,
      boostApplied: false,
      replies: [],
      quotes: []
    }
  ];
}

let posts = loadPosts();

function savePosts() {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(posts, null, 2), 'utf8');
  } catch (e) {}
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

// 3일(72시간) 경과 시 멘션/인용 제외하고 좋아요·알티 수만 임의 숫자로 채움
function checkAndApplyThreeDayBoost() {
  const now = Date.now();
  let changed = false;

  posts.forEach((post) => {
    if (!post.boostApplied && now - post.createdAt >= THREE_DAYS_MS) {
      post.likes = (post.likes || 0) + randomInt(1400, 4800);
      post.retweets = (post.retweets || 0) + randomInt(420, 1650);
      post.boostApplied = true;
      changed = true;
    }
  });

  if (changed) {
    savePosts();
    io.emit('sync_posts', posts);
  }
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

    checkAndApplyThreeDayBoost();

    socket.emit('login_success', {
      isAdmin,
      userName: socket.data.userName,
      userHandle: socket.data.userHandle,
      posts
    });
  });

  // 관리자 전용 캐릭터 게시물 작성
  socket.on('create_post', ({ charKey, content } = {}) => {
    if (!socket.data.isAdmin) return;
    const charInfo = CHARACTERS[charKey];
    if (!charInfo) return;

    const trimmed = String(content || '').trim().slice(0, 280);
    if (!trimmed) return;

    const newPost = {
      id: `post_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      character: charInfo,
      content: trimmed,
      createdAt: Date.now(),
      likes: 0,
      retweets: 0,
      boostApplied: false,
      replies: [],
      quotes: []
    };

    posts.unshift(newPost);
    savePosts();
    io.emit('sync_posts', posts);
  });

  // 테스트용: 3일 경과 효과 즉시 적용 (관리자 전용)
  socket.on('simulate_three_days', (postId) => {
    if (!socket.data.isAdmin) return;
    const post = posts.find((p) => p.id === postId);
    if (!post) return;

    post.createdAt = Date.now() - THREE_DAYS_MS - 1000;
    post.boostApplied = false;
    checkAndApplyThreeDayBoost();
  });

  // 좋아요 토글 (실시간 숫자 반영)
  socket.on('toggle_like', ({ postId, active } = {}) => {
    const post = posts.find((p) => p.id === postId);
    if (!post) return;
    post.likes = Math.max(0, (post.likes || 0) + (active ? 1 : -1));
    savePosts();
    io.emit('update_counts', {
      postId: post.id,
      likes: post.likes,
      retweets: post.retweets
    });
  });

  // 리트윗(알티) 토글 (실시간 숫자 반영)
  socket.on('toggle_retweet', ({ postId, active } = {}) => {
    const post = posts.find((p) => p.id === postId);
    if (!post) return;
    post.retweets = Math.max(0, (post.retweets || 0) + (active ? 1 : -1));
    savePosts();
    io.emit('update_counts', {
      postId: post.id,
      likes: post.likes,
      retweets: post.retweets
    });
  });

  // 멘션(답글) 달기 (관리자면 캐릭터 명의 선택 가능)
  socket.on('add_reply', ({ postId, content, asCharKey } = {}) => {
    const post = posts.find((p) => p.id === postId);
    if (!post) return;

    const trimmed = String(content || '').trim().slice(0, 240);
    if (!trimmed) return;

    let authorName = socket.data.userName || '익명 유저';
    let authorHandle = socket.data.userHandle || '@guest';
    let isAdminChar = false;
    let charKey = null;

    if (socket.data.isAdmin && asCharKey && CHARACTERS[asCharKey]) {
      authorName = CHARACTERS[asCharKey].name;
      authorHandle = CHARACTERS[asCharKey].handle;
      isAdminChar = true;
      charKey = asCharKey;
    }

    post.replies.push({
      id: `rep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      authorName,
      authorHandle,
      isAdminChar,
      charKey,
      content: trimmed,
      createdAt: Date.now()
    });

    savePosts();
    io.emit('sync_posts', posts);
  });

  // 인용하기
  socket.on('add_quote', ({ postId, content, asCharKey } = {}) => {
    const post = posts.find((p) => p.id === postId);
    if (!post) return;

    const trimmed = String(content || '').trim().slice(0, 240);
    if (!trimmed) return;

    let authorName = socket.data.userName || '익명 유저';
    let authorHandle = socket.data.userHandle || '@guest';
    let isAdminChar = false;
    let charKey = null;

    if (socket.data.isAdmin && asCharKey && CHARACTERS[asCharKey]) {
      authorName = CHARACTERS[asCharKey].name;
      authorHandle = CHARACTERS[asCharKey].handle;
      isAdminChar = true;
      charKey = asCharKey;
    }

    post.quotes.unshift({
      id: `quo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      authorName,
      authorHandle,
      isAdminChar,
      charKey,
      content: trimmed,
      createdAt: Date.now()
    });

    savePosts();
    io.emit('sync_posts', posts);
  });

  socket.on('disconnect', () => {
    io.emit('online_count', io.engine.clientsCount);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Hero SNS server running on port ${PORT}`);
});