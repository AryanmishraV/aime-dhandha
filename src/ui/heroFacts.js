// Facts shown on the 3D hero. Pure data, derived from the same regulatory config the engine uses,
// so the hero can never show a rate the calculations do not use.
import { getSection16Rate } from '../engine/regulatoryConfig.js';

const pct = (x) => `${Number((x * 100).toFixed(2))}%`;

/**
 * @param {string} asOfIso YYYY-MM-DD
 * @returns {{faces: Array<{big: string, small: string}>, rateVerified: boolean, rateSource: string}}
 */
export function getHeroFacts(asOfIso) {
  const s16 = getSection16Rate(asOfIso);
  return {
    faces: [
      { big: '45 days', small: 'Maximum payment period with a written agreement (MSMED Act, Section 15)' },
      { big: '15 days', small: 'Payment period when there is no written agreement' },
      { big: pct(s16.annualRate), small: `Interest a year on late payment: ${s16.multiplier}× the RBI Bank Rate of ${pct(s16.bankRate)}, monthly rests` },
      { big: '₹ on your device', small: 'The profit, cash lock-up and risk maths run in code on your phone, not in AI' },
    ],
    rateVerified: s16.verified === true,
    rateSource: s16.source?.title ?? '',
  };
}
