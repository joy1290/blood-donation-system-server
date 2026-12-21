
import { betterAuth } from "better-auth";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { MongoClient, ObjectId } from "mongodb";
import bcrypt from "bcryptjs";
import "dotenv/config";

const client = new MongoClient(process.env.MONGODB_URI);
const db = client.db(process.env.DB_NAME);

export const auth = betterAuth({
  baseURL:
  process.env.BETTER_AUTH_URL || "http://localhost:5000",

  database: mongodbAdapter(db),

  emailAndPassword: {
    enabled: true,

    password: {
      hash: async (password) => {
        return bcrypt.hash(password, 10);
      },

      verify: async ({ hash, password }) => {
        return bcrypt.compare(password, hash);
      },
    },
  },

  user: {
    modelName: "betterAuthUsers",
  },

  account: {
    modelName: "betterAuthAccounts",
  },

  session: {
    modelName: "betterAuthSessions",
  },

  verification: {
    modelName: "betterAuthVerifications",
  },

  trustedOrigins: [
  "http://localhost:3000",
  "https://blood-donation-system-client.vercel.app",
],

advanced: {
  database: {
    generateId: () => new ObjectId().toHexString(),
  },

  defaultCookieAttributes: {
    sameSite:
      process.env.NODE_ENV === "production" ? "none" : "lax",
    secure: process.env.NODE_ENV === "production",
    httpOnly: true,
    path: "/",
  },
},
});
