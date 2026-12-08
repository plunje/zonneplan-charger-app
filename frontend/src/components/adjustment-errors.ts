/** Dutch texts for charge-plan adjustment error codes, shared by the home screen and the plan page */

const ERROR_TEXT: Record<string, string> = {
  TOO_SOON: 'Kies een moment minstens 15 minuten vanaf nu.',
  OUT_OF_RANGE: 'Alleen de komende 7 dagen kunnen worden overgeslagen.',
  NOT_AN_OCCURRENCE: 'Dat moment staat niet (meer) in het weekschema.',
  NOT_FOUND: 'Die aanpassing bestaat niet meer; het laadplan is ververst.',
  CONFLICT: 'Het laadplan is intussen gewijzigd.'
};

export function adjustmentErrorText(code?: string, fallback = 'Aanpassen mislukt.'): string {
  return (code && ERROR_TEXT[code]) || fallback;
}
