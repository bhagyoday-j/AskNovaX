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
    '  background: var(--anx-primary, #4f46e5); color: #fff;',
    '  display: grid; place-items: center; box-shadow: 0 10px 25px rgba(0,0,0,.25);',
    '  transition: filter .15s ease, transform .15s ease;',
    '}',
    '.launcher:hover { filter: brightness(1.06); }',
    '.launcher:active { transform: scale(.97); }',
    '.launcher:focus-visible, .panel button:focus-visible, .panel input:focus-visible,',
    '.panel summary:focus-visible { outline: 2px solid #111827; outline-offset: 2px; }',
    '.panel {',
    '  all: initial;',
    '  position: fixed; right: 20px; bottom: 88px; z-index: 2147483001;',
    '  width: 380px; max-width: calc(100vw - 32px); height: 540px; max-height: calc(100dvh - 120px);',
    '  display: flex; flex-direction: column; overflow: hidden;',
    '  border-radius: 16px; background: #fff; border: 1px solid #e5e7eb;',
    '  box-shadow: 0 24px 60px rgba(15,23,42,.28); color-scheme: light;',
    '  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;',
    '  font-size: 14px; line-height: 1.45; color: #111827; text-align: left;',
    '}',
    '.panel[hidden] { display: none; }',
    '.header { display: flex; align-items: center; justify-content: space-between;',
    '  gap: 8px; padding: 14px 16px; background: var(--anx-primary, #4f46e5); color: #fff; flex: none; }',
    '.header strong { display: block; font-size: 15px; font-weight: 600; line-height: 1.3; }',
    '.status { font-size: 12px; opacity: .88; }',
    '.close { background: transparent; border: 0; color: #fff; font-size: 24px;',
    '  line-height: 1; cursor: pointer; padding: 2px 6px; min-width: 36px; min-height: 36px; border-radius: 8px; }',
    '.close:hover { background: rgba(255,255,255,.15); }',
    '.messages { flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: 14px;',
    '  background: #f8fafc; display: flex; flex-direction: column; gap: 10px; }',
    '.msg { max-width: 85%; padding: 10px 13px; border-radius: 14px; font-size: 14px;',
    '  line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; }',
    '.msg.visitor { align-self: flex-end; background: var(--anx-primary, #4f46e5); color: #fff;',
    '  border-bottom-right-radius: 4px; }',
    '.msg.assistant { align-self: flex-start; background: #fff; color: #111827;',
    '  border: 1px solid #e5e7eb; border-bottom-left-radius: 4px; }',
    '.msg.error { align-self: flex-start; background: #fef2f2; color: #991b1b;',
    '  border: 1px solid #fecaca; font-size: 13px; }',
    '.typing { color: #6b7280; }',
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
    '  color: #111827; border-radius: 8px; padding: 6px 12px; font: inherit; font-size: 13px;',
    '  font-weight: 600; cursor: pointer; min-height: 36px; }',
    '.retry:hover { background: #f3f4f6; }',
    '.form { display: flex; gap: 8px; padding: 10px; border-top: 1px solid #e5e7eb;',
    '  background: #fff; flex: none; padding-bottom: calc(10px + env(safe-area-inset-bottom, 0px)); }',
    '.form input { flex: 1; min-width: 0; padding: 10px 12px; font: inherit; font-size: 16px;',
    '  border: 1px solid #d1d5db; border-radius: 10px; color: #111827; background: #fff; }',
    '.form input::placeholder { color: #9ca3af; }',
    '.form button { border: 0; border-radius: 10px; padding: 0 16px; cursor: pointer;',
    '  background: var(--anx-primary, #4f46e5); color: #fff; font: inherit; font-size: 14px;',
    '  font-weight: 600; min-height: 44px; }',
    '.form button:disabled { opacity: .55; cursor: not-allowed; }',
    '.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;',
    '  overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }',
    '@media (max-width: 480px) {',
    '  .panel { right: 0; left: 0; bottom: 0; width: 100%; max-width: none;',
    '    height: 100dvh; max-height: none; border-radius: 0; border: 0; }',
    '  .launcher { right: 16px; bottom: calc(16px + env(safe-area-inset-bottom, 0px));',
    '    width: 60px; height: 60px; }',
    '  .messages { padding: 12px; }',
    '  .msg { max-width: 92%; font-size: 15px; }',
    '  .assistant-group { max-width: 96%; }',
    '  .close { min-width: 44px; min-height: 44px; }',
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
    '</button>',
    '<section class="panel" id="panel" role="dialog" aria-label="Customer support chat" hidden>',
    '  <header class="header">',
    '    <div><strong id="title">Assistant</strong><span class="status" id="status" aria-live="polite">Online</span></div>',
    '    <button class="close" id="close" type="button" aria-label="Close chat">&times;</button>',
    '  </header>',
    '  <div class="messages" id="messages" role="log" aria-live="polite" aria-relevant="additions text"></div>',
    '  <form class="form" id="form">',
    '    <label class="sr-only" for="input">Your message</label>',
    '    <input id="input" type="text" autocomplete="off" maxlength="2000" placeholder="Type your message..." />',
    '    <button id="send" type="submit">Send</button>',
    '  </form>',
    '</section>',
  ].join('\n');

  var launcher = shadow.getElementById('launcher');
  var panel = shadow.getElementById('panel');
  var closeButton = shadow.getElementById('close');
  var title = shadow.getElementById('title');
  var status = shadow.getElementById('status');
  var messages = shadow.getElementById('messages');
  var form = shadow.getElementById('form');
  var input = shadow.getElementById('input');
  var sendButton = shadow.getElementById('send');

  var conversationId = null;
  var busy = false;

  try {
    conversationId = localStorage.getItem('asknovax:conversation:' + widgetKey);
  } catch (error) {
    conversationId = null;
  }

  function visitorId() {
    try {
      var stored = localStorage.getItem('asknovax:visitor');
      if (stored) return stored;
      var created = 'visitor_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      localStorage.setItem('asknovax:visitor', created);
      return created;
    } catch (error) {
      return 'visitor_' + Date.now().toString(36);
    }
  }

  function saveConversation(id) {
    conversationId = id;
    try {
      localStorage.setItem('asknovax:conversation:' + widgetKey, id);
    } catch (error) {
      /* storage may be unavailable */
    }
  }

  function clearConversation() {
    conversationId = null;
    try {
      localStorage.removeItem('asknovax:conversation:' + widgetKey);
    } catch (error) {
      /* ignore */
    }
  }

  function scrollToBottom() {
    messages.scrollTop = messages.scrollHeight;
  }

  function addMessage(role, text) {
    var element = document.createElement('div');
    element.className = 'msg ' + role;
    element.textContent = text;
    messages.appendChild(element);
    scrollToBottom();
    return element;
  }

  function addAssistantMessage() {
    var group = document.createElement('div');
    group.className = 'assistant-group';

    var bubble = document.createElement('div');
    bubble.className = 'msg assistant';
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
    busy = value;
    sendButton.disabled = value;
    input.disabled = value;
    status.textContent = value ? 'Typing...' : 'Online';
  }

  function retryableError(message) {
    var error = new Error(message);
    error.retryable = true;
    return error;
  }

  function handleBlock(block, ui, state) {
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
    } else if (eventName === 'token' && typeof payload.text === 'string') {
      if (!state.received) {
        ui.bubble.textContent = '';
        ui.bubble.classList.remove('typing');
        state.received = true;
      }
      ui.bubble.textContent += payload.text;
      state.text += payload.text;
      scrollToBottom();
    } else if (eventName === 'sources') {
      state.sources = Array.isArray(payload.sources) ? payload.sources : [];
      renderSources(ui.sourcesEl, state.sources);
      scrollToBottom();
    } else if (eventName === 'noanswer') {
      state.noAnswer = payload.message || state.noAnswer;
    } else if (eventName === 'error') {
      var eventError = new Error(payload.error || 'Something went wrong.');
      eventError.retryable = false;
      throw eventError;
    }
  }

  function consumeStream(response, ui, state) {
    if (!response.body) throw retryableError('No response stream received.');

    var reader = response.body.getReader();
    var decoder = new TextDecoder();
    var buffer = '';

    function pump() {
      return reader.read().then(function (result) {
        if (result.done) {
          if (buffer.trim()) handleBlock(buffer.trim(), ui, state);
          return;
        }

        buffer += decoder.decode(result.value, { stream: true });
        var boundary;
        while ((boundary = buffer.match(/\r?\n\r?\n/))) {
          var block = buffer.slice(0, boundary.index);
          buffer = buffer.slice(boundary.index + boundary[0].length);
          handleBlock(block, ui, state);
        }

        return pump();
      });
    }

    return pump().catch(function (error) {
      if (error && error.retryable === false) throw error;
      throw retryableError('The connection dropped while receiving the answer. Please try again.');
    });
  }

  function requestStream(text, ui, state, allowReset) {
    return fetch(apiBase + '/api/widget/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({
        widgetKey: widgetKey,
        message: text,
        conversationId: conversationId,
        visitorId: visitorId(),
      }),
    })
      .catch(function () {
        throw retryableError('Could not reach the assistant. Check your connection and try again.');
      })
      .then(function (response) {
        if (response.ok) return consumeStream(response, ui, state);

        return response
          .json()
          .catch(function () {
            return null;
          })
          .then(function (detail) {
            if (response.status === 404 && conversationId && allowReset !== false) {
              clearConversation();
              return requestStream(text, ui, state, false);
            }

            var error = new Error(
              (detail && detail.error) || 'Request failed (' + response.status + ').'
            );
            error.retryable = response.status >= 500;
            throw error;
          });
      });
  }

  function showFailure(ui, text, error) {
    ui.bubble.classList.remove('typing');
    ui.bubble.classList.remove('assistant');
    ui.bubble.classList.add('error');
    ui.bubble.textContent = error.message || 'Unable to reach the assistant.';
    renderSources(ui.sourcesEl, []);
    ui.sourcesEl.hidden = true;

    var retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'retry';
    retry.textContent = 'Try again';
    retry.addEventListener('click', function () {
      if (busy) return;
      ui.group.remove();
      sendMessage(text, { retry: true });
    });
    ui.group.appendChild(retry);

    setBusy(false);
    input.focus();
  }

  function sendMessage(text, options) {
    if (busy) return;
    options = options || {};

    if (!options.retry) addMessage('visitor', text);

    setBusy(true);
    var ui = addAssistantMessage();
    ui.bubble.classList.add('typing');

    var state = { received: false, text: '', sources: [], noAnswer: null };

    function attempt(autoRetriesLeft) {
      return requestStream(text, ui, state).then(function () {
        ui.bubble.classList.remove('typing');

        if (state.noAnswer) {
          ui.bubble.textContent = state.noAnswer;
          ui.bubble.classList.remove('assistant');
          ui.bubble.classList.add('error');
          renderSources(ui.sourcesEl, []);
          setBusy(false);
          input.focus();
          return;
        }

        if (!state.text) {
          throw retryableError('No response received. Please try again.');
        }

        setBusy(false);
        input.focus();
      }).catch(function (error) {
        var canAutoRetry =
          error &&
          error.retryable !== false &&
          !state.received &&
          autoRetriesLeft > 0;

        if (canAutoRetry) {
          ui.bubble.textContent = '...';
          return new Promise(function (resolve) {
            setTimeout(resolve, 800);
          }).then(function () {
            return attempt(autoRetriesLeft - 1);
          });
        }

        showFailure(ui, text, error || new Error('Unable to reach the assistant.'));
      });
    }

    attempt(1);
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (busy) return;

    var text = input.value.trim();
    if (!text) return;

    input.value = '';
    sendMessage(text);
  });

  fetch(apiBase + '/api/widget/config?key=' + encodeURIComponent(widgetKey))
    .then(function (response) {
      if (!response.ok) throw new Error('Chat is unavailable right now.');
      return response.json();
    })
    .then(function (config) {
      if (config.businessName) {
        title.textContent = config.businessName;
        launcher.setAttribute('aria-label', 'Chat with ' + config.businessName);
        panel.setAttribute('aria-label', 'Customer support chat with ' + config.businessName);
      }

      var color = config.appearance && config.appearance.primaryColor;
      if (typeof color === 'string' && /^#[0-9a-f]{3,8}$/i.test(color)) {
        host.style.setProperty('--anx-primary', color);
      }

      if (config.greeting) {
        addMessage('assistant', config.greeting);
      }
    })
    .catch(function (error) {
      status.textContent = 'Offline';
      addMessage('error', error.message || 'Chat is unavailable right now.');
    });
})();
