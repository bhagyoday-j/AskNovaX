(function () {
  var script = document.currentScript;
  if (!script) return;

  var widgetKey = script.getAttribute('data-widget-key');
  if (!widgetKey) {
    console.warn('[AskNovaX] Missing data-widget-key on the loader script.');
    return;
  }

  if (document.querySelector('script[data-asknovax-widget]')) return;

  var base = script.getAttribute('data-api-base');
  if (!base) {
    try {
      base = new URL(script.src).origin;
    } catch (error) {
      console.warn('[AskNovaX] Could not determine the API origin.');
      return;
    }
  }
  base = base.replace(/\/+$/, '');

  var widget = document.createElement('script');
  widget.src = base + '/widget/widget.js';
  widget.async = true;
  widget.setAttribute('data-widget-key', widgetKey);
  widget.setAttribute('data-api-base', base);
  widget.setAttribute('data-asknovax-widget', 'true');
  (document.head || document.body).appendChild(widget);
})();
