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

const EnvSchema = z
  .object({
    NODE_ENV: z.string().default("development"),
    HOST: z.string().default("0.0.0.0"),
    PORT: z.coerce.number().default(4444),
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
    DATABASE_URL: z.string().min(1).default("file:./local.db"),
    DATABASE_AUTH_TOKEN: z.string().optional(),
    JWT_SECRET: z.string().min(16).default("dev-only-secret-change-me-123456"),
    JWT_EXPIRES_IN: z.string().default("7d"),
    CORS_ORIGIN: z.string().default(DEFAULT_CORS_ORIGINS),
  })
  .superRefine((input, ctx) => {
    if (input.NODE_ENV === "production" && input.JWT_SECRET.startsWith("dev-only")) {
      ctx.addIssue({
        code: z.ZodIssueCode.invalid_type,
        expected: "string",
        received: "undefined",
        path: ["JWT_SECRET"],
        message: "Set a real JWT_SECRET when NODE_ENV is 'production'",
      });
    }
    if (input.NODE_ENV === "production" && !input.DATABASE_AUTH_TOKEN && !input.DATABASE_URL.startsWith("file:")) {
      ctx.addIssue({
        code: z.ZodIssueCode.invalid_type,
        expected: "string",
        received: "undefined",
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
