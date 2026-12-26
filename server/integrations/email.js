import nodemailer from "nodemailer";

export function getEmailStatus(config = {}) {
  if (config.resendApiKey && config.resendFrom) {
    return { active: true, provider: "resend", from: config.resendFrom };
  }
  if (config.smtpHost && config.smtpFrom) {
    return { active: true, provider: "smtp", from: config.smtpFrom, host: config.smtpHost };
  }
  return { active: false, provider: "none", from: null };
}

export async function sendEmail(args, config = {}, deps = {}) {
  const fetchImpl = deps.fetch || globalThis.fetch;
  const createTransport = deps.createTransport || nodemailer.createTransport.bind(nodemailer);
  const status = getEmailStatus(config);

  if (!status.active) {
    throw new Error(
      "Email sending is not configured. Set RESEND_API_KEY + RESEND_FROM or SMTP_HOST + SMTP_USER + SMTP_PASS + SMTP_FROM."
    );
  }

  const attachments = args.icsAttachment
    ? [{
        filename: args.icsAttachment.filename || "invite.ics",
        content: args.icsAttachment.content,
        contentType: "text/calendar; charset=utf-8; method=REQUEST",
      }]
    : [];

  if (status.provider === "resend") {
    const payload = {
      from: config.resendFrom,
      to: [args.recipient],
      subject: args.subject,
      text: args.body,
    };
    if (attachments.length) {
      payload.attachments = attachments.map((att) => ({
        filename: att.filename,
        content: Buffer.from(att.content, "utf8").toString("base64"),
      }));
    }
    const res = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(`Resend API error (${res.status}): ${data?.message || data?.error || "send failed"}`);
    }
    return {
      sent: true,
      externalAction: true,
      provider: "resend",
      messageId: data.id || null,
      recipient: args.recipient,
      subject: args.subject,
      sentAt: new Date().toISOString(),
    };
  }

  const transportOptions = {
    host: config.smtpHost,
    port: Number(config.smtpPort || 587),
    secure: Boolean(config.smtpSecure),
  };
  if (config.smtpUser && config.smtpPass) {
    transportOptions.auth = {
      user: config.smtpUser,
      pass: config.smtpPass,
    };
  }
  const transporter = createTransport(transportOptions);
  const info = await transporter.sendMail({
    from: config.smtpFrom,
    to: args.recipient,
    subject: args.subject,
    text: args.body,
    attachments,
  });

  return {
    sent: true,
    externalAction: true,
    provider: "smtp",
    messageId: info?.messageId || null,
    recipient: args.recipient,
    subject: args.subject,
    sentAt: new Date().toISOString(),
  };
}
