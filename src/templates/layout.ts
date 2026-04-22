import { escapeHtml } from "../utils/html";

export interface LayoutOptions {
  company: string;
  preheader?: string;
  accentColor?: string;
  footerNote?: string;
  unsubscribeUrl?: string;
}

export function wrapLayout(contentHtml: string, opts: LayoutOptions): string {
  const accent = opts.accentColor ?? "#0066FF";
  const year = new Date().getFullYear();
  const company = escapeHtml(opts.company);
  const preheader = opts.preheader ? escapeHtml(opts.preheader) : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="x-apple-disable-message-reformatting">
  <meta name="format-detection" content="telephone=no, address=no, email=no, date=no">
  <title>${company}</title>
  <style>
    @media (prefers-color-scheme: dark) {
      .m-body { background-color: #0f0f10 !important; }
      .m-card { background-color: #1a1a1d !important; border-color: #2a2a2e !important; }
      .m-text { color: #e6e6e6 !important; }
      .m-muted { color: #9b9b9b !important; }
      .m-heading { color: #ffffff !important; }
      .m-footer { color: #6b6b6b !important; border-top-color: #2a2a2e !important; }
    }
    @media only screen and (max-width: 620px) {
      .m-card { width: 100% !important; border-radius: 0 !important; }
      .m-inner { padding: 32px 24px !important; }
    }
  </style>
</head>
<body class="m-body" style="margin:0;padding:0;background-color:#f4f4f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;">
  ${preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preheader}</div>` : ""}
  <table role="presentation" style="width:100%;border-collapse:collapse;">
    <tr>
      <td align="center" style="padding:40px 16px;">
        <table role="presentation" class="m-card" style="width:600px;max-width:100%;border-collapse:collapse;background-color:#ffffff;border:1px solid #eeeeee;border-radius:10px;overflow:hidden;">
          <tr>
            <td style="height:3px;background:linear-gradient(90deg, ${accent}, ${accent}aa);"></td>
          </tr>
          <tr>
            <td class="m-inner" style="padding:40px 40px 32px 40px;">
              <h1 class="m-heading" style="margin:0 0 24px 0;font-size:22px;font-weight:700;color:#1a1a1a;letter-spacing:-0.02em;">${company}</h1>
              ${contentHtml}
            </td>
          </tr>
          <tr>
            <td class="m-footer" style="padding:20px 40px 32px 40px;text-align:center;border-top:1px solid #eeeeee;color:#999999;font-size:12px;line-height:1.6;">
              ${opts.footerNote ? `<p style="margin:0 0 8px 0;">${escapeHtml(opts.footerNote)}</p>` : ""}
              <p style="margin:0;">© ${year} ${company}. All rights reserved.</p>
              ${opts.unsubscribeUrl ? `<p style="margin:8px 0 0 0;"><a href="${escapeHtml(opts.unsubscribeUrl)}" style="color:#999999;text-decoration:underline;">Unsubscribe</a></p>` : ""}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function ctaButton(label: string, url: string, accentColor = "#0066FF"): string {
  return `<table role="presentation" style="width:100%;border-collapse:collapse;margin:28px 0;">
  <tr>
    <td align="center">
      <a href="${escapeHtml(url)}" style="display:inline-block;padding:14px 32px;background-color:${accentColor};color:#ffffff;text-decoration:none;border-radius:8px;font-size:15px;font-weight:600;letter-spacing:0.01em;">
        ${escapeHtml(label)}
      </a>
    </td>
  </tr>
</table>`;
}

export function paragraph(text: string, muted = false): string {
  const cls = muted ? "m-muted" : "m-text";
  const color = muted ? "#666666" : "#333333";
  return `<p class="${cls}" style="margin:0 0 16px 0;font-size:15px;color:${color};line-height:1.65;">${text}</p>`;
}

export function linkFallback(url: string): string {
  return `<p class="m-muted" style="margin:24px 0 0 0;font-size:13px;color:#666666;line-height:1.6;">
    Or copy this link into your browser:<br>
    <span style="color:#0066FF;word-break:break-all;">${escapeHtml(url)}</span>
  </p>`;
}
