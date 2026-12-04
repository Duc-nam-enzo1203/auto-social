/**
 * Content Script Adapter for J&T Express Shop Portal (https://shop.jtexpress.vn/orderTable).
 * Uses the user's active logged-in Chrome session to look up orders by phone or tracking/order ID.
 */
(function () {
  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function isLoginScreen() {
    const url = window.location.href.toLowerCase();
    if (url.includes('/login')) return true;
    const pwdInput = document.querySelector('input[type="password"]');
    const tableEl = document.querySelector('table, .el-table, .ant-table');
    return Boolean(pwdInput && !tableEl);
  }

  function findSearchInput() {
    const candidates = [
      'input[placeholder*="vận đơn" i]',
      'input[placeholder*="điện thoại" i]',
      'input[placeholder*="sđt" i]',
      'input[placeholder*="tìm" i]',
      'input[placeholder*="mã đơn" i]',
      '.el-input__inner',
      '.ant-input',
      'input[type="text"]',
    ];
    for (const sel of candidates) {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null) return el;
    }
    return null;
  }

  function findSearchButton() {
    const buttons = Array.from(document.querySelectorAll('button'));
    return (
      buttons.find((b) => /tìm kiếm|tra cứu|search|lọc/i.test((b.textContent || '').trim())) ||
      document.querySelector('button[type="submit"]')
    );
  }

  function setNativeInputValue(el, value) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) {
      setter.call(el, value);
    } else {
      el.value = value;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function extractOrdersFromTable() {
    const rows = Array.from(
      document.querySelectorAll('.el-table__body tbody tr, .ant-table-tbody tr, table tbody tr')
    );
    const orders = [];
    for (const row of rows) {
      const text = (row.innerText || '').replace(/\s+/g, ' ').trim();
      if (!text || /không có dữ liệu|no data/i.test(text)) continue;

      const trackingMatch = text.match(/\b([A-Z]{0,3}\d{10,16})\b/);
      const phoneMatch = text.match(/(?:\+?84|0)\d{8,10}/);
      const timeMatch = text.match(/\d{2,4}[-/]\d{2}[-/]\d{2,4}(?:\s+\d{2}:\d{2}(?::\d{2})?)?/);
      const statusMatch = text.match(
        /(Đã ký nhận|Đã giao hàng|Giao thành công|Đang giao hàng|Đang phát hàng|Đang trung chuyển|Đang vận chuyển|Chờ lấy hàng|Đã tạo đơn|Hoàn hàng|Trả hàng|Giao thất bại)/i
      );

      orders.push({
        trackingId: trackingMatch ? trackingMatch[1] : '',
        phone: phoneMatch ? phoneMatch[0] : '',
        status: statusMatch ? statusMatch[1] : text.slice(0, 80),
        updatedAt: timeMatch ? timeMatch[0] : '',
        rawText: text.slice(0, 300),
      });
    }
    return orders;
  }

  async function lookupOrderInDom({ phone = '', orderId = '' }) {
    if (isLoginScreen()) {
      return { found: false, authError: true };
    }

    const keyword = String(orderId || phone || '').trim();
    if (!keyword) {
      return { found: false, error: 'missing_lookup_keyword' };
    }

    const input = findSearchInput();
    if (!input) {
      return { found: false, error: 'search_input_not_found' };
    }

    input.focus();
    setNativeInputValue(input, keyword);
    await sleep(150);

    const searchBtn = findSearchButton();
    if (searchBtn) {
      searchBtn.click();
    } else {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    }

    // Wait for table update
    await sleep(1600);
    if (isLoginScreen()) {
      return { found: false, authError: true };
    }

    const orders = extractOrdersFromTable();
    if (orders.length === 0) {
      return { found: false, orderCount: 0 };
    }
    if (orders.length > 1) {
      return {
        found: false,
        ambiguous: true,
        orderCount: orders.length,
        orders: orders.slice(0, 5),
      };
    }

    return {
      found: true,
      orderCount: 1,
      ...orders[0],
    };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'JT_LOOKUP_ORDER') return false;
    lookupOrderInDom(message.query || {})
      .then((result) => sendResponse({ ok: true, result }))
      .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
    return true;
  });
})();
