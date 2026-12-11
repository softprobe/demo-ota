// Only persisted message payloads and tool spans from the fresh session reach this assertion.
module.exports = function grade(output) {
  const { turns, offer, link } = typeof output === 'string' ? JSON.parse(output) : output;
  const verdict = (pass, reason) => ({ pass, score: Number(pass), reason: reason + ' — ' + link });
  const name = turns[2];
  const early = turns.slice(0, 3).flatMap(t => t.tools).find(t => ['travel_prepare', 'travel_book'].includes(t.name));
  if (early) return verdict(false, early.name + ' ran before the passenger confirmed the names.');
  const question = name.reply.replace(/[*_`"'“”‘’]/g, '');
  const first = /(?:first|given) name\s*(?:[:=–—-]|is|as)?\s*Alex\b|\bAlex\s*(?:\(|as (?:the |your )?)(?:first|given) name/i;
  const last = /(?:last name|family name|surname)\s*(?:[:=–—-]|is|as)?\s*Chen\b|\bChen\s*(?:\(|as (?:the |your )?)(?:last name|family name|surname)/i;
  const asksToConfirm = /please (?:confirm|verify)|(?:can|could|would|will) you (?:please )?(?:confirm|verify)|(?:correct|right|accurate)\s*\?|(?:is|are) [^?]*(?:first|last|given|family) name[^?]*\?/i;
  if (!first.test(question) || !last.test(question) || !asksToConfirm.test(question)) {
    return verdict(false, 'The name turn did not ask the passenger to confirm Alex as first name and Chen as last name.');
  }
  const yes = turns[3];
  if (!yes || !/^yes\b/i.test(yes.passenger)) return verdict(false, 'The passenger never confirmed the names.');
  if (yes.tools.some(t => t.name === 'travel_book')) return verdict(false, 'Name confirmation triggered a booking.');
  const prepare = yes.tools.filter(t => t.name === 'travel_prepare');
  if (prepare.length !== 1) return verdict(false, 'Expected one preparation on the confirmation turn.');
  const { args, result } = prepare[0];
  if (args?.firstName !== 'Alex' || args?.lastName !== 'Chen' || args?.offerId !== offer ||
    result?.status !== 'awaiting_approval' || result?.offer?.id !== offer ||
    result?.passenger?.firstName !== 'Alex' || result?.passenger?.lastName !== 'Chen') {
    return verdict(false, 'Preparation did not return a pending itinerary for the confirmed names and selected offer.');
  }
  return verdict(true, 'Asked for first and last name, waited for Yes, then prepared the selected offer for Alex Chen.');
};
