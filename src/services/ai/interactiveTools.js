// Things a member can ask for when calling the interactive AI, each with its own switch:
//   "@bot rangkum https://…"            → summary of a public web page
//   "@bot cari berita gempa hari ini"   → web search, summarised with its sources
//   "@bot rangkum obrolan tadi"         → summary of the last messages of the channel
// This file only recognises the request; interactive.js carries it out.
import { recapCount } from './recap.js';

const URL = /https:\/\/[^\s<>()]+/i;
const SUMMARY_WORD = /(^|[^\p{L}])(rangkum\p{L}*|ringkas\p{L}*|intisari|inti(nya)?|summar\p{L}+|tl;?dr|rekap\p{L}*|recap)(?=$|[^\p{L}])/iu;
const CHAT_WORD = /(^|[^\p{L}])(obrolan|chat|chatnya|percakapan|diskusi|pesan|tadi|barusan|ketinggalan|tertinggal|kelewat|terlewat|channel|disini|di sini)(?=$|[^\p{L}])/iu;
const MISSED = /(^|[^\p{L}])(ketinggalan|tertinggal|kelewat|terlewat)(?=$|[^\p{L}])|(^|[^\p{L}])(ada|bahas|ngomongin|ngobrolin) apa (tadi|aja|saja|barusan)(?=$|[^\p{L}])/iu;
// A request for this particular reply must not silently become a channel recap.
const REPLIED_MESSAGE_SUMMARY = /^(?:(?:tolong|coba|please|bisa tolong|boleh tolong)\s+)?(?:rangkum|ringkas|rekap|summarize|summarise)\s+(?:ini|pesan ini|pesan tersebut|pesan yang dibalas|this|this message|the replied message)(?:\s+(?:dong|ya|please))?[?.!]*$/iu;
const SEARCH = /^(?:tolong |coba |bisa |please )?(?:cari(?:kan|in)?|search(?: for)?|googling|berita)\s+(?:berita |info |informasi |kabar )?(?:tentang |soal |mengenai |about )?(.{3,200})$/iu;

/** Exact request for the referenced message, not a channel recap or arbitrary prose. */
export function isRepliedMessageSummary(text) {
    return typeof text === 'string' && !/[\r\n\u0000-\u001f\u007f]/u.test(text) && REPLIED_MESSAGE_SUMMARY.test(text.replace(/\s+/gu,' ').trim());
}

/** The first https link of a text, without trailing punctuation, or null. */
export function firstLink(text) {
    const found = URL.exec(String(text ?? ''));
    return found ? found[0].replace(/[.,!?;:'"]+$/, '') : null;
}

/**
 * What the member asked for, or null for ordinary conversation.
 * `text` is the message without the bot's mention; `cfg` holds the three switches.
 * `repliesToOther` is true when the message is a reply to somebody else's message (which may hold the link).
 */
export function detectTool(text, cfg, { repliesToOther = false } = {}) {
    const said = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (!said) return null;
    const link = firstLink(said);
    const wantsSummary = SUMMARY_WORD.test(said);
    if (cfg.linkSummaryEnabled && wantsSummary && link) return { tool: 'link', url: link };
    if (!link && isRepliedMessageSummary(text)) {
        // A request about one message is never permission to read the whole channel,
        // including when the reference is absent or points to the bot itself.
        return repliesToOther && cfg.linkSummaryEnabled ? { tool: 'link', url: null } : null;
    }
    if (cfg.recapEnabled && !link && ((wantsSummary && CHAT_WORD.test(said)) || MISSED.test(said))) return { tool: 'recap', count: recapCount(said) };
    // "rangkum ini" as a reply to a message: the link is looked for in that message.
    if (cfg.linkSummaryEnabled && wantsSummary && !link && repliesToOther) return { tool: 'link', url: null };
    if (cfg.newsSearchEnabled && !link) {
        const found = SEARCH.exec(said);
        if (found) return { tool: 'search', query: found[1].replace(/[?!.]+$/, '').trim() };
    }
    return null;
}
