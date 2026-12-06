import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

function cleanEnvValue(val: string | undefined, fallback: string): string {
  const cleaned = (val ?? fallback)
    .trim()
    .replace(/^[\[\s"'`]+|[\]\s"'`]+$/g, "");
  return cleaned || fallback;
}

const SUPABASE_URL = cleanEnvValue(
  Deno.env.get("SUPABASE_URL"),
  "https://hccfyceytpzsbahbxbrx.supabase.co"
);

const SUPABASE_SERVICE_ROLE_KEY = cleanEnvValue(
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  "sb_secret_wurkOpbuqFk4s-GFiqvDOQ_NsjiKq_x"
);

const supabase =
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
    : null;

const TELEGRAM_BOT_TOKEN = cleanEnvValue(
  Deno.env.get("TELEGRAM_BOT_TOKEN"),
  "9088609931:AAFddQLqWKSLk85Wgg8G3cJROi6QzK7Ktio"
);

const RAW_ADMIN_CHAT_ID = cleanEnvValue(
  Deno.env.get("ADMIN_CHAT_ID") || Deno.env.get("TELEGRAM_CHAT_ID"),
  "5847571012"
);

const RAW_GREEN_API_URL = cleanEnvValue(
  Deno.env.get("GREEN_API_URL"),
  "https://7107.api.greenapi.com"
).replace(/\/+$/, "");

const GREEN_ID_INSTANCE = cleanEnvValue(
  Deno.env.get("GREEN_ID_INSTANCE"),
  "710722823640"
);

const GREEN_API_TOKEN = cleanEnvValue(
  Deno.env.get("GREEN_API_TOKEN"),
  "f2bc508433b74e499662e91550e27b64c0af8d455d0f4956a2"
);

const SCHEDULE_CSV_URL = cleanEnvValue(Deno.env.get("SCHEDULE_CSV_URL"), "");

const COMPANY_MAIN_WHATSAPP = cleanEnvValue(
  Deno.env.get("COMPANY_MAIN_WHATSAPP"),
  "01283853231"
);

const SHARED_CS_PHONE = cleanEnvValue(
  Deno.env.get("CS_CHAT_WHATSAPP") || Deno.env.get("HIDDEN_CS_WHATSAPP"),
  "01140511965"
);

interface CsBranchConfig {
  id: string;
  name: string;
  hiddenCsPhone: string;
}

const CS_BRANCHES: Record<string, CsBranchConfig> = {
  "1": {
    id: "1",
    name: "مركز العيادات",
    hiddenCsPhone: cleanEnvValue(
      Deno.env.get("BRANCH_1_CS_PHONE"),
      SHARED_CS_PHONE
    ),
  },
  "2": {
    id: "2",
    name: "عيادات مستشفى ابن سينا",
    hiddenCsPhone: cleanEnvValue(
      Deno.env.get("BRANCH_2_CS_PHONE"),
      SHARED_CS_PHONE
    ),
  },
};

const SESSION_TIMEOUT_MINUTES =
  Number(cleanEnvValue(Deno.env.get("SESSION_TIMEOUT_MINUTES"), "5")) || 5;
const SESSION_TIMEOUT_MS = SESSION_TIMEOUT_MINUTES * 60 * 1000;

type SessionStep =
  | "MAIN_MENU"
  | "CLINIC_CENTER_MENU"
  | "HOSPITAL_CLINICS_MENU"
  | "BOOKING_AWAITING_DETAILS"
  | "CS_BRANCH_SELECT"
  | "CS_CHAT_SESSION";

interface UserSession {
  step: SessionStep;
  csBranchId: string;
  updatedAt: number;
  expiresAt: number;
}

const memorySessions = new Map<string, UserSession>();

function normalizeDigits(input: string): string {
  const arabicMap: Record<string, string> = {
    "٠": "0",
    "١": "1",
    "٢": "2",
    "٣": "3",
    "٤": "4",
    "٥": "5",
    "٦": "6",
    "٧": "7",
    "٨": "8",
    "٩": "9",
  };
  return String(input ?? "")
    .replace(/[٠-٩]/g, (d) => arabicMap[d] ?? d)
    .trim();
}

function toWhatsAppChatId(phoneOrChatId: string): string {
  const trimmed = normalizeDigits(String(phoneOrChatId || "")).trim();
  if (!trimmed) {
    throw new Error("رقم العميل فارغ");
  }

  if (
    trimmed.endsWith("@lid") ||
    trimmed.endsWith("@g.us") ||
    trimmed.endsWith("@c.us")
  ) {
    return trimmed;
  }

  let digits = trimmed.replace(/\D/g, "");
  if (!digits) {
    throw new Error("رقم العميل غير صحيح");
  }

  if (digits.length === 11 && digits.startsWith("01")) {
    digits = "20" + digits.slice(1);
  } else if (digits.length === 10 && digits.startsWith("1")) {
    digits = "20" + digits;
  }

  if (digits.length < 10 || digits.length > 15) {
    throw new Error(`صيغة رقم العميل غير صحيحة: ${trimmed}`);
  }

  return `${digits}@c.us`;
}

function extractEgyptianMobile(chatId: string): string {
  if (chatId.endsWith("@lid")) return chatId;
  const digits = normalizeDigits(chatId)
    .replace(/@.*$/, "")
    .replace(/\D/g, "");
  if (digits.startsWith("20") && digits.length >= 12) {
    return "0" + digits.slice(2, 12);
  }
  if (digits.length === 11 && digits.startsWith("01")) return digits;
  return digits;
}

function formatWaMeLinkFromChatId(chatId: string): string {
  if (chatId.endsWith("@lid")) return "";
  const digits = normalizeDigits(chatId)
    .replace(/@.*$/, "")
    .replace(/\D/g, "");
  const international = digits.startsWith("20")
    ? digits
    : `20${digits.replace(/^0/, "")}`;
  return `https://wa.me/${international}`;
}

const MAIN_MENU_TEXT = [
  "اهلا بك في مجموعة ابن سينا الطبية ترحب بكم",
  "1- مركز عيادات مستشفي ابن سينا الطبية",
  "2- عيادات مستشفي ابن سينا",
  "",
  "أرسل رقم الاختيار للمتابعة (أو أرسل *0* للعودة للقائمة الرئيسية).",
].join("\n");

const CLINIC_CENTER_MENU_TEXT = [
  "اهلا بك في مركز عيادات مستشفي ابن سينا الطبية",
  "1 - حجز العيادات",
  "2 - خدمه العملاء",
  "",
  "أرسل *0* للعودة للقائمة الرئيسية.",
].join("\n");

const HOSPITAL_CLINICS_MENU_TEXT = [
  "أهلاً بك في عيادات مستفي ابن سينا",
  "سيتم إضافة تفاصيل عيادات المستشفى هنا قريباً.",
  "",
  "أرسل *0* للعودة للقائمة الرئيسية.",
].join("\n");

const CS_BRANCH_MENU_TEXT = [
  "خدمة العملاء - اختر الفرع:",
  `1 - ${CS_BRANCHES["1"].name}`,
  `2 - ${CS_BRANCHES["2"].name}`,
  "",
  "أرسل *0* للعودة للقائمة الرئيسية.",
].join("\n");

function buildCsSessionStartText(branch: CsBranchConfig): string {
  return [
    `تم فتح دردشة خدمة العملاء (${branch.name}).`,
    `مدة الجلسة: ${SESSION_TIMEOUT_MINUTES} دقائق. اكتب رسالتك الآن.`,
    "أرسل *0* لإنهاء الدردشة والعودة للقائمة الرئيسية.",
  ].join("\n");
}

async function saveSession(chatId: string, session: UserSession) {
  if (!supabase) return;
  try {
    await supabase.from("whatsapp_cs_sessions").upsert({
      chat_id: toWhatsAppChatId(chatId),
      step: session.step,
      cs_branch_id: session.csBranchId,
      expires_at: new Date(session.expiresAt).toISOString(),
      updated_at: new Date(session.updatedAt).toISOString(),
    });
  } catch (err) {
    console.error("Supabase saveSession error:", err);
  }
}

async function getSession(
  chatId: string
): Promise<{ session: UserSession; expired: boolean }> {
  const now = Date.now();
  const normalizedChatId = toWhatsAppChatId(chatId);

  let existing: UserSession | undefined = memorySessions.get(normalizedChatId);

  if (!existing && supabase) {
    try {
      const { data } = await supabase
        .from("whatsapp_cs_sessions")
        .select("*")
        .eq("chat_id", normalizedChatId)
        .maybeSingle();

      if (data) {
        const expMs = data.expires_at
          ? new Date(data.expires_at).getTime()
          : now + SESSION_TIMEOUT_MS;
        const updMs = data.updated_at
          ? new Date(data.updated_at).getTime()
          : now;
        existing = {
          step: (data.step as SessionStep) || "MAIN_MENU",
          csBranchId: String(data.cs_branch_id || "1"),
          updatedAt: updMs,
          expiresAt: expMs,
        };
      }
    } catch (err) {
      console.error("Supabase getSession error:", err);
    }
  }

  if (!existing) {
    const fresh: UserSession = {
      step: "MAIN_MENU",
      csBranchId: "1",
      updatedAt: now,
      expiresAt: now + SESSION_TIMEOUT_MS,
    };
    memorySessions.set(normalizedChatId, fresh);
    await saveSession(normalizedChatId, fresh);
    return { session: fresh, expired: false };
  }

  if (now > existing.expiresAt) {
    const wasInActiveMode = existing.step !== "MAIN_MENU";
    const fresh: UserSession = {
      step: "MAIN_MENU",
      csBranchId: "1",
      updatedAt: now,
      expiresAt: now + SESSION_TIMEOUT_MS,
    };
    memorySessions.set(normalizedChatId, fresh);
    await saveSession(normalizedChatId, fresh);
    return { session: fresh, expired: wasInActiveMode };
  }

  existing.updatedAt = now;
  existing.expiresAt = now + SESSION_TIMEOUT_MS;
  memorySessions.set(normalizedChatId, existing);
  await saveSession(normalizedChatId, existing);
  return { session: existing, expired: false };
}

async function logCsMessage(params: {
  branchId: string;
  branchName: string;
  customerChatId: string;
  direction: "in" | "out";
  messageText: string;
}) {
  if (!supabase) return;
  try {
    const { error } = await supabase.from("whatsapp_cs_messages").insert({
      branch_id: params.branchId,
      branch_name: params.branchName,
      customer_chat_id: toWhatsAppChatId(params.customerChatId),
      customer_phone: extractEgyptianMobile(params.customerChatId),
      direction: params.direction,
      message_text: params.messageText,
    });
    if (error) {
      console.error("Supabase logCsMessage insert error:", error);
    }
  } catch (err) {
    console.error("Supabase logCsMessage exception:", err);
  }
}

async function sendWhatsAppMessage(chatId: string, message: string) {
  const formattedChatId = toWhatsAppChatId(chatId);
  const targetUrl = `${RAW_GREEN_API_URL}/waInstance${GREEN_ID_INSTANCE}/sendMessage/${GREEN_API_TOKEN}`;
  new URL(targetUrl);

  const res = await fetch(targetUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chatId: formattedChatId,
      message,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    console.error("Green-API sendMessage error:", res.status, errText);
    throw new Error(`Green-API ${res.status}: ${errText}`);
  }
}

async function sendTelegramAlert(text: string) {
  try {
    if (!TELEGRAM_BOT_TOKEN || !RAW_ADMIN_CHAT_ID) return;
    const chatIds = RAW_ADMIN_CHAT_ID.split(",")
      .map((id) => id.trim())
      .filter(Boolean);

    for (const chatId of chatIds) {
      await fetch(
        `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text }),
        }
      );
    }
  } catch (err) {
    console.error("Telegram alert failed (non-blocking):", err);
  }
}

async function relayToCsWhatsApp(
  branch: CsBranchConfig,
  customerChatId: string,
  messageText: string
) {
  try {
    const csChatId = toWhatsAppChatId(branch.hiddenCsPhone);
    if (csChatId === toWhatsAppChatId(customerChatId)) return;

    const customerPhone = extractEgyptianMobile(customerChatId);
    const customerWaLink = formatWaMeLinkFromChatId(customerChatId);

    const lines = [
      `دردشة خدمة عملاء - ${branch.name}`,
      `رقم العميل: ${customerPhone}`,
    ];
    if (customerWaLink) {
      lines.push(`رابط الواتساب: ${customerWaLink}`);
    }
    lines.push(`الرسالة: ${messageText}`);

    await sendWhatsAppMessage(csChatId, lines.join("\n"));
  } catch (err) {
    console.error("Relay to CS WhatsApp failed (non-blocking):", err);
  }
}

async function fetchSchedulePreview(): Promise<string> {
  if (!SCHEDULE_CSV_URL) {
    return [
      "حجز العيادات عبر البوت - أرسل البيانات التالية في رسالة واحدة:",
      "- الاسم رباعي:",
      "- رقم الموبايل (11 رقم):",
      "- السن:",
      "- التخصص / العيادة المطلوبة:",
      "- جهة التعاقد (أو نقدي):",
    ].join("\n");
  }

  try {
    new URL(SCHEDULE_CSV_URL);
    const res = await fetch(SCHEDULE_CSV_URL);
    if (!res.ok) throw new Error(`CSV status ${res.status}`);
    const csvText = await res.text();
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 12);

    return [
      "مواعيد العيادات المتاحة اليوم:",
      lines.join("\n"),
      "",
      "أرسل بياناتك (الاسم رباعي - الموبايل - السن - العيادة - جهة التعاقد) لتأكيد الحجز على البوت.",
    ].join("\n");
  } catch (err) {
    console.error("Schedule CSV fetch error:", err);
    return "تم اختيار حجز العيادات على البوت. من فضلك أرسل (الاسم رباعي، رقم الموبايل، السن، العيادة، جهة التعاقد).";
  }
}

async function handleIncomingText(
  chatId: string,
  rawText: string
): Promise<string> {
  const text = normalizeDigits(rawText);
  const { session, expired } = await getSession(chatId);

  const prefix = expired
    ? `انتهت مدة الجلسة السابقة (${SESSION_TIMEOUT_MINUTES} دقائق) وتمت إعادتك للقائمة الرئيسية.\n\n`
    : "";

  const activeBranch = CS_BRANCHES[session.csBranchId] || CS_BRANCHES["1"];

  if (rawText.trim()) {
    await logCsMessage({
      branchId: activeBranch.id,
      branchName: activeBranch.name,
      customerChatId: chatId,
      direction: "in",
      messageText: rawText.trim(),
    });
  }

  if (text === "0" || text === "القائمة" || text === "رئيسية") {
    session.step = "MAIN_MENU";
    session.updatedAt = Date.now();
    session.expiresAt = session.updatedAt + SESSION_TIMEOUT_MS;
    await saveSession(chatId, session);
    return MAIN_MENU_TEXT;
  }

  if (session.step === "MAIN_MENU") {
    if (text === "1") {
      session.step = "CLINIC_CENTER_MENU";
      await saveSession(chatId, session);
      return CLINIC_CENTER_MENU_TEXT;
    }
    if (text === "2") {
      session.step = "HOSPITAL_CLINICS_MENU";
      await saveSession(chatId, session);
      return HOSPITAL_CLINICS_MENU_TEXT;
    }
    return `${prefix}${MAIN_MENU_TEXT}`;
  }

  if (session.step === "CLINIC_CENTER_MENU") {
    if (text === "1") {
      session.step = "BOOKING_AWAITING_DETAILS";
      await saveSession(chatId, session);
      return await fetchSchedulePreview();
    }
    if (text === "2") {
      const selectedBranch = CS_BRANCHES["1"];
      session.csBranchId = selectedBranch.id;
      session.step = "CS_CHAT_SESSION";
      await saveSession(chatId, session);
      await sendTelegramAlert(
        [
          `بدء دردشة خدمة عملاء - ${selectedBranch.name}`,
          `العميل: ${extractEgyptianMobile(chatId)} (${chatId})`,
          `خط خدمة العملاء: ${selectedBranch.hiddenCsPhone}`,
          `مدة الجلسة: ${SESSION_TIMEOUT_MINUTES} دقائق`,
        ].join("\n")
      );
      return buildCsSessionStartText(selectedBranch);
    }
    return CLINIC_CENTER_MENU_TEXT;
  }

  if (session.step === "CS_BRANCH_SELECT") {
    if (CS_BRANCHES[text]) {
      const selectedBranch = CS_BRANCHES[text];
      session.csBranchId = selectedBranch.id;
      session.step = "CS_CHAT_SESSION";
      await saveSession(chatId, session);
      await sendTelegramAlert(
        [
          `بدء دردشة خدمة عملاء - ${selectedBranch.name}`,
          `العميل: ${extractEgyptianMobile(chatId)} (${chatId})`,
          `خط خدمة العملاء: ${selectedBranch.hiddenCsPhone}`,
          `مدة الجلسة: ${SESSION_TIMEOUT_MINUTES} دقائق`,
        ].join("\n")
      );
      return buildCsSessionStartText(selectedBranch);
    }
    return CS_BRANCH_MENU_TEXT;
  }

  if (session.step === "CS_CHAT_SESSION") {
    const cleanMsg = rawText.trim();
    if (!cleanMsg) return "";
    await relayToCsWhatsApp(activeBranch, chatId, cleanMsg);
    await sendTelegramAlert(
      [
        `رسالة دردشة خدمة عملاء - ${activeBranch.name}`,
        `العميل: ${extractEgyptianMobile(chatId)} (${chatId})`,
        `خط خدمة العملاء: ${activeBranch.hiddenCsPhone}`,
        `الرسالة: ${cleanMsg}`,
      ].join("\n")
    );
    return "";
  }

  if (session.step === "HOSPITAL_CLINICS_MENU") {
    if (text === "1" || text === "2") {
      session.step = "MAIN_MENU";
      await saveSession(chatId, session);
      return MAIN_MENU_TEXT;
    }
    return HOSPITAL_CLINICS_MENU_TEXT;
  }

  if (session.step === "BOOKING_AWAITING_DETAILS") {
    const cleanBooking = rawText.trim();
    await sendTelegramAlert(
      [
        "طلب حجز جديد عبر البوت - مركز عيادات مستشفي ابن سينا الطبية",
        `العميل: ${extractEgyptianMobile(chatId)} (${chatId})`,
        `التفاصيل: ${cleanBooking}`,
      ].join("\n")
    );
    session.step = "MAIN_MENU";
    await saveSession(chatId, session);
    return [
      "تم تسجيل طلب حجزك على البوت بنجاح وسيتم تأكيد الموعد معك.",
      "",
      MAIN_MENU_TEXT,
    ].join("\n");
  }

  return `${prefix}${MAIN_MENU_TEXT}`;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method === "GET") {
    return new Response(
      JSON.stringify({
        status: "ok",
        function: "dynamic-api",
        mainBot: COMPANY_MAIN_WHATSAPP,
        dbConfigured: Boolean(supabase),
        sessionTimeoutMinutes: SESSION_TIMEOUT_MINUTES,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  try {
    const body = await req.json();

    if (body?.action === "list_cs_messages") {
      if (!supabase) {
        return new Response(
          JSON.stringify({
            ok: false,
            error: "Supabase client is not initialized",
          }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const branchFilter = String(body?.branchId || "all").trim();
      let query = supabase
        .from("whatsapp_cs_messages")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);

      if (branchFilter && branchFilter !== "all") {
        query = query.eq("branch_id", branchFilter);
      }

      const { data, error } = await query;
      if (error) {
        throw new Error(error.message || JSON.stringify(error));
      }

      return new Response(
        JSON.stringify({ ok: true, messages: data || [] }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (body?.action === "reply_from_cs") {
      const targetCustomer = String(
        body?.chatId || body?.customerPhone || body?.phone || body?.to || ""
      ).trim();
      const messageToSend = String(
        body?.replyText || body?.message || body?.text || ""
      ).trim();
      const branchId = String(body?.branchId || "1").trim();
      const branch = CS_BRANCHES[branchId] || CS_BRANCHES["1"];

      if (!targetCustomer || !messageToSend) {
        return new Response(
          JSON.stringify({ ok: false, error: "أدخل رقم العميل ونص الرد" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const formattedChatId = toWhatsAppChatId(targetCustomer);
      await sendWhatsAppMessage(formattedChatId, messageToSend);
      await logCsMessage({
        branchId: branch.id,
        branchName: branch.name,
        customerChatId: formattedChatId,
        direction: "out",
        messageText: messageToSend,
      });

      return new Response(
        JSON.stringify({
          ok: true,
          sentTo: formattedChatId,
          viaBot: COMPANY_MAIN_WHATSAPP,
          branchName: branch.name,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const webhookType = body?.typeWebhook;
    if (webhookType && webhookType !== "incomingMessageReceived") {
      return new Response(JSON.stringify({ ignored: webhookType }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const senderData = body?.senderData;
    const messageData = body?.messageData;
    const chatId: string =
      senderData?.chatId || senderData?.sender || body?.chatId || "";

    if (!chatId || chatId.endsWith("@g.us")) {
      return new Response(
        JSON.stringify({ ignored: chatId ? "group_message" : "missing_chatId" }),
        { status: chatId ? 200 : 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const incomingMessage: string =
      messageData?.textMessageData?.textMessage ||
      messageData?.extendedTextMessageData?.text ||
      body?.message ||
      "";

    const replyText = await handleIncomingText(chatId, incomingMessage);
    if (replyText) {
      await sendWhatsAppMessage(chatId, replyText);
    }

    return new Response(
      JSON.stringify({
        ok: true,
        chatId,
        replied: Boolean(replyText),
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Edge Function error:", error);
    const errMsg =
      error instanceof Error
        ? error.message
        : typeof error === "object" && error !== null
        ? JSON.stringify(error)
        : String(error);
    return new Response(
      JSON.stringify({ ok: false, error: errMsg }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});