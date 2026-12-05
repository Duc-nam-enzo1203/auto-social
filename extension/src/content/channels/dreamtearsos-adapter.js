(() => {
  if (window.__AUTOSOCIAL_DREAMTEARSOS_READY__) return;
  window.__AUTOSOCIAL_DREAMTEARSOS_READY__ = true;

  function parseVnd(str) {
    const digits = String(str || '').replace(/\D/g, '');
    return digits ? Number(digits) : null;
  }

  function scrapeFromExactDom() {
    const cards = document.querySelectorAll('.sp-luoi .sp-the, .sp-the');
    if (!cards || cards.length === 0) return [];

    const items = [];
    const seenCodes = new Set();

    for (const card of cards) {
      const code = (card.querySelector('.sp-ma')?.textContent || '').trim().toUpperCase();
      if (!code || seenCodes.has(code)) continue;
      seenCodes.add(code);

      const category = (card.querySelector('.sp-mo')?.textContent || '').trim();
      const colors = Array.from(card.querySelectorAll('.sp-mau2 i'))
        .map((el) => (el.textContent || '').trim())
        .filter(Boolean);
      const sizes = Array.from(card.querySelectorAll('.sp-size2 i.on'))
        .map((el) => (el.textContent || '').trim())
        .filter(Boolean);

      let tiktokPrice = null;
      let wholesalePrice = null;
      let externalPrice = null;

      for (const span of card.querySelectorAll('.sp-gia > span')) {
        const label = (span.querySelector('small')?.textContent || '').trim().toLowerCase();
        const valText = (span.querySelector('b')?.textContent || '').trim();
        const price = parseVnd(valText);
        if (label.includes('tiktok')) tiktokPrice = price;
        else if (label.includes('buôn') || label.includes('buon')) wholesalePrice = price;
        else if (label.includes('đơn ngoài') || label.includes('don ngoai')) externalPrice = price;
      }

      const stock = parseVnd(card.querySelector('.sp-chan b')?.textContent || '');
      const imageUrl = card.querySelector('.sp-anh img')?.getAttribute('src') || card.querySelector('img')?.src || '';

      items.push({
        code,
        category,
        colors,
        sizes,
        tiktokPrice,
        wholesalePrice,
        externalPrice,
        stock,
        imageUrl,
      });
    }

    return items;
  }

  function scrapeDreamTearsOsCards() {
    const exact = scrapeFromExactDom();
    if (exact.length > 0) return exact;

    // Generic fallback if DOM class names change
    const cards = new Set();
    for (const el of document.querySelectorAll('div, article, li')) {
      const txt = el.innerText || '';
      if (
        txt.length > 30 &&
        txt.length < 900 &&
        /Bán đơn ngoài/i.test(txt) &&
        /TikTok Shop/i.test(txt) &&
        /Tồn\s+[\d.,]+/i.test(txt) &&
        el.querySelector('img')
      ) {
        if ((txt.match(/Bán đơn ngoài/gi) || []).length === 1) cards.add(el);
      }
    }

    const items = [];
    const seenCodes = new Set();
    for (const card of cards) {
      const lines = (card.innerText || '').split('\n').map((l) => l.trim()).filter(Boolean);
      const codeLine = lines.find((l) => /^[A-Z]{1,6}\d{1,4}[A-Z0-9\-]*$/i.test(l));
      if (!codeLine) continue;
      const code = codeLine.toUpperCase();
      if (seenCodes.has(code)) continue;
      seenCodes.add(code);

      const fullText = lines.join('\n');
      items.push({
        code,
        category: '',
        colors: [],
        sizes: [],
        tiktokPrice: parseVnd(fullText.match(/TikTok Shop\s*\n\s*([\d.,]+)\s*VND/i)?.[1]),
        wholesalePrice: parseVnd(fullText.match(/Bán buôn[\s\S]{0,40}?([\d.,]+)\s*VND/i)?.[1]),
        externalPrice: parseVnd(fullText.match(/Bán đơn ngoài[\s\S]{0,40}?([\d.,]+)\s*VND/i)?.[1]),
        stock: parseVnd(fullText.match(/Tồn\s+([\d.,]+)/i)?.[1]),
        imageUrl: card.querySelector('img')?.src || '',
      });
    }
    return items;
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'SCRAPE_DREAMTEARSOS_PRODUCTS') {
      try {
        const items = scrapeDreamTearsOsCards();
        sendResponse({ ok: true, items });
      } catch (err) {
        sendResponse({ ok: false, error: String(err?.message || err), items: [] });
      }
      return true;
    }
    return false;
  });
})();
