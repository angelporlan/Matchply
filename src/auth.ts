import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { db } from "./db";
import { users } from "./db/schema";
import { eq } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { createAuditLog } from "@/lib/audit";
import { cookies, type UnsafeUnwrappedCookies } from "next/headers";
import { consumeRateLimit, RateLimitError } from "@/lib/rate-limit";
import { seedGoogleProfilePhoto } from '@/lib/avatar/profile';
import { log } from '@/lib/logger';


export const { handlers, auth, signIn, signOut, unstable_update } = NextAuth({
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    }),
    Credentials({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" }
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null;
        
        const emailStr = credentials.email as string;
        const passwordStr = credentials.password as string;

        try {
          consumeRateLimit(`login:${emailStr.toLowerCase()}`, 10, 10 * 60_000);
        } catch (error) {
          if (error instanceof RateLimitError) return null;
          throw error;
        }

        const [user] = await db.select({
          id: users.id,
          name: users.name,
          email: users.email,
          image: users.image,
          role: users.role,
          passwordHash: users.passwordHash,
        }).from(users).where(eq(users.email, emailStr)).limit(1);
        if (!user || !user.passwordHash) return null;
        
        const isValid = await bcrypt.compare(passwordStr, user.passwordHash);
        if (!isValid) return null;
        
        return {
          id: user.id,
          name: user.name,
          email: user.email,
          image: user.image,
          role: user.role,
        };
      }
    })
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === "google") {
        if (!user.email || profile?.email_verified !== true || profile.email !== user.email) return false;
        try {
          const [existingUser] = await db
            .select({ id: users.id, role: users.role })
            .from(users)
            .where(eq(users.email, user.email))
            .limit(1);

          if (!existingUser) {
            const [newUser] = (await db
              .insert(users)
              .values({
                name: user.name || "Usuario de Google",
                email: user.email,
                image: user.image || null,
                role: "user",
                subscriptionStatus: "none",
              })
              .returning()) as any[];
            user.id = newUser.id;
            (user as any).role = newUser.role;

            // Log de auditoría para registro por Google OAuth
            await createAuditLog("user_register", newUser.id, newUser.email, {
              name: newUser.name,
              method: "google_oauth"
            });
            try {
              (cookies() as unknown as UnsafeUnwrappedCookies).set('matchply_signup_completed', 'google', {
                path: '/',
                maxAge: 10 * 60,
                sameSite: 'lax',
                httpOnly: false,
              });
            } catch {
              // Signup already succeeded. Losing the one-shot beacon must not fail OAuth.
            }
          } else {
            const storedProfile = await seedGoogleProfilePhoto(existingUser.id, user.image);
            user.id = existingUser.id;
            user.image = storedProfile?.image || null;
            user.name = storedProfile?.name || user.name;
            (user as any).role = existingUser.role;
          }
        } catch (error) {
          log({ event: 'google_oauth_link_failed', level: 'error' });
          return false;
        }
      }

      if (user && user.id && user.email) {
        const { recordLoginAt } = await import('@/lib/user-activity');
        await recordLoginAt(user.id);
        await createAuditLog("user_login", user.id, user.email, {
          provider: account?.provider || "credentials"
        });
      }

      return true;
    },
    async jwt({ token, user, trigger }) {
      if (user) {
        token.id = user.id;
        token.role = (user as any).role || 'user';
        token.picture = user.image || null;
        token.name = user.name;
      } else if (trigger === 'update' && token.id) {
        // Session updates must use persisted values, never client-supplied profile fields.
        const [stored] = await db.select({ image: users.image, name: users.name }).from(users).where(eq(users.id, token.id as string)).limit(1);
        if (stored) {
          token.picture = stored.image;
          token.name = stored.name;
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (token && session.user) {
        session.user.id = token.id as string;
        (session.user as any).role = token.role as string;
      }
      return session;
    }
  },
  session: { strategy: "jwt" },
  secret: process.env.NEXTAUTH_SECRET,
  pages: {
    signIn: "/login",
    signOut: "/logout",
  }
});
