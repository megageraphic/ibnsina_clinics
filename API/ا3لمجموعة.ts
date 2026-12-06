import { serve } from "https://deno.land/std@0.208.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const GREEN_API_URL =
  Deno.env.get("GREEN_API_URL") ||
  Deno.env.get("GREEN_API_BASE_URL") ||
  "https://api.green-api.com";

const GREEN_ID_INSTANCE =
  Deno.env.get("GREEN_ID_INSTANCE") ||
  Deno.env.get("GREEN_INSTANCE_ID") ||
  Deno.env.get("ID_INSTANCE") ||
  "";

const GREEN_API_TOKEN_INSTANCE =
  Deno.env.get("GREEN_API_TOKEN_INSTANCE") ||
  Deno.env.get("GREEN_TOKEN_INSTANCE") ||
  Deno.env.get("GREEN_API_TOKEN") ||
  Deno.env.get("API_TOKEN_INSTANCE") ||
  "";

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function normalizeEgyptChatId(rawPhone: string): { digits: string; chatId: string } {
  const cleaned = String(rawPhone || "").replace(/@.*$/, "").replace(/\D/g, "");
  if (!cleaned) return { digits: "", chatId: "" };

  let normalized = cleaned;
  if (normalized.startsWith("0020")) {
    normalized = normalized.slice(2);
  }
  if (normalized.startsWith("0") && normalized.length === 11) {
    normalized = "2" + normalized;
  } else if (normalized.length === 10 && normalized.startsWith("1")) {
    normalized = "20" + normalized;
  }
  return { digits: normalized, chatId: `${normalized}@c.us` };
}

function base64ToBlob(base64Input: string, fallbackMime = "image/png"): { blob: Blob; mimeType: string } {
  const trimmed = String(base64Input || "").trim();
  const dataUrlMatch = trimmed.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s);
  const mimeType = dataUrlMatch ? dataUrlMatch[1] : fallbackMime;
  const rawBase64 = dataUrlMatch ? dataUrlMatch[2] : trimmed;

  const binaryString = atob(rawBase64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return { blob: new Blob([bytes], { type: mimeType }), mimeType };
}

async function sendGreenWhatsAppFileByUrl(params: {
  chatId: string;
  urlFile: string;
  fileName: string;
  caption: string;
}) {
  if (!GREEN_ID_INSTANCE || !GREEN_API_TOKEN_INSTANCE) {
    throw new Error("GREEN_API_CREDENTIALS_MISSING");
  }

  const endpoint = `${GREEN_API_URL.replace(/\/+$/, "")}/waInstance${GREEN_ID_INSTANCE}/sendFileByUrl/${GREEN_API_TOKEN_INSTANCE}`;
  const resp = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chatId: params.chatId,
      urlFile: params.urlFile,
      fileName: params.fileName,
      caption: params.caption,
    }),
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.message || `GREEN_SEND_FILE_BY_URL_FAILED_${resp.status}`);
  }
  return data;
}

async function sendGreenWhatsAppFileByUpload(params: {
  chatId: string;
  imageBase64: string;
  fileName: string;
  caption: string;
}) {
  if (!GREEN_ID_INSTANCE || !GREEN_API_TOKEN_INSTANCE) {
    throw new Error("GREEN_API_CREDENTIALS_MISSING");
  }

  const { blob } = base64ToBlob(params.imageBase64);
  const formData = new FormData();
  formData.append("chatId", params.chatId);
  formData.append("fileName", params.fileName);
  if (params.caption) {
    formData.append("caption", params.caption);
  }
  formData.append("file", blob, params.fileName);

  const endpoint = `${GREEN_API_URL.replace(/\/+$/, "")}/waInstance${GREEN_ID_INSTANCE}/sendFileByUpload/${GREEN_API_TOKEN_INSTANCE}`;
  const resp = await fetch(endpoint, {
    method: "POST",
    body: formData,
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.message || `GREEN_SEND_FILE_BY_UPLOAD_FAILED_${resp.status}`);
  }
  return data;
}

async function sendGreenWhatsAppText(params: { chatId: string; message: string }) {
  if (!GREEN_ID_INSTANCE || !GREEN_API_TOKEN_INSTANCE) {
    throw new Error("GREEN_API_CREDENTIALS_MISSING");
  }

  const endpoint = `${GREEN_API_URL.replace(/\/+$/, "")}/waInstance${GREEN_ID_INSTANCE}/sendMessage/${GREEN_API_TOKEN_INSTANCE}`;
  const resp = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chatId: params.chatId,
      message: params.message,
    }),
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.message || `GREEN_SEND_MESSAGE_FAILED_${resp.status}`);
  }
  return data;
}

async function handleListCsMessages(body: Record<string, unknown>) {
  const branchId = String(body?.branchId ?? "all").trim();

  let query = supabase
    .from("whatsapp_cs_messages")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(400);

  if (branchId && branchId !== "all") {
    query = query.eq("branch_id", branchId);
  }

  const { data, error } = await query;
  if (error) {
    return jsonResponse({ ok: false, error: error.message }, 500);
  }

  return jsonResponse({ ok: true, messages: data ?? [] });
}

async function handleReplyFromCs(body: Record<string, unknown>) {
  const branchId = String(body?.branchId ?? "").trim() || "1";
  const rawPhone = String(body?.customerPhone ?? "").trim();
  const replyText = String(body?.replyText ?? "").trim();
  const imageUrl = String(body?.imageUrl ?? "").trim();
  const imageBase64 = String(body?.imageBase64 ?? "").trim();
  const fileName =
    String(body?.fileName ?? "").trim() || (imageUrl ? "image.jpg" : "image.png");

  const { digits, chatId } = normalizeEgyptChatId(rawPhone);
  const hasImage = Boolean(imageUrl || imageBase64);

  if (!digits || (!replyText && !hasImage)) {
    return jsonResponse(
      { ok: false, error: "CUSTOMER_PHONE_OR_CONTENT_REQUIRED" },
      400
    );
  }

  const isPlaceholderCaption =
    replyText.startsWith("📷 ") && !replyText.includes("\n");
  const cleanCaption = isPlaceholderCaption ? "" : replyText;

  let greenResult: unknown;

  if (imageUrl) {
    greenResult = await sendGreenWhatsAppFileByUrl({
      chatId,
      urlFile: imageUrl,
      fileName,
      caption: cleanCaption,
    });
  } else if (imageBase64) {
    greenResult = await sendGreenWhatsAppFileByUpload({
      chatId,
      imageBase64,
      fileName,
      caption: cleanCaption,
    });
  } else {
    greenResult = await sendGreenWhatsAppText({
      chatId,
      message: replyText,
    });
  }

  const storedText =
    replyText || (imageUrl ? `📷 ${imageUrl}` : `📷 ${fileName}`);

  const insertPayload: Record<string, unknown> = {
    branch_id: branchId,
    customer_phone: digits,
    customer_chat_id: chatId,
    direction: "out",
    message_text: storedText,
    created_at: new Date().toISOString(),
  };

  if (imageUrl) {
    insertPayload.image_url = imageUrl;
  }

  const { data: insertedRows, error: dbError } = await supabase
    .from("whatsapp_cs_messages")
    .insert(insertPayload)
    .select();

  if (dbError && imageUrl && String(dbError.message || "").includes("image_url")) {
    delete insertPayload.image_url;
    const retryInsert = await supabase
      .from("whatsapp_cs_messages")
      .insert(insertPayload)
      .select();

    if (retryInsert.error) {
      return jsonResponse(
        { ok: false, error: retryInsert.error.message, green: greenResult },
        500
      );
    }

    return jsonResponse({
      ok: true,
      green: greenResult,
      message: retryInsert.data?.[0] ?? null,
    });
  }

  if (dbError) {
    return jsonResponse(
      { ok: false, error: dbError.message, green: greenResult },
      500
    );
  }

  return jsonResponse({
    ok: true,
    green: greenResult,
    message: insertedRows?.[0] ?? null,
  });
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method === "GET") {
    return jsonResponse({ ok: true, service: "dynamic-api", status: "ready" });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body?.action ?? "").trim();

    if (action === "list_cs_messages") {
      return await handleListCsMessages(body);
    }

    if (action === "reply_from_cs") {
      return await handleReplyFromCs(body);
    }

    return jsonResponse(
      { ok: false, error: "UNSUPPORTED_ACTION", action },
      400
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return jsonResponse({ ok: false, error: message }, 500);
  }
});