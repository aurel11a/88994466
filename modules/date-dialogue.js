// Invitations are observations, not creative writing. Retain the source text.
const clean = value => String(value ?? '').trim();
const normalized = value => clean(value).replace(/\s+/g, ' ');
function evidence(value, messages) {
    if (!value || !Number.isInteger(value.index)) return null;
    const message = messages.find(item => item.index === value.index);
    const quote = clean(value.quote);
    if (!message || !quote || quote.length > 2000 || !normalized(message.text).includes(normalized(quote))) return null;
    return { index: message.index, quote, role: message.role, speaker: message.speaker };
}

export function readDateDialogue(result, messages, pending = []) {
    if (result?.mode !== 'observed') return null;
    const latest = new Set(messages.slice(-2).map(item => item.index));
    const previous = pending.find(item => item.id === result.id);
    const invitation = previous?.invitation || evidence(result.invitation, messages);
    const reply = evidence(result.reply, messages);
    if (!invitation || (!latest.has(invitation.index) && (!reply || !latest.has(reply.index)))) return null;
    // A response must actually be from the other participant and follow the invitation.
    const response = reply && reply.index > invitation.index && reply.role !== invitation.role ? reply : null;
    const status = ['accepted', 'declined'].includes(result.status) && response ? result.status : 'pending';
    if (previous && (!response || !latest.has(response.index))) return null;
    const sourceText = [invitation.quote, response?.quote].filter(Boolean).map(normalized);
    const supported = value => Boolean(clean(value)) && sourceText.some(source => source.includes(normalized(value)));
    return { previous, invitation, response, status,
        tone: result.tone === 'romantic' ? 'romantic' : 'friendly',
        date: supported(result.date_quote) && /^\d{4}-\d{2}-\d{2}$/.test(clean(result.date)) ? clean(result.date) : null,
        time: supported(result.time_quote) && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(clean(result.time)) ? clean(result.time) : '',
    };
}
