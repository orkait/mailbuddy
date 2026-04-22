import { okResponse } from "../utils/response";
import { listTemplates } from "../templates/registry";

export async function handleListTemplates(_request: Request, headers: Record<string, string>): Promise<Response> {
  return okResponse({ templates: listTemplates() }, headers);
}
