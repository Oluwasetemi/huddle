/* eslint-disable node/no-process-env */
import { config } from "dotenv";
import { expand } from "dotenv-expand";
import path from "node:path";
import { z } from "zod";

expand(
  config({
    path: path.resolve(
      process.cwd(),
      process.env.NODE_ENV === "test" ? ".env.test" : ".env",
    ),
  }),
);

const DEFAULT_CORS_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:3000",
  "https://*.vercel.app",
  "https://*.netlify.app",
].join(",");

const DEFAULT_DATABASE_URL = "file:./local.db";
const DEFAULT_JWT_SECRET = "dev-only-secret-change-me-123456";
const JWT_TTL_REGEX = /^\d+[smhd]?$/i;

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    HOST: z.string().min(1).default("0.0.0.0"),
    PORT: z.coerce.number().int().min(1).max(65535).default(4444),
    LOG_LEVEL: z
      .enum([
        "fatal",
        "error",
        "warn",
        "info",
        "debug",
        "trace",
        "silent",
      ])
      .default("info"),
    DATABASE_URL: z.string().min(1).default(DEFAULT_DATABASE_URL),
    DATABASE_AUTH_TOKEN: z.string().optional(),
    JWT_SECRET: z.string().min(16).default(DEFAULT_JWT_SECRET),
    JWT_EXPIRES_IN: z
      .string()
      .trim()
      .regex(JWT_TTL_REGEX, "Must be a positive duration like 7d, 24h, 30m, or 3600s")
      .default("7d"),
    CORS_ORIGIN: z.string().default(DEFAULT_CORS_ORIGINS),
    APP_COMMIT_SHA: z.string().optional(),
  })
  .superRefine((input, ctx) => {
    if (
      input.NODE_ENV === "production"
      && (input.JWT_SECRET === DEFAULT_JWT_SECRET
        || input.JWT_SECRET.startsWith("dev-only")
        || input.JWT_SECRET.startsWith("test-only"))
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["JWT_SECRET"],
        message: "Set a real JWT_SECRET when NODE_ENV is 'production'",
      });
    }
    if (
      input.NODE_ENV === "production"
      && (!process.env.DATABASE_URL || input.DATABASE_URL === DEFAULT_DATABASE_URL)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["DATABASE_URL"],
        message: "Set an explicit DATABASE_URL when NODE_ENV is 'production'",
      });
    }
    if (input.NODE_ENV === "production" && !input.DATABASE_AUTH_TOKEN && !input.DATABASE_URL.startsWith("file:")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["DATABASE_AUTH_TOKEN"],
        message: "Must be set when NODE_ENV is 'production' with a remote DB",
      });
    }
  });

export type env = z.infer<typeof EnvSchema>;

const { data: env, error } = EnvSchema.safeParse(process.env);

if (error) {
  console.error("❌ Invalid env:");
  console.error(JSON.stringify(error.flatten().fieldErrors, null, 2));
  process.exit(1);
}

export default env!;
