const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  return res.json();
}

// Navigation
document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    btn.classList.add('active');
    const target = $(`view-${btn.dataset.view}`);
    if (target) target.classList.add('active');
  });
});

async function refreshStats() {
  const data = await api('/api/health');
  if (data.ok) {
    $('statProducts').textContent = data.productsCount ?? 0;
    $('statOrders').textContent = data.ordersCount ?? 0;
    if ($('statReplies')) $('statReplies').textContent = data.replyLogsCount ?? 0;
  }
}

$('importTiktokBtn')?.addEventListener('click', () => {
  $('tiktokXlsxInput')?.click();
});

$('tiktokXlsxInput')?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const statusEl = $('importTiktokStatus');
  statusEl.textContent = 'Đang import...';
  try {
    const ab = await file.arrayBuffer();
    const bytes = new Uint8Array(ab);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    const fileBase64 = btoa(binary);
    const res = await api('/api/products/import-tiktok', {
      method: 'POST',
      body: JSON.stringify({ fileBase64 }),
    });
    if (!res.ok) throw new Error(res.error || 'Import thất bại');
    statusEl.textContent = `Đã import ${res.importedCount} SP (${res.skuRowsCount} SKU)`;
    await Promise.all([loadProducts(), refreshStats()]);
  } catch (err) {
    statusEl.textContent = `Lỗi: ${err.message}`;
  } finally {
    e.target.value = '';
  }
});

// ORDERS
async function loadOrders() {
  const q = $('orderSearch').value.trim();
  const channel = $('orderChannelFilter').value;
  const status = $('orderStatusFilter').value;
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (channel) params.set('channel', channel);
  if (status) params.set('status', status);

  const data = await api(`/api/orders?${params.toString()}`);
  const tbody = $('ordersTbody');
  const orders = data.orders || [];

  if (orders.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" style="color:var(--text-muted);text-align:center;">Chưa có đơn hàng nào.</td></tr>';
    return;
  }

  const statuses = ['Chờ xử lý', 'Đã lên đơn J&T', 'Đang giao', 'Hoàn tất', 'Đã hủy'];
  tbody.innerHTML = orders
    .map((o) => {
      const chClass = o.channel === 'Meta' ? 'tag-meta' : 'tag-tiktok';
      const opts = statuses
        .map((s) => `<option value="${s}" ${o.status === s ? 'selected' : ''}>${s}</option>`)
        .join('');
      return `
        <tr>
          <td class="num">${escapeHtml(o.created_at)}</td>
          <td>
            <span class="tag ${chClass}">${escapeHtml(o.channel)}</span>
            <div class="sub-cell">${escapeHtml(o.order_type)}</div>
          </td>
          <td>
            <strong>${escapeHtml(o.customer_name || 'Khách')}</strong>
            <div class="sub-cell num">${escapeHtml(o.phone)}</div>
            ${o.platform_order_id ? `<div class="sub-cell num">#${escapeHtml(o.platform_order_id)}</div>` : ''}
          </td>
          <td>${escapeHtml(o.address)}</td>
          <td>
            <div>${escapeHtml(o.item_spec)}</div>
            ${o.note ? `<div class="sub-cell">${escapeHtml(o.note)}</div>` : ''}
          </td>
          <td>
            <input type="text" class="jt-input" data-id="${o.id}" value="${escapeHtml(o.jt_tracking_id || '')}" placeholder="Mã J&T" style="width:120px;" />
          </td>
          <td>
            <select class="status-select" data-id="${o.id}">${opts}</select>
          </td>
          <td>
            <button type="button" class="btn btn-secondary btn-sm del-order-btn" data-id="${o.id}">Xóa</button>
          </td>
        </tr>
      `;
    })
    .join('');

  tbody.querySelectorAll('.status-select').forEach((sel) => {
    sel.addEventListener('change', async () => {
      await api(`/api/orders/${sel.dataset.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: sel.value }),
      });
    });
  });

  tbody.querySelectorAll('.jt-input').forEach((inp) => {
    inp.addEventListener('change', async () => {
      await api(`/api/orders/${inp.dataset.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ jt_tracking_id: inp.value.trim() }),
      });
    });
  });

  tbody.querySelectorAll('.del-order-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api(`/api/orders/${btn.dataset.id}`, { method: 'DELETE' });
      await Promise.all([loadOrders(), refreshStats()]);
    });
  });
}

$('toggleNewOrderBtn').addEventListener('click', () => {
  const f = $('newOrderForm');
  f.style.display = f.style.display === 'none' ? 'grid' : 'none';
});
$('cancelNewOrderBtn').addEventListener('click', () => {
  $('newOrderForm').style.display = 'none';
});

$('newOrderForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  await api('/api/orders/check-and-create', {
    method: 'POST',
    body: JSON.stringify({
      customerName: $('ordName').value.trim(),
      phone: $('ordPhone').value.trim(),
      channel: $('ordChannel').value,
      orderType: $('ordType').value,
      address: $('ordAddress').value.trim(),
      itemSpec: $('ordItemSpec').value.trim(),
      allowDuplicate: true,
    }),
  });
  $('newOrderForm').reset();
  $('newOrderForm').style.display = 'none';
  await Promise.all([loadOrders(), refreshStats()]);
});

$('orderSearch').addEventListener('input', loadOrders);
$('orderChannelFilter').addEventListener('change', loadOrders);
$('orderStatusFilter').addEventListener('change', loadOrders);

// PRODUCTS
async function loadProducts() {
  const q = $('productSearch').value.trim();
  const data = await api(`/api/products${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  const tbody = $('productsTbody');
  const products = data.products || [];

  if (products.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" style="color:var(--text-muted);text-align:center;">Chưa có sản phẩm nào.</td></tr>';
    return;
  }

  tbody.innerHTML = products
    .map(
      (p) => `
      <tr>
        <td>
          ${
            p.image_url
              ? `<img src="${escapeHtml(p.image_url)}" alt="" style="width:44px;height:44px;object-fit:cover;border-radius:6px;border:1px solid rgba(255,255,255,0.1);" loading="lazy" />`
              : `<div style="width:44px;height:44px;border-radius:6px;background:rgba(255,255,255,0.05);display:flex;align-items:center;justify-content:center;color:var(--text-muted);font-size:11px;">—</div>`
          }
        </td>
        <td class="num"><strong>${escapeHtml(p.sku)}</strong></td>
        <td>
          ${escapeHtml(p.name)}
          ${p.category ? `<div class="sub-cell">${escapeHtml(p.category)}</div>` : ''}
          ${p.size_chart_url ? `<div><a href="${escapeHtml(p.size_chart_url)}" target="_blank" rel="noopener" style="font-size:11px;color:#60a5fa;">Xem bảng size</a></div>` : ''}
        </td>
        <td>${escapeHtml(p.colors)}</td>
        <td>${escapeHtml(p.sizes)}</td>
        <td class="num-col">${Number(p.price || 0).toLocaleString('vi-VN')}</td>
        <td class="num-col">${Number(p.stock || 0)}</td>
        <td>
          <button type="button" class="btn btn-secondary btn-sm edit-prod-btn" data-id="${p.id}">Sửa</button>
          <button type="button" class="btn btn-secondary btn-sm del-prod-btn" data-id="${p.id}">Xóa</button>
        </td>
      </tr>
    `
    )
    .join('');

  tbody.querySelectorAll('.edit-prod-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = products.find((item) => item.id === Number(btn.dataset.id));
      if (!p) return;
      $('prodId').value = p.id;
      $('prodSku').value = p.sku;
      $('prodName').value = p.name;
      $('prodCategory').value = p.category || '';
      $('prodColors').value = p.colors || '';
      $('prodSizes').value = p.sizes || '';
      $('prodPrice').value = p.price || 0;
      $('prodStock').value = p.stock || 0;
      $('cancelProdBtn').style.display = 'inline-block';
    });
  });

  tbody.querySelectorAll('.del-prod-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api(`/api/products/${btn.dataset.id}`, { method: 'DELETE' });
      await Promise.all([loadProducts(), refreshStats()]);
    });
  });
}

$('productForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('prodId').value;
  const payload = {
    sku: $('prodSku').value.trim(),
    name: $('prodName').value.trim(),
    category: $('prodCategory').value.trim(),
    colors: $('prodColors').value.trim(),
    sizes: $('prodSizes').value.trim(),
    price: Number($('prodPrice').value) || 0,
    stock: Number($('prodStock').value) || 0,
  };
  if (id) {
    await api(`/api/products/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  } else {
    await api('/api/products', { method: 'POST', body: JSON.stringify(payload) });
  }
  $('prodId').value = '';
  $('productForm').reset();
  $('cancelProdBtn').style.display = 'none';
  await Promise.all([loadProducts(), refreshStats()]);
});

$('cancelProdBtn').addEventListener('click', () => {
  $('prodId').value = '';
  $('productForm').reset();
  $('cancelProdBtn').style.display = 'none';
});
$('productSearch').addEventListener('input', loadProducts);

// CONNECT CONFIG
async function loadConfig() {
  $('cfgBackendUrl').value = window.location.origin;
  const data = await api('/api/config');
  if (data.ok && data.config) {
    $('cfgApiKey').value = data.config.apiKey || '';
  }
}

$('copyUrlBtn').addEventListener('click', async () => {
  await navigator.clipboard.writeText($('cfgBackendUrl').value);
  $('cfgStatus').textContent = 'Đã sao chép Backend URL.';
});

$('saveApiKeyBtn').addEventListener('click', async () => {
  const apiKey = $('cfgApiKey').value.trim();
  await api('/api/config', { method: 'PUT', body: JSON.stringify({ apiKey }) });
  $('cfgStatus').textContent = 'Đã cập nhật API Key.';
});

// REPLIES LOG
async function loadReplyLogs() {
  const q = $('replySearch')?.value.trim() || '';
  const channel = $('replyChannelFilter')?.value || '';
  const type = $('replyTypeFilter')?.value || '';
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (channel) params.set('channel', channel);
  if (type) params.set('type', type);

  const data = await api(`/api/reply-logs?${params.toString()}`);
  const tbody = $('repliesTbody');
  if (!tbody) return;

  if ($('replySummaryText') && data.summary) {
    $('replySummaryText').textContent = `TikTok: ${data.summary.tiktokCount} · Meta: ${data.summary.metaCount}`;
  }

  const logs = data.logs || [];
  if (logs.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" style="color:var(--text-muted);text-align:center;">Chưa có lịch sử trả lời nào từ Extension.</td></tr>';
    return;
  }

  const typeLabel = {
    auto_reply: 'Đã gửi Auto',
    copilot_suggest: 'Gợi ý Copilot',
    handoff: 'Chuyển nhân viên',
    error: 'Lỗi',
    skipped: 'Bỏ qua',
  };

  tbody.innerHTML = logs
    .map((l) => {
      const chClass = l.channel === 'Meta' ? 'tag-meta' : 'tag-tiktok';
      return `
        <tr>
          <td class="num">${escapeHtml(l.created_at)}</td>
          <td><span class="tag ${chClass}">${escapeHtml(l.channel)}</span></td>
          <td><strong>${escapeHtml(l.customer_name || 'Khách')}</strong></td>
          <td>
            <span class="tag">${escapeHtml(typeLabel[l.reply_type] || l.reply_type)}</span>
            ${l.source ? `<div class="sub-cell">${escapeHtml(l.source)}</div>` : ''}
          </td>
          <td>${escapeHtml(l.customer_message || '—')}</td>
          <td>
            ${l.reply_text ? `<div>${escapeHtml(l.reply_text)}</div>` : ''}
            ${l.reason ? `<div class="sub-cell" style="color:#fda4af;">${escapeHtml(l.reason)}</div>` : ''}
          </td>
        </tr>
      `;
    })
    .join('');
}

$('replySearch')?.addEventListener('input', loadReplyLogs);
$('replyChannelFilter')?.addEventListener('change', loadReplyLogs);
$('replyTypeFilter')?.addEventListener('change', loadReplyLogs);
$('refreshRepliesBtn')?.addEventListener('click', () => Promise.all([loadReplyLogs(), refreshStats()]));

Promise.all([refreshStats(), loadOrders(), loadReplyLogs(), loadProducts(), loadConfig()]);
