(function () {
  var script = document.currentScript;
  if (!script || window.__asknovaxMounted) return;

  var widgetKey = script.getAttribute('data-widget-key');
  if (!widgetKey) return;
  window.__asknovaxMounted = true;

  var apiBase = (script.getAttribute('data-api-base') || window.location.origin).replace(/\/+$/, '');

  var host = document.createElement('div');
  host.id = 'asknovax-widget-host';
  document.body.appendChild(host);

  var shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = [
    '<style>',
    ':host { all: initial; }',
    '*, *::before, *::after { box-sizing: border-box; }',
    '.launcher {',
    '  all: initial;',
    '  position: fixed; right: 20px; bottom: 20px; z-index: 2147483000;',
    '  width: 56px; height: 56px; border-radius: 50%; border: 0; cursor: pointer;',
    '  background: var(--anx-primary, #6a5fc1); color: #fff;',
    '  display: grid; place-items: center; box-shadow: 0 10px 25px rgba(0,0,0,.25);',
    '  transition: filter .15s ease, transform .15s ease;',
    '}',
    '.launcher.is-left { right: auto; left: 20px; }',
    '.launcher:hover { filter: brightness(1.06); }',
    '.launcher:active { transform: scale(.97); }',
    '.launcher .badge { position: absolute; top: -2px; right: -2px; min-width: 18px; height: 18px;',
    '  border-radius: 9px; background: #fa7faa; color: #150f23; font-size: 11px; font-weight: 700;',
    '  display: grid; place-items: center; padding: 0 4px; font-family: inherit; }',
    '.launcher .badge[hidden] { display: none; }',
    '.panel button:focus-visible, .panel input:focus-visible,',
    '.panel summary:focus-visible, .launcher:focus-visible { outline: 2px solid #9dc1f5; outline-offset: 2px; }',
    '.panel {',
    '  all: initial;',
    '  position: fixed; right: 20px; bottom: 88px; z-index: 2147483001;',
    '  width: 380px; max-width: calc(100vw - 32px); height: 560px; max-height: calc(100dvh - 120px);',
    '  display: flex; flex-direction: column; overflow: hidden;',
    '  border-radius: 16px; background: #fff; border: 1px solid #e5e7eb;',
    '  box-shadow: 0 24px 60px rgba(15,23,42,.28); color-scheme: light;',
    '  font-family: Rubik, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;',
    '  font-size: 14px; line-height: 1.45; color: #1f1633; text-align: left;',
    '}',
    '.panel.is-left { right: auto; left: 20px; }',
    '.panel[hidden] { display: none; }',
    '.header { display: flex; align-items: center; justify-content: space-between;',
    '  gap: 8px; padding: 14px 16px; background: var(--anx-primary, #6a5fc1); color: #fff; flex: none; }',
    '.header-copy { min-width: 0; }',
    '.header strong { display: block; font-size: 15px; font-weight: 600; line-height: 1.3;',
    '  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '.status { font-size: 12px; opacity: .88; }',
    '.header-actions { display: flex; align-items: center; gap: 4px; flex: none; }',
    '.handover-btn { background: rgba(255,255,255,.16); border: 1px solid rgba(255,255,255,.32);',
    '  color: #fff; border-radius: 8px; font: inherit; font-size: 12px; font-weight: 600;',
    '  padding: 6px 10px; cursor: pointer; min-height: 34px; }',
    '.handover-btn:hover { background: rgba(255,255,255,.26); }',
    '.handover-btn[hidden] { display: none; }',
    '.close { background: transparent; border: 0; color: #fff; font-size: 24px;',
    '  line-height: 1; cursor: pointer; padding: 2px 6px; min-width: 36px; min-height: 36px; border-radius: 8px; }',
    '.close:hover { background: rgba(255,255,255,.15); }',
    '.banner { flex: none; display: flex; align-items: flex-start; gap: 8px; padding: 10px 14px;',
    '  background: #f3f0ff; color: #422082; border-bottom: 1px solid #ddd6fe; font-size: 12.5px;',
    '  line-height: 1.4; }',
    '.banner[hidden] { display: none; }',
    '.banner strong { font-weight: 600; }',
    '.banner .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--anx-primary, #6a5fc1);',
    '  margin-top: 4px; flex: none; animation: anx-pulse 1.6s ease-in-out infinite; }',
    '@keyframes anx-pulse { 0%,100% { opacity: .35; } 50% { opacity: 1; } }',
    '@media (prefers-reduced-motion: reduce) { .banner .dot { animation: none; } }',
    '.messages { flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: 14px;',
    '  background: #f8fafc; display: flex; flex-direction: column; gap: 10px; }',
    '.msg { max-width: 85%; padding: 10px 13px; border-radius: 14px; font-size: 14px;',
    '  line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; }',
    '.msg.visitor { align-self: flex-end; background: var(--anx-primary, #6a5fc1); color: #fff;',
    '  border-bottom-right-radius: 4px; }',
    '.msg.assistant { align-self: flex-start; background: #fff; color: #1f1633;',
    '  border: 1px solid #e5e7eb; border-bottom-left-radius: 4px; }',
    '.msg.human { align-self: flex-start; background: #fff; color: #1f1633;',
    '  border: 1px solid var(--anx-primary, #6a5fc1); border-bottom-left-radius: 4px; }',
    '.msg.error { align-self: flex-start; background: #fef2f2; color: #991b1b;',
    '  border: 1px solid #fecaca; font-size: 13px; }',
    '.typing { color: #6b7280; }',
    '.human-label { display: block; font-size: 11px; font-weight: 700; letter-spacing: .25px;',
    '  text-transform: uppercase; color: var(--anx-primary, #6a5fc1); margin-bottom: 3px; }',
    '.assistant-group { align-self: flex-start; display: flex; flex-direction: column;',
    '  gap: 6px; max-width: 92%; }',
    '.assistant-group .msg { max-width: 100%; }',
    '.sources { font-size: 12px; color: #4b5563; background: #fff; border: 1px solid #e5e7eb;',
    '  border-radius: 10px; padding: 8px 10px; }',
    '.sources[hidden] { display: none; }',
    '.sources summary { cursor: pointer; font-weight: 600; color: #374151; padding: 2px 0; }',
    '.sources-list { margin: 6px 0 0; padding-left: 18px; display: flex; flex-direction: column; gap: 6px; }',
    '.sources-list li { margin: 0; }',
    '.source-title { font-weight: 600; color: #374151; }',
    '.source-snippet { margin: 2px 0 0; color: #6b7280; line-height: 1.4; }',
    '.retry { align-self: flex-start; margin-top: 2px; border: 1px solid #d1d5db; background: #fff;',
    '  color: #1f1633; border-radius: 8px; padding: 6px 12px; font: inherit; font-size: 13px;',
    '  font-weight: 600; cursor: pointer; min-height: 36px; }',
    '.retry:hover { background: #f3f4f6; }',
    '.form { display: flex; gap: 8px; padding: 10px; border-top: 1px solid #e5e7eb;',
    '  background: #fff; flex: none; padding-bottom: calc(10px + env(safe-area-inset-bottom, 0px)); }',
    '.form input { flex: 1; min-width: 0; padding: 10px 12px; font: inherit; font-size: 16px;',
    '  border: 1px solid #d1d5db; border-radius: 10px; color: #1f1633; background: #fff; }',
    '.form input::placeholder { color: #9ca3af; }',
    '.form button { border: 0; border-radius: 10px; padding: 0 16px; cursor: pointer;',
    '  background: var(--anx-primary, #6a5fc1); color: #fff; font: inherit; font-size: 14px;',
    '  font-weight: 600; min-height: 44px; }',
    '.form button:disabled { opacity: .55; cursor: not-allowed; }',
    '.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;',
    '  overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }',
    '@media (max-width: 480px) {',
    '  .panel, .panel.is-left { right: 0; left: 0; bottom: 0; width: 100%; max-width: none;',
    '    height: 100dvh; max-height: none; border-radius: 0; border: 0; }',
    '  .launcher, .launcher.is-left { right: 16px; left: auto;',
    '    bottom: calc(16px + env(safe-area-inset-bottom, 0px)); width: 60px; height: 60px; }',
    '  .messages { padding: 12px; }',
    '  .msg { max-width: 92%; font-size: 15px; }',
    '  .assistant-group { max-width: 96%; }',
    '  .close { min-width: 44px; min-height: 44px; }',
    '  .handover-btn { min-height: 40px; }',
    '  .form { padding: 8px; padding-bottom: calc(8px + env(safe-area-inset-bottom, 0px)); }',
    '}',
    '@media (prefers-reduced-motion: reduce) {',
    '  .launcher { transition: none; }',
    '}',
    '</style>',
    '<button class="launcher" id="launcher" type="button" aria-expanded="false" aria-controls="panel">',
    '  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">',
    '    <path d="M21 12a8 8 0 1 1-3.6-6.7L21 4l-1.3 3.6A8 8 0 0 1 21 12Z"/>',
    '    <path d="M8 11h8M8 15h5"/>',
    '  </svg>',
    '  <span class="sr-only">Open chat</span>',
    '  <span class="badge" id="badge" hidden></span>',
    '</button>',
    '<section class="panel" id="panel" role="dialog" aria-label="Customer support chat" hidden>',
    '  <header class="header">',
    '    <div class="header-copy"><strong id="title">Assistant</strong>',
    '      <span class="status" id="status" aria-live="polite">Online</span></div>',
    '    <div class="header-actions">',
    '      <button class="handover-btn" id="handover" type="button" hidden>Talk to a human</button>',
    '      <button class="close" id="close" type="button" aria-label="Close chat">&times;</button>',
    '    </div>',
    '  </header>',
    '  <div class="banner" id="banner" role="status" aria-live="polite" hidden>',
    '    <span class="dot" aria-hidden="true"></span>',
    '    <span id="banner-text"></span>',
    '  </div>',
    '  <div class="messages" id="messages" role="log" aria-live="polite" aria-relevant="additions text"></div>',
    '  <form class="form" id="form">',
    '    <label class="sr-only" for="input">Your message</label>',
    '    <input id="input" type="text" autocomplete="off" maxlength="2000" placeholder="Type your message..." />',
    '    <button id="send" type="submit">Send</button>',
    '  </form>',
    '</section>',
  ].join('\n');

  var launcher = shadow.getElementById('launcher');
  var badge = shadow.getElementById('badge');
  var panel = shadow.getElementById('panel');
  var closeButton = shadow.getElementById('close');
  var title = shadow.getElementById('title');
  var status = shadow.getElementById('status');
  var messages = shadow.getElementById('messages');
  var form = shadow.getElementById('form');
  var input = shadow.getElementById('input');
  var sendButton = shadow.getElementById('send');
  var handoverButton = shadow.getElementById('handover');
  var banner = shadow.getElementById('banner');
  var bannerText = shadow.getElementById('banner-text');

  var state = {
    conversationId: null,
    visitorId: null,
    mode: 'ai',
    status: 'ai_active',
    handoverEnabled: true,
    busy: false,
    eventSource: null,
    renderedIds: Object.create(null),
    sentClientIds: Object.create(null),
    unreadWhileClosed: 0,
  };

  try {
    state.conversationId = localStorage.getItem('asknovax:conversation:' + widgetKey);
  } catch (error) {
    state.conversationId = null;
  }

  function visitorId() {
    if (state.visitorId) return state.visitorId;
    try {
      var stored = localStorage.getItem('asknovax:visitor');
      if (stored) {
        state.visitorId = stored;
        return stored;
      }
      var created = 'visitor_' + randomId();
      localStorage.setItem('asknovax:visitor', created);
      state.visitorId = created;
      return created;
    } catch (error) {
      state.visitorId = 'visitor_' + randomId();
      return state.visitorId;
    }
  }

  function randomId() {
    try {
      if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    } catch (error) {
      /* fall through */
    }
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  function saveConversation(id) {
    state.conversationId = id;
    try {
      localStorage.setItem('asknovax:conversation:' + widgetKey, id);
    } catch (error) {
      /* storage may be unavailable */
    }
  }

  function clearConversation() {
    state.conversationId = null;
    try {
      localStorage.removeItem('asknovax:conversation:' + widgetKey);
    } catch (error) {
      /* ignore */
    }
  }

  function scrollToBottom() {
    messages.scrollTop = messages.scrollHeight;
  }

  function addMessage(role, text, messageId, live) {
    if (messageId) {
      if (state.renderedIds[messageId]) return null;
      state.renderedIds[messageId] = true;
    }

    var element = document.createElement('div');
    element.className = 'msg ' + role;
    if (messageId) element.setAttribute('data-message-id', messageId);

    if (role === 'human') {
      var label = document.createElement('span');
      label.className = 'human-label';
      label.textContent = 'Support team';
      element.appendChild(label);
    }

    element.appendChild(document.createTextNode(text));
    messages.appendChild(element);
    scrollToBottom();

    if (live && panel.hidden) {
      state.unreadWhileClosed += 1;
      badge.textContent = String(state.unreadWhileClosed);
      badge.hidden = false;
      launcher.setAttribute('aria-label', 'Open chat, ' + state.unreadWhileClosed + ' new message');
    }

    return element;
  }

  function addAssistantMessage() {
    var group = document.createElement('div');
    group.className = 'assistant-group';

    var bubble = document.createElement('div');
    bubble.className = 'msg assistant typing';
    bubble.textContent = '...';

    var sourcesEl = document.createElement('div');
    sourcesEl.className = 'sources';
    sourcesEl.hidden = true;

    group.appendChild(bubble);
    group.appendChild(sourcesEl);
    messages.appendChild(group);
    scrollToBottom();

    return { group: group, bubble: bubble, sourcesEl: sourcesEl };
  }

  function renderSources(sourcesEl, sources) {
    sourcesEl.textContent = '';
    if (!Array.isArray(sources) || sources.length === 0) {
      sourcesEl.hidden = true;
      return;
    }

    var details = document.createElement('details');
    var summary = document.createElement('summary');
    summary.textContent = 'Sources (' + sources.length + ')';
    details.appendChild(summary);

    var list = document.createElement('ol');
    list.className = 'sources-list';
    sources.forEach(function (source) {
      var item = document.createElement('li');

      var name = document.createElement('div');
      name.className = 'source-title';
      name.textContent = '[' + (source.index || 1) + '] ' + (source.title || 'Knowledge article');
      item.appendChild(name);

      if (source.snippet) {
        var snippet = document.createElement('p');
        snippet.className = 'source-snippet';
        snippet.textContent = source.snippet;
        item.appendChild(snippet);
      }

      list.appendChild(item);
    });

    details.appendChild(list);
    sourcesEl.appendChild(details);
    sourcesEl.hidden = false;
  }

  function setOpen(open) {
    panel.hidden = !open;
    launcher.setAttribute('aria-expanded', String(open));
    if (open) {
      state.unreadWhileClosed = 0;
      badge.hidden = true;
      launcher.setAttribute('aria-label', 'Chat with ' + title.textContent);
      input.focus();
      scrollToBottom();
    }
  }

  launcher.addEventListener('click', function () {
    setOpen(panel.hidden);
  });
  closeButton.addEventListener('click', function () {
    setOpen(false);
    launcher.focus();
  });

  shadow.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !panel.hidden) {
      event.stopPropagation();
      setOpen(false);
      launcher.focus();
      return;
    }

    if (event.key !== 'Tab' || panel.hidden) return;

    var focusable = panel.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), summary, a[href], [tabindex]:not([tabindex="-1"])'
    );
    if (focusable.length === 0) return;

    var first = focusable[0];
    var last = focusable[focusable.length - 1];
    var active = shadow.activeElement;

    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  });

  function setBusy(value) {
    state.busy = value;
    sendButton.disabled = value;
    input.disabled = value;
    if (state.mode === 'human') {
      status.textContent = value ? 'Sending...' : state.status === 'human_active' ? 'Team online' : 'Connecting to team…';
    } else {
      status.textContent = value ? 'Typing...' : 'Online';
    }
  }

  function updateHumanUi() {
    var human = state.mode === 'human';
    handoverButton.hidden = !state.handoverEnabled || human || state.status === 'closed';
    panel.classList.toggle('is-human', human);

    if (state.status === 'waiting_for_human') {
      banner.hidden = false;
      bannerText.innerHTML =
        '<strong>Connecting you to a team member.</strong> You can keep typing — your messages will be delivered.';
      status.textContent = 'Connecting to team…';
    } else if (state.status === 'human_active') {
      banner.hidden = false;
      bannerText.innerHTML = '<strong>You are chatting with our support team.</strong> A teammate will reply here.';
      status.textContent = 'Team online';
    } else {
      banner.hidden = true;
      if (!state.busy) status.textContent = state.status === 'closed' ? 'Closed' : 'Online';
    }
  }

  function applyStatus(nextStatus) {
    state.status = nextStatus;
    state.mode =
      nextStatus === 'human_active' || nextStatus === 'waiting_for_human' ? 'human' : 'ai';
    updateHumanUi();
  }

  function connectEvents() {
    if (!state.conversationId || state.eventSource || !window.EventSource) return;

    var url =
      apiBase +
      '/api/widget/events?key=' +
      encodeURIComponent(widgetKey) +
      '&conversationId=' +
      encodeURIComponent(state.conversationId) +
      '&visitorId=' +
      encodeURIComponent(visitorId());

    var source = new EventSource(url);
    state.eventSource = source;

    source.addEventListener('ready', function (event) {
      var payload = parseEvent(event);
      if (payload && payload.status) applyStatus(payload.status);
    });

    source.addEventListener('message.created', function (event) {
      var payload = parseEvent(event);
      if (!payload || !payload.message) return;
      var message = payload.message;

      if (message.role === 'visitor') {
        if (message.clientMessageId && state.sentClientIds[message.clientMessageId]) {
          // Our own optimistic bubble already shows this message.
          state.renderedIds[message.id] = true;
          return;
        }
        addMessage('visitor', message.content, message.id, true);
      } else if (message.role === 'human') {
        addMessage('human', message.content, message.id, true);
      } else if (message.role === 'assistant') {
        if (state.renderedIds[message.id]) return;
        state.renderedIds[message.id] = true;
        var group = addAssistantMessage();
        group.bubble.classList.remove('typing');
        group.bubble.textContent = message.content;
        if (message.citations && message.citations.length) {
          renderSources(group.sourcesEl, message.citations);
        }
      }

      if (payload.status) applyStatus(payload.status);
    });

    source.addEventListener('handover.requested', function (event) {
      var payload = parseEvent(event);
      applyStatus((payload && payload.status) || 'waiting_for_human');
    });

    source.addEventListener('handover.accepted', function () {
      applyStatus('human_active');
    });

    source.addEventListener('conversation.updated', function (event) {
      var payload = parseEvent(event);
      if (payload && payload.status) applyStatus(payload.status);
    });

    source.addEventListener('error', function () {
      if (source.readyState === 2) {
        // Browser gave up; retry with a fresh connection.
        state.eventSource = null;
        setTimeout(connectEvents, 5000);
      } else if (!panel.hidden) {
        status.textContent = 'Reconnecting…';
      }
    });

    source.addEventListener('open', function () {
      loadHistory(true);
    });
  }

  function parseEvent(event) {
    try {
      return JSON.parse(event.data);
    } catch (error) {
      return null;
    }
  }

  function loadHistory(silent) {
    if (!state.conversationId) return Promise.resolve();

    return fetch(
      apiBase +
        '/api/widget/history?key=' +
        encodeURIComponent(widgetKey) +
        '&conversationId=' +
        encodeURIComponent(state.conversationId) +
        '&visitorId=' +
        encodeURIComponent(visitorId())
    )
      .then(function (response) {
        if (!response.ok) {
          if (response.status === 404) {
            clearConversation();
            return null;
          }
          throw new Error('Could not load the conversation.');
        }
        return response.json();
      })
      .then(function (data) {
        if (!data) return;
        applyStatus(data.status);
        if (silent) {
          (data.messages || []).forEach(function (message) {
            if (message.role === 'visitor') addMessage('visitor', message.content, message.id);
            else if (message.role === 'human') addMessage('human', message.content, message.id);
            else if (message.role === 'assistant') {
              if (state.renderedIds[message.id]) return;
              var group = addAssistantMessage();
              group.bubble.classList.remove('typing');
              group.bubble.textContent = message.content;
              if (message.citations && message.citations.length) {
                renderSources(group.sourcesEl, message.citations);
              }
            }
          });
        }
      })
      .catch(function () {
        if (!silent) status.textContent = 'Offline';
      });
  }

  function retryableError(message) {
    var error = new Error(message);
    error.retryable = true;
    return error;
  }

  function handleBlock(block, ui, turn) {
    var eventName = 'message';
    var dataLines = [];

    block.split(/\r?\n/).forEach(function (line) {
      if (line.indexOf('event:') === 0) eventName = line.slice(6).trim();
      else if (line.indexOf('data:') === 0) dataLines.push(line.slice(5).trim());
    });

    if (!dataLines.length) return;

    var payload;
    try {
      payload = JSON.parse(dataLines.join('\n'));
    } catch (error) {
      return;
    }

    if (eventName === 'meta' && payload.conversationId) {
      saveConversation(payload.conversationId);
      connectEvents();
    } else if (eventName === 'mode') {
      applyStatus(payload.status || (payload.mode === 'human' ? 'waiting_for_human' : 'ai_active'));
      turn.mode = payload.mode;
    } else if (eventName === 'handover') {
      applyStatus(payload.status || 'waiting_for_human');
      turn.handoverRequested = true;
      // Keep the assistant's fallback explanation; only remove an empty
      // placeholder bubble when no text was streamed.
      if (!turn.received) removePending(ui);
    } else if (eventName === 'token' && typeof payload.text === 'string') {
      if (!ui) ui = createUiIfNeeded(turn);
      if (!turn.received) {
        ui.bubble.textContent = '';
        ui.bubble.classList.remove('typing');
        turn.received = true;
      }
      ui.bubble.textContent += payload.text;
      turn.text += payload.text;
      scrollToBottom();
    } else if (eventName === 'sources') {
      if (!ui && Array.isArray(payload.sources) && payload.sources.length) {
        ui = createUiIfNeeded(turn);
      }
      turn.sources = Array.isArray(payload.sources) ? payload.sources : [];
      if (ui) renderSources(ui.sourcesEl, turn.sources);
      scrollToBottom();
    } else if (eventName === 'noanswer') {
      turn.noAnswer = payload.message || 'I could not answer that from the knowledge base.';
      // The server can reject an off-script answer after tokens were sent
      // (for example when a model starts quoting raw context). Replace the
      // streamed text so the visitor never keeps the rejected answer.
      if (ui && turn.received && typeof payload.message === 'string') {
        ui.bubble.textContent = payload.message;
        turn.text = payload.message;
        scrollToBottom();
      }
    } else if (eventName === 'done') {
      turn.done = true;
      if (payload.answered === true && payload.mode) applyStatus('ai_active');
    } else if (eventName === 'error') {
      var eventError = new Error(payload.error || 'Something went wrong.');
      eventError.retryable = false;
      throw eventError;
    }
  }

  function createUiIfNeeded(turn) {
    if (turn.ui) return turn.ui;
    turn.ui = addAssistantMessage();
    return turn.ui;
  }

  function removePending(ui) {
    if (ui && ui.group && ui.group.parentNode) ui.group.parentNode.removeChild(ui.group);
  }

  function consumeStream(response, turn) {
    if (!response.body) throw retryableError('No response stream received.');

    var reader = response.body.getReader();
    var decoder = new TextDecoder();
    var buffer = '';

    function pump() {
      return reader.read().then(function (result) {
        if (result.done) {
          if (buffer.trim()) handleBlock(buffer.trim(), turn.ui, turn);
          return;
        }

        buffer += decoder.decode(result.value, { stream: true });
        var boundary;
        while ((boundary = buffer.match(/\r?\n\r?\n/))) {
          var block = buffer.slice(0, boundary.index);
          buffer = buffer.slice(boundary.index + boundary[0].length);
          handleBlock(block, turn.ui, turn);
        }

        return pump();
      });
    }

    return pump().catch(function (error) {
      if (error && error.retryable === false) throw error;
      throw retryableError('The connection dropped while receiving the answer. Please try again.');
    });
  }

  function requestStream(text, clientMessageId, turn, allowReset) {
    return fetch(apiBase + '/api/widget/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({
        widgetKey: widgetKey,
        message: text,
        conversationId: state.conversationId,
        visitorId: visitorId(),
        clientMessageId: clientMessageId,
      }),
    })
      .catch(function () {
        throw retryableError('Could not reach the assistant. Check your connection and try again.');
      })
      .then(function (response) {
        if (response.ok) return consumeStream(response, turn);

        return response
          .json()
          .catch(function () {
            return null;
          })
          .then(function (detail) {
            if (response.status === 404 && state.conversationId && allowReset !== false) {
              clearConversation();
              return requestStream(text, clientMessageId, turn, false);
            }

            var error = new Error((detail && detail.error) || 'Request failed (' + response.status + ').');
            error.retryable = response.status >= 500;
            throw error;
          });
      });
  }

  function showFailure(turn, text, clientMessageId, error) {
    removePending(turn.ui);
    turn.ui = null;

    var failure = addAssistantMessage();
    failure.bubble.classList.remove('typing');
    failure.bubble.classList.remove('assistant');
    failure.bubble.classList.add('error');
    failure.bubble.textContent = error.message || 'Unable to reach the assistant.';

    var retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'retry';
    retry.textContent = 'Try again';
    retry.addEventListener('click', function () {
      if (state.busy) return;
      failure.group.remove();
      sendMessage(text, { retry: true, clientMessageId: clientMessageId });
    });
    failure.group.appendChild(retry);

    setBusy(false);
    input.focus();
  }

  function sendMessage(text, options) {
    if (state.busy) return;
    options = options || {};

    var clientMessageId = options.clientMessageId || randomId();
    state.sentClientIds[clientMessageId] = true;

    if (!options.retry) addMessage('visitor', text);

    var turn = {
      mode: state.mode,
      text: '',
      sources: [],
      noAnswer: null,
      received: false,
      handoverRequested: false,
      done: false,
      ui: null,
    };

    setBusy(true);
    turn.ui = addAssistantMessage();

    function attempt(autoRetriesLeft) {
      return requestStream(text, clientMessageId, turn).then(function () {
        if (turn.mode === 'human' && !turn.text) {
          // Never leave the turn empty: the visitor must always see who replies.
          if (!turn.ui) turn.ui = addAssistantMessage();
          turn.ui.bubble.classList.remove('typing');
          turn.text =
            'A teammate has been notified and will reply here shortly.';
          turn.ui.bubble.textContent = turn.text;
          setBusy(false);
          updateHumanUi();
          input.focus();
          return;
        }

        if (turn.ui) {
          turn.ui.bubble.classList.remove('typing');

          if (turn.noAnswer) {
            turn.ui.bubble.textContent = turn.noAnswer;
            turn.ui.bubble.classList.remove('assistant');
            turn.ui.bubble.classList.add('error');
            renderSources(turn.ui.sourcesEl, []);
            setBusy(false);
            input.focus();
            return;
          }

          if (!turn.text && !turn.handoverRequested) {
            throw retryableError('No response received. Please try again.');
          }
        }

        setBusy(false);
        updateHumanUi();
        input.focus();
      }).catch(function (error) {
        var canAutoRetry =
          error && error.retryable !== false && !turn.received && autoRetriesLeft > 0;

        if (canAutoRetry) {
          if (turn.ui) turn.ui.bubble.textContent = '...';
          return new Promise(function (resolve) {
            setTimeout(resolve, 800);
          }).then(function () {
            return attempt(autoRetriesLeft - 1);
          });
        }

        showFailure(turn, text, clientMessageId, error || new Error('Unable to reach the assistant.'));
      });
    }

    attempt(1);
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (state.busy) return;

    var text = input.value.trim();
    if (!text) return;

    input.value = '';
    sendMessage(text);
  });

  handoverButton.addEventListener('click', function () {
    if (state.busy) return;
    handoverButton.disabled = true;

    var payload = {
      widgetKey: widgetKey,
      conversationId: state.conversationId,
      visitorId: visitorId(),
    };

    fetch(apiBase + '/api/widget/handover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then(function (response) {
        return response
          .json()
          .catch(function () {
            return null;
          })
          .then(function (detail) {
            if (!response.ok) {
              throw new Error((detail && detail.error) || 'Could not request a human agent.');
            }
            return detail;
          });
      })
      .then(function (detail) {
        if (detail.conversationId) saveConversation(detail.conversationId);
        applyStatus(detail.status || 'waiting_for_human');
        connectEvents();
        if (!panel.hidden) {
          addMessage(
            'assistant',
            state.status === 'human_active'
              ? 'A team member has joined this conversation.'
              : 'Thanks — I have asked a member of the team to join this chat. You can keep typing here.'
          );
        }
      })
      .catch(function (error) {
        addMessage('error', error.message || 'Could not request a human agent.');
      })
      .then(function () {
        handoverButton.disabled = false;
      });
  });

  var configLoaded = fetch(apiBase + '/api/widget/config?key=' + encodeURIComponent(widgetKey))
    .then(function (response) {
      if (!response.ok) throw new Error('Chat is unavailable right now.');
      return response.json();
    })
    .then(function (config) {
      var displayName = config.displayName || config.businessName;
      if (displayName) {
        title.textContent = displayName;
        launcher.setAttribute('aria-label', 'Chat with ' + displayName);
        panel.setAttribute('aria-label', 'Customer support chat with ' + displayName);
      }

      var color = config.primaryColor || (config.appearance && config.appearance.primaryColor);
      if (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) {
        host.style.setProperty('--anx-primary', color);
      }

      var position = config.launcherPosition || (config.appearance && config.appearance.launcherPosition);
      if (position === 'bottom-left') {
        launcher.classList.add('is-left');
        panel.classList.add('is-left');
      }

      state.handoverEnabled = config.handoverEnabled !== false;
      updateHumanUi();

      if (config.greeting) {
        addMessage('assistant', config.greeting);
      }
    })
    .catch(function (error) {
      status.textContent = 'Offline';
      addMessage('error', error.message || 'Chat is unavailable right now.');
    });

  configLoaded.then(function () {
    if (state.conversationId) {
      loadHistory(false).then(function () {
        connectEvents();
      });
    }
  });
})();
