"use client";

import { useEffect, useRef, useState } from "react";
import {
  Printer,
  RotateCcw,
  Sparkles,
  PackageCheck,
  Truck,
  FileText,
  Info,
} from "lucide-react";
import { generateBarcodeData, generateQRPath } from "./label-generators";
import "./fake-bill.css";

export type OrderItemProp = {
  productName: string;
  quantity: number;
};

export type OrderProp = {
  id: number;
  code: string;
  customerName: string;
  phone: string | null;
  address: string | null;
  orderDate: Date | string;
  total: number;
  items: OrderItemProp[];
};

const STORAGE_KEY = "mau-shipping-label";

const DEFAULTS = {
  tracking: "862656371205",
  topleft: "V",
  topright: "ET",
  cod: "COD",
  sname: "DREAM TEARS",
  sextra: "",
  rname: "Hán Minh Quân",
  rphone: "(+84)08******94",
  raddr: "Hồng Sơn, Tuyên Quang, Việt Nam ,Thôn mãn sơn",
  rward: "Xã Hồng Sơn,",
  rprov: "Tuyên Quang",
  inspect: "ĐƯỢC ĐỒNG KIÊM",
  code1: "100",
  route: "C207G03",
  code2: "008",
  qrtext: "862656371205",
  qrsame: true,
  weight: "0.500 KG",
  orderid: "586859914224043213",
  ordertime: "2026-10-30 00:35",
  eta: "",
  promo: "Nhận ưu đãi đến 40Tr VND khi mở shop mới trên TikTok.\nQuét QR ngay!",
  promolink: "https://m.tiktok.shop/s/ALIfL0VLNKnL",
};

export function FakeBillClient({ recentOrders = [] }: { recentOrders?: OrderProp[] }) {
  const [data, setData] = useState(DEFAULTS);
  const [selectedOrderId, setSelectedOrderId] = useState<string>("");
  const labelRef = useRef<HTMLDivElement>(null);

  // Load from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        setData((prev) => ({ ...prev, ...parsed }));
      }
    } catch {
      // ignore
    }
  }, []);

  // Save to localStorage on change
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // ignore
    }
  }, [data]);

  // Dynamic font fitting logic matching mau-shipping-label.html
  // Handle Ctrl+P shortcut to use isolated iframe print
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "p" || e.key === "P")) {
        e.preventDefault();
        handlePrint();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [data]);

  useEffect(() => {
    if (!labelRef.current) return;
    const root = labelRef.current;

    function fitLine(el: HTMLElement | null) {
      if (!el) return;
      if (!el.dataset.base) el.dataset.base = String(parseFloat(window.getComputedStyle(el).fontSize));
      const base = +(el.dataset.base || '0');
      let s = base;
      el.style.fontSize = base + "px";
      if (!el.style.width) return;
      while (el.scrollWidth > el.clientWidth + 1 && s > base * 0.4) {
        s *= 0.96;
        el.style.fontSize = s + "px";
      }
    }

    function fitBox(el: HTMLElement | null) {
      if (!el) return;
      if (!el.dataset.base) {
        el.dataset.base = String(parseFloat(window.getComputedStyle(el).fontSize));
        el.dataset.lh = String(parseFloat(window.getComputedStyle(el).lineHeight));
      }
      const fs = +(el.dataset.base || '0');
      const lh = +(el.dataset.lh || '0');
      let k = 1;
      el.style.fontSize = fs + "px";
      el.style.lineHeight = lh + "px";
      while (el.scrollHeight > el.clientHeight + 1 && k > 0.45) {
        k *= 0.95;
        el.style.fontSize = fs * k + "px";
        el.style.lineHeight = lh * k + "px";
      }
    }

    const textIds = [
      "o-topright", "o-cod", "o-sname", "o-sextra", "o-rname", "o-rphone",
      "o-rward", "o-rprov", "o-inspect", "o-code1", "o-route", "o-code2",
      "o-weight", "o-orderid", "o-ordertime", "o-eta", "o-num"
    ];

    textIds.forEach((id) => {
      fitLine(root.querySelector<HTMLElement>(`#${id}`));
    });

    fitBox(root.querySelector<HTMLElement>("#o-raddr"));
    fitBox(root.querySelector<HTMLElement>("#o-promo"));

    root.querySelectorAll<HTMLElement>("[data-trk]").forEach((el) => {
      fitLine(el);
    });
  }, [data]);

  const handleChange = (field: keyof typeof DEFAULTS, value: any) => {
    setData((prev) => {
      const next = { ...prev, [field]: value };
      if (field === "tracking" && prev.qrsame) {
        next.qrtext = String(value).trim();
      }
      return next;
    });
  };

  const handleReset = () => {
    setData(DEFAULTS);
    setSelectedOrderId("");
  };

  const handleSelectOrder = (orderIdStr: string) => {
    setSelectedOrderId(orderIdStr);
    if (!orderIdStr) return;
    const order = recentOrders.find((o) => String(o.id) === orderIdStr);
    if (!order) return;

    const dateStr = order.orderDate
      ? new Date(order.orderDate).toISOString().replace("T", " ").substring(0, 16)
      : "";

    setData((prev) => ({
      ...prev,
      tracking: order.code || prev.tracking,
      qrtext: prev.qrsame ? (order.code || prev.tracking) : prev.qrtext,
      rname: order.customerName || prev.rname,
      rphone: order.phone || prev.rphone,
      raddr: order.address || prev.raddr,
      orderid: order.code || String(order.id),
      ordertime: dateStr || prev.ordertime,
    }));
  };

  // High-fidelity Isolated Print Function: Prints ONLY the label without any parent layout interference
  const handlePrint = () => {
    const labelEl = labelRef.current;
    if (!labelEl) return;

    let iframe = document.getElementById("print-iframe-isolated") as HTMLIFrameElement;
    if (!iframe) {
      iframe = document.createElement("iframe");
      iframe.id = "print-iframe-isolated";
      iframe.style.position = "fixed";
      iframe.style.top = "-9999px";
      iframe.style.left = "-9999px";
      iframe.style.width = "298pt";
      iframe.style.height = "420pt";
      iframe.style.border = "none";
      document.body.appendChild(iframe);
    }

    const doc = iframe.contentWindow?.document;
    if (!doc) return;

    doc.open();
    doc.write(`
      <!doctype html>
      <html lang="vi">
        <head>
          <meta charset="utf-8">
          <title>Mẫu shipping label</title>
          <link rel="stylesheet" href="/mau-label-font.css">
          <style>
            @page {
              size: 298pt 420pt;
              margin: 0;
            }
            * {
              box-sizing: border-box;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            html, body {
              margin: 0 !important;
              padding: 0 !important;
              width: 298pt !important;
              height: 420pt !important;
              background: #fff !important;
              overflow: hidden !important;
            }
            .label {
              position: relative !important;
              width: 298pt !important;
              height: 420pt !important;
              font-family: "ArimoLabel", Arimo, Arial, "Liberation Sans", sans-serif;
              color: #000;
              overflow: hidden;
              background: #fff;
            }
            .label * {
              position: absolute;
              margin: 0;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            .label .t { line-height: 1; white-space: pre; }
            .label .bold { font-weight: 700; }
            .label .c { text-align: center; }
            .label .r { text-align: right; }
            .label .ln { border: 0.1mm solid #000; }
            .label .frame {
              left: 5.32mm;
              top: 8.31mm;
              width: 94.52mm;
              height: 91.1mm;
              border: 0.2mm solid #000;
            }
            .label img { display: block; }
            .label svg { display: block; }
            .label .rot {
              transform-origin: 0 0;
              font-weight: 700;
              font-size: 6.91pt;
              line-height: 1;
              white-space: pre;
              text-align: center;
              width: 16.26mm;
            }
            .label .cw { transform: rotate(90deg); transform-origin: 0 0; }
            .label .ccw { transform: rotate(-90deg); transform-origin: 0 0; }
            .label .blk rect { width: 100%; height: 100%; }
            .label .wrap { white-space: pre-wrap; overflow-wrap: break-word; overflow: hidden; }
          </style>
        </head>
        <body>
          ${labelEl.outerHTML}
        </body>
      </html>
    `);
    doc.close();

    const doPrint = () => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    };

    if (doc.fonts) {
      doc.fonts.ready.then(() => {
        setTimeout(doPrint, 80);
      });
    } else {
      setTimeout(doPrint, 200);
    }
  };

  // Generate Barcode SVG & QR Code SVG Paths
  const barcodeData = generateBarcodeData(data.tracking.trim());
  const qrMain = generateQRPath(data.qrsame ? data.tracking.trim() : data.qrtext.trim());
  const qrPromo = generateQRPath(data.promolink.trim());

  return (
    <div className="fb-container">
      <link rel="stylesheet" href="/mau-label-font.css" />

      {/* HEADER SECTION */}
      <header className="fb-header">
        <div className="fb-header-left">
          <div className="fb-breadcrumbs">
            <span>Đơn hàng</span>
            <span className="fb-crumb-sep">/</span>
            <span className="fb-crumb active">In tem vận chuyển</span>
          </div>
          <div className="fb-title-wrap">
            <h1 className="fb-title">
              Mẫu Shipping Label
            </h1>
            <span className="fb-badge fb-badge-neutral">Khổ chuẩn A6 (105 × 148 mm)</span>
            <span className="fb-badge fb-badge-neutral">TikTok Shop Standard</span>
          </div>
          <p className="fb-desc">
            Tùy chỉnh thông tin người nhận, mã vận đơn và chi tiết kiện hàng. Mã vạch Barcode và mã QR tự động đồng bộ theo thời gian thực.
          </p>
        </div>

        <div className="fb-header-actions">
          <button type="button" className="fb-btn fb-btn-outline" onClick={handleReset}>
            <RotateCcw className="size-4" />
            <span>Khôi phục mẫu</span>
          </button>
          <button type="button" className="fb-btn fb-btn-primary" onClick={handlePrint}>
            <Printer className="size-4" />
            <span>In tem ngay</span>
            <span className="fb-kbd">Ctrl+P</span>
          </button>
        </div>
      </header>

      {/* MAIN 2-COLUMN WORKSPACE */}
      <div className="fb-workspace">
        {/* LEFT COLUMN: CONTROL & INPUT SECTIONS */}
        <div className="fb-controls">
          {/* Card 1: Điền nhanh từ đơn hàng có sẵn */}
          {recentOrders.length > 0 && (
            <div className="fb-card fb-card-highlight">
              <div className="fb-card-header">
                <div className="fb-card-header-main">
                  <div className="fb-card-icon emerald">
                    <Sparkles className="size-4" />
                  </div>
                  <div>
                    <h3 className="fb-card-title">Điền nhanh từ đơn hàng hệ thống</h3>
                    <p className="fb-card-subtitle">Tự động điền mã vận đơn, người nhận, số điện thoại và địa chỉ</p>
                  </div>
                </div>
                <span className="fb-badge fb-badge-accent">{recentOrders.length} đơn có sẵn</span>
              </div>
              <div className="fb-card-body">
                <select
                  className="fb-select"
                  value={selectedOrderId}
                  onChange={(e) => handleSelectOrder(e.target.value)}
                >
                  <option value="">-- Chọn đơn hàng trong danh sách để tự động điền --</option>
                  {recentOrders.map((o) => (
                    <option key={o.id} value={String(o.id)}>
                      #{o.code || o.id} - {o.customerName} ({o.phone || "Không SĐT"}) {o.address ? `· ${o.address.substring(0, 32)}...` : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Card 2: Thông tin vận đơn & Người nhận */}
          <div className="fb-card">
            <div className="fb-card-header">
              <div className="fb-card-header-main">
                <div className="fb-card-icon rose">
                  <PackageCheck className="size-4" />
                </div>
                <div>
                  <h3 className="fb-card-title">Mã vận đơn & Thông tin nhận hàng</h3>
                  <p className="fb-card-subtitle">Các trường thông tin cốt lõi hiển thị trực tiếp trên mặt tem</p>
                </div>
              </div>
            </div>
            <div className="fb-card-body">
              {/* Mã vận đơn chính */}
              <div className="fb-field-group">
                <label className="fb-label" htmlFor="tracking">
                  <span>Mã vận đơn (Tracking No.)</span>
                  <span className="fb-label-tag">Trường chính</span>
                </label>
                <input
                  id="tracking"
                  className="fb-input fb-input-tracking highlight"
                  value={data.tracking}
                  onChange={(e) => handleChange("tracking", e.target.value)}
                  placeholder="Nhập mã vận đơn..."
                />
              </div>

              {/* Người gửi */}
              <div className="fb-grid-2">
                <div className="fb-field-group">
                  <label className="fb-label" htmlFor="sname">Tên người gửi</label>
                  <input
                    id="sname"
                    className="fb-input"
                    value={data.sname}
                    onChange={(e) => handleChange("sname", e.target.value)}
                  />
                </div>
                <div className="fb-field-group">
                  <label className="fb-label" htmlFor="sextra">Ghi chú bên phải người gửi</label>
                  <input
                    id="sextra"
                    className="fb-input"
                    value={data.sextra}
                    onChange={(e) => handleChange("sextra", e.target.value)}
                  />
                </div>
              </div>

              {/* Người nhận & SĐT */}
              <div className="fb-grid-2">
                <div className="fb-field-group">
                  <label className="fb-label" htmlFor="rname">
                    <span>Tên người nhận</span>
                    <span className="fb-label-tag">Chính</span>
                  </label>
                  <input
                    id="rname"
                    className="fb-input highlight"
                    value={data.rname}
                    onChange={(e) => handleChange("rname", e.target.value)}
                  />
                </div>
                <div className="fb-field-group">
                  <label className="fb-label" htmlFor="rphone">
                    <span>Số điện thoại</span>
                    <span className="fb-label-tag">Chính</span>
                  </label>
                  <input
                    id="rphone"
                    className="fb-input highlight"
                    value={data.rphone}
                    onChange={(e) => handleChange("rphone", e.target.value)}
                  />
                </div>
              </div>

              {/* Địa chỉ nhận */}
              <div className="fb-field-group">
                <label className="fb-label" htmlFor="raddr">
                  <span>Địa chỉ nhận (tự co dòng, tối đa 3 dòng)</span>
                  <span className="fb-label-tag">Chính</span>
                </label>
                <textarea
                  id="raddr"
                  className="fb-textarea highlight"
                  value={data.raddr}
                  onChange={(e) => handleChange("raddr", e.target.value)}
                  rows={2}
                />
              </div>

              {/* Xã/Phường, Tỉnh/Thành & Kiểm hàng */}
              <div className="fb-grid-3">
                <div className="fb-field-group">
                  <label className="fb-label" htmlFor="rward">Xã / Phường</label>
                  <input
                    id="rward"
                    className="fb-input highlight"
                    value={data.rward}
                    onChange={(e) => handleChange("rward", e.target.value)}
                  />
                </div>
                <div className="fb-field-group">
                  <label className="fb-label" htmlFor="rprov">Tỉnh / Thành phố</label>
                  <input
                    id="rprov"
                    className="fb-input highlight"
                    value={data.rprov}
                    onChange={(e) => handleChange("rprov", e.target.value)}
                  />
                </div>
                <div className="fb-field-group">
                  <label className="fb-label" htmlFor="inspect">Dòng kiểm hàng (Dưới cùng)</label>
                  <input
                    id="inspect"
                    className="fb-input"
                    value={data.inspect}
                    onChange={(e) => handleChange("inspect", e.target.value)}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Card 3: Phân loại & Điều hướng tuyến */}
          <div className="fb-card">
            <div className="fb-card-header">
              <div className="fb-card-header-main">
                <div className="fb-card-icon blue">
                  <Truck className="size-4" />
                </div>
                <div>
                  <h3 className="fb-card-title">Mã tuyến & Phân loại vận chuyển</h3>
                  <p className="fb-card-subtitle">Ký hiệu đầu tem, ô phân tuyến và cấu hình mã QR lớn</p>
                </div>
              </div>
            </div>
            <div className="fb-card-body">
              {/* Đầu tem */}
              <div className="fb-grid-3">
                <div className="fb-field-group">
                  <label className="fb-label" htmlFor="topleft">Chữ góc trái</label>
                  <input
                    id="topleft"
                    className="fb-input"
                    value={data.topleft}
                    onChange={(e) => handleChange("topleft", e.target.value)}
                  />
                </div>
                <div className="fb-field-group">
                  <label className="fb-label" htmlFor="topright">Ô đen góc phải</label>
                  <input
                    id="topright"
                    className="fb-input"
                    value={data.topright}
                    onChange={(e) => handleChange("topright", e.target.value)}
                  />
                </div>
                <div className="fb-field-group">
                  <label className="fb-label" htmlFor="cod">Ô dọc cạnh mã vạch</label>
                  <input
                    id="cod"
                    className="fb-input"
                    value={data.cod}
                    onChange={(e) => handleChange("cod", e.target.value)}
                  />
                </div>
              </div>

              {/* Phân loại & Tuyến */}
              <div className="fb-grid-3">
                <div className="fb-field-group">
                  <label className="fb-label" htmlFor="code1">Số trên (Code 1)</label>
                  <input
                    id="code1"
                    className="fb-input"
                    value={data.code1}
                    onChange={(e) => handleChange("code1", e.target.value)}
                  />
                </div>
                <div className="fb-field-group">
                  <label className="fb-label" htmlFor="route">Mã tuyến (Route)</label>
                  <input
                    id="route"
                    className="fb-input"
                    value={data.route}
                    onChange={(e) => handleChange("route", e.target.value)}
                  />
                </div>
                <div className="fb-field-group">
                  <label className="fb-label" htmlFor="code2">Số dưới (Code 2)</label>
                  <input
                    id="code2"
                    className="fb-input"
                    value={data.code2}
                    onChange={(e) => handleChange("code2", e.target.value)}
                  />
                </div>
              </div>

              {/* Mã QR lớn */}
              <div className="fb-field-group">
                <label className="fb-label" htmlFor="qrtext">Nội dung mã QR lớn</label>
                <input
                  id="qrtext"
                  className="fb-input"
                  disabled={data.qrsame}
                  value={data.qrsame ? data.tracking : data.qrtext}
                  onChange={(e) => handleChange("qrtext", e.target.value)}
                />
                <label className="fb-checkbox-row">
                  <input
                    type="checkbox"
                    id="qrsame"
                    className="fb-checkbox"
                    checked={data.qrsame}
                    onChange={(e) => handleChange("qrsame", e.target.checked)}
                  />
                  <span>Mã QR trùng khớp với mã vận đơn (tự động cập nhật)</span>
                </label>
              </div>
            </div>
          </div>

          {/* Card 4: Thông số kiện hàng & Banner quảng cáo */}
          <div className="fb-card">
            <div className="fb-card-header">
              <div className="fb-card-header-main">
                <div className="fb-card-icon purple">
                  <FileText className="size-4" />
                </div>
                <div>
                  <h3 className="fb-card-title">Thông số kiện hàng & Quảng cáo</h3>
                  <p className="fb-card-subtitle">Khối lượng, mã đơn hàng, ngày giờ và banner khuyến mãi</p>
                </div>
              </div>
            </div>
            <div className="fb-card-body">
              <div className="fb-grid-2">
                <div className="fb-field-group">
                  <label className="fb-label" htmlFor="weight">Trọng lượng (KG)</label>
                  <input
                    id="weight"
                    className="fb-input"
                    value={data.weight}
                    onChange={(e) => handleChange("weight", e.target.value)}
                  />
                </div>
                <div className="fb-field-group">
                  <label className="fb-label" htmlFor="orderid">Order ID</label>
                  <input
                    id="orderid"
                    className="fb-input"
                    value={data.orderid}
                    onChange={(e) => handleChange("orderid", e.target.value)}
                  />
                </div>
              </div>

              <div className="fb-grid-2">
                <div className="fb-field-group">
                  <label className="fb-label" htmlFor="ordertime">Thời gian đặt hàng</label>
                  <input
                    id="ordertime"
                    className="fb-input"
                    value={data.ordertime}
                    onChange={(e) => handleChange("ordertime", e.target.value)}
                  />
                </div>
                <div className="fb-field-group">
                  <label className="fb-label" htmlFor="eta">Ngày giao dự kiến</label>
                  <input
                    id="eta"
                    className="fb-input"
                    value={data.eta}
                    onChange={(e) => handleChange("eta", e.target.value)}
                  />
                </div>
              </div>

              <div className="fb-field-group">
                <label className="fb-label" htmlFor="promo">Chữ trong ô đen quảng cáo</label>
                <textarea
                  id="promo"
                  className="fb-textarea"
                  value={data.promo}
                  onChange={(e) => handleChange("promo", e.target.value)}
                  rows={2}
                />
              </div>

              <div className="fb-field-group">
                <label className="fb-label" htmlFor="promolink">Link mã QR nhỏ (quảng cáo)</label>
                <input
                  id="promolink"
                  className="fb-input"
                  value={data.promolink}
                  onChange={(e) => handleChange("promolink", e.target.value)}
                />
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: STICKY PREVIEW DOCK */}
        <div className="fb-preview-dock">
          <div className="fb-preview-card">
            {/* Topbar của Preview Card */}
            <div className="fb-preview-topbar">
              <div className="fb-preview-topbar-left">
                <span className="fb-live-indicator"></span>
                <div>
                  <span className="fb-preview-heading">Bản xem trước trực tiếp</span>
                  <span className="fb-preview-subheading">Kích thước chuẩn 105 × 148 mm</span>
                </div>
              </div>
              <span className="fb-badge fb-badge-neutral">Khổ A6</span>
            </div>

            {/* Mặt bàn vẽ (Canvas board) chứa Bill gốc */}
            <div className="fb-canvas-board">
              <div className="zoom">
                <div className="sheet">
<div className="label" id="label" ref={labelRef}>
                {/* đầu tem */}
                <div className="t bold" style={{ left: "3.31mm", top: "2.48mm", fontSize: "6.91pt" }} id="o-topleft">
                  {data.topleft}
                </div>
                <img
                  style={{ left: "8.34mm", top: "2.58mm", width: "27.75mm", height: "5.62mm" }}
                  src="/label-assets/tiktok-logo.png"
                  alt=""
                />
                <img
                  style={{ left: "43.98mm", top: "1.82mm", width: "20.61mm", height: "6.13mm" }}
                  src="/label-assets/standard-logo.jpg"
                  alt=""
                />
                <svg className="blk" style={{ left: "68.92mm", top: "1.75mm", width: "30.67mm", height: "6.64mm" }}>
                  <rect fill="#000" />
                </svg>
                <div
                  className="t bold c"
                  style={{ left: "68.92mm", top: "3.2mm", width: "30.67mm", fontSize: "10.56pt", color: "#fff" }}
                  id="o-topright"
                >
                  {data.topright}
                </div>

                {/* khung và đường kẻ */}
                <div className="frame" />
                <div className="ln" style={{ left: "5.32mm", top: "28.62mm", width: "94.52mm", height: "0.2mm" }} />
                <div className="ln" style={{ left: "61.13mm", top: "28.72mm", width: "0.2mm", height: "5.73mm" }} />
                <div className="ln" style={{ left: "5.32mm", top: "34.35mm", width: "94.52mm", height: "0.2mm" }} />
                <div className="ln" style={{ left: "67.01mm", top: "34.45mm", width: "0.2mm", height: "47.76mm" }} />
                <div className="ln" style={{ left: "67.11mm", top: "41.79mm", width: "32.73mm", height: "0.2mm" }} />
                <div className="ln" style={{ left: "5.32mm", top: "50.04mm", width: "94.52mm", height: "0.2mm" }} />
                <div className="ln" style={{ left: "67.11mm", top: "57.42mm", width: "32.73mm", height: "0.2mm" }} />
                <div className="ln" style={{ left: "5.32mm", top: "82.11mm", width: "94.52mm", height: "0.2mm" }} />
                <div className="ln" style={{ left: "50.67mm", top: "90.23mm", width: "49.17mm", height: "0.2mm" }} />

                {/* mã vạch */}
                {data.cod ? (
                  <>
                    <svg className="blk" style={{ left: "5.49mm", top: "8.46mm", width: "4.32mm", height: "11.86mm" }} id="o-codbox">
                      <rect fill="#181717" />
                    </svg>
                    <div
                      className="t cw c"
                      style={{ left: "9.31mm", top: "8.46mm", width: "11.86mm", fontSize: "8.56pt", color: "#fff" }}
                      id="o-cod"
                    >
                      {data.cod}
                    </div>
                  </>
                ) : null}

                <svg
                  id="o-bar"
                  style={{
                    position: "absolute",
                    top: "9.635mm",
                    left: `${barcodeData.leftMm}mm`,
                    width: `${barcodeData.widthMm}mm`,
                    height: "10.66mm",
                  }}
                  viewBox={barcodeData.viewBox}
                  preserveAspectRatio="none"
                  shapeRendering="crispEdges"
                >
                  {barcodeData.rects.map((r, i) => (
                    <rect key={i} x={r.x} y={r.y} width={r.width} height={r.height} fill="#000" />
                  ))}
                </svg>
                <div
                  className="t bold c"
                  style={{ left: "3.70mm", top: "21.0mm", width: "100mm", fontSize: "22.86pt" }}
                  id="o-num"
                >
                  {data.tracking}
                </div>

                {/* số vận đơn dọc hai bên mép */}
                <div className="rot ccw" style={{ left: "3.03mm", top: "30.64mm" }} data-trk>
                  {data.tracking}
                </div>
                <div className="rot ccw" style={{ left: "2.73mm", top: "57.48mm" }} data-trk>
                  {data.tracking}
                </div>
                <div className="rot ccw" style={{ left: "2.73mm", top: "86.64mm" }} data-trk>
                  {data.tracking}
                </div>
                <div className="rot cw" style={{ left: "102.38mm", top: "14.83mm" }} data-trk>
                  {data.tracking}
                </div>
                <div className="rot cw" style={{ left: "102.43mm", top: "40.98mm" }} data-trk>
                  {data.tracking}
                </div>
                <div className="rot cw" style={{ left: "102.33mm", top: "71.24mm" }} data-trk>
                  {data.tracking}
                </div>

                {/* người gửi */}
                <div className="t" style={{ left: "6.43mm", top: "30.96mm", fontSize: "5.76pt" }}>
                  Người gửi
                </div>
                <div
                  className="t bold"
                  style={{ left: "16.68mm", top: "30.29mm", width: "44mm", fontSize: "9.03pt" }}
                  id="o-sname"
                >
                  {data.sname}
                </div>
                <div
                  className="t bold c"
                  style={{ left: "61.33mm", top: "30.2mm", width: "38.4mm", fontSize: "9.03pt" }}
                  id="o-sextra"
                >
                  {data.sextra}
                </div>

                {/* người nhận */}
                <div className="t" style={{ left: "6.33mm", top: "36.9mm", fontSize: "5.76pt" }}>
                  Người nhận
                </div>
                <div
                  className="t bold"
                  style={{ left: "18.19mm", top: "36.16mm", width: "48.5mm", fontSize: "12.87pt" }}
                  id="o-rname"
                >
                  {data.rname}
                </div>
                <div
                  className="t bold r"
                  style={{ left: "7mm", top: "45.13mm", width: "58.05mm", fontSize: "9.99pt" }}
                  id="o-rphone"
                >
                  {data.rphone}
                </div>
                <div
                  className="bold wrap"
                  style={{
                    left: "7.03mm",
                    top: "51.18mm",
                    width: "59.6mm",
                    height: "13.89mm",
                    fontSize: "11.33pt",
                    lineHeight: "4.63mm",
                  }}
                  id="o-raddr"
                >
                  {data.raddr}
                </div>
                <div
                  className="t bold"
                  style={{ left: "7.03mm", top: "69.74mm", width: "59.6mm", fontSize: "9.41pt" }}
                  id="o-rward"
                >
                  {data.rward}
                </div>
                <div
                  className="t bold"
                  style={{ left: "7.03mm", top: "76.79mm", width: "32mm", fontSize: "8.64pt" }}
                  id="o-rprov"
                >
                  {data.rprov}
                </div>
                <div
                  className="t r"
                  style={{ left: "36.81mm", top: "78.86mm", width: "30mm", fontSize: "8.07pt" }}
                  id="o-inspect"
                >
                  {data.inspect}
                </div>

                {/* cột phải */}
                <div
                  className="t bold c"
                  style={{ left: "67.4mm", top: "35.21mm", width: "32.43mm", fontSize: "19.97pt" }}
                  id="o-code1"
                >
                  {data.code1}
                </div>
                <div
                  className="t bold c"
                  style={{ left: "66.87mm", top: "42.96mm", width: "32.43mm", fontSize: "19.97pt" }}
                  id="o-route"
                >
                  {data.route}
                </div>
                <div
                  className="t bold c"
                  style={{ left: "67.4mm", top: "50.43mm", width: "32.43mm", fontSize: "19.97pt" }}
                  id="o-code2"
                >
                  {data.code2}
                </div>
                <svg
                  id="o-qr"
                  style={{
                    position: "absolute",
                    left: "72.5mm",
                    top: "58.49mm",
                    width: "22.22mm",
                    height: "22.22mm",
                  }}
                  viewBox={qrMain.viewBox}
                  shapeRendering="crispEdges"
                >
                  <path d={qrMain.pathD} fill="#000" />
                </svg>

                {/* hàng cuối */}
                <svg
                  id="o-promoqr"
                  style={{
                    position: "absolute",
                    left: "6.43mm",
                    top: "83.22mm",
                    width: "14.88mm",
                    height: "14.88mm",
                  }}
                  viewBox={qrPromo.viewBox}
                  shapeRendering="crispEdges"
                >
                  <path d={qrPromo.pathD} fill="#000" />
                </svg>
                <svg
                  className="blk"
                  style={{ left: "22.11mm", top: "82.21mm", width: "28.66mm", height: "17.19mm" }}
                >
                  <rect fill="#000" />
                </svg>
                <div
                  className="wrap"
                  style={{
                    left: "22.82mm",
                    top: "84.77mm",
                    width: "27.6mm",
                    height: "14.4mm",
                    fontSize: "7.68pt",
                    lineHeight: "3.12mm",
                    color: "#fff",
                  }}
                  id="o-promo"
                >
                  {data.promo}
                </div>

                <div className="t" style={{ left: "52.49mm", top: "83.3mm", fontSize: "5.76pt" }}>
                  Trọng lượng:
                </div>
                <div
                  className="t r"
                  style={{ left: "66mm", top: "83.07mm", width: "31.91mm", fontSize: "7.11pt" }}
                  id="o-weight"
                >
                  {data.weight}
                </div>

                <div className="t" style={{ left: "52.66mm", top: "86.84mm", fontSize: "5.76pt" }}>
                  Order ID:
                </div>
                <div
                  className="t r"
                  style={{
                    left: "62mm",
                    top: "86.70mm",
                    width: "36.4mm",
                    fontSize: "7.11pt",
                    letterSpacing: "0.027mm",
                  }}
                  id="o-orderid"
                >
                  {data.orderid}
                </div>

                <div className="t" style={{ left: "52.49mm", top: "91.74mm", fontSize: "5.76pt" }}>
                  Thời gian đặt hàng:
                </div>
                <div
                  className="t bold r"
                  style={{ left: "71mm", top: "91.74mm", width: "26.69mm", fontSize: "6.91pt" }}
                  id="o-ordertime"
                >
                  {data.ordertime}
                </div>

                <div className="t" style={{ left: "52.36mm", top: "95.41mm", fontSize: "5.76pt" }}>
                  Ngày giao dự kiến:
                </div>
                <div
                  className="t bold r"
                  style={{ left: "71mm", top: "95.26mm", width: "26.69mm", fontSize: "6.91pt" }}
                  id="o-eta"
                >
                  {data.eta}
                </div>
              </div>
                </div>
              </div>
            </div>

            {/* Khối nút thao tác bên dưới Preview */}
            <div className="fb-dock-actions">
              <button
                type="button"
                className="fb-print-btn-main"
                onClick={handlePrint}
              >
                <Printer className="size-5" />
                <span>IN TEM VẬN CHUYỂN</span>
                <span className="fb-btn-shortcut">Ctrl+P</span>
              </button>

              <button
                type="button"
                className="fb-reset-btn-main"
                onClick={handleReset}
              >
                <RotateCcw className="size-3.5" />
                <span>Khôi phục dữ liệu mẫu gốc</span>
              </button>
            </div>
          </div>

          {/* Hộp hướng dẫn in */}
          <div className="fb-tips-box">
            <div className="fb-tips-header">
              <Info className="size-4 text-muted" />
              <span>Hướng dẫn in tem chuẩn nét & đúng khổ:</span>
            </div>
            <ul className="fb-tips-content">
              <li>Khổ giấy (Paper size): Chọn <b>A6</b> (hoặc 105 × 148 mm).</li>
              <li>Tỷ lệ (Scale): Chọn <b>100% (Mặc định / Fit to page)</b>.</li>
              <li>Lề (Margins): Chọn <b>Không có (None)</b> để tem căng khít viền.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
