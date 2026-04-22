import type { z } from "zod";
import type { TemplateCategory } from "../types";

export interface EmailTemplate<TContext extends z.ZodTypeAny = z.ZodTypeAny> {
  name: string;
  category: TemplateCategory;
  subject: (context: z.infer<TContext>) => string;
  schema: TContext;
  render: (context: z.infer<TContext>) => { html: string; text: string };
}

export function createTemplate<TContext extends z.ZodTypeAny>(
  name: string,
  category: TemplateCategory,
  schema: TContext,
  subject: (context: z.infer<TContext>) => string,
  render: (context: z.infer<TContext>) => { html: string; text: string }
): EmailTemplate<TContext> {
  return {
    name,
    category,
    schema,
    subject: (context: z.infer<TContext>) => {
      const validated = schema.parse(context);
      return subject(validated);
    },
    render: (context: z.infer<TContext>) => {
      const validated = schema.parse(context);
      return render(validated);
    },
  };
}
