/**
 * Email design system: table layout and inline styles only, so Gmail, Outlook and Apple Mail agree.
 * Every value that comes from a user or the database is escaped here.
 */
export type Layout = 'welcome' | 'challenge' | 'start' | 'comeback' | 'restart' | 'practice' | 'unfinished' | 'announcement';

export interface EmailModel {
  layout: Layout;
  preheader: string;
  badge: string;
  heading: string;
  greeting: string;
  intro: string;
  cta: { label: string; url: string };
  question?: { subject: string; topic: string; text: string; options: Array<{ label: string; text: string; url?: string }> };
  features?: Array<{ title: string; text: string }>;
  stats?: Array<{ label: string; value: string }>;
  quote?: string;
  tip?: string;
  preferencesUrl: string;
  unsubscribeUrl: string;
  footerAddress?: string;
}

export const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const NAVY = '#0b1437';
const INK = '#1f2547';
const MUTED = '#646b8c';
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** Each campaign family looks distinct while keeping the same brand frame. */
const THEMES: Record<Layout, { from: string; to: string; accent: string; icon: string }> = {
  welcome: { from: '#1e1b6b', to: '#4f46e5', accent: '#4f46e5', icon: '🚀' },
  challenge: { from: '#0b1437', to: '#6d28d9', accent: '#6d28d9', icon: '🧠' },
  start: { from: '#1d4ed8', to: '#7c3aed', accent: '#2563eb', icon: '🎯' },
  comeback: { from: '#0b1437', to: '#2563eb', accent: '#2563eb', icon: '🔁' },
  restart: { from: '#312e81', to: '#0891b2', accent: '#0e7490', icon: '🌱' },
  practice: { from: '#064e3b', to: '#059669', accent: '#047857', icon: '📈' },
  unfinished: { from: '#4c1d95', to: '#db2777', accent: '#7c3aed', icon: '⏳' },
  announcement: { from: '#0b1437', to: '#334155', accent: '#4f46e5', icon: '📣' }
};

const paragraphs = (value: string) =>
  escapeHtml(value).split(/\n{2,}/).map(p => `<p style="margin:0 0 14px;font-size:16px;line-height:25px;color:${INK};">${p.replace(/\n/g, '<br>')}</p>`).join('');

const row = (inner: string, padding = '0 32px 22px') => `<tr><td class="px" style="padding:${padding};">${inner}</td></tr>`;

function button(label: string, url: string, color: string) {
  const href = escapeHtml(url);
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td align="center" bgcolor="${color}" style="border-radius:12px;">
<a href="${href}" target="_blank" style="display:inline-block;padding:15px 30px;font-family:${FONT};font-size:15px;font-weight:700;letter-spacing:.3px;color:#ffffff;text-decoration:none;border-radius:12px;border:1px solid ${color};">${escapeHtml(label)}</a>
</td></tr></table>`;
}

/** Mail apps run no scripts, so an answerable option is simply a link that opens the site. */
const link = (url: string | undefined, inner: string) =>
  url ? `<a href="${escapeHtml(url)}" target="_blank" style="display:block;color:inherit;text-decoration:none;">${inner}</a>` : inner;

function questionCard(q: NonNullable<EmailModel['question']>, accent: string) {
  const options = q.options
    .map(o => `<tr><td style="padding:0 0 8px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #dfe3f3;border-radius:10px;background:#ffffff;"><tr>
<td width="44" align="center" style="padding:11px 0;font-weight:700;color:${accent};font-size:14px;">${link(o.url, escapeHtml(o.label))}</td>
<td style="padding:11px 12px 11px 0;font-size:14px;line-height:20px;color:${INK};">${link(o.url, escapeHtml(o.text))}</td></tr></table></td></tr>`)
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f5ff;border:1px solid #e2e4f8;border-radius:16px;"><tr><td style="padding:20px 18px 12px;">
<p style="margin:0 0 10px;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${accent};">${escapeHtml(q.subject)} &middot; ${escapeHtml(q.topic)}</p>
<p style="margin:0 0 16px;font-size:16px;line-height:24px;font-weight:600;color:${NAVY};white-space:pre-line;">${escapeHtml(q.text)}</p>
${q.options.some(o => o.url) ? `<p style="margin:0 0 10px;font-size:13px;font-weight:700;color:${accent};">Tap your answer to see if you are right:</p>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${options}</table></td></tr></table>`;
}

export function renderEmail(model: EmailModel): { html: string; text: string } {
  const theme = THEMES[model.layout];
  const blocks: string[] = [];

  blocks.push(row(`<p style="margin:0 0 12px;font-size:16px;line-height:25px;font-weight:700;color:${NAVY};">${escapeHtml(model.greeting)}</p>${paragraphs(model.intro)}`, '30px 32px 8px'));
  if (model.question) blocks.push(row(questionCard(model.question, theme.accent)));
  if (model.stats?.length) {
    const width = Math.floor(100 / model.stats.length);
    blocks.push(row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${model.stats
      .map(s => `<td width="${width}%" align="center" style="padding:0 4px;"><div style="background:#f3faf6;border:1px solid #d6efe2;border-radius:12px;padding:14px 4px;">
<div style="font-size:22px;font-weight:800;color:#047857;">${escapeHtml(s.value)}</div><div style="font-size:11px;color:${MUTED};">${escapeHtml(s.label)}</div></div></td>`)
      .join('')}</tr></table>`));
  }
  if (model.features?.length) {
    blocks.push(row(model.features
      .map(f => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:8px;border-left:3px solid ${theme.accent};background:#f8f9fd;border-radius:0 10px 10px 0;"><tr><td style="padding:11px 14px;">
<div style="font-size:14px;font-weight:700;color:${NAVY};">${escapeHtml(f.title)}</div><div style="font-size:13px;line-height:19px;color:${MUTED};">${escapeHtml(f.text)}</div></td></tr></table>`)
      .join('')));
  }
  blocks.push(row(button(model.cta.label, model.cta.url, theme.accent), '4px 32px 26px'));
  if (model.tip) {
    blocks.push(row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fff9eb;border:1px solid #f6e3b4;border-radius:12px;"><tr><td style="padding:14px 16px;font-size:13px;line-height:20px;color:#6b4e00;"><strong>Preparation tip:</strong> ${escapeHtml(model.tip)}</td></tr></table>`));
  }
  if (model.quote) {
    blocks.push(row(`<p style="margin:0;padding-top:18px;border-top:1px solid #e8eaf4;font-size:15px;line-height:23px;font-style:italic;text-align:center;color:${MUTED};">&ldquo;${escapeHtml(model.quote)}&rdquo;</p>`));
  }

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(model.heading)}</title>
<style>@media only screen and (max-width:620px){.card{width:100%!important;border-radius:0!important}.px{padding-left:20px!important;padding-right:20px!important}.h1{font-size:23px!important;line-height:30px!important}}</style></head>
<body style="margin:0;padding:0;background:#eef0f8;font-family:${FONT};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(model.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef0f8"><tr><td align="center" style="padding:24px 8px;">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" class="card" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background:#ffffff;border-radius:20px;overflow:hidden;font-family:${FONT};">
<tr><td class="px" align="center" bgcolor="${theme.from}" style="padding:22px 32px 36px;background-color:${theme.from};background-image:linear-gradient(135deg,${theme.from},${theme.to});">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="left" style="padding:0 0 30px;">
<span style="display:inline-block;background:#ffc53d;color:${NAVY};border-radius:8px;padding:4px 8px;font-weight:800;font-size:13px;">⚡</span>
<span style="font-size:15px;font-weight:800;letter-spacing:1.5px;color:#ffffff;">&nbsp;GATE QUEST</span></td></tr></table>
<div style="font-size:38px;line-height:46px;">${theme.icon}</div>
<div style="display:inline-block;margin:10px 0 12px;border:1px solid #a5b4fc;border-radius:999px;padding:5px 14px;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#ffffff;">${escapeHtml(model.badge)}</div>
<h1 class="h1" style="margin:0;font-size:28px;line-height:36px;font-weight:800;color:#ffffff;">${escapeHtml(model.heading)}</h1></td></tr>
${blocks.join('\n')}
<tr><td class="px" bgcolor="${NAVY}" style="padding:24px 32px;font-size:12px;line-height:19px;color:#b6bce0;text-align:center;">
You are receiving this because you have a GateQuest account.<br>
<a href="${escapeHtml(model.preferencesUrl)}" style="color:#ffffff;">Email preferences</a> &nbsp;|&nbsp; <a href="${escapeHtml(model.unsubscribeUrl)}" style="color:#ffffff;">Unsubscribe</a>
${model.footerAddress ? `<br>${escapeHtml(model.footerAddress)}` : ''}</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;

  const text = [
    model.heading, '', model.greeting, model.intro,
    model.question ? `\n${model.question.subject} - ${model.question.topic}\n${model.question.text}\n${model.question.options.map(o => `${o.label}. ${o.text}${o.url ? `\n   Answer ${o.label}: ${o.url}` : ''}`).join('\n')}` : '',
    model.stats?.map(s => `${s.label}: ${s.value}`).join('\n') ?? '',
    model.features?.map(f => `- ${f.title}: ${f.text}`).join('\n') ?? '',
    `\n${model.cta.label}: ${model.cta.url}`,
    model.tip ? `\nTip: ${model.tip}` : '',
    model.quote ? `\n"${model.quote}"` : '',
    `\nPreferences: ${model.preferencesUrl}\nUnsubscribe: ${model.unsubscribeUrl}`
  ].filter(Boolean).join('\n');

  return { html, text };
}
