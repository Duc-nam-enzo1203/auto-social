import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../src/generated/prisma/client";

const db = new PrismaClient({
  adapter: new PrismaBetterSqlite3({ url: process.env.DATABASE_URL ?? "file:./data/app.db" }),
});

const withDemo = process.argv.includes("--demo");
const DEMO_NOTE = "Dữ liệu demo — xóa khi dùng thật";

const adminUsername = process.env.ADMIN_USERNAME?.trim().toLowerCase() || "admin";
const adminPassword = process.env.ADMIN_PASSWORD || "admin123";

async function seedBase() {
  const admin = await db.user.upsert({
    where: { username: adminUsername },
    update: {},
    create: {
      username: adminUsername,
      name: process.env.ADMIN_NAME?.trim() || "Quản trị viên",
      role: "ADMIN",
      passwordHash: await bcrypt.hash(adminPassword, 10),
    },
  });

  for (const name of ["Làm đẹp", "Thời trang", "Mẹ & bé", "Gia dụng", "Ẩm thực", "Review tổng hợp"]) {
    await db.kocCategory.upsert({ where: { name }, update: {}, create: { name } });
  }

  if ((await db.kocLevel.count()) === 0) {
    const levels: [string, string][] = [
      ["KOC mạnh", "success"],
      ["KOC khá", "ink"],
      ["KOC trung bình", "warning"],
      ["KOC yếu", "danger"],
    ];
    for (const [i, [name, tone]] of levels.entries()) {
      await db.kocLevel.create({ data: { name, tone, sortOrder: i } });
    }
  }

  if ((await db.occasion.count()) === 0) {
    await db.occasion.createMany({
      data: [
        { audience: "KOC", type: "BIRTHDAY", name: "Sinh nhật KOC", daysBefore: 7, offer: "Gửi combo sản phẩm mới + thiệp chúc mừng" },
        { audience: "KOC", type: "HOLIDAY", name: "Quốc tế Phụ nữ", month: 3, day: 8, daysBefore: 7, offer: "Tặng set quà 8/3" },
        { audience: "KOC", type: "HOLIDAY", name: "Phụ nữ Việt Nam", month: 10, day: 20, daysBefore: 7, offer: "Tặng set quà 20/10" },
        { audience: "KOC", type: "SALE", name: "Sale 9.9", month: 9, day: 9, daysBefore: 10, offer: "Tăng hoa hồng thêm 5% trong ngày sale" },
        { audience: "KOC", type: "SALE", name: "Sale 11.11", month: 11, day: 11, daysBefore: 10, offer: "Tăng hoa hồng thêm 5% + gửi mẫu mới trước sale" },
        { audience: "KOC", type: "SALE", name: "Sale 12.12", month: 12, day: 12, daysBefore: 10, offer: "Tăng hoa hồng thêm 5% trong ngày sale" },
        { audience: "CUSTOMER", type: "BIRTHDAY", name: "Sinh nhật khách hàng", daysBefore: 3, offer: "Voucher giảm 10% cho đơn tiếp theo" },
        { audience: "CUSTOMER", type: "HOLIDAY", name: "Valentine", month: 2, day: 14, daysBefore: 5, offer: "Tặng kèm thiệp + gói quà miễn phí" },
        { audience: "CUSTOMER", type: "HOLIDAY", name: "Quốc tế Phụ nữ", month: 3, day: 8, daysBefore: 5, offer: "Giảm 8% toàn bộ đơn" },
        { audience: "CUSTOMER", type: "HOLIDAY", name: "Phụ nữ Việt Nam", month: 10, day: 20, daysBefore: 5, offer: "Giảm 10% + quà tặng kèm" },
        { audience: "CUSTOMER", type: "HOLIDAY", name: "Giáng sinh", month: 12, day: 24, daysBefore: 7, offer: "Freeship + quà Noel cho đơn từ 500k" },
        { audience: "CUSTOMER", type: "SALE", name: "Sale 10.10", month: 10, day: 10, daysBefore: 3, offer: "Giảm 10% đơn từ 300k" },
        { audience: "CUSTOMER", type: "SALE", name: "Sale 11.11", month: 11, day: 11, daysBefore: 5, offer: "Giảm 11% + freeship" },
        { audience: "CUSTOMER", type: "SALE", name: "Sale 12.12", month: 12, day: 12, daysBefore: 5, offer: "Giảm 12% đơn từ 500k" },
      ],
    });
  }

  if ((await db.customerCampaign.count()) === 0) {
    await db.customerCampaign.create({
      data: {
        name: "Khách sỉ trên 20 triệu / tháng",
        description: "Khách sỉ có tổng đơn trong tháng từ 20.000.000 ₫ trở lên.",
        metric: "MONTHLY_REVENUE",
        threshold: 20_000_000,
        reward: "Chiết khấu thêm 3% cho toàn bộ đơn tháng sau",
        customerType: "WHOLESALE",
      },
    });
  }

  return admin;
}

const rand = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min;
const pick = <T,>(items: T[]) => items[rand(0, items.length - 1)];
const daysAgo = (n: number) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - n);
  return d;
};
const birthdayIn = (days: number, yearsAgo: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return new Date(d.getFullYear() - yearsAgo, d.getMonth(), d.getDate());
};

async function seedDemo() {
  if ((await db.koc.count()) > 0) {
    console.log("Đã có dữ liệu KOC, bỏ qua dữ liệu demo.");
    return;
  }

  const hash = await bcrypt.hash("mkt123", 10);
  const lan = await db.user.upsert({
    where: { username: "lan.mkt" },
    update: {},
    create: { username: "lan.mkt", name: "Nguyễn Thu Lan", role: "MARKETING", passwordHash: hash },
  });
  const huy = await db.user.upsert({
    where: { username: "huy.mkt" },
    update: {},
    create: { username: "huy.mkt", name: "Trần Minh Huy", role: "MARKETING", passwordHash: hash },
  });
  const marketers = [lan, huy];
  const categories = await db.kocCategory.findMany();
  const levels = await db.kocLevel.findMany({ orderBy: { sortOrder: "asc" } });

  const kocSeeds: [string, string, number, string][] = [
    ["demo_linh.review", "Linh Review Đồ Xinh", 284_000, "ACTIVE"],
    ["demo_maianh.beauty", "Mai Anh Beauty", 1_240_000, "ACTIVE"],
    ["demo_thaovy.mom", "Thảo Vy | Mẹ bỉm", 56_300, "ACTIVE"],
    ["demo_bao.unbox", "Bảo Unbox", 8_900, "CONTACTED"],
    ["demo_ngoc.ootd", "Ngọc OOTD", 612_000, "ACTIVE"],
    ["demo_huong.bep", "Bếp nhà Hương", 143_000, "POTENTIAL"],
    ["demo_kien.giadung", "Kiên Gia Dụng", 37_500, "CONTACTED"],
    ["demo_trang.skincare", "Trang Skincare", 22_100, "ACTIVE"],
    ["demo_quynh.daily", "Quỳnh Daily", 4_300, "POTENTIAL"],
    ["demo_phuong.style", "Phương Style", 98_700, "PAUSED"],
  ];

  const kocs = [];
  for (const [i, [channelId, nickname, followers, status]] of kocSeeds.entries()) {
    kocs.push(
      await db.koc.create({
        data: {
          channelId,
          nickname,
          followers,
          following: rand(80, 900),
          likes: BigInt(Math.round(followers * (8 + Math.random() * 20))),
          videos: rand(40, 900),
          bio: "Tài khoản demo",
          status: status as "ACTIVE",
          categoryId: categories[i % categories.length].id,
          levelId: levels.length ? levels[i % levels.length].id : null,
          ownerId: marketers[i % 2].id,
          phone: `09${rand(10000000, 99999999)}`,
          birthday: i === 0 ? birthdayIn(4, 24) : i === 4 ? birthdayIn(12, 27) : birthdayIn(rand(30, 300), rand(20, 32)),
          notes: DEMO_NOTE,
        },
      }),
    );
  }

  const sample = await db.kocCampaign.create({
    data: {
      name: "Gửi mẫu serum mới — tháng này",
      type: "SAMPLE",
      status: "RUNNING",
      description: "Gửi 1 chai serum full-size + kịch bản gợi ý, yêu cầu 1 video ≥ 30s.",
      products: "Serum B5 30ml",
      startDate: daysAgo(20),
      endDate: daysAgo(-25),
      commissionRate: 15,
      budget: 6_000_000,
    },
  });
  const affiliate = await db.kocCampaign.create({
    data: {
      name: "Affiliate thời trang thu đông",
      type: "AFFILIATE",
      status: "RUNNING",
      products: "Áo len, chân váy dạ",
      startDate: daysAgo(45),
      commissionRate: 18,
    },
  });

  const memberStatuses = ["INVITED", "SAMPLE_SENT", "CONTENT_POSTED", "DONE"] as const;
  for (const [i, koc] of kocs.slice(0, 7).entries()) {
    const status = memberStatuses[i % memberStatuses.length];
    await db.kocCampaignMember.create({
      data: {
        campaignId: i % 3 === 2 ? affiliate.id : sample.id,
        kocId: koc.id,
        status,
        sampleProduct: "Serum B5 30ml",
        sampleSentAt: status === "INVITED" ? null : daysAgo(rand(3, 18)),
        trackingCode: status === "INVITED" ? null : `GHN${rand(100000000, 999999999)}`,
        gmv: status === "CONTENT_POSTED" || status === "DONE" ? rand(3, 60) * 500_000 : 0,
        ordersCount: status === "CONTENT_POSTED" || status === "DONE" ? rand(5, 120) : 0,
        cost: rand(1, 4) * 150_000,
      },
    });
  }

  const names = [
    "Phạm Thị Hồng", "Lê Văn Nam", "Đỗ Thu Trang", "Vũ Hải Yến", "Hoàng Minh Tuấn", "Bùi Ngọc Ánh",
    "Đặng Quốc Bảo", "Ngô Thanh Hà", "Trịnh Mỹ Linh", "Phan Đức Long", "Cửa hàng Mỹ phẩm An Nhiên",
    "Shop Mẹ Bắp", "Đại lý Hương Giang", "Lý Kim Chi", "Tạ Quang Vinh", "Mai Phương Thảo",
  ];
  const customers = [];
  for (const [i, name] of names.entries()) {
    const wholesale = name.startsWith("Cửa hàng") || name.startsWith("Shop") || name.startsWith("Đại lý");
    customers.push(
      await db.customer.create({
        data: {
          name,
          phone: `09${rand(10000000, 99999999)}`,
          type: wholesale ? "WHOLESALE" : "RETAIL",
          address: pick(["Q.1, TP.HCM", "Cầu Giấy, Hà Nội", "Hải Châu, Đà Nẵng", "Ninh Kiều, Cần Thơ", "Biên Hòa, Đồng Nai"]),
          birthday: i === 1 ? birthdayIn(2, 30) : i === 5 ? birthdayIn(0, 26) : birthdayIn(rand(15, 340), rand(22, 45)),
          source: pick(["Facebook", "Zalo", "TikTok", "Giới thiệu"]),
          ownerId: marketers[i % 2].id,
          note: DEMO_NOTE,
        },
      }),
    );
  }

  const products: [string, number][] = [
    ["Serum B5 30ml", 289_000],
    ["Kem chống nắng 50ml", 245_000],
    ["Sữa rửa mặt 150ml", 159_000],
    ["Combo dưỡng ẩm", 520_000],
    ["Mặt nạ ngủ 80g", 199_000],
  ];

  let seq = 1;
  for (let day = 59; day >= 0; day--) {
    const count = rand(1, 4);
    for (let n = 0; n < count; n++) {
      const customer = pick(customers);
      const wholesale = customer.type === "WHOLESALE";
      const lines = Array.from({ length: rand(1, 3) }, () => {
        const [productName, price] = pick(products);
        return { productName, price, quantity: wholesale ? rand(20, 80) : rand(1, 3) };
      });
      const subtotal = lines.reduce((s, l) => s + l.price * l.quantity, 0);
      const shippingFee = wholesale ? 0 : 30_000;
      const discount = wholesale ? Math.round(subtotal * 0.15) : 0;
      const status = day > 6 ? pick(["DELIVERED", "DELIVERED", "DELIVERED", "CANCELLED", "RETURNED"]) : pick(["NEW", "CONFIRMED", "SHIPPING", "DELIVERED"]);
      await db.order.create({
        data: {
          code: `DN${String(seq++).padStart(5, "0")}`,
          orderDate: daysAgo(day),
          customerId: customer.id,
          customerName: customer.name,
          phone: customer.phone,
          address: customer.address,
          channel: pick(["Facebook", "Zalo", "Zalo", "Gọi điện", "TikTok"]),
          paymentMethod: wholesale ? "TRANSFER" : "COD",
          status: status as "DELIVERED",
          subtotal,
          shippingFee,
          discount,
          total: subtotal + shippingFee - discount,
          kocId: Math.random() < 0.25 ? pick(kocs).id : null,
          ownerId: customer.ownerId,
          note: DEMO_NOTE,
          items: { create: lines },
        },
      });
    }
  }

  const reasons = [
    ["COMPLAINT", "Giao thiếu hàng"],
    ["COMPLAINT", "Sản phẩm bị móp hộp"],
    ["SWAP", "Khách gửi trả hàng giả / hàng khác"],
    ["SWAP", "Hàng hoàn bị tráo vỏ hộp rỗng"],
    ["RETURN", "Khách đổi màu"],
  ] as const;
  for (let i = 0; i < 8; i++) {
    const [type, reason] = pick([...reasons]);
    const customer = pick(customers);
    await db.orderIssue.create({
      data: {
        type,
        reason,
        status: pick(["OPEN", "PROCESSING", "RESOLVED", "RESOLVED"]),
        issueDate: daysAgo(rand(0, 30)),
        platform: pick(["TikTok Shop", "TikTok Shop", "Shopee", "Đơn ngoài"]),
        orderCode: `5780${rand(10000000, 99999999)}`,
        customerId: customer.id,
        customerName: customer.name,
        phone: customer.phone,
        amount: rand(1, 12) * 100_000,
        ownerId: customer.ownerId,
        description: DEMO_NOTE,
      },
    });
  }

  console.log("Đã tạo dữ liệu demo. Tài khoản marketing: lan.mkt / mkt123, huy.mkt / mkt123");
}

async function main() {
  await seedBase();
  console.log(
    process.env.ADMIN_PASSWORD
      ? `Tài khoản admin: ${adminUsername}`
      : `Tài khoản admin: ${adminUsername} / admin123 (đổi mật khẩu ngay sau khi đăng nhập)`,
  );
  if (withDemo) await seedDemo();
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
