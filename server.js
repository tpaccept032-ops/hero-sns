listEl.querySelectorAll('[data-send-rep]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const postId = btn.getAttribute('data-send-rep');
          const box = document.getElementById(`rep_drawer_${postId}`);
          const input = box.querySelector('input');
          const sel = box.querySelector('select');
          const content = input.value.trim();
          if (!content) return;
          socket.emit('add_reply', { postId, content, asCharKey: sel ? sel.value : '' });
          input.value = '';
          box.classList.remove('open');
        });
      });

      listEl.querySelectorAll('[data-send-quo]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const postId = btn.getAttribute('data-send-quo');
          const box = document.getElementById(`quo_drawer_${postId}`);
          const input = box.querySelector('input');
          const sel = box.querySelector('select');
          const content = input.value.trim();
          if (!content) return;
          socket.emit('add_quote', { postId, content, asCharKey: sel ? sel.value : '' });
          input.value = '';
          box.classList.remove('open');
        });
      });

      listEl.querySelectorAll('[data-send-admin-rep-reply]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const [postId, replyId] = btn.getAttribute('data-send-admin-rep-reply').split('::');
          const box = document.getElementById(`admin_rep_reply_${replyId}`);
          const input = box.querySelector('input');
          const sel = box.querySelector('select');
          const content = input.value.trim();
          if (!content) return;
          socket.emit('admin_reply_to_mention', { postId, replyId, content, asCharKey: sel ? sel.value : 'bakugo' });
          input.value = '';
          box.classList.remove('open');
        });
      });

      listEl.querySelectorAll('[data-send-admin-rep-quote]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const [postId, replyId] = btn.getAttribute('data-send-admin-rep-quote').split('::');
          const box = document.getElementById(`admin_rep_quote_${replyId}`);
          const input = box.querySelector('input');
          const sel = box.querySelector('select');
          const content = input.value.trim();
          if (!content) return;
          socket.emit('admin_quote_mention', { postId, replyId, content, asCharKey: sel ? sel.value : 'bakugo' });
          input.value = '';
          box.classList.remove('open');
        });
      });

      listEl.querySelectorAll('[data-send-admin-quo-rep]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const [postId, quoteId] = btn.getAttribute('data-send-admin-quo-rep').split('::');
          const box = document.getElementById(`admin_quo_rep_${quoteId}`);
          const input = box.querySelector('input');
          const sel = box.querySelector('select');
          const content = input.value.trim();
          if (!content) return;
          socket.emit('admin_reply_to_quote', { postId, quoteId, content, asCharKey: sel ? sel.value : 'bakugo' });
          input.value = '';
          box.classList.remove('open');
        });
      });