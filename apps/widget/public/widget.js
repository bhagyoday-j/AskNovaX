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
    '* { box-sizing: border-box; }',
    '.launcher {',
    '  position: fixed; right: 20px; bottom: 20px; z-index: 2147483000;',
    '  width: 56px; height: 56px; border-radius: 50%; border: 0; cursor: pointer;',
    '  background: var(--anx-primary, #4f46e5); color: #fff;',
    '  display: grid; place-items: center; box-shadow: 0 10px 25px rgba(0,0,0,.25);',
    '}',
    '.launcher:hover { filter: brightness(1.05); }',
    '.launcher:focus-visible, .panel button:focus-visible, .panel input:focus-visible {',
    '  outline: 2px solid #111827; outline-offset: 2px;',
    '}',
    '.panel {',
    '  position: fixed; right: 20px; bottom: 88px; z-index: 2147483001;',
    '  width: 360px; max-width: calc(100vw - 32px); height: 520px; max-height: calc(100vh - 120px);',
    '  display: flex; flex-direction: column; overflow: hidden;',
    '  border-radius: 16px; background: #fff; border: 1px solid #e5e7eb;',
    '  box-shadow: 0 24px 60px rgba(15,23,42,.28);',
    '  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;',
    '}',
    '.panel[hidden] { display: none; }',
    '.header { display: flex; align-items: center; justify-content: space-between;',
    '  padding: 14px 16px; background: var(--anx-primary, #4f46e5); color: #fff; }',
    '.header strong { display: block; font-size: 15px; font-weight: 600; }',
    '.status { font-size: 12px; opacity: .85; }',
    '.close { background: transparent; border: 0; color: #fff; font-size: 22px;',
    '  line-height: 1; cursor: pointer; padding: 0 4px; }',
    '.messages { flex: 1; overflow-y: auto; padding: 14px; background: #f8fafc;',
    '  display: flex; flex-direction: column; gap: 10px; }',
    '.msg { max-width: 85%; padding: 10px 13px; border-radius: 14px; font-size: 14px;',
    '  line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; }',
    '.msg.visitor { align-self: flex-end; background: var(--anx-primary, #4f46e5); color: #fff;',
    '  border-bottom-right-radius: 4px; }',
    '.msg.assistant { align-self: flex-start; background: #fff; color: #111827;',
    '  border: 1px solid #e5e7eb; border-bottom-left-radius: 4px; }',
    '.msg.error { align-self: flex-start; background: #fef2f2; color: #991b1b;',
    '  border: 1px solid #fecaca; font-size: 13px; }',
    '.typing { color: #6b7280; }',
    '.form { display: flex; gap: 8px; padding: 10px; border-top: 1px solid #e5e7eb; background: #fff; }',
    '.form input { flex: 1; min-width: 0; padding: 10px 12px; font-size: 14px;',
    '  border: 1px solid #d1d5db; border-radius: 10px; color: #111827; background: #fff; }',
    '.form button { border: 0; border-radius: 10px; padding: 0 16px; cursor: pointer;',
    '  background: var(--anx-primary, #4f46e5); color: #fff; font-size: 14px; font-weight: 600; }',
    '.form button:disabled { opacity: .55; cursor: not-allowed; }',
    '.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;',
    '  overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }',
    '@media (max-width: 480px) {',
    '  .panel { right: 12px; left: 12px; bottom: 80px; width: auto; max-width: none; height: 70vh; }',
    '  .launcher { right: 16px; bottom: 16px; }',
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
    '    <div><strong id="title">Assistant</strong><span class="status" id="status">Online</span></div>',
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

  function addMessage(role, text) {
    var element = document.createElement('div');
    element.className = 'msg ' + role;
    element.textContent = text;
    messages.appendChild(element);
    messages.scrollTop = messages.scrollHeight;
    return element;
  }

  function setOpen(open) {
    panel.hidden = !open;
    launcher.setAttribute('aria-expanded', String(open));
    if (open) {
      input.focus();
      messages.scrollTop = messages.scrollHeight;
    }
  }

  launcher.addEventListener('click', function () {
    setOpen(panel.hidden);
  });
  closeButton.addEventListener('click', function () {
    setOpen(false);
    launcher.focus();
  });

  function setBusy(value) {
    busy = value;
    sendButton.disabled = value;
    input.disabled = value;
    status.textContent = value ? 'Typing...' : 'Online';
  }

  function consumeStream(response, bubble) {
    if (!response.body) throw new Error('No stream received.');

    var reader = response.body.getReader();
    var decoder = new TextDecoder();
    var buffer = '';
    var received = false;

    function handleBlock(block) {
      var eventName = 'message';
      var dataLines = [];

      block.split('\n').forEach(function (line) {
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
        if (!received) {
          bubble.textContent = '';
          received = true;
        }
        bubble.textContent += payload.text;
        messages.scrollTop = messages.scrollHeight;
      } else if (eventName === 'error') {
        bubble.classList.remove('assistant');
        bubble.classList.add('error');
        bubble.textContent = payload.error || 'Something went wrong.';
      }
    }

    function pump() {
      return reader.read().then(function (result) {
        if (result.done) {
          if (buffer.trim()) handleBlock(buffer.trim());
          return received;
        }

        buffer += decoder.decode(result.value, { stream: true });
        var boundary;
        while ((boundary = buffer.indexOf('\n\n')) !== -1) {
          var block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          handleBlock(block);
        }
        return pump();
      });
    }

    return pump().then(function () {
      return received;
    });
  }

  async function requestStream(text, bubble) {
    var response = await fetch(apiBase + '/api/widget/messages', {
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
    });

    if (!response.ok) {
      var detail = null;
      try {
        detail = await response.json();
      } catch (error) {
        detail = null;
      }

      if (response.status === 404 && conversationId) {
        conversationId = null;
        try {
          localStorage.removeItem('asknovax:conversation:' + widgetKey);
        } catch (error) {
          /* ignore */
        }
        return requestStream(text, bubble);
      }

      throw new Error(
        (detail && detail.error) || 'Request failed (' + response.status + ').'
      );
    }

    return consumeStream(response, bubble);
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (busy) return;

    var text = input.value.trim();
    if (!text) return;

    addMessage('visitor', text);
    input.value = '';
    setBusy(true);

    var bubble = addMessage('assistant', '');
    bubble.classList.add('typing');
    bubble.textContent = '...';

    requestStream(text, bubble)
      .then(function (received) {
        bubble.classList.remove('typing');
        if (!received) {
          bubble.textContent = 'No response received. Please try again.';
        }
      })
      .catch(function (error) {
        bubble.classList.remove('typing');
        bubble.classList.remove('assistant');
        bubble.classList.add('error');
        bubble.textContent = error.message || 'Unable to reach the assistant.';
      })
      .finally(function () {
        setBusy(false);
        input.focus();
      });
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
