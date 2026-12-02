/**
 * Points for one player. The winners and losers on a court sum to zero.
 * Triples are one winner and two losers. Doubles are two and two.
 */
export const SCORE = {
  triples: { win: 4, loss: -2 },
  singles: { win: 3, loss: -3 },
  doubles: { win: 2, loss: -2 },
};

// Browser key for restaurant search. Limited to https://vtlinh.github.io.
export const GOOGLE_MAPS_API_KEY = 'AIzaSyCF5tEYtUNs_9D-Tse0i_e-DF2r27X5Jv8';

export const SHEET_ID = '109RhqZoesws9rdQiX4wP1U4RWSdd_4pGlFx_hef0e7s';
export const SHEET_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit`;

// Apps Script web app bound to the sheet. The app always uses this URL.
export const DEFAULT_API_URL =
  'https://script.google.com/macros/s/AKfycbyg5kTLVCKmck6rFcJIonkQ9FEfxSClZrXDouPo3He7E-Epf1yhWy3yQQfe2hvZ6vkdXQ/exec';
