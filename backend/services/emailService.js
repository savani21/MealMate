const nodemailer = require("nodemailer");
let smtpTransport;
const RESEND_API_URL = "https://api.resend.com/emails";
const DEFAULT_SENDER = "MealMate <onboarding@resend.dev>";

const sender = () => String(process.env.EMAIL_FROM || DEFAULT_SENDER).trim();

async function sendEmail({ to, subject, text, html, attachments = [] }) {
  const apiKey = String(process.env.RESEND_API_KEY || "").trim();
  const user = String(process.env.EMAIL_USER || "").trim();
  const host = String(process.env.EMAIL_HOST || "smtp.gmail.com").trim();
  const pass = String(process.env.EMAIL_PASS || "").trim();
  const provider = String(process.env.EMAIL_PROVIDER || (apiKey ? "resend" : "smtp")).toLowerCase();
  if (provider === "smtp" && user && pass) {
    const port = Number(process.env.EMAIL_PORT || 465);
    if (!smtpTransport) smtpTransport = nodemailer.createTransport({
      host, port, secure: String(process.env.EMAIL_SECURE ?? (port === 465)).toLowerCase() === "true",
      auth: { user, pass: host.toLowerCase() === "smtp.gmail.com" ? pass.replace(/\s+/g, "") : pass },
      connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 15000,
    });
    return smtpTransport.sendMail({ from: process.env.EMAIL_FROM || user, to, subject, text, html, attachments });
  }
  if (provider !== "resend" || !apiKey) {
    throw new Error("Email is not configured. Set EMAIL_USER and EMAIL_PASS for SMTP or RESEND_API_KEY for Resend.");
  }

  const response = await fetch(RESEND_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: sender(),
      to: Array.isArray(to) ? to : [to],
      subject,
      text,
      html,
      ...(attachments.length ? { attachments } : {}),
    }),
    signal: AbortSignal.timeout(15000),
  });

  let result = {};
  try {
    result = await response.json();
  } catch {
    // Keep the HTTP status as the useful diagnostic if the API response is not JSON.
  }

  if (!response.ok) {
    const error = new Error(result?.message || `Resend email request failed with HTTP ${response.status}.`);
    error.statusCode = response.status;
    error.code = result?.name;
    error.permanent = response.status >= 400
      && response.status < 500
      && response.status !== 408
      && response.status !== 429;
    throw error;
  }

  return result;
}

const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[character]));

function isValidEmailAddress(value) {
  const email = String(value || "").trim();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Resend 4xx validation/authentication errors are permanent, except
// timeouts and rate limits which may succeed on a later retry.
function isPermanentEmailError(error) {
  if (error?.permanent) return true;
  const statusCode = Number(error?.statusCode);
  if (statusCode) {
    return statusCode >= 400 && statusCode < 500 && statusCode !== 408 && statusCode !== 429;
  }
  const responseCode = Number(error?.responseCode);
  return responseCode >= 500 && responseCode < 600;
}

function formatMoney(value) {
  return `₹${Number(value || 0).toFixed(2)}`;
}

async function sendPasswordResetEmail({ to, name, resetUrl }) {
  await sendEmail({
    to,
    subject: "Reset your MealMate password",
    text: `Hi ${name || "there"},\nUse this link within 30 minutes to reset your password:\n${resetUrl}\nIf you did not request this, ignore this email.`,
    html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto"><h2>Reset your MealMate password</h2><p>Hi ${esc(name || "there")},</p><p>This secure link expires in 30 minutes and can only be used once.</p><p><a href="${esc(resetUrl)}">Reset password</a></p><p>If you did not request this, ignore this email.</p></div>`,
  });
}

async function sendDeliveryReceiptEmail({ user, order }) {
  if (!isValidEmailAddress(user?.email)) {
    const error = new Error("Customer email is missing or has an invalid format.");
    error.code = "INVALID_RECIPIENT_ADDRESS";
    error.permanent = true;
    throw error;
  }

  const items = (order.items || []).map((item) => ({
    ...item,
    amount: Number(item.price || 0) * Number(item.quantity || 0),
  }));

  const deliveredAt = order.deliveredAt
    ? new Date(order.deliveredAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
    : new Date().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

  const customerName = user.name || "there";
  const orderId = order.orderId || "N/A";
  const total = Number(order.totalAmount || 0);
  const textItems = items.map((item) =>
    `- ${item.name}: ${item.quantity} ${item.unit || ""} — ${formatMoney(item.amount)}`
  ).join("\n");

  const rows = items.map((item) => `
    <tr>
      <td style="padding:12px 8px;border-bottom:1px solid #e8e8e8">${esc(item.name)}<br><span style="color:#667085;font-size:12px">${esc(item.quantity)} ${esc(item.unit || "item")}</span></td>
      <td style="padding:12px 8px;border-bottom:1px solid #e8e8e8;text-align:right;white-space:nowrap">${formatMoney(item.amount)}</td>
    </tr>
  `).join("");

  // Render a single HTML receipt; plain text remains the email alternative.
  const html = `
    <div style="margin:0;padding:24px 12px;background:#f4f7f2;font-family:Arial,Helvetica,sans-serif;color:#202124">
      <div style="max-width:620px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden">
        <div style="padding:28px 32px;background:#176b45;color:#fff">
          <div style="font-size:26px;font-weight:700">MealMate</div>
          <div style="margin-top:10px;font-size:18px">Your order has been delivered!</div>
        </div>
        <div style="padding:28px 32px">
          <h2 style="margin:0 0 18px;font-size:22px">Delivery receipt</h2>
          <p style="margin:6px 0;color:#475467">Hi ${esc(customerName)},</p>
          <p style="margin:6px 0;color:#475467">Order ID: <strong>${esc(orderId)}</strong></p>
          <p style="margin:6px 0;color:#475467">Delivered: ${esc(deliveredAt)}</p>
          <p style="margin:6px 0 22px;color:#176b45;font-weight:700">Status: Delivered</p>
          <table role="presentation" style="width:100%;border-collapse:collapse">
            <thead><tr><th align="left" style="padding:10px 8px;border-bottom:2px solid #d0d5dd">Item</th><th align="right" style="padding:10px 8px;border-bottom:2px solid #d0d5dd">Amount</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
          <div style="display:flex;justify-content:space-between;padding-top:20px;font-size:20px;font-weight:700">
            <span>Total paid</span><span style="color:#176b45">${formatMoney(total)}</span>
          </div>
          <p style="margin:28px 0 0;text-align:center;color:#667085">Thank you for choosing MealMate!</p>
        </div>
      </div>
    </div>`;

  await sendEmail({
    to: user.email,
    subject: `Your MealMate delivery receipt — ${orderId}`,
    text: `Hi ${customerName}, your order is delivered.\nOrder: ${orderId}\nDelivered: ${deliveredAt}\n${textItems}\nTotal: ${formatMoney(total)}`,
    html,
  });
}

module.exports = {
  sendPasswordResetEmail,
  sendDeliveryReceiptEmail,
  isValidEmailAddress,
  isPermanentEmailError,
};
