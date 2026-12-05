
const { PrismaClient } = require('@prisma/client');
const { signSession } = require('./src/lib/session');
const { passwordVersion } = require('./src/lib/auth');

async function main() {
  const prisma = new PrismaClient();
  const user = await prisma.user.findFirst({ where: { active: true } });
  const token = await signSession({
    userId: user.id,
    role: user.role,
    pv: passwordVersion(user.passwordHash)
  });
  console.log('COOKIE: mkt_session=' + token);
}
main().catch(console.error);
