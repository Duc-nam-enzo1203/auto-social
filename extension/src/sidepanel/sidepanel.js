import {
  GEMINI_MODELS,
  STORAGE_KEYS,
} from '../shared/constants.js';
import { testSheetConnection } from '../shared/sheet-client.js';
import { parseManualOrderIds } from '../shared/review-client.js';
import { syncAllFromDashboard, syncExternalPricesToBackend, testBackendConnection } from '../shared/backend-client.js';
import {
  getSettings,
  saveSettings,
  getLogs,
  clearLogs,
  getHandoffs,
  resolveHandoff,
  getCustomSelectors,
  saveCustomSelectors,
  getLearnedExamples,
  saveLearnedExamples,
  clearLearnedExamples,
  getCopilotStats,
  getSyncMeta,
  applyDashboardSync,
} from '../shared/storage.js';
import { parseKnowledgeDocument } from '../shared/local-kb.js';

const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab || null;
}

function activateTab(tabName) {
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tabName));
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
  const target = $(`tab-${tabName}`);
  if (target) target.classList.add('active');

  if (tabName === 'fanpage') {
    document.body.dataset.channel = 'facebook';
    if ($('activeChannelLabel')) $('activeChannelLabel').textContent = 'Fanpage — Meta Business Suite';
  } else if (tabName === 'tiktok') {
    document.body.dataset.channel = 'tiktok';
    if ($('activeChannelLabel')) $('activeChannelLabel').textContent = 'TikTok Shop Seller Center';
  } else {
    if ($('activeChannelLabel')) $('activeChannelLabel').textContent = 'Cài đặt chung cho Shop';
  }
}

// Tab switching (TikTok | Fanpage | Settings)
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    activateTab(btn.dataset.tab);
  });
});

async function loadSettingsUI() {
  const s = await getSettings();
  $('enabledToggle').checked = Boolean(s.enabled);
  const tikMode = s.tiktokMode || s.mode || 'copilot';
  const metaMode = s.metaMode || s.mode || 'copilot';
  const tikRadio = document.querySelector(`input[name="tiktokMode"][value="${tikMode}"]`);
  if (tikRadio) tikRadio.checked = true;
  const metaRadio = document.querySelector(`input[name="metaMode"][value="${metaMode}"]`);
  if (metaRadio) metaRadio.checked = true;
  $('autoScanUnread').checked = Boolean(s.autoScanUnread);
  $('onlyReplyUnreplied').checked = s.onlyReplyUnreplied !== false;
  $('learnUserStyle').checked = s.learnUserStyle !== false;

  // AI & Shop
  $('useGeminiFallback').checked = Boolean(s.useGeminiFallback);
  $('geminiApiKey').value = s.geminiApiKey || '';

  const modelSelect = $('geminiModel');
  if (modelSelect.options.length === 0) {
    for (const m of GEMINI_MODELS) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.label;
      modelSelect.appendChild(opt);
    }
  }
  const targetModel = s.geminiModel || 'gemini-3.8-flash';
  if (!Array.from(modelSelect.options).some((o) => o.value === targetModel)) {
    const opt = document.createElement('option');
    opt.value = targetModel;
    opt.textContent = targetModel;
    modelSelect.appendChild(opt);
  }
  modelSelect.value = targetModel;

  $('shopName').value = s.shopName || '';
  $('shopPrompt').value = s.shopPrompt || '';
  $('shopFaq').value = s.shopFaq || '';
  $('handoffKeywords').value = (s.handoffKeywords || []).join(', ');
  $('handoffOnMediaOnly').checked = Boolean(s.handoffOnMediaOnly);

  // Timing & Integrations
  $('backendUrl').value = s.backendUrl || '';
  $('backendApiKey').value = s.backendApiKey || '';
  if ($('orderSyncTarget')) $('orderSyncTarget').value = s.orderSyncTarget || 'sheet_first';
  $('googleSheetUrl').value = s.googleSheetUrl || '';
  if ($('reviewSheetUrl')) $('reviewSheetUrl').value = s.reviewSheetUrl || '';
  $('jtCacheMinutes').value = s.jtCacheMinutes ?? 5;
  $('metaConsultationFlow').value = s.metaConsultationFlow || '';
  $('metaProductCatalog').value = s.metaProductCatalog || '';
  $('minDelayMs').value = s.minDelayMs ?? 1800;
  $('maxDelayMs').value = s.maxDelayMs ?? 3800;
  $('scanIntervalMs').value = s.scanIntervalMs ?? 4000;

  const customSel = await getCustomSelectors();
  if (customSel && typeof customSel === 'object') {
    const { meta, ...tiktokSel } = customSel;
    $('customSelectorsJson').value = Object.keys(tiktokSel).length > 0 ? JSON.stringify(tiktokSel, null, 2) : '';
    if ($('customMetaSelectorsJson')) {
      $('customMetaSelectorsJson').value = meta && Object.keys(meta).length > 0 ? JSON.stringify(meta, null, 2) : '';
    }
  } else {
    $('customSelectorsJson').value = '';
    if ($('customMetaSelectorsJson')) $('customMetaSelectorsJson').value = '';
  }

  renderSyncStatus(await getSyncMeta());
}

function renderSyncStatus(meta) {
  const text =
    !meta || !meta.syncedAt
      ? 'Chưa đồng bộ từ Dashboard'
      : `Đã đồng bộ lúc ${formatTime(meta.syncedAt)}: ${meta.productsCount ?? 0} SP · ${meta.rulesCount ?? 0} Rules · ${meta.docsCount ?? 0} Tài liệu`;
  if ($('syncDashboardStatus')) $('syncDashboardStatus').textContent = text;
  if ($('syncSettingsStatus')) $('syncSettingsStatus').textContent = text;
}

$('syncDashboardBtn')?.addEventListener('click', async () => {
  const btn = $('syncDashboardBtn');
  const statusEl = $('syncDashboardStatus');
  const s = await getSettings();
  if (!s.backendUrl) {
    statusEl.textContent = '⚠️ Chưa nhập Backend URL trong tab Settings';
    return;
  }
  btn.disabled = true;
  statusEl.textContent = '⏳ Đang đồng bộ từ Dashboard...';
  try {
    const bundle = await syncAllFromDashboard(s.backendUrl, s.backendApiKey);
    if (!bundle?.ok) {
      statusEl.textContent = `❌ Lỗi: ${bundle?.error || 'Không thể đồng bộ'}`;
      return;
    }
    const meta = await applyDashboardSync(bundle, parseKnowledgeDocument);
    await loadSettingsUI();
    renderSyncStatus(meta);
  } catch (err) {
    statusEl.textContent = `❌ Lỗi: ${err?.message || err}`;
  } finally {
    btn.disabled = false;
  }
});

function isMetaEntry(item) {
  return item?.channel === 'meta' || String(item?.conversationId || '').startsWith('meta_');
}

function renderHandoffList(container, countEl, items) {
  if (countEl) countEl.textContent = String(items.length);
  if (!container) return;

  if (items.length === 0) {
    container.className = 'list-box empty-state';
    container.textContent = 'Không có cảnh báo nào.';
    return;
  }

  container.className = 'list-box';
  container.innerHTML = items
    .map(
      (h) => `
    <div class="list-item is-handoff">
      <div class="item-top">
        <strong>${escapeHtml(h.customerName)}</strong>
        <span class="item-meta">${formatTime(h.timestamp)}</span>
      </div>
      <div class="item-body">
        <div><span class="badge badge-red">${escapeHtml(h.reason)}</span></div>
        <div style="margin-top:4px;color:#cbd5e1;">"${escapeHtml(h.lastMessage)}"</div>
      </div>
      <div class="btn-row" style="margin-top:6px;">
        <button class="btn btn-secondary btn-sm resolve-handoff-btn" data-id="${escapeHtml(h.conversationId)}">Đánh dấu đã xử lý</button>
      </div>
    </div>`
    )
    .join('');

  container.querySelectorAll('.resolve-handoff-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await resolveHandoff(btn.dataset.id);
      await chrome.runtime.sendMessage({ type: 'REFRESH_BADGE' });
      await renderHandoffs();
    });
  });
}

async function renderHandoffs() {
  const handoffs = await getHandoffs();
  const tiktokHandoffs = handoffs.filter((h) => !isMetaEntry(h));
  const metaHandoffs = handoffs.filter((h) => isMetaEntry(h));
  renderHandoffList($('handoffList'), $('handoffCount'), tiktokHandoffs);
  renderHandoffList($('metaHandoffList'), $('metaHandoffCount'), metaHandoffs);
}

function renderLogList(container, items) {
  if (!container) return;

  if (items.length === 0) {
    container.className = 'list-box empty-state';
    container.textContent = 'Chưa có hoạt động nào.';
    return;
  }

  container.className = 'list-box';
  container.innerHTML = items
    .slice(0, 40)
    .map((log) => {
      const isHandoff = log.type === 'handoff' || log.type === 'error';
      const isReply = log.type === 'auto_reply' || log.type === 'copilot_suggest';
      const cls = isHandoff ? 'is-handoff' : isReply ? 'is-reply' : '';
      const badgeLabel =
        log.type === 'auto_reply'
          ? `Đã gửi (${log.source || 'Auto'})`
          : log.type === 'copilot_suggest'
            ? `Gợi ý Copilot (${log.source || ''})`
            : log.type === 'handoff'
              ? 'Chuyển nhân viên'
              : log.type === 'error'
                ? 'Lỗi'
                : 'Bỏ qua';

      return `
      <div class="list-item ${cls}">
        <div class="item-top">
          <strong>${escapeHtml(log.customerName || 'Khách')}</strong>
          <span class="badge ${isReply ? 'badge-green' : isHandoff ? 'badge-red' : ''}">${escapeHtml(badgeLabel)}</span>
        </div>
        <div class="item-meta">${formatTime(log.timestamp)}</div>
        ${log.customerMessage ? `<div class="item-body" style="color:#94a3b8;">Khách: ${escapeHtml(log.customerMessage)}</div>` : ''}
        ${log.replyText ? `<div class="item-body" style="margin-top:3px;">Shop: ${escapeHtml(log.replyText)}</div>` : ''}
        ${log.reason ? `<div class="item-body" style="margin-top:3px;color:#fda4af;">${escapeHtml(log.reason)}</div>` : ''}
      </div>`;
    })
    .join('');
}

async function renderLogs() {
  const logs = await getLogs();
  const tiktokLogs = logs.filter((l) => !isMetaEntry(l));
  const metaLogs = logs.filter((l) => isMetaEntry(l));
  renderLogList($('logsList'), tiktokLogs);
  renderLogList($('metaLogsList'), metaLogs);
}

// Event bindings
$('enabledToggle').addEventListener('change', async (e) => {
  await saveSettings({ enabled: e.target.checked });
});

document.querySelectorAll('input[name="tiktokMode"]').forEach((radio) => {
  radio.addEventListener('change', async (e) => {
    if (e.target.checked) {
      await saveSettings({ tiktokMode: e.target.value, mode: e.target.value });
    }
  });
});

document.querySelectorAll('input[name="metaMode"]').forEach((radio) => {
  radio.addEventListener('change', async (e) => {
    if (e.target.checked) {
      await saveSettings({ metaMode: e.target.value });
    }
  });
});

$('autoScanUnread').addEventListener('change', async (e) => {
  await saveSettings({ autoScanUnread: e.target.checked });
});

$('onlyReplyUnreplied').addEventListener('change', async (e) => {
  await saveSettings({ onlyReplyUnreplied: e.target.checked });
});

$('learnUserStyle').addEventListener('change', async (e) => {
  await saveSettings({ learnUserStyle: e.target.checked });
});

$('clearLearnedBtn').addEventListener('click', async () => {
  await clearLearnedExamples();
  await renderLearnedCount();
});

async function triggerScanOnActiveTab(hintEl, pageName) {
  const tab = await getActiveTab();
  if (!tab?.id) {
    hintEl.textContent = 'Không tìm thấy tab đang mở.';
    return;
  }
  hintEl.textContent = 'Đang quét...';
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'SCAN_NOW' });
    hintEl.textContent = 'Đã quét xong.';
  } catch (err) {
    hintEl.textContent = `Chưa kết nối được với tab (${err.message}). Hãy bấm F5 tải lại trang ${pageName} rồi thử lại!`;
  }
}

$('scanNowBtn').addEventListener('click', () => {
  triggerScanOnActiveTab($('statusHint'), 'TikTok Shop Seller Center');
});

$('createStarredActiveBtn')?.addEventListener('click', async () => {
  const statusEl = $('starredOrderStatus');
  const tab = await getActiveTab();
  if (!tab?.id) {
    statusEl.textContent = '⚠️ Hãy mở tab TikTok Shop Seller Center trước.';
    return;
  }
  statusEl.textContent = '⏳ Đang lấy chi tiết đơn & lên đơn...';
  try {
    const res = await chrome.tabs.sendMessage(tab.id, { type: 'CREATE_ORDER_ACTIVE_STARRED' });
    if (res?.ok && res.created) {
      statusEl.textContent = `✅ Đã lên đơn: ${res.orderRow?.customerName || ''} · ${res.orderRow?.itemSpec || ''}`;
    } else if (res?.ok && res.duplicate) {
      statusEl.textContent = `ℹ️ Đơn của ${res.orderRow?.customerName || 'khách'} đã tồn tại (bỏ qua trùng).`;
    } else {
      statusEl.textContent = `⚠️ ${res?.reason || res?.error || 'Không thể lên đơn.'}`;
    }
  } catch {
    statusEl.textContent = '⚠️ Hãy mở & F5 lại tab TikTok Shop Seller Center trước.';
  }
});

$('batchCreateStarredBtn')?.addEventListener('click', async () => {
  const statusEl = $('starredOrderStatus');
  const btn = $('batchCreateStarredBtn');
  const tab = await getActiveTab();
  if (!tab?.id) {
    statusEl.textContent = '⚠️ Hãy mở tab TikTok Shop Seller Center trước.';
    return;
  }
  btn.disabled = true;
  statusEl.textContent = '⏳ Đang quét các hội thoại gắn sao...';
  try {
    const res = await chrome.tabs.sendMessage(tab.id, { type: 'BATCH_CREATE_STARRED_ORDERS' });
    if (res?.ok) {
      const reasonNote =
        Array.isArray(res.reasons) && res.reasons.length > 0 ? ` (${res.reasons.join(' | ')})` : '';
      statusEl.textContent = `✅ Xong ${res.total} hội thoại: +${res.created} đơn mới · ${res.duplicate} trùng · ${res.skipped} bỏ qua${reasonNote}`;
    } else {
      statusEl.textContent = `⚠️ ${res?.error || 'Không quét được hội thoại gắn sao.'}`;
    }
  } catch {
    statusEl.textContent = '⚠️ Hãy mở & F5 lại tab TikTok Shop Seller Center trước.';
  } finally {
    btn.disabled = false;
  }
});

$('scanNowMetaBtn')?.addEventListener('click', () => {
  triggerScanOnActiveTab($('metaScanStatusHint'), 'Meta Business Suite');
});

$('clearLogsBtn').addEventListener('click', async () => {
  await clearLogs('tiktok');
  await renderLogs();
});

$('clearMetaLogsBtn')?.addEventListener('click', async () => {
  await clearLogs('meta');
  await renderLogs();
});

// AI & Shop settings
$('toggleKeyBtn').addEventListener('click', () => {
  const input = $('geminiApiKey');
  const isPass = input.type === 'password';
  input.type = isPass ? 'text' : 'password';
  $('toggleKeyBtn').textContent = isPass ? 'Ẩn' : 'Hiện';
});

$('testGeminiBtn').addEventListener('click', async () => {
  const apiKey = $('geminiApiKey').value.trim();
  const model = $('geminiModel').value;
  $('geminiTestResult').textContent = 'Đang kiểm tra...';
  const res = await chrome.runtime.sendMessage({
    type: 'TEST_GEMINI',
    payload: { apiKey, model },
  });
  if (res?.ok) {
    if (Array.isArray(res.availableModels) && res.availableModels.length > 0) {
      const modelSelect = $('geminiModel');
      modelSelect.innerHTML = '';
      for (const m of res.availableModels) {
        const opt = document.createElement('option');
        opt.value = m.id;
        opt.textContent = m.label || m.id;
        modelSelect.appendChild(opt);
      }
      modelSelect.value = res.model;
      await saveSettings({ geminiModel: res.model, geminiApiKey: apiKey });
    }
    $('geminiTestResult').textContent = `✅ Kết nối thành công (${res.model})`;
  } else {
    $('geminiTestResult').textContent = `❌ ${res?.error || 'Lỗi không xác định'}`;
  }
});

$('saveAiSettingsBtn').addEventListener('click', async () => {
  const handoffKeywords = $('handoffKeywords')
    .value.split(',')
    .map((k) => k.trim())
    .filter(Boolean);

  await saveSettings({
    useGeminiFallback: $('useGeminiFallback').checked,
    geminiApiKey: $('geminiApiKey').value.trim(),
    geminiModel: $('geminiModel').value,
    shopName: $('shopName').value.trim(),
    shopPrompt: $('shopPrompt').value,
    shopFaq: $('shopFaq').value,
    handoffKeywords,
    handoffOnMediaOnly: $('handoffOnMediaOnly').checked,
  });
  $('aiSaveStatus').textContent = '✅ Đã lưu cấu hình AI & Shop!';
  setTimeout(() => ($('aiSaveStatus').textContent = ''), 3000);
});

// Advanced Backend, Sheet, Meta, timing & selectors
$('saveBackendBtn').addEventListener('click', async () => {
  const backendUrl = $('backendUrl').value.trim();
  const backendApiKey = $('backendApiKey').value.trim();
  await saveSettings({ backendUrl, backendApiKey });
  const statusEl = $('backendSaveStatus');
  if (!backendUrl) {
    statusEl.textContent = 'Đã lưu (chưa cấu hình URL Backend).';
    return;
  }
  statusEl.textContent = 'Đang kiểm tra kết nối Backend...';
  const res = await testBackendConnection(backendUrl, backendApiKey);
  statusEl.textContent = res.ok
    ? `Kết nối thành công (${res.productsCount} SP, ${res.ordersCount} đơn).`
    : `Lỗi: ${res.error}`;
});

$('scrapeDreamTearsOsBtn')?.addEventListener('click', async () => {
  const statusEl = $('scrapeDreamTearsOsStatus');
  const s = await getSettings();
  if (!s.backendUrl) {
    statusEl.textContent = '⚠️ Chưa nhập Backend URL ở trên.';
    return;
  }
  statusEl.textContent = '⏳ Đang quét tab dreamtearsos.com...';
  try {
    const tabs = await chrome.tabs.query({ url: 'https://dreamtearsos.com/*' });
    const targetTab = tabs[0];
    if (!targetTab?.id) {
      statusEl.textContent = '⚠️ Hãy mở trang https://dreamtearsos.com (tab Quản lý kho) rồi bấm lại.';
      return;
    }
    const scraped = await chrome.tabs.sendMessage(targetTab.id, { type: 'SCRAPE_DREAMTEARSOS_PRODUCTS' });
    if (!scraped?.ok || !Array.isArray(scraped.items) || scraped.items.length === 0) {
      statusEl.textContent = '⚠️ Không đọc được sản phẩm nào (hãy chuyển tới tab Quản lý kho và cuộn/chọn Tất cả).';
      return;
    }
    statusEl.textContent = `⏳ Đang đẩy ${scraped.items.length} SP lên Dashboard...`;
    const syncRes = await syncExternalPricesToBackend(s.backendUrl, s.backendApiKey, scraped.items);
    if (!syncRes?.ok) {
      statusEl.textContent = `❌ Lỗi: ${syncRes?.error || 'Không lưu được'}`;
      return;
    }
    const bundle = await syncAllFromDashboard(s.backendUrl, s.backendApiKey);
    if (bundle?.ok) {
      const meta = await applyDashboardSync(bundle, parseKnowledgeDocument);
      renderSyncStatus(meta);
    }
    statusEl.textContent = `✅ Đã cập nhật ${syncRes.updated} SP, thêm mới ${syncRes.created} SP từ DreamTearsOS!`;
  } catch (err) {
    statusEl.textContent = `❌ Hãy F5 trang dreamtearsos.com rồi thử lại (${err?.message || err})`;
  }
});

$('orderSyncTarget')?.addEventListener('change', async () => {
  const orderSyncTarget = $('orderSyncTarget').value || 'sheet_first';
  await saveSettings({ orderSyncTarget });
  const statusEl = $('sheetSaveStatus');
  if (statusEl) {
    statusEl.textContent =
      orderSyncTarget === 'sheet_first'
        ? '✅ Đã chọn: Lên Google Sheet trước.'
        : '✅ Đã chọn: Lên thẳng Dashboard.';
  }
});

$('saveSheetBtn').addEventListener('click', async () => {
  const googleSheetUrl = $('googleSheetUrl').value.trim();
  const jtCacheMinutes = Math.max(1, Math.min(60, Number($('jtCacheMinutes').value) || 5));
  const orderSyncTarget = $('orderSyncTarget')?.value || 'sheet_first';
  await saveSettings({ googleSheetUrl, jtCacheMinutes, orderSyncTarget });
  const statusEl = $('sheetSaveStatus');
  if (!googleSheetUrl) {
    statusEl.textContent = '✅ Đã lưu (chưa cấu hình URL Sheet).';
    return;
  }
  statusEl.textContent = '⏳ Đang kiểm tra kết nối Google Sheet...';
  const res = await testSheetConnection(googleSheetUrl);
  statusEl.textContent = res.ok
    ? `✅ Kết nối thành công (${res.sheetName || 'Sheet'}, ${res.rows ?? 0} dòng)!`
    : `❌ Lỗi: ${res.error}`;
});

$('saveMetaConfigBtn').addEventListener('click', async () => {
  await saveSettings({
    metaConsultationFlow: $('metaConsultationFlow').value,
    metaProductCatalog: $('metaProductCatalog').value,
  });
  $('metaSaveStatus').textContent = '✅ Đã lưu quy trình & sản phẩm Meta!';
  setTimeout(() => ($('metaSaveStatus').textContent = ''), 3000);
});

$('saveTimingBtn').addEventListener('click', async () => {
  await saveSettings({
    minDelayMs: Math.max(500, Number($('minDelayMs').value) || 1800),
    maxDelayMs: Math.max(500, Number($('maxDelayMs').value) || 3800),
    scanIntervalMs: Math.max(2000, Number($('scanIntervalMs').value) || 4000),
  });
});

async function runSelectorDiagnostics(box, pageLabel) {
  box.classList.add('visible');
  const tab = await getActiveTab();
  if (!tab?.id) {
    box.textContent = 'Không tìm thấy tab đang mở.';
    return;
  }
  try {
    const res = await chrome.tabs.sendMessage(tab.id, { type: 'DIAGNOSE_SELECTORS' });
    if (!res?.ok) throw new Error('Failed');
    box.innerHTML = Object.entries(res.report)
      .map(
        ([k, info]) => `
        <div class="diag-row">
          <span>${escapeHtml(k)}</span>
          <span class="${info.matched ? 'diag-ok' : 'diag-fail'}">
            ${info.matched ? `OK (${info.count})` : 'Không thấy'}
          </span>
        </div>`
      )
      .join('');
  } catch (err) {
    box.textContent = `Chưa kết nối được với trang (${err.message}). Nếu bạn vừa Reload extension hoặc mới mở trang, hãy bấm F5 tải lại trang ${pageLabel} rồi kiểm tra lại.`;
  }
}

function renderDiagnosticSection(title, report) {
  const rows = Object.entries(report)
    .map(
      ([k, info]) => `
      <div class="diag-row">
        <span>${escapeHtml(k)}</span>
        <span class="${info.matched ? 'diag-ok' : 'diag-fail'}">
          ${info.matched ? `OK (${info.count})` : 'Không thấy'}
        </span>
      </div>`
    )
    .join('');
  return `<div style="margin-bottom:8px;">
    <div style="font-weight:600;font-size:11px;margin-bottom:4px;opacity:0.9;">${escapeHtml(title)}</div>
    ${rows}
  </div>`;
}

async function sendMessageWithAutoInject(tabId, message, filesToInject) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch (err) {
    if (chrome.scripting?.executeScript && Array.isArray(filesToInject) && filesToInject.length > 0) {
      await chrome.scripting.executeScript({ target: { tabId }, files: filesToInject });
      await new Promise((r) => setTimeout(r, 300));
      return await chrome.tabs.sendMessage(tabId, message);
    }
    throw err;
  }
}

async function runAllTikTokDiagnostics(box) {
  box.classList.add('visible');
  box.textContent = '⏳ Đang kiểm tra tất cả Selector TikTok trên các tab đang mở...';

  const tiktokTabs = await chrome.tabs.query({
    url: ['https://seller-vn.tiktok.com/*', 'https://seller.tiktok.com/*', 'https://*.tiktokglobalshop.com/*'],
  });

  if (tiktokTabs.length === 0) {
    box.textContent = 'Chưa mở tab TikTok Shop Seller Center nào. Hãy mở trang Chat / Đơn hàng rồi bấm kiểm tra lại.';
    return;
  }

  const chatTab =
    tiktokTabs.find((t) => t.active && /\/chat/i.test(t.url || '')) ||
    tiktokTabs.find((t) => /\/chat/i.test(t.url || '')) ||
    tiktokTabs.find((t) => !/\/order/i.test(t.url || ''));
  const orderDetailTab =
    tiktokTabs.find((t) => t.active && /\/order\/detail/i.test(t.url || '')) ||
    tiktokTabs.find((t) => /\/order\/detail/i.test(t.url || ''));
  const orderListTab =
    tiktokTabs.find((t) => t.active && /\/order(?:\?|$)/i.test(t.url || '')) ||
    tiktokTabs.find((t) => /\/order(?:\?|$)/i.test(t.url || ''));

  const sections = [];

  if (chatTab?.id) {
    try {
      const res = await sendMessageWithAutoInject(chatTab.id, { type: 'DIAGNOSE_SELECTORS' }, [
        'src/content/selectors.js',
        'src/content/channels/tiktok-adapter.js',
        'src/content/content.js',
      ]);
      if (res?.ok && res.report) {
        sections.push(renderDiagnosticSection('1. Trang Chat TikTok', res.report));
      }
    } catch {
      sections.push(
        `<div class="diag-row"><span>1. Trang Chat TikTok</span><span class="diag-fail">Cần F5 tải lại tab Chat</span></div>`
      );
    }
  } else {
    sections.push(
      `<div class="diag-row"><span>1. Trang Chat TikTok</span><span class="diag-fail">Chưa mở tab Chat</span></div>`
    );
  }

  if (orderDetailTab?.id) {
    try {
      const res = await sendMessageWithAutoInject(orderDetailTab.id, { type: 'TIKTOK_DIAGNOSE_ORDER_DETAIL' }, [
        'src/content/channels/tiktok-order-adapter.js',
      ]);
      if (res?.ok && res.report) {
        sections.push(renderDiagnosticSection('2. Trang Chi tiết đơn hàng', res.report));
      }
    } catch {
      sections.push(
        `<div class="diag-row"><span>2. Trang Chi tiết đơn hàng</span><span class="diag-fail">Cần F5 tải lại tab Chi tiết đơn</span></div>`
      );
    }
  } else {
    sections.push(
      `<div class="diag-row"><span>2. Trang Chi tiết đơn hàng</span><span class="diag-fail">Chưa mở tab Chi tiết đơn</span></div>`
    );
  }

  if (orderListTab?.id) {
    try {
      const res = await sendMessageWithAutoInject(orderListTab.id, { type: 'DIAGNOSE_SELECTORS' }, [
        'src/content/selectors.js',
        'src/content/channels/tiktok-adapter.js',
        'src/content/content.js',
      ]);
      if (res?.ok && res.report) {
        const orderKeys = Object.fromEntries(
          Object.entries(res.report).filter(([k]) => k.startsWith('orderList'))
        );
        if (Object.keys(orderKeys).length > 0) {
          sections.push(renderDiagnosticSection('3. Trang Quản lý đơn hàng', orderKeys));
        }
      }
    } catch {
      sections.push(
        `<div class="diag-row"><span>3. Trang Quản lý đơn hàng</span><span class="diag-fail">Cần F5 tải lại tab Đơn hàng</span></div>`
      );
    }
  } else {
    sections.push(
      `<div class="diag-row"><span>3. Trang Quản lý đơn hàng</span><span class="diag-fail">Chưa mở tab Quản lý đơn</span></div>`
    );
  }

  box.innerHTML = sections.join('');
}

$('diagnoseBtn').addEventListener('click', () => {
  runAllTikTokDiagnostics($('diagnoseResult'));
});

$('diagnoseMetaBtn')?.addEventListener('click', () => {
  runSelectorDiagnostics($('diagnoseMetaResult'), 'Meta Business Suite');
});

$('saveSelectorsBtn').addEventListener('click', async () => {
  const raw = $('customSelectorsJson').value.trim();
  const existing = (await getCustomSelectors()) || {};
  if (!raw) {
    const next = existing.meta ? { meta: existing.meta } : null;
    await saveCustomSelectors(next);
    return;
  }
  try {
    const parsed = JSON.parse(raw);
    const next = existing.meta ? { ...parsed, meta: existing.meta } : parsed;
    await saveCustomSelectors(next);
  } catch (err) {
    alert(`JSON không hợp lệ: ${err.message}`);
  }
});

$('resetSelectorsBtn').addEventListener('click', async () => {
  $('customSelectorsJson').value = '';
  const existing = (await getCustomSelectors()) || {};
  await saveCustomSelectors(existing.meta ? { meta: existing.meta } : null);
});

$('saveMetaSelectorsBtn')?.addEventListener('click', async () => {
  const raw = $('customMetaSelectorsJson').value.trim();
  const existing = (await getCustomSelectors()) || {};
  if (!raw) {
    const { meta: _removed, ...rest } = existing;
    await saveCustomSelectors(Object.keys(rest).length > 0 ? rest : null);
    return;
  }
  try {
    const parsed = JSON.parse(raw);
    await saveCustomSelectors({ ...existing, meta: parsed });
  } catch (err) {
    alert(`JSON không hợp lệ: ${err.message}`);
  }
});

$('resetMetaSelectorsBtn')?.addEventListener('click', async () => {
  $('customMetaSelectorsJson').value = '';
  const existing = (await getCustomSelectors()) || {};
  const { meta: _removed, ...rest } = existing;
  await saveCustomSelectors(Object.keys(rest).length > 0 ? rest : null);
});

async function renderLearnedCount() {
  const examples = await getLearnedExamples();
  const el = $('learnedCount');
  if (el) el.textContent = String(examples.length);
}

async function renderCopilotStats() {
  const el = $('copilotStatsHint');
  if (!el) return;
  const stats = await getCopilotStats();
  const total = stats.accepted + stats.edited;
  if (total === 0 && !stats.reasked) {
    el.textContent = '';
    return;
  }
  const parts = [];
  if (total > 0) {
    const rate = Math.round((stats.accepted / total) * 100);
    parts.push(`Copilot: ${stats.accepted} giữ nguyên / ${stats.edited} sửa (${rate}%)`);
  }
  if (stats.reasked > 0) {
    parts.push(`Khách hỏi lại: ${stats.reasked}`);
  }
  el.textContent = parts.join(' | ');
}

// Live updates when storage changes
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[STORAGE_KEYS.SETTINGS]) loadSettingsUI();
  if (changes[STORAGE_KEYS.HANDOFFS]) renderHandoffs();
  if (changes[STORAGE_KEYS.LOGS]) renderLogs();
  if (changes[STORAGE_KEYS.LEARNED_EXAMPLES]) renderLearnedCount();
  if (changes[STORAGE_KEYS.COPILOT_STATS]) renderCopilotStats();
});

// Test AI Playground
let testAiHistory = [];

function renderTestAiChat() {
  const box = $('testAiChatBox');
  if (!box) return;
  if (testAiHistory.length === 0) {
    box.innerHTML =
      '<div class="empty-state">Nhập tin nhắn khách hàng bên dưới để kiểm tra AI trả lời theo Rules, Tài liệu &amp; Gemini.</div>';
    return;
  }
  box.innerHTML = testAiHistory
    .map((m) => {
      const cls = m.sender === 'customer' ? 'user' : 'bot';
      const imgCount = Array.isArray(m.images) && m.images.length > 0 ? ` · 📷 ${m.images.length} ảnh SP` : '';
      const meta = m.meta ? `<div class="test-msg-meta">${escapeHtml(m.meta)}${escapeHtml(imgCount)}</div>` : '';
      return `<div class="test-msg ${cls}">${escapeHtml(m.text)}${meta}</div>`;
    })
    .join('');
  box.scrollTop = box.scrollHeight;
}

async function sendTestAiMessage() {
  const input = $('testAiInput');
  const btn = $('testAiSendBtn');
  const text = (input?.value || '').trim();
  if (!text) return;

  input.value = '';
  btn.disabled = true;
  testAiHistory.push({ sender: 'customer', text });
  renderTestAiChat();

  try {
    const channel = $('testAiChannel')?.value || 'tiktok';
    const orderContext = $('testAiOrderPreset')?.value || '';
    const productContext = ($('testAiContextInput')?.value || '').trim();

    const response = await chrome.runtime.sendMessage({
      type: 'TEST_CHAT_PIPELINE',
      payload: {
        channel,
        messages: testAiHistory.map((m) => ({ sender: m.sender, text: m.text })),
        lastCustomerMessage: text,
        orderContext,
        productContext,
      },
    });

    const res = response?.result;
    if (!response?.ok || !res) {
      testAiHistory.push({ sender: 'shop', text: `❌ Lỗi: ${response?.error || 'Không nhận được phản hồi'}`, meta: 'Error' });
    } else if (res.action === 'reply') {
      const src = res.logEntry?.source || res.ruleName || res.source || 'AI';
      testAiHistory.push({
        sender: 'shop',
        text: res.replyText,
        meta: `Nguồn: ${src}`,
        images: res.imageUrlsToAttach || [],
      });
    } else if (res.action === 'handoff') {
      testAiHistory.push({
        sender: 'shop',
        text: `⚠️ Chuyển nhân viên (Human Handoff)\nLý do: ${res.reason}`,
        meta: 'Handoff',
      });
    } else {
      testAiHistory.push({
        sender: 'shop',
        text: `⏭️ Bỏ qua (${res.detail || res.reason || 'skip'})`,
        meta: 'Skip',
      });
    }
  } catch (err) {
    testAiHistory.push({ sender: 'shop', text: `❌ Lỗi: ${err?.message || err}`, meta: 'Error' });
  } finally {
    btn.disabled = false;
    renderTestAiChat();
    input?.focus();
  }
}

$('testAiSendBtn')?.addEventListener('click', sendTestAiMessage);
$('testAiInput')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendTestAiMessage();
  }
});
$('testAiResetBtn')?.addEventListener('click', () => {
  testAiHistory = [];
  renderTestAiChat();
});

// ==================== CSKH ĐÁNH GIÁ TIÊU CỰC (SHEET TRANG 3) ====================
let pendingReviewRows = [];
let pendingReviewsFromSheet = false;

function renderPendingReviewsPreview() {
  const box = $('reviewListPreview');
  const runBtn = $('runReviewsBatchBtn');
  if (!box || !runBtn) return;

  runBtn.textContent = `Chạy hỗ trợ (${pendingReviewRows.length})`;
  runBtn.disabled = pendingReviewRows.length === 0;

  if (pendingReviewRows.length === 0) {
    box.innerHTML = '';
    return;
  }

  box.innerHTML = pendingReviewRows
    .slice(0, 20)
    .map((r) => {
      const info = [r.productCode, r.variant, r.stars ? `${r.stars}★` : ''].filter(Boolean).join(' · ');
      const content = r.content ? escapeHtml(r.content.slice(0, 60)) : r.suggestedMessage ? '<em>Dùng mẫu tùy chỉnh</em>' : '<em>Nhập thủ công</em>';
      return `<div style="padding:4px 0;border-bottom:1px solid rgba(255,255,255,0.06);font-size:11px;">
        <strong>#${escapeHtml(r.orderId)}</strong> ${info ? `(${escapeHtml(info)})` : ''}<br/>
        <span style="opacity:0.8;">${content}</span>
      </div>`;
    })
    .join('');
}

$('saveReviewSheetBtn')?.addEventListener('click', async () => {
  const url = ($('reviewSheetUrl')?.value || '').trim();
  await saveSettings({ reviewSheetUrl: url });
  if ($('reviewOutreachStatus')) {
    $('reviewOutreachStatus').textContent = url
      ? '✅ Đã lưu URL Sheet Đánh giá.'
      : 'ℹ️ Đã xóa URL Sheet Đánh giá.';
  }
});

$('fetchReviewsBtn')?.addEventListener('click', async () => {
  const statusEl = $('reviewOutreachStatus');
  const url = ($('reviewSheetUrl')?.value || '').trim();
  if (!url) {
    if (statusEl) statusEl.textContent = '❌ Vui lòng dán Apps Script URL (Sheet Đánh giá) trước, hoặc dùng ô nhập mã thủ công bên dưới.';
    return;
  }
  await saveSettings({ reviewSheetUrl: url });
  if (statusEl) statusEl.textContent = '⏳ Đang tải danh sách đánh giá từ Sheet...';

  const res = await chrome.runtime.sendMessage({ type: 'FETCH_PENDING_REVIEWS', payload: { url } });
  if (!res?.ok) {
    pendingReviewRows = [];
    pendingReviewsFromSheet = false;
    renderPendingReviewsPreview();
    if (statusEl) statusEl.textContent = `❌ ${res?.error || 'Không tải được dữ liệu từ Sheet.'}`;
    return;
  }
  pendingReviewRows = res.reviews || [];
  pendingReviewsFromSheet = true;
  renderPendingReviewsPreview();
  if (statusEl) {
    statusEl.textContent =
      pendingReviewRows.length > 0
        ? `✅ Tìm thấy ${pendingReviewRows.length} đơn chưa xử lý trên tab "${res.sheetName || 'Đánh giá'}".`
        : `✅ Tất cả đơn trên tab "${res.sheetName || 'Đánh giá'}" đều đã xử lý!`;
  }
});

$('loadManualReviewsBtn')?.addEventListener('click', () => {
  const statusEl = $('reviewOutreachStatus');
  const raw = $('manualReviewOrderIds')?.value || '';
  const customMsg = ($('manualReviewMessage')?.value || '').trim();
  const ids = parseManualOrderIds(raw);
  if (ids.length === 0) {
    if (statusEl) statusEl.textContent = '❌ Chưa có mã đơn hợp lệ trong ô nhập thủ công.';
    return;
  }
  pendingReviewRows = ids.map((orderId) => ({
    orderId,
    suggestedMessage: customMsg,
  }));
  pendingReviewsFromSheet = false;
  renderPendingReviewsPreview();
  if (statusEl) {
    statusEl.textContent = `✅ Đã nạp ${ids.length} mã đơn thủ công (không qua Sheet). Bấm "Chạy hỗ trợ (${ids.length})" để bắt đầu.`;
  }
});

$('sendSingleReviewBtn')?.addEventListener('click', async () => {
  const statusEl = $('reviewOutreachStatus');
  const orderId = ($('singleReviewOrderId')?.value || '').replace(/^#/, '').trim();
  if (!orderId) {
    if (statusEl) statusEl.textContent = '❌ Vui lòng nhập mã đơn hàng.';
    return;
  }
  const mode = $('reviewOutreachMode')?.value || 'copilot';
  const customMsg = ($('manualReviewMessage')?.value || '').trim();
  const matched = pendingReviewRows.find((r) => r.orderId === orderId);
  const review = matched || { orderId, suggestedMessage: customMsg };

  const btn = $('sendSingleReviewBtn');
  btn.disabled = true;
  if (statusEl) statusEl.textContent = `⏳ Đang mở đơn #${orderId} → chuyển sang Chat...`;

  try {
    const res = await chrome.runtime.sendMessage({
      type: 'PROCESS_REVIEW_ORDER',
      payload: { review, mode, updateSheet: mode === 'auto' && pendingReviewsFromSheet && Boolean(matched) },
    });
    if (!res?.ok) {
      if (statusEl) statusEl.textContent = `❌ ${res?.error || 'Thất bại.'}`;
    } else if (res.skipped) {
      if (statusEl) statusEl.textContent = `ℹ️ Đơn #${orderId} (${res.customerName || 'Khách'}) đã nhắn trước đó — bỏ qua.`;
    } else if (res.sent) {
      if (statusEl) statusEl.textContent = `✅ Đã gửi tin hỗ trợ cho ${res.customerName || orderId}${res.sheetUpdated ? ' & cập nhật Sheet' : ''}.`;
    } else {
      if (statusEl) statusEl.textContent = `💡 Đã điền tin nhắn vào khung chat cho ${res.customerName || orderId}. Kiểm tra và bấm Gửi!`;
    }
  } finally {
    btn.disabled = false;
  }
});

$('runReviewsBatchBtn')?.addEventListener('click', async () => {
  if (pendingReviewRows.length === 0) return;
  const statusEl = $('reviewOutreachStatus');
  const runBtn = $('runReviewsBatchBtn');
  const stopBtn = $('stopReviewsBatchBtn');
  const mode = $('reviewOutreachMode')?.value || 'copilot';

  runBtn.disabled = true;
  if (stopBtn) stopBtn.style.display = 'inline-block';
  if (statusEl) statusEl.textContent = `⏳ Bắt đầu xử lý ${pendingReviewRows.length} đơn...`;

  try {
    const res = await chrome.runtime.sendMessage({
      type: 'BATCH_PROCESS_REVIEWS',
      payload: { reviews: pendingReviewRows, mode, updateSheet: mode === 'auto' && pendingReviewsFromSheet },
    });
    if (!res?.ok) {
      if (statusEl) statusEl.textContent = `❌ ${res?.error || 'Lỗi chạy hàng loạt.'}`;
    } else {
      const doneText = res.cancelled ? '⏹️ Đã dừng' : '✅ Hoàn tất';
      if (statusEl) {
        statusEl.textContent = `${doneText}: ${res.sent} đã gửi, ${res.filled} đã điền, ${res.skipped} bỏ qua, ${res.failed} lỗi.`;
      }
      if (mode === 'auto') {
        const processedIds = new Set(
          (res.results || []).filter((x) => x.ok && (x.sent || x.skipped)).map((x) => x.orderId)
        );
        pendingReviewRows = pendingReviewRows.filter((r) => !processedIds.has(r.orderId));
        renderPendingReviewsPreview();
      }
    }
  } finally {
    runBtn.disabled = pendingReviewRows.length === 0;
    if (stopBtn) stopBtn.style.display = 'none';
  }
});

$('stopReviewsBatchBtn')?.addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'STOP_BATCH_REVIEWS' }).catch(() => {});
  if ($('reviewOutreachStatus')) $('reviewOutreachStatus').textContent = '⏳ Đang dừng sau đơn hiện tại...';
});

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === 'REVIEW_BATCH_PROGRESS' && $('reviewOutreachStatus')) {
    const { current, total, orderId } = message.payload || {};
    $('reviewOutreachStatus').textContent = `⏳ Đang xử lý ${current}/${total}: đơn #${orderId}...`;
  }
});

// Initial load
(async () => {
  await loadSettingsUI();
  await renderHandoffs();
  await renderLogs();
  await renderLearnedCount();
  await renderCopilotStats();
})();
