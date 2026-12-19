import NextAuth, { type DefaultSession } from "next-auth";
import Google from "next-auth/providers/google";
import type { EmailConfig } from "next-auth/providers/email";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { sendEmail } from "@/lib/email";
import { t } from "@/lib/i18n";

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
  from: process.env.EMAIL_FROM ?? "SNAX Lab <hello@snaxlab.bg>",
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

const providers = [MagicLink, ...(process.env.AUTH_GOOGLE_ID ? [Google({ allowDangerousEmailAccountLinking: true })] : [])];

export const googleEnabled = Boolean(process.env.AUTH_GOOGLE_ID);

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: DrizzleAdapter(db, {
    usersTable: s.users,
    accountsTable: s.accounts,
    sessionsTable: s.sessions,
    verificationTokensTable: s.verificationTokens,
  }),
  providers,
  session: { strategy: "database" },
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
    async session({ session, user }) {
      const u = user as unknown as { id: string; role: Role; lang: "bg" | "en" };
      session.user.id = u.id;
      session.user.role = u.role;
      session.user.lang = u.lang;
      return session;
    },
  },
});
