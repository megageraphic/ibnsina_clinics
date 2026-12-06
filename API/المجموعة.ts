import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

const TELEGRAM_BOT_TOKEN = (
  Deno.env.get("TELEGRAM_BOT_TOKEN") ||
  "9088609931:AAFddQLqWKSLk85Wgg8G3cJROi6QzK7Ktio"
).trim();

const RAW_ADMIN_CHAT_ID =
  Deno.env.get("ADMIN_CHAT_ID") ||
  Deno.env.get("TELEGRAM_CHAT_ID") ||
  "5847571012";

const RAW_GREEN_API_URL =
  Deno.env.get("GREEN_API_URL") || "https://7107.api.greenapi.com";

const GREEN_ID_INSTANCE = (
  Deno.env.get("GREEN_ID_INSTANCE") || "710722816998"
).trim();

const GREEN_API_TOKEN = (
  Deno.env.get("GREEN_API_TOKEN") ||
  "17b2533be7284e66aabcddeb5a5b4d445cd03f4619cc44a89c"
).trim();

// اختياري: رابط CSV لجدول العيادات من Google Sheets إن رغبت في تفعيل الحجز الفعلي
const SCHEDULE_CSV_URL = (Deno.env.get("SCHEDULE_CSV_URL") || "").trim();

// رقم الشركة الأساسي المتفعل على Green-API والظاهر للعميل للتعامل معه
const COMPANY_MAIN_WHATSAPP = (
  Deno.env.get("COMPANY_MAIN_WHATSAPP") || "01283853231"
).trim();

// رقم مخفي عن العميل (داخلي فقط ولا يظهر في ردود العميل)
const HIDDEN_SUPPORT_WHATSAPP = "01010255123";

const SESSION_TIMEOUT_MS = 5 * 60 * 1000; // 5 دقائق

type SessionStep =
  | "MAIN_MENU"
  | "CLINIC_CENTER_MENU"
  | "HOSPITAL_CLINICS_MENU"
  | "BOOKING_AWAITING_DETAILS";

interface UserSession {
  step: SessionStep;
  updatedAt: number;
}

const sessions = new Map<string, UserSession>();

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
  return input
    .replace(/[٠-٩]/g, (d) => arabicMap[d] ?? d)
    .trim();
}

function formatEgyptianWhatsAppLink(phone: string): string {
  const digits = normalizeDigits(phone).replace(/\D/g, "");
  if (digits.startsWith("20")) return `https://wa.me/${digits}`;
  return `https://wa.me/20${digits.replace(/^0/, "")}`;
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
  "أهلاً بك في عيادات مستشفي ابن سينا",
  "سيتم إضافة تفاصيل عيادات المستشفى هنا قريباً.",
  "",
  "أرسل *0* للعودة للقائمة الرئيسية.",
].join("\n");

const CUSTOMER_SERVICE_TEXT = [
  "خدمة العملاء - مركز عيادات مستشفي ابن سينا الطبية",
  `رقم الواتساب: ${COMPANY_MAIN_WHATSAPP}`,
  `رابط مباشر: ${formatEgyptianWhatsAppLink(COMPANY_MAIN_WHATSAPP)}`,
  "",
  "أرسل *0* للعودة للقائمة الرئيسية.",
].join("\n");

function getSession(chatId: string): UserSession {
  const now = Date.now();
  const existing = sessions.get(chatId);
  if (!existing || now - existing.updatedAt > SESSION_TIMEOUT_MS) {
    const fresh: UserSession = { step: "MAIN_MENU", updatedAt: now };
    sessions.set(chatId, fresh);
    return fresh;
  }
  existing.updatedAt = now;
  return existing;
}

async function sendWhatsAppMessage(chatId: string, message: string) {
  const baseUrl = RAW_GREEN_API_URL.replace(/\/+$/, "");
  const url = `${baseUrl}/waInstance${GREEN_ID_INSTANCE}/sendMessage/${GREEN_API_TOKEN}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chatId, message }),
  });
  if (!res.ok) {
    const errText = await res.text();
    console.error("Green-API sendMessage error:", res.status, errText);
  }
}

async function sendTelegramAlert(text: string) {
  if (!TELEGRAM_BOT_TOKEN || !RAW_ADMIN_CHAT_ID) return;
  const chatIds = RAW_ADMIN_CHAT_ID.split(",")
    .map((id) => id.trim())
    .filter(Boolean);

  for (const chatId of chatIds) {
    const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      console.error("Telegram sendMessage error:", res.status, errText);
    }
  }
}

async function fetchSchedulePreview(): Promise<string> {
  if (!SCHEDULE_CSV_URL) {
    return [
      "لإتمام حجز العيادات، أرسل البيانات التالية في رسالة واحدة:",
      "- الاسم رباعي:",
      "- رقم الموبايل (11 رقم):",
      "- السن:",
      "- التخصص / العيادة المطلوبة:",
      "- جهة التعاقد (أو نقدي):",
    ].join("\n");
  }

  try {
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
      "أرسل بياناتك (الاسم رباعي - الموبايل - السن - العيادة - جهة التعاقد) لتأكيد الطلب.",
    ].join("\n");
  } catch (err) {
    console.error("Schedule CSV fetch error:", err);
    return "تم اختيار حجز العيادات. من فضلك أرسل (الاسم رباعي، رقم الموبايل، السن، العيادة، جهة التعاقد).";
  }
}

async function handleIncomingText(chatId: string, rawText: string): Promise<string> {
  const text = normalizeDigits(rawText);
  const session = getSession(chatId);

  if (text === "0" || text === "القائمة" || text === "رئيسية") {
    session.step = "MAIN_MENU";
    return MAIN_MENU_TEXT;
  }

  if (session.step === "MAIN_MENU") {
    if (text === "1") {
      session.step = "CLINIC_CENTER_MENU";
      return CLINIC_CENTER_MENU_TEXT;
    }
    if (text === "2") {
      session.step = "HOSPITAL_CLINICS_MENU";
      return HOSPITAL_CLINICS_MENU_TEXT;
    }
    return MAIN_MENU_TEXT;
  }

  if (session.step === "CLINIC_CENTER_MENU") {
    if (text === "1") {
      session.step = "BOOKING_AWAITING_DETAILS";
      return await fetchSchedulePreview();
    }
    if (text === "2") {
      session.step = "MAIN_MENU";
      return CUSTOMER_SERVICE_TEXT;
    }
    return CLINIC_CENTER_MENU_TEXT;
  }

  if (session.step === "HOSPITAL_CLINICS_MENU") {
    if (text === "1" || text === "2") {
      session.step = "MAIN_MENU";
      return MAIN_MENU_TEXT;
    }
    return HOSPITAL_CLINICS_MENU_TEXT;
  }

  if (session.step === "BOOKING_AWAITING_DETAILS") {
    await sendTelegramAlert(
      [
        "طلب حجز جديد - مركز عيادات مستشفي ابن سينا الطبية",
        `مرسل الواتساب: ${chatId}`,
        `التفاصيل: ${rawText.trim()}`,
      ].join("\n")
    );
    session.step = "MAIN_MENU";
    return [
      "تم استلام بيانات طلب الحجز بنجاح وسيتم التواصل معك لتأكيد الموعد.",
      "",
      MAIN_MENU_TEXT,
    ].join("\n");
  }

  return MAIN_MENU_TEXT;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method === "GET") {
    return new Response(
      JSON.stringify({ status: "ok", function: "dynamic-api" }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }

  try {
    const body = await req.json();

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

    const incomingMessage: string =
      messageData?.textMessageData?.textMessage ||
      messageData?.extendedTextMessageData?.text ||
      body?.message ||
      "";

    if (!chatId) {
      return new Response(JSON.stringify({ error: "Missing chatId" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const replyText = await handleIncomingText(chatId, incomingMessage);
    await sendWhatsAppMessage(chatId, replyText);

    return new Response(
      JSON.stringify({ ok: true, chatId, replyPreview: replyText.slice(0, 80) }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (error) {
    console.error("Edge Function error:", error);
    return new Response(
      JSON.stringify({ ok: false, error: String(error) }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});