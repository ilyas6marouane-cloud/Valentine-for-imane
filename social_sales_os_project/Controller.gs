const Controller = Object.freeze({
  process: function (storeId, msgId, payload, options) {
    void storeId;
    void msgId;
    if (!payload || typeof payload !== 'object') {
      return {
        success: false,
        action: 'OUT_OF_SCOPE',
        product: null,
        confidence: 0,
        retryable: false,
      };
    }

    var settings = options || {};
    return this.analyzePayload(payload, {
      allowGemini: false,
      tenantContext: settings.tenantContext || null,
      convContext:  settings.convContext   || null,
    });
  },

  analyzePayload: function (payload, options) {
    if (!payload || typeof payload !== 'object') {
      return {
        success: false,
        action: 'OUT_OF_SCOPE',
        product: null,
        confidence: 0,
        retryable: false,
      };
    }

    const messageText = extractControllerMessageText_(payload);
    if (!messageText) {
      return {
        success: false,
        action: 'OUT_OF_SCOPE',
        product: null,
        confidence: 0,
        retryable: false,
      };
    }

    var settings = options || {};
    var productMap = settings.productMap || ProductCache.getProducts(settings.tenantContext);
    var analysis = NLPEngine.analyze(messageText, productMap, {
      allowGemini: settings.allowGemini === true,
      convContext:  settings.convContext || null,
    });
    var action = mapIntentToAction_(analysis.intent);

    var isActionable =
      analysis.intent !== 'UNKNOWN' &&
      analysis.intent !== 'OUT_OF_SCOPE' &&
      action !== 'REVIEW_MESSAGE' &&
      action !== 'OUT_OF_SCOPE';

    return {
      success:    isActionable,
      action:     action,
      product:    analysis.product,
      price:      analysis.price || null,
      confidence: analysis.confidence,
      retryable:  false,
    };
  },
});

function extractControllerMessageText_(payload) {
  if (!payload) {
    return '';
  }

  const directMessage = payload.message || payload.text || '';
  if (directMessage) {
    return String(directMessage);
  }

  const entry = payload.entry || [];
  const changes = entry[0] && entry[0].changes ? entry[0].changes : [];
  const value = changes[0] && changes[0].value ? changes[0].value : {};
  const messages = value.messages || [];
  const message = messages[0] || {};

  if (message.text && message.text.body) {
    return String(message.text.body);
  }

  if (message.button && message.button.text) {
    return String(message.button.text);
  }

  if (
    message.interactive &&
    message.interactive.button_reply &&
    message.interactive.button_reply.title
  ) {
    return String(message.interactive.button_reply.title);
  }

  if (
    message.interactive &&
    message.interactive.list_reply &&
    message.interactive.list_reply.title
  ) {
    return String(message.interactive.list_reply.title);
  }

  if (message.caption) {
    return String(message.caption);
  }

  return '';
}

function mapIntentToAction_(intent) {
  switch (intent) {
    case 'GREETING':      return 'RESPOND_GREETING';
    case 'PRICE_INQUIRY': return 'RESPOND_PRICE';
    case 'ORDER_INTENT':  return 'CAPTURE_ORDER';
    case 'QUESTION':      return 'ANSWER_QUESTION';
    case 'CONFIRM':       return 'PROCESS_CONFIRM';
    case 'CANCEL':        return 'PROCESS_CANCEL';
    case 'PROVIDE_INFO':  return 'COLLECT_INFO';
    case 'OUT_OF_SCOPE':  return 'OUT_OF_SCOPE';
    default:              return 'REVIEW_MESSAGE';
  }
}
