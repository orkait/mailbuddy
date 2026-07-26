import { z } from "zod";
import { sanitizeUrl } from "./utils/html";

export const EmailAddressSchema = z.string().email();

/** z.string().url() accepts any parseable scheme, including javascript: and data:. */
export const HttpUrlSchema = z
  .string()
  .url()
  .refine((value) => sanitizeUrl(value) !== "", { message: "must be an http(s) url" });

export const BaseEmailSchema = z.object({
  to: z.union([EmailAddressSchema, z.array(EmailAddressSchema).min(1)]),
  from: EmailAddressSchema.or(z.string().min(1)),
  subject: z.string().min(1),
  html: z.string().min(1),
  text: z.string().optional(),
  replyTo: z.string().optional(),
  cc: z.union([EmailAddressSchema, z.array(EmailAddressSchema)]).optional(),
  bcc: z.union([EmailAddressSchema, z.array(EmailAddressSchema)]).optional(),
  headers: z.record(z.string()).optional(),
  tags: z.array(z.object({ name: z.string(), value: z.string() })).optional(),
});

export type EmailData = z.infer<typeof BaseEmailSchema>;

export const EmailResultSchema = z.object({
  success: z.boolean(),
  messageId: z.string().optional(),
  error: z.string().optional(),
  provider: z.string(),
});

export type EmailResult = z.infer<typeof EmailResultSchema>;

export type TemplateContext = Record<string, unknown>;

export type TemplateCategory = "transactional" | "marketing";
