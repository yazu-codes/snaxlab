import NextAuth, { type DefaultSession } from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import type { EmailConfig } from "next-auth/providers/email";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { sendEmail } from "@/lib/email";
import { t } from "@/lib/i18n";
import { clearFailures, recordFailure, tooManyAttempts, verifyPassword } from "@/lib/password";

type Role = "PARENT" | "STAFF" | "OWNER";

declare module "next-auth" {
  interface Session {
    user: { id: string; role: Role; lang: "bg" | "en" } & DefaultSession["user"];
  }
}

const ownerEmails = (process.env.OWNER_EMAILS ?? "")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

/** Magic-link email provider that sends through Resend (or logs in dev). */
const MagicLink: EmailConfig = {
  id: "email",
  type: "email",
  name: "Email",
  maxAge: 24 * 60 * 60,
  from: process.env.EMAIL_FROM ?? "SNAX Lab <onboarding@resend.dev>",
  options: {},
  async sendVerificationRequest({ identifier, url }) {
    const d = t("bg");
    const e = t("en");
    await sendEmail({
      to: identifier,
      subject: `${d.email.loginSubject} / ${e.email.loginSubject}`,
      text: `${d.email.loginBody}\n${url}\n\n${e.email.loginBody}\n${url}`,
      html: `<p>${d.email.loginBody}<br><a href="${url}">${url}</a></p><p style="color:#666">${e.email.loginBody}</p>`,
    });
  },
};

/**
 * Password sign-in for the owner emails only (OWNER_EMAILS). The password is
 * never stored: ADMIN_PASSWORD_HASH holds a scrypt hash, set by
 * setup-railway.bat. Parents and staff keep using email links / Google.
 */
const AdminPassword = Credentials({
  id: "admin-password",
  name: "Admin password",
  credentials: { email: {}, password: {} },
  async authorize(creds, req) {
    const email = String(creds?.email ?? "").trim().toLowerCase();
    const password = String(creds?.password ?? "");
    const ip = req?.headers?.get?.("x-forwarded-for")?.split(",")[0]?.trim() ?? "?";
    const key = `${email}|${ip}`;
    if (!email || !password || tooManyAttempts(key)) return null;
    const ok = ownerEmails.includes(email) && verifyPassword(password, process.env.ADMIN_PASSWORD_HASH);
    if (!ok) {
      recordFailure(key);
      return null;
    }
    clearFailures(key);
    let [u] = await db.select().from(s.users).where(eq(s.users.email, email));
    if (!u) [u] = await db.insert(s.users).values({ email, role: "OWNER", emailVerified: new Date() }).returning();
    else if (u.role !== "OWNER") await db.update(s.users).set({ role: "OWNER" }).where(eq(s.users.id, u.id));
    return { id: u.id, email: u.email, name: u.name };
  },
});

export const passwordLoginEnabled = Boolean(process.env.ADMIN_PASSWORD_HASH) && ownerEmails.length > 0;
export const googleEnabled = Boolean(process.env.AUTH_GOOGLE_ID);

const providers = [
  MagicLink,
  ...(passwordLoginEnabled ? [AdminPassword] : []),
  ...(googleEnabled ? [Google({ allowDangerousEmailAccountLinking: true })] : []),
];

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: DrizzleAdapter(db, {
    usersTable: s.users,
    accountsTable: s.accounts,
    sessionsTable: s.sessions,
    verificationTokensTable: s.verificationTokens,
  }),
  providers,
  // Password sign-in requires JWT sessions in Auth.js. Role and language are
  // re-read from the database on every request (see `jwt`), so role changes
  // still apply immediately.
  session: { strategy: "jwt", maxAge: 30 * 24 * 60 * 60 },
  pages: { signIn: "/login", verifyRequest: "/login/check" },
  trustHost: true,
  events: {
    async signIn({ user }) {
      // Promote configured owner emails on every sign-in.
      if (user.email && user.id && ownerEmails.includes(user.email.toLowerCase())) {
        await db.update(s.users).set({ role: "OWNER" }).where(eq(s.users.id, user.id));
      }
    },
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user?.id) token.uid = user.id;
      const uid = (token.uid as string | undefined) ?? token.sub;
      if (!uid) return token;
      const [u] = await db
        .select({ role: s.users.role, lang: s.users.lang, email: s.users.email })
        .from(s.users)
        .where(eq(s.users.id, uid));
      if (!u) return null; // user deleted → signed out
      token.uid = uid;
      token.role = u.role;
      token.lang = u.lang;
      token.email = u.email;
      return token;
    },
    async session({ session, token }) {
      session.user.id = token.uid as string;
      session.user.role = token.role as Role;
      session.user.lang = token.lang as "bg" | "en";
      if (token.email) session.user.email = token.email as string;
      return session;
    },
  },
});
