import { PLATFORMS, PLATFORM_KEYS } from "@/lib/platforms";
import { customerType, issuePlatforms, issueStatus, issueType, kocStatus } from "@/lib/labels";
import { normalizeKey } from "@/lib/import/read";

export type ImportKind = "kocs" | "customers" | "issues" | "products";
export const IMPORT_KINDS: ImportKind[] = ["kocs", "customers", "issues", "products"];

export type ColumnSpec = {
  key: string;
  header: string;
  required?: boolean;
  aliases?: string[];
  hint: string;
  width: number;
  format?: "text" | "date" | "number";
  /** Static allowed values; "lookup" means the list comes from the database (categories, levels, users). */
  options?: string[] | "lookup";
  example?: string | number;
};

export type ImportSpec = {
  title: string;
  fileBase: string;
  columns: ColumnSpec[];
  notes: string[];
  maxRows?: number;
};

const labels = (map: Record<string, { label: string }>) => Object.values(map).map((v) => v.label);

const ownerHint = "Tên hoặc tên đăng nhập của nhân viên. Chỉ admin mới gán được; để trống = người nhập file.";

export const IMPORT_SPECS: Record<ImportKind, ImportSpec> = {
  kocs: {
    title: "KOC",
    fileBase: "mau-nhap-koc",
    columns: [
      { key: "platform", header: "Nền tảng", hint: "Để trống = TikTok (hoặc tự nhận theo link kênh).", width: 12, options: PLATFORM_KEYS.map((k) => PLATFORMS[k].label), example: "TikTok" },
      { key: "channel", header: "Kênh", required: true, aliases: ["ID kênh", "Handle", "Username"], hint: "@tenkenh hoặc link trang cá nhân.", width: 24, format: "text", example: "@ten.kenh" },
      { key: "nickname", header: "Tên hiển thị", required: true, aliases: ["Tên KOC", "Tên"], hint: "Tên hiển thị của KOC.", width: 24, example: "Nguyễn Văn A" },
      { key: "profileUrl", header: "Link kênh", aliases: ["Link"], hint: "Không bắt buộc nếu cột Kênh đã là link.", width: 32, format: "text" },
      { key: "followers", header: "Follower", aliases: ["Followers", "Người theo dõi"], hint: "Số, nhận cả dạng 12.5K, 1,2M.", width: 12, format: "number", example: 12500 },
      { key: "likes", header: "Lượt thích", aliases: ["Likes"], hint: "Số.", width: 12, format: "number", example: 340000 },
      { key: "videos", header: "Video", aliases: ["Số video"], hint: "Số.", width: 10, format: "number", example: 120 },
      { key: "category", header: "Phân loại", aliases: ["Danh mục", "Ngành hàng"], hint: "Chọn từ danh sách; tên mới sẽ được tạo tự động.", width: 16, options: "lookup", example: "Làm đẹp" },
      { key: "level", header: "Đánh giá của shop", aliases: ["Đánh giá", "Cấp độ"], hint: "Chọn từ danh sách; tên mới sẽ được tạo tự động.", width: 18, options: "lookup" },
      { key: "status", header: "Trạng thái", hint: "Để trống = Tiềm năng.", width: 14, options: labels(kocStatus), example: kocStatus.POTENTIAL.label },
      { key: "phone", header: "SĐT", aliases: ["Số điện thoại", "Điện thoại"], hint: "Giữ số 0 ở đầu (cột đã định dạng văn bản).", width: 14, format: "text", example: "0901234567" },
      { key: "email", header: "Email", hint: "Email liên hệ.", width: 24, format: "text" },
      { key: "zalo", header: "Zalo", hint: "Số hoặc tên Zalo.", width: 14, format: "text" },
      { key: "address", header: "Địa chỉ nhận mẫu", aliases: ["Địa chỉ", "Địa chỉ nhận hàng mẫu"], hint: "Địa chỉ gửi hàng mẫu.", width: 36, example: "12 Lê Lợi, Q.1, TP.HCM" },
      { key: "birthday", header: "Sinh nhật", aliases: ["Ngày sinh"], hint: "Ngày/tháng/năm, ví dụ 25/12/1999.", width: 12, format: "date", example: "25/12/1999" },
      { key: "owner", header: "Phụ trách", aliases: ["Người phụ trách"], hint: ownerHint, width: 16, options: "lookup" },
      { key: "notes", header: "Ghi chú", hint: "Ghi chú tự do.", width: 30 },
    ],
    notes: [
      "KOC được nhận diện theo Nền tảng + Kênh. Nếu đã có trong danh sách: bỏ qua hoặc cập nhật tùy lựa chọn khi nhập.",
      "Khi cập nhật, ô để trống sẽ giữ nguyên dữ liệu cũ.",
      "Có thể nhập lại chính file Xuất Excel — các cột thống kê (GMV, chiến dịch, hạng) sẽ được bỏ qua.",
    ],
  },
  customers: {
    title: "khách hàng",
    fileBase: "mau-nhap-khach-hang",
    columns: [
      { key: "name", header: "Tên khách", required: true, aliases: ["Tên khách hàng", "Họ tên", "Tên"], hint: "Họ tên khách.", width: 24, example: "Trần Thị B" },
      { key: "phone", header: "SĐT", aliases: ["Số điện thoại", "Điện thoại"], hint: "Giữ số 0 ở đầu (cột đã định dạng văn bản).", width: 14, format: "text", example: "0912345678" },
      { key: "email", header: "Email", hint: "Email khách.", width: 24, format: "text" },
      { key: "type", header: "Loại", aliases: ["Loại khách"], hint: "Để trống = Khách lẻ.", width: 12, options: labels(customerType), example: customerType.RETAIL.label },
      { key: "birthday", header: "Sinh nhật", aliases: ["Ngày sinh"], hint: "Ngày/tháng/năm, ví dụ 25/12/1999.", width: 12, format: "date" },
      { key: "address", header: "Địa chỉ", hint: "Địa chỉ giao hàng.", width: 36, example: "45 Trần Phú, Hà Đông, Hà Nội" },
      { key: "source", header: "Nguồn", hint: "Khách đến từ đâu (Facebook, TikTok…).", width: 14, example: "Facebook" },
      { key: "owner", header: "Phụ trách", aliases: ["Người phụ trách"], hint: ownerHint, width: 16, options: "lookup" },
      { key: "note", header: "Ghi chú", hint: "Ghi chú tự do.", width: 30 },
    ],
    notes: [
      "Khách được nhận diện theo SĐT trong danh sách của người phụ trách. Nếu đã có: bỏ qua hoặc cập nhật tùy lựa chọn khi nhập.",
      "Khách không có SĐT luôn được thêm mới.",
      "Khi cập nhật, ô để trống sẽ giữ nguyên dữ liệu cũ.",
    ],
  },
  issues: {
    title: "khiếu nại",
    fileBase: "mau-nhap-khieu-nai",
    columns: [
      { key: "issueDate", header: "Ngày", aliases: ["Ngày ghi nhận", "Ngày khiếu nại"], hint: "Để trống = hôm nay.", width: 12, format: "date", example: "05/10/2026" },
      { key: "type", header: "Loại", hint: "Để trống = Khiếu nại.", width: 12, options: labels(issueType), example: issueType.COMPLAINT.label },
      { key: "status", header: "Trạng thái", hint: "Để trống = Mới.", width: 12, options: labels(issueStatus), example: issueStatus.OPEN.label },
      { key: "platform", header: "Sàn / nguồn", aliases: ["Sàn", "Nguồn"], hint: "Để trống = TikTok Shop.", width: 14, options: issuePlatforms, example: "TikTok Shop" },
      { key: "orderCode", header: "Mã đơn", required: true, aliases: ["Mã đơn hàng"], hint: "Mã đơn trên sàn hoặc mã đơn trong hệ thống.", width: 22, format: "text", example: "580123456789012345" },
      { key: "customerName", header: "Khách hàng", aliases: ["Tên khách"], hint: "Tên khách.", width: 20, example: "Lê Văn C" },
      { key: "phone", header: "SĐT", aliases: ["Số điện thoại"], hint: "Giữ số 0 ở đầu.", width: 14, format: "text" },
      { key: "reason", header: "Lý do", required: true, hint: "Lý do khiếu nại / tráo hàng.", width: 28, example: "Hàng bị móp hộp" },
      { key: "description", header: "Mô tả", hint: "Chi tiết thêm.", width: 32 },
      { key: "amount", header: "Giá trị", aliases: ["Số tiền"], hint: "Số tiền liên quan (đ).", width: 14, format: "number", example: 250000 },
      { key: "evidenceUrl", header: "Bằng chứng", aliases: ["Link bằng chứng"], hint: "Link ảnh / video.", width: 28, format: "text" },
      { key: "resolution", header: "Hướng xử lý", hint: "Cách xử lý.", width: 28 },
      { key: "owner", header: "Người xử lý", aliases: ["Phụ trách"], hint: ownerHint, width: 16, options: "lookup" },
    ],
    notes: [
      "Khiếu nại được nhận diện theo Mã đơn + Loại. Nếu đã có: bỏ qua hoặc cập nhật tùy lựa chọn khi nhập.",
      "Nếu Mã đơn trùng với một đơn trong hệ thống, khiếu nại sẽ tự liên kết với đơn và khách hàng đó.",
      "Khi cập nhật, ô để trống sẽ giữ nguyên dữ liệu cũ.",
    ],
  },
  products: {
    title: "biến thể sản phẩm",
    fileBase: "mau-nhap-san-pham",
    maxRows: 10000,
    columns: [
      { key: "name", header: "Tên sản phẩm", required: true, aliases: ["product_name", "Tên"], hint: "Các dòng cùng tên (hoặc cùng ID TikTok) là các biến thể của một sản phẩm.", width: 36, example: "Quần short gió" },
      { key: "variant", header: "Biến thể", aliases: ["variation_value", "Tùy chọn biến thể", "Phân loại hàng", "Phân loại"], hint: "Màu, size… Để trống nếu sản phẩm không có biến thể.", width: 20, example: "Đen, XL" },
      { key: "sellerSku", header: "SKU người bán", aliases: ["seller_sku", "SKU", "Mã SKU"], hint: "Mã SKU nội bộ.", width: 16, format: "text", example: "QG6-XL" },
      { key: "price", header: "Giá lẻ", aliases: ["price", "Giá bán lẻ (Nội tệ)", "Giá bán lẻ", "Giá bán", "Giá"], hint: "Giá bán lẻ (đ).", width: 12, format: "number", example: 259000 },
      { key: "wholesalePrice", header: "Giá sỉ", aliases: ["wholesale_price", "Giá buôn"], hint: "Giá sỉ (đ). Ghi cho từng biến thể; biến thể nào khác giá sỉ chung sẽ được lưu riêng.", width: 12, format: "number", example: 180000 },
      { key: "stock", header: "Tồn kho", aliases: ["quantity", "Số lượng", "Tồn"], hint: "Số lượng còn.", width: 10, format: "number", example: 50 },
      { key: "category", header: "Danh mục", aliases: ["category", "Hạng mục"], hint: "Nhóm sản phẩm.", width: 18, example: "Quần short" },
      { key: "brand", header: "Thương hiệu", aliases: ["brand", "Nhãn hiệu"], hint: "Thương hiệu.", width: 16 },
      { key: "status", header: "Trạng thái", aliases: ["product_status", "Trạng thái sản phẩm"], hint: "Ví dụ: Trên kệ, Ngừng bán.", width: 14 },
      { key: "imageUrl", header: "Link ảnh", aliases: ["main_image", "Hình ảnh chính", "Ảnh"], hint: "Link ảnh chính.", width: 30, format: "text" },
      { key: "image2", header: "Ảnh 2", aliases: ["image_2"], hint: "Ảnh phụ 2.", width: 20, format: "text" },
      { key: "image3", header: "Ảnh 3", aliases: ["image_3"], hint: "Ảnh phụ 3.", width: 20, format: "text" },
      { key: "image4", header: "Ảnh 4", aliases: ["image_4"], hint: "Ảnh phụ 4.", width: 20, format: "text" },
      { key: "image5", header: "Ảnh 5", aliases: ["image_5"], hint: "Ảnh phụ 5.", width: 20, format: "text" },
      { key: "image6", header: "Ảnh 6", aliases: ["image_6"], hint: "Ảnh phụ 6.", width: 20, format: "text" },
      { key: "image7", header: "Ảnh 7", aliases: ["image_7"], hint: "Ảnh phụ 7.", width: 20, format: "text" },
      { key: "image8", header: "Ảnh 8", aliases: ["image_8"], hint: "Ảnh phụ 8.", width: 20, format: "text" },
      { key: "image9", header: "Ảnh 9", aliases: ["image_9"], hint: "Ảnh phụ 9.", width: 20, format: "text" },
      { key: "sizeChartUrl", header: "Ảnh bảng size", aliases: ["size_chart", "Bảng kích thước"], hint: "Link ảnh bảng size.", width: 24, format: "text" },
      { key: "productId", header: "ID sản phẩm TikTok", aliases: ["product_id", "ID sản phẩm"], hint: "Để trống nếu chưa đăng TikTok.", width: 22, format: "text" },
      { key: "skuId", header: "ID SKU TikTok", aliases: ["sku_id", "ID SKU"], hint: "Để trống nếu chưa đăng TikTok.", width: 22, format: "text" },
      { key: "note", header: "Ghi chú", hint: "Ghi chú cho sản phẩm.", width: 30 },
    ],
    notes: [
      "Mỗi dòng là một biến thể. Sản phẩm được nhận diện theo ID sản phẩm TikTok, nếu không có thì theo Tên sản phẩm.",
      "Có thể nhập thẳng file TikTok Seller Center: Sản phẩm → Chỉnh sửa hàng loạt → Tải xuống “Tất cả thông tin”. Thêm cột “Giá sỉ” vào file đó nếu muốn nhập luôn giá sỉ.",
      "Khi cập nhật, ô để trống sẽ giữ nguyên dữ liệu cũ (giá sỉ đã nhập trong app không bị xóa khi nhập lại file TikTok).",
    ],
  },
};

export function headerAliases(spec: ImportSpec) {
  const map = new Map<string, string>();
  for (const col of spec.columns) {
    for (const name of [col.header, col.key, ...(col.aliases ?? [])]) map.set(normalizeKey(name), col.key);
  }
  return map;
}

/** Matches a cell against labels or raw enum keys, ignoring case and diacritics. */
export function matchOption<K extends string>(value: string, options: Record<K, { label: string }>): K | null {
  const wanted = normalizeKey(value);
  for (const [key, opt] of Object.entries(options) as [K, { label: string }][]) {
    if (normalizeKey(key) === wanted || normalizeKey(opt.label) === wanted) return key;
  }
  return null;
}
