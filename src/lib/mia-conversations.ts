import { firebaseData } from "@/lib/firebase-data";
import type { MiaRecipe, MiaTurn } from "@/hooks/use-mia";

export type SavedMiaConversation = {
  id: string;
  user_id: string;
  title: string;
  turns: MiaTurn[];
  recipeContext: MiaRecipe | null;
  created_at: string;
  updated_at: string;
};

function sanitizeTurn(turn: MiaTurn) {
  return {
    id: turn.id,
    question: turn.question.slice(0, 4000),
    answer: turn.answer.slice(0, 8000),
    ...(turn.error ? { error: turn.error.slice(0, 400) } : {}),
  };
}

function deriveTitle(turns: MiaTurn[]): string {
  const firstQuestion = turns.find((t) => t.question.trim())?.question.trim();
  if (!firstQuestion) return "Kitchen chat";
  return firstQuestion.length > 64 ? `${firstQuestion.slice(0, 61)}…` : firstQuestion;
}

export async function listMiaConversations(userId: string): Promise<SavedMiaConversation[]> {
  const { data } = await firebaseData.from("conversations").select("*");
  const items = (Array.isArray(data) ? data : []) as SavedMiaConversation[];
  return items
    .filter((item) => item.user_id === userId || !item.user_id)
    .sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""))
    .slice(0, 30);
}

export async function loadMiaConversation(
  userId: string,
  conversationId: string,
): Promise<SavedMiaConversation | null> {
  const { data } = await firebaseData
    .from("conversations")
    .select("*")
    .eq("id", conversationId)
    .maybeSingle();
  return (data ?? null) as SavedMiaConversation | null;
}

export async function saveMiaConversation(params: {
  userId: string;
  conversationId: string;
  turns: MiaTurn[];
  recipeContext?: MiaRecipe | null;
  createdAt?: string;
}): Promise<SavedMiaConversation> {
  const now = new Date().toISOString();
  const trimmedTurns = params.turns
    .filter((t) => t.question.trim())
    .slice(-50)
    .map(sanitizeTurn);

  const payload: SavedMiaConversation = {
    id: params.conversationId,
    user_id: params.userId,
    title: deriveTitle(params.turns),
    turns: trimmedTurns,
    recipeContext: params.recipeContext ?? null,
    created_at: params.createdAt ?? now,
    updated_at: now,
  };

  const { error } = await firebaseData.from("conversations").upsert(payload, { onConflict: "id" });
  if (error) throw error;
  return payload;
}

export async function deleteMiaConversation(userId: string, conversationId: string) {
  await firebaseData.from("conversations").deleteById(conversationId);
}
