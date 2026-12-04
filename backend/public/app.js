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
  }
}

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
    tbody.innerHTML = '<tr><td colspan="7" style="color:var(--text-muted);text-align:center;">Chưa có sản phẩm nào.</td></tr>';
    return;
  }

  tbody.innerHTML = products
    .map(
      (p) => `
      <tr>
        <td class="num"><strong>${escapeHtml(p.sku)}</strong></td>
        <td>
          ${escapeHtml(p.name)}
          ${p.category ? `<div class="sub-cell">${escapeHtml(p.category)}</div>` : ''}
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

Promise.all([refreshStats(), loadOrders(), loadProducts(), loadConfig()]);
