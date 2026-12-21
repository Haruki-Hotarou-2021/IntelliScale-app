import { handleAiRules, type ApiRequest, type ApiResponse } from './_lib/ai-handlers.ts';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  await handleAiRules(req, res);
}
